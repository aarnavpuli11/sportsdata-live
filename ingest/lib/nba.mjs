// NBA CDN feeds: fetch + parse into rows for core.* tables. Parsing is pure so
// it can be tested on saved payloads.

const HEADERS = {
  // cdn.nba.com (Akamai) refuses requests without browser-like headers.
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Accept: 'application/json',
  Referer: 'https://www.nba.com/',
  Origin: 'https://www.nba.com',
};

export const SCHEDULE_URL = 'https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json';
export const boxscoreUrl = (gameId) => `https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${gameId}.json`;
export const playbyplayUrl = (gameId) => `https://cdn.nba.com/static/json/liveData/playbyplay/playbyplay_${gameId}.json`;

export async function fetchJson(url, { tries = 3 } = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
      if (r.status === 403 || r.status === 404) {
        const e = new Error(`${r.status} ${url}`);
        e.status = r.status;
        throw e; // not worth retrying
      }
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (e.status || i >= tries) throw e;
      await new Promise((res) => setTimeout(res, 1000 * 2 ** i));
    }
  }
}

const SEASON_TYPES = { '001': 'preseason', '002': 'regular', '003': 'allstar', '004': 'playoffs', '005': 'playin', '006': 'cup_final' };
const seasonTypeOf = (gameId) => SEASON_TYPES[String(gameId).slice(0, 3)] ?? null;

// Game types we store. Preseason and All-Star games never count.
const KEEP = new Set(['regular', 'playoffs', 'playin', 'cup_final']);

// 'PT37M10.00S' -> 37.17
function parseMinutes(iso) {
  const m = /^PT(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(iso ?? '');
  if (!m) return null;
  return Math.round(((+m[1] || 0) + (+m[2] || 0) / 60) * 100) / 100;
}

const teamRow = (t) => ({ team_id: t.teamId, tricode: t.teamTricode, city: t.teamCity, name: t.teamName });

export function parseSchedule(json) {
  const s = json.leagueSchedule;
  const season = s.seasonYear; // '2026-27'
  const teams = new Map();
  const games = [];
  for (const d of s.gameDates) {
    for (const g of d.games) {
      const season_type = seasonTypeOf(g.gameId);
      if (!KEEP.has(season_type)) continue;
      // Unset playoff slots have teamId 0.
      if (!g.homeTeam.teamId || !g.awayTeam.teamId) continue;
      for (const t of [g.homeTeam, g.awayTeam]) teams.set(t.teamId, teamRow(t));
      games.push({
        game_id: g.gameId,
        season,
        season_type,
        game_date: g.gameDateEst.slice(0, 10),
        start_time: g.gameDateTimeUTC,
        home_team_id: g.homeTeam.teamId,
        away_team_id: g.awayTeam.teamId,
        home_score: g.gameStatus === 1 ? null : g.homeTeam.score,
        away_score: g.gameStatus === 1 ? null : g.awayTeam.score,
        status: g.gameStatus,
        label: g.gameLabel || null,
      });
    }
  }
  return { season, teams: [...teams.values()], games };
}

// game: the core.games row for this game (season, date, type).
export function parseBoxscore(json, game) {
  const b = json.game;
  const players = [];
  const lines = [];
  for (const t of [b.homeTeam, b.awayTeam]) {
    for (const p of t.players ?? []) {
      players.push({
        player_id: p.personId,
        first_name: p.firstName ?? '',
        last_name: p.familyName ?? '',
        full_name: p.name ?? `${p.firstName} ${p.familyName}`.trim(),
        // Box scores give a position only for starters (PG, SF..); map to the
        // player index's G/F/C. Used only for new players (see ingest/run.mjs).
        position: { PG: 'G', SG: 'G', SF: 'F', PF: 'F', C: 'C' }[p.position] ?? null,
        jersey: p.jerseyNum || null,
      });
      const played = p.played === '1';
      const s = p.statistics ?? {};
      const n = (k) => (played ? s[k] ?? 0 : null);
      lines.push({
        game_id: game.game_id,
        player_id: p.personId,
        team_id: t.teamId,
        season: game.season,
        season_type: game.season_type,
        game_date: game.game_date,
        played,
        dnp_reason: played ? null : p.notPlayingReason ?? (p.status === 'INACTIVE' ? 'INACTIVE' : 'DNP'),
        dnp_detail: played ? null : p.notPlayingDescription ?? null,
        starter: p.starter === '1',
        minutes: played ? parseMinutes(s.minutes) : null,
        pts: n('points'),
        fgm: n('fieldGoalsMade'),
        fga: n('fieldGoalsAttempted'),
        tpm: n('threePointersMade'),
        tpa: n('threePointersAttempted'),
        ftm: n('freeThrowsMade'),
        fta: n('freeThrowsAttempted'),
        oreb: n('reboundsOffensive'),
        dreb: n('reboundsDefensive'),
        reb: n('reboundsTotal'),
        ast: n('assists'),
        stl: n('steals'),
        blk: n('blocks'),
        tov: n('turnovers'),
        pf: n('foulsPersonal'),
        tf: n('foulsTechnical'),
        source: 'nba_cdn',
      });
    }
  }
  return {
    teams: [teamRow(b.homeTeam), teamRow(b.awayTeam)],
    players,
    lines,
    final: b.gameStatus === 3,
    home_score: b.homeTeam.score,
    away_score: b.awayTeam.score,
  };
}

// Fouls per player from a play-by-play payload, counted the way ESPN fantasy
// counts them (checked Dec 21, 2026 against ESPN's own game lines, 9,504 of
// them): Map player id -> { tf, ff, ej, dq }.
//   tf  technicals, flopping included (the box score leaves those out), but
//       not defensive 3-seconds
//   ff  flagrant fouls (not in the box score)
//   ej  ejections (not in the box score); two technicals always count as one
//   dq  fouled out: 6 personals, unless the last one was a charge or a flagrant
export function parseFouls(json) {
  const out = new Map();
  const last = new Map();
  const add = (id, k) => { const o = out.get(id) ?? { tf: 0, ff: 0, ej: 0, dq: 0 }; o[k]++; out.set(id, o); };
  for (const a of json?.game?.actions ?? []) {
    const id = a.personId, d = a.descriptor ?? '';
    if (!id) continue;
    if (a.actionType === 'ejection') add(id, 'ej');
    if (a.actionType !== 'foul') continue;
    if (a.subType === 'technical') { if (d !== 'defensive-3-second') add(id, 'tf'); continue; }
    if (a.subType !== 'personal' && a.subType !== 'offensive') continue;
    if (/^flagrant/i.test(d)) add(id, 'ff');
    last.set(id, { n: (last.get(id)?.n ?? 0) + 1, counts: d !== 'charge' && !/^flagrant/i.test(d) });
  }
  for (const [id, f] of last) if (f.n >= 6 && f.counts) add(id, 'dq');
  for (const o of out.values()) if (o.tf >= 2 && !o.ej) o.ej = 1;
  return out;
}
