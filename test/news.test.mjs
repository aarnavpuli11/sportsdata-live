import test from 'node:test';
import assert from 'node:assert/strict';
import { normName, flipName, playerIndex, reportTime, latestReportUrl, parseInjuryReport, espnStatus, espnAthleteId, resolveStatus, statusFromText, tagsFromText, handleFromText, parsePaste, OFFICIAL } from '../lib/news.mjs';
import { statusLabel } from '../lib/ranking.mjs';

const T = '2026-12-06';
const players = [
  { player_id: 1, full_name: 'Nikola Jokić', team_id: 10 },
  { player_id: 2, full_name: 'Jaren Jackson Jr.', team_id: 20 },
  { player_id: 3, full_name: 'Jalen Williams', team_id: 30 },
  { player_id: 4, full_name: 'Jaylin Williams', team_id: 30 },
  { player_id: 5, full_name: 'Victor Wembanyama', team_id: 40 },
  { player_id: 6, full_name: 'Nicolas Claxton', team_id: 50 },
  { player_id: 7, full_name: 'Cade Cunningham', team_id: 60 },
  { player_id: 8, full_name: 'Jalen Duren', team_id: 60 },
];

test('names normalise and flip', () => {
  assert.equal(normName('Nikola Jokić'), 'nikola jokic');
  assert.equal(normName('Jaren Jackson Jr.'), 'jaren jackson');
  assert.equal(flipName('Jackson Jr., Jaren'), 'Jaren Jackson Jr.');
  const ix = playerIndex(players);
  assert.equal(ix.match('Jaren Jackson Jr.').player_id, 2);
  assert.equal(ix.match('Nic Claxton', 50).player_id, 6);       // unique last name on the team
  assert.equal(ix.match('Nic Claxton'), null);                  // no team: exact only
});

test('official report URLs', () => {
  assert.equal(reportTime('https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-05_07_30PM.pdf'), '2026-12-05 19:30');
  assert.equal(reportTime('x/Injury-Report_2026-12-06_12_00AM.pdf'), '2026-12-06 00:00');
  assert.equal(reportTime('x/Injury-Report_2025-01-15_05PM.pdf'), '2025-01-15 17:00');
  const html = ['05_00PM', '11_45AM', '07_30PM', '01_15PM'].map((t) => `<a href="https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-05_${t}.pdf">`).join('');
  assert.match(latestReportUrl(html), /07_30PM/);
});

test('official report rows from PDF text positions', () => {
  const it = (s, x, y) => s.split(' ').map((w, k) => ({ s: w, x: x + k * 30, y }));
  const p1 = [
    ...it('Game Date', 23, 480), ...it('Game Time', 120, 480), { s: 'Matchup', x: 200, y: 480 }, { s: 'Team', x: 264, y: 480 },
    ...it('Player Name', 425, 480), ...it('Current Status', 586, 480), { s: 'Reason', x: 666, y: 480 },
    { s: '12/05/2026', x: 24, y: 452 }, ...it('BOS@DET', 201, 452), ...it('Detroit Pistons', 265, 452),
    ...it('Cunningham, Cade', 426, 452), { s: 'Out', x: 587, y: 452 }, ...it('Injury/Illness - Right Knee', 667, 459), { s: 'Tendinopathy', x: 667, y: 445 },
    ...it('Duren, Jalen', 426, 416), { s: 'Available', x: 587, y: 416 },
    ...it('Boston Celtics', 265, 380), ...it('NOT YET SUBMITTED', 426, 380),
  ];
  const p2 = [...it('Jackson Jr., Jaren', 426, 505), { s: 'Questionable', x: 587, y: 505 }];
  const rows = parseInjuryReport([p1, p2]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { game_date: '2026-12-05', team: 'Detroit Pistons', player: 'Cade Cunningham', status: 'Out', reason: 'Injury/Illness - Right Knee Tendinopathy' });
  assert.equal(rows[1].status, 'Healthy');
  assert.equal(rows[2].team, 'Boston Celtics');       // carried onto page 2
  assert.equal(rows[2].player, 'Jaren Jackson Jr.');
});

