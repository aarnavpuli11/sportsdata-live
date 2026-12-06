import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playProbs, fpSamples, threshold, waitValue, lockCall } from '../lib/lockin.mjs';
import { etDay, etClock, etStamp, localStamp, localClock, localShort, localGameWhen, localDay, addDays, dayDiff, weekOf, weekdayName, countdown, gameWhen } from '../lib/et.mjs';

const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg ?? ''} ${a} vs ${b}`);

test('one game left: threshold is that game’s expected value', () => {
  near(threshold([1], [10, 20, 30]), 20);
});

test('two sure games: threshold = E[max(X, mean)]', () => {
  // X uniform on {10,20,30}: E[max(X,20)] = (20+20+30)/3
  near(threshold([1, 1], [10, 20, 30]), 70 / 3);
});

test('a game he may miss: threshold sits between his floor and his mean', () => {
  // p = 0.5, one game, X ∈ {10, 30}: s = 0.5·20 + 0.5·s → s = 20
  near(threshold([0.5], [10, 30]), 20);
  // Waiting with s in hand: miss the game and you keep s.
  near(waitValue(40, [0.5], [10, 30]), 0.5 * 20 + 0.5 * 40);
});

test('more games left raises the bar', () => {
  const xs = [12, 18, 25, 31, 40];
  const t = [1, 2, 3, 4].map((n) => threshold(Array(n).fill(0.95), xs));
  for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1], `t${i + 1} > t${i}`);
});

test('nothing to wait for', () => {
  assert.equal(threshold([], [10]), null);
  assert.equal(threshold([0, 0], [10]), null);
});

test('play chances follow the status', () => {
  assert.deepEqual(playProbs({ status: 'Out' }, 3), [0, 0, 0]);
  assert.deepEqual(playProbs({ status: 'Out', return_date: '2026-12-09', games_before_return: 1 }, 3), [0, 1, 1]);
  assert.deepEqual(playProbs({ status: 'Questionable' }, 2), [0.5, 1]);
  near(playProbs(null, 1, 0.4)[0], 0.85, 'durability cap');
});

test('samples keep the spread, centred on the projection', () => {
  assert.deepEqual(fpSamples([10, 20, 30], 25), [15, 25, 35]);
  assert.deepEqual(fpSamples([10], 10), [6, 8, 10, 12, 14]);
});

test('calls', () => {
  const xs = [10, 20, 30];
  assert.equal(lockCall({ last: 35, left: 1, probs: [1], xs }).call, 'lock');
  const w = lockCall({ last: 15, left: 1, probs: [1], xs });
  assert.equal(w.call, 'wait'); near(w.edge, -5);
  assert.equal(lockCall({ last: 15, left: 0, probs: [], xs }).call, 'final');
  const n = lockCall({ last: null, left: 2, probs: [1, 1], xs });
  assert.equal(n.call, 'next'); near(n.thr, 20);
  assert.equal(lockCall({ last: null, left: 0, probs: [], xs }).call, 'none');
});

test('league time does not depend on the machine’s time zone', () => {
  // 11:30 PM Eastern on Dec 6 is already Dec 7 in UTC and in Europe.
  const t = Date.parse('2026-12-07T04:30:00Z');
  assert.equal(etDay(t), '2026-12-06');
  assert.equal(etClock(t), '11:30 PM');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(dayDiff('2026-12-06', '2026-12-08'), 2);
  assert.deepEqual(weekOf('2026-12-06'), { start: '2026-11-30', end: '2026-12-06' }); // a Sunday
  assert.deepEqual(weekOf('2026-12-07'), { start: '2026-12-07', end: '2026-12-13' });
  assert.equal(weekdayName('2026-12-08'), 'Tue');
  assert.equal(countdown(2 * 3600e3 + 14 * 60e3), '2h 14m');
  assert.equal(countdown(-1), '');
  assert.equal(gameWhen({ date: '2026-12-06', start: '2026-12-07T00:30:00Z' }, '2026-12-06'), 'Today 7:30 PM ET');
  assert.equal(gameWhen({ date: '2026-12-08', start: null }, '2026-12-06'), 'Tue TBD');
  // Timestamps: always Eastern and labelled, whatever the machine's zone.
  assert.equal(etStamp('2026-12-07T04:30:00Z'), 'Dec 6, 11:30 PM ET');
  assert.equal(etStamp(Date.parse('2026-07-01T16:00:00Z')), 'Jul 1, 12:00 PM ET'); // daylight time
  assert.equal(etStamp(null), '–');
  assert.equal(etStamp('not a date'), '–');
});

test('times of day print in the visitor zone; league dates stay Eastern', () => {
  const tip = '2026-12-07T03:30:00Z';                        // 10:30 PM ET, Dec 6
  assert.equal(localClock(tip, 'America/Phoenix'), '8:30 PM MST');
  assert.equal(localClock(tip, 'America/New_York'), '10:30 PM EST');
  assert.equal(localStamp('2026-12-06T09:02:00Z', 'America/Los_Angeles'), 'Dec 6, 1:02 AM PST');
  assert.equal(localStamp(null, 'America/Phoenix'), '–');
  // Same league game (Dec 6 ET) is Today in Phoenix, Tomorrow in Tokyo.
  const now = Date.parse('2026-12-06T12:00:00Z');   // Dec 6 in both zones
  assert.equal(localGameWhen({ date: '2026-12-06', start: tip }, 'America/Phoenix', now), 'Today 8:30 PM MST');
  assert.equal(localGameWhen({ date: '2026-12-06', start: tip }, 'Asia/Tokyo', now), 'Tmrw 12:30 PM GMT+9');
  assert.equal(localGameWhen({ date: '2026-12-08', start: null }, 'Asia/Tokyo', now), 'Tue TBD');
  assert.equal(localShort('2026-12-05T12:00:00Z', 'America/Phoenix', now), 'Dec 5');
  assert.equal(localDay(tip, 'Asia/Tokyo'), '2026-12-07');
  assert.equal(etDay(tip), '2026-12-06');                    // the slate does not move
});
