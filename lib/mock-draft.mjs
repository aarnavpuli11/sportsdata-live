// Practice mock draft: a snake draft against bots, all in the browser.
// Pure functions, no DOM: the page (app/board/ui.mjs) keeps a state object
// and a player pool and asks this module what happens next.
//
// Pool: [{ id, value, pos }] best first (the rankings' rest-of-season value).
// pos is the site's G/F/C list (['G', 'F']); PG/SG/SF/PF work too.
// State: { teams, rounds, userTeam, seed, picks: [player id, ...] } where
// picks[i] is overall pick i + 1. Replaying the same state on the same pool
// always gives the same draft (bots use a seeded random number).

export const TEAM_OPTIONS = [8, 10, 12, 14];
export const ROUND_OPTIONS = [10, 11, 12, 13, 14, 15];
export const DEFAULTS = { teams: 12, rounds: 13, slot: 4 };

// Starting slots, then bench to fill the remaining rounds.
export const STARTERS = ['PG', 'SG', 'G', 'SF', 'PF', 'F', 'C', 'UTIL'];
export const rosterSlots = (rounds) => [...STARTERS, ...Array(Math.max(0, rounds - STARTERS.length)).fill('BE')];

// Which slots a position can fill. The site only knows G/F/C, so a G fits
// PG, SG and G alike.
const FITS = { PG: ['PG', 'G'], SG: ['SG', 'G'], G: ['PG', 'SG', 'G'], SF: ['SF', 'F'], PF: ['PF', 'F'], F: ['SF', 'PF', 'F'], C: ['C'] };
export function eligibleSlots(pos) {
  const out = new Set();
  for (const p of pos ?? []) for (const s of FITS[String(p).toUpperCase()] ?? []) out.add(s);
  out.add('UTIL'); out.add('BE');
  return out;
}

// Snake order: team 1 → N in odd rounds, N → 1 in even rounds.
export function snakeOrder(teams, rounds) {
  const out = [];
  for (let r = 1; r <= rounds; r++) for (let i = 1; i <= teams; i++) out.push({ pick: out.length + 1, round: r, inRound: i, team: r % 2 ? i : teams + 1 - i });
  return out;
}
export const teamAt = (teams, pick) => { const r = Math.ceil(pick / teams), i = pick - (r - 1) * teams; return r % 2 ? i : teams + 1 - i; };

// Seeded random numbers (mulberry32): the same seed, the same draft.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const newSeed = () => Math.floor(Math.random() * 2 ** 31);

// Slot assignment: the most players in specific starting slots, then UTIL,
// then bench. Players are placed in draft order and an earlier pick can move
// over to make room (augmenting paths), e.g. a G in PG slides to G so a later
// PG-only player can start. Returns [{ slot, player|null }] in roster order.
const PREF = ['PG', 'SG', 'SF', 'PF', 'C', 'G', 'F', 'UTIL'];
export function assignSlots(players, rounds) {
  const slots = rosterSlots(rounds).map((slot) => ({ slot, player: null }));
  const starters = PREF.flatMap((s) => slots.filter((x) => x.slot === s));
  const fits = players.map((p) => eligibleSlots(p.pos));
  const seat = new Map();       // slot object -> player index
  // An open slot first; only when none fits, move someone already placed.
  const tryPlace = (i, seen) => {
    const open = starters.find((s) => fits[i].has(s.slot) && !seat.has(s) && !seen.has(s));
    if (open) { seen.add(open); seat.set(open, i); return true; }
    for (const s of starters) {
      if (!fits[i].has(s.slot) || seen.has(s)) continue;
      seen.add(s);
      if (!seat.has(s) || tryPlace(seat.get(s), seen)) { seat.set(s, i); return true; }
    }
    return false;
  };
  players.forEach((_, i) => tryPlace(i, new Set()));
  for (const [s, i] of seat) s.player = players[i];
  const placed = new Set(seat.values()), bench = slots.filter((x) => x.slot === 'BE');
  players.forEach((p, i) => { if (placed.has(i)) return; const b = bench.find((x) => !x.player); if (b) b.player = p; else slots.push({ slot: 'BE', player: p }); });
  return slots;
}
const filled = (slots) => { let core = 0, util = 0; for (const s of slots) if (s.player) { if (s.slot === 'UTIL') util++; else if (s.slot !== 'BE') core++; } return { core, util }; };

