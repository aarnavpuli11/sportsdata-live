import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snakeOrder, teamAt, rosterSlots, eligibleSlots, assignSlots, createDraft, status, advance, draftPlayer, roster, available, restore } from '../lib/mock-draft.mjs';

// 240 players, value falling with rank, positions cycling G, F, C, G-F, F-C.
const POS = [['G'], ['F'], ['C'], ['G', 'F'], ['F', 'C']];
const pool = Array.from({ length: 240 }, (_, i) => ({ id: i + 1, value: 60 - i * 0.2, pos: POS[i % POS.length] }));

test('snake order runs 1 → N, then N → 1', () => {
  const o = snakeOrder(4, 3);
  assert.deepEqual(o.map((x) => x.team), [1, 2, 3, 4, 4, 3, 2, 1, 1, 2, 3, 4]);
  assert.equal(o.length, 12);
  o.forEach((x) => assert.equal(teamAt(4, x.pick), x.team));
  assert.deepEqual(o[5], { pick: 6, round: 2, inRound: 2, team: 3 });
});

test('roster slots: 8 starters then bench', () => {
  assert.deepEqual(rosterSlots(13), ['PG', 'SG', 'G', 'SF', 'PF', 'F', 'C', 'UTIL', 'BE', 'BE', 'BE', 'BE', 'BE']);
  assert.deepEqual([...eligibleSlots(['G'])].sort(), ['BE', 'G', 'PG', 'SG', 'UTIL']);
  assert.deepEqual([...eligibleSlots(['C'])].sort(), ['BE', 'C', 'UTIL']);
});

test('slot assignment moves an earlier pick to make room', () => {
  // A G-F takes PG first; once the guard slots and UTIL are full, a new guard
  // takes PG and the G-F moves over to the open F slot.
  const P = [['G', 'F'], ['G'], ['G'], ['F'], ['F'], ['C'], ['C'], ['G']].map((pos, i) => ({ id: i + 1, pos }));
  const a = assignSlots(P, 13), at = (s) => a.find((x) => x.slot === s).player?.id ?? null;
  assert.equal(assignSlots(P.slice(0, 7), 13).find((x) => x.slot === 'PG').player.id, 1);
  assert.equal(at('PG'), 8);
  assert.equal(at('F'), 1);
  assert.equal(a.filter((x) => x.slot !== 'BE').every((x) => x.player), true);
  // A fourth guard goes to UTIL, a fifth to the bench, a center to C.
  const b = assignSlots([1, 2, 3, 4, 5].map((id) => ({ id, pos: ['G'] })).concat({ id: 6, pos: ['C'] }), 13);
  assert.equal(b.find((x) => x.slot === 'UTIL').player.id, 4);
  assert.equal(b.find((x) => x.slot === 'C').player.id, 6);
  assert.equal(b.filter((x) => x.slot === 'BE' && x.player).length, 1);
});

test('bots pick up to the user and stop', () => {
  const st = advance(createDraft({ teams: 12, rounds: 13, slot: 4, seed: 7 }), pool);
  const at = status(st);
  assert.equal(st.picks.length, 3);
  assert.equal(at.pick, 4);
  assert.ok(at.userTurn);
  assert.equal(new Set(st.picks).size, 3);
  // The user picks; bots run through the turn (picks 5–20) back to pick 21.
  const next = draftPlayer(st, pool, available(st, pool)[0].id);
  assert.equal(next.picks.length, 20);
  assert.deepEqual(status(next), { pick: 21, round: 2, inRound: 9, total: 156, team: 4, userTurn: true, done: false });
  assert.equal(roster(next, pool).filter((s) => s.player).length, 1);
  // Not the user's turn / a player already taken: nothing changes.
  assert.equal(draftPlayer(next, pool, next.picks[0]), next);
});

test('same seed, same draft; bots build balanced rosters', () => {
  let a = advance(createDraft({ teams: 10, rounds: 13, slot: 'random', seed: 42 }), pool);
  const b = advance(createDraft({ teams: 10, rounds: 13, slot: 'random', seed: 42 }), pool);
  assert.deepEqual(a, b);
  assert.ok(a.userTeam >= 1 && a.userTeam <= 10);
  while (!status(a).done) a = draftPlayer(a, pool, available(a, pool)[0].id);
  assert.equal(a.picks.length, 130);
  assert.equal(new Set(a.picks).size, 130);
  for (let t = 1; t <= 10; t++) {
    if (t === a.userTeam) continue;
    const r = roster(a, pool, t);
    assert.equal(r.filter((s) => s.player).length, 13);
    // Every bot fills all eight starting slots.
    assert.ok(r.filter((s) => s.slot !== 'BE').every((s) => s.player), `team ${t} has an empty starter`);
  }
});

