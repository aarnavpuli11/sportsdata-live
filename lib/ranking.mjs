// Rest-of-season ranking engine (SPEC "Ranking engine"). Shared by the browser
// (ranks under the visitor's scoring) and the server (site default, for run
// history and the vault). Pure functions, no dependencies.
//
// Inputs are scoring-independent, so the server can store them per run and
// any browser can re-score "now" and "24 h ago" under its own profile:
//
// input = {
//   player_id, team_id,
//   gp, mpg, l14_mpg,                 current regular season, games played
//   w: { Season, L14, L5, P1, P2 },   stat sums (core.player_windows rows)
//   g_rem,                            team's remaining regular-season games
//   status: { status, return_date, games_before_return, cap },  or null = Healthy
//   tags: ['starting' | 'min_up' | 'bench' | 'min_down'],      active news tags
//   r,                                durability: last-3-season miss rate (0..1)
// }
import { fpg } from './scoring.mjs';

export const TAGS = { starting: 0.05, min_up: 0.05, bench: -0.05, min_down: -0.05 };
export const TAG_LABEL = { starting: 'Starting', min_up: 'Minutes up', bench: 'Moved to bench', min_down: 'Minutes down' };
export const ELIGIBLE = { gp: 5, mpg: 15 };
// Expected games missed for statuses that only cover the next game.
export const NEXT_GAME = { Doubtful: 0.85, Questionable: 0.5, Probable: 0.1, Rest: 1 };

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Past-season prior: 65% last season + 35% the season before; a season with
// under 20 games counts in proportion. null when there are no past seasons.
export function prior(input, prof) {
  const parts = [[input.w.P1, 0.65], [input.w.P2, 0.35]]
    .filter(([s]) => s && s.gp > 0)
    .map(([s, k]) => [fpg(s, prof), k * Math.min(1, s.gp / 20)]);
  const wsum = parts.reduce((a, [, k]) => a + k, 0);
  return wsum ? parts.reduce((a, [f, k]) => a + f * k, 0) / wsum : null;
}

// Expected games missed out of g_rem.
export function expectedMissed(input) {
  const G = input.g_rem;
  const s = input.status ?? { status: 'Healthy' };
  let E = 0;
  if (s.status === 'Out') {
    // No return date = indefinite = out for the season (spec decision).
    E = s.return_date && s.games_before_return != null ? Math.min(G, s.games_before_return) : G;
  } else if (NEXT_GAME[s.status] != null) {
    E = Math.min(G, NEXT_GAME[s.status]);
  }
  const durability = Math.min(0.15 * G, 0.5 * (input.r ?? 0) * (G - E));
  return { E: E + Math.max(0, durability), E_status: E, E_durability: Math.max(0, durability) };
}

export function evaluate(input, prof) {
  const W = input.w ?? {};
  const fS = fpg(W.Season, prof), f14 = fpg(W.L14, prof), f5 = fpg(W.L5, prof);
  const blend = input.gp ? 0.5 * fS + 0.3 * f14 + 0.2 * f5 : 0;
  const pr = prior(input, prof);
  const wp = pr == null ? 0 : Math.max(0, 1 - input.gp / 25);
  let proj = wp * pr + (1 - wp) * blend;

  const st = input.status ?? { status: 'Healthy' };
  let minFactor = 1;
  if (st.status === 'Min restriction') {
    minFactor = st.cap ? (input.l14_mpg > 0 ? Math.min(1, st.cap / input.l14_mpg) : 1) : 0.8;
    proj *= minFactor;
  }

  const tags = (input.tags ?? []).filter((t) => t in TAGS);
  const adj = clamp(tags.reduce((a, t) => a + TAGS[t], 0), -0.1, 0.1);

  const G = input.g_rem ?? 0;
  const { E, E_status, E_durability } = expectedMissed({ ...input, g_rem: G });
  const avail = G > 0 ? clamp((G - E) / G, 0, 1) : 0;

  return {
    player_id: input.player_id,
    fpg: { Season: fS, L14: f14, L5: f5 },
    blend, prior: pr, wp, minFactor, proj, tags, adj,
    G, E, E_status, E_durability, avail,
    value: proj * (1 + adj) * avail,
    eligible: input.gp >= ELIGIBLE.gp && input.mpg >= ELIGIBLE.mpg,
    status: st,
  };
}

