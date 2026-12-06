// ESPN's public NBA news feed -> core.news_items (trade talk, injury and
// practice news, lineup notes), each linked to its ESPN story. Display only:
// statuses and rankings are untouched. Runs with the injury poll.
//   node ingest/news-feed.mjs
import { pathToFileURL } from 'node:url';
import { connect, track, upsert } from './lib/db.mjs';
import { espnItems } from '../lib/news-items.mjs';

export const ESPN_NEWS = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=50';

export async function pollNewsFeed(sql, { fetchJson } = {}) {
  const get = fetchJson ?? (async (u) => {
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SportsDataLive/1.0)' }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`${r.status} ${u}`);
    return r.json();
  });
  const feed = await get(ESPN_NEWS);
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
