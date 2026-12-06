// Player bios from ESPN's public endpoints -> core.players (birth date,
// height, weight, college, birthplace, draft). 30 roster calls each run; the
// draft (one athlete call per player) is read once per player, since it never
// changes. Players are matched by ESPN id, else by name on the same team.
//   node ingest/bios.mjs
import { pathToFileURL } from 'node:url';
import { connect } from './lib/db.mjs';
import { normName, playerIndex } from '../lib/news.mjs';

const TEAMS = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams';
const ROSTER = (id) => `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${id}/roster`;
const ATHLETE = (id) => `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${id}`;
const get = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 SportsData Live' }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
};

// "2003: Rd 1, Pk 1 (CLE)" -> { year, round, pick, team }; anything else null.
export function parseDraft(s) {
  const m = /^(\d{4}):\s*Rd\s*(\d+),\s*Pk\s*(\d+)(?:\s*\(([A-Z]{2,4})\))?/.exec(String(s ?? ''));
  return m ? { year: +m[1], round: +m[2], pick: +m[3], team: m[4] ?? null } : null;
}

// One roster athlete -> bio columns.
export function rosterBio(a) {
  const bp = a.birthPlace ?? {};
  const place = [bp.city, bp.state || (bp.country && bp.country !== 'USA' ? bp.country : '')].filter(Boolean).join(', ') || null;
  return {
    birth_date: a.dateOfBirth ? String(a.dateOfBirth).slice(0, 10) : null,
    height: a.displayHeight || null,
    weight: a.displayWeight || null,
    college: a.college?.name || null,
    birthplace: place,
  };
}

export async function loadBios(sql, { concurrency = 6 } = {}) {
  const players = await sql`select player_id, full_name, team_id, espn_id, draft_checked_at from core.players where is_active`;
  const teams = await sql`select team_id, city, name from core.teams`;
  const teamByName = new Map(teams.map((t) => [normName(`${t.city} ${t.name}`), t]));
  const ix = playerIndex(players), byEspn = new Map(players.filter((p) => p.espn_id).map((p) => [Number(p.espn_id), p]));
  const espnTeams = (await get(TEAMS)).sports?.[0]?.leagues?.[0]?.teams?.map((t) => t.team) ?? [];
  const out = { teams: 0, matched: 0, unmatched: [], drafts: 0, errors: 0 };
  const matched = [];
  for (const et of espnTeams) {
    let roster;
    try { roster = await get(ROSTER(et.id)); } catch { out.errors++; continue; }
    out.teams++;
    const team = teamByName.get(normName(et.displayName));
    for (const a of roster.athletes ?? []) {
      const eid = Number(a.id);
      const p = byEspn.get(eid) ?? ix.match(a.fullName ?? a.displayName ?? '', team?.team_id);
      if (!p) { out.unmatched.push(`${a.fullName} (${et.abbreviation})`); continue; }
      const b = rosterBio(a);
      // Record the ESPN id only when neither side has one yet (it is unique).
      const setId = !p.espn_id && !byEspn.has(eid) ? eid : null;
      await sql`update core.players set birth_date = ${b.birth_date}, height = ${b.height}, weight = ${b.weight},
        college = ${b.college}, birthplace = ${b.birthplace}, bio_checked_at = now(),
        espn_id = coalesce(espn_id, ${setId})
        where player_id = ${p.player_id}`;
      if (setId) { p.espn_id = setId; byEspn.set(eid, p); }
      matched.push({ p, eid });
      out.matched++;
    }
  }
  // Drafts: only players never checked.
  const todo = matched.filter((m) => !m.p.draft_checked_at);
  let i = 0;
  const work = async () => {
    while (i < todo.length) {
      const { p, eid } = todo[i++];
      try {
        const d = parseDraft((await get(ATHLETE(eid))).athlete?.displayDraft);
        await sql`update core.players set draft_year = ${d?.year ?? null}, draft_round = ${d?.round ?? null}, draft_pick = ${d?.pick ?? null},
          draft_team = ${d?.team ?? null}, draft_checked_at = now() where player_id = ${p.player_id}`;
        out.drafts++;
      } catch { out.errors++; }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, work));
  out.unmatched = out.unmatched.slice(0, 20);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sql = connect();
  try { console.log(JSON.stringify(await loadBios(sql), null, 1)); } finally { await sql.end(); }
}
