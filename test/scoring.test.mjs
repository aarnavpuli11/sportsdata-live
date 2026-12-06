import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESETS, STAT_KEYS, fromPreset, normalizeProfile, lineFP, lineBreakdown, sumsFP, fpg, bonusFlags,
  badges, encodeProfile, decodeProfile, matchPreset, syncPreset,
} from '../lib/scoring.mjs';

test('preset label follows the live numbers', () => {
  const espn = fromPreset('espn');
  assert.equal(matchPreset(espn), 'espn');
  assert.equal(syncPreset(espn).preset, 'espn');
  const edited = { ...espn, w: { ...espn.w, stl: 5 } };
  assert.equal(syncPreset(edited).preset, 'custom');                         // edit -> Custom
  assert.equal(syncPreset({ ...edited, w: espn.w, preset: 'custom' }).preset, 'espn'); // edited back -> ESPN again
  assert.equal(syncPreset({ ...espn, on: { ...espn.on, tov: false } }).preset, 'custom'); // a stat switched off
  assert.equal(syncPreset({ ...espn, stack: false }).preset, 'custom');
  assert.equal(syncPreset({ ...fromPreset('nba'), preset: 'fd' }).preset, 'fd');   // same numbers: keep the chosen one
  assert.equal(syncPreset({ ...edited, preset: 'cbs' }).preset, 'cbs');            // filling in CBS keeps its name
});

const line = (o) => ({ pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, tf: 0, ...o });
const g1 = line({ pts: 30, fgm: 11, fga: 20, tpm: 3, tpa: 7, ftm: 5, fta: 6, reb: 10, ast: 8, stl: 2, blk: 1, tov: 3, pf: 2 });

test('ESPN default, worked by hand', () => {
  // 30 + 3 + 22 - 20 + 5 - 6 + 10 + 16 + 8 + 4 - 6
  assert.equal(lineFP(g1, fromPreset('espn')), 66);
});

test('site default adds the double-double bonus', () => {
  assert.equal(lineFP(g1, fromPreset('site')), 69);
});

test('triple-double stacking', () => {
  const td = line({ pts: 20, fgm: 8, fga: 15, ftm: 4, fta: 4, reb: 12, ast: 10 });
  const base = lineFP(td, fromPreset('espn'));
  const site = fromPreset('site');
  assert.equal(lineFP(td, site), base + 5 + 3);
  assert.equal(lineFP(td, { ...site, stack: false }), base + 5);
});

test('50-point game earns the 40+ and the 50+ bonus', () => {
  const g = line({ pts: 52, fgm: 18, fga: 30, ftm: 12, fta: 14, reb: 5, ast: 4 });
  assert.deepEqual(bonusFlags(g), { dd: 0, td: 0, p40: 1, p50: 1 });
  const s = fromPreset('sleeper');
  // 52*.5 + 5 + 4 + 40+ (2) + 50+ (2)
  assert.equal(lineFP(g, s), 26 + 5 + 4 + 2 + 2);
});

test('missed shots, technicals and on/off switches', () => {
  const p = normalizeProfile({ w: { fgmiss: -1, ftmiss: -0.5, tech: -2, pts: 1 }, on: { pts: false } });
  const g = line({ pts: 10, fgm: 4, fga: 10, ftm: 2, fta: 4, tf: 1 });
  assert.equal(lineFP(g, p), -6 - 1 - 2);
  assert.equal(lineFP({ ...g, tf: null }, p), -7, 'backfill rows have no technicals');
});

test('any finite number is allowed; junk becomes 0', () => {
  const p = normalizeProfile({ preset: 'custom', w: { tpm: 100, pts: 'abc', reb: Infinity, ast: '2.5', stl: null } });
  assert.equal(p.w.tpm, 100);
  assert.equal(p.w.pts, 0);
  assert.equal(p.w.reb, 0);
  assert.equal(p.w.ast, 2.5);
  assert.equal(p.w.stl, 0);
  assert.equal(Object.keys(p.w).length, STAT_KEYS.length);
  assert.equal(normalizeProfile(null).preset, 'site');
  assert.equal(normalizeProfile({ preset: 'evil', w: {} }).preset, 'custom');
});

