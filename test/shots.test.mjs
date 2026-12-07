import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneOf, parseShots, ZONES } from '../lib/shots.mjs';

test('shot zones follow the court lines (legacy tenths of a foot)', () => {
  assert.equal(zoneOf(0, 10, false), 'ra');          // at the rim
  assert.equal(zoneOf(30, 25, false), 'ra');         // 3.9 ft
  assert.equal(zoneOf(-60, 80, false), 'paint');     // in the lane, past 4 ft
  assert.equal(zoneOf(75, 136, false), 'paint');     // top corner of NBA's paint zone
  assert.equal(zoneOf(-26, 142, false), 'mid');      // just below the free-throw line: NBA calls it mid-range
  assert.equal(zoneOf(90, 50, false), 'mid');        // just outside the lane
  assert.equal(zoneOf(0, 160, false), 'mid');        // free-throw line jumper
  assert.equal(zoneOf(-229, 12, true), 'c3');        // left corner
  assert.equal(zoneOf(225, 87, true), 'c3');         // right corner, below the break
  assert.equal(zoneOf(231, 90, true), 'ab3');        // NBA counts y 90+ as above the break
  assert.equal(zoneOf(-15, 252, true), 'ab3');       // top of the key
  assert.equal(zoneOf(10, 600, true), 'ab3');        // heave
  assert.deepEqual(ZONES.map((z) => z[0]), ['ra', 'paint', 'mid', 'ab3', 'c3']);
});

test('play-by-play -> shot rows: field goals only, made / missed, 3s', () => {
  const game = { game_id: '0022600001', season: '2026-27', season_type: 'regular', game_date: '2026-10-21' };
  const json = { game: { actions: [
    { actionNumber: 7, period: 1, teamId: 1, personId: 10, isFieldGoal: 1, shotResult: 'Missed', actionType: '3pt', xLegacy: -15, yLegacy: 252 },
    { actionNumber: 9, period: 1, teamId: 1, personId: 11, isFieldGoal: 1, shotResult: 'Made', actionType: '2pt', xLegacy: 4.4, yLegacy: 8 },
    { actionNumber: 10, period: 1, teamId: 1, personId: 11, isFieldGoal: 0, actionType: 'freethrow', shotResult: 'Made' },
    { actionNumber: 11, period: 1, teamId: 2, personId: 12, isFieldGoal: 1, shotResult: 'Made', actionType: '2pt' },  // no spot
    { actionNumber: 12, period: 1, teamId: 0, personId: 0, isFieldGoal: 1, shotResult: 'Missed', actionType: '2pt', xLegacy: 0, yLegacy: 0 },
  ] } };
  const rows = parseShots(json, game);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { ...game, action_no: 7, player_id: 10, team_id: 1, period: 1, x: -15, y: 252, made: false, three: true });
  assert.equal(rows[1].made, true);
  assert.equal(rows[1].three, false);
  assert.equal(rows[1].x, 4);
  assert.deepEqual(parseShots({}, game), []);
});
