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

test('next update follows the live and nightly schedule in Eastern time', async () => {
  const { nextUpdate, scheduledAt } = await import('../lib/schedule.mjs');
  const at = (iso) => nextUpdate(Date.parse(iso)).at.toISOString();
  // Winter (EST, UTC-5)
  assert.equal(at('2026-12-06T23:50:00Z'), '2026-12-07T00:07:00.000Z');  // 6:50 PM -> 7:07 PM
  assert.equal(at('2026-12-07T00:08:00Z'), '2026-12-07T00:22:00.000Z');  // peak: :22
  assert.equal(at('2026-12-07T06:40:00Z'), '2026-12-07T07:07:00.000Z');  // 1:40 AM -> 2:07 AM
  assert.equal(at('2026-12-07T07:40:00Z'), '2026-12-07T09:05:00.000Z');  // 2:40 AM -> nightly 4:05 AM
  const n = nextUpdate(Date.parse('2026-12-07T09:06:00Z'));             // 4:06 AM -> 10:07 AM live
  assert.equal(n.at.toISOString(), '2026-12-07T15:07:00.000Z'); assert.equal(n.job, 'live');
  // Summer (EDT, UTC-4)
  assert.equal(at('2026-07-01T14:00:00Z'), '2026-07-01T14:07:00.000Z');  // 10:00 AM -> 10:07 AM
  // Every Eastern minute the badge can name is a minute the cron fires in UTC.
  for (const off of [4, 5]) for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m++) {
    const job = scheduledAt(h, m); if (!job) continue;
    assert.ok(crons[job][(h + off) % 24]?.has(m), `${job} ${h}:${m} ET not in cron at UTC-${off}`);
  }
});

test('backup trigger starts a job only when GitHub missed one', async () => {
  const { backupJob } = await import('../lib/schedule.mjs');
  const { cronAuthorized } = await import('../lib/server/cron.mjs');
  const t = (iso) => Date.parse(iso);
  // 8:00 PM EST (peak): live if the last live run is 13+ min old
  assert.equal(backupJob(t('2026-12-08T01:00:00Z'), { liveAgo: 5 }), null);
  assert.equal(backupJob(t('2026-12-08T01:00:00Z'), { liveAgo: 14 }), 'live');
  assert.equal(backupJob(t('2026-12-08T01:00:00Z'), { liveAgo: null }), 'live');
  // 3:00 PM EST (off-peak): every 30 min, so 27+ min
  assert.equal(backupJob(t('2026-12-07T20:00:00Z'), { liveAgo: 20 }), null);
  assert.equal(backupJob(t('2026-12-07T20:00:00Z'), { liveAgo: 28 }), 'live');
  // 3:30 AM and 8:00 AM EST: outside every window
  assert.equal(backupJob(t('2026-12-07T08:30:00Z'), { liveAgo: null, nightlyAgo: null }), null);
  assert.equal(backupJob(t('2026-12-07T13:00:00Z'), { liveAgo: null, nightlyAgo: null }), null);
  // 4 AM EST: nightly from 4:15 if none in 20 h; never live
  assert.equal(backupJob(t('2026-12-07T09:10:00Z'), { nightlyAgo: null }), null);
  assert.equal(backupJob(t('2026-12-07T09:20:00Z'), { nightlyAgo: null }), 'nightly');
  assert.equal(backupJob(t('2026-12-07T09:35:00Z'), { nightlyAgo: null }), 'nightly');
  assert.equal(backupJob(t('2026-12-07T09:35:00Z'), { nightlyAgo: 25 }), null);
  assert.equal(backupJob(t('2026-12-07T09:35:00Z'), { nightlyAgo: 24 * 60 }), 'nightly');
  // Summer (EDT): 10:15 AM is inside the live window
  assert.equal(backupJob(t('2026-07-01T14:15:00Z'), { liveAgo: null }), 'live');

  const req = (auth) => ({ headers: new Headers(auth ? { authorization: auth } : {}) });
  const good = 's'.repeat(32);
  assert.equal(cronAuthorized(req(`Bearer ${good}`), good), true);
  for (const bad of [null, '', good, `Bearer ${good}x`, `bearer ${good}`]) assert.equal(cronAuthorized(req(bad), good), false, String(bad));
  assert.equal(cronAuthorized(req('Bearer short'), 'short'), false, 'secrets under 16 characters never work');
  assert.equal(cronAuthorized(req('Bearer '), undefined), false, 'no secret configured = closed');
});
