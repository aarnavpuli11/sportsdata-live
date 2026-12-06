import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEGENDS, legendSums, legendFPG, noBonus, untracked, perGameBreakdown, histBench } from '../lib/history.mjs';
import { benchmarks, benchContext, posAverages, availability } from '../lib/benchmarks.mjs';
import { fromPreset, fpg } from '../lib/scoring.mjs';

const espn = fromPreset('espn'), site = fromPreset('site');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('every historical season adds up (catches typos)', () => {
  const ids = new Set();
  for (const L of LEGENDS) {
    assert.ok(!ids.has(L.id), `duplicate id ${L.id}`); ids.add(L.id);
    assert.ok(['G', 'F', 'C'].includes(L.pos), L.id);
    const p = L.pg;
    near(p.pts, 2 * p.fgm + (p.tpm ?? 0) + p.ftm, 0.35, `${L.id} PTS = 2×FG + 3P + FT`);
    if (p.oreb != null) near(p.reb, p.oreb + p.dreb, 0.15, `${L.id} REB = OREB + DREB`);
    assert.ok(p.fgm <= p.fga && p.ftm <= p.fta && (p.tpm ?? 0) <= (p.tpa ?? 0), `${L.id} made <= attempted`);
    const yr = Number(L.season.slice(0, 4));
    // Era rules: 3P from 1979-80, STL/BLK/OREB from 1973-74, TOV from 1977-78.
    assert.equal(p.tpm === null, yr < 1979, `${L.id} 3P era`);
    assert.equal(p.stl === null, yr < 1973, `${L.id} STL era`);
    assert.equal(p.tov === null, yr < 1977, `${L.id} TOV era`);
  }
});

test('Jordan 1987-88 under ESPN points is 65.3 FP/G', () => {
  const mj = LEGENDS.find((L) => L.id === 'jordan88');
  near(legendFPG(mj, espn), 65.3, 0.01, 'ESPN FP/G');
  assert.equal(legendSums(mj).gp, 82);
});

test('custom weights recalculate live: 100 per 3-pointer', () => {
  const curry = LEGENDS.find((L) => L.id === 'curry16');
  const p = { ...espn, w: { ...espn.w, tpm: 100 } };
  near(legendFPG(curry, p) - legendFPG(curry, espn), 99 * 5.1, 1e-9, '3PM weight');
});

test('bonuses never count for historical seasons; noBonus turns them off', () => {
  const w = LEGENDS.find((L) => L.id === 'westbrook17');
  assert.equal(legendFPG(w, site), legendFPG(w, espn)); // site = ESPN + DD/TD bonuses
  const s = { gp: 2, pts: 40, dd: 2, td: 1 };
  assert.equal(fpg(s, noBonus(site)), 20);
  assert.ok(fpg(s, site) > 20);
});

test('untracked stats are listed for old seasons', () => {
  const wilt = LEGENDS.find((L) => L.id === 'wilt62');
  assert.deepEqual(untracked(wilt, espn).sort(), ['blk', 'stl', 'tov', 'tpm']);
  assert.deepEqual(untracked(LEGENDS.find((L) => L.id === 'curry16'), espn), []);
});

test('per-game breakdown sums to FP/G', () => {
  const L = LEGENDS.find((x) => x.id === 'jokic22');
  near(perGameBreakdown(legendSums(L), espn).reduce((a, b) => a + b.fpg, 0), legendFPG(L, espn), 1e-9, 'breakdown');
});

test('benchmarks: positional average, previous season, all-time', () => {
  const S = (pts, gp = 10) => ({ gp, min: gp * 30, pts: pts * gp });
  const rows = [
    { pos: ['G'], gp: 10, mpg: 30, season: S(20) },
    { pos: ['G', 'F'], gp: 10, mpg: 30, season: S(30) },
    { pos: ['G'], gp: 2, mpg: 30, season: S(90, 2) },   // not eligible: under 5 games
    { pos: ['C'], gp: 10, mpg: 10, season: S(90) },     // not eligible: under 15 MPG
  ];
  const ctx = { pos: posAverages(rows, espn), hist: histBench(espn) };
  assert.deepEqual(ctx.pos, { G: { fpg: 25, n: 2 } });
  const b = benchmarks({ pos: ['G'], season: S(28), prev: S(24, 70) }, espn, ctx);
  assert.equal(b.pos.d, 3);
  assert.equal(b.prev.d, 4);
  near(b.hist.d, 28 - ctx.hist.G.fpg, 1e-9, 'hist');
  assert.equal(benchmarks({ pos: ['C'], season: S(28) }, espn, ctx).pos, null);
  assert.equal(benchmarks({ pos: ['G'], season: S(28) }, espn, ctx).prev, null);
  assert.ok(benchContext(rows, espn).hist.C.n > 0);
});

test('availability: missed games, B2B rest, haircut and risk', () => {
  const a = availability({ tg: 20, gp: 18, b2b: 4, b2bPlayed: 4, r: 0.08 });
  assert.equal(a.missed, 2); assert.equal(a.availPct, 0.9); assert.equal(a.b2bRest, 0); assert.equal(a.risk, 'low');
  near(a.haircut, 0.04, 1e-12, 'haircut');
  // Rookie default (about 21%): 10.5% haircut; below the league median, so low risk on its own.
  const rk = availability({ tg: 20, gp: 20, r: 0.21 });
  near(rk.haircut, 0.105, 1e-12, 'rookie haircut'); assert.equal(rk.risk, 'low');
  assert.equal(availability({ tg: 20, gp: 20, r: 0.32 }).risk, 'med');
  assert.equal(availability({ tg: 20, gp: 20, r: 0.5 }).risk, 'high');
  assert.equal(availability({ tg: 20, gp: 20, r: 0.5 }).haircut, 0.15); // engine cap
  assert.equal(availability({ tg: 20, gp: 20, r: 0.05, status: { status: 'Out' } }).risk, 'high');
  assert.equal(availability({ tg: 20, gp: 20, b2b: 4, b2bPlayed: 1, r: 0.05 }).risk, 'med');
  assert.equal(availability({ tg: 20, gp: 20, b2b: 2, b2bPlayed: 0, r: 0.05 }).risk, 'low'); // 2 nights: too few to judge
  assert.equal(availability({}).availPct, null);
});
