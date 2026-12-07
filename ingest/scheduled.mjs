// Scheduled jobs, run by GitHub Actions (.github/workflows/jobs.yml).
//   node ingest/scheduled.mjs --job injuries|gamenight|nightly [--force]
// GitHub cron runs in UTC and doesn't know about daylight saving, so the
// workflow fires in both possible UTC hours and this script keeps only the
// runs inside the Eastern-time window (--force skips the check):
//   live       10 AM – 3 AM ET, every 15 min 7 PM – 1 AM and every 30 min
//              otherwise (the free Actions minutes allow no more): injury report + ESPN news feed;
//              from noon, also box scores of games that just finished
//              (afternoon games included), one re-rank if anything changed
//   nightly    4 AM ET: full re-check of 3 days, injuries, re-rank, news feed, signals, cleanup
// injuries and gamenight are the two halves of live, for running by hand.
// News items (feed, signals) are display only; a failure there is logged in
// the job's detail and never stops the status and ranking work.
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { connect, track } from './lib/db.mjs';
import { ingest } from './run.mjs';
import { rankRun } from './rank.mjs';
import { pollInjuries } from './injuries.mjs';
import { checkPhotos } from './photos.mjs';
import { loadBios } from './bios.mjs';
import { pollNewsFeed } from './news-feed.mjs';
import { boxSignals } from './signals.mjs';

const soft = (p) => p.catch((e) => ({ error: String(e.message).slice(0, 200) }));

export const WINDOWS = {
  live: (h) => h >= 10 || h < 3,          // 10:00–02:59
  nightly: (h) => h === 4,                // 04:00–04:59
};
// Box scores from noon (weekend and holiday tip-offs) until 3 AM.
export const GAME_HOURS = (h) => h >= 12 || h < 3;
// When most games end; the workflow runs live every 15 min in these hours.
export const PEAK_HOURS = (h) => h >= 19 || h < 1;

export function etHour(d = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(d));
}

export const JOBS = {
  async injuries(sql) {
    const r = await pollInjuries(sql);
    return { ...r, news_feed: await soft(pollNewsFeed(sql)) };
  },
  async gamenight(sql) {
    const r = { ingest: await ingest(sql, { days: 1 }) };
    if (r.ingest.new_games) r.rank = await rankRun(sql, { kind: 'ingest' });
    r.signals = await soft(boxSignals(sql, { days: 1 }));
    return r;
  },
  async live(sql, { hour = etHour(), force = false } = {}) {
    const r = {};
    if (force || GAME_HOURS(hour)) r.ingest = await ingest(sql, { days: 1 });
    r.injuries = await pollInjuries(sql, { rank: false });
    if (r.ingest?.new_games || r.injuries.apply?.changed) {
      r.rank = await rankRun(sql, { kind: r.ingest?.new_games ? 'ingest' : 'injury' });
    }
    r.news_feed = await soft(pollNewsFeed(sql));
    if (r.ingest) r.signals = await soft(boxSignals(sql, { days: 1 }));
    return r;
  },
  async nightly(sql) {
    const r = { ingest: await ingest(sql, { days: 3 }) };
    r.injuries = await pollInjuries(sql, { rank: false });
    r.rank = await rankRun(sql, { kind: 'nightly' });
    r.photos = await checkPhotos(sql).catch((e) => ({ error: String(e.message) }));
    r.bios = await loadBios(sql).catch((e) => ({ error: String(e.message) }));
    r.news_feed = await soft(pollNewsFeed(sql));
    r.signals = await soft(boxSignals(sql, { days: 3 }));
    // Keep the job log and old reports small.
    await sql`delete from core.ingest_runs where started_at < now() - interval '60 days'`;
    await sql`delete from core.injury_reports where published_at < now() - interval '14 days'`;
    await sql`delete from core.status_reports where kind = 'paste' and reported_at < now() - interval '120 days'`;
    await sql`delete from core.news_items where reported_at < now() - interval '60 days'`;
    return r;
  },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: o } = parseArgs({ options: { job: { type: 'string' }, force: { type: 'boolean' } } });
  if (!JOBS[o.job]) { console.error(`--job must be one of: ${Object.keys(JOBS).join(', ')}`); process.exit(2); }
  const h = etHour();
  if (!o.force && !WINDOWS[o.job](h)) { console.log(`${o.job}: ${h}:00 ET is outside its window; nothing to do.`); process.exit(0); }
  const sql = connect();
  try {
    console.log(JSON.stringify(await track(sql, o.job, () => JOBS[o.job](sql, { hour: h, force: o.force })), null, 1));
  } finally {
    await sql.end();
  }
}
