// When the scheduled jobs run, in Eastern hours (shared by ingest/scheduled.mjs
// and the site's "Next update" badge). The cron lines in
// .github/workflows/jobs.yml must match; test/scheduled.test.mjs checks it.
//   live     10 AM – 3 AM ET: :07 and :37, plus :22 and :52 from 7 PM to 1 AM
//   nightly  4:05 AM ET: full re-rank
import { TZ } from './et.mjs';

export const WINDOWS = {
  live: (h) => h >= 10 || h < 3,          // 10:00–02:59
  nightly: (h) => h === 4,                // 04:00–04:59
};
// Box scores from noon (weekend and holiday tip-offs) until 3 AM.
export const GAME_HOURS = (h) => h >= 12 || h < 3;
// When most games end; the workflow runs live every 15 min in these hours.
export const PEAK_HOURS = (h) => h >= 19 || h < 1;
export const LIVE_MINUTES = (h) => (PEAK_HOURS(h) ? [7, 22, 37, 52] : [7, 37]);
export const NIGHTLY_MINUTE = 5;

const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
function etHM(d) {
  const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return [Number(p.hour), Number(p.minute)];
}

// Is a job due to start at this Eastern hour and minute?
export function scheduledAt(h, m) {
  if (WINDOWS.live(h) && LIVE_MINUTES(h).includes(m)) return 'live';
  if (WINDOWS.nightly(h) && m === NIGHTLY_MINUTE) return 'nightly';
  return null;
}

// The next scheduled run after `now`: { at: Date, job }. Eastern offsets are
// whole hours, so stepping whole minutes from the next minute boundary works
// across daylight-saving changes. The longest gap is about 6 hours.
export function nextUpdate(now = Date.now()) {
  let t = Math.floor(Number(now) / 60e3) * 60e3 + 60e3;
  for (let i = 0; i < 26 * 60; i++, t += 60e3) {
    const d = new Date(t);
    const job = scheduledAt(...etHM(d));
    if (job) return { at: d, job };
  }
  return null;
}