export function createDraft({ teams = DEFAULTS.teams, rounds = DEFAULTS.rounds, slot = DEFAULTS.slot, seed = newSeed() } = {}) {
  teams = TEAM_OPTIONS.includes(+teams) ? +teams : DEFAULTS.teams;
  rounds = ROUND_OPTIONS.includes(+rounds) ? +rounds : DEFAULTS.rounds;
  seed = Number.isInteger(seed) ? seed >>> 0 : newSeed();
  const userTeam = slot === 'random' ? 1 + Math.floor(rng(seed ^ 0x9e3779b9)() * teams) : Math.min(teams, Math.max(1, Math.round(+slot) || 1));
  return { teams, rounds, slot: slot === 'random' ? 'random' : userTeam, userTeam, seed, picks: [] };
}

export function status(st) {
  const total = st.teams * st.rounds, pick = st.picks.length + 1, done = pick > total;
  const round = done ? st.rounds : Math.ceil(pick / st.teams);
  const team = done ? null : teamAt(st.teams, pick);
  return { pick: done ? total : pick, round, inRound: done ? st.teams : pick - (round - 1) * st.teams, total, team, userTurn: team === st.userTeam, done };
}

const byId = (pool) => new Map(pool.map((p) => [p.id, p]));
export function teamPlayers(st, pool, team, idx = byId(pool)) {
  return st.picks.filter((_, i) => teamAt(st.teams, i + 1) === team).map((id) => idx.get(id)).filter(Boolean);
}
export const roster = (st, pool, team = st.userTeam) => assignSlots(teamPlayers(st, pool, team), st.rounds);
export const available = (st, pool) => { const taken = new Set(st.picks); return pool.filter((p) => !taken.has(p.id)); };

// A bot's pick: the best available (by value) among the top 12, with a need
// factor so rosters stay balanced: a player who fills an open PG…C/G/F slot
// counts in full, one who only fits UTIL 92%, bench-only 82% (another 10% off
// when the team already has 4+ at his primary position). A ±4% wobble keeps
// drafts from repeating exactly.
export function botChoice(st, pool, team, idx = byId(pool)) {
  const avail = available(st, pool).slice(0, 12);
  if (!avail.length) return null;
  const mine = teamPlayers(st, pool, team, idx), before = filled(assignSlots(mine, st.rounds));
  const rand = rng((st.seed ^ Math.imul(st.picks.length + 1, 2654435761)) >>> 0);
  let best = null, bestScore = -Infinity;
  for (const p of avail) {
    const after = filled(assignSlots([...mine, p], st.rounds));
    let need = after.core > before.core ? 1 : after.util > before.util ? 0.92 : 0.82;
    if (need < 1 && mine.filter((m) => m.pos?.[0] === p.pos?.[0]).length >= 4) need *= 0.9;
    const score = Math.max(p.value, 0.01) * need * (1 + (rand() - 0.5) * 0.08);
    if (score > bestScore) { best = p; bestScore = score; }
  }
  return best;
}

// Bots pick until it is the user's turn or the draft is over.
export function advance(st, pool) {
  const idx = byId(pool), picks = [...st.picks], s = { ...st, picks };
  for (;;) {
    const at = status(s);
    if (at.done || at.userTurn) return s;
    const p = botChoice(s, pool, at.team, idx);
    if (!p) return s;          // pool ran dry
    picks.push(p.id);
  }
}

// The user's pick, then the bots up to the user's next turn. Returns the
// state unchanged when it is not the user's turn or the player is gone.
export function draftPlayer(st, pool, id) {
  const at = status(st);
  if (at.done || !at.userTurn || st.picks.includes(id) || !pool.some((p) => p.id === id)) return st;
  return advance({ ...st, picks: [...st.picks, id] }, pool);
}

// A saved state read back from the browser: keep only what still makes sense
// (players gone from the pool drop their pick and everything after it).
export function restore(saved, pool) {
  if (!saved || typeof saved !== 'object') return null;
  const st = createDraft(saved);
  st.slot = saved.slot === 'random' ? 'random' : st.userTeam;
  if (saved.slot === 'random' && Number.isInteger(saved.userTeam) && saved.userTeam >= 1 && saved.userTeam <= st.teams) st.userTeam = saved.userTeam;
  const ok = new Set(pool.map((p) => p.id)), picks = [];
  for (const id of Array.isArray(saved.picks) ? saved.picks : []) { if (!ok.has(id) || picks.includes(id) || picks.length >= st.teams * st.rounds) break; picks.push(id); }
  return advance({ ...st, picks }, pool);
}

