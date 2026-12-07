// The NBA's own player index -> core.players: official height and weight,
// country, and the last team before the NBA (pre_nba, shown when a player
// has no college). Also fills a draft, position or jersey that the ESPN
// bios job (ingest/bios.mjs) could not. stats.nba.com refuses cloud servers,
// so run it from the laptop, like the career backfill:
//   npm run nba-index            (uses DATABASE_URL from .env)
import { pathToFileURL } from 'node:url';
import { connect } from './lib/db.mjs';
import { fetchJson } from './lib/nba.mjs';

// Season of a date: an NBA season starts in October, "2026-27".
export const seasonOf = (d = new Date()) => {
  const y = d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
};
export const INDEX_URL = (season) => `https://stats.nba.com/stats/playerindex?College=&Country=&DraftPick=&DraftRound=&DraftYear=&Height=&Historical=0&LeagueID=00&Season=${season}&SeasonType=Regular%20Season&TeamID=0&Weight=`;

// resultSets[0] -> one object per player, keyed by column name.
export function indexRows(json) {
  const rs = json?.resultSets?.[0];
  if (!rs?.headers || !rs?.rowSet) return [];
  return rs.rowSet.map((r) => Object.fromEntries(rs.headers.map((h, i) => [h, r[i]])));
}

const clean = (v) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s && s !== '-' ? s : null; };
// The "college" the index lists: a school, or for everyone else the team he
// came from. Dropped when it only repeats his country or names an NBA team
// (some entries hold his draft team rather than his old club).
export function preNba(row, nbaTeamNames = []) {
  const s = clean(row.COLLEGE);
  if (!s) return null;
  const k = s.toLowerCase();
  if (k === 'none' || k === String(row.COUNTRY ?? '').trim().toLowerCase()) return null;
  if (nbaTeamNames.some((t) => t.toLowerCase() === k)) return null;
  return s;
}
// "6-9" / 250 -> as stored; anything odd -> null.
export const nbaHeight = (h) => (/^\d-\d{1,2}$/.test(String(h ?? '').trim()) ? String(h).trim() : null);
// FROM_YEAR 2022 -> '2022-23' (the season he started in).
export const seasonFrom = (y) => { const n = Number(y); return n > 1900 ? `${n}-${String((n + 1) % 100).padStart(2, '0')}` : null; };
export const nbaWeight = (w) => (/^\d{2,3}$/.test(String(w ?? '').trim()) ? String(w).trim() : null);

// The last club before the NBA for players whose index entry has none (it
// lists only the country). Checked by hand against news reports, Dec 7 2026.
export const PRE_NBA_FIX = {
  1642259: 'Perth Wildcats',     // Alex Sarr (NBL Next Star, 2023-24)
  1642881: 'Mega Basket',        // Bogoljub Marković (Serbia)
  1642864: 'Real Madrid',        // Hugo González (Spain)
  1641844: 'Fenerbahçe',         // Tarik Biberović (Turkey)
  1643510: 'New Zealand Breakers', // Karim López (NBL Next Star)
};

export async function loadNbaIndex(sql, { season = seasonOf() } = {}) {
  const rows = indexRows(await fetchJson(INDEX_URL(season)));
  if (rows.length < 300) throw new Error(`player index returned ${rows.length} players; not loading`);
  const teams = await sql`select city, name from core.teams`;
  const nbaNames = teams.flatMap((t) => [`${t.city} ${t.name}`, t.name]);
  const known = new Set((await sql`select player_id from core.players`).map((r) => r.player_id));
  const out = { players: rows.length, updated: 0, notInDb: 0 };
  for (const r of rows) {
    if (!known.has(r.PERSON_ID)) { out.notInDb++; continue; }
    // "Undrafted" and blanks -> null (with draft_checked_at set = undrafted).
    const dy = Number(r.DRAFT_YEAR) || null, dr = Number(r.DRAFT_ROUND) || null, dp = Number(r.DRAFT_NUMBER) || null;
    const u = await sql`update core.players set
        pre_nba = ${preNba(r, nbaNames) ?? PRE_NBA_FIX[r.PERSON_ID] ?? null}, country = ${clean(r.COUNTRY)},
        nba_height = ${nbaHeight(r.HEIGHT)}, nba_weight = ${nbaWeight(r.WEIGHT)}, nba_checked_at = now(),
        position = coalesce(position, ${clean(r.POSITION)}),
        jersey = coalesce(jersey, ${clean(r.JERSEY_NUMBER)}),
        first_season = coalesce(first_season, ${seasonFrom(r.FROM_YEAR)}),
        -- ESPN's draft wins; the index only fills one ESPN never gave.
        draft_year = case when draft_checked_at is null then ${dy}::int else draft_year end,
        draft_round = case when draft_checked_at is null then ${dr}::int else draft_round end,
        draft_pick = case when draft_checked_at is null then ${dp}::int else draft_pick end,
        draft_checked_at = coalesce(draft_checked_at, now())
      where player_id = ${r.PERSON_ID}`;
    out.updated += u.count;
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sql = connect();
  try { console.log(JSON.stringify(await loadNbaIndex(sql), null, 1)); } finally { await sql.end(); }
}
