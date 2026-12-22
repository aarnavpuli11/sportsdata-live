// Roster & Draft Intelligence: injury risk, games missed, a 0.0–100.0 rating and
// its parts for any roster (a connected league team or a mock draft).
// Pure and deterministic: no DOM, no network, no randomness. The tiers use the
// Durability page's own rules (lib/benchmarks.mjs availability) and games
// missed the ranking engine's formula (lib/ranking.mjs expectedMissed), so the
// figures match the rest of the site.
//
// A roster player (everything but id is optional; missing data never gives NaN):
//   { id, name, pos: ['G','F'], slot: 'PG'|…|'UTIL'|'BE'|'IR'|null,
//     proj (FP/G), rank, pick (overall pick, mock drafts),
//     status: { status, return_date, games_before_return }, r (3-season miss
//     rate), rookie, G (team games left), tg/gp (team games / games played
//     this season), b2b/b2bPlayed (back-to-back second nights / played),
//     E (the ranking's expected games missed, used when given) }
import { availability } from './benchmarks.mjs';
import { MON } from './et.mjs';
import { eligibleSlots } from './mock-draft.mjs';
import { expectedMissed } from './ranking.mjs';

const num = (v, d = 0) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const TIER = { low: 'Low', med: 'Moderate', high: 'High' };
// Statuses from other sources mapped onto the site's own.
const STATUS_ALIAS = { 'Day-To-Day': 'Questionable', 'Day-to-Day': 'Questionable', DTD: 'Questionable', IR: 'Out', 'Injured Reserve': 'Out', Suspended: 'Out', Healthy: 'Healthy', Active: 'Healthy' };
const normStatus = (s) => { const st = s?.status ?? 'Healthy'; return { ...(s ?? {}), status: STATUS_ALIAS[st] ?? st }; };
const isStarterSlot = (slot) => slot != null && slot !== 'BE' && slot !== 'IR';
const dayLabel = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso)); return m ? `${MON[+m[2] - 1]} ${+m[3]}` : String(iso); };
const pct = (v) => `${Math.round(v * 100)}%`;

// One player's injury risk tier, the reason, and games he is expected to miss
// over the rest of the season (current injury + durability, as the rankings).
export function playerRisk(p) {
  const status = normStatus(p.status), r = num(p.r, 0), G = Number.isFinite(+p.G) && p.G !== null ? Math.max(0, +p.G) : null;
  const av = availability({ tg: num(p.tg), gp: num(p.gp), b2b: num(p.b2b), b2bPlayed: num(p.b2bPlayed), r, status });
  let reason;
  // A return date counts only when a source confirmed it (as on the rest of the site).
  if (status.status === 'Out') reason = status.return_date && status.return_confirmed ? `out until ${dayLabel(status.return_date)}` : status.return_date ? 'out, return date not confirmed' : 'out with no return date (counted as the rest of the season)';
  else if (av.why.length) reason = av.why[0];
  else if (p.rookie) reason = 'rookie: no NBA history, league-typical miss rate assumed';
  else if (r <= 0.1 && p.r != null) reason = `durable: missed ${pct(r)} of games over 3 seasons`;
  else if (status.status !== 'Healthy') reason = status.status.toLowerCase();
  else reason = p.r == null ? 'no injury history on file' : `missed ${pct(r)} of games over 3 seasons`;
  let missed = null;
  if (p.E != null && Number.isFinite(+p.E)) missed = Math.round(+p.E * 10) / 10;      // the ranking's own figure
  else if (G != null) {
    const e = expectedMissed({ g_rem: G, status, r });
    missed = Number.isFinite(e.E) ? Math.round(e.E * 10) / 10 : null;
  }
  return { tier: av.risk, label: TIER[av.risk], reason, missed, share: G ? clamp01((missed ?? 0) / G) : 0, G, durable: av.risk === 'low' && p.r != null && r <= 0.1 && !p.rookie };
}

// How much a player counts toward the team figures: starters in full, bench
// half, IR little; better players count more.
function weightOf(p, maxProj) {
  const slotW = p.slot === 'IR' ? 0.15 : p.slot === 'BE' ? 0.5 : 1;
  return slotW * (0.5 + 0.5 * (maxProj > 0 ? clamp01(num(p.proj) / maxProj) : 0));
}

// Team durability: weighted share of games the roster is expected to miss,
// a tier, and total games missed (all players, and starters only).
export function teamRisk(players) {
  const rows = players.map((p) => ({ p, k: playerRisk(p) }));
  const maxProj = Math.max(0, ...players.map((p) => num(p.proj)));
  let w = 0, ws = 0, total = 0, starters = 0;
  for (const { p, k } of rows) {
    const wt = weightOf(p, maxProj); w += wt; ws += wt * k.share;
    total += k.missed ?? 0; if (isStarterSlot(p.slot)) starters += k.missed ?? 0;
  }
  const share = w ? ws / w : 0;
  const tier = share >= 0.16 ? 'high' : share >= 0.08 ? 'med' : 'low';
  return { share, tier, label: TIER[tier], missed: Math.round(total), startersMissed: Math.round(starters), rows, counts: { low: rows.filter((x) => x.k.tier === 'low').length, med: rows.filter((x) => x.k.tier === 'med').length, high: rows.filter((x) => x.k.tier === 'high').length } };
}

