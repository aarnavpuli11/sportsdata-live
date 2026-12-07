// Player bios from ESPN's public endpoints -> core.players (birth date,
// height, weight, college, birthplace, draft). 30 roster calls each run; the
// draft (one athlete call per player) is read once per player, since it never
// changes. Players are matched by ESPN id, else by name on the same team.
//   node ingest/bios.mjs
import { pathToFileURL } from 'node:url';
import { connect } from './lib/db.mjs';
import { normName, playerIndex } from '../lib/news.mjs';
import { seasonOf, seasonFrom } from './nba-index.mjs';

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

// ESPN roster position -> the player index's G/F/C (G-F style kept as is).
export const rosterPos = (a) => {
  const s = String(a.position?.abbreviation ?? '').toUpperCase();
  return { PG: 'G', SG: 'G', G: 'G', SF: 'F', PF: 'F', F: 'F', C: 'C', 'G-F': 'G-F', 'F-G': 'F-G', 'F-C': 'F-C', 'C-F': 'C-F' }[s] ?? null;
};
// Off every roster this many days after his last game = waived (or gone).
export const GONE_AFTER_DAYS = 7;
// More than this many at once = a bad ESPN response, not real releases.
export const GONE_MAX = 25;

// First NBA season from an ESPN athlete: debutYear (2015 -> '2015-16'), else
// "5th Season" / "Rookie" counted back from the current season.
export function firstSeason(athlete, now = new Date()) {
  if (athlete?.debutYear) return seasonFrom(athlete.debutYear);
  const x = String(athlete?.displayExperience ?? '');
  const cur = Number(seasonOf(now).slice(0, 4));
  if (/^rookie$/i.test(x.trim())) return seasonFrom(cur);
  const m = /^(\d+)(?:st|nd|rd|th)\s+season/i.exec(x.trim());
  return m && +m[1] >= 1 ? seasonFrom(cur - (+m[1] - 1)) : null;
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
  const players = await sql`select player_id, full_name, team_id, espn_id, draft_checked_at, first_season from core.players where is_active`;
  const teams = await sql`select team_id, city, name from core.teams`;
  const teamByName = new Map(teams.map((t) => [normName(`${t.city} ${t.name}`), t]));
  const ix = playerIndex(players), byEspn = new Map(players.filter((p) => p.espn_id).map((p) => [Number(p.espn_id), p]));
  const espnTeams = (await get(TEAMS)).sports?.[0]?.leagues?.[0]?.teams?.map((t) => t.team) ?? [];
  const out = { teams: 0, matched: 0, unmatched: [], drafts: 0, errors: 0, moved: [], gone: [], goneSkipped: null };
  const matched = [], unmatchedLast = new Set();
  let unmappedTeams = 0;
  for (const et of espnTeams) {
    let roster;
    try { roster = await get(ROSTER(et.id)); } catch { out.errors++; continue; }
    out.teams++;
    const team = teamByName.get(normName(et.displayName));
    if (!team) unmappedTeams++;
    for (const a of roster.athletes ?? []) {
      const eid = Number(a.id);
      const byId = byEspn.get(eid);
      const p = byId ?? ix.match(a.fullName ?? a.displayName ?? '', team?.team_id);
      if (!p) {
        out.unmatched.push(`${a.fullName} (${et.abbreviation})`);
        unmatchedLast.add(normName(a.lastName ?? String(a.fullName ?? '').split(' ').slice(-1)[0]));
        continue;
      }
      const b = rosterBio(a);
      // Record the ESPN id only when neither side has one yet (it is unique).
      const setId = !p.espn_id && !byEspn.has(eid) ? eid : null;
      // A different team here is a roster move (trade, signing). Only trusted
      // on an ESPN-id match: a name match is already limited to this team.
      const move = byId && team && team.team_id !== p.team_id ? team.team_id : null;
      const jersey = a.jersey != null && String(a.jersey).trim() !== '' ? String(a.jersey).trim() : null;
      await sql`update core.players set birth_date = ${b.birth_date}, height = ${b.height}, weight = ${b.weight},
        college = ${b.college}, birthplace = ${b.birthplace}, bio_checked_at = now(),
        espn_id = coalesce(espn_id, ${setId}),
        jersey = coalesce(${jersey}, jersey),
        position = coalesce(position, ${rosterPos(a)}),
        team_id = coalesce(${move}, team_id),
        team_since = case when ${move}::int is null then team_since else current_date end
        where player_id = ${p.player_id}`;
      if (move) out.moved.push(`${p.full_name} -> ${et.abbreviation}`);
      if (setId) { p.espn_id = setId; byEspn.set(eid, p); }
      matched.push({ p, eid });
      out.matched++;
    }
  }
  // On no roster at all and no game for a week: waived or gone, so off the
  // board until he plays again (see refreshPlayerTeams). Only when every
  // roster loaded and mapped, never for a name an unmatched ESPN athlete
  // shares, and not when so many drop at once that ESPN is likely at fault.
  if (out.teams === espnTeams.length && espnTeams.length >= 30 && !unmappedTeams) {
    const seen = new Set(matched.map((m) => m.p.player_id));
    const last = await sql`select player_id, max(game_date) as last from core.player_games group by player_id`;
    const lastGame = new Map(last.map((r) => [r.player_id, r.last]));
    const cutoff = Date.now() - GONE_AFTER_DAYS * 864e5;
    const gone = players.filter((p) => !seen.has(p.player_id)
      && !unmatchedLast.has(normName(p.full_name.split(' ').slice(-1)[0]))
      && !(lastGame.get(p.player_id) >= cutoff));
    if (gone.length > GONE_MAX) out.goneSkipped = `${gone.length} players missing from ESPN rosters; left active`;
    else if (gone.length) {
      await sql`update core.players set is_active = false, inactive_since = current_date where player_id in ${sql(gone.map((p) => p.player_id))}`;
      out.gone = gone.map((p) => p.full_name);
    }
  } else out.goneSkipped = 'not every ESPN roster loaded';
  // Drafts (and a missing first season): only players never checked.
  const todo = matched.filter((m) => !m.p.draft_checked_at || !m.p.first_season);
  let i = 0;
  const work = async () => {
    while (i < todo.length) {
      const { p, eid } = todo[i++];
      try {
        const ath = (await get(ATHLETE(eid))).athlete;
        const d = parseDraft(ath?.displayDraft), redo = !p.draft_checked_at;
        await sql`update core.players set
          draft_year = case when ${redo}::boolean then ${d?.year ?? null}::int else draft_year end,
          draft_round = case when ${redo}::boolean then ${d?.round ?? null}::int else draft_round end,
          draft_pick = case when ${redo}::boolean then ${d?.pick ?? null}::int else draft_pick end,
          draft_team = case when ${redo}::boolean then ${d?.team ?? null}::text else draft_team end,
          draft_checked_at = coalesce(draft_checked_at, now()),
          first_season = coalesce(first_season, ${firstSeason(ath)})
          where player_id = ${p.player_id}`;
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
