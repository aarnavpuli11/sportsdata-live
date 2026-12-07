import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSleeper, parseEspn, scoringFrom, SLEEPER_STAT, leagueProfile, standings, winPct, projectLeague, phi, espnLeagueId, teamWeek } from '../lib/league.mjs';
import { sleeperRows } from '../ingest/sleeper-ids.mjs';
import { fromPreset } from '../lib/scoring.mjs';

// Shapes follow Sleeper's documented API (docs.sleeper.com).
const sleeperRaw = {
  state: { week: 7, display_week: 7, league_season: '2026' },
  league: {
    league_id: '1180000000000000000', name: 'Office Hoops', season: '2026', status: 'in_season', sport: 'nba',
    settings: { playoff_week_start: 20 },
    roster_positions: ['PG', 'SG', 'G', 'SF', 'PF', 'F', 'C', 'UTIL', 'UTIL', 'UTIL', 'BN', 'BN', 'BN', 'IR'],
    scoring_settings: { pts: 0.5, tpm: 0.5, reb: 1, ast: 1, stl: 2, blk: 2, to: -1, dd: 1, td: 2, bonus_pt_40p: 2, bonus_pt_50p: 2, tf: -2, ff: -2 },
  },
  rosters: [
    { roster_id: 1, owner_id: 'u1', players: ['100', '101', '999'], settings: { wins: 5, losses: 1, ties: 0, fpts: 4200, fpts_decimal: 50, fpts_against: 3900 } },
    { roster_id: 2, owner_id: 'u2', players: ['102'], settings: { wins: 2, losses: 4, ties: 0, fpts: 3800, fpts_decimal: 0, fpts_against: 4100 } },
  ],
  users: [{ user_id: 'u1', display_name: 'aarnav', metadata: { team_name: 'Buckets' } }, { user_id: 'u2', display_name: 'pat' }],
  matchups: {
    6: [{ roster_id: 1, matchup_id: 1, points: 720.5 }, { roster_id: 2, matchup_id: 1, points: 650 }],
    7: [{ roster_id: 1, matchup_id: 1, points: 300 }, { roster_id: 2, matchup_id: 1, points: 280 }],
    8: [{ roster_id: 1, matchup_id: 1, points: 0 }, { roster_id: 2, matchup_id: 1, points: 0 }],
  },
  transactions: [
    { type: 'free_agent', status: 'complete', created: 1796500000000, adds: { 101: 1 }, drops: { 103: 1 } },
    { type: 'trade', status: 'complete', created: 1796600000000, adds: { 102: 2, 100: 1 }, drops: { 102: 1, 100: 2 } },
    { type: 'waiver', status: 'failed', created: 1796700000000, adds: { 104: 2 } },
  ],
};
const sIds = new Map([['100', { pid: 2544, name: 'LeBron James' }], ['101', { pid: 201939, name: 'Stephen Curry' }], ['102', { pid: 203999, name: 'Nikola Jokić' }], ['103', { pid: null, name: 'Two-Way Guy' }]]);

test('Sleeper league normalises standings, schedule, scoring and activity', () => {
  const lg = parseSleeper(sleeperRaw, sIds);
  assert.equal(lg.name, 'Office Hoops'); assert.equal(lg.kind, 'points');
  assert.equal(lg.slots, 10); assert.equal(lg.regWeeks, 19); assert.equal(lg.week, 7);
  const a = lg.teams.find((t) => t.id === 1);
  assert.equal(a.name, 'Buckets'); assert.equal(a.owner, 'aarnav'); assert.equal(a.pf, 4200.5);
  assert.deepEqual(a.players.map((p) => p.pid), [2544, 201939, null]);   // 999 unknown: not guessed
  assert.equal(lg.schedule.filter((m) => m.week === 6)[0].pa, 720.5);
  assert.equal(lg.scoring.w.pts, 0.5); assert.equal(lg.scoring.w.tov, -1); assert.equal(lg.scoring.w.p50, 2);
  assert.equal(lg.scoring.w.tech, -2, 'technical fouls (tf), as in a real Sleeper league');
  assert.deepEqual(lg.scoring.unsupported.map((u) => u.label), ['Flagrant fouls']);
  assert.equal(lg.activity.length, 4, 'failed waiver left out; trade lists each player once');
  assert.equal(lg.activity[0].kind, 'trade');
  assert.deepEqual(lg.activity.filter((x) => x.kind === 'drop').map((x) => x.name), ['Two-Way Guy']);
});

test('Sleeper scoring equals the Sleeper preset when the league uses the defaults', () => {
  const s = scoringFrom(Object.entries({ pts: 0.5, tpm: 0.5, reb: 1, ast: 1, stl: 2, blk: 2, to: -1, dd: 1, td: 2, bonus_pt_40p: 2, bonus_pt_50p: 2 }), SLEEPER_STAT);
  assert.deepEqual(leagueProfile(s).w, fromPreset('sleeper').w);
});

