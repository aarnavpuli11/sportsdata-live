import test from 'node:test';
import assert from 'node:assert/strict';
import { espnItems } from '../lib/news-items.mjs';
import { pollNewsFeed } from '../ingest/news-feed.mjs';

const players = new Map([[11, 1001]]);
const teams = new Map([[1, 101]]);
const good = { id: 1, type: 'HeadlineNews', headline: 'Morant suffers ankle sprain, will get an MRI', published: '2026-12-06T10:00:00Z', categories: [{ type: 'athlete', athleteId: 11 }] };

test('ESPN feed: a changed shape drops only the odd articles, never the batch', () => {
  for (const feed of [null, {}, { articles: null }, { articles: {} }, { articles: 'x' }]) assert.deepEqual(espnItems(feed, players, teams), []);
  const rows = espnItems({ articles: [
    null, 7, 'text',
    { ...good, id: { odd: true } },
    { ...good, id: 2, headline: { text: 'object headline' } },
    { ...good, id: 3, categories: 'athlete' },                 // categories not a list: no player, so skipped
    { ...good, id: 4, categories: [null, 5, { type: 'athlete', athleteId: 11 }] },
    { ...good, id: 5, published: 'not a date', lastModified: undefined },
    { ...good, id: 6, published: 'not a date', lastModified: '2026-12-06T11:00:00Z' },
    { ...good, id: 8, description: { html: true }, links: { web: { href: 42 } } },
    { ...good, id: 9, get headline() { throw new Error('getter blew up'); } },
    good,
  ] }, players, teams);
  assert.deepEqual(rows.map((r) => r.ext_id), ['espn:4:p1001', 'espn:6:p1001', 'espn:8:p1001', 'espn:1:p1001']);
  assert.equal(rows[1].reported_at, '2026-12-06T11:00:00Z', 'falls back to lastModified');
  assert.equal(rows[2].url, null);
});

test('ESPN feed: a story listed twice gives one row (one upsert key per batch)', () => {
  assert.deepEqual(espnItems({ articles: [good, { ...good }] }, players, teams).map((r) => r.ext_id), ['espn:1:p1001']);
});

// The database is never touched when the fetch or the shape fails.
const noDb = () => { throw new Error('database should not be used'); };

test('ESPN feed: rate limits, outages, HTML and changed shapes fail with a clear message', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const cases = [
    [async () => new Response('slow down', { status: 429, headers: { 'retry-after': '60' } }), /rate-limited \(429, retry after 60\)/],
    [async () => new Response('', { status: 503 }), /HTTP 503/],
    [async () => new Response('<html>Access denied</html>', { status: 200 }), /not JSON/],
    [async () => { throw new TypeError('fetch failed'); }, /no answer \(fetch failed\)/],
    [async () => Response.json({ headlines: [] }), /unexpected response/],
  ];
  for (const [fake, msg] of cases) {
    globalThis.fetch = fake;
    await assert.rejects(pollNewsFeed(noDb), (e) => msg.test(e.message) && e.message.startsWith('ESPN news feed:'));
  }
});

test('ESPN feed: an empty article list is fine and writes nothing', async () => {
  const sql = async () => [];
  assert.deepEqual(await pollNewsFeed(sql, { fetchJson: async () => ({ articles: [] }) }), { articles: 0, items: 0 });
});
