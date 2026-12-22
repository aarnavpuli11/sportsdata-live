// Draft hindsight: once a draft is over, which of a team's picks had a clearly
// better player still on the board, and who. Works on any draft whose pick
// order is known (a mock draft, or a connected league's real one). Pure and
// deterministic: no DOM, no network.
//
// "Better" is the ranking's own rest-of-season value under the scoring the
// caller ranked the pool with, as of today. So for a draft held weeks ago it
// already knows who broke out or got hurt since.
//
// The suggestions are one plan, not separate tips:
//   - a player is suggested once at most, and never one the team drafted;
//   - he was still undrafted at that pick in the real draft (everyone else's
//     picks are taken as they happened);
//   - all swaps together must give a better roster: starters count in full,
//     bench half, and no starting slot that was filled may end up empty;
//   - each swap must be clearly better, not a rounding difference.
import { STARTERS, eligibleSlots } from './mock-draft.mjs';

// A swap counts from 10% of the drafted player's value, and at least 4% of
// the best value in the pool (so late picks worth little do not all light up).
const MIN_SHARE = 0.1, MIN_TOP = 0.04, BENCH = 0.5;

// Can a player with these positions fill this starting slot? Leagues also
// have combined slots ('G/F', 'PF/C') and ones that take anybody.
const ANY = new Set(['UTIL', 'FLEX']);
export const fitsSlot = (pos, slot) => { if (ANY.has(slot)) return true; const e = eligibleSlots(pos); return slot.split('/').some((s) => e.has(s)); };

// Best lineup of a roster: { score, filled }. Best players first, moving
// earlier ones over to make room, which gives the most valuable starters.
function lineup(players, slots, fits) {
  const seat = new Array(slots.length).fill(-1), order = [...players].sort((a, b) => b.value - a.value);
  const place = (i, seen) => {
    for (const s of fits(order[i])) {
      if (seen.has(s)) continue;
      seen.add(s);
      if (seat[s] < 0 || place(seat[s], seen)) { seat[s] = i; return true; }
    }
    return false;
  };
  let score = 0, filled = 0;
  order.forEach((p, i) => { if (place(i, new Set())) { filled++; score += p.value; } else score += p.value * BENCH; });
  return { score, filled };
}

