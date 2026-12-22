// Fetches a connected league from Sleeper or ESPN and normalises it
// (lib/league.mjs). Nothing here is stored: the username or league id comes in
// with the request and goes out to the app; the answer is cached by the CDN.
import { asPublic } from './db.mjs';
import { sleeperName, parseSleeper, parseEspn, parseSleeperDraft, parseEspnDraft, sleeperActivity, espnActivity, espnSlots, espnAnchor, espnPeriod } from '../league.mjs';
import { etDay, addDays, dayDiff, weekOf } from '../et.mjs';

const SLEEPER = 'https://api.sleeper.app/v1';
const ESPN = 'https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba';
const UA = { 'User-Agent': 'Mozilla/5.0 SportsData Live', Accept: 'application/json' };

export class LeagueError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function getJson(url, headers = {}) {
  let r;
  try { r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(12_000), cache: 'no-store' }); } catch { throw new LeagueError(502, 'The fantasy app did not answer. Try again in a minute.'); }
  if (r.status === 404) return null;
  if (r.status === 401 || r.status === 403) throw new LeagueError(403, 'private');
  if (!r.ok) throw new LeagueError(502, `The fantasy app answered with an error (${r.status}). Try again later.`);
  return r.json();
}

// Run fn over items, at most `limit` at a time.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// source -> Map ext id -> { pid, name } for the given ids (public view).
async function idMap(source, ext) {
  if (!ext.length) return new Map();
  // A database without the 20261215 migration yet: no ids, so every player
  // shows as "not on the board" instead of the whole league failing.
  const rows = await asPublic((sql) => sql.savepoint((sp) => sp`select ext_id, name, player_id from public.player_ext_ids where source = ${source} and ext_id in ${sp(ext)}`)
    .catch((e) => { if (e.code === '42P01') return []; throw e; }));
  return new Map(rows.map((r) => [r.ext_id, { pid: r.player_id, name: r.name }]));
}

// ESPN's season id is the year the NBA season ends in (2026-27 -> 2027).
const espnSeason = (d = new Date()) => (d.getUTCMonth() >= 8 ? d.getUTCFullYear() + 1 : d.getUTCFullYear());

// ---------- Sleeper ----------
export async function sleeperUser(username) {
  const [u, state] = await Promise.all([getJson(`${SLEEPER}/user/${encodeURIComponent(username)}`), getJson(`${SLEEPER}/state/nba`)]);
  if (!u?.user_id) throw new LeagueError(404, 'No Sleeper user by that name.');
  const season = state?.league_season ?? state?.season;
  const leagues = (await getJson(`${SLEEPER}/user/${u.user_id}/leagues/nba/${encodeURIComponent(season)}`)) ?? [];
  return {
    user: { id: u.user_id, name: u.display_name ?? username },
    season,
    leagues: leagues.map((l) => ({ id: String(l.league_id), name: sleeperName(l.name), teams: l.total_rosters ?? null, status: l.status ?? null })),
  };
}

export async function sleeperLeague(id) {
  const [league, state] = await Promise.all([getJson(`${SLEEPER}/league/${id}`), getJson(`${SLEEPER}/state/nba`)]);
  if (!league || league.sport && league.sport !== 'nba') throw new LeagueError(404, 'No Sleeper NBA league with that id.');
  const [rosters, users] = await Promise.all([getJson(`${SLEEPER}/league/${id}/rosters`), getJson(`${SLEEPER}/league/${id}/users`)]);
  const pw = Number(league.settings?.playoff_week_start) || 0;
  const week = Number(state?.display_week ?? state?.week) || 1;
  // Every regular-season week (past scores and future pairings), capped at 30 calls.
  const weeks = Array.from({ length: Math.min(30, pw > 1 ? pw - 1 : week) }, (_, i) => i + 1);
  const mm = await mapLimit(weeks, 6, (w) => getJson(`${SLEEPER}/league/${id}/matchups/${w}`).catch(() => null));
  const matchups = Object.fromEntries(weeks.map((w, i) => [w, mm[i] ?? []]));
  const tx = await mapLimit([week, week - 1].filter((w) => w > 0), 2, (w) => getJson(`${SLEEPER}/league/${id}/transactions/${w}`).catch(() => null));
  const transactions = tx.every((t) => t == null) ? null : tx.flatMap((t) => t ?? []);
  const ext = new Set();
  for (const r of rosters ?? []) for (const p of r.players ?? []) ext.add(String(p));
  for (const t of transactions ?? []) for (const k of [...Object.keys(t.adds ?? {}), ...Object.keys(t.drops ?? {})]) ext.add(String(k));
  const ids = await idMap('sleeper', [...ext]);
  return parseSleeper({ league, rosters: rosters ?? [], users: users ?? [], matchups, transactions, state: state ?? {} }, ids);
}

