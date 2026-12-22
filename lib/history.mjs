// All-time player-seasons, scored with the visitor's own points rules.
// Local and static: no database, no network. Shared by the browser and tests.
//
// Each season is its per-game box score as published by Basketball-Reference
// (regular season). null = the NBA did not track that stat yet:
//   3-pointers from 1979-80; steals, blocks, off/def rebounds from 1973-74;
//   turnovers from 1977-78.
// Untracked stats count as 0, and the page says which stats are missing.
// Bonuses (double-doubles, 40+ games and so on), starts, team wins, flagrants,
// ejections and foul-outs need game logs; these seasons are averages only, so
// none of them are counted, and every comparison with a historical season
// leaves them out on both sides.
// test/history.test.mjs checks each row adds up (PTS = 2×FG + 3P + FT,
// REB = OREB + DREB) to catch typos.
import { STATS, COUNT_KEYS, BONUS_KEYS, LOG_KEYS, fpg, statValue, weight } from './scoring.mjs';

// Per-game order of each row's numbers after gp.
const PG = ['min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf'];
const _ = null;
// [id, name, season, team, primary position (G/F/C), gp, ...PG]
const ROWS = [
  ['wilt62', 'Wilt Chamberlain', '1961-62', 'PHW', 'C', 80, 48.5, 50.4, 20.0, 39.5, _, _, 10.4, 17.0, _, _, 25.7, 2.4, _, _, _, 1.5],
  ['oscar62', 'Oscar Robertson', '1961-62', 'CIN', 'G', 79, 44.3, 30.8, 11.0, 22.9, _, _, 8.9, 11.0, _, _, 12.5, 11.4, _, _, _, 3.3],
  ['baylor62', 'Elgin Baylor', '1961-62', 'LAL', 'F', 48, 44.4, 38.3, 14.2, 33.1, _, _, 9.9, 13.1, _, _, 18.6, 4.6, _, _, _, 3.2],
  ['russell64', 'Bill Russell', '1963-64', 'BOS', 'C', 78, 44.6, 15.0, 6.0, 13.8, _, _, 3.0, 5.5, _, _, 24.7, 4.7, _, _, _, 2.4],
  ['west70', 'Jerry West', '1969-70', 'LAL', 'G', 74, 42.0, 31.2, 11.2, 22.4, _, _, 8.8, 10.5, _, _, 4.6, 7.5, _, _, _, 2.2],
  ['kareem72', 'Kareem Abdul-Jabbar', '1971-72', 'MIL', 'C', 81, 44.2, 34.8, 14.3, 24.9, _, _, 6.2, 9.0, _, _, 16.6, 4.6, _, _, _, 2.9],
  ['archibald73', 'Nate Archibald', '1972-73', 'KCO', 'G', 80, 46.0, 34.0, 12.8, 27.3, _, _, 8.4, 9.9, _, _, 2.8, 11.4, _, _, _, 2.6],
  ['magic87', 'Magic Johnson', '1986-87', 'LAL', 'G', 80, 36.3, 23.9, 8.5, 16.4, 0.1, 0.5, 6.7, 7.6, 1.5, 4.8, 6.3, 12.2, 1.7, 0.5, 3.8, 2.1],
  ['bird88', 'Larry Bird', '1987-88', 'BOS', 'F', 76, 39.0, 29.9, 11.5, 21.6, 1.3, 3.1, 5.6, 6.1, 1.4, 7.9, 9.3, 6.1, 1.6, 0.8, 2.8, 2.1],
  ['jordan88', 'Michael Jordan', '1987-88', 'CHI', 'G', 82, 40.4, 35.0, 13.0, 24.4, 0.1, 0.6, 8.8, 10.5, 1.7, 3.8, 5.5, 5.9, 3.2, 1.6, 3.1, 3.3],
  ['malone90', 'Karl Malone', '1989-90', 'UTA', 'F', 82, 38.1, 31.0, 11.1, 19.8, 0.2, 0.9, 8.6, 11.1, 2.8, 8.3, 11.1, 2.8, 1.5, 0.6, 3.7, 3.0],
  ['jordan91', 'Michael Jordan', '1990-91', 'CHI', 'G', 82, 37.0, 31.5, 12.1, 22.4, 0.4, 1.1, 7.0, 8.2, 1.4, 4.6, 6.0, 5.5, 2.7, 1.0, 2.5, 2.8],
  ['barkley93', 'Charles Barkley', '1992-93', 'PHO', 'F', 76, 37.6, 25.6, 9.4, 18.1, 0.9, 2.9, 5.9, 7.9, 3.1, 9.1, 12.2, 5.1, 1.6, 1.0, 3.1, 2.6],
  ['hakeem94', 'Hakeem Olajuwon', '1993-94', 'HOU', 'C', 80, 41.0, 27.3, 11.2, 21.7, 0.0, 0.1, 4.9, 6.6, 2.9, 9.1, 11.9, 3.6, 1.6, 3.7, 3.4, 3.6],
  ['robinson94', 'David Robinson', '1993-94', 'SAS', 'C', 80, 40.5, 29.8, 10.5, 20.7, 0.1, 0.3, 8.7, 11.6, 3.0, 7.7, 10.7, 4.8, 1.7, 3.3, 3.1, 2.9],
  ['shaq00', "Shaquille O'Neal", '1999-00', 'LAL', 'C', 79, 40.0, 29.7, 12.1, 21.1, 0.0, 0.0, 5.5, 10.2, 4.3, 9.4, 13.6, 3.8, 0.5, 3.0, 2.8, 3.2],
  ['iverson01', 'Allen Iverson', '2000-01', 'PHI', 'G', 71, 42.0, 31.1, 10.7, 25.5, 1.4, 4.2, 8.2, 10.1, 0.7, 3.1, 3.8, 4.6, 2.5, 0.3, 3.3, 2.1],
  ['duncan02', 'Tim Duncan', '2001-02', 'SAS', 'F', 82, 40.6, 25.5, 9.9, 19.3, 0.0, 0.1, 5.6, 7.6, 3.1, 9.6, 12.7, 3.7, 0.7, 2.5, 3.2, 2.6],
  ['garnett04', 'Kevin Garnett', '2003-04', 'MIN', 'F', 82, 39.4, 24.2, 9.8, 19.6, 0.2, 0.6, 4.4, 5.2, 2.7, 11.2, 13.9, 5.0, 1.5, 2.2, 2.6, 2.5],
  ['kobe06', 'Kobe Bryant', '2005-06', 'LAL', 'G', 80, 41.0, 35.4, 12.2, 27.2, 2.3, 6.5, 8.7, 10.2, 0.9, 4.4, 5.3, 4.5, 1.8, 0.4, 3.1, 2.9],
  ['dirk06', 'Dirk Nowitzki', '2005-06', 'DAL', 'F', 81, 38.1, 26.6, 9.3, 19.4, 1.4, 3.5, 6.6, 7.4, 0.8, 8.2, 9.0, 2.8, 0.7, 1.0, 1.9, 2.3],
  ['paul08', 'Chris Paul', '2007-08', 'NOH', 'G', 80, 37.6, 21.1, 8.1, 16.1, 1.1, 3.1, 3.8, 4.4, 0.8, 3.2, 4.0, 11.6, 2.7, 0.1, 2.5, 2.3],
  ['lebron09', 'LeBron James', '2008-09', 'CLE', 'F', 81, 37.7, 28.4, 9.7, 19.9, 1.6, 4.7, 7.3, 9.4, 1.3, 6.3, 7.6, 7.2, 1.7, 1.1, 3.0, 1.7],
  ['wade09', 'Dwyane Wade', '2008-09', 'MIA', 'G', 79, 38.6, 30.2, 10.8, 22.0, 1.1, 3.5, 7.5, 9.8, 1.1, 3.9, 5.0, 7.5, 2.2, 1.3, 3.4, 2.3],
  ['lebron13', 'LeBron James', '2012-13', 'MIA', 'F', 76, 37.9, 26.8, 10.1, 17.8, 1.4, 3.3, 5.3, 7.0, 1.3, 6.8, 8.0, 7.3, 1.7, 0.9, 3.0, 1.4],
  ['durant14', 'Kevin Durant', '2013-14', 'OKC', 'F', 81, 38.5, 32.0, 10.5, 20.8, 2.4, 6.1, 8.7, 9.9, 0.7, 6.7, 7.4, 5.5, 1.3, 0.7, 3.5, 2.1],
  ['curry16', 'Stephen Curry', '2015-16', 'GSW', 'G', 79, 34.2, 30.1, 10.2, 20.2, 5.1, 11.2, 4.6, 5.1, 0.9, 4.6, 5.4, 6.7, 2.1, 0.2, 3.3, 2.0],
  ['westbrook17', 'Russell Westbrook', '2016-17', 'OKC', 'G', 81, 34.6, 31.6, 10.2, 24.0, 2.5, 7.2, 8.8, 10.4, 1.7, 9.0, 10.7, 10.4, 1.6, 0.4, 5.4, 2.3],
  ['davis18', 'Anthony Davis', '2017-18', 'NOP', 'F', 75, 36.4, 28.1, 10.4, 19.5, 0.7, 2.2, 6.6, 8.0, 2.5, 8.6, 11.1, 2.3, 1.5, 2.6, 2.2, 2.1],
  ['harden19', 'James Harden', '2018-19', 'HOU', 'G', 78, 36.8, 36.1, 10.8, 24.5, 4.8, 13.2, 9.7, 11.0, 0.8, 5.8, 6.6, 7.5, 2.0, 0.7, 5.0, 3.1],
  ['giannis20', 'Giannis Antetokounmpo', '2019-20', 'MIL', 'F', 63, 30.4, 29.5, 10.9, 19.7, 1.4, 4.7, 6.3, 10.0, 2.2, 11.4, 13.6, 5.6, 1.0, 1.0, 3.7, 3.1],
  ['jokic22', 'Nikola Jokić', '2021-22', 'DEN', 'C', 74, 33.5, 27.1, 10.3, 17.7, 1.3, 3.9, 5.2, 6.3, 2.8, 11.0, 13.8, 7.9, 1.5, 0.9, 3.8, 2.6],
  ['embiid23', 'Joel Embiid', '2022-23', 'PHI', 'C', 66, 34.6, 33.1, 11.0, 20.1, 1.0, 3.0, 10.0, 11.7, 1.7, 8.4, 10.2, 4.2, 1.0, 1.7, 3.4, 3.1],
  ['luka24', 'Luka Dončić', '2023-24', 'DAL', 'G', 70, 37.5, 33.9, 11.5, 23.6, 4.1, 10.6, 6.8, 8.7, 0.8, 8.4, 9.2, 9.8, 1.4, 0.5, 4.0, 2.1],
  ['sga25', 'Shai Gilgeous-Alexander', '2024-25', 'OKC', 'G', 76, 34.2, 32.7, 11.3, 21.8, 2.1, 5.7, 7.9, 8.8, 0.9, 4.1, 5.0, 6.4, 1.7, 1.0, 2.4, 2.2],
];

