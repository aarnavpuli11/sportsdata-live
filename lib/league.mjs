// Connected fantasy leagues (Sleeper and public ESPN), shared by the server
// route (/api/league, which fetches and normalises) and the browser (which
// projects with the ranking engine). No dependencies beyond lib/scoring.
//
// Normalised league:
//   { src, id, name, season, kind: 'points'|'categories'|'unknown',
//     scoring: { w, unsupported: [{ key, label, points }] }, slots, regWeeks, week,
//     weekStarted (false = the current week has not begun; null = unknown),
//     teams: [{ id, name, owner, ownerId, w, l, t, pf, pa, players: [{ ext, pid, name }] }],
//     schedule: [{ week, a, b, pa, pb }]   b null = bye; pa/pb null = not played yet
//     activity: [{ at, kind: 'add'|'drop'|'trade', team, pid, name }] | null }
// Nothing is invented: a value the app does not give stays null and the site
// says so.
import { STAT_KEYS } from './scoring.mjs';

// ---------- scoring ----------
// Sleeper NBA scoring_settings keys -> site stat keys.
export const SLEEPER_STAT = {
  pts: 'pts', reb: 'reb', ast: 'ast', stl: 'stl', blk: 'blk', to: 'tov', tpm: 'tpm', tpa: 'tpa',
  fgm: 'fgm', fga: 'fga', fgmi: 'fgmiss', tpmi: 'tpmiss', ftm: 'ftm', fta: 'fta', ftmi: 'ftmiss',
  oreb: 'oreb', dreb: 'dreb', pf: 'pf', tf: 'tech', ff: 'ff', dd: 'dd', td: 'td', qd: 'qd',
  bonus_pt_40p: 'p40', bonus_pt_50p: 'p50', bonus_ast_15p: 'a15', bonus_reb_20p: 'r20', gp: 'gp', gs: 'gs', min: 'min',
};
// Names for Sleeper scoring the site does not track.
const SLEEPER_STAT_NAME = { plus_minus: 'Plus/minus', blk_stl: 'Blocks + steals', pts_reb: 'Points + rebounds', pts_ast: 'Points + assists', reb_ast: 'Rebounds + assists', pts_reb_ast: 'Points + rebounds + assists' };
// ESPN basketball stat ids -> site stat keys, and names for the ones the site
// does not score: averages and ratios, which are not a count per game.
const ESPN_STAT = { 0: 'pts', 1: 'blk', 2: 'stl', 3: 'ast', 4: 'oreb', 5: 'dreb', 6: 'reb', 7: 'ej', 8: 'ff', 9: 'pf', 10: 'tech', 11: 'tov', 12: 'dq', 13: 'fgm', 14: 'fga', 15: 'ftm', 16: 'fta', 17: 'tpm', 18: 'tpa', 23: 'fgmiss', 24: 'ftmiss', 25: 'tpmiss', 37: 'dd', 38: 'td', 39: 'qd', 40: 'min', 41: 'gs', 42: 'gp', 43: 'tw' };
const ESPN_STAT_NAME = { 19: 'FG%', 20: 'FT%', 21: '3P%', 22: 'Effective FG%', 26: 'Assists per game', 27: 'Blocks per game', 28: 'Minutes per game', 29: 'Points per game', 30: 'Rebounds per game', 31: 'Steals per game', 32: 'Turnovers per game', 33: '3-pointers per game', 34: 'Points per minute', 35: 'Assist-to-turnover ratio', 36: 'Steal-to-turnover ratio', 44: 'Free throw rate' };

// [[key, points]] -> { w (every site stat), unsupported }. Points the site
// cannot score are listed, never silently dropped.
export function scoringFrom(pairs, map, names = {}) {
  const w = Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
  const unsupported = [];
  for (const [key, pts] of pairs) {
    const v = Number(pts);
    if (!Number.isFinite(v) || v === 0) continue;
    const k = map[key];
    if (k) w[k] += v; else unsupported.push({ key: String(key), label: names[key] ?? String(key), points: v });
  }
  return { w, unsupported };
}
// League scoring -> a site scoring profile (the "Use this league's scoring" button).
export const leagueProfile = (scoring) => ({ preset: 'custom', w: { ...scoring.w }, on: Object.fromEntries(STAT_KEYS.map((k) => [k, true])), stack: true });

