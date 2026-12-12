// The browser app's shared, reassignable state (app/board/ui.mjs fills it in
// at load). One object, so any page module can read and update the same
// board, rankings, scoring profile, filters and per-visit picks:
// import { St } from './ui-state.mjs'; St.prof, St.F, St.R, ...
// Saved choices still go through store (ui-kit.mjs) under their sl- keys.
export const St = {};
