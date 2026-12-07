// ESPN's public NBA news feed -> core.news_items (trade talk, injury and
// practice news, lineup notes), each linked to its ESPN story. Display only:
// statuses and rankings are untouched. Runs with the injury poll.
//   node ingest/news-feed.mjs
import { pathToFileURL } from 'node:url';
import { connect, track, upsert } from './lib/db.mjs';
import { espnItems } from '../lib/news-items.mjs';

export const ESPN_NEWS = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=50';

// Failures throw one short, clear message. The scheduled jobs run this through
// soft() (ingest/scheduled.mjs), so a rate limit, an outage or a changed
// response is logged in the job's detail and the rest of the job carries on;
// the next run (15–30 min later) simply tries again.
async function getFeed(u) {
  let r;
  try {
    r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SportsDataLive/1.0)' }, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    throw new Error(`ESPN news feed: no answer (${e.name === 'TimeoutError' ? 'timed out after 30 s' : e.message})`);
  }
  if (r.status === 429) throw new Error(`ESPN news feed: rate-limited (429${r.headers.get('retry-after') ? `, retry after ${r.headers.get('retry-after')}` : ''})`);
  if (!r.ok) throw new Error(`ESPN news feed: HTTP ${r.status}`);
  try { return await r.json(); } catch { throw new Error('ESPN news feed: response was not JSON'); }
}

export async function pollNewsFeed(sql, { fetchJson } = {}) {
  const feed = await (fetchJson ?? getFeed)(ESPN_NEWS);
  // A changed response shape is reported, not silently counted as "no news".
  if (!Array.isArray(feed?.articles)) throw new Error('ESPN news feed: unexpected response (no articles list)');
  const players = new Map((await sql`select espn_id, player_id from core.players where espn_id is not null`).map((p) => [Number(p.espn_id), p.player_id]));
  const teams = new Map((await sql`select espn_id, team_id from core.teams where espn_id is not null`).map((t) => [Number(t.espn_id), t.team_id]));
  const rows = espnItems(feed, players, teams);
  await upsert(sql, 'core.news_items', rows, 'ext_id', { touch: false });
  return { articles: feed?.articles?.length ?? 0, items: rows.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sql = connect();
  try {
    console.log(JSON.stringify(await track(sql, 'news_feed', () => pollNewsFeed(sql)), null, 1));
  } finally {
    await sql.end();
  }
}