test('ESPN statuses', () => {
  assert.deepEqual(espnStatus({ status: 'Out', details: { fantasyStatus: { abbreviation: 'OFS' }, returnDate: '2027-04-01' } }), { status: 'Out', return_date: null });
  assert.deepEqual(espnStatus({ status: 'Out', details: { returnDate: '2026-12-10' } }), { status: 'Out', return_date: '2026-12-10' });
  assert.deepEqual(espnStatus({ status: 'Day-To-Day', details: {} }), { status: 'Questionable', return_date: null });
  assert.equal(espnAthleteId({ athlete: { links: [{ href: 'https://www.espn.com/nba/player/_/id/4397020/luguentz-dort' }] } }), 4397020);
});

test('resolver: newest top-tier wins, ESPN fills gaps, official Out keeps a longer absence', () => {
  const at = (h) => `2026-12-06T${String(h).padStart(2, '0')}:00:00Z`;
  const espn = { kind: 'espn', source: 'ESPN', tier: 3, status: 'Out', return_date: '2026-12-20', reported_at: at(1) };
  const shams = { kind: 'paste', source: '@ShamsCharania', tier: 1, status: 'Out', return_date: '2026-12-15', reported_at: at(2), url: 'https://x.com/s/status/1' };
  const off = { kind: 'nba_report', source: OFFICIAL, tier: 0, status: 'Out', return_date: '2026-12-07', game_only: true, reported_at: at(3) };
  const t3 = { kind: 'paste', source: '@Underdog__NBA', tier: 3, status: 'Healthy', reported_at: at(4) };
  assert.equal(resolveStatus([espn], T).return_date, '2026-12-20');
  assert.equal(resolveStatus([espn, shams], T).source, '@ShamsCharania');
  assert.equal(resolveStatus([espn, shams, t3], T).status, 'Out');                    // Tier 3 can't override Tier 1
  const r = resolveStatus([espn, shams, off], T);
  assert.equal(r.source, OFFICIAL); assert.equal(r.return_date, '2026-12-15');         // borrowed from Tier 1, not ESPN
  assert.equal(resolveStatus([off], T).return_date, '2026-12-07');
  assert.equal(resolveStatus([{ ...espn, return_date: null }, off], T).return_date, null);  // out for season stays
  const back = { kind: 'nba_report', source: OFFICIAL, tier: 0, status: 'Healthy', reported_at: at(5) };
  assert.equal(resolveStatus([espn, shams, back], T).status, 'Healthy');
  assert.equal(resolveStatus([{ ...espn, return_date: T }], T), null);                // date passed
  assert.equal(resolveStatus([], T), null);
});

test('return dates: only a source-stated date is confirmed, and only that prints as a date', () => {
  const at = (h) => `2026-12-06T${String(h).padStart(2, '0')}:00:00Z`;
  const espn = { kind: 'espn', source: 'ESPN', tier: 3, status: 'Out', return_date: '2026-12-20', reported_at: at(1) };
  const said = { kind: 'paste', source: '@ShamsCharania', tier: 1, status: 'Out', return_date: '2026-12-15', return_confirmed: true, reported_at: at(2) };
  const off = { kind: 'nba_report', source: OFFICIAL, tier: 0, status: 'Out', return_date: '2026-12-07', game_only: true, reported_at: at(3) };
  assert.equal(resolveStatus([espn], T).return_confirmed, false);                    // ESPN estimate
  assert.equal(resolveStatus([off], T).return_confirmed, false);                     // one-game official Out
  assert.equal(resolveStatus([{ ...off, return_confirmed: true }], T).return_confirmed, false);
  assert.equal(resolveStatus([espn, said], T).return_confirmed, true);
  const r = resolveStatus([said, off], T);                                           // borrowed date keeps its flag
  assert.equal(r.return_date, '2026-12-15'); assert.equal(r.return_confirmed, true);
  assert.equal(resolveStatus([espn, off], T).return_confirmed, false);
  assert.equal(statusLabel({ status: 'Out', return_date: '2026-12-20' }), 'Out · return not confirmed');
  assert.equal(statusLabel({ status: 'Out', return_date: '2026-12-20', return_confirmed: true }), 'Out until Dec 20');
  assert.equal(statusLabel({ status: 'Out', return_date: null }), 'Out (counted as season)');
});

