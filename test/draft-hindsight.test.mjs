import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftHindsight, fitsSlot } from '../lib/draft-hindsight.mjs';
import { advance, available, createDraft, draftPlayer, status, teamAt } from '../lib/mock-draft.mjs';
import { parseEspnDraft, parseSleeperDraft } from '../lib/league.mjs';

const P = (id, value, pos = 'G', extra = {}) => ({ id, value, proj: value, rank: id, pos: pos.split('-'), ...extra });
// picks from [team, id, keeper?] in order; rounds of n teams.
const D = (rows, n = 2) => rows.map(([team, id, keeper], i) => ({ pick: i + 1, round: Math.floor(i / n) + 1, team, id, keeper }));
const kinds = (h) => h.rows.map((r) => r.kind);

test('a clearly better player on the board is suggested, with the facts', () => {
  const pool = [P(1, 50), P(2, 45, 'F'), P(3, 40, 'F', { n: { E: 2 } }), P(4, 20, 'F', { proj: 30, n: { E: 12 } }), P(5, 18)];
  const h = draftHindsight({ picks: D([[1, 1], [2, 2], [2, 3], [1, 4]]), team: 1, pool, slots: ['G', 'F'] });
  assert.deepEqual(kinds(h), ['best', 'best'], 'nobody better was left at either pick');
  const g = draftHindsight({ picks: D([[1, 4], [2, 2], [2, 3], [1, 5]]), team: 1, pool, slots: ['G', 'F'] });
  const s = g.rows[0];
  assert.equal(s.kind, 'swap'); assert.equal(s.round, 1);
  // Guard 1 was there at pick 1 and pick 4 alike; forward 2 or 3 only at pick 1.
  assert.equal(s.alt.id, 2); assert.equal(s.gain, 25); assert.equal(s.projGain, 15); assert.deepEqual(s.taken, { pick: 2, team: 2 });
  assert.equal(g.rows[1].alt.id, 1); assert.equal(g.rows[1].taken, null, 'never drafted');
  assert.equal(g.gain, 25 + 32); assert.equal(g.after.value, 95); assert.equal(g.before.value, 38);
  const e = draftHindsight({ picks: D([[1, 4], [2, 1], [2, 2], [2, 5]]), team: 1, pool, slots: ['F'] }).rows[0];
  assert.equal(e.alt.id, 2); assert.equal(e.missedLess, null, 'unknown games missed are not made up');
  const m = draftHindsight({ picks: D([[1, 4], [2, 9]]), team: 1, pool: pool.slice(2), slots: ['F'] }).rows[0];
  assert.equal(m.alt.id, 3); assert.equal(m.missedLess, 10);
});

test('nobody already drafted, on the team, or unranked is suggested', () => {
  const pool = [P(1, 60), P(2, 50), P(3, 20), P(4, 19), P(5, 90, 'G', { rank: null })];
  const h = draftHindsight({ picks: D([[2, 1], [1, 3], [1, 2], [2, 4]]), team: 1, pool, slots: ['G', 'UTIL'] });
  assert.deepEqual(kinds(h), ['best', 'best']);
});

test('small gaps are not called mistakes', () => {
  const pool = [P(1, 40.5), P(2, 40), P(3, 10)];
  const h = draftHindsight({ picks: D([[1, 2], [2, 3]]), team: 1, pool });
  assert.equal(h.rows[0].kind, 'close'); assert.equal(h.rows[0].alt.id, 1); assert.equal(h.gain, 0);
});

test('the same player is never suggested twice; the other round says so', () => {
  const pool = [P(1, 50), P(2, 20), P(3, 19), P(4, 18), P(5, 5)];
  const h = draftHindsight({ picks: D([[1, 2], [2, 4], [2, 5], [1, 3]]), team: 1, pool, slots: ['G', 'G'] });
  assert.equal(h.swaps.length, 1);
  assert.deepEqual(kinds(h).sort(), ['swap', 'used']);
  assert.equal(h.rows.find((r) => r.kind === 'used').altRound, h.swaps[0].round);
});

test('position needs: a better player who breaks the lineup is not suggested', () => {
  // The only center must stay, however good the spare guards are.
  const pool = [P(1, 50), P(2, 48), P(3, 46), P(4, 20, 'C'), P(5, 19)];
  const h = draftHindsight({ picks: D([[1, 1], [1, 4], [2, 5]], 3), team: 1, pool, slots: ['G', 'C'] });
  assert.deepEqual(kinds(h), ['best', 'fit']);
  assert.equal(h.rows[1].alt.id, 2);
  assert.ok(fitsSlot(['F'], 'G/F') && fitsSlot(['C'], 'UTIL') && !fitsSlot(['C'], 'G/F') && fitsSlot(['C'], 'PF/C'));
});

test('keepers are never judged and were never available', () => {
  const pool = [P(1, 60), P(2, 30), P(3, 10), P(4, 9)];
  const h = draftHindsight({ picks: D([[1, 2], [2, 3], [2, 1, true], [1, 4, true]]), team: 1, pool, slots: ['G', 'G'] });
  assert.deepEqual(kinds(h), ['best', 'keeper']);
});

