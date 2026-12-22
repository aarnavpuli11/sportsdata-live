// Moved out of app/board/ui.mjs: All-time page (historical seasons under your scoring).
import { cmpPair } from './ui-compare.mjs';
import { St } from './ui-state.mjs';
import { benchContext, posGroup } from '../../lib/benchmarks.mjs';
import { fpg } from '../../lib/scoring.mjs';
import { $, abbr, avatar, bigShot, esc, f1, initials, r1, sd, store, tipText } from './ui-kit.mjs';
import { LEGENDS, noBonus } from '../../lib/history.mjs';
import { HF, XICON, bindDD, bindPreset, dd, dic, download, legendRow, pctH, presetSelect, route, rowP, saveHF, scoreName, splitHTML, toCSV } from './ui.mjs';

// A row for the All-time table: a historical season (lib/history.mjs) or,
// with "Include 2026-27 players" on, an active player's season so far.
// Bonuses are left out for every row: historical seasons have no game logs.
const PGK = ['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'tpm', 'fgm', 'fga', 'ftm', 'fta', 'tpa', 'oreb', 'dreb', 'pf'];
function activeRow(x, pnb) {
  const s = x.wins.Season, gp = s.gp;
  return { kind: 'a', id: x.p.id, x, name: x.p.name, season: St.B.season, team: x.p.team, pos: posGroup(x.p.pos) ?? '', gp, pg: Object.fromEntries(PGK.map((k) => [k, s[k] / gp])), sums: s, fpg: fpg(s, pnb), miss: [] };
}
const HS = {
  rk: { dir: 'asc', f: (r) => -r.fpg }, team: { dir: 'asc', s: true, f: (r) => r.team },
  fpg: { dir: 'desc', f: (r) => r.fpg }, name: { dir: 'asc', s: true, f: (r) => r.name }, season: { dir: 'desc', s: true, f: (r) => r.season },
  pos: { dir: 'asc', s: true, f: (r) => r.pos }, gp: { dir: 'desc', f: (r) => r.gp }, vpos: { dir: 'desc', f: (r) => r.vpos },
  fgp: { dir: 'desc', f: (r) => (r.pg.fga ? r.pg.fgm / r.pg.fga : null) }, ftp: { dir: 'desc', f: (r) => (r.pg.fta ? r.pg.ftm / r.pg.fta : null) },
  ...Object.fromEntries(['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'tpm'].map((k) => [k, { dir: k === 'tov' ? 'asc' : 'desc', f: (r) => r.pg[k] }])),
};
const hDir = () => (HF.dir === 'asc' || HF.dir === 'desc' ? HF.dir : HS[HF.sort]?.dir ?? 'desc');
const thH = (k, l, c = '', t = '') => { const on = HF.sort === k, dir = hDir(); return `<th class="sort ${c} ${on ? 'on ' + dir : ''}" data-hsort="${k}" tabindex="0" aria-sort="${on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}"${t}>${l}</th>`; };
const pg1 = (v) => (v == null ? '<span class="mute">n/a</span>' : f1(v));
// Era filter: by the year a season started.
const ERAS = [['', 'All eras'], ['60', '1960s–70s'], ['80', '1980s–90s'], ['00', '2000s–10s'], ['20', '2020s']];
const GROUP_NAME = { G: 'guards', F: 'forwards', C: 'centers' };
const eraOf = (season) => { const y = +String(season).slice(0, 4); return y < 1980 ? '60' : y < 2000 ? '80' : y < 2020 ? '00' : '20'; };
export const dlIcon = () => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${XICON.csv}</svg>`;
// Top 3 by FP/G of the rows shown: watermark place, cut-out photo, the season.
function podium(top) {
  if (!top.length) return '';
  return `<div class="hpod">${top.map((r, i) => {
    const p = rowP(r), cur = r.kind === 'a', [first, ...rest] = r.name.split(' ');
    const img = bigShot(p);
    const attr = cur ? `data-open="${r.id}" aria-label="${esc(r.name)}, ${i + 1}: open profile"` : `data-hpod="${esc(r.id)}" aria-label="${esc(r.name)} ${esc(r.season)}, ${i + 1}: show the stat breakdown"`;
    return `<button type="button" class="hpc" ${attr}${tipText(`#${i + 1} by FP/G among the seasons shown: ${f1(r.fpg)} FP/G with your ${scoreName()} scoring (bonuses left out: old seasons have no game logs). ${cur ? 'Click to open his profile.' : 'Click for the stat-by-stat breakdown.'}`)}><span class="hpn" aria-hidden="true">${i + 1}</span><span class="hpp"><span class="ini">${esc(initials(r.name))}</span>${img}</span><span class="hpi"><span class="hpnm"><span>${esc(first)}</span>${rest.length ? `<span>${esc(rest.join(' '))}</span>` : ''}${cur ? `<span class="hnow"${tipText(`${St.B.season} season so far: ${r.gp} games played.`)}>NOW</span>` : ''}</span><span class="hpsub num">${esc(r.season.replace('-', '–'))}<i aria-hidden="true">|</i>${esc(r.team)}</span><span class="hpv"><b class="num">${f1(r.fpg)}</b> FP/G</span><span class="podMeter" aria-hidden="true"><i style="width:${100*Math.max(0,r.fpg)/Math.max(1,top[0].fpg)}%"></i></span></span></button>`;
  }).join('')}</div>`;
}
export function legends() {
  const pnb = noBonus(St.prof), q = ($('#gsearch').value || '').trim().toLowerCase();
  // 2026-27 positional averages, bonuses off so they match historical rows.
  const posNB = benchContext(St.R.map((x) => ({ pos: x.p.pos, gp: x.inp.gp, mpg: x.inp.mpg, season: x.wins.Season })), pnb).pos;
  let rows = LEGENDS.map((L) => legendRow(L, pnb));
  if (HF.active) rows.push(...St.R.filter((x) => x.n.eligible && x.wins.Season?.gp).map((x) => activeRow(x, pnb)));
  rows = rows.filter((r) => (!HF.grp || r.pos === HF.grp) && (!HF.era || eraOf(r.season) === HF.era) && (!q || r.name.toLowerCase().includes(q) || r.team.toLowerCase() === q));
  for (const r of rows) r.vpos = posNB[r.pos] ? r.fpg - posNB[r.pos].fpg : null;
  const S = HS[HF.sort] ?? HS.fpg, k = hDir() === 'asc' ? 1 : -1;
  rows.sort((a, b) => { const va = S.f(a), vb = S.f(b), na = va == null, nb = vb == null; if (na !== nb) return na ? 1 : -1; return k * (na ? 0 : S.s ? String(va).localeCompare(String(vb)) : va - vb) || b.fpg - a.fpg; });
  const byFpg = [...rows].sort((a, b) => b.fpg - a.fpg), place = new Map(byFpg.map((r, i) => [r, i + 1]));
  const nh = LEGENDS.length, cs = St.B.season.slice(2);
  St.view.innerHTML = `<div class="ph"><div><h1>All-time seasons</h1><p>${nh} notable regular seasons scored with ${esc(scoreName())} points, per game. Change your scoring and every figure here recalculates from the full box score.</p></div>
  <div class="row">${presetSelect()}<a class="btn" href="#scoring">Edit points</a></div></div>
  ${podium(byFpg.slice(0, 3))}
  <div class="hbar"><div class="seg" id="hgrp"${tipText('Filter by primary position: guards, forwards or centers.')}>${[['', 'All'], ['G', 'Guards'], ['F', 'Forwards'], ['C', 'Centers']].map(([v, l]) => `<button data-v="${v}" class="${HF.grp === v ? 'on' : ''}" aria-pressed="${HF.grp === v}">${l}</button>`).join('')}</div>
  <span class="hvr" aria-hidden="true"></span>
  <span class="hera"${tipText('Filter by the decade each season started in.')}><span class="hl">Era:</span>${dd('hera', { label: 'Era', value: HF.era, opts: ERAS.map(([v, text]) => ({ v, text })) })}</span>
  <label class="tog"${tipText(`Adds every ranked ${St.B.season} player's season so far.`)}><input type="checkbox" id="hact" ${HF.active ? 'checked' : ''}>Include current season</label>
  <span class="fsp"></span><span class="mute hcount"${tipText('Seasons matching the filters and the search box.')}>${rows.length} season${rows.length === 1 ? '' : 's'}</span>
  <button type="button" class="btn hdl" id="hcsv"${tipText('Download the table as shown (these rows, this order, your scoring) as a spreadsheet file.')}>${dlIcon()}Download (CSV)</button></div>
  <div class="tw seasonTable" tabindex="0" role="region" aria-label="All-time season statistics"><table class="ht"><thead><tr>${thH('rk', '#', 'num', tipText('Place by FP/G among the rows shown.'))}${thH('name', 'Player')}${thH('season', 'Season')}${thH('team', 'Team', 'hm')}${thH('pos', 'Pos', 'hm', abbr('Pos'))}${thH('gp', 'GP', 'num hm', abbr('GP'))}${thH('min', 'MIN', 'num hm', abbr('MIN'))}${thH('pts', 'PTS', 'num', abbr('PTS'))}${thH('reb', 'REB', 'num', abbr('REB'))}${thH('ast', 'AST', 'num', abbr('AST'))}${thH('stl', 'STL', 'num hm', abbr('STL'))}${thH('blk', 'BLK', 'num hm', abbr('BLK'))}${thH('tov', 'TOV', 'num hm', abbr('TOV'))}${thH('tpm', '3PM', 'num hm', abbr('3PM'))}${thH('fgp', 'FG%', 'num hm', abbr('FG%'))}${thH('ftp', 'FT%', 'num hm', abbr('FT%'))}${thH('fpg', 'FP/G', 'num', tipText('Fantasy points per game with your scoring, bonuses left out (historical seasons have no game logs). Tap a row for the stat-by-stat breakdown.'))}${thH('vpos', `vs ${esc(cs)} pos. avg`, 'num hm', tipText(`FP/G minus the ${St.B.season} average of ranked players at the same position, bonuses left out on both sides.`))}</tr></thead><tbody>
  ${rows.map((r) => { const P = r.pg, cur = r.kind === 'a', v = r.vpos == null ? null : r1(r.vpos);
    return `<tr class="${cur ? 'p cur' : 'hrow'}" ${cur ? `data-pid="${r.id}"` : `data-hid="${r.id}"`} tabindex="0"><td class="num rk0">${place.get(r)}</td><td><div class="pl">${avatar(rowP(r), 28)}<span class="nm">${esc(r.name)}</span></div></td><td class="num">${esc(r.season)}</td><td class="hm">${esc(r.team)}</td><td class="hm">${esc(r.pos)}</td><td class="num hm">${r.gp}</td><td class="num hm">${pg1(P.min)}</td><td class="num">${pg1(P.pts)}</td><td class="num">${pg1(P.reb)}</td><td class="num">${pg1(P.ast)}</td><td class="num hm">${pg1(P.stl)}</td><td class="num hm">${pg1(P.blk)}</td><td class="num hm">${pg1(P.tov)}</td><td class="num hm">${pg1(P.tpm)}</td><td class="num hm">${pctH(P.fgm, P.fga)}</td><td class="num hm">${pctH(P.ftm, P.fta)}</td><td class="num hfp"><b>${f1(r.fpg)}</b></td><td class="num hm">${v == null ? '<span class="mute">–</span>' : `<span class="dbg ${v >= 0 ? 'up' : 'dn'}"${tipText(`${f1(r.fpg)} FP/G vs ${f1(posNB[r.pos].fpg)}, the ${St.B.season} average for ranked ${GROUP_NAME[r.pos] ?? r.pos} (bonuses left out).`)}>${sd(r.vpos)}</span>`}</td></tr>${cur ? '' : `<tr class="bk" hidden data-hbk="${r.id}"><td colspan="18"><div class="seasonDetail"><div class="seasonActions"><strong>${esc(r.name)} · ${esc(r.season)}</strong><a class="btn sm" href="#season-${r.id}">Open full profile ${dic("arrow",14)}</a><a class="btn sm" href="#compare" data-hcmp="${r.id}">Compare players</a></div>${splitHTML(r, pnb)}</div></td></tr>`}`; }).join('')}</tbody></table>${rows.length ? '' : '<div class="empty">No seasons match these filters.</div>'}</div>
  <p class="mute seasonNote">Per-game regular-season averages as published by Basketball-Reference. Stats the NBA had not started tracking count as 0 (3-pointers from 1979-80; steals, blocks and offensive rebounds from 1973-74; turnovers from 1977-78); tap an older season to see which. Bonuses, starts, team wins, ejections and flagrant fouls need game logs, so they are left out for every row, active players included, to keep the comparison fair.</p>`;
  const re = () => { saveHF(); route(true); };
  St.view.querySelectorAll('#hgrp button').forEach((b) => (b.onclick = () => { HF.grp = b.dataset.v; re(); }));
  bindDD('hera', (v) => { HF.era = v; re(); });
  $('#hact').onchange = (e) => { HF.active = e.target.checked; re(); };
  // The table as shown: these rows, this order, these figures.
  $('#hcsv').onclick = () => {
    const pc = (m, a) => (a ? r1((m / a) * 100) : ''), n1 = (x) => (x == null ? '' : r1(x));
    const out = [['#', 'Player', 'Season', 'Team', 'Pos', 'GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', '3PM', 'FG%', 'FT%', 'FP/G', `vs ${St.B.season} pos avg`, 'Scoring'],
      ...rows.map((r) => [place.get(r), r.name, r.season, r.team, r.pos, r.gp, ...['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'tpm'].map((s) => n1(r.pg[s])), pc(r.pg.fgm, r.pg.fga), pc(r.pg.ftm, r.pg.fta), r1(r.fpg), n1(r.vpos), `${scoreName()}, bonuses left out`])];
    download('sportsdata-all-time-seasons.csv', new Blob([toCSV(out)], { type: 'text/csv;charset=utf-8' }));
  };
  St.view.querySelectorAll('th[data-hsort]').forEach((t) => {
    const go = () => { const key = t.dataset.hsort; HF.dir = HF.sort === key ? (hDir() === 'asc' ? 'desc' : 'asc') : null; HF.sort = key; re(); St.view.querySelector(`th[data-hsort="${key}"]`)?.focus(); };
    t.onclick = go; t.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  });
  const flip = (r, open) => { const b = St.view.querySelector(`[data-hbk="${r.dataset.hid}"]`); b.hidden = open == null ? !b.hidden : !open; r.setAttribute('aria-expanded', String(!b.hidden)); };
  St.view.querySelectorAll('tr[data-hid]').forEach((r) => {
    r.setAttribute('aria-expanded', 'false');
    r.onclick = () => flip(r); r.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(r); } };
  });
  // A historical podium card opens its row's breakdown and scrolls to it.
  St.view.querySelectorAll('[data-hpod]').forEach((b) => (b.onclick = () => { const r = St.view.querySelector(`tr[data-hid="${b.dataset.hpod}"]`); if (!r) return; flip(r, true); r.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); r.focus({ preventScroll: true }); }));
  St.view.querySelectorAll('[data-hcmp]').forEach((a) => (a.onclick = () => { const [, b] = cmpPair(); St.cmp = ['h:' + a.dataset.hcmp, b && !b.legend ? b.p.id : null]; store.set('sl-cmp', St.cmp); }));
  bindPreset();
}