test('restore keeps a saved draft and drops picks of players now gone', () => {
  const st = draftPlayer(advance(createDraft({ teams: 8, rounds: 10, slot: 2, seed: 3 }), pool), pool, 50);
  const back = restore(JSON.parse(JSON.stringify(st)), pool);
  assert.deepEqual(back, st);
  const gone = st.picks[5], short = pool.filter((p) => p.id !== gone);
  const r = restore(st, short);
  assert.ok(!r.picks.includes(gone));
  assert.ok(status(r).userTurn || status(r).done);
  assert.equal(restore(null, pool), null);
});

test('saved drafts: save, replace, rename, delete, sanitize', async () => {
  const { savedList, saveDraft, renameDraft, deleteDraft, defaultName, SAVED_MAX } = await import('../lib/mock-draft.mjs');
  const st = advance(createDraft({ teams: 12, rounds: 13, slot: 4, seed: 9 }), pool);
  assert.equal(defaultName(st, 'Dec 8'), '12T Snake · Slot 4 · Dec 8');
  let L = saveDraft([], { name: '  My   draft ', draft: st, at: 1 });
  assert.equal(L.length, 1); assert.equal(L[0].name, 'My draft');
  const later = draftPlayer(st, pool, available(st, pool)[0].id);
  L = saveDraft(L, { name: 'My draft', draft: later, at: 2 });     // same draft: replaced
  assert.equal(L.length, 1); assert.equal(L[0].draft.picks.length, 20);
  L = saveDraft(L, { name: 'Other', draft: createDraft({ seed: 10 }), at: 3 });
  assert.equal(L.length, 2); assert.equal(L[0].name, 'Other');
  assert.ok(saveDraft([], { id: '', name: 'x', draft: createDraft({ seed: 11 }) })[0].id.length > 1, 'an empty id gets a real one');
  L = renameDraft(L, L[1].id, 'Renamed'); assert.equal(L[1].name, 'Renamed');
  assert.equal(renameDraft(L, L[1].id, '   ')[1].name, 'Renamed');
  L = deleteDraft(L, L[0].id); assert.deepEqual(L.map((e) => e.name), ['Renamed']);
  assert.deepEqual(savedList(JSON.parse(JSON.stringify(L))), L);
  assert.deepEqual(savedList([null, { id: 1 }, 'x']), []);
  assert.deepEqual(savedList('junk'), []);
  let M = [];
  for (let i = 0; i < SAVED_MAX + 5; i++) M = saveDraft(M, { name: 'd' + i, draft: createDraft({ seed: 100 + i }), at: i });
  assert.equal(M.length, SAVED_MAX);
});

test('breakdown helpers: totals, day lineup, depth, pick value', async () => {
  const { rosterTotals, dayLineup, depth, pickValue } = await import('../lib/mock-draft.mjs');
  const P = [{ id: 1, pos: ['G'], proj: 40, value: 30 }, { id: 2, pos: ['G'], proj: 30, value: 20 }, { id: 3, pos: ['C'], proj: 20, value: 10 }];
  const slots = [{ slot: 'PG', player: P[0] }, { slot: 'C', player: P[2] }, { slot: 'BE', player: P[1] }, { slot: 'BE', player: null }];
  assert.deepEqual(rosterTotals(slots), { n: 3, fppg: 90, starters: 60, value: 60 });
  // 9 players, the 8 who play today fill all 8 starting slots; the idle
  // guard (drafted first) goes to the bench.
  const G = ['G', 'G', 'G', 'G', 'F', 'F', 'F', 'C', 'G'].map((pos, i) => ({ id: i + 1, pos: [pos] }));
  const m = dayLineup(G, 10, (p) => (p.id === 1 ? 0 : p.id));
  assert.equal(m.get(1), 'BE');
  assert.ok([...m.entries()].filter(([id]) => id !== 1).every(([, s]) => s !== 'BE'));
  assert.deepEqual(depth(P), { PG: 2, SG: 2, G: 2, SF: 0, PF: 0, F: 0, C: 1 });
  const rp = pool.map((p, i) => ({ ...p, rank: i + 1 }));
  const st = draftPlayer(advance(createDraft({ teams: 8, rounds: 10, slot: 1, seed: 1 }), rp), rp, 30);
  const v = pickValue(st, rp);
  assert.equal(v.length, 1); assert.equal(v[0].pick, 1); assert.equal(v[0].rank, 30); assert.equal(v[0].diff, -29);
});