// Evaluate everyone and rank the eligible players by value (rank 1 = best).
// Returns a Map player_id -> evaluation with .rank (null if not eligible).
export function rankAll(inputs, prof) {
  const out = new Map(inputs.map((i) => [i.player_id, { ...evaluate(i, prof), rank: null }]));
  [...out.values()].filter((e) => e.eligible)
    .sort((a, b) => b.value - a.value || a.player_id - b.player_id)
    .forEach((e, i) => { e.rank = i + 1; });
  return out;
}

// "Why it moved": split the change in value between two evaluations of the
// same player into Form, News and Health (exact, sequential substitution:
// value = proj x (1+adj) x avail). Scoring: the part caused by the visitor
// changing their scoring (pass thenOldProfile = the earlier evaluation under
// the profile they had then). Field: rank moved but the player's own value
// barely did. Each factor: { kind, delta (value units), pct, text }.
export function explain(now, then, { thenOldProfile = null, rankNow = now.rank, rankThen = then.rank } = {}) {
  const f = [];
  const base = Math.max(Math.abs(then.value), 1e-9);
  const push = (kind, delta, text) => f.push({ kind, delta, pct: (delta / base) * 100, text });
  const fmt = (x, d = 1) => (x > 0 ? '+' : '') + x.toFixed(d);

  if (thenOldProfile) {
    const d = then.value - thenOldProfile.value;
    if (Math.abs(d) >= 0.005 * base) push('scoring', d, `Scoring: ${fmt((d / base) * 100, 0)}% from your scoring change`);
  }
  const form = (now.proj - then.proj) * (1 + then.adj) * then.avail;
  const news = now.proj * (now.adj - then.adj) * then.avail;
  const health = now.proj * (1 + now.adj) * (now.avail - then.avail);
  if (Math.abs(form) >= 0.01 * base) push('form', form, `Form: ${fmt(now.proj - then.proj, 2)} FP/G projected`);
  if (Math.abs(news) >= 1e-9) {
    push('news', news, `News: ${fmt((now.adj - then.adj) * 100, 0)}% (${now.tags.map((t) => TAG_LABEL[t]).join(', ') || 'tag expired'})`);
  }
  if (Math.abs(now.avail - then.avail) >= 0.02) {
    push('health', health, `Health: ${fmt((now.avail - then.avail) * 100, 0)}% availability (${statusLabel(now.status)})`);
  }
  const moved = rankNow != null && rankThen != null && rankNow !== rankThen;
  if (moved && !f.length) {
    f.push({ kind: 'field', delta: 0, pct: 0, text: 'Field: other players moved around this player; their own value barely changed' });
  }
  // factors: only the changes worth showing. parts: the full split
  // (scoring + form + news + health = value change under the new scoring).
  const scoring = thenOldProfile ? then.value - thenOldProfile.value : 0;
  return {
    delta: rankNow != null && rankThen != null ? rankThen - rankNow : null,
    factors: f,
    parts: { scoring, form, news, health },
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso) => { const [, m, d] = String(iso).split('-'); return m && d ? `${MONTHS[m - 1]} ${Number(d)}` : iso; };
// A return date is shown only when the source stated it (return_confirmed);
// estimates (ESPN, one-game official "Out", timeframes) never print as a date.
export function statusLabel(s) {
  if (!s || s.status === 'Healthy') return 'Healthy';
  if (s.status === 'Out') return s.return_date && s.return_confirmed ? `Out until ${shortDate(s.return_date)}` : s.return_date ? 'Out · return not confirmed' : 'Out (counted as season)';
  if (s.status === 'Min restriction') return s.cap ? `Minutes cap ${s.cap}` : 'Minutes restriction';
  return s.status;
}