// NBA person ids, for the hot-linked NBA CDN headshot (each checked to be a
// real photo, not the CDN's silhouette, Dec 7 2026). Keyed by player.
const NBA_ID = {
  'Wilt Chamberlain': 76375, 'Oscar Robertson': 600015, 'Elgin Baylor': 76127, 'Bill Russell': 78049, 'Jerry West': 78497,
  'Kareem Abdul-Jabbar': 76003, 'Nate Archibald': 76056, 'Magic Johnson': 77142, 'Larry Bird': 1449, 'Michael Jordan': 893,
  'Karl Malone': 252, 'Charles Barkley': 787, 'Hakeem Olajuwon': 165, 'David Robinson': 764, "Shaquille O'Neal": 406,
  'Allen Iverson': 947, 'Tim Duncan': 1495, 'Kevin Garnett': 708, 'Kobe Bryant': 977, 'Dirk Nowitzki': 1717,
  'Chris Paul': 101108, 'LeBron James': 2544, 'Dwyane Wade': 2548, 'Kevin Durant': 201142, 'Stephen Curry': 201939,
  'Russell Westbrook': 201566, 'Anthony Davis': 203076, 'James Harden': 201935, 'Giannis Antetokounmpo': 203507,
  'Nikola Jokić': 203999, 'Joel Embiid': 203954, 'Luka Dončić': 1629029, 'Shai Gilgeous-Alexander': 1628983,
};