test('status phrases', () => {
  const s = (t) => statusFromText(t, T);
  assert.deepEqual(s('Jokic will miss 2-4 weeks with a sprained ankle'), { status: 'Out', return_date: '2027-01-04' });
  assert.deepEqual(s('He will be re-evaluated in two weeks'), { status: 'Out', return_date: '2026-12-21' });
  assert.deepEqual(s('expected to return in about three weeks'), { status: 'Out', return_date: '2026-12-28' });
  assert.deepEqual(s('will miss the next two games'), { status: 'Out', games: 2 });
  assert.deepEqual(s('suffered a torn ACL and is out for the season'), { status: 'Out', return_date: null });
  assert.deepEqual(s('is out indefinitely'), { status: 'Out', return_date: null });
  assert.deepEqual(s("has been ruled out for Saturday's game"), { status: 'Out', game_only: true });
  assert.deepEqual(s("won't play tonight vs. Boston"), { status: 'Out', game_only: true });
  assert.deepEqual(s('is questionable for Sunday'), { status: 'Questionable' });
  assert.deepEqual(s('is a game-time decision'), { status: 'Questionable' });
  assert.deepEqual(s('has been downgraded to doubtful'), { status: 'Doubtful' });
  assert.deepEqual(s('is probable'), { status: 'Probable' });
  assert.deepEqual(s('will play tonight on a 24-minute restriction'), { status: 'Min restriction', cap: 24 });
  assert.deepEqual(s('will return tonight but be on a minutes restriction of around 20 minutes'), { status: 'Min restriction', cap: 20 });
  assert.deepEqual(s('has been cleared and will play tonight'), { status: 'Healthy' });
  assert.deepEqual(s('will rest on the second night of the back-to-back'), { status: 'Rest' });
  assert.equal(s('scored 40 points last night'), null);
  assert.deepEqual(tagsFromText('Smith will start tonight in place of Jones'), ['starting']);
  assert.deepEqual(tagsFromText('Jones will come off the bench'), ['bench']);
  assert.deepEqual(tagsFromText('He moves out of the starting lineup and will see fewer minutes'), ['bench', 'min_down']);
  assert.deepEqual(tagsFromText('expect an expanded role'), ['min_up']);
});

test('handles', () => {
  assert.deepEqual(handleFromText('see https://x.com/ShamsCharania/status/123456?s=20'), { handle: 'ShamsCharania', url: 'https://x.com/ShamsCharania/status/123456' });
  assert.equal(handleFromText('Breaking news — Shams Charania (@ShamsCharania) December 6, 2026').handle, 'ShamsCharania');
  assert.equal(handleFromText('no handle here').handle, null);
});

test('paste parser', () => {
  const a = parsePaste('Breaking: Denver Nuggets star Nikola Jokic has suffered a left knee sprain and will be re-evaluated in two weeks, sources tell ESPN.\n— Shams Charania (@ShamsCharania) December 6, 2026', players, T);
  assert.equal(a.handle, 'ShamsCharania');
  assert.equal(a.players.length, 1);
  assert.equal(a.players[0].player_id, 1);
  assert.equal(a.players[0].status, 'Out');
  assert.equal(a.players[0].return_date, '2026-12-21');

  // Two players in one sentence; a follow-up sentence about "He".
  const b = parsePaste('Pistons say Cade Cunningham and Jalen Duren are out tonight. Duren will come off the bench when he returns. https://x.com/rodboone/status/99', players, T);
  assert.equal(b.handle, 'rodboone');
  const ids = b.players.map((p) => p.player_id).sort();
  assert.deepEqual(ids, [7, 8]);
  const duren = b.players.find((p) => p.player_id === 8);
  assert.equal(duren.status, 'Out'); assert.equal(duren.game_only, true);
  assert.deepEqual(duren.tags, ['bench']);

  // Ambiguous last name (two Williamses) is not guessed; unique last name is.
  const c = parsePaste('Williams will start. Wembanyama is probable.', players, T);
  assert.deepEqual(c.players.map((p) => p.player_id), [5]);
  assert.equal(c.players[0].match, 'last');

  // Accents and suffixes.
  const d = parsePaste('Nikola Jokić (ankle) is questionable. Jaren Jackson is doubtful.', players, T);
  assert.equal(d.players.find((p) => p.player_id === 1).status, 'Questionable');
  assert.equal(d.players.find((p) => p.player_id === 2).status, 'Doubtful');
});
