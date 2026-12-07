// Sleeper player ids -> core.player_ext_ids, for connected Sleeper leagues.
// Sleeper's public NBA player list (one ~2.5 MB call, nightly) carries no
// ESPN or NBA ids, so players are matched by name; the team only breaks ties
// (Sleeper's team codes lag trades). No unique match -> player_id null.
//   node ingest/sleeper-ids.mjs
import { pathToFileURL } from 'node:url';
import { connect, upsert } from './lib/db.mjs';
import { playerIndex } from '../lib/news.mjs';

export const SLEEPER_PLAYERS = 'https://api.sleeper.app/v1/players/nba';
// Sleeper team codes that differ from NBA tricodes.
const TEAM_ALIAS = { GS: 'GSW', NO: 'NOP', SA: 'SAS', NY: 'NYK', PHO: 'PHX', UTAH: 'UTA', WSH: 'WAS', CHO: 'CHA', BRK: 'BKN' };

// Sleeper player map -> rows (pure; tested). Only players Sleeper marks active.
export function sleeperRows(list, players, teams) {
  const ix = playerIndex(players);
  const triToId = new Map(teams.map((t) => [t.tricode, t.team_id]));
  const rows = [];
  for (const [id, s] of Object.entries(list ?? {})) {
    if (!s || !s.active || s.sport && s.sport !== 'nba') continue;
    const name = s.full_name || [s.first_name, s.last_name].filter(Boolean).join(' ');
    if (!name) continue;
    const team = s.team ? TEAM_ALIAS[s.team] ?? s.team : null;
    const p = ix.match(name, team ? triToId.get(team) : null);
    rows.push({ source: 'sleeper', ext_id: String(id), name, team: s.team ?? null, player_id: p?.player_id ?? null });
  }
  return rows;
}

export async function loadSleeperIds(sql) {
  const r = await fetch(SLEEPER_PLAYERS, { headers: { 'User-Agent': 'Mozilla/5.0 SportsData Live' }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`Sleeper players ${r.status}`);
  const list = await r.json();
  const players = await sql`select player_id, full_name, team_id from core.players where is_active`;
  const teams = await sql`select team_id, tricode from core.teams`;
  const rows = sleeperRows(list, players, teams);
  await upsert(sql, 'core.player_ext_ids', rows, ['source', 'ext_id']);
  const matched = rows.filter((x) => x.player_id).length;
  return { sleeper: rows.length, matched, unmatched: rows.length - matched };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sql = connect();
  try { console.log(JSON.stringify(await loadSleeperIds(sql))); } finally { await sql.end(); }
}
