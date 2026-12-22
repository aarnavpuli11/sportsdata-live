// Fantasy scoring shared by the browser and the server jobs. No dependencies.
//
// A profile is { preset, w: {stat: points}, on: {stat: bool}, stack: bool },
// the same shape the prototype saves in localStorage ('sl-prof').
// FP is linear in the stats, so the FP of a window of games can be computed
// from that window's stat sums plus bonus counts (BONUS_KEYS).

export const STATS = [
  { g: 'Scoring' },
  { k: 'pts', l: 'Points scored' }, { k: 'tpm', l: '3-pointers made' }, { k: 'tpa', l: '3-pointers attempted' }, { k: 'tpmiss', l: '3-pointers missed' },
  { k: 'fgm', l: 'Field goals made' }, { k: 'fga', l: 'Field goal attempts' }, { k: 'fgmiss', l: 'Field goals missed' },
  { k: 'ftm', l: 'Free throws made' }, { k: 'fta', l: 'Free throw attempts' }, { k: 'ftmiss', l: 'Free throws missed' },
  { g: 'Rebounds, playmaking, defense' },
  { k: 'reb', l: 'Rebounds' }, { k: 'oreb', l: 'Offensive rebounds' }, { k: 'dreb', l: 'Defensive rebounds' },
  { k: 'ast', l: 'Assists' }, { k: 'stl', l: 'Steals' }, { k: 'blk', l: 'Blocks' }, { k: 'tov', l: 'Turnovers' },
  { k: 'pf', l: 'Personal fouls' }, { k: 'tech', l: 'Technical fouls' },
  { k: 'ff', l: 'Flagrant fouls' }, { k: 'ej', l: 'Ejections' }, { k: 'dq', l: 'Fouled out (6 fouls)' },
  { g: 'Playing time and results' },
  { k: 'gp', l: 'Games played' }, { k: 'gs', l: 'Games started' }, { k: 'min', l: 'Minutes played' }, { k: 'tw', l: 'Team wins' },
  { g: 'Bonuses' },
  { k: 'dd', l: 'Double-double' }, { k: 'td', l: 'Triple-double' }, { k: 'qd', l: 'Quadruple-double' }, { k: 'p40', l: '40+ point game' }, { k: 'p50', l: '50+ point game' },
  { k: 'a15', l: '15+ assist game' }, { k: 'r20', l: '20+ rebound game' },
];
export const STAT_KEYS = STATS.filter((s) => s.k).map((s) => s.k);
export const BONUS_KEYS = ['dd', 'td', 'qd', 'p40', 'p50', 'a15', 'r20'];
// Stats that need game logs of this season (starts, results, play-by-play):
// not on file for the all-time seasons.
export const LOG_KEYS = ['gs', 'tw', 'ff', 'ej', 'dq'];
const COUNT_KEYS = STAT_KEYS.filter((k) => !BONUS_KEYS.includes(k));
const LABEL = Object.fromEntries(STATS.filter((s) => s.k).map((s) => [s.k, s.l]));

const mk = (o) => Object.fromEntries(STAT_KEYS.map((k) => [k, o[k] ?? 0]));
const ESPN = { pts: 1, tpm: 1, fgm: 2, fga: -1, ftm: 1, fta: -1, reb: 1, ast: 2, stl: 4, blk: 4, tov: -2 };
const NBA = { pts: 1, reb: 1.2, ast: 1.5, stl: 3, blk: 3, tov: -1 };

export const PRESETS = [
  { id: 'site', name: 'ESPN + bonuses', note: 'Site default: ESPN points plus double-double +3, triple-double +5', w: mk({ ...ESPN, dd: 3, td: 5 }), stack: true },
  { id: 'espn', name: 'ESPN default', note: 'ESPN points-league default since 2020', w: mk(ESPN), stack: true },
  { id: 'espnold', name: 'ESPN classic', note: 'ESPN default before 2020', w: mk({ pts: 1, fgm: 1, fga: -1, ftm: 1, fta: -1, reb: 1, ast: 1, stl: 1, blk: 1, tov: -1 }), stack: true },
  { id: 'sleeper', name: 'Sleeper', note: 'Common Sleeper default per fantasy guides; Sleeper does not publish it, so check your league', w: mk({ pts: 0.5, tpm: 0.5, reb: 1, ast: 1, stl: 2, blk: 2, tov: -1, dd: 1, td: 2, p40: 2, p50: 2 }), stack: true },
  { id: 'yahoo', name: 'Yahoo points', note: 'Yahoo head-to-head points default', w: mk(NBA), stack: true },
  { id: 'yahoohs', name: 'Yahoo High Score', note: 'Points 1, rebounds 1, assists 2, steals and blocks 3, no turnover penalty', w: mk({ pts: 1, reb: 1, ast: 2, stl: 3, blk: 3 }), stack: true },
  { id: 'nba', name: 'NBA official', note: 'NBA official fantasy scoring', w: mk(NBA), stack: true },
  { id: 'fd', name: 'FanDuel', note: 'FanDuel NBA daily fantasy', w: mk(NBA), stack: true },
  { id: 'dk', name: 'DraftKings', note: 'DraftKings Classic: 3PM +0.5, double-double +1.5, triple-double +3', w: mk({ pts: 1, tpm: 0.5, reb: 1.25, ast: 1.5, stl: 2, blk: 2, tov: -0.5, dd: 1.5, td: 3 }), stack: true },
  { id: 'cbs', name: 'CBS', note: 'No published default found. Enter your league’s values', w: null },
  { id: 'fantrax', name: 'Fantrax', note: 'No published default found. Enter your league’s values', w: null },
  { id: 'custom', name: 'Custom', note: 'Your own numbers', w: null },
];
export const DEFAULT_PRESET = 'site';