test('window sums give the same FP as adding up the games (every preset)', () => {
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 16807) % 2147483647) % (n + 1));
  const games = Array.from({ length: 40 }, () => {
    const fga = rnd(30), fgm = rnd(fga), tpa = rnd(12), tpm = Math.min(rnd(tpa), fgm), fta = rnd(14), ftm = rnd(fta);
    const oreb = rnd(6), dreb = rnd(14);
    return line({ pts: 2 * fgm + tpm + ftm + rnd(1) * 12, fgm, fga, tpm, tpa, ftm, fta, oreb, dreb, reb: oreb + dreb,
      ast: rnd(14), stl: rnd(10), blk: rnd(10), tov: rnd(7), pf: rnd(6), tf: rnd(1), minutes: rnd(44) });
  });
  const sums = { gp: games.length, min: 0 };
  for (const g of games) {
    for (const k of ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf']) sums[k] = (sums[k] ?? 0) + g[k];
    sums.tech = (sums.tech ?? 0) + g.tf;
    const f = bonusFlags(g);
    for (const k of ['dd', 'td', 'p40', 'p50']) sums[k] = (sums[k] ?? 0) + f[k];
  }
  assert.ok(sums.dd > 0 && sums.td > 0 && sums.p40 > 0, 'sample includes bonus games');
  const custom = normalizeProfile({ w: Object.fromEntries(STAT_KEYS.map((k, i) => [k, (i % 5) - 2.25])) });
  for (const prof of [...PRESETS.filter((p) => p.w).map((p) => fromPreset(p.id)), custom, { ...custom, stack: false }]) {
    const byGame = games.reduce((a, g) => a + lineFP(g, prof), 0);
    assert.ok(Math.abs(sumsFP(sums, prof) - byGame) < 1e-9, `${prof.preset}: ${sumsFP(sums, prof)} vs ${byGame}`);
  }
});

test('breakdown lists each scoring stat and adds up', () => {
  const b = lineBreakdown(g1, fromPreset('site'));
  assert.deepEqual(b.find((x) => x.k === 'stl'), { k: 'stl', label: 'Steals', value: 2, points: 4, fp: 8 });
  assert.ok(b.some((x) => x.k === 'dd'));
  assert.equal(b.reduce((a, x) => a + x.fp, 0), 69);
});

test('badges', () => {
  const prof = fromPreset('nba'); // FP = pts here
  const w = (gp, pts, min) => ({ gp, pts, min });
  assert.deepEqual(badges({ Season: w(20, 400, 600), L5: w(5, 115, 150) }, prof).map((b) => b.id), ['hot']);
  assert.deepEqual(badges({ Season: w(20, 400, 600), L5: w(5, 114, 150) }, prof).map((b) => b.id), []);
  assert.deepEqual(badges({ Season: w(20, 400, 600), L5: w(5, 85, 150) }, prof).map((b) => b.id), ['cold']);
  assert.deepEqual(badges({ Season: w(20, 400, 600), L5: w(5, 100, 170) }, prof).map((b) => b.id), ['role_up']);
  assert.deepEqual(badges({ Season: w(20, 400, 600), L5: w(5, 100, 130) }, prof).map((b) => b.id), ['role_down']);
  assert.deepEqual(badges({ Season: w(4, 80, 120), L5: w(4, 120, 120) }, prof), [], 'needs 5 games');
  assert.equal(fpg(w(20, 400, 600), prof), 20);
});

test('share codes round-trip and reject junk', () => {
  const p = normalizeProfile({ preset: 'custom', w: { ...fromPreset('dk').w, tpm: 100, pf: -0.25 }, on: { tov: false }, stack: false });
  const code = encodeProfile(p);
  assert.match(code, /^SL1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeProfile(code), p);
  assert.deepEqual(decodeProfile(encodeProfile(fromPreset('site'))), fromPreset('site'));
  for (const bad of ['', 'hello', 'SL1.', 'SL1.!!!', 'SL1.' + Buffer.from('[1,2]').toString('base64url'), 'SL2.e30']) {
    assert.equal(decodeProfile(bad), null, bad);
  }
});
