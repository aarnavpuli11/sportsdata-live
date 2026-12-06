import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromPreset, normalizeProfile } from '../lib/scoring.mjs';
import { evaluate, rankAll, explain, prior } from '../lib/ranking.mjs';

// Under the NBA preset with only points in the sums, FP/G = points per game.
const P = fromPreset('nba');
const s = (gp, ppg, mpg = 30) => ({ gp, pts: gp * ppg, min: gp * mpg });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} vs ${b}`);

const vet = {
  player_id: 1, gp: 30, mpg: 30, l14_mpg: 32,
  w: { Season: s(30, 20), L14: s(14, 25), L5: s(5, 30) },
  g_rem: 50, status: null, tags: [], r: 0.1,
};

test('blend 50/30/20 and durability', () => {
  const e = evaluate(vet, P);
  near(e.blend, 0.5 * 20 + 0.3 * 25 + 0.2 * 30);       // 23.5
  near(e.proj, 23.5, 'no prior => blend');
  near(e.E, 2.5, 'durability 0.5 x 0.1 x 50');
  near(e.avail, 0.95);
  near(e.value, 23.5 * 0.95);
  assert.equal(e.eligible, true);
});

test('fading prior: 65/35, short seasons count in proportion, gone by game 25', () => {
  const x = { ...vet, gp: 10, w: { Season: s(10, 25), L14: s(10, 25), L5: s(5, 25), P1: s(60, 20), P2: s(10, 30) } };
  const pr = (0.65 * 20 + 0.35 * 0.5 * 30) / (0.65 + 0.175);
  near(prior(x, P), pr);
  const e = evaluate(x, P);
  near(e.wp, 0.6);
  near(e.proj, 0.6 * pr + 0.4 * 25);
  near(evaluate({ ...x, gp: 25 }, P).wp, 0);
  near(evaluate({ ...x, w: { ...x.w, P1: undefined, P2: undefined } }, P).wp, 0, 'rookie: blend only');
  near(evaluate({ ...x, gp: 0, w: { P1: s(60, 20) } }, P).proj, 20, 'no games yet: prior only');
});

test('health: expected games missed', () => {
  const ev = (status, r = 0) => evaluate({ ...vet, r, status }, P);
  near(ev({ status: 'Out', return_date: '2027-01-01', games_before_return: 10 }, 0.2).E, 10 + 0.5 * 0.2 * 40);
  near(ev({ status: 'Out', return_date: '2027-01-01', games_before_return: 10 }, 1).E, 10 + 7.5, 'durability cap 15%');
  near(ev({ status: 'Out' }, 0.3).avail, 0, 'indefinite = season');
  near(ev({ status: 'Doubtful' }).E, 0.85);
  near(ev({ status: 'Questionable' }).E, 0.5);
  near(ev({ status: 'Probable' }).E, 0.1);
  near(ev({ status: 'Rest' }).E, 1);
  near(evaluate({ ...vet, g_rem: 0 }, P).value, 0, 'season over');
});

test('minutes restriction', () => {
  near(evaluate({ ...vet, status: { status: 'Min restriction', cap: 24 } }, P).minFactor, 24 / 32);
  near(evaluate({ ...vet, status: { status: 'Min restriction', cap: 40 } }, P).minFactor, 1);
  near(evaluate({ ...vet, status: { status: 'Min restriction' } }, P).minFactor, 0.8, 'unknown cap');
});

test('news tags capped at +/-10%', () => {
  near(evaluate({ ...vet, tags: ['starting'] }, P).adj, 0.05);
  near(evaluate({ ...vet, tags: ['starting', 'min_up', 'min_up'] }, P).adj, 0.1);
  near(evaluate({ ...vet, tags: ['bench', 'min_down', 'bench'] }, P).adj, -0.1);
  near(evaluate({ ...vet, tags: ['starting', 'bench', 'junk'] }, P).adj, 0);
});

test('eligibility 5+ games and 15+ MPG; ranks only eligible players', () => {
  const r = rankAll([
    { ...vet, player_id: 1 },
    { ...vet, player_id: 2, w: { Season: s(30, 30), L14: s(14, 30), L5: s(5, 30) } },
    { ...vet, player_id: 3, gp: 4 },
    { ...vet, player_id: 4, mpg: 14.9 },
  ], P);
  assert.deepEqual([1, 2, 3, 4].map((id) => r.get(id).rank), [2, 1, null, null]);
});

test('why it moved: factors add up to the value change', () => {
  const then = { ...evaluate(vet, P), rank: 10 };
  const nowIn = { ...vet, w: { ...vet.w, L5: s(5, 40) }, tags: ['starting'], status: { status: 'Out', return_date: '2026-12-20', games_before_return: 5 } };
  const now = { ...evaluate(nowIn, P), rank: 6 };
  const x = explain(now, then);
  assert.equal(x.delta, 4);
  assert.deepEqual(x.factors.map((f) => f.kind), ['form', 'news', 'health']);
  near(x.factors.reduce((a, f) => a + f.delta, 0), now.value - then.value, 'exact split');

  // A small change (Questionable = 1% of 50 games) is in parts but not listed.
  const q = { ...evaluate({ ...vet, status: { status: 'Questionable' } }, P), rank: 10 };
  const xq = explain(q, then);
  assert.deepEqual(xq.factors, []);
  near(Object.values(xq.parts).reduce((a, b) => a + b, 0), q.value - then.value, 'parts always add up');

  const field = explain({ ...then, rank: 12 }, then);
  assert.deepEqual(field.factors.map((f) => f.kind), ['field']);
  assert.equal(field.delta, -2);

  const oldThen = { ...evaluate(vet, normalizeProfile({ w: { pts: 2 } })), rank: 10 };
  const sc = explain(now, then, { thenOldProfile: oldThen });
  assert.equal(sc.factors[0].kind, 'scoring');
});