export const LEGENDS = ROWS.map(([id, name, season, team, pos, gp, ...pg]) => ({
  id, name, season, team, pos, gp, nba: NBA_ID[name] ?? null, pg: Object.fromEntries(PG.map((k, i) => [k, pg[i]])),
}));
export const LEGEND_BY_ID = new Map(LEGENDS.map((L) => [L.id, L]));
const POS_GROUPS = ['G', 'F', 'C'];

// Season totals in the board's stat-sum shape (lib/board-format COLS).
// Untracked stats are 0; bonus counts are 0 (not on file).
export function legendSums(L) {
  const s = { gp: L.gp, tech: 0, ...Object.fromEntries([...BONUS_KEYS, ...LOG_KEYS].map((k) => [k, 0])) };
  for (const k of PG) s[k] = (L.pg[k] ?? 0) * L.gp;
  return s;
}

// The same profile with every bonus and game-log stat switched off: used for any comparison
// that involves a historical season, on both sides.
export const noBonus = (prof) => ({ ...prof, on: { ...prof.on, ...Object.fromEntries([...BONUS_KEYS, ...LOG_KEYS].map((k) => [k, false])) } });

export const legendFPG = (L, prof) => fpg(legendSums(L), prof);

// Stats that count under this profile but were not tracked in that season.
const BASE = { fgmiss: ['fga', 'fgm'], ftmiss: ['fta', 'ftm'], tpmiss: ['tpa', 'tpm'], tech: ['tech'] };
export function untracked(L, prof) {
  return COUNT_KEYS.filter((k) => weight(prof, k) && (BASE[k] ?? [k]).some((b) => b !== 'tech' && L.pg[b] === null));
}

// Where a season's FP/G comes from: one line per stat that counts, per game.
const LABEL = Object.fromEntries(STATS.filter((s) => s.k).map((s) => [s.k, s.l]));
export function perGameBreakdown(sums, prof) {
  const gp = sums?.gp || 0;
  if (!gp) return [];
  return COUNT_KEYS.filter((k) => weight(prof, k)).map((k) => {
    const x = statValue(sums, k) / gp;
    return { k, label: LABEL[k], perGame: x, points: weight(prof, k), fpg: x * weight(prof, k) };
  });
}

// Historical positional benchmark: average FP/G of this dataset's seasons at
// each position, bonuses left out (they are not on file).
export function histBench(prof) {
  const p = noBonus(prof), out = {};
  for (const g of POS_GROUPS) {
    const xs = LEGENDS.filter((L) => L.pos === g).map((L) => legendFPG(L, p));
    out[g] = { fpg: xs.reduce((a, b) => a + b, 0) / xs.length, n: xs.length };
  }
  return out;
}
