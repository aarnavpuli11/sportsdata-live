// Ranking run: gather every active player's inputs, rank them under the site
// default scoring, and store the run (core.ranking_runs / _entries / _inputs).
//   node ingest/rank.mjs [--kind nightly|injury|manual|ingest]
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { connect, upsert, track } from './lib/db.mjs';
import { fromPreset, DEFAULT_PRESET } from '../lib/scoring.mjs';
import { rankAll } from '../lib/ranking.mjs';

// L3 and L7 are not used by the ranking; they ride along so the site shows
// every rolling window from the same moment as the run's value.
const WINS = ['Season', 'L14', 'L7', 'L5', 'L3', 'P1', 'P2'];
export const ROOKIE_R_MIN_MPG = 25;
const SUM_COLS = ['gp', 'min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf', 'tech', 'dd', 'td', 'p40', 'p50'];

const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export async function buildInputs(sql) {
  const [{ season }] = await sql`select max(season) as season from core.games where season_type = 'regular'`;
  const players = await sql`select player_id, team_id from core.players where is_active and team_id is not null order by player_id`;
  const wins = await sql`select * from core.player_windows where win in ${sql(WINS)}`;
  const gRem = await sql`
    select t.team_id, count(g.game_id)::int as g_rem
    from core.teams t
    left join core.games g on g.season = ${season} and g.season_type = 'regular' and g.status <> 3
                          and t.team_id in (g.home_team_id, g.away_team_id)
    group by t.team_id`;
  const statuses = await sql`
    select s.player_id, s.status, s.return_date::text as return_date, s.return_confirmed, s.cap,
           (select count(*)::int from core.games g
            where s.return_date is not null and g.season = ${season} and g.season_type = 'regular'
              and g.status <> 3 and g.game_date < s.return_date
              and p.team_id in (g.home_team_id, g.away_team_id)) as games_before_return
    from core.player_status s join core.players p using (player_id)
    where s.status <> 'Healthy'`;
  const tags = await sql`select player_id, tag from core.active_tags order by tag`;
  const dur = await sql`select player_id, r, mpg from core.player_durability`;

  const W = new Map();
  for (const w of wins) {
    const o = Object.fromEntries(SUM_COLS.map((c) => [c, Number(w[c])]));
    (W.get(w.player_id) ?? W.set(w.player_id, {}).get(w.player_id))[w.win] = o;
  }
  const G = new Map(gRem.map((r) => [r.team_id, r.g_rem]));
  const S = new Map(statuses.map(({ player_id, ...s }) => [player_id, s]));
  const T = Map.groupBy(tags, (t) => t.player_id);
  const R = new Map(dur.map((d) => [d.player_id, Number(d.r)]));
  // Rookie default: median miss rate of players who averaged 25+ minutes
  // (about 21% as of Dec 2026; the all-player median is inflated by bench DNPs).
  const rMedian = median(dur.filter((d) => d.mpg >= ROOKIE_R_MIN_MPG).map((d) => Number(d.r)));

  return {
    season,
    rMedian,
    inputs: players.map(({ player_id, team_id }) => {
      const w = W.get(player_id) ?? {};
      const S1 = w.Season, L14 = w.L14;
      return {
        player_id, team_id,
        gp: S1?.gp ?? 0,
        mpg: S1?.gp ? S1.min / S1.gp : 0,
        l14_mpg: L14?.gp ? L14.min / L14.gp : 0,
        w,
        g_rem: G.get(team_id) ?? 0,
        status: S.get(player_id) ?? null,
        tags: (T.get(player_id) ?? []).map((t) => t.tag),
        r: R.get(player_id) ?? rMedian,
        r_default: !R.has(player_id),
      };
    }),
  };
}

const hashOf = (input) => createHash('sha1').update(JSON.stringify(input)).digest('hex');

export async function rankRun(sql, { kind = 'manual' } = {}) {
  const { season, inputs, rMedian } = await buildInputs(sql);
  const ranked = rankAll(inputs, fromPreset(DEFAULT_PRESET));
  const rows = inputs.map((input) => ({ input, hash: hashOf(input) }));

  let runId;
  await sql.begin(async (tx) => {
    [{ id: runId }] = await tx`insert into core.ranking_runs (kind, season, players) values (${kind}, ${season}, ${inputs.length}) returning id`;
    await upsert(tx, 'core.ranking_inputs', rows.map((r) => ({ hash: r.hash, input: tx.json(r.input) })), 'hash', { doNothing: true });
    await upsert(tx, 'core.ranking_entries', rows.map((r) => {
      const e = ranked.get(r.input.player_id);
      return { run_id: runId, player_id: r.input.player_id, input_hash: r.hash, value: e.value, rank: e.rank };
    }), ['run_id', 'player_id'], { touch: false });
  });
  await sql`select core.prune_ranking_runs()`;

  const top = [...ranked.values()].filter((e) => e.rank && e.rank <= 5).sort((a, b) => a.rank - b.rank);
  return { run_id: Number(runId), season, players: inputs.length, eligible: [...ranked.values()].filter((e) => e.eligible).length, r_median: rMedian, top: top.map((e) => [e.rank, e.player_id, +e.value.toFixed(2)]) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: opt } = parseArgs({ options: { kind: { type: 'string', default: 'manual' } } });
  const sql = connect();
  try {
    console.log(JSON.stringify(await track(sql, 'rank', () => rankRun(sql, { kind: opt.kind }))));
  } finally {
    await sql.end();
  }
}
