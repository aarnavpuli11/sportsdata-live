import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDraft, rosterBio } from '../ingest/bios.mjs';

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