// Shapes follow ESPN's fantasy v3 API for basketball (views mTeam, mRoster, mMatchupScore, mSettings, mStatus).
const espnRaw = {
  id: 424242, seasonId: 2027,
  status: { currentMatchupPeriod: 7 },
  settings: {
    name: 'ESPN Friends',
    scoringSettings: { scoringType: 'H2H_POINTS', scoringItems: [{ statId: 0, points: 1 }, { statId: 17, points: 1 }, { statId: 13, points: 2 }, { statId: 14, points: -1 }, { statId: 15, points: 1 }, { statId: 16, points: -1 }, { statId: 6, points: 1 }, { statId: 3, points: 2 }, { statId: 2, points: 4 }, { statId: 1, points: 4 }, { statId: 11, points: -2 }, { statId: 39, points: 10 }] },
    rosterSettings: { lineupSlotCounts: { 0: 1, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 11: 3, 12: 3, 13: 1 } },
    scheduleSettings: { matchupPeriodCount: 19 },
  },
  members: [{ id: '{A}', displayName: 'aarnav' }, { id: '{B}', firstName: 'Pat', lastName: 'Lee' }],
  teams: [
    { id: 1, name: 'Dunk City', primaryOwner: '{A}', record: { overall: { wins: 4, losses: 2, ties: 0, pointsFor: 5100, pointsAgainst: 4800 } }, roster: { entries: [{ playerId: 1966, lineupSlotId: 0, playerPoolEntry: { player: { id: 1966, fullName: 'LeBron James' } } }, { playerId: 5, playerPoolEntry: { player: { id: 5, fullName: 'Unknown Rookie' } } }] } },
    { id: 2, location: 'Team', nickname: 'Lee', primaryOwner: '{B}', record: { overall: { wins: 2, losses: 4, ties: 0, pointsFor: 4700, pointsAgainst: 5000 } }, roster: { entries: [] } },
  ],
  schedule: [
    { matchupPeriodId: 6, home: { teamId: 1, totalPoints: 820 }, away: { teamId: 2, totalPoints: 790 }, winner: 'HOME', playoffTierType: 'NONE' },
    { matchupPeriodId: 7, home: { teamId: 2, totalPoints: 200 }, away: { teamId: 1, totalPoints: 260 }, winner: 'UNDECIDED', playoffTierType: 'NONE' },
    { matchupPeriodId: 8, home: { teamId: 1, totalPoints: 0 }, away: { teamId: 2, totalPoints: 0 }, winner: 'UNDECIDED', playoffTierType: 'NONE' },
    { matchupPeriodId: 20, home: { teamId: 1 }, away: { teamId: 2 }, playoffTierType: 'WINNERS_BRACKET' },
  ],
};
// Transactions (view mTransactions2), as ESPN returned them for a real public league.
const espnComm = { transactions: [
  { status: 'EXECUTED', type: 'FREEAGENT', proposedDate: 1796600000000, items: [{ type: 'ADD', playerId: 1966, fromTeamId: 0, toTeamId: 1 }, { type: 'DROP', playerId: 5, fromTeamId: 1, toTeamId: 0 }] },
  { status: 'EXECUTED', type: 'ROSTER', proposedDate: 1796605189127, items: [{ type: 'LINEUP', playerId: 4433255, fromTeamId: 0, toTeamId: 0 }] },
  { status: 'CANCELED', type: 'WAIVER', proposedDate: 1796600000001, items: [{ type: 'ADD', playerId: 9, toTeamId: 2 }] },
] };

