import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playerRisk, teamRisk, balance, rating, insights, grade } from '../lib/roster-insights.mjs';

const P = (o) => ({ id: o.id ?? 1, name: o.name ?? 'Player', pos: ['G'], slot: 'PG', proj: 40, r: 0.05, G: 60, tg: 20, gp: 20, ...o });

test('player risk: tiers, reasons and games missed', () => {
  const iron = playerRisk(P({}));
  assert.equal(iron.label, 'Low'); assert.ok(iron.durable); assert.match(iron.reason, /durable: missed 5%/);
  assert.equal(iron.missed, 1.5);                       // ½ × 5% × 60
  const out = playerRisk(P({ status: { status: 'Out' } }));
  assert.equal(out.label, 'High'); assert.equal(out.missed, 60); assert.match(out.reason, /no return date/);
  const back = playerRisk(P({ status: { status: 'Out', return_date: '2026-12-20', games_before_return: 6 } }));
  assert.equal(back.missed, 6 + Math.round(0.5 * 0.05 * 54 * 10) / 10);
  assert.match(back.reason, /return date not confirmed/);
  assert.match(playerRisk(P({ status: { status: 'Out', return_date: '2026-12-20', return_confirmed: true, games_before_return: 6 } })).reason, /out until Dec 20/);
  assert.equal(playerRisk(P({ status: { status: 'Day-To-Day' } })).label, 'Moderate');
  assert.equal(playerRisk(P({ status: { status: 'IR' } })).label, 'High');
  assert.equal(playerRisk(P({ r: 0.5 })).label, 'High');
  assert.equal(playerRisk(P({ r: 0.32 })).label, 'Moderate');
  assert.equal(playerRisk(P({ E: 7.26 })).missed, 7.3, 'the ranking figure wins');
  assert.match(playerRisk(P({ rookie: true, r: 0.21 })).reason, /rookie/);
  // Missing everything: no NaN anywhere.
  const bare = playerRisk({ id: 9 });
  assert.equal(bare.label, 'Low'); assert.equal(bare.missed, null); assert.equal(bare.share, 0); assert.match(bare.reason, /no injury history/);
  for (const v of Object.values(playerRisk({ id: 9, G: 'x', r: undefined, tg: null }))) assert.ok(!Number.isNaN(v));
});

test('team risk weights starters over bench and IR', () => {
  const hurtStarter = teamRisk([P({ id: 1, status: { status: 'Out' } }), P({ id: 2, slot: 'BE' })]);
  const hurtIR = teamRisk([P({ id: 1, slot: 'IR', status: { status: 'Out' } }), P({ id: 2 })]);
  assert.ok(hurtStarter.share > hurtIR.share);
  assert.equal(hurtStarter.missed, 62); assert.equal(hurtStarter.startersMissed, 60);
  assert.equal(hurtStarter.label, 'High');
  assert.equal(teamRisk([]).share, 0); assert.equal(teamRisk([]).label, 'Low');
});

test('balance: depth, thin spots, heavy positions', () => {
  const b = balance([...Array(7)].map((_, i) => P({ id: i, pos: ['G'] })).concat(P({ id: 9, pos: ['C'] })));
  assert.deepEqual(b.depth, { PG: 7, SG: 7, SF: 0, PF: 0, C: 1 });
  assert.equal(b.heavy, 'G');
  const ok = balance(['G', 'G', 'F', 'F', 'C', 'C', 'G', 'F'].map((pos, i) => P({ id: i, pos: [pos] })));
  assert.equal(ok.heavy, null); assert.equal(ok.cover, 1);
  assert.ok(ok.score > b.score);
});

test('rating: 0–100, grade, picks only for drafts, stronger roster rates higher', () => {
  const team = ['G', 'G', 'F', 'F', 'C', 'C', 'G', 'F'].map((pos, i) => P({ id: i, pos: [pos], pick: 10 + i * 12, rank: 8 + i * 12 }));
  const a = rating(team, { teamProj: 330, baseline: 300, teams: 12 });
  const b = rating(team, { teamProj: 270, baseline: 300, teams: 12 });
  assert.ok(a.score > b.score); assert.ok(a.score >= 0 && a.score <= 100);
  assert.ok(a.parts.picks > 0.5);
  const league = rating(team.map(({ pick, rank, ...p }) => p), { teamProj: 300, baseline: 300 });
  assert.equal(league.parts.picks, null); assert.equal(league.weights.value, 0.45);
  assert.equal(rating([]).score, 0);
  assert.ok(Math.abs(rating(team, { teamProj: NaN, baseline: 0 }).parts.value - 0.5) < 1e-9);
  assert.equal(grade(95), 'A+'); assert.equal(grade(71), 'B'); assert.equal(grade(10), 'F');
});

test('insights: value, reach, injuries, thin spots, bench games', () => {
  const team = [P({ id: 1, name: 'Steal', pick: 40, rank: 20 }), P({ id: 2, name: 'Reach', pick: 5, rank: 30, slot: 'SG' }), P({ id: 3, name: 'Hurt', slot: 'G', status: { status: 'Out' } }),
    P({ id: 4, name: 'F1', pos: ['F'], slot: 'SF' }), P({ id: 5, name: 'F2', pos: ['F'], slot: 'PF' }), P({ id: 6, name: 'Big', pos: ['C'], slot: 'C', proj: 50 })];
  const t = insights(team, { mock: true, benchGames: 3, benchPts: 80, max: 20 }).map((x) => x.text).join('\n');
  assert.match(t, /Best value: Steal at pick 40, ranked 20 \(\+20\)/);
  assert.match(t, /Biggest reach: Reach at pick 5, ranked 30 \(-25\)/);
  assert.match(t, /Hurt is out now/);
  assert.match(t, /Durability anchor: Big/);
  assert.match(t, /Thin at C \(1\)/);
  assert.match(t, /3 bench games this week \(about 80 points\)/);
  const lg = insights(team.map(({ pick, rank, ...p }) => p), { max: 20 }).map((x) => x.text).join('\n');
  assert.match(lg, /Hurt is out but in a starting slot: bench him or move him to IR/);
  assert.match(lg, /Waiver watch: Hurt/);
  assert.doesNotMatch(lg, /Best value/);
  assert.match(insights([P({ id: 1 }), P({ id: 2, pos: ['G'] })], {})[0].text, /./);
});
