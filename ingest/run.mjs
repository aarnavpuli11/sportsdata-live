// Live ingest: NBA CDN schedule + box scores -> core.* tables.
//
//   node ingest/run.mjs            schedule, then box scores for finished games
//                                  not loaded yet + the last 3 days (stat fixes)
//   node ingest/run.mjs --days 7   re-check the last 7 days
//   node ingest/run.mjs --all      reload every finished game this season
//
// Needs DATABASE_URL. Safe to re-run: every write is an upsert.
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { connect, upsert, track, refreshPlayerTeams, refreshDerived } from './lib/db.mjs';
import { SCHEDULE_URL, boxscoreUrl, playbyplayUrl, fetchJson, parseSchedule, parseBoxscore, parseFouls } from './lib/nba.mjs';
import { parseShots } from '../lib/shots.mjs';

const etDate = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

async function mapLimit(items, limit, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

export async function ingest(sql, { days = 3, all = false } = {}) {
  const sched = parseSchedule(await fetchJson(SCHEDULE_URL));
  await upsert(sql, 'core.teams', sched.teams, 'team_id');
  await upsert(sql, 'core.games', sched.games, 'game_id', { keep: ['boxscore_at'] });
  // A final box score is only ever saved for a finished game (boxscore_at),
  // so a schedule file that still says "live" never takes a game back.
  await sql`update core.games set status = 3 where boxscore_at is not null and status <> 3`;

  // The season schedule file can say "live" for an hour or more after the
  // final buzzer. So a game that tipped off 2+ hours ago and is not final in
  // it yet gets its box score read anyway: the box score itself says whether
  // the game is over (box.final), and a game still going is left for the
  // next run. Game dates are the NBA's Eastern dates; start_time is UTC, so a
  // late West Coast game past midnight UTC is still found.
  const since = new Date(Date.now() - days * 864e5);
  const todo = await sql`
    select game_id, season, season_type, game_date::text as game_date, boxscore_at is null as fresh, status
    from core.games
    where season = ${sched.season} and (
      (status = 3 and (${all} or boxscore_at is null or game_date >= ${etDate(since)}))
      or (status < 3 and boxscore_at is null and start_time < now() - interval '2 hours' and start_time > now() - interval '2 days'))
    order by game_date`;

  const failed = [];
  let lines = 0, fresh = 0, waiting = 0;
  await mapLimit(todo, 4, async (g) => {
    let box;
    try {
      box = parseBoxscore(await fetchJson(boxscoreUrl(g.game_id)), g);
    } catch (e) {
      failed.push({ game_id: g.game_id, error: e.message });
      return;
    }
    if (!box.final) { waiting++; return; }
    await sql.begin(async (tx) => {
      await upsert(tx, 'core.teams', box.teams, 'team_id');
      // Position and jersey come from the rosters (ingest/bios.mjs); a box
      // score only fills them for a player seen for the first time.
      await upsert(tx, 'core.players', box.players, 'player_id', { keep: ['position', 'jersey'] });
      // Technicals: the play-by-play count (loadShots) replaces the box score's,
      // so a re-check must not put it back.
      await upsert(tx, 'core.player_games', box.lines, ['game_id', 'player_id'], { keep: ['tf'] });
      await tx`update core.games set boxscore_at = now(), status = 3, home_score = ${box.home_score}, away_score = ${box.away_score}
               where game_id = ${g.game_id}`;
    });
    lines += box.lines.length;
    if (g.fresh) fresh++;
  });

  const sh = await loadShots(sql, sched.season, all);

  await refreshPlayerTeams(sql, sched.season);
  await refreshDerived(sql);
  const detail = { season: sched.season, games_in_schedule: sched.games.length, boxscores: todo.length - failed.length - waiting, new_games: fresh, still_playing: waiting, lines, failed, shots: sh };
  if (failed.length) console.warn(`${failed.length} box scores failed`, failed);
  return detail;
}

// Shot locations (player page shot chart) and technicals, flagrants, ejections
// and foul-outs (parseFouls) from each finished game's play-by-play, read once per game (not re-checked like
// the box scores: shot spots are not corrected after the fact, and every
// re-read costs Actions minutes). A game read before fouls were counted
// (fouls_at or a line's dq null) is read once more, for its fouls only. Only players already in that game's box score are kept (the
// foreign key). A failed feed is retried on the next run (shots_at stays
// null); it never fails the box-score load.
async function loadShots(sql, season, all = false) {
  const todo = await sql`
    select game_id, season, season_type, game_date::text as game_date, shots_at is null as no_shots
    from core.games g
    where season = ${season} and status = 3 and boxscore_at is not null
      and (${all} or shots_at is null or fouls_at is null
        or exists (select 1 from core.player_games l where l.game_id = g.game_id and l.played and l.dq is null))
    order by game_date`;
  const failed = [];
  let shots = 0;
  await mapLimit(todo, 4, async (g) => {
    let rows, fouls;
    try {
      const pbp = await fetchJson(playbyplayUrl(g.game_id));
      rows = parseShots(pbp, g); fouls = parseFouls(pbp);
    } catch (e) {
      // No feed for this game (404): mark it read so it is not asked for again.
      if (e.status === 404) {
        await sql`update core.player_games set dq = (coalesce(pf, 0) >= 6)::int where game_id = ${g.game_id} and played`;
        await sql`update core.games set shots_at = now(), fouls_at = now() where game_id = ${g.game_id}`;
      }
      else failed.push({ game_id: g.game_id, error: e.message });
      return;
    }
    await sql.begin(async (tx) => {
      const ids = new Set((await tx`select player_id from core.player_games where game_id = ${g.game_id}`).map((r) => r.player_id));
      const keep = rows.filter((r) => ids.has(r.player_id));
      if (all || g.no_shots) {
        await tx`delete from core.player_shots where game_id = ${g.game_id}`;
        await upsert(tx, 'core.player_shots', keep, ['game_id', 'action_no'], { touch: false });
        shots += keep.length;
      }
      await tx`update core.player_games set tf = 0, ff = 0, ej = 0, dq = 0 where game_id = ${g.game_id} and played`;
      for (const [id, f] of fouls) await tx`update core.player_games set tf = ${f.tf}, ff = ${f.ff}, ej = ${f.ej}, dq = ${f.dq} where game_id = ${g.game_id} and player_id = ${id} and played`;
      await tx`update core.games set shots_at = now(), fouls_at = now() where game_id = ${g.game_id}`;
    });
  });
  if (failed.length) console.warn(`${failed.length} play-by-play feeds failed`, failed.slice(0, 5));
  return { games: todo.length - failed.length, shots, failed: failed.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: opt } = parseArgs({
    options: { days: { type: 'string', default: '3' }, all: { type: 'boolean', default: false } },
  });
  const sql = connect();
  try {
    const d = await track(sql, 'ingest', () => ingest(sql, { days: Number(opt.days), all: opt.all }));
    console.log(JSON.stringify(d));
  } finally {
    await sql.end();
  }
}
