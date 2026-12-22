// Shared wire format between lib/server/board.mjs and the browser.
export const COLS = ['gp', 'min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf', 'tech', 'dd', 'td', 'p40', 'p50', 'gs', 'tw', 'ff', 'ej', 'dq', 'qd', 'a15', 'r20'];
export const LINE_COLS = ['minutes', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf', 'tf'];
// Per-game flags at the end of a row (started, team won, flagrants,
// ejections, fouled out), so older cached rows still unpack.
export const FLAG_COLS = ['gs', 'tw', 'ff', 'ej', 'dq'];

export const unpack = (a) => (a ? Object.fromEntries(COLS.map((c, i) => [c, a[i]])) : undefined);

// [date, ...LINE_COLS, ...FLAG_COLS] -> line object (tf is what lib/scoring
// reads as tech). flags: where FLAG_COLS starts.
export function unpackLine(a, offset = 1, flags = offset + LINE_COLS.length) {
  const o = {};
  LINE_COLS.forEach((c, i) => { o[c] = a[offset + i]; });
  FLAG_COLS.forEach((c, i) => { o[c] = a[flags + i] ?? 0; });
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
