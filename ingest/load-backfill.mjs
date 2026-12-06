// Load the career backfill written by backfill/backfill.py into Supabase.
//   node ingest/load-backfill.mjs
// Run `node ingest/run.mjs` first so the 30 teams exist with current names.
import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { connect, upsert, track, refreshDerived } from './lib/db.mjs';

const DIR = new URL('../data/backfill/', import.meta.url);

export async function loadBackfill(sql, dir = DIR) {
  const files = (await readdir(dir)).filter((f) => /^\d{4}-\d{2}_(regular|playoffs)\.json$/.test(f)).sort();
  const active = JSON.parse(await readFile(new URL('active_players.json', dir), 'utf8'));
  // team_id only fills new players; box scores keep the current team up to date.
  await upsert(sql, 'core.players', active.map((p) => ({ ...p, is_active: true })), 'player_id', { keep: ['team_id'] });

  let lines = 0;
  for (const f of files) {
    const d = JSON.parse(await readFile(new URL(f, dir), 'utf8'));
    await sql.begin(async (tx) => {
      // Historical abbreviations (NJN, SEA..) map to today's 30 franchise ids;
      // only add a team if it is missing, never overwrite current names.
      await upsert(tx, 'core.teams', d.teams.map((t) => ({ ...t, city: '' })), 'team_id', { doNothing: true });
      await upsert(tx, 'core.games', d.games, 'game_id');
      await upsert(tx, 'core.team_season_games', d.team_games, ['season', 'season_type', 'team_id'], { touch: false });
      await upsert(tx, 'core.player_games', d.lines.map((l) => ({ ...l, source: 'nba_api' })), ['game_id', 'player_id']);
    });
    lines += d.lines.length;
    console.log(`${f}: ${d.lines.length} lines`);
  }
  await refreshDerived(sql);
  return { players: active.length, files: files.length, lines };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sql = connect();
  try {
    console.log(JSON.stringify(await track(sql, 'backfill_load', () => loadBackfill(sql))));
  } finally {
    await sql.end();
  }
}
