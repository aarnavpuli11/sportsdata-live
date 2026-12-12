// Moved out of app/board/ui.mjs: Compare page (head-to-head, trend, radar, efficiency, splits).
import { LEGENDS, LEGEND_BY_ID, legendSums, noBonus, perGameBreakdown, untracked } from '../../lib/history.mjs';
import { STATS, fpg, lineFP, mpg } from '../../lib/scoring.mjs';
import { St } from './ui-state.mjs';
import { $, ABBR, LOGOS, MON, avatar, avg, bigShot, dlabel, esc, f1, fmt, initials, r1, store, tipText } from './ui-kit.mjs';
import { efgOf, pctile, perG, pp1, tsOf } from './ui-player.mjs';
import { WINS, WIN_N, bindDD, bindExport, cmpExport, crosshair, dd, exportBar, gameTxt, lastName, loadDetail, obs, ord, pct, pstat, route, saveF, scoreName, signed, starBtn, tip, winSeg, winTip } from './ui.mjs';

// A historical season shaped like a board row, so Compare can put it on
// either side. id 'h:<season id>'. Only Season exists; no value or rank.
function legendX(L) {
  const s = legendSums(L), f = fpg(s, St.prof), m = mpg(s);
  return {
    legend: L,
    p: { id: 'h:' + L.id, name: L.name, pos: [L.pos], team: L.team, num: '', photo: false },
    wins: { Season: s }, W: Object.fromEntries(WINS.map((w) => [w, f])), M: Object.fromEntries(WINS.map((w) => [w, m])),
    n: { value: null, eligible: false }, st: { status: 'Healthy' },
  };
}
const cmpId = (v) => (/^h:[a-z0-9]+$/.test(String(v)) ? String(v) : +v);
export function cmpPair() {
  const el = St.R.filter((x) => x.n.eligible).sort((a, b) => a.nRank - b.nRank);
  let [a, b] = St.cmp || [el[0]?.p.id, el[1]?.p.id];
  const find = (id) => (typeof id === 'string' && id.startsWith('h:') ? (LEGEND_BY_ID.has(id.slice(2)) ? legendX(LEGEND_BY_ID.get(id.slice(2))) : null) : St.R.find((x) => x.p.id === id));
  return [find(a) || el[0], find(b) || el[1]];
}
// The head-to-head rows: [label, value fn, decimals (0 = percent), tip fn].
// Same numbers, same rounding and same window as the Rankings table; with a
// historical season on either side: whole seasons, bonuses left out on both
// sides (no game logs for old seasons), and no rest-of-season value.
export function cmpRows(A, B2) {
  const hist = !!(A.legend || B2.legend), pnb = noBonus(St.prof);
  return hist
    ? [['FP/G', (x) => fpg(x.wins.Season, pnb), 1, () => tipText('Season fantasy points per game with your scoring, double-double, triple-double and 40/50-point bonuses left out on both sides: historical seasons have no game logs.')], ['MPG', (x) => x.M.Season, 1], ['PPG', (x) => pstat(x, 'pts'), 1], ['RPG', (x) => pstat(x, 'reb'), 1], ['APG', (x) => pstat(x, 'ast'), 1], ['SPG', (x) => pstat(x, 'stl'), 1], ['BPG', (x) => pstat(x, 'blk'), 1], ['FG%', (x) => pct(x, 'fgm', 'fga'), 0]]
    : [[`FP/G ${St.F.win}`, (x) => x.W[St.F.win], 1, (x) => winTip(x, St.F.win)], ['Value', (x) => x.n.value, 1, () => tip('value')], ['PPG', (x) => pstat(x, 'pts'), 1], ['RPG', (x) => pstat(x, 'reb'), 1], ['APG', (x) => pstat(x, 'ast'), 1], ['FG%', (x) => pct(x, 'fgm', 'fga'), 0], ['3P%', (x) => pct(x, 'tpm', 'tpa'), 0]];
}
// Player / season picker for one side of Compare: every player on the board
// (searchable by name or team), then the all-time seasons.
function cmpPicker(id, sel) {
  const tn = (t) => St.TEAMS.get(t)?.name ?? '';
  const opts = [
    ...St.R.slice().sort((x, y) => x.p.name.localeCompare(y.p.name)).map((x) => ({ v: String(x.p.id), group: `${St.B.season} players`, text: `${x.p.name} ${x.p.team} ${tn(x.p.teamId)}`, html: `${avatar(x.p, 20)}<span class="tn">${esc(x.p.name)}</span><small>${x.n.eligible ? '#' + x.nRank : ''}</small>`, bhtml: `<span class="tn">${esc(x.p.name)}</span>` })),
    ...LEGENDS.map((L) => ({ v: 'h:' + L.id, group: 'All-time seasons', text: `${L.name} ${L.season} ${L.team}`, html: `<span class="tn">${esc(L.name)}</span><small>${esc(L.season)}</small>`, bhtml: `<span class="tn">${esc(L.name)} <span class="tc">${esc(L.season)}</span></span>` })),
  ];
  return dd(id, { label: 'Choose player or season', value: String(sel), opts, search: true, cls: 'full' });
}
// Compare page, top to bottom: one hero banner with both players and the VS
// badge, the head-to-head rows, then the rolling chart, the radar profile and
// the efficiency table. cmpScore: every row's two numbers rounded the way the
// Rankings table rounds them, who leads it, and the tally.
function cmpScore(A, B2) {
  let wa = 0, wb = 0;
  const rows = cmpRows(A, B2).map(([l, f, dec, t]) => {
    const a = r1(f(A)), b = r1(f(B2)), ok = Number.isFinite(a) && Number.isFinite(b);
    const la = ok && a > b, lb = ok && b > a; if (la) wa++; if (lb) wb++;
    return { l, a, b, dec, t, ok, la, lb };
  });
  return { rows, wa, wb };
}
// Short names for headers: last names, full names when they clash.
const cmpNames = (A, B2) => { const a = lastName(A.p.name), b = lastName(B2.p.name); return a === b ? [A.p.name, B2.p.name] : [a, b]; };
function hero() {
  const [A, B2] = cmpPair();
  if (!A || !B2) return '';
  const { rows, wa, wb } = cmpScore(A, B2), [na, nb] = cmpNames(A, B2);
  const pic = (x, cls) => {
    const ini = `<span class="ini">${esc(initials(x.p.name))}</span>`;
    // An all-time season uses the player's NBA headshot too (lib/history.mjs
    // NBA_ID, the same ids the All-time table uses); no id keeps the initials.
    const img = bigShot(x.legend ? { id: x.legend.nba } : x.p);
    return x.legend ? `<div class="cpic ${cls}">${ini}${img}</div>` : `<button type="button" class="cpic ${cls}" data-open="${x.p.id}" aria-label="Open ${esc(x.p.name)}">${ini}${img}</button>`;
  };
  const info = (x, id, cls) => {
    const t = x.legend ? null : St.TEAMS.get(x.p.teamId);
    const kick = x.legend ? `${esc(x.legend.season)} season` : [x.p.num ? '#' + esc(x.p.num) : '', x.n.eligible ? `Rank ${x.nRank}` : 'Not ranked'].filter(Boolean).join('<span aria-hidden="true"> · </span>');
    const meta = x.legend ? `${esc(x.legend.pos)} · ${esc(x.legend.team)} · ${x.legend.gp} games` : `${esc(x.p.pos.join('/'))} · ${esc(t?.name ?? x.p.team)}`;
    const [first, ...rest] = x.p.name.split(/\s+/);
    return `<div class="cinfo ${cls}">${t && LOGOS ? `<span class="cwm" aria-hidden="true"><img src="/team-marks/${encodeURIComponent(t.id)}.svg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()"></span>` : ''}<span class="ckick">${kick}</span><h2 class="cname"><span>${esc(first)}</span>${rest.length ? `<span>${esc(rest.join(' '))}</span>` : ''}</h2><p class="cmeta">${meta}${x.legend ? '' : starBtn(x.p)}</p>${cmpPicker(id, x.p.id)}</div>`;
  };
  const lead = wa === wb ? `Level: ${wa} rows each` : `${esc(wa > wb ? na : nb)} leads ${Math.max(wa, wb)} of ${rows.length}`;
  return `<section class="hero chero" aria-label="${esc(A.p.name)} versus ${esc(B2.p.name)}">${pic(A, 'pa')}${info(A, 'ca', 'ia')}<div class="cvsw"><span class="cvs" aria-hidden="true">VS</span><span class="clead${wa === wb ? '' : ' on'}"${tipText(`Rows each player wins in the head-to-head card below (${rows.length} rows; ties count for neither).`)}>${lead}</span></div>${info(B2, 'cb', 'ib')}${pic(B2, 'pb')}</section>`;
}
// Head-to-head rows. Bars grow out from the centre; the leader of each row is
// white and bold. The difference is Player 1 minus Player 2: green when Player
// 1 is ahead, red when behind. A missing number shows "–", no bar, no leader.
function h2hCard() {
  const [A, B2] = cmpPair();
  if (!A || !B2) return '';
  const hist = !!(A.legend || B2.legend), { rows } = cmpScore(A, B2);
  const fmtv = (v, dec) => (!Number.isFinite(v) ? '–' : dec ? f1(v) : v.toFixed(1) + '%');
  const body = rows.map(({ l, a, b, dec, t, ok, la, lb }) => {
    const m = Math.max(Number.isFinite(a) ? Math.abs(a) : 0, Number.isFinite(b) ? Math.abs(b) : 0, 1e-9);
    const w = (v) => (Number.isFinite(v) ? Math.max(2, (Math.abs(v) / m) * 100) : 0);
    const d = ok ? r1(a - b) : null;
    const dl = d == null ? '' : d === 0 ? '<em class="dlt">(even)</em>' : `<em class="dlt ${d > 0 ? 'up' : 'dn'}">(${d > 0 ? '+' : '−'}${dec ? f1(Math.abs(d)) : Math.abs(d).toFixed(1)})</em>`;
    const name = l.startsWith('FP/G') ? 'Fantasy points' : l;
    return `<div class="cr${la ? ' la' : ''}${lb ? ' lb' : ''}"><span class="cv a"${t ? t(A) : ''}>${fmtv(a, dec)}</span><span class="tk l"><i style="--w:${w(a)}%"></i></span><span class="cl"${tipText(`${ABBR[l] ?? (l === 'Value' ? 'Rest-of-season value: projected FP/G × news × expected share of games played.' : name === 'Fantasy points' ? `Fantasy points per game${hist ? ', whole season, bonuses left out' : `, ${St.F.win} window`}.` : name)} The bracket is Player 1 minus Player 2: green ahead, red behind.`)}><b>${name}</b>${dl}</span><span class="tk"><i style="--w:${w(b)}%"></i></span><span class="cv b"${t ? t(B2) : ''}>${fmtv(b, dec)}</span></div>`;
  }).join('');
  return `<section class="card h2h"><header class="ch"><div><h3>Head-to-head (${hist ? 'whole seasons' : St.F.win})</h3><p class="csub">${esc(scoreName())} scoring${hist ? ', bonuses left out on both sides' : ''}</p></div><span class="h2lg" aria-hidden="true"><span><i class="w"></i>= higher (winner)</span><span><i></i>= lower</span></span></header><div class="crs">${body}</div></section>`;
}
// The trend chart rolls over the selected window (L5 = 5-game average,
// Season = season-to-date), so its last point matches the FP/G shown.
const rollN = () => WIN_N[St.F.win] ?? Infinity;
const rollTitle = () => (St.F.win === 'Season' ? 'Fantasy points, season-to-date average' : `Fantasy points, ${WIN_N[St.F.win]}-game rolling average (${St.F.win})`);
export function trendCard(link) {
  const [A, B2] = cmpPair();
  if (!A || !B2) return '';
  if (A.legend || B2.legend) return splitCard(A, B2, link);
  return `<section class="card chartc"><h3>${rollTitle()}${link ? '<a href="#compare">Change players</a>' : ''}</h3><div class="lg"><span><i style="background:#4c8df6"></i>${esc(A.p.name)} <b class="num">${f1(A.W[St.F.win])}</b></span><span><i style="background:#71717a"></i>${esc(B2.p.name)} <b class="num">${f1(B2.W[St.F.win])}</b></span><span class="mute">${esc(scoreName())} scoring · regular season</span></div><div class="fig" id="trend"><p class="mute">Loading game logs…</p></div></section>`;
}
// Compare's chart card: the same rolling chart as the Board, in the bottom grid.
function cmpTrendCard(A, B2) {
  const [na, nb] = cmpNames(A, B2);
  return `<section class="card cgc"><header class="ch"><div><h3>Rolling fantasy point performance</h3><p class="csub">Game-by-game (${St.F.win === 'Season' ? 'season-to-date average' : `${WIN_N[St.F.win]}-game rolling average`})</p></div></header><div class="fig" id="trend"><p class="mute">Loading game logs…</p></div><div class="lg clg"><span><i style="background:#4c8df6"></i>${esc(na)} (${St.F.win} avg: <b class="num">${f1(A.W[St.F.win])}</b>)</span><span><i style="background:#71717a"></i>${esc(nb)} (${St.F.win} avg: <b class="num">${f1(B2.W[St.F.win])}</b>)</span></div></section>`;
}
// Stat sums the bottom cards read: the selected window, or the whole season
// for an all-time season (and for a player with no games in the window).
const cmpWin = (x) => (x.legend || !x.wins[St.F.win]?.gp ? 'Season' : St.F.win);
// Player profile: six axes, each the share of this season's ranked players
// he beats over the same window (0–99), so "further out" means stronger.
// Versatility is the average of his PTS, REB, AST, STL, BLK and 3PM marks:
// high only for players who fill every column.
const RADAR = [
  ['Scoring', 'points per game', (S) => perG(S, 'pts')],
  ['Rebounding', 'rebounds per game', (S) => perG(S, 'reb')],
  ['Playmaking', 'assists per game', (S) => perG(S, 'ast')],
  ['Efficiency', 'true shooting %', (S) => tsOf(S)],
  ['Shooting (3P)', '3-pointers made per game', (S) => perG(S, 'tpm')],
  ['Versatility', 'average of his PTS, REB, AST, STL, BLK and 3PM percentiles', null],
];
function radarScores(x) {
  const w = cmpWin(x), pool = St.R.filter((z) => z.n.eligible && z.wins[w]?.gp).map((z) => z.wins[w]), S = x.wins[w];
  const p = (f) => pctile(pool, f, f(S)) ?? 0;
  const vers = Math.round(avg(['pts', 'reb', 'ast', 'stl', 'blk', 'tpm'], (k) => p((T) => perG(T, k))));
  return RADAR.map(([, , f]) => (f ? p(f) : vers));
}
function radarCard(A, B2) {
  const [na, nb] = cmpNames(A, B2), sa = radarScores(A), sb = radarScores(B2);
  const W = 360, H = 250, cx = W / 2, cy = 126, r = 84;
  const pt = (i, k) => { const t = ((-90 + i * 60) * Math.PI) / 180; return [cx + Math.cos(t) * r * k, cy + Math.sin(t) * r * k]; };
  const pts = (vals) => vals.map((v, i) => pt(i, Math.max(0.04, v / 100)).map((n) => n.toFixed(1)).join(',')).join(' ');
  const rings = [0.25, 0.5, 0.75, 1].map((k) => `<polygon class="rg" points="${RADAR.map((_, i) => pt(i, k).map((n) => n.toFixed(1)).join(',')).join(' ')}"/>`).join('');
  const spokes = RADAR.map((_, i) => { const [x2, y2] = pt(i, 1); return `<line class="rg" x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`; }).join('');
  const labels = RADAR.map(([l, what], i) => {
    const [x, y] = pt(i, 1.16), anc = Math.abs(x - cx) < 4 ? 'middle' : x > cx ? 'start' : 'end';
    return `<text class="rl"${tipText(`${l} (${what}): ${na} ${ord(sa[i])}, ${nb} ${ord(sb[i])} percentile.`)} x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anc}" dominant-baseline="middle" font-size="11.5">${esc(l)}</text>`;
  }).join('');
  const shape = (v, c, k) => `<polygon class="${k}" points="${pts(v)}" fill="${c}" fill-opacity="${k === 'ra' ? 0.16 : 0.12}" stroke="${c}" stroke-width="1.6" stroke-linejoin="round"/>`;
  const sum = RADAR.map(([l], i) => `${l} ${sa[i]} vs ${sb[i]}`).join(', ');
  const hist = !!(A.legend || B2.legend);
  return `<section class="card cgc"><header class="ch"><div><h3>Player profile</h3><p class="csub">Relative strengths (higher = further out)</p></div><span class="rlg"><span><i style="background:#4c8df6"></i>${esc(na)}</span><span><i style="background:#71717a"></i>${esc(nb)}</span></span></header><div class="rfig"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Percentiles, ${esc(na)} vs ${esc(nb)}: ${esc(sum)}">${rings}${spokes}${shape(sb, '#71717a', 'rb')}${shape(sa, '#4c8df6', 'ra')}${labels}</svg></div><p class="cnote">Percentile among this season's ranked players, ${hist ? 'whole seasons' : St.F.win + ' window'}. Hover a label for both numbers.</p></section>`;
}
// Efficiency breakdown. eFG% and TS% come from the window's box-score sums;
// USG%, AST% and REB% need team totals, so they are this season's, from the
// player detail (lib/server/board.mjs), and none for all-time seasons.
const EFF = [
  ['eFG%', 'Effective field goal %: (FGM + 0.5 × 3PM) ÷ FGA.', (x) => efgOf(x.wins[cmpWin(x)])],
  ['TS%', 'True shooting %: PTS ÷ (2 × (FGA + 0.44 × FTA)).', (x) => tsOf(x.wins[cmpWin(x)])],
  ['USG%', 'Usage: share of his team\'s plays he finishes with a shot, free throws or a turnover while on the floor. This season.', (x, d) => d?.adv?.usg],
  ['AST%', 'Assist rate: share of teammates\' made field goals he assisted while on the floor. This season.', (x, d) => d?.adv?.astp],
  ['REB%', 'Rebound rate: share of all available rebounds he grabbed while on the floor. This season.', (x, d) => d?.adv?.rebp],
];
function effBody(A, B2, da, db) {
  return EFF.map(([l, t, f], i) => {
    const team = i > 1, get = (x, d) => (x.legend && team ? null : f(x, d) ?? null);
    const a = get(A, da), b = get(B2, db);
    const v = (q, x, d) => (q == null && team && !x.legend && d === undefined ? '<span class="mute">…</span>' : pp1(q));
    const d = a != null && b != null && Number.isFinite(a) && Number.isFinite(b) ? r1(a) - r1(b) : null;
    const diff = d == null ? '<span class="mute">–</span>' : `<span class="dbg${d > 0.04 ? ' up' : d < -0.04 ? ' dn' : ''}">${d > 0.04 ? '+' : d < -0.04 ? '−' : ''}${Math.abs(d).toFixed(1)}%</span>`;
    return `<tr${tipText(t)}><td>${l}</td><td class="num">${v(a, A, da)}</td><td class="num">${v(b, B2, db)}</td><td class="num">${diff}</td></tr>`;
  }).join('');
}
function effCard(A, B2) {
  const [na, nb] = cmpNames(A, B2), hist = !!(A.legend || B2.legend);
  return `<section class="card cgc"><header class="ch"><div><h3>Efficiency breakdown (${hist ? 'whole seasons' : St.F.win})</h3></div></header><table class="ceff"><thead><tr><th>Metric</th><th class="num">${esc(na)}</th><th class="num">${esc(nb)}</th><th class="num"${tipText('Player 1 minus Player 2, in percentage points: green ahead, red behind.')}>Diff.</th></tr></thead><tbody id="effb">${effBody(A, B2)}</tbody></table><p class="cnote">eFG% and TS%: ${hist ? 'whole seasons' : St.F.win + ' window'}. USG%, AST% and REB%: this season, from team box scores${hist ? '; none for all-time seasons' : ''}.</p></section>`;
}
async function fillEff() {
  const [A, B2] = cmpPair(), el = $('#effb');
  if (!el || !A || !B2) return;
  const [da, db] = await Promise.all([A.legend ? null : loadDetail(A.p.id), B2.legend ? null : loadDetail(B2.p.id)]);
  if (el.isConnected) el.innerHTML = effBody(A, B2, da, db);
}
// Compare with a historical season: no game logs to chart, so show where each
// side's FP/G comes from instead, stat by stat (per game × points each).
function splitCard(A, B2, link) {
  const pnb = noBonus(St.prof), ba = perGameBreakdown(A.wins.Season, pnb), bb = perGameBreakdown(B2.wins.Season, pnb);
  const miss = [A, B2].filter((x) => x.legend && untracked(x.legend, pnb).length).map((x) => `${esc(x.p.name)} ${esc(x.legend.season)}: ${untracked(x.legend, pnb).map((k) => esc(STATS.find((s) => s.k === k)?.l ?? k)).join(', ')} not tracked yet (counted as 0).`);
  const tot = (b) => b.reduce((a, z) => a + z.fpg, 0);
  const label = (x) => `${esc(x.p.name)}${x.legend ? ' ' + esc(x.legend.season) : ''}`;
  return `<section class="card"><h3>Where the points come from${link ? '<a href="#compare">Change players</a>' : ''}</h3><p class="mute">${esc(scoreName())} scoring, per game, bonuses left out on both sides.</p>
  <div class="tw"><table class="gl"><thead><tr><th>Stat</th><th class="num">Points each</th><th class="num">${label(A)}</th><th class="num">FP</th><th class="num">${label(B2)}</th><th class="num">FP</th></tr></thead><tbody>
  ${ba.map((a, i) => { const b = bb[i], na = A.legend && untracked(A.legend, pnb).includes(a.k), nb = B2.legend && untracked(B2.legend, pnb).includes(b.k);
    return `<tr><td>${esc(a.label)}</td><td class="num">${signed(a.points)}</td><td class="num">${na ? '<span class="mute">n/a</span>' : fmt(a.perGame)}</td><td class="num ${r1(a.fpg) > r1(b.fpg) ? 'up' : ''}">${fmt(a.fpg)}</td><td class="num">${nb ? '<span class="mute">n/a</span>' : fmt(b.perGame)}</td><td class="num ${r1(b.fpg) > r1(a.fpg) ? 'up' : ''}">${fmt(b.fpg)}</td></tr>`; }).join('')}
  <tr><td><b>FP per game</b></td><td></td><td></td><td class="num"><b>${f1(tot(ba))}</b></td><td></td><td class="num"><b>${f1(tot(bb))}</b></td></tr></tbody></table></div>
  ${miss.length ? `<p class="mute" style="margin-top:8px">${miss.join(' ')}</p>` : ''}</section>`;
}
export async function drawTrend() {
  const el = $('#trend'); if (!el) return;
  const [A, B2] = cmpPair();
  const [da, db] = await Promise.all([loadDetail(A.p.id), loadDetail(B2.p.id)]);
  if (!el.isConnected) return;
  // Games up to the ranking run only, so the last point is the same window
  // the FP/G figures use.
  const N = rollN();
  const roll = (d) => { const g = (d?.log || []).filter((z) => !z.dnp && z.type === 'regular' && (!St.runDay || z.date <= St.runDay)), f = g.map((z) => lineFP(z, St.prof)); return g.map((z, i) => ({ d: z.date, v: avg(f.slice(Number.isFinite(N) ? Math.max(0, i - N + 1) : 0, i + 1), (q) => q), fp: f[i], min: z.minutes, opp: z.opp, home: z.home })); };
  const sa = roll(da), sb = roll(db);
  const dates = [...sa, ...sb].map((z) => z.d).sort();
  if (!dates.length) { el.innerHTML = '<p class="mute">No games yet this season.</p>'; return; }
  const t0 = Date.parse(dates[0]), t1 = Math.max(Date.parse(dates.at(-1)), t0 + 864e5);
  let first = true;
  obs(el, () => {
    el.classList.toggle('draw', first); first = false;
    const W = el.clientWidth, H = el.clientHeight, all = [...sa, ...sb].map((z) => z.v);
    const mn = Math.floor(Math.min(...all) / 5) * 5, mx = Math.ceil(Math.max(...all) / 5) * 5 || 5, L = 36, Rr = 12, T = 28, Bm = 24;
    const x = (d) => L + ((Date.parse(d) - t0) / (t1 - t0)) * (W - L - Rr), y = (v) => T + (1 - (v - mn) / (mx - mn || 1)) * (H - T - Bm);
    const ticks = [mn, (mn + mx) / 2, mx];
    const line = (s, c, w) => s.length ? `<polyline pathLength="1" points="${s.map((z) => `${x(z.d).toFixed(1)},${y(z.v).toFixed(1)}`).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(s.at(-1).d)}" cy="${y(s.at(-1).v)}" r="3" fill="${c}"/>` : '';
    // A pill with each line's latest average at its end: the higher line's
    // above its point, the other's below, kept inside the chart.
    const ends = [[sa, 'pa'], [sb, 'pb']].filter(([s]) => s.length).map(([s, k]) => ({ k, x: x(s.at(-1).d), y: y(s.at(-1).v), t: f1(s.at(-1).v) }));
    ends.forEach((e, i) => (e.up = ends.every((o, j) => e.y < o.y || (e.y === o.y && i <= j))));
    const pill = (e) => { const w = e.t.length * 7.4 + 14, h = 20, px = Math.min(W - w - 1, Math.max(L, e.x - w / 2)), py = e.up ? Math.max(1, e.y - h - 8) : Math.min(H - Bm - h, e.y + 8); return `<g class="cpill ${e.k}"><rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="6"/><text x="${(px + w / 2).toFixed(1)}" y="${(py + 14).toFixed(1)}" text-anchor="middle" font-size="11.5">${e.t}</text></g>`; };
    const months = [];
    for (let d = new Date(t0); d.getTime() <= t1; d.setUTCMonth(d.getUTCMonth() + 1, 1)) months.push(new Date(d));
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Rolling fantasy points">${ticks.map((t) => `<line x1="${L}" x2="${W - Rr}" y1="${y(t)}" y2="${y(t)}" stroke="#1c1c1f"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="#8b8b93">${fmt(t)}</text>`).join('')}
    ${months.map((m, i) => { const iso = m.toISOString().slice(0, 10); return `<text x="${i ? x(iso) : L}" y="${H - 6}" font-size="11" fill="#8b8b93" text-anchor="${i ? 'middle' : 'start'}">${MON[m.getUTCMonth()]}</text>`; }).join('')}${line(sb, '#71717a', 1.5)}${line(sa, '#4c8df6', 2)}${ends.map(pill).join('')}</svg>`;
    // Crosshair: every game date of either player. Each player's average as
    // of that date; his own game that night (opponent, FP, minutes) if he played.
    const at = (s, d) => { let r = null; for (const z of s) { if (z.d > d) break; r = z; } return r; };
    const who = (s, name, c, d) => { const z = at(s, d); if (!z) return { row: `<div><i style="background:${c}"></i>${esc(name)} <span class="mute">no games yet</span></div>`, dot: null }; const g = z.d === d ? `${gameTxt(z)} · <b>${fmt(z.fp)}</b> FP · ${Math.round(z.min)} min` : '<span class="mute">no game</span>'; return { row: `<div><i style="background:${c}"></i>${esc(name)} <b>${f1(z.v)}</b> avg<br><small>${g}</small></div>`, dot: { y: y(z.v), c } }; };
    crosshair(el, [...new Set(dates)].map((d) => { const a = who(sa, A.p.name, '#4c8df6', d), b = who(sb, B2.p.name, '#71717a', d); return { x: x(d), dots: [a.dot, b.dot].filter(Boolean), html: `<header>${dlabel(d)}</header>${a.row}${b.row}` }; }), T, Bm);
  });
}
function bindCmp() {
  const [A, B2] = cmpPair();
  const set = (i) => (v) => { const c = [A?.p.id, B2?.p.id]; c[i] = cmpId(v); St.cmp = c; store.set('sl-cmp', St.cmp); route(true); };
  bindDD('ca', set(0)); bindDD('cb', set(1));
  bindExport(St.view, cmpExport);
  St.view.querySelectorAll('#cmpwin #win button').forEach((w) => (w.onclick = () => { St.F.win = w.dataset.v; saveF(); route(true); }));
}
export function compare() {
  const [A, B2] = cmpPair(), hist = !!(A?.legend || B2?.legend);
  St.view.innerHTML = `<div class="cph"><h1>Player comparison</h1><div class="row" id="cmpwin">${hist ? '<span class="mute cwn">Whole seasons, bonuses left out</span>' : winSeg()}</div><span class="fsp"></span>${exportBar(true)}</div>${hero()}${h2hCard()}${A && B2 ? `<div class="cg3${hist ? ' c2' : ''}">${hist ? '' : cmpTrendCard(A, B2)}${radarCard(A, B2)}${effCard(A, B2)}</div>${hist ? splitCard(A, B2, false) : ''}` : ''}`;
  bindCmp(); if (!hist) drawTrend(); fillEff();
}