const n0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const nn = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// ---------- Sleeper ----------
// raw: { state, league, rosters, users, matchups: { [week]: [...] }, transactions: [...] }
// ids: Map sleeper player id -> { pid, name }
// A league's name, or a clean fallback when Sleeper gives none (null or blank).
export const sleeperName = (n) => (typeof n === 'string' && n.trim() ? n.trim() : 'Sleeper league');
export function parseSleeper(raw, ids = new Map()) {
  const { league: L, rosters = [], users = [], matchups = {}, transactions = null, state = {} } = raw;
  const userBy = new Map(users.map((u) => [u.user_id, u]));
  const starting = startingSlots(L.roster_positions);
  const pl = (ext, r) => { const m = ids.get(String(ext)); return { ext: String(ext), pid: m?.pid ?? null, name: m?.name ?? null, slot: r ? sleeperSlot(r, ext, starting) : null }; };
  const teams = rosters.map((r) => {
    const u = userBy.get(r.owner_id), s = r.settings ?? {};
    return {
      id: r.roster_id,
      name: u?.metadata?.team_name?.trim() || u?.display_name?.trim() || `Team ${r.roster_id}`,
      owner: u?.display_name ?? null,
      ownerId: r.owner_id ?? null,
      coOwners: r.co_owners ?? [],
      w: n0(s.wins), l: n0(s.losses), t: n0(s.ties),
      pf: n0(s.fpts) + n0(s.fpts_decimal) / 100,
      pa: n0(s.fpts_against) + n0(s.fpts_against_decimal) / 100,
      players: (r.players ?? []).map((ext) => pl(ext, r)),
    };
  });
  const schedule = [];
  for (const [wk, list] of Object.entries(matchups)) {
    const by = new Map();
    for (const m of list ?? []) {
      if (m.matchup_id == null) { schedule.push({ week: +wk, a: m.roster_id, b: null, pa: nn(m.points), pb: null }); continue; }
      (by.get(m.matchup_id) ?? by.set(m.matchup_id, []).get(m.matchup_id)).push(m);
    }
    for (const [x, y] of by.values()) if (x && y) schedule.push({ week: +wk, a: x.roster_id, b: y.roster_id, pa: nn(x.points), pb: nn(y.points) });
  }
  const pw = n0(L.settings?.playoff_week_start);
  const scoring = scoringFrom(Object.entries(L.scoring_settings ?? {}), SLEEPER_STAT, SLEEPER_STAT_NAME);
  // Sleeper NBA leagues score points; a league with no point values at all is left as unknown.
  const scored = Object.values(scoring.w).some((v) => v !== 0) || teams.some((t) => t.pf > 0);
  return {
    src: 'sleeper', id: String(L.league_id), name: sleeperName(L.name), season: L.season ?? null, status: L.status ?? null,
    kind: scored ? 'points' : 'unknown',
    scoring,
    slots: starting.length || null,
    lineups: 'current',   // Sleeper shares one lineup: the one set now
    regWeeks: pw > 1 ? pw - 1 : null,
    week: nn(state.display_week ?? state.week),
    weekStarted: null,
    teams, schedule: schedule.sort((a, b) => a.week - b.week),
    activity: transactions ? sleeperActivity(transactions, ids) : null,
  };
}
export function sleeperActivity(txs, ids = new Map()) {
  const out = [];
  for (const t of txs ?? []) {
    if (t.status && t.status !== 'complete') continue;
    const at = t.status_updated || t.created ? new Date(t.status_updated || t.created).toISOString() : null;
    const name = (ext) => ids.get(String(ext)) ?? { pid: null, name: null }, tx = t.transaction_id != null ? String(t.transaction_id) : null;
    for (const [ext, team] of Object.entries(t.adds ?? {})) out.push({ at, kind: t.type === 'trade' ? 'trade' : 'add', team, ...(t.type === 'trade' ? { from: t.drops?.[ext] ?? null } : {}), tx, ...name(ext) });
    if (t.type !== 'trade') for (const [ext, team] of Object.entries(t.drops ?? {})) out.push({ at, kind: 'drop', team, tx, ...name(ext) });
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

// ---------- ESPN ----------
// data: the league call (views mTeam, mRoster, mMatchupScore, mSettings, mStatus);
// tx: the transactions call (view mTransactions2) or null; ids: Map ESPN player id -> { pid, name }.
const ESPN_BENCH = new Set(['12', '13']);  // bench, injured reserve
export function parseEspn(data, tx = null, ids = new Map()) {
  const S = data.settings ?? {};
  const members = new Map((data.members ?? []).map((m) => [m.id, m]));
  const teams = (data.teams ?? []).map((t) => {
    const o = members.get(t.primaryOwner ?? t.owners?.[0]), r = t.record?.overall ?? {};
    return {
      id: t.id,
      name: t.name || [t.location, t.nickname].filter(Boolean).join(' ') || t.abbrev || `Team ${t.id}`,
      owner: o ? o.displayName || [o.firstName, o.lastName].filter(Boolean).join(' ') : null,
      ownerId: t.primaryOwner ?? null,
      w: n0(r.wins), l: n0(r.losses), t: n0(r.ties), pf: n0(r.pointsFor), pa: n0(r.pointsAgainst),
      players: (t.roster?.entries ?? []).map((e) => {
        const ext = String(e.playerId ?? e.playerPoolEntry?.player?.id ?? ''), m = ids.get(ext);
        return { ext, pid: m?.pid ?? null, name: e.playerPoolEntry?.player?.fullName ?? m?.name ?? null, slot: espnSlot(e.lineupSlotId) };
      }),
    };
  });
  const regWeeks = nn(S.scheduleSettings?.matchupPeriodCount);
  const cur = nn(data.status?.currentMatchupPeriod);
  // Has the league's scoring begun? (A league created mid-season starts on firstScoringPeriod.)
  const started = !(nn(data.scoringPeriodId) != null && nn(data.status?.firstScoringPeriod) != null && data.scoringPeriodId < data.status.firstScoringPeriod);
  const schedule = (data.schedule ?? [])
    .filter((m) => (m.playoffTierType ?? 'NONE') === 'NONE' && (!regWeeks || m.matchupPeriodId <= regWeeks))
    .map((m) => {
      const done = m.winner && m.winner !== 'UNDECIDED';
      const pts = (side) => (side ? nn(side.totalPointsLive ?? side.totalPoints) : null);
      // A score counts once the week is decided, or for the week in play.
      // Weeks before a league's first week (it started mid-season) stay null.
      const live = done || (m.matchupPeriodId === cur && started);
      return { week: m.matchupPeriodId, a: m.home?.teamId ?? null, b: m.away?.teamId ?? null, pa: live ? pts(m.home) : null, pb: live ? pts(m.away) : null };
    })
    .filter((m) => m.a != null)
    .sort((a, b) => a.week - b.week);
  const type = String(S.scoringSettings?.scoringType ?? '');
  const items = (S.scoringSettings?.scoringItems ?? []).map((i) => [i.statId, i.points]);
  const slots = Object.entries(S.rosterSettings?.lineupSlotCounts ?? {}).filter(([k]) => !ESPN_BENCH.has(k)).reduce((a, [, v]) => a + n0(v), 0);
  return {
    src: 'espn', id: String(data.id), name: S.name ?? 'ESPN league', season: data.seasonId ?? null, status: null,
    kind: /POINTS/.test(type) ? 'points' : /CATEGOR|ROTO/.test(type) ? 'categories' : 'unknown',
    scoring: scoringFrom(items, ESPN_STAT, ESPN_STAT_NAME),
    slots: slots || null,
    regWeeks,
    week: cur,
    weekStarted: started,
    scoringPeriod: nn(data.scoringPeriodId),
    lineups: 'daily',     // ESPN keeps a lineup per day (/api/league?…&lineup=1)
    teams, schedule,
    activity: tx ? espnActivity(tx, ids) : null,
  };
}
// ESPN activity from the league's transactions (view mTransactions2; the
// league message board stays private even in public leagues). Executed
// transactions only; lineup moves are left out.
export function espnActivity(tx, ids = new Map()) {
  const out = [], seen = new Set();
  for (const t of tx?.transactions ?? []) {
    if (t.status !== 'EXECUTED') continue;
    if (t.id != null) { if (seen.has(t.id)) continue; seen.add(t.id); }
    const ms = t.processDate ?? t.proposedDate, at = ms ? new Date(ms).toISOString() : null;
    for (const it of t.items ?? []) {
      const kind = it.type === 'ADD' ? 'add' : it.type === 'DROP' ? 'drop' : it.type === 'TRADE' ? 'trade' : null;
      if (!kind) continue;
      const team = kind === 'drop' ? it.fromTeamId : it.toTeamId;
      out.push({ at, kind, team: team || null, ...(kind === 'trade' ? { from: it.fromTeamId || null } : {}), tx: t.id != null ? String(t.id) : null, ...(ids.get(String(it.playerId)) ?? { pid: null, name: null }) });
    }
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

// ---------- lineup slots ----------
// A player's slot on a given day: a starting slot ('PG', 'G', 'UTIL'…), 'BE'
// (bench) or 'IR'. Only starters score; bench and IR never do.
export const isStarter = (slot) => slot != null && slot !== 'BE' && slot !== 'IR';
// Order starters are listed in (anything else after these, then bench, IR).
const SLOT_ORDER = ['PG', 'SG', 'G', 'SG/SF', 'G/F', 'SF', 'PF', 'F', 'PF/C', 'F/C', 'C', 'UTIL', 'FLEX', 'BE', 'IR'];
export const slotRank = (slot) => { const i = SLOT_ORDER.indexOf(slot); return i < 0 ? SLOT_ORDER.length - 3 : i; };

// Sleeper: roster_positions lists the starting slots in order, then bench
// (BN) and IR; a roster's `starters` follows that order ('0' = empty slot),
// `reserve` is its IR, everyone else is on the bench.
export const startingSlots = (positions) => (positions ?? []).filter((p) => p !== 'BN' && p !== 'IR');
export function sleeperSlot(r, ext, starting) {
  const i = (r.starters ?? []).map(String).indexOf(String(ext));
  if (i >= 0) return starting[i] ?? 'UTIL';
  if ((r.reserve ?? []).map(String).includes(String(ext))) return 'IR';
  return 'BE';
}

// ESPN basketball lineup slot ids.
const ESPN_SLOT = { 0: 'PG', 1: 'SG', 2: 'SF', 3: 'PF', 4: 'C', 5: 'G', 6: 'F', 7: 'SG/SF', 8: 'G/F', 9: 'PF/C', 10: 'F/C', 11: 'UTIL', 12: 'BE', 13: 'IR' };
export const espnSlot = (id) => (id == null ? null : ESPN_SLOT[id] ?? 'FLEX');
// One day's lineups from an ESPN mRoster call (?view=mRoster&scoringPeriodId=N):
// { [teamId]: { [ESPN player id]: slot } }.
export function espnSlots(data) {
  const out = {};
  for (const t of data?.teams ?? []) {
    const m = (out[t.id] = {});
    for (const e of t.roster?.entries ?? []) {
      const ext = String(e.playerId ?? e.playerPoolEntry?.player?.id ?? '');
      if (ext) m[ext] = espnSlot(e.lineupSlotId);
    }
  }
  return out;
}
// ESPN numbers its scoring periods one per calendar day from the season's
// first game day (days without games are skipped, not renumbered). anchor:
// one known { period, date } from ESPN's pro schedule (view
// proTeamSchedules_wl); dayOf(ms) gives an instant's Eastern day.
export function espnAnchor(sched, dayOf) {
  for (const t of sched?.settings?.proTeams ?? []) {
    for (const [p, games] of Object.entries(t.proGamesByScoringPeriod ?? {})) {
      const g = games?.[0];
      if (g?.date && Number(p) > 0) return { period: Number(p), date: dayOf(g.date) };
    }
  }
  return null;
}
export const espnPeriod = (anchor, date, diff) => anchor.period + diff(anchor.date, date);

// The matchup week, day by day, for one team's players.
//   dates:  the week's days ('YYYY-MM-DD', Monday first)
//   slotOf(p, date) -> slot | null       (null = not known that day)
//   gameOf(p, date) -> his NBA game that day | null
//   pointsOf(p, date, game) -> { pts, actual, played, chance }
//     actual: the game is over and pts is his real score (played = he played);
//     otherwise pts is a projection and chance the probability he plays.
// A day counts only starters whose team plays that day. Benched (BE) players
// with a game are points left on the bench; IR is neither.
export function lineupWeek(players, dates, { slotOf, gameOf, pointsOf, slots = null }) {
  const days = dates.map((date) => {
    const rows = players.map((p) => {
      const slot = slotOf(p, date), game = gameOf(p, date) ?? null;
      const pt = game ? pointsOf(p, date, game) : null;
      const plays = !!game && (pt?.actual ? !!pt.played : (pt?.chance ?? 1) > 0);
      return { p, slot, starter: isStarter(slot), game, plays, pts: game ? pt?.pts ?? 0 : 0, actual: !!pt?.actual, played: !!pt?.actual && !!pt.played, chance: game ? pt?.chance ?? (pt?.actual ? (pt.played ? 1 : 0) : 1) : 0 };
    });
    const st = rows.filter((r) => r.starter), be = rows.filter((r) => r.slot === 'BE' && r.plays);
    const counted = st.filter((r) => r.game);
    return {
      date, rows,
      slots: slots ?? st.length, starters: st.length,
      active: st.filter((r) => r.plays).length,
      proj: counted.reduce((a, r) => a + r.pts, 0),
      actual: counted.filter((r) => r.actual).reduce((a, r) => a + r.pts, 0),
      benchGames: be.length, benchPts: be.reduce((a, r) => a + r.pts, 0),
    };
  });
  const sum = (k) => days.reduce((a, d) => a + d[k], 0);
  return { days, week: { proj: sum('proj'), actual: sum('actual'), active: sum('active'), slots: sum('slots'), benchGames: sum('benchGames'), benchPts: sum('benchPts') } };
}

// ---------- the league's draft (draft hindsight on My team) ----------
// Both apps, normalised:
//   { state: 'done'|'open'|'none', type: 'snake'|'linear'|'auction', slots,
//     picks: [{ pick, round, team, ext, pid, name, keeper }] }
// pick is the overall number in the order players really went; slots the
// league's starting slots. An auction has no such order (anyone could bid on
// anyone), so its type is kept for the site to say so.
export function parseSleeperDraft(draft, picks, league, ids = new Map()) {
  const slots = startingSlots(league?.roster_positions);
  if (!draft) return { state: 'none', type: null, slots, picks: [] };
  const rosterAt = draft.slot_to_roster_id ?? {};
  const list = (picks ?? []).filter((p) => p.player_id && nn(p.pick_no) != null).map((p) => {
    const m = ids.get(String(p.player_id)), full = [p.metadata?.first_name, p.metadata?.last_name].filter(Boolean).join(' ');
    return { pick: +p.pick_no, round: nn(p.round), team: p.roster_id ?? rosterAt[p.draft_slot] ?? null, ext: String(p.player_id), pid: m?.pid ?? null, name: m?.name ?? (full || null), keeper: !!p.is_keeper };
  });
  return { state: draft.status === 'complete' && list.length ? 'done' : 'open', type: ['auction', 'linear'].includes(draft.type) ? draft.type : 'snake', slots, picks: list.sort((a, b) => a.pick - b.pick) };
}
// data: the league call with views mDraftDetail and mSettings.
export function parseEspnDraft(data, ids = new Map()) {
  const S = data?.settings ?? {}, D = data?.draftDetail;
  const slots = Object.entries(S.rosterSettings?.lineupSlotCounts ?? {}).filter(([k]) => !ESPN_BENCH.has(k)).flatMap(([k, n]) => Array(n0(n)).fill(espnSlot(k)));
  const list = (D?.picks ?? []).filter((p) => p.playerId > 0 && nn(p.overallPickNumber) != null).map((p) => {
    const m = ids.get(String(p.playerId));
    return { pick: +p.overallPickNumber, round: nn(p.roundId), team: p.teamId ?? null, ext: String(p.playerId), pid: m?.pid ?? null, name: m?.name ?? null, keeper: !!p.keeper };
  });
  return { state: D?.drafted && list.length ? 'done' : D?.drafted ? 'none' : 'open', type: S.draftSettings?.type === 'AUCTION' ? 'auction' : 'snake', slots, picks: list.sort((a, b) => a.pick - b.pick) };
}

// ---------- standings and projection ----------
// Standings as the app reports them: wins, then fewer losses, then points for.
export function standings(lg) {
  return [...lg.teams].sort((a, b) => b.w + b.t / 2 - (a.w + a.t / 2) || a.l - b.l || b.pf - a.pf).map((t, i) => ({ ...t, rank: i + 1 }));
}
export const winPct = (t) => { const g = t.w + t.l + t.t; return g ? (t.w + t.t / 2) / g : null; };

// Standard normal CDF (Abramowitz–Stegun 7.1.26, error < 1.5e-7).
export function phi(x) {
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z);
  const e = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + e) : 0.5 * (1 - e);
}

const PROJ_ERR = 0.1;
// One team's expected points and variance for a full week, from the ranking
// engine's evaluations under the league's scoring: per player, projected FP/G
// × news × his expected games left spread over the NBA weeks left; only the
// best `slots` players count (the starting lineup). sdOf(pid) is his
// game-to-game spread under the same scoring.
export function teamWeek(team, { evals, sdOf, nbaWeeks, slots }) {
  const rows = [];
  for (const p of team.players) {
    const e = p.pid != null ? evals.get(p.pid) : null;
    if (!e) continue;
    const per = e.proj * (1 + e.adj), gpw = nbaWeeks > 0 ? Math.max(0, e.G - e.E) / nbaWeeks : 0;
    const sd = sdOf(p.pid, per);
    rows.push({ pid: p.pid, mu: per * gpw, v: gpw * sd * sd });
  }
  rows.sort((a, b) => b.mu - a.mu);
  const top = slots ? rows.slice(0, slots) : rows;
  const mu = top.reduce((a, r) => a + r.mu, 0);
  // Game-to-game swings plus the projection's own error (taken as ±10% of
  // the team's week: injuries, minutes and lineup calls it cannot see).
  return { mu, v: top.reduce((a, r) => a + r.v, 0) + (PROJ_ERR * mu) ** 2, counted: top.length };
}

// Projected record and finish for every team. frac = share of the current
// week still to play (0..1). Weeks with no pairings on file are played
// against the league-average team. Points leagues only.
export function projectLeague(lg, { evals, sdOf, nbaWeeks, frac = 1 }) {
  if (lg.kind !== 'points') return { ok: false, why: lg.kind === 'categories' ? 'categories' : 'unknown' };
  const table = standings(lg);
  const tw = new Map(lg.teams.map((t) => [t.id, teamWeek(t, { evals, sdOf, nbaWeeks, slots: lg.slots })]));
  const avg = [...tw.values()].reduce((a, x) => a + x.mu, 0) / Math.max(1, tw.size);
  const avgV = [...tw.values()].reduce((a, x) => a + x.v, 0) / Math.max(1, tw.size);
  const P = new Map(table.map((t) => [t.id, { w: t.w + t.t / 2, l: t.l + t.t / 2, pf: t.pf }]));
  const cur = lg.week ?? 0, last = lg.regWeeks ?? cur;
  const matchups = new Map();
  for (const m of lg.schedule) (matchups.get(m.week) ?? matchups.set(m.week, []).get(m.week)).push(m);
  const current = [];   // every matchup of the current week, with its projection
  const play = (a, b, muA, vA, muB, vB) => {
    const p = phi((muA - muB) / Math.sqrt(Math.max(1e-6, vA + vB)));
    const A = P.get(a); if (A) { A.w += p; A.l += 1 - p; A.pf += muA; }
    const B = b != null ? P.get(b) : null; if (B) { B.w += 1 - p; B.l += p; B.pf += muB; }
    return p;
  };
  if (!lg.regWeeks || cur > last) return { ok: true, over: true, teams: table.map((t) => ({ id: t.id, w: t.w + t.t / 2, l: t.l + t.t / 2, pf: t.pf, rank: t.rank })), weekly: Object.fromEntries(tw) };
  for (let wk = Math.max(1, cur); wk <= last; wk++) {
    const f = wk === cur ? frac : 1, list = matchups.get(wk);
    if (list?.length) {
      for (const m of list) {
        if (m.b == null) continue;
        const A = tw.get(m.a), B = tw.get(m.b); if (!A || !B) continue;
        const muA = (wk === cur ? m.pa ?? 0 : 0) + A.mu * f, muB = (wk === cur ? m.pb ?? 0 : 0) + B.mu * f;
        const p = play(m.a, m.b, muA, A.v * f, muB, B.v * f);
        if (wk === cur) current.push({ ...m, muA, muB, p });
      }
    } else {
      for (const [id, x] of tw) play(id, null, x.mu * f, x.v * f, avg * f, avgV * f);
    }
  }
  const teams = [...P].map(([id, r]) => ({ id, ...r })).sort((a, b) => b.w - a.w || b.pf - a.pf).map((t, i) => ({ ...t, rank: i + 1 }));
  return { ok: true, over: false, teams, current, vsAverage: !lg.schedule.some((m) => m.week > cur), weekly: Object.fromEntries(tw) };
}

// "https://fantasy.espn.com/basketball/league?leagueId=123456" or "123456" -> "123456".
export function espnLeagueId(s) {
  const t = String(s ?? '').trim();
  const m = /[?&]leagueId=(\d{1,12})\b/.exec(t) ?? /^(\d{1,12})$/.exec(t);
  return m ? m[1] : null;
}
export const SLEEPER_USER = /^[A-Za-z0-9_]{2,40}$/;
export const SLEEPER_LEAGUE = /^\d{6,25}$/;