// ---------- ESPN (public leagues only; no cookies are ever sent) ----------
const ESPN_VIEWS = ['mTeam', 'mRoster', 'mMatchupScore', 'mSettings', 'mStatus'];
export async function espnLeague(id) {
  const season = espnSeason();
  const base = `${ESPN}/seasons/${season}/segments/0/leagues/${id}`;
  let data;
  try {
    data = await getJson(`${base}?${ESPN_VIEWS.map((v) => `view=${v}`).join('&')}`);
  } catch (e) {
    if (e.status === 403) throw new LeagueError(403, 'This ESPN league is private. Ask the league manager to make it public (League settings → Basic settings → Make league viewable to public), then try again.');
    throw e;
  }
  if (!data?.teams) throw new LeagueError(404, `No ESPN basketball league ${id} for the ${season - 1}-${String(season).slice(2)} season.`);
  // Recent adds, drops and trades. Optional: the board works without them.
  const tx = await getJson(`${base}?view=mTransactions2${data.scoringPeriodId ? `&scoringPeriodId=${data.scoringPeriodId}` : ''}`).catch(() => null);
  const ext = new Set();
  for (const t of data.teams) for (const e of t.roster?.entries ?? []) ext.add(String(e.playerId));
  for (const t of tx?.transactions ?? []) for (const it of t.items ?? []) if (it.playerId != null) ext.add(String(it.playerId));
  const ids = await idMap('espn', [...ext]);
  return parseEspn(data, tx, ids);
}

// ---------- daily lineups (My team's Weekly lineup) ----------
// ESPN keeps every team's lineup per scoring period (one a day). For the
// current Monday–Sunday week: one mRoster call per day, 4 at a time. Past days
// are the lineups that were set; later days are as set now (ESPN carries the
// lineup forward until it is changed). Which period is which day comes from
// ESPN's public NBA schedule, read at most twice a day per server.
let ANCHOR = null;   // { season, at, anchor }
async function periodAnchor(season) {
  if (ANCHOR && ANCHOR.season === season && Date.now() - ANCHOR.at < 12 * 3600e3) return ANCHOR.anchor;
  const sched = await getJson(`${ESPN}/seasons/${season}?view=proTeamSchedules_wl`);
  const anchor = espnAnchor(sched, etDay);
  if (!anchor) throw new LeagueError(502, 'ESPN did not share its NBA schedule. Try again later.');
  ANCHOR = { season, at: Date.now(), anchor };
  return anchor;
}
export async function espnLineups(id) {
  const season = espnSeason(), base = `${ESPN}/seasons/${season}/segments/0/leagues/${id}`;
  const wk = weekOf(etDay()), dates = Array.from({ length: 7 }, (_, i) => addDays(wk.start, i));
  const anchor = await periodAnchor(season);
  const periods = dates.map((d) => espnPeriod(anchor, d, dayDiff));
  const got = await mapLimit(periods, 4, async (p) => {
    if (p < 1) return null;
    try { return await getJson(`${base}?view=mRoster&scoringPeriodId=${p}`); } catch (e) {
      if (e.status === 403) throw new LeagueError(403, 'This ESPN league is private.');
      return null;
    }
  });
  return { week: wk, days: dates.map((date, i) => ({ date, period: periods[i], slots: got[i]?.teams ? espnSlots(got[i]) : null })) };
}

