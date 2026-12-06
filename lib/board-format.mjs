// Shared wire format between lib/server/board.mjs and the browser.
export const COLS = ['gp', 'min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf', 'tech', 'dd', 'td', 'p40', 'p50'];
export const LINE_COLS = ['minutes', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf', 'tf'];

export const unpack = (a) => (a ? Object.fromEntries(COLS.map((c, i) => [c, a[i]])) : undefined);

// [date, ...LINE_COLS] -> line object (tf is what lib/scoring reads as tech)
export function unpackLine(a, offset = 1) {
  const o = {};
  LINE_COLS.forEach((c, i) => { o[c] = a[offset + i]; });
  o.min = o.minutes;
  return o;
}

// Board input row -> lib/ranking input
export function unpackInput(r) {
  const [player_id, team_id, gp, mpg, l14_mpg, g_rem, status, tags, rr, w, rDefault] = r;
  return {
    player_id, team_id, gp, mpg, l14_mpg, g_rem, status, tags, r: rr, r_default: !!rDefault,
    w: Object.fromEntries(Object.entries(w).map(([k, v]) => [k, unpack(v)])),
  };
}