export function fromPreset(id) {
  const p = PRESETS.find((x) => x.id === id) ?? PRESETS[0];
  return { preset: p.id, w: mk(p.w ?? {}), on: Object.fromEntries(STAT_KEYS.map((k) => [k, true])), stack: p.stack ?? true };
}

// Clean up anything loaded from storage or a share code: every stat present,
// weights finite numbers (anything else -> 0), switches boolean.
export function normalizeProfile(p) {
  if (!p || typeof p !== 'object' || !p.w || typeof p.w !== 'object') return fromPreset(DEFAULT_PRESET);
  const num = (v) => (typeof v === 'number' || typeof v === 'string') && Number.isFinite(+v) && v !== '' ? +v : 0;
  return {
    preset: typeof p.preset === 'string' && PRESETS.some((x) => x.id === p.preset) ? p.preset : 'custom',
    w: Object.fromEntries(STAT_KEYS.map((k) => [k, num(p.w[k])])),
    on: Object.fromEntries(STAT_KEYS.map((k) => [k, p.on?.[k] !== false])),
    stack: p.stack !== false,
  };
}

// Which preset a profile's live numbers equal (every weight, every stat
// switched on, same stacking), or null. Presets that share numbers (Yahoo,
// NBA, FanDuel) keep the one already chosen; otherwise the first match wins.
export function matchPreset(prof) {
  const same = (p) => p.w && STAT_KEYS.every((k) => prof.on?.[k] !== false && Number(prof.w?.[k] ?? 0) === p.w[k]) && (prof.stack !== false) === (p.stack ?? true);
  const hits = PRESETS.filter(same);
  return (hits.find((p) => p.id === prof.preset) ?? hits[0])?.id ?? null;
}
// Label a profile after an edit: a known preset when the numbers match one;
// CBS / Fantrax (no published defaults) keep their name while you fill them
// in; anything else that no longer matches its preset becomes Custom.
export function syncPreset(prof) {
  const cur = PRESETS.find((p) => p.id === prof.preset);
  const preset = cur && !cur.w && cur.id !== 'custom' ? cur.id : matchPreset(prof) ?? 'custom';
  return preset === prof.preset ? prof : { ...prof, preset };
}

export const weight = (prof, k) => (prof.on[k] ? prof.w[k] : 0);

// --- one game ---------------------------------------------------------------
// line: a player_games row (tf or tech for technical fouls; nulls count as 0).
const v = (g, k) =>
  k === 'fgmiss' ? (g.fga ?? 0) - (g.fgm ?? 0)
  : k === 'ftmiss' ? (g.fta ?? 0) - (g.ftm ?? 0)
  : k === 'tpmiss' ? (g.tpa ?? 0) - (g.tpm ?? 0)
  : k === 'tech' ? g.tech ?? g.tf ?? 0
  : k === 'gp' ? g.gp ?? 1                       // one game line = one game played
  : k === 'min' ? Number(g.min ?? g.minutes ?? 0)
  : k === 'dq' ? g.dq ?? ((g.pf ?? 0) >= 6 ? 1 : 0)
  : g[k] ?? 0;
export const statValue = v;
export { COUNT_KEYS };

const FLAT = BONUS_KEYS.filter((k) => k !== 'dd' && k !== 'td');   // paid per game, whatever else it earned
const doubles = (g) => ['pts', 'reb', 'ast', 'stl', 'blk'].filter((k) => (g[k] ?? 0) >= 10).length;

// Bonus flags for one game. A 50-point game also counts as a 40-point game,
// and a quadruple-double's bonus comes on top of the triple-double's.
export function bonusFlags(g) {
  const d = doubles(g);
  return { dd: d >= 2 ? 1 : 0, td: d >= 3 ? 1 : 0, qd: d >= 4 ? 1 : 0, p40: (g.pts ?? 0) >= 40 ? 1 : 0, p50: (g.pts ?? 0) >= 50 ? 1 : 0, a15: (g.ast ?? 0) >= 15 ? 1 : 0, r20: (g.reb ?? 0) >= 20 ? 1 : 0 };
}

