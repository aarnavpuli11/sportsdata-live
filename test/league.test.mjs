import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSleeper, parseEspn, scoringFrom, SLEEPER_STAT, leagueProfile, standings, winPct, projectLeague, phi, espnLeagueId, teamWeek, sleeperSlot, startingSlots, espnSlots, espnSlot, espnAnchor, espnPeriod, lineupWeek, isStarter, slotRank, sleeperName } from '../lib/league.mjs';
import { etDay, dayDiff } from '../lib/et.mjs';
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
  assert.equal(lg.scoring.w.ff, -2, 'flagrant fouls');
  assert.deepEqual(lg.scoring.unsupported, []);
  assert.equal(lg.activity.length, 4, 'failed waiver left out; trade lists each player once');
  assert.equal(lg.activity[0].kind, 'trade');
  assert.deepEqual(lg.activity.filter((x) => x.kind === 'drop').map((x) => x.name), ['Two-Way Guy']);
});

test('every ESPN and Sleeper counting stat maps to a site stat', () => {
  const items = [7, 8, 12, 25, 39, 40, 41, 42, 43].map((statId, i) => ({ statId, points: i + 1 }));
  const s = parseEspn({ ...espnRaw, settings: { ...espnRaw.settings, scoringSettings: { scoringType: 'H2H_POINTS', scoringItems: [...items, { statId: 19, points: 5 }] } } }).scoring;
  assert.deepEqual(['ej', 'ff', 'dq', 'tpmiss', 'qd', 'min', 'gs', 'gp', 'tw'].map((k) => s.w[k]), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(s.unsupported.map((u) => u.label), ['FG%'], 'a percentage is not a count: listed, not scored');
  const z = scoringFrom(Object.entries({ tpmi: -0.5, ff: -3, bonus_ast_15p: 2, bonus_reb_20p: 3, qd: 10 }), SLEEPER_STAT);
  assert.deepEqual([z.w.tpmiss, z.w.ff, z.w.a15, z.w.r20, z.w.qd], [-0.5, -3, 2, 3, 10]);
  assert.deepEqual(z.unsupported, []);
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
  assert.deepEqual(lg.scoring.w, { ...fromPreset('espn').w, qd: 10 }, 'ESPN default scoring maps onto the ESPN preset');
  assert.deepEqual(lg.scoring.unsupported, []);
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

// ---------- weekly lineups ----------
test('Sleeper slots: starters in roster_positions order, reserve is IR, the rest bench', () => {
  const starting = startingSlots(['PG', 'SG', 'G', 'UTIL', 'BN', 'BN', 'IR']);
  assert.deepEqual(starting, ['PG', 'SG', 'G', 'UTIL']);
  const r = { starters: ['10', '0', '12', '13'], reserve: ['14'], players: ['10', '12', '13', '14', '15'] };
  assert.deepEqual(r.players.map((x) => sleeperSlot(r, x, starting)), ['PG', 'G', 'UTIL', 'IR', 'BE']);
  const lg = parseSleeper({ ...sleeperRaw, rosters: [{ ...sleeperRaw.rosters[0], starters: ['101', '100'], reserve: ['999'] }] }, sIds);
  assert.deepEqual(lg.teams[0].players.map((p) => p.slot), ['SG', 'PG', 'IR']);
  assert.equal(lg.lineups, 'current');
});

test('ESPN slots: ids to labels, per team, unknown starting ids kept as starters', () => {
  assert.deepEqual([0, 5, 11, 12, 13, 99, null].map(espnSlot), ['PG', 'G', 'UTIL', 'BE', 'IR', 'FLEX', null]);
  const day = espnSlots({ teams: [{ id: 3, roster: { entries: [{ playerId: 1966, lineupSlotId: 4 }, { playerId: 3112335, lineupSlotId: 12 }] } }] });
  assert.deepEqual(day, { 3: { 1966: 'C', 3112335: 'BE' } });
  assert.ok(isStarter('FLEX') && isStarter('UTIL') && !isStarter('BE') && !isStarter('IR') && !isStarter(null));
  assert.ok(slotRank('PG') < slotRank('C') && slotRank('C') < slotRank('UTIL') && slotRank('UTIL') < slotRank('BE') && slotRank('BE') < slotRank('IR'));
});

test('ESPN scoring period of a day: one per calendar day from a known game', () => {
  // Shape of ESPN's proTeamSchedules_wl: period 50 = a game on Dec 8, 2026 (7:30 PM ET).
  const sched = { settings: { proTeams: [{ id: 0, proGamesByScoringPeriod: {} }, { id: 12, proGamesByScoringPeriod: { 50: [{ date: Date.parse('2026-12-09T00:30:00Z') }] } }] } };
  const a = espnAnchor(sched, etDay);
  assert.deepEqual(a, { period: 50, date: '2026-12-08' });
  assert.equal(espnPeriod(a, '2026-12-07', dayDiff), 49);
  assert.equal(espnPeriod(a, '2026-12-13', dayDiff), 55);   // a day with no games still has its number
  assert.equal(espnAnchor({ settings: { proTeams: [] } }, etDay), null);
});

test('weekly lineup: only starters with a game count; bench with a game is points left', () => {
  const dates = ['2026-12-07', '2026-12-08'];
  const P = [
    { id: 'a', slots: { '2026-12-07': 'PG', '2026-12-08': 'PG' }, games: ['2026-12-07', '2026-12-08'], fp: 40 },
    { id: 'b', slots: { '2026-12-07': 'C', '2026-12-08': 'C' }, games: ['2026-12-08'], fp: 30 },           // off Monday
    { id: 'c', slots: { '2026-12-07': 'BE', '2026-12-08': 'UTIL' }, games: ['2026-12-07', '2026-12-08'], fp: 20 },
    { id: 'd', slots: { '2026-12-07': 'IR', '2026-12-08': 'IR' }, games: ['2026-12-07'], fp: 50 },          // IR: never counts
    { id: 'e', slots: { '2026-12-07': 'SF', '2026-12-08': 'SF' }, games: ['2026-12-08'], fp: 25, out: true }, // ruled out
  ];
  const W = lineupWeek(P, dates, {
    slots: 4,
    slotOf: (p, d) => p.slots[d],
    gameOf: (p, d) => (p.games.includes(d) ? { date: d } : null),
    // Monday is over (real scores); Tuesday is projected × chance he plays.
    pointsOf: (p, d) => (d === '2026-12-07' ? { pts: p.fp + 1, actual: true, played: true } : { pts: p.out ? 0 : p.fp * 0.9, actual: false, chance: p.out ? 0 : 0.9 }),
  });
  const [mon, tue] = W.days;
  assert.equal(mon.starters, 3); assert.equal(mon.active, 1); assert.equal(mon.slots, 4);
  assert.equal(mon.proj, 41);                       // only a: b is off, c benched, d on IR
  assert.equal(mon.actual, 41);
  assert.equal(mon.benchGames, 1); assert.equal(mon.benchPts, 21);   // c on the bench with a game
  assert.equal(tue.starters, 4); assert.equal(tue.active, 3);         // e has a game but is out
  assert.ok(Math.abs(tue.proj - (36 + 27 + 18)) < 1e-9);
  assert.equal(tue.benchGames, 0);
  assert.equal(W.week.active, 4); assert.ok(Math.abs(W.week.proj - (41 + 81)) < 1e-9); assert.equal(W.week.slots, 8);
  assert.equal(W.days[0].rows.find((r) => r.p.id === 'b').pts, 0);   // off day: 0, never a projection
  assert.equal(mon.rows.find((r) => r.p.id === 'a').played, true);    // box score: he played (not a DNP)
  assert.equal(tue.rows.find((r) => r.p.id === 'a').played, false);   // future day: not played yet
});

test('Sleeper: blank league names and ownerless teams get clean fallbacks', () => {
  assert.equal(sleeperName(null), 'Sleeper league');
  assert.equal(sleeperName('   '), 'Sleeper league');
  assert.equal(sleeperName(' Unnamed League '), 'Unnamed League');
  // Real case (Dec 8): 9 of 10 rosters have no owner and no team name.
  const raw = { state: { week: 8 }, league: { league_id: '1', name: '', roster_positions: ['PG', 'UTIL', 'BN'], settings: {}, scoring_settings: { pts: 1 } },
    rosters: [{ roster_id: 1, owner_id: 'u1', players: [], starters: [] }, { roster_id: 2, owner_id: null, players: [], starters: [] }],
    users: [{ user_id: 'u1', display_name: 'hoopsfan', metadata: { team_name: '  ' } }] };
  const lg = parseSleeper(raw);
  assert.equal(lg.name, 'Sleeper league');
  assert.deepEqual(lg.teams.map((t) => t.name), ['hoopsfan', 'Team 2']);
  assert.equal(lg.slots, 2);
});