// Positional depth: players able to fill each core position, and how heavy
// the roster is at one primary position (G/F/C).
export function balance(players) {
  const depth = Object.fromEntries(['PG', 'SG', 'SF', 'PF', 'C'].map((s) => [s, players.filter((p) => eligibleSlots(p.pos).has(s)).length]));
  const prim = { G: 0, F: 0, C: 0 };
  for (const p of players) { const x = String(p.pos?.[0] ?? '').toUpperCase(); const g = x === 'C' ? 'C' : x.endsWith('F') ? 'F' : x.endsWith('G') ? 'G' : null; if (g) prim[g]++; }
  const n = players.length || 1, heavy = Object.entries(prim).sort((a, b) => b[1] - a[1])[0];
  const cover = Object.values(depth).reduce((a, c) => a + Math.min(c, 2) / 2, 0) / 5;
  const overlap = Math.max(0, heavy[1] / n - 0.55) / 0.45;      // 55%+ at one position starts to cost
  return { depth, prim, cover, overlap: clamp01(overlap), heavy: heavy[1] / n >= 0.55 && players.length >= 6 ? heavy[0] : null, score: clamp01(cover * (1 - 0.5 * clamp01(overlap))) };
}

// Picks against the board: + = taken later than his rank (value), − = reach.
function pickValues(players) {
  return players.filter((p) => Number.isFinite(+p.pick) && p.pick != null && Number.isFinite(+p.rank) && p.rank != null).map((p) => ({ p, diff: p.pick - p.rank }));
}

// The letter follows the score smoothly: 13 equal steps across the whole
// 0–100 range (A+ … D−, F), each about 7.7 points wide, so far-apart scores
// (49 and 15) never share a letter. The score itself (one decimal) is the
// real figure; the letter is only a reading aid.
const LETTERS = ['A+', 'A', 'A−', 'B+', 'B', 'B−', 'C+', 'C', 'C−', 'D+', 'D', 'D−', 'F'];
const STEP = 100 / LETTERS.length;
export const grade = (s) => { const v = Math.max(0, Math.min(100, num(s))); return LETTERS[Math.min(LETTERS.length - 1, Math.floor((100 - v) / STEP))]; };
// 0 (worst) … 1 (best): where the score sits, for colouring (no buckets).
export const shade = (s) => Math.max(0, Math.min(1, num(s) / 100));
const logistic = (x) => 1 / (1 + Math.exp(-x));

// 0.0–100.0 rating from continuous parts (no caps that flatten big gaps).
// ctx.teamProj: this roster's strength (FP/G); ctx.baseline: the league
// average of the same figure (other teams); ctx.teams: league size (scales
// pick value). Without picks (a league roster) the pick part's weight goes to
// the others.
//   value      : logistic on the strength ratio: average → 0.5, 110% → 0.82,
//                120% → 0.95, 90% → 0.18, 75% → 0.02 (keeps rising/falling)
//   durability : exp(−share / 0.12): 0% of games missed → 1, 8% → 0.51,
//                16% → 0.26, 30% → 0.08
//   balance    : positional coverage (already continuous)
//   picks      : logistic on the average pick gain per league size
export function rating(players, { teamProj = null, baseline = null, teams = 12 } = {}) {
  const tr = teamRisk(players), bal = balance(players), pv = pickValues(players);
  const ratio = baseline > 0 && Number.isFinite(teamProj) && teamProj > 0 ? teamProj / baseline : 1;
  const parts = {
    value: logistic(Math.log(ratio) / 0.066),
    durability: Math.exp(-Math.max(0, tr.share) / 0.12),
    balance: bal.score,
    picks: pv.length ? logistic((pv.reduce((a, v) => a + v.diff, 0) / pv.length) / (0.5 * Math.max(4, teams))) : null,
  };
  const W = parts.picks == null ? { value: 0.45, durability: 0.3, balance: 0.25 } : { value: 0.4, durability: 0.25, balance: 0.2, picks: 0.15 };
  const raw = players.length ? 100 * Object.entries(W).reduce((a, [k, w]) => a + w * parts[k], 0) : 0;
  const score = Math.round(Math.max(0, Math.min(100, raw)) * 10) / 10;
  return { score, grade: grade(score), shade: shade(score), parts, ratio, weights: W, risk: tr, balance: bal, picks: pv };
}