// picks: the whole draft, [{ pick, round, team, id, keeper }] (id null = a
//        drafted player who could not be matched to one on the board)
// pool:  [{ id, value, proj, rank, pos, … }]; only ranked players are suggested
// slots: the starting slots
// Returns null when the team made no picks, else { rows, swaps, gain, before,
// after, unmatched }. One row per pick of the team, in order:
//   { pick, round, player, kind, alt, … } with kind
//   'swap'    alt was clearly better: gain, projGain, missedLess, taken
//             ({ pick, team } he really went at, or null = never drafted)
//   'best'    nobody better was left
//   'close'   alt was a little better, not clearly
//   'used'    the clearly better ones are already suggested (altRound)
//   'fit'     alt was clearly better but would not have helped this lineup
//   'keeper'  not a choice made at this pick
//   'unknown' the drafted player is not on the board, so nothing to compare
export function draftHindsight({ picks, team, pool, slots = STARTERS }) {
  const all = [...picks].sort((a, b) => a.pick - b.pick), idx = new Map(pool.map((p) => [p.id, p]));
  const mine = all.filter((p) => String(p.team) === String(team));
  if (!mine.length) return null;
  // An unmatched pick could be anyone we think went undrafted: after it, only
  // players seen going later in the draft are certain to have been there.
  const lost = all.filter((p) => p.id == null), sure = lost.length ? lost[0].pick : Infinity;
  const taken = new Map(all.filter((p) => p.id != null).map((p) => [p.id, p]));
  const own = new Set(mine.map((p) => p.id));
  // The last pick a player was certainly available at (keepers: never).
  const until = (p) => { const t = taken.get(p.id); return t ? (t.keeper ? 0 : t.pick - 1) : sure; };
  const ranked = pool.filter((p) => p.rank != null && Number.isFinite(p.value) && !own.has(p.id)).sort((a, b) => b.value - a.value);
  const top = Math.max(0, ...pool.map((p) => (p.rank != null && Number.isFinite(p.value) ? p.value : 0)));
  const clear = (from, to) => to.value - from.value >= Math.max(MIN_SHARE * Math.abs(from.value), MIN_TOP * top) && to.value > from.value;

  const roster = mine.map((p) => idx.get(p.id)).filter(Boolean);
  const mineOpen = mine.filter((p) => !p.keeper && idx.has(p.id)).map((p) => ({ ...p, p: idx.get(p.id) }));
  const fitMemo = new Map();
  const fits = (p) => { const k = (p.pos ?? []).join(); if (!fitMemo.has(k)) fitMemo.set(k, slots.flatMap((s, i) => (fitsSlot(p.pos, s) ? [i] : [])).sort((a, b) => ANY.has(slots[a]) - ANY.has(slots[b]))); return fitMemo.get(k); };
  // Who is worth trying: per pick and position mix, the best few on the board.
  const cand = new Map();
  for (const m of mineOpen) {
    const n = new Map();
    for (const x of ranked) {
      if (until(x) < m.pick) continue;
      if (!(x.value > m.p.value)) break;
      const k = (x.pos ?? []).join(), c = n.get(k) ?? 0;
      if (c < 5) { n.set(k, c + 1); cand.set(x.id, x); }
    }
  }
  // Give every suggested player a pick he was there for: earliest pick first,
  // the best player who still leaves the rest a pick. null = impossible, or
  // some pair would not be clearly better.
  const room = (P, S) => { const a = [...P].sort((x, y) => y.pick - x.pick), b = [...S].sort((x, y) => until(y) - until(x)); return a.every((m, i) => until(b[i]) >= m.pick); };
  const pair = (P, S) => {
    if (!room(P, S)) return null;
    const out = new Map(); let left = [...S].sort((a, b) => b.value - a.value);
    const order = [...P].sort((a, b) => a.pick - b.pick);
    for (let i = 0; i < order.length; i++) {
      const x = left.find((c) => until(c) >= order[i].pick && room(order.slice(i + 1), left.filter((z) => z !== c)));
      if (!x || !clear(order[i].p, x)) return null;
      out.set(order[i].pick, x); left = left.filter((z) => z !== x);
    }
    return out;
  };
  const base = lineup(roster, slots, fits), step = (MIN_TOP * top) / 2;
  const judge = (P, S) => { const out = new Set(P.map((m) => m.p.id)); return lineup([...roster.filter((p) => !out.has(p.id)), ...S], slots, fits); };
  // Hill climb: add a swap, or exchange one side of a swap, whichever helps
  // the roster most, until nothing clearly helps.
  let P = [], S = [], best = base.score, plan = new Map();
  const C = [...cand.values()];
  for (let turn = 0; turn < 60; turn++) {
    let win = null;
    const attempt = (p, s, need) => {
      const j = judge(p, s);
      if (j.filled < base.filled || j.score < (win ? win.score + 1e-9 : best + need)) return;
      const m = pair(p, s);
      if (m) win = { P: p, S: s, score: j.score, plan: m };
    };
    const openC = C.filter((x) => !S.includes(x)), openP = mineOpen.filter((m) => !P.includes(m));
    for (const m of openP) for (const x of openC) if (x.value > m.p.value && until(x) >= Math.min(m.pick, ...P.map((z) => z.pick))) attempt([...P, m], [...S, x], step);
    if (!win) {
      for (const s of S) for (const x of openC) if (x.value > s.value) attempt(P, S.map((z) => (z === s ? x : z)), 1e-6);
      for (const m of P) for (const o of openP) attempt(P.map((z) => (z === m ? o : z)), S, 1e-6);
    }
    if (!win) break;
    ({ P, S, plan } = win); best = win.score;
  }

  const roundOf = new Map(mine.map((m) => [plan.get(m.pick)?.id, m.round]));
  const rows = mine.map((m) => {
    const player = idx.get(m.id) ?? null, r = { pick: m.pick, round: m.round, player, alt: null };
    if (!player) return { ...r, kind: 'unknown' };
    if (m.keeper) return { ...r, kind: 'keeper' };
    const alt = plan.get(m.pick);
    if (alt) {
      const t = taken.get(alt.id), E = (p) => (Number.isFinite(p.n?.E) ? p.n.E : null);
      return { ...r, kind: 'swap', alt, gain: alt.value - player.value, projGain: (alt.proj ?? 0) - (player.proj ?? 0), missedLess: E(alt) != null && E(player) != null ? E(player) - E(alt) : null, taken: t ? { pick: t.pick, team: t.team } : null };
    }
    const better = ranked.filter((x) => until(x) >= m.pick && x.value > player.value);
    if (!better.length) return { ...r, kind: 'best' };
    if (!clear(player, better[0])) return { ...r, kind: 'close', alt: better[0], gain: better[0].value - player.value };
    const spare = better.find((x) => clear(player, x) && !roundOf.has(x.id));
    return spare ? { ...r, kind: 'fit', alt: spare, gain: spare.value - player.value } : { ...r, kind: 'used', alt: better[0], altRound: roundOf.get(better[0].id) };
  });
  const swaps = rows.filter((r) => r.kind === 'swap'), sum = (f) => roster.reduce((a, p) => a + f(p), 0);
  const gain = swaps.reduce((a, r) => a + r.gain, 0), fppg = sum((p) => p.proj ?? 0);
  return { rows, swaps, gain, before: { value: sum((p) => p.value), fppg }, after: { value: sum((p) => p.value) + gain, fppg: fppg + swaps.reduce((a, r) => a + r.projGain, 0) }, unmatched: lost.length };
}