test('unmatched picks: only players certain to have been there are suggested', () => {
  const pool = [P(1, 60), P(2, 50), P(3, 20), P(4, 5)];
  // Pick 1 could not be matched: it may have been player 1, whom nobody else took.
  const h = draftHindsight({ picks: D([[2, null], [1, 3], [1, 4], [2, 2]]), team: 1, pool, slots: ['G', 'G'] });
  assert.equal(h.unmatched, 1);
  assert.deepEqual(h.swaps.map((r) => r.alt.id), [2]);
  const own = draftHindsight({ picks: D([[1, null], [2, 3]]), team: 1, pool });
  assert.equal(own.rows[0].kind, 'unknown');
  assert.equal(draftHindsight({ picks: D([[1, 1]]), team: 9, pool }), null);
});

test('whole mock drafts: every plan is possible, distinct and better', () => {
  const POS = ['G', 'F', 'C', 'G-F', 'F-C'];
  const pool = Array.from({ length: 300 }, (_, i) => P(i + 1, 60 * Math.exp(-i / 90), POS[(i * 7) % 5]));
  let swaps = 0;
  for (let seed = 1; seed <= 12; seed++) {
    let st = advance(createDraft({ teams: 12, rounds: 13, slot: 1 + (seed % 12), seed }), pool);
    // A careless drafter: takes someone 0-40 places down the board.
    for (let k = 0; !status(st).done; k++) st = draftPlayer(st, pool, available(st, pool)[(seed * 13 + k * 17) % 41].id);
    const picks = st.picks.map((id, i) => ({ pick: i + 1, round: Math.ceil((i + 1) / st.teams), team: teamAt(st.teams, i + 1), id }));
    const h = draftHindsight({ picks, team: st.userTeam, pool });
    assert.equal(h.rows.length, 13);
    assert.equal(new Set(h.swaps.map((r) => r.alt.id)).size, h.swaps.length, 'nobody twice');
    for (const r of h.swaps) {
      assert.ok(!st.picks.slice(0, r.pick).includes(r.alt.id), 'still undrafted at that pick');
      assert.ok(!h.rows.some((x) => x.player.id === r.alt.id), 'not already on the team');
      assert.ok(r.gain >= r.player.value * 0.1);
    }
    assert.ok(h.after.value >= h.before.value);
    assert.deepEqual(draftHindsight({ picks, team: st.userTeam, pool }), h, 'same draft, same answer');
    swaps += h.swaps.length;
  }
  assert.ok(swaps > 40, `careless drafts get plenty of suggestions (${swaps})`);
});

test('Sleeper and ESPN drafts normalise to picks in order', () => {
  const ids = new Map([['100', { pid: 2544, name: 'LeBron James' }]]);
  const lg = { roster_positions: ['PG', 'UTIL', 'BN'] };
  const s = parseSleeperDraft({ status: 'complete', type: 'snake', slot_to_roster_id: { 2: 7 } }, [
    { pick_no: 2, round: 1, draft_slot: 2, roster_id: null, player_id: '555', is_keeper: true, metadata: { first_name: 'New', last_name: 'Guy' } },
    { pick_no: 1, round: 1, draft_slot: 1, roster_id: 3, player_id: '100', is_keeper: null }], lg, ids);
  assert.equal(s.state, 'done'); assert.deepEqual(s.slots, ['PG', 'UTIL']);
  assert.deepEqual(s.picks.map((p) => [p.pick, p.team, p.pid, p.name, p.keeper]), [[1, 3, 2544, 'LeBron James', false], [2, 7, null, 'New Guy', true]]);
  assert.equal(parseSleeperDraft({ status: 'drafting', type: 'auction' }, [], lg).state, 'open');
  assert.equal(parseSleeperDraft(null, null, lg).state, 'none');
  const raw = { settings: { draftSettings: { type: 'SNAKE' }, rosterSettings: { lineupSlotCounts: { 0: 1, 7: 1, 11: 2, 12: 3, 13: 1 } } }, draftDetail: { drafted: true, picks: [
    { overallPickNumber: 2, roundId: 1, teamId: 4, playerId: 77, keeper: false }, { overallPickNumber: 1, roundId: 1, teamId: 2, playerId: 100, keeper: true }, { overallPickNumber: 3, roundId: 2, teamId: 4, playerId: -1 }] } };
  const e = parseEspnDraft(raw, ids);
  assert.equal(e.state, 'done'); assert.equal(e.type, 'snake'); assert.deepEqual(e.slots, ['PG', 'SG/SF', 'UTIL', 'UTIL']);
  assert.deepEqual(e.picks.map((p) => [p.pick, p.round, p.team, p.pid, p.keeper]), [[1, 1, 2, 2544, true], [2, 1, 4, null, false]]);
  assert.equal(parseEspnDraft({ ...raw, draftDetail: { drafted: false } }).state, 'open');
  assert.equal(parseEspnDraft({ ...raw, settings: { draftSettings: { type: 'AUCTION' } } }).type, 'auction');
});
