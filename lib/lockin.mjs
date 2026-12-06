// Sleeper lock-in: in a Sleeper lock-in league each starter's score for the
// week is one game. The newest game counts unless you lock in an earlier one,
// so after every game you choose: lock this score, or wait for the next game.
//
// This is an optimal-stopping problem. With the player's games left this week
// (each with a chance he plays) and a spread of what one game is worth, the
// value of waiting with score s in hand is
//   C_i(s) = p_i · E[max(X, C_{i+1}(X))] + (1 − p_i) · max(s, C_{i+1}(s)),
//   C_{k+1}(s) = s      (no games left: the score you have stands),
// and the lock-in threshold is the score where locking and waiting are worth
// the same: s = C_1(s). Lock when the last game beat it, wait when it did not.
// Edge = last game's FP − threshold. Pure functions, shared by the browser.
import { NEXT_GAME } from './ranking.mjs';

// Chance the player plays each of the next n games, from his status:
// Out without a confirmed return misses them all; Out with a return date
// misses the games before it; next-game statuses (Doubtful, Questionable,
// Probable, Rest) only cover the first; otherwise his durability miss rate
// (half of it, capped at 15%, as in the ranking).
export function playProbs(status, n, r = 0) {
  const base = 1 - Math.min(0.15, 0.5 * (r || 0));
  const s = status ?? { status: 'Healthy' };
  return Array.from({ length: n }, (_, j) => {
    if (s.status === 'Out') return s.return_date && s.games_before_return != null && j >= s.games_before_return ? base : 0;
    if (j === 0 && NEXT_GAME[s.status] != null) return 1 - NEXT_GAME[s.status];
    return base;
  });
}

// What one game is worth: the player's recent games, shifted so they average
// his projection (keeps his real game-to-game spread, centred on the forecast).
// Too few games to judge the spread: a ±40% band around the projection.
export function fpSamples(fps, mu) {
  const g = (fps ?? []).filter(Number.isFinite);
  if (!Number.isFinite(mu)) return [];
  if (g.length < 3) return [0.6, 0.8, 1, 1.2, 1.4].map((k) => k * mu);
  const m = g.reduce((a, b) => a + b, 0) / g.length;
  return g.map((v) => v - m + mu);
}

// C_1(s) for every s at once: precompute A_i = E[max(X, C_{i+1}(X))] from the
// last game back, then C(i, s) is a short recursion.
function waiter(probs, xs) {
  const k = probs.length, A = new Array(k + 1).fill(0);
  const C = (i, s) => (i >= k ? s : probs[i] * A[i] + (1 - probs[i]) * Math.max(s, C(i + 1, s)));
  for (let i = k - 1; i >= 0; i--) A[i] = xs.reduce((a, x) => a + Math.max(x, C(i + 1, x)), 0) / xs.length;
  return (s) => C(0, s);
}
export const waitValue = (s, probs, xs) => waiter(probs, xs)(s);

// The score at which locking in and waiting are worth the same. null when
// there is nothing to wait for (no games left, or none he is expected to play).
export function threshold(probs, xs) {
  if (!probs.length || !xs.length || probs.every((p) => p <= 0)) return null;
  const C = waiter(probs, xs);
  let lo = Math.min(...xs) - 1, hi = Math.max(...xs) + 1;
  // s − C(s) rises with s (C's slope is at most 1 − p₁ < 1): bisect for zero.
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (m - C(m) >= 0) hi = m; else lo = m; }
  return hi;
}

// The call for one player this week.
//   last:  FP of his newest game this week (null if he has not played yet)
//   left:  number of his team's games still to come this week
//   probs: playProbs for those games; xs: fpSamples
// Returns { call, thr, edge }:
//   'lock'  last game beat the threshold for the games left
//   'wait'  it did not: the games left are worth more on average
//   'final' no games left: the newest game stands
//   'next'  not played yet this week: thr is the bar his next game must clear
//           (the threshold for the games after it); edge null
//   'none'  no games this week at all
export function lockCall({ last, left, probs, xs }) {
  if (last == null) {
    if (!left) return { call: 'none', thr: null, edge: null };
    return { call: 'next', thr: threshold(probs.slice(1), xs), edge: null };
  }
  if (!left) return { call: 'final', thr: null, edge: null };
  const thr = threshold(probs, xs);
  if (thr == null) return { call: 'lock', thr: null, edge: null };
  return { call: last >= thr ? 'lock' : 'wait', thr, edge: last - thr };
}