test('ESPN league normalises standings, schedule, scoring and activity', () => {
  const lg = parseEspn(espnRaw, espnComm, new Map([['1966', { pid: 2544, name: 'LeBron James' }]]));
  assert.equal(lg.name, 'ESPN Friends'); assert.equal(lg.kind, 'points'); assert.equal(lg.slots, 10); assert.equal(lg.regWeeks, 19); assert.equal(lg.week, 7);
  assert.equal(lg.teams[1].name, 'Team Lee'); assert.equal(lg.teams[1].owner, 'Pat Lee');
  assert.deepEqual(lg.teams[0].players.map((p) => [p.pid, p.name]), [[2544, 'LeBron James'], [null, 'Unknown Rookie']]);
  assert.deepEqual(lg.scoring.w, fromPreset('espn').w, 'ESPN default scoring maps onto the ESPN preset');
  assert.deepEqual(lg.scoring.unsupported.map((u) => u.label), ['Quadruple-doubles']);
  assert.equal(lg.schedule.length, 3, 'playoff matchups left out');
  assert.equal(lg.schedule.find((m) => m.week === 8).pa, null, 'future week has no score yet');
  assert.deepEqual(lg.activity.map((a) => [a.kind, a.team]), [['add', 1], ['drop', 1]]);
  assert.equal(parseEspn({ ...espnRaw, settings: { ...espnRaw.settings, scoringSettings: { scoringType: 'H2H_CATEGORY' } } }).kind, 'categories');
  // A league created mid-season (real case: activated at week 7, scoring from day 49): early weeks are unplayed, the week has not begun.
  const late = parseEspn({ ...espnRaw, scoringPeriodId: 48, status: { currentMatchupPeriod: 7, firstScoringPeriod: 49 }, schedule: [
    { matchupPeriodId: 3, home: { teamId: 1, totalPoints: 0 }, away: { teamId: 2, totalPoints: 0 }, winner: 'UNDECIDED', playoffTierType: 'NONE' },
    { matchupPeriodId: 7, home: { teamId: 1, totalPoints: 0 }, away: { teamId: 2, totalPoints: 0 }, winner: 'UNDECIDED', playoffTierType: 'NONE' }] });
  assert.equal(late.weekStarted, false);
  assert.deepEqual(late.schedule.map((m) => m.pa), [null, null]);
});

test('standings and win %', () => {
  const lg = parseEspn(espnRaw);
  assert.deepEqual(standings(lg).map((t) => [t.id, t.rank]), [[1, 1], [2, 2]]);
  assert.equal(winPct(lg.teams[0]), 4 / 6);
  assert.equal(winPct({ w: 0, l: 0, t: 0 }), null);
});

test('projection: the stronger team is favoured, records add up, categories are refused', () => {
  assert.ok(Math.abs(phi(0) - 0.5) < 1e-9 && Math.abs(phi(1.96) - 0.975) < 1e-4);
  const lg = parseSleeper(sleeperRaw, sIds);
  const ev = (proj) => ({ proj, adj: 0, G: 60, E: 6 });
  const evals = new Map([[2544, ev(45)], [201939, ev(40)], [203999, ev(55)]]);
  const opts = { evals, sdOf: (_, mu) => 0.28 * mu, nbaWeeks: 18, frac: 0.5 };
  const w1 = teamWeek(lg.teams[0], { ...opts, slots: 10 });
  assert.ok(Math.abs(w1.mu - (45 + 40) * 3) < 1e-9, '54 games left over 18 weeks = 3 a week');
  const P = projectLeague(lg, opts);
  assert.ok(P.ok && !P.over);
  const games = lg.regWeeks - lg.week + 1;
  for (const t of P.teams) {
    const base = lg.teams.find((x) => x.id === t.id);
    assert.ok(Math.abs(t.w + t.l - (base.w + base.l + games)) < 1e-9, `team ${t.id}: ${t.w}+${t.l}`);
  }
  assert.equal(P.teams[0].id, 1, 'two stars beat one');
  const mine = P.current.find((m) => m.a === 1 || m.b === 1);
  assert.ok(mine.p > 0.5 && mine.muA > 300);
  assert.deepEqual(projectLeague({ ...lg, kind: 'categories' }, opts), { ok: false, why: 'categories' });
});

test('ESPN league id from an id or a league web address', () => {
  assert.equal(espnLeagueId('123456'), '123456');
  assert.equal(espnLeagueId('https://fantasy.espn.com/basketball/league?leagueId=987654&seasonId=2027'), '987654');
  assert.equal(espnLeagueId('https://evil.example/?x=1'), null);
  assert.equal(espnLeagueId('12 34'), null);
});

test('Sleeper player list maps by name, team only for ties, never guesses', () => {
  const players = [
    { player_id: 1, full_name: 'LeBron James', team_id: 10 },
    { player_id: 2, full_name: 'Jalen Williams', team_id: 20 }, { player_id: 3, full_name: 'Jalen Williams', team_id: 30 },
  ];
  const teams = [{ team_id: 10, tricode: 'LAL' }, { team_id: 20, tricode: 'OKC' }, { team_id: 30, tricode: 'PHX' }];
  const rows = sleeperRows({
    a: { active: true, full_name: 'LeBron James', team: 'PHI' },        // stale team: still the one LeBron
    b: { active: true, full_name: 'Jalen Williams', team: 'PHO' },      // alias PHO -> PHX
    c: { active: true, full_name: 'Jalen Williams', team: null },       // ambiguous: not guessed
    d: { active: false, full_name: 'Retired Guy' },
  }, players, teams);
  assert.deepEqual(rows.map((r) => [r.ext_id, r.player_id]), [['a', 1], ['b', 3], ['c', null]]);
});
