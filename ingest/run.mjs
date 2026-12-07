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
import { SCHEDULE_URL, boxscoreUrl, fetchJson, parseSchedule, parseBoxscore } from './lib/nba.mjs';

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

  const since = new Date(Date.now() - days * 864e5);
  const todo = await sql`
    select game_id, season, season_type, game_date::text as game_date, boxscore_at is null as fresh
    from core.games
    where season = ${sched.season} and status = 3
      and (${all} or boxscore_at is null or game_date >= ${etDate(since)})
    order by game_date`;

  const failed = [];
  let lines = 0, fresh = 0;
  await mapLimit(todo, 4, async (g) => {
    let box;
    try {
      box = parseBoxscore(await fetchJson(boxscoreUrl(g.game_id)), g);
    } catch (e) {
      failed.push({ game_id: g.game_id, error: e.message });
      return;
    }
    if (!box.final) return;
    await sql.begin(async (tx) => {
      await upsert(tx, 'core.teams', box.teams, 'team_id');
      // Position and jersey come from the rosters (ingest/bios.mjs); a box
      // score only fills them for a player seen for the first time.
      await upsert(tx, 'core.players', box.players, 'player_id', { keep: ['position', 'jersey'] });
      await upsert(tx, 'core.player_games', box.lines, ['game_id', 'player_id']);
      await tx`update core.games set boxscore_at = now(), home_score = ${box.home_score}, away_score = ${box.away_score}
               where game_id = ${g.game_id}`;
    });
    lines += box.lines.length;
    if (g.fresh) fresh++;
  });

  await refreshPlayerTeams(sql, sched.season);
  await refreshDerived(sql);
  const detail = { season: sched.season, games_in_schedule: sched.games.length, boxscores: todo.length - failed.length, new_games: fresh, lines, failed };
  if (failed.length) console.warn(`${failed.length} box scores failed`, failed);
  return detail;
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
