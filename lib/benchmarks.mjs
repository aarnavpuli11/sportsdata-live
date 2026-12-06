// Benchmarks and availability, shared by the browser and tests. Pure.
import { fpg } from './scoring.mjs';
import { noBonus, histBench } from './history.mjs';
import { ELIGIBLE } from './ranking.mjs';

// Primary position group of a board player ('G-F' -> 'G'); null if unknown.
export const posGroup = (pos) => (Array.isArray(pos) ? pos[0] : String(pos ?? '').split('-')[0]) || null;

// Current-season positional average FP/G: mean Season FP/G of the players
// who qualify for the rankings (5+ games, 15+ MPG), by primary position.
// rows: [{ pos: 'G' | ['G','F'] ..., gp, mpg, season: stat sums }]
export function posAverages(rows, prof) {
  const acc = {};
  for (const r of rows) {
    const g = posGroup(r.pos);
    if (!g || !(r.gp >= ELIGIBLE.gp && r.mpg >= ELIGIBLE.mpg) || !r.season?.gp) continue;
    (acc[g] ??= []).push(fpg(r.season, prof));
  }
  return Object.fromEntries(Object.entries(acc).map(([g, xs]) => [g, { fpg: xs.reduce((a, b) => a + b, 0) / xs.length, n: xs.length }]));
}

// The three benchmark deltas for one player (FP/G, this season minus the
// benchmark; null when there is nothing to compare):
//   pos:  vs the 2026-27 average at his position (your scoring)
//   prev: vs his own previous season (your scoring)
//   hist: vs the all-time seasons at his position (bonuses left out on both
//         sides, since historical seasons have no game logs)
export function benchmarks({ pos, season, prev }, prof, ctx) {
  const g = posGroup(pos), has = season?.gp > 0, cur = has ? fpg(season, prof) : null;
  const P = ctx.pos?.[g], H = ctx.hist?.[g];
  return {
    group: g,
    cur,
    pos: has && P ? { ref: P.fpg, n: P.n, d: cur - P.fpg } : null,
    prev: has && prev?.gp > 0 ? { ref: fpg(prev, prof), gp: prev.gp, d: cur - fpg(prev, prof) } : null,
    hist: has && H ? { ref: H.fpg, n: H.n, cur: fpg(season, noBonus(prof)), d: fpg(season, noBonus(prof)) - H.fpg } : null,
  };
}
export const benchContext = (rows, prof) => ({ pos: posAverages(rows, prof), hist: histBench(prof) });

// Availability and durability for the Durability & Rookies view.
//   tg: team games he was on the roster for this season (box-score rows,
//       played or not); gp: games played; b2b / b2bPlayed: second nights of
//       back-to-backs on his team, and how many of those he played;
//   r: last-3-season miss rate (rookies: the 25+ MPG median, about 21%);
//   status: current injury status or null.
// haircut = the ranking engine's durability term as a share of games:
//   min(15%, 0.5 × r). Adjusted FP/G = raw FP/G × (1 − haircut).
// Risk cut-offs are relative to the league: among ranked players the 3-season
// miss rate has a median near 23% (Dec 2026), 30% is about the 70th
// percentile and 45% about the 88th.
export const RISK = { HIGH_R: 0.45, MED_R: 0.3, B2B_REST: 0.5 };
export function availability({ tg = 0, gp = 0, b2b = 0, b2bPlayed = 0, r = 0, status = null }) {
  const missed = Math.max(0, tg - gp);
  const availPct = tg ? gp / tg : null;
  const b2bRest = b2b ? (b2b - b2bPlayed) / b2b : null;
  const haircut = Math.min(0.15, 0.5 * (r ?? 0));
  const st = status?.status ?? 'Healthy';
  const why = [];
  let risk = 'low';
  if (st === 'Out') { risk = 'high'; why.push('out now'); }
  if (r >= RISK.HIGH_R) { risk = 'high'; why.push(`missed ${(r * 100).toFixed(0)}% of games over 3 seasons`); }
  if (risk !== 'high') {
    if (r >= RISK.MED_R) { risk = 'med'; why.push(`missed ${(r * 100).toFixed(0)}% of games over 3 seasons`); }
    if (b2bRest != null && b2b >= 3 &&b2bRest >= RISK.B2B_REST) { risk = 'med'; why.push(`sat ${b2b - b2bPlayed} of ${b2b} back-to-back second nights`); }
    if (st === 'Doubtful' || st === 'Questionable') { risk = 'med'; why.push(st.toLowerCase()); }
    if (availPct != null && tg >= 5 && availPct < 0.75) { risk = 'med'; why.push(`played ${gp} of ${tg} games`); }
  }
  return { missed, availPct, b2bRest, haircut, risk, why };
}