// ---------- saved drafts (browser only, sl-mocks) ----------
// [{ id, name, at (ms), scoring, draft: state, times: [ms per pick] }],
// newest first, at most SAVED_MAX.
export const SAVED_MAX = 30;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// '12T Snake · Slot 4 · Dec 8' (dateLabel: the visitor's own day, e.g. 'Dec 8').
export const defaultName = (st, dateLabel) => `${st.teams}T Snake · Slot ${st.userTeam}${st.slot === 'random' ? ' (random)' : ''} · ${dateLabel}`;
export const monthDay = (ms) => { const d = new Date(ms); return `${MON[d.getMonth()]} ${d.getDate()}`; };
const cleanName = (s, fallback) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || fallback;
export function savedList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e) => e && typeof e === 'object' && typeof e.id === 'string' && e.id && e.draft && Array.isArray(e.draft.picks))
    .map((e) => ({ id: e.id, name: cleanName(e.name, 'Mock draft'), at: Number(e.at) || 0, scoring: typeof e.scoring === 'string' ? e.scoring : 'active', draft: e.draft, times: Array.isArray(e.times) ? e.times : [] }))
    .slice(0, SAVED_MAX);
}
// Save a draft: the same draft (same seed and settings) saved again replaces
// its earlier copy, so saving as you go never piles up duplicates.
export function saveDraft(list, { name, scoring = 'active', draft, times = [], at = Date.now(), id }) {
  const same = (id && list.find((e) => e.id === id)) || list.find((e) => e.draft.seed === draft.seed && e.draft.teams === draft.teams && e.draft.rounds === draft.rounds && e.draft.userTeam === draft.userTeam && e.scoring === scoring);
  const entry = { id: same?.id || id || `m${at.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`, name: cleanName(name, same?.name ?? 'Mock draft'), at, scoring, draft: { ...draft, picks: [...draft.picks] }, times: [...times] };
  return [entry, ...list.filter((e) => e.id !== entry.id)].slice(0, SAVED_MAX);
}
export const renameDraft = (list, id, name) => list.map((e) => (e.id === id ? { ...e, name: cleanName(name, e.name) } : e));
export const deleteDraft = (list, id) => list.filter((e) => e.id !== id);

// ---------- breakdown ----------
// FP/G of the whole roster and of the starting slots (pool entries carry proj).
export function rosterTotals(slots) {
  let all = 0, start = 0, value = 0, n = 0;
  for (const s of slots) if (s.player) { n++; all += s.player.proj ?? 0; value += s.player.value ?? 0; if (s.slot !== 'BE') start += s.player.proj ?? 0; }
  return { n, fppg: all, starters: start, value };
}
// One day's lineup: players who play that day go first (most projected
// points first), so they get the starting slots; the rest fill in behind.
// Returns Map player id -> slot.
export function dayLineup(players, rounds, ptsOf) {
  const order = [...players].sort((a, b) => (ptsOf(b) > 0) - (ptsOf(a) > 0) || ptsOf(b) - ptsOf(a));
  return new Map(assignSlots(order, rounds).filter((s) => s.player).map((s) => [s.player.id, s.slot]));
}
// Depth by slot: how many rostered players can fill each starting slot.
export const depth = (players) => Object.fromEntries(['PG', 'SG', 'G', 'SF', 'PF', 'F', 'C'].map((s) => [s, players.filter((p) => eligibleSlots(p.pos).has(s)).length]));
// The user's picks against the board: + = taken later than his rank (value),
// − = taken earlier (reach). Unranked players count as rank pool length + 1.
export function pickValue(st, pool, team = st.userTeam) {
  const idx = byId(pool), out = [];
  st.picks.forEach((id, i) => { if (teamAt(st.teams, i + 1) !== team) return; const p = idx.get(id); if (!p) return; const rank = p.rank ?? pool.length + 1; out.push({ p, pick: i + 1, round: Math.ceil((i + 1) / st.teams), rank, diff: i + 1 - rank }); });
  return out;
}
