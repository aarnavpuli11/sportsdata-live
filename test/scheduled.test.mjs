import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { WINDOWS, GAME_HOURS, PEAK_HOURS, etHour } from '../ingest/scheduled.mjs';

test('Eastern hour handles daylight saving', () => {
  assert.equal(etHour(new Date('2026-07-01T14:00:00Z')), 10);   // EDT, UTC-4
  assert.equal(etHour(new Date('2026-12-01T15:00:00Z')), 10);   // EST, UTC-5
  assert.equal(etHour(new Date('2026-12-01T05:00:00Z')), 0);
});

const yml = await readFile(new URL('../.github/workflows/jobs.yml', import.meta.url), 'utf8');
const range = (expr) => expr.split(',').flatMap((p) => { const [a, b] = p.split('-').map(Number); return b == null ? [a] : Array.from({ length: b - a + 1 }, (_, i) => a + i); });
// job -> UTC hour -> set of minutes it fires at
const crons = {};
for (const [, cron, job] of yml.matchAll(/- cron: '([^']+)'\s+#\s*(\w+)/g)) {
  const [min, hr] = cron.split(' ');
  for (const h of range(hr)) for (const m of range(min)) ((crons[job] ??= {})[h] ??= new Set()).add(m);
}
const runsPerDay = (job) => Object.values(crons[job]).reduce((n, m) => n + m.size, 0);

test('workflow cron hours cover every job window in summer and winter', () => {
  assert.deepEqual(Object.keys(crons).sort(), Object.keys(WINDOWS).sort());
  for (const [job, hs] of Object.entries(crons)) for (const off of [4, 5]) {
    const hit = new Set(Object.keys(hs).map((u) => (Number(u) - off + 24) % 24));
    for (let h = 0; h < 24; h++) if (WINDOWS[job](h)) assert.ok(hit.has(h), `${job} misses ${h}:00 ET at UTC-${off}`);
  }
});

test('live runs every 15 min when games end, every 30 min otherwise', () => {
  for (const off of [4, 5]) for (let h = 0; h < 24; h++) {
    if (!WINDOWS.live(h)) continue;
    const mins = crons.live[(h + off) % 24];
    assert.ok(mins.size >= (PEAK_HOURS(h) ? 4 : 2), `${h}:00 ET at UTC-${off}: ${mins.size} runs`);
  }
});

test('Actions minutes stay under the 2,000 free a month (31 days)', () => {
  // Each run is billed as at least 1 min; allow 5 for the nightly run that
  // does the work (the other nightly cron hour exits at once).
  const perDay = runsPerDay('live') * 1 + (runsPerDay('nightly') - 1) * 1 + 5;
  const month = perDay * 31;
  assert.ok(month <= 1800, `${month} min a month leaves no room for slow runs or manual ones`);
});

test('box scores load every 30 min from noon to 3 AM ET, inside the live window', () => {
  for (let h = 0; h < 24; h++) if (GAME_HOURS(h)) assert.ok(WINDOWS.live(h), `${h}:00 ET`);
  for (const h of [12, 13, 15, 19, 23, 0, 2]) assert.ok(GAME_HOURS(h), `games at ${h}:00 ET`);
  assert.ok(!GAME_HOURS(3) && !GAME_HOURS(10));
});
