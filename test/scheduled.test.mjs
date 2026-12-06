import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { WINDOWS, etHour } from '../ingest/scheduled.mjs';

test('Eastern hour handles daylight saving', () => {
  assert.equal(etHour(new Date('2026-07-01T14:00:00Z')), 10);   // EDT, UTC-4
  assert.equal(etHour(new Date('2026-12-01T15:00:00Z')), 10);   // EST, UTC-5
  assert.equal(etHour(new Date('2026-12-01T05:00:00Z')), 0);
});

test('workflow cron hours cover every job window in summer and winter', async () => {
  const yml = await readFile(new URL('../.github/workflows/jobs.yml', import.meta.url), 'utf8');
  const hours = (expr) => expr.split(',').flatMap((p) => { const [a, b] = p.split('-').map(Number); return b == null ? [a] : Array.from({ length: b - a + 1 }, (_, i) => a + i); });
  const crons = {};
  for (const [, cron, job] of yml.matchAll(/- cron: '([^']+)'\s+#\s*(\w+)/g)) crons[job] = hours(cron.split(' ')[1]);
  assert.deepEqual(Object.keys(crons).sort(), Object.keys(WINDOWS).sort());
  for (const [job, hs] of Object.entries(crons)) for (const off of [4, 5]) {
    const hit = new Set(hs.map((u) => (u - off + 24) % 24));
    for (let h = 0; h < 24; h++) if (WINDOWS[job](h)) assert.ok(hit.has(h), `${job} misses ${h}:00 ET at UTC-${off}`);
  }
});