// Itemized FP for one game: [{ k, label, value, points, fp }].
export function lineBreakdown(g, prof) {
  const out = [];
  for (const k of COUNT_KEYS) {
    const w = weight(prof, k), x = v(g, k);
    if (w && x) out.push({ k, label: LABEL[k], value: x, points: w, fp: w * x });
  }
  const f = bonusFlags(g);
  if (f.td) {
    const w = weight(prof, 'td') + (prof.stack ? weight(prof, 'dd') : 0);
    if (w) out.push({ k: 'td', label: LABEL.td, value: 1, points: w, fp: w });
  } else if (f.dd && weight(prof, 'dd')) out.push({ k: 'dd', label: LABEL.dd, value: 1, points: weight(prof, 'dd'), fp: weight(prof, 'dd') });
  for (const k of FLAT) if (f[k] && weight(prof, k)) out.push({ k, label: LABEL[k], value: 1, points: weight(prof, k), fp: weight(prof, k) });
  return out;
}

export const lineFP = (g, prof) => lineBreakdown(g, prof).reduce((a, x) => a + x.fp, 0);

// --- many games (stat sums) -------------------------------------------------
// sums: { gp, pts, fgm, ..., tech, gs, tw, ff, ej, dq, dd, td, ... } where dd counts every
// game with 2+ doubles (triple-doubles included) and td games with 3+.
export function sumsFP(s, prof) {
  let t = 0;
  for (const k of COUNT_KEYS) t += weight(prof, k) * v(s, k);
  const dd = s.dd ?? 0, td = s.td ?? 0;
  t += (dd - td) * weight(prof, 'dd') + td * (weight(prof, 'td') + (prof.stack ? weight(prof, 'dd') : 0));
  for (const k of FLAT) t += (s[k] ?? 0) * weight(prof, k);
  return t;
}

export const fpg = (s, prof) => (s && s.gp ? sumsFP(s, prof) / s.gp : 0);
export const mpg = (s) => (s && s.gp ? Number(s.min) / s.gp : 0);

// --- badges -------------------------------------------------------------------
// windows: { L5: sums, Season: sums } for the current season.
// Hot/Cold: L5 FP/G at least 15% above/below season FP/G.
// Role up/down: L5 minutes at least 4 MPG above/below season.
export function badges(windows, prof) {
  const S = windows.Season, L5 = windows.L5, out = [];
  if (!S || !L5 || S.gp < 5) return out;
  const fs = fpg(S, prof), f5 = fpg(L5, prof);
  if (fs > 0 && f5 >= fs * 1.15) out.push({ id: 'hot', label: 'Hot' });
  else if (fs > 0 && f5 <= fs * 0.85) out.push({ id: 'cold', label: 'Cold' });
  const dm = mpg(L5) - mpg(S);
  if (Math.abs(dm) >= 4) out.push({ id: dm > 0 ? 'role_up' : 'role_down', label: dm > 0 ? 'Role ↑' : 'Role ↓' });
  return out;
}

// --- share codes ---------------------------------------------------------------
// Compact, copy-pasteable: 'SL1.' + base64url(JSON). Only non-zero weights and
// switched-off stats are stored.
const b64e = (s) => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64'))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = (s) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return typeof atob === 'function' ? decodeURIComponent(escape(atob(t))) : Buffer.from(t, 'base64').toString('utf8');
};

export function encodeProfile(prof) {
  const p = normalizeProfile(prof);
  const w = Object.fromEntries(STAT_KEYS.filter((k) => p.w[k]).map((k) => [k, p.w[k]]));
  const off = STAT_KEYS.filter((k) => !p.on[k]);
  return 'SL1.' + b64e(JSON.stringify({ p: p.preset, w, ...(off.length ? { off } : {}), ...(p.stack ? {} : { s: 0 }) }));
}

// Returns a normalized profile, or null if the code is not valid.
export function decodeProfile(code) {
  const m = /^SL1\.([A-Za-z0-9_-]{1,4000})$/.exec(String(code).trim());
  if (!m) return null;
  try {
    const o = JSON.parse(b64d(m[1]));
    if (!o || typeof o.w !== 'object') return null;
    const off = new Set(Array.isArray(o.off) ? o.off : []);
    return normalizeProfile({
      preset: o.p, w: o.w,
      on: Object.fromEntries(STAT_KEYS.map((k) => [k, !off.has(k)])),
      stack: o.s !== 0,
    });
  } catch {
    return null;
  }
}
