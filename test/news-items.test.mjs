import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyItem, espnItems, signalsFor } from '../lib/news-items.mjs';
import { safeUrl } from '../lib/links.mjs';
import { parsePaste } from '../lib/news.mjs';

test('headlines sort into kinds and labels', () => {
  assert.deepEqual(classifyItem('Lakers exploring trades for Austin Reaves, per sources'), { kind: 'trade', confidence: 'rumor' });
  assert.deepEqual(classifyItem('Hawks trade De’Andre Hunter to Cavaliers'), { kind: 'trade', confidence: 'reported' });
  assert.deepEqual(classifyItem('Embiid went through shootaround and is expected to play'), { kind: 'practice', confidence: 'reported' });
  assert.deepEqual(classifyItem('Morant suffers ankle sprain, will get an MRI'), { kind: 'injury', confidence: 'reported' });
  assert.deepEqual(classifyItem('Sengun will start at center tonight'), { kind: 'lineup', confidence: 'reported' });
  assert.deepEqual(classifyItem('Five things we learned in November'), { kind: 'article', confidence: 'reported' });
  assert.equal(classifyItem('Morant suffers ankle sprain', 3).confidence, 'rumor', 'Tier 3 is always a rumor');
  assert.equal(classifyItem('Morant could miss time with an ankle sprain').confidence, 'rumor');
});

test('only links from sites we show survive', () => {
  assert.equal(safeUrl('http://www.espn.com/nba/preview?gameId=401937105'), 'https://www.espn.com/nba/preview?gameId=401937105');
  assert.equal(safeUrl('https://espn.com/fantasy/basketball/story/_/id/1/x'), 'https://www.espn.com/fantasy/basketball/story/_/id/1/x');
  assert.equal(safeUrl('https://twitter.com/ShamsCharania/status/123'), 'https://x.com/ShamsCharania/status/123');
  assert.equal(safeUrl('https://www.nytimes.com/athletic/6123456/2026/12/05/lakers-trade/'), 'https://www.nytimes.com/athletic/6123456/2026/12/05/lakers-trade/');
  assert.equal(safeUrl('https://hoopshype.com/rumors/'), 'https://hoopshype.com/rumors/');
  assert.equal(safeUrl('https://evil.example/www.espn.com/'), null);
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('https://www.espn.com/nba/"onmouseover=x'), null);
  assert.equal(safeUrl(null), null);
});

test('ESPN feed: per-player rows, roundups and previews skipped, team trade stories kept', () => {
  const players = new Map([[11, 1001], [12, 1002], [13, 1003], [14, 1004]]);
  const teams = new Map([[1, 101], [2, 102]]);
  const ath = (...ids) => ids.map((id) => ({ type: 'athlete', athleteId: id }));
  const feed = { articles: [
    { id: 1, type: 'Story', headline: 'Bulls exploring trades for Zach LaVine', published: '2026-12-06T10:00:00Z', links: { web: { href: 'http://www.espn.com/nba/story/_/id/1/x' } }, categories: ath(11) },
    { id: 2, type: 'Preview', headline: 'Bulls host Nets', published: '2026-12-06T10:00:00Z', categories: ath(11, 12) },
    { id: 3, type: 'Story', headline: 'Fantasy basketball adds and NBA bets', published: '2026-12-06T10:00:00Z', categories: ath(11, 12) },
    { id: 4, type: 'Story', headline: 'Teams talking about a deadline trade', published: '2026-12-06T10:00:00Z', categories: [{ type: 'team', teamId: 1 }, { type: 'team', teamId: 2 }] },
    { id: 5, type: 'Story', headline: 'Four players on the move', published: '2026-12-06T10:00:00Z', categories: ath(11, 12, 13, 14) },
    { id: 6, type: 'Story', headline: 'A profile of a rising star', published: '2026-12-06T10:00:00Z', links: { web: { href: 'https://evil.example/x' } }, categories: ath(13) },
  ] };
  const rows = espnItems(feed, players, teams);
  assert.deepEqual(rows.map((r) => r.ext_id), ['espn:1:p1001', 'espn:4:t101', 'espn:4:t102', 'espn:6:p1003']);
  assert.equal(rows[0].kind, 'trade'); assert.equal(rows[0].confidence, 'rumor');
  assert.equal(rows[0].url, 'https://www.espn.com/nba/story/_/id/1/x');
  assert.equal(rows[3].kind, 'article'); assert.equal(rows[3].url, null, 'unknown host dropped');
});

test('box-score signals: DNP-CD, minutes drop, lineup moves; quiet for small roles', () => {
  const line = (d, o) => ({ game_id: `00226000${d}`, game_date: `2026-12-${d}`, at: `2026-12-${d}T00:00:00Z`, opp: 'BOS', played: true, dnp_reason: null, starter: false, minutes: 30, ...o });
  const old = [line('04', {}), line('03', {}), line('02', {}), line('01', {})];
  // newest first
  assert.deepEqual(signalsFor(1, [line('06', { played: false, dnp_reason: 'DNP_COACH', minutes: null }), ...old], '2026-12-05').map((s) => s.kind), ['dnp']);
  assert.deepEqual(signalsFor(1, [line('06', { minutes: 12 }), ...old], '2026-12-05').map((s) => s.kind), ['minutes']);
  assert.deepEqual(signalsFor(1, [line('06', { starter: true }), ...old], '2026-12-05').map((s) => s.kind), ['lineup']);
  const small = old.map((l) => ({ ...l, minutes: 9 }));
  assert.deepEqual(signalsFor(1, [line('06', { minutes: 2 }), ...small], '2026-12-05'), [], 'no minutes signal under 20 MPG');
  assert.deepEqual(signalsFor(1, [line('06', { minutes: 12 }), ...old.slice(0, 3)], '2026-12-05'), [], 'needs 4 earlier games');
  assert.deepEqual(signalsFor(1, [line('03', { minutes: 12 }), ...old.slice(2)], '2026-12-05'), [], 'older than since');
  const [s] = signalsFor(1, [line('06', { minutes: 12 }), ...old], '2026-12-05');
  assert.equal(s.url, 'https://www.nba.com/game/0022600006');
  assert.equal(s.confidence, 'signal');
  assert.match(s.headline, /Played 12 min vs BOS, down from 30/);
});

test('paste parser suggests a news item and picks up an article link', () => {
  const players = [{ player_id: 1, full_name: 'Zach LaVine', team_id: 1 }, { player_id: 2, full_name: 'Joel Embiid', team_id: 2 }];
  const r = parsePaste('The Bulls are exploring trades for Zach LaVine, per league sources. https://www.espn.com/nba/story/_/id/42/bulls-lavine', players, '2026-12-06');
  assert.equal(r.url, 'https://www.espn.com/nba/story/_/id/42/bulls-lavine');
  assert.equal(r.players[0].item_kind, 'trade');
  assert.equal(r.players[0].item_conf, 'rumor');
  assert.match(r.players[0].headline, /exploring trades/);
  const p = parsePaste('Joel Embiid went through shootaround this morning.', players, '2026-12-06');
  assert.equal(p.players[0].item_kind, 'practice');
  assert.equal(p.players[0].status, null, 'a practice note does not set a status');
});
