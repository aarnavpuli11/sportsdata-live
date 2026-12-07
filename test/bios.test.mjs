import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDraft, rosterBio, rosterPos, firstSeason } from '../ingest/bios.mjs';
import { preNba, nbaHeight, nbaWeight, seasonOf, seasonFrom, indexRows } from '../ingest/nba-index.mjs';
import { nbaHeightText } from '../lib/server/board.mjs';

test('ESPN roster position -> G/F/C', () => {
  assert.equal(rosterPos({ position: { abbreviation: 'PG' } }), 'G');
  assert.equal(rosterPos({ position: { abbreviation: 'SF' } }), 'F');
  assert.equal(rosterPos({ position: { abbreviation: 'C' } }), 'C');
  assert.equal(rosterPos({ position: { abbreviation: 'F-C' } }), 'F-C');
  assert.equal(rosterPos({}), null);
});

test('NBA player index: team before the NBA, size, season', () => {
  const teams = ['Washington Wizards', 'Wizards'];
  assert.equal(preNba({ COLLEGE: 'Mega Basket', COUNTRY: 'Serbia' }, teams), 'Mega Basket');
  assert.equal(preNba({ COLLEGE: 'NBA G League Ignite', COUNTRY: 'USA' }, teams), 'NBA G League Ignite');
  // Blank, a dash, "None", only the country, or an NBA team: nothing to show.
  for (const c of ['                    ', '-', 'None', 'Spain', 'Washington Wizards', null]) assert.equal(preNba({ COLLEGE: c, COUNTRY: 'Spain' }, teams), null, String(c));
  assert.equal(nbaHeight('6-9'), '6-9'); assert.equal(nbaHeight('7-11'), '7-11'); assert.equal(nbaHeight(''), null);
  assert.equal(nbaWeight(250), '250'); assert.equal(nbaWeight('x'), null);
  assert.equal(nbaHeightText('6-9'), '6\' 9"'); assert.equal(nbaHeightText(null), null);
  assert.equal(seasonOf(new Date('2026-12-07')), '2026-27');
  assert.equal(seasonOf(new Date('2027-03-01')), '2026-27');
  assert.equal(seasonOf(new Date('2027-10-20')), '2027-28');
  assert.deepEqual(indexRows({ resultSets: [{ headers: ['PERSON_ID', 'COLLEGE'], rowSet: [[1, 'Duke']] }] }), [{ PERSON_ID: 1, COLLEGE: 'Duke' }]);
  assert.deepEqual(indexRows({}), []);
});

test('ESPN draft line parses; anything else is no draft', () => {
  assert.deepEqual(parseDraft('2003: Rd 1, Pk 1 (CLE)'), { year: 2003, round: 1, pick: 1, team: 'CLE' });
  assert.deepEqual(parseDraft('2014: Rd 2, Pk 11 (MIL)'), { year: 2014, round: 2, pick: 11, team: 'MIL' });
  assert.deepEqual(parseDraft('2019: Rd 1, Pk 3'), { year: 2019, round: 1, pick: 3, team: null });
  assert.equal(parseDraft(undefined), null);
  assert.equal(parseDraft('Undrafted'), null);
});

test('roster athlete -> bio columns', () => {
  const b = rosterBio({ dateOfBirth: '2002-03-18T08:00Z', displayHeight: '6\' 2"', displayWeight: '188 lbs', college: { name: 'Providence' }, birthPlace: { city: 'Miami', state: 'FL', country: 'USA' } });
  assert.deepEqual(b, { birth_date: '2002-03-18', height: '6\' 2"', weight: '188 lbs', college: 'Providence', birthplace: 'Miami, FL' });
  // Abroad: city + country; nothing known: nulls.
  assert.equal(rosterBio({ birthPlace: { city: 'Sombor', country: 'Serbia' } }).birthplace, 'Sombor, Serbia');
  assert.deepEqual(rosterBio({}), { birth_date: null, height: null, weight: null, college: null, birthplace: null });
});

test('first NBA season: ESPN debut year, else years of experience; index FROM_YEAR', () => {
  const now = new Date('2026-12-07');
  assert.equal(firstSeason({ debutYear: 2015, displayExperience: '12th Season' }, now), '2015-16');
  assert.equal(firstSeason({ displayExperience: 'Rookie' }, now), '2026-27');
  assert.equal(firstSeason({ displayExperience: '3rd Season' }, now), '2024-25');
  assert.equal(firstSeason({ displayExperience: '5th Season' }, now), '2022-23');
  assert.equal(firstSeason({}, now), null);
  assert.equal(seasonFrom('1999'), '1999-00'); assert.equal(seasonFrom(''), null);
});