// ---------- whole-season activity (League activity page) ----------
// Fetched only when someone opens that page, so the league itself stays one
// quick load. Sleeper keeps transactions per week; ESPN per scoring period
// (a day), so ESPN takes one call a day of the season, 8 at a time.
export async function sleeperHistory(id) {
  const [league, state] = await Promise.all([getJson(`${SLEEPER}/league/${id}`), getJson(`${SLEEPER}/state/nba`)]);
  if (!league || league.sport && league.sport !== 'nba') throw new LeagueError(404, 'No Sleeper NBA league with that id.');
  const week = Number(state?.display_week ?? state?.week) || 1;
  const weeks = Array.from({ length: Math.min(30, Math.max(1, week)) }, (_, i) => i + 1);
  const tx = await mapLimit(weeks, 6, (w) => getJson(`${SLEEPER}/league/${id}/transactions/${w}`).catch(() => null));
  if (tx.every((t) => t == null)) return { activity: null };
  const all = tx.flatMap((t) => t ?? []), ext = new Set();
  for (const t of all) for (const k of [...Object.keys(t.adds ?? {}), ...Object.keys(t.drops ?? {})]) ext.add(String(k));
  return { activity: sleeperActivity(all, await idMap('sleeper', [...ext])) };
}
export async function espnHistory(id) {
  const base = `${ESPN}/seasons/${espnSeason()}/segments/0/leagues/${id}`;
  let st;
  try { st = await getJson(`${base}?view=mStatus`); } catch (e) {
    if (e.status === 403) throw new LeagueError(403, 'This ESPN league is private.');
    throw e;
  }
  if (!st) throw new LeagueError(404, `No ESPN basketball league ${id}.`);
  const last = Number(st.scoringPeriodId) || 0, first = Math.max(1, Number(st.status?.firstScoringPeriod) || 1);
  if (!last) return { activity: [] };
  const periods = Array.from({ length: Math.min(200, Math.max(0, last - first + 1)) }, (_, i) => last - i);
  const got = await mapLimit(periods, 8, (p) => getJson(`${base}?view=mTransactions2&scoringPeriodId=${p}`).catch(() => null));
  if (got.every((g) => g == null)) return { activity: null };
  const tx = { transactions: got.flatMap((g) => g?.transactions ?? []) }, ext = new Set();
  for (const t of tx.transactions) for (const it of t.items ?? []) if (it.playerId != null) ext.add(String(it.playerId));
  return { activity: espnActivity(tx, await idMap('espn', [...ext])) };
}

// ---------- the draft (My team's draft hindsight) ----------
// Every pick in order, fetched only when My team shows a league roster.
export async function sleeperDraft(id) {
  const league = await getJson(`${SLEEPER}/league/${id}`);
  if (!league || league.sport && league.sport !== 'nba') throw new LeagueError(404, 'No Sleeper NBA league with that id.');
  const did = /^\d{6,25}$/.test(String(league.draft_id ?? '')) ? league.draft_id : null;
  const [draft, picks] = did ? await Promise.all([getJson(`${SLEEPER}/draft/${did}`), getJson(`${SLEEPER}/draft/${did}/picks`)]) : [null, null];
  return parseSleeperDraft(draft, picks, league, await idMap('sleeper', [...new Set((picks ?? []).map((p) => String(p.player_id)))]));
}
export async function espnDraft(id) {
  let data;
  try { data = await getJson(`${ESPN}/seasons/${espnSeason()}/segments/0/leagues/${id}?view=mDraftDetail&view=mSettings`); } catch (e) {
    if (e.status === 403) throw new LeagueError(403, 'This ESPN league is private.');
    throw e;
  }
  if (!data) throw new LeagueError(404, `No ESPN basketball league ${id}.`);
  return parseEspnDraft(data, await idMap('espn', [...new Set((data.draftDetail?.picks ?? []).map((p) => String(p.playerId)))]));
}
