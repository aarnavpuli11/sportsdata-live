// Moved out of app/board/ui.mjs: player drawer and full player page (shot map, splits, logs).
import { St } from './ui-state.mjs';
import { $, HEADSHOTS, MON, abbr, abbrG, avg, confChip, confOf, d1, dlabel, esc, f1, fmt, headLink, initials, itemSrc, logo, shot, srcLine, tipText } from './ui-kit.mjs';
import { fpg, lineBreakdown, lineFP, mpg } from '../../lib/scoring.mjs';
import { TAG_LABEL, statusLabel } from '../../lib/ranking.mjs';
import { ITEM_KIND } from '../../lib/news-items.mjs';
import { noBonus } from '../../lib/history.mjs';
import { ZONES, zoneOf } from '../../lib/shots.mjs';
import { registerCourt } from './court.mjs';
import { GROUP, WINS, ZONE_TIP, ageOn, availLine, benchTiles, bindDD, bindExport, bumpView, calm, crosshair, dchip, dd, dic, exportBar, favBtn, gameTxt, glideEnd, glidePill, glideStart, legendRow, lineupCard, loadDetail, obs, ord, pctH, playerExport, profileHTML, riskChip, rowP, scoreName, sharpen, splitHTML, stchip, tip, winTip } from './ui.mjs';

// Pieces shared by the drawer and the full player page.
const whyHTML = (x) => { const n = x.n; return `<ul class="why">${x.factors.length ? x.factors.map((f) => `<li>${esc(f)}</li>`).join('') : `<li>${x.o ? `No change since ${St.F.since === 'd7' ? '7 days' : '24 hours'} ago.` : 'No earlier ranking to compare with yet.'}</li>`}</ul><p class="mute">Value ${f1(n.value)} = projected ${f1(n.proj)} FP/G × ${(1 + n.adj).toFixed(2)} news × ${(n.avail * 100).toFixed(0)}% availability (${n.E.toFixed(1)} of ${n.G} games expected missed${x.st.status === 'Out' && x.st.return_date && !x.st.return_confirmed ? ', from an unconfirmed return estimate' : ''}). Past-season weight ${(n.wp * 100).toFixed(0)}%.</p>`; };
const winGrid = (x) => `<div class="win">${WINS.map((w) => `<div${winTip(x, w)}><small>${w}</small><b>${x.wins[w]?.gp ? f1(x.W[w]) : '–'}</b><small>${w === 'Season' ? '' : d1(x.W[w], x.W.Season) + ' · '}${f1(x.M[w])} min</small></div>`).join('')}</div>`;
const lineBk = (g) => lineBreakdown(g, St.prof).map((b) => b.k === 'dd' || b.k === 'td' || b.k === 'p40' || b.k === 'p50' ? `${b.label} +${fmt(b.points)}` : `${b.label} ${b.value} × ${fmt(b.points)} = ${fmt(b.fp)}`).join(' · ') || 'No scoring stats counted.';
// Game log, newest first; a tap on a game opens how its fantasy points add up.
// res: add the Result column (W/L and score) and TS% (player page).
function logTable(log, res = false) {
  const gs = log.slice().reverse(), span = res ? 15 : 13;
  if (!gs.length) return '<p class="mute">No games this season.</p>';
  return `<div class="tw"><table class="gl"><thead><tr><th>Date</th><th>Opp</th>${res ? '<th>Result</th>' : ''}<th class="num"${tip('minGame')}>MIN</th><th class="num"${tip('pts')}>PTS</th><th class="num"${tip('reb')}>REB</th><th class="num"${tip('ast')}>AST</th><th class="num"${tip('stl')}>STL</th><th class="num"${tip('blk')}>BLK</th><th class="num"${tip('tov')}>TOV</th><th class="num"${tip('fg')}>FG</th><th class="num"${tip('tp')}>3P</th><th class="num"${tip('ft')}>FT</th>${res ? '<th class="num">TS%</th>' : ''}<th class="num"${tip('fp')}>FP</th></tr></thead><tbody>
  ${gs.map((g, i) => { const opp = `${g.home ? 'vs' : '@'} ${esc(g.opp)}${g.type !== 'regular' ? ' <span class="bd role">' + (g.type === 'playoffs' ? 'Playoffs' : 'Play-in') + '</span>' : ''}`;
    const rc = res ? `<td>${resultTxt(g)}</td>` : '';
    return g.dnp ? `<tr class="dnp"><td>${dlabel(g.date)}</td><td>${opp}</td>${rc}<td colspan="${span - (res ? 3 : 2)}">Did not play${g.dnpReason ? ' (' + esc(g.dnpReason.replace(/_/g, ' ').toLowerCase()) + ')' : ''}</td></tr>`
      : `<tr class="p" data-gi="${i}"><td>${dlabel(g.date)}${g.rest === 0 ? ' <span class="bd role">B2B</span>' : ''}</td><td>${opp}</td>${rc}<td class="num">${Math.round(g.minutes)}</td><td class="num">${g.pts}</td><td class="num">${g.reb}</td><td class="num">${g.ast}</td><td class="num">${g.stl}</td><td class="num">${g.blk}</td><td class="num">${g.tov}</td><td class="num">${g.fgm}-${g.fga}</td><td class="num">${g.tpm}-${g.tpa}</td><td class="num">${g.ftm}-${g.fta}</td>${res ? `<td class="num">${pf1(tsOf(lineSums([g])))}</td>` : ''}<td class="num"><b>${fmt(lineFP(g, St.prof))}</b></td></tr><tr class="bk" hidden data-bk="${i}"><td colspan="${span}">${esc(lineBk(g))}</td></tr>`; }).join('')}</tbody></table></div><p class="mute">Tap a game to see how its fantasy points add up.</p>`;
}
const pastHTML = (x, d) => (d.past.length ? `<div class="tw"><table class="gl"><thead><tr><th>Season</th><th class="num">GP</th><th class="num">MPG</th><th class="num">FP/G (your scoring)</th></tr></thead><tbody>${d.past.map((s) => `<tr><td>${esc(s.season)}</td><td class="num">${s.gp}</td><td class="num">${f1(mpg(s))}</td><td class="num">${f1(fpg(s, St.prof))}</td></tr>`).join('')}</tbody></table></div><p class="mute">${x.inp.r_default ? `No past seasons to judge durability, so the projection assumes the typical starter's ${(x.inp.r * 100).toFixed(0)}% missed games.` : `Missed ${(x.inp.r * 100).toFixed(0)}% of team games over the last 3 seasons.`}</p>` : `<p class="mute">Rookie: no past seasons, so the projection uses this season only and assumes the typical starter's ${(x.inp.r * 100).toFixed(0)}% missed games.</p>`);
function newsHTML(x) {
  const p = x.p, s = St.B.src?.[p.id], posts = (St.B.news ?? []).filter((n) => n[0] === p.id).slice(0, 5), tags = x.n.tags.map((t) => TAG_LABEL[t]);
  const out = [];
  if (x.st.status !== 'Healthy') out.push(`<div class="nt t1"><div>${s ? confChip(confOf(s[0], s[1])) + ' ' : ''}${esc(statusLabel(x.st))}${s ? srcLine(...s) : ''}</div></div>`);
  if (tags.length) out.push(`<div class="nt t2">${esc(tags.join(', '))}</div>`);
  for (const [, source, tier, status, ret, cap, tg, url, at, conf] of posts) out.push(`<div class="nt"><div>${confChip(confOf(source, tier))} ${[status ? esc(statusLabel({ status, return_date: ret, return_confirmed: !!conf, cap })) : '', ...tg.map((t) => esc(TAG_LABEL[t] ?? t))].filter(Boolean).join(' · ')}${srcLine(source, tier, url, at)}</div></div>`);
  // Trade talk, early signals and stories: labelled, linked, display only.
  for (const i of St.ITEMS.filter((i) => i.pid === p.id).slice(0, 6)) out.push(`<div class="nt ni2"><div>${confChip(i.conf)} <span class="nk">${esc(ITEM_KIND[i.kind] ?? '')}</span> ${headLink(i)}${itemSrc(i)}</div></div>`);
  return out.join('') || '<p class="mute">No recent notes.</p>';
}
function drawBars(x, d, el = $('#bars')) {
  if (!el || !d) return;
  const gs = d.log.filter((g) => !g.dnp && g.type === 'regular').slice(-15), avgS = x.W.Season;
  if (!gs.length) { el.innerHTML = '<p class="mute">No games yet.</p>'; return; }
  obs(el, () => {
    const W = el.clientWidth, H = el.clientHeight, pad = 28, bw = (W - pad * 2) / Math.max(1, gs.length), fps = gs.map((g) => lineFP(g, St.prof));
    const mx = Math.max(...fps, avgS, 1) * 1.12, mn = Math.min(0, ...fps), y = (v) => H - 22 - ((v - mn) / (mx - mn)) * (H - 44), z = y(0);
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Fantasy points per game, last ${gs.length} games. Focus the chart and use the arrow keys to read each game.">${fps.map((v, i) => `<rect data-i="${i}" x="${pad + bw * i + 2}" y="${Math.min(y(v), z)}" width="${Math.max(2, bw - 4)}" height="${Math.max(1, Math.abs(z - y(v)))}" rx="2" fill="${v >= avgS ? '#4c8df6' : '#3f3f46'}"/>`).join('')}
        <line x1="${pad}" x2="${W - pad}" y1="${y(avgS)}" y2="${y(avgS)}" stroke="#a1a1aa" stroke-dasharray="4 4" opacity=".6"/><text x="${W - pad}" y="${y(avgS) - 8}" text-anchor="end" fill="#a1a1aa" font-size="11" style="paint-order:stroke;stroke:#09090b;stroke-width:4px">season avg ${f1(avgS)}</text>
    <polyline points="${gs.map((g, i) => `${pad + bw * i + bw / 2},${H - 22 - (g.minutes / 48) * (H - 44)}`).join(' ')}" fill="none" stroke="#d9a53f" stroke-width="1.5" stroke-linejoin="round"/>${W >= 520 ? gs.map((g, i) => (i % 2 ? '' : `<text x="${pad + bw * i + bw / 2}" y="${H - 5}" text-anchor="middle" fill="#8b8b93" font-size="11">${dlabel(g.date)}</text>`)).join('') : ''}</svg>`;
    crosshair(el, gs.map((g, i) => ({
      x: pad + bw * i + bw / 2,
      dots: [{ y: y(fps[i]), c: '#ededef' }, { y: H - 22 - (g.minutes / 48) * (H - 44), c: '#d9a53f' }],
      html: `<header>${dlabel(g.date)} · ${gameTxt(g)}${g.rest === 0 ? ' <em class="b2b b2">B2B</em>' : ''}</header><div>FP <b>${fmt(fps[i])}</b> <small class="${fps[i] >= avgS ? 'up' : 'dn'}">${d1(fps[i], avgS)} vs avg</small></div><div>MIN <b>${Math.round(g.minutes)}</b></div>`,
    })), 8, 22);
  });
}
function bindLog(root) {
  root.querySelectorAll('tr[data-gi]').forEach((r) => (r.onclick = (e) => { e.stopPropagation(); const b = root.querySelector(`[data-bk="${r.dataset.gi}"]`); b.hidden = !b.hidden; }));
}
// A hero banner, section tabs, then a two-column dashboard of cards. Season
// figures come from the game log of the season picked in the hero (regular
// season only); until the log arrives the hero shows the board's numbers.
// Rank, value, news and the rolling windows are always the current season.
// The same view fills the drawer (one column, its own state): PG points at the
// view being drawn, so ids and choices never mix between the two.
const newView = (pre) => ({ pre, id: null, tab: 'overview', season: '', met: 'pts', split: 'sit', pctl: 'all', shots: 'season', ros: [] });
export const PAGE = newView('p'), DRW = newView('d');
const PTABS = [['overview', 'Overview'], ['log', 'Game Log'], ['adv', 'Advanced'], ['shoot', 'Shooting'], ['splits', 'Splits']];
// Season sums from game lines, in the board's COLS names (min, not minutes).
const SUM_K = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf'];
function lineSums(gs) {
  const t = { gp: gs.length, min: 0 };
  for (const k of SUM_K) t[k] = 0;
  for (const g of gs) { t.min += g.minutes || 0; for (const k of SUM_K) t[k] += g[k] || 0; }
  return t;
}
export const perG = (S, k) => (S?.gp ? S[k] / S.gp : null);
const shareOf = (m, a) => (a ? (100 * m) / a : null);
export const tsOf = (S) => (S && S.fga + S.fta ? (100 * S.pts) / (2 * (S.fga + 0.44 * S.fta)) : null);
export const efgOf = (S) => (S?.fga ? (100 * (S.fgm + 0.5 * S.tpm)) / S.fga : null);
const tovPOf = (S) => (S && S.fga + 0.44 * S.fta + S.tov ? (100 * S.tov) / (S.fga + 0.44 * S.fta + S.tov) : null);
const pf1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1));
export const pp1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1) + '%');
const resultTxt = (g) => (g.ts == null || g.os == null ? '<span class="mute">–</span>' : `<span class="res ${g.ts > g.os ? 'w' : 'l'}">${g.ts > g.os ? 'W' : 'L'}</span> <span class="num">${g.ts}–${g.os}</span>`);
const won = (g) => g.ts != null && g.os != null && g.ts > g.os;
// Played regular-season games of the season shown.
const pgPlayed = (d) => (d?.log || []).filter((g) => !g.dnp && g.type === 'regular');
const isCur = (d) => !d || d.season === d.cur;
const wait = (d) => `<p class="mute">${d === null ? 'Unavailable right now. Try again in a few minutes.' : 'Loading games…'}</p>`;
const heightTxt = (h) => (h ? String(h).replace(/' ?(\d+)"?$/, '′ $1″') : null);
function jerseyData(p,season) {
  const details = { name:p.name, number:String(p.num ?? ''), team:p.team || '', teamId:String(p.teamId || ''), season };
  return 'data-jersey="'+esc(JSON.stringify(details))+'"';
}
function playerName(name) {
  const [first,...rest] = name.split(' ');
  return '<span class="jerseyName">'+esc(first)+(rest.length?' <br>'+esc(rest.join(' ')):'')+'</span>';
}
export function historicalProfile(L) {
  const r=legendRow(L,noBonus(St.prof)), p={...rowP(r),team:L.team,teamId:[...St.TEAMS.values()].find(t=>t.tri===L.team)?.id,num:L.num};
  const stats=[['PPG',pf1(L.pg.pts)],['RPG',pf1(L.pg.reb)],['APG',pf1(L.pg.ast)],['FG%',pctH(L.pg.fgm,L.pg.fga)],['MPG',pf1(L.pg.min)],['FP/G',pf1(r.fpg)]];
  St.view.innerHTML='<a class="btn sm ppback" href="#legends">← All-time seasons</a><div class="pp" id="pp">'+
    '<section class="pph jerseyHero"><div class="pphbg"></div><div class="pphimg" '+jerseyData(p,L.season)+'></div>'+
    '<div class="pphtx"><p class="ppl">NBA player profile</p><h1>'+playerName(L.name)+'</h1></div>'+
    '<div class="pphin"><p class="ppteam">'+esc(L.team)+' · '+esc(L.pos)+'</p><p class="ppmeta">'+esc(L.season)+' · '+L.gp+' games</p></div>'+
    '<dl class="ppstat">'+stats.map(([k,v])=>'<div><dd class="num">'+v+'</dd><dt>'+k+'</dt></div>').join('')+'</dl></section>'+
    pcard('Season breakdown',L.season+' · Regular season · Historical scoring excludes game bonuses',splitHTML(r,noBonus(St.prof)))+'</div>';
}
function pageHead(x, d) {
  const p = x.p, t = St.TEAMS.get(p.teamId), b = d?.bio, played = pgPlayed(d);
  const S = d ? lineSums(played) : x.wins.Season, fpS = d ? (played.length ? avg(played, (g) => lineFP(g, St.prof)) : null) : x.wins.Season?.gp ? x.W.Season : null;
  const age = b?.born ? ageOn(b.born, St.TODAY) : null;
  const meta = [p.num ? `No. ${esc(p.num)}` : '', p.pos.length ? esc(p.pos.join(' / ')) : '', age != null ? `Age ${age}` : '', b?.height ? `Height ${esc(heightTxt(b.height))}` : ''].filter(Boolean);
  const stats = [['PPG', pf1(perG(S, 'pts'))], ['RPG', pf1(perG(S, 'reb'))], ['APG', pf1(perG(S, 'ast'))], ['FG%', pp1(shareOf(S?.fgm, S?.fga))], ['TS%', pp1(tsOf(S))], ['FP/G', pf1(fpS)]];
  const seasons = d?.seasons ?? [St.B.season];
  const pick = dd(`${St.PG.pre}season`, { label: 'Season', value: d?.season ?? St.B.season, cls: 'r', opts: seasons.map((s) => ({ v: s, text: `${s} Regular Season` })) });
  const jersey = St.PG === PAGE;
  const detail = (m) => '<span>'+m+'</span>';
  const facts = jersey && meta.length === 4
    ? [meta.slice(0,2), meta.slice(2)].map(pair => '<span class="factPair">'+pair.map(detail).join('')+'</span>').join('')
    : meta.map(detail).join('');
  const fallback = `<span class="pphn" aria-hidden="true">${esc(initials(p.name))}</span>`;
  const img = jersey ? '' : HEADSHOTS && p.photo !== false
    ? `<img class="pphi" src="${shot(p)}" data-hi="${shot(p, true)}" alt="" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">${fallback}`
    : fallback;
  return `<section class="pph${jersey ? ' jerseyHero' : ''}" aria-label="${esc(p.name)}">
  <div class="pphbg" aria-hidden="true">${t ? logo(t.id, 320) : ''}</div>
  <div class="pphimg" ${jersey ? jerseyData(p,d?.season || St.B.season) : 'aria-hidden="true"'}>${img}</div>
  <div class="pphtx"><p class="ppl">NBA player profile</p>
    <h1>${jersey ? playerName(p.name) : esc(p.name)} <span class="pprk${x.n.eligible ? '' : ' no'}"${tipText(x.n.eligible ? `Rest-of-season rank with ${scoreName()} scoring (value ${f1(x.n.value)}).` : 'Not ranked: fewer than 5 games or under 15 minutes per game.')}>${x.n.eligible ? `Rank #${x.nRank}` : 'Not ranked'}</span></h1></div>
  <div class="pphpk">${pick}${favBtn(p)}</div>
  <div class="pphin">${t ? `<p class="ppteam">${logo(t.id, 28)}<span>${esc(t.name)}</span></p>` : ''}
    ${meta.length ? `<p class="ppmeta">${facts}</p>` : ''}
    ${stchip(x.st) || dchip(x.delta) ? `<div class="row pprow">${stchip(x.st)}${dchip(x.delta)}</div>` : ''}</div>
  <dl class="ppstat" aria-label="${esc(d?.season ?? St.B.season)} per game">${stats.map(([l, v]) => `<div${abbr(l)}><dd class="num">${v}</dd><dt>${l}</dt></div>`).join('')}</dl>
</section>`;
}
const pageTabs = () => `<nav class="ppt" aria-label="Player sections"><div class="ppts" role="tablist">${PTABS.map(([k, l]) => `<button type="button" role="tab" data-ptab="${k}" aria-selected="${St.PG.tab === k}" class="${St.PG.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>${exportBar('menu')}</nav>`;
// Card frame: title, a short line under it, optional controls on the right.
export const pcard = (title, sub, body, { cls = '', ctl = '', id = '' } = {}) => `<section class="card ppc ${cls}"${id ? ` id="${id}"` : ''}><header class="ppch"><div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${ctl}</header>${body}</section>`;
const pseg = (id, cur, opts, label) => `<div class="seg" data-pseg="${id}" role="group" aria-label="${esc(label)}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
const seasonLbl = (d) => `${esc(d?.season ?? St.B.season)} Regular Season`;
// Performance trend: one point per game, the season average as a dashed line.
const TMET = [['pts', 'PTS', (g) => g.pts], ['reb', 'REB', (g) => g.reb], ['ast', 'AST', (g) => g.ast], ['fp', 'FP', (g) => lineFP(g, St.prof)], ['min', 'MIN', (g) => g.minutes]];
const perfCard = (d) => pcard('Player Performance Trend', `Per game, ${seasonLbl(d)}`, `<div class="fig ppfig"></div>`, { ctl: pseg('met', St.PG.met, TMET.map(([k, l]) => [k, l]), 'Stat') });
function drawPTrend(d, root) {
  const el = root.querySelector('.ppfig'); if (!el) return;
  const gs = pgPlayed(d), m = TMET.find((z) => z[0] === St.PG.met) ?? TMET[0];
  if (!d) { el.innerHTML = wait(d); return; }
  if (gs.length < 2) { el.innerHTML = '<p class="mute">Not enough games this season for a trend yet.</p>'; return; }
  const vals = gs.map(m[2]), mean = avg(vals, (v) => v);
  obs(el, () => {
    const W = el.clientWidth, H = el.clientHeight, L = 34, Rp = 12, T = 14, Bm = 24;
    if (!W) return;
    let lo = Math.min(...vals, mean), hi = Math.max(...vals, mean);
    const pad = Math.max(1, (hi - lo) * 0.12); lo = Math.max(0, Math.floor(lo - pad)); hi = Math.ceil(hi + pad);
    const X = (i) => L + (i / (gs.length - 1)) * (W - L - Rp), Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - Bm);
    const pts = vals.map((v, i) => [X(i), Y(v)]);
    // Smooth line (Catmull-Rom as cubic Béziers).
    let path = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
      path += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    const ticks = 5, gy = Array.from({ length: ticks }, (_, i) => lo + ((hi - lo) * i) / (ticks - 1));
    const every = Math.max(1, Math.ceil(gs.length / Math.max(2, Math.floor((W - L) / 64))));
    const ya = Y(mean), lbl = `Avg ${f1(mean)}`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${m[1]} per game, ${gs.length} games, season average ${f1(mean)}. Focus the chart and use the arrow keys to read each game.">
      <defs><linearGradient id="${St.PG.pre}tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      ${gy.map((v) => `<line class="ppgrid" x1="${L}" x2="${W - Rp}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ppax" x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`).join('')}
      <path class="pparea" d="${path} L${pts.at(-1)[0]},${H - Bm} L${pts[0][0]},${H - Bm} Z" fill="url(#${St.PG.pre}tg)"/>
      <path class="ppline" d="${path}"/>
      ${pts.map(([px, py], i) => `<circle class="ppdot" data-i="${i}" cx="${px}" cy="${py}" r="${gs.length > 50 ? 2 : 3}"/>`).join('')}
      <line class="ppavg" x1="${L}" x2="${W - Rp}" y1="${ya}" y2="${ya}"/>
      <g class="ppbadge" transform="translate(${W - Rp - 8 - lbl.length * 7},${Math.max(2, ya - 24)})"><rect width="${lbl.length * 7 + 12}" height="19" rx="5"/><text x="6" y="13">${lbl}</text></g>
      ${gs.map((g, i) => (i % every ? '' : `<text class="ppax" x="${X(i)}" y="${H - 6}" text-anchor="${X(i) > W - Rp - 24 ? 'end' : i === 0 ? 'start' : 'middle'}">${dlabel(g.date)}</text>`)).join('')}</svg>`;
    crosshair(el, gs.map((g, i) => ({ x: pts[i][0], dots: [{ y: pts[i][1], c: 'currentColor' }], html: `<header>${dlabel(g.date)} · ${gameTxt(g)} ${g.ts != null ? (won(g) ? 'W' : 'L') : ''}</header><div>${m[1]} <b>${m[0] === 'fp' ? fmt(vals[i]) : m[0] === 'min' ? Math.round(vals[i]) : vals[i]}</b> <small class="${vals[i] >= mean ? 'up' : 'dn'}">${d1(vals[i], mean)} vs avg</small></div><div>MIN <b>${Math.round(g.minutes)}</b> · FP <b>${fmt(lineFP(g, St.prof))}</b></div>` })), T, Bm);
  });
}
// Shot chart: every field-goal attempt on a half court (NBA play-by-play,
// lib/shots.mjs), made ● and missed ×, with FG% by zone beside it.
const COURT = `<g class="crt"><rect x="-250" y="-47.5" width="500" height="470"/><rect x="-80" y="-47.5" width="160" height="190"/><circle cx="0" cy="142.5" r="60"/><path d="M-40 0 A40 40 0 0 0 40 0"/><line x1="-30" x2="30" y1="-7.5" y2="-7.5"/><circle cx="0" cy="0" r="7.5"/><path d="M-220 -47.5 V92.5 A237.5 237.5 0 0 0 220 92.5 V-47.5"/><path d="M-60 422.5 A60 60 0 0 1 60 422.5"/></g>`;
// Rulers beside the court, in feet (court units are tenths of a foot): down
// the left side, distance from the rim (0′ at the rim, a tick each foot, a
// label each 5 ft); across the top, distance out from the middle (0′ to the
// 25′ sidelines).
const ftIn = (u) => { const inch = Math.round(u * 1.2); return `${Math.floor(inch / 12)}′ ${inch % 12}″`; };
const RULER = (() => {
  let g = '<g class="rul" aria-hidden="true"><line x1="-256" x2="-256" y1="0" y2="420"/><line x1="-250" x2="250" y1="-56" y2="-56"/>';
  for (let f = 0; f <= 42; f++) { const y = f * 10, M = f % 5 === 0; g += `<line x1="-256" x2="${M ? -268 : -262}" y1="${y}" y2="${y}"${M ? ' class="mj"' : ''}/>`; if (M && f <= 40) g += `<text x="-274" y="${y + 7}" text-anchor="end">${f}′</text>`; }
  for (let f = -25; f <= 25; f++) { const x = f * 10, M = f % 5 === 0; g += `<line x1="${x}" x2="${x}" y1="-56" y2="${M ? -68 : -62}"${M ? ' class="mj"' : ''}/>`; if (M) g += `<text x="${x}" y="-76" text-anchor="middle">${Math.abs(f)}′</text>`; }
  return g + '</g>';
})();
function shotData(d) {
  if (!d?.shots) return null;
  let days = Object.keys(d.shots).sort();
  if (St.PG.shots === 'l10') days = days.slice(-10);
  return days.flatMap((k) => d.shots[k]);
}
function zoneRows(list) {
  const z = Object.fromEntries(ZONES.map(([k]) => [k, [0, 0]]));
  for (const [x, y, m, t] of list) { const r = z[zoneOf(x, y, t)]; r[1]++; if (m) r[0]++; }
  return z;
}
function shotCard(d, big = false) {
  const list = shotData(d), ctl = pseg('shots', St.PG.shots, [['season', 'Season'], ['l10', 'Last 10']], 'Shots shown');
  if (!d) return pcard('Shot Chart', seasonLbl(d), wait(d), { cls: big ? 'ppshot big' : 'ppshot' });
  if (!list?.length) {
    const S = lineSums(pgPlayed(d));
    return pcard('Shot Chart', seasonLbl(d), `<p class="mute">${d.season === d.cur ? 'Shot locations fill in as games are read from the NBA play-by-play (on file from 2026-27).' : 'Shot locations are on file from the 2026-27 season only.'}</p><div class="ppmini">${[['FG%', shareOf(S.fgm, S.fga), `${S.fgm}-${S.fga}`], ['3P%', shareOf(S.tpm, S.tpa), `${S.tpm}-${S.tpa}`], ['FT%', shareOf(S.ftm, S.fta), `${S.ftm}-${S.fta}`]].map(([l, v, s]) => `<div><small>${l}</small><b class="num">${pp1(v)}</b><small class="num">${s}</small></div>`).join('')}</div>`, { cls: big ? 'ppshot big' : 'ppshot' });
  }
  registerCourt(ftIn);
  const made = list.filter((s) => s[2]).length, z = zoneRows(list);
  const dots = list.filter(([, y]) => y <= 422).map(([x, y, m, t]) => { const tt = tipText(`${m ? 'Made' : 'Missed'} ${t ? '3' : '2'} · ${ftIn(Math.hypot(x, y))} from the rim`); return m ? `<circle class="mk" cx="${x}" cy="${y}" r="5"${tt}></circle>` : `<path class="ms" d="M${x - 4} ${y - 4}l8 8m0-8l-8 8"${tt}></path>`; }).join('');
  const legend = `<span class="pplg"><i class="mk"></i>Made (${pp1(shareOf(made, list.length))})</span><span class="pplg"><i class="ms">×</i>Missed (${pp1(shareOf(list.length - made, list.length))})</span>`;
  const rows = ZONES.map(([k, l]) => { const [m, a] = z[k], v = shareOf(m, a); return `<tr${tipText(`${l}: ${ZONE_TIP[k]} ${m} of ${a} made.`)}><td>${l}</td><td class="num mute">${m}-${a}</td><td class="num">${pp1(v)}</td><td class="ppzb"><span style="width:${v == null ? 0 : Math.min(100, v)}%"></span></td></tr>`; }).join('');
  return pcard('Shot Chart', `${seasonLbl(d)} · ${list.length} shots${St.PG.shots === 'l10' ? ', last 10 games' : ''}`, `<div class="ppsc"><div class="ppcourt"><shot-map data-points="${esc(JSON.stringify(list))}"><div class="courtTools"><output aria-live="polite"></output><button type="button" class="btn sm">2D view</button></div><canvas tabindex="0" aria-label="3D shot chart. Drag to rotate, hover or tap to inspect distance, or use the left and right arrows to select shots. Home resets the view."></canvas><div hidden class="flatCourt"><svg viewBox="-316 -100 590 524" role="img" aria-label="Shot chart: ${made} made and ${list.length - made} missed field goals">${COURT}${RULER}${dots}</svg></div></shot-map><div class="pplgs">${legend}</div></div>
    <div class="ppzone"><table><caption>Shooting by area</caption><tbody>${rows}<tr class="tot"><td>Total FG%</td><td class="num mute">${made}-${list.length}</td><td class="num">${pp1(shareOf(made, list.length))}</td><td></td></tr></tbody></table></div></div>`, { cls: big ? 'ppshot big' : 'ppshot', ctl });
}
// Shooting profile: percentages, and where his shots come from (share of
// attempts by zone) with FG% there.
function shootProfCard(d) {
  if (!d) return pcard('Shooting Profile', '', wait(d));
  const S = lineSums(pgPlayed(d)), list = shotData(d);
  const tiles = [['FG%', shareOf(S.fgm, S.fga), `${S.fgm}-${S.fga}`], ['3P%', shareOf(S.tpm, S.tpa), `${S.tpm}-${S.tpa}`], ['FT%', shareOf(S.ftm, S.fta), `${S.ftm}-${S.fta}`], ['eFG%', efgOf(S), 'effective FG'], ['TS%', tsOf(S), 'true shooting'], ['3PA rate', shareOf(S.tpa, S.fga), 'of his shots']];
  let mix = '';
  if (list?.length) {
    const z = zoneRows(list);
    mix = `<h4 class="pph4">Shot mix${St.PG.shots === 'l10' ? ', last 10 games' : ''}</h4><div class="ppbars">${ZONES.map(([k, l]) => { const [m, a] = z[k], sh = Math.round(shareOf(a, list.length) ?? 0); return `<div class="ppbar"${tipText(`${l}: ${ZONE_TIP[k]} ${sh}% of his shots.`)}><span>${l}</span><span class="ppbt"><span style="width:${sh}%"></span></span><b class="num">${sh}%</b></div><p class="ppbsub mute">${a} attempts · ${pp1(shareOf(m, a))} FG</p>`; }).join('')}</div>`;
  }
  return pcard('Shooting Profile', `${seasonLbl(d)} · per-game shooting and shot mix`, `<div class="ppmini six">${tiles.map(([l, v, sub]) => `<div${abbr(l)}><small>${l}</small><b class="num">${pp1(v)}</b><small>${sub}</small></div>`).join('')}</div>${mix}`);
}
// Percentiles against the players the rankings count (5+ games, 15+ MPG),
// all of them or the same position group. Current season only.
const PCT_M = [
  ['Points (PPG)', (z) => perG(z.wins.Season, 'pts')],
  ['Rebounds (RPG)', (z) => perG(z.wins.Season, 'reb')],
  ['Assists (APG)', (z) => perG(z.wins.Season, 'ast')],
  ['Stocks (STL + BLK)', (z) => (z.wins.Season?.gp ? (z.wins.Season.stl + z.wins.Season.blk) / z.wins.Season.gp : null)],
  ['Efficiency (TS%)', (z) => tsOf(z.wins.Season)],
  ['Fantasy (FP/G)', (z) => (z.wins.Season?.gp ? z.W.Season : null)],
  ['Rest-of-season value', (z) => z.n.value],
];
const pctPool = (x) => St.R.filter((z) => z.n.eligible && z.wins.Season?.gp && (St.PG.pctl === 'all' || !x.bm?.group || z.bm?.group === x.bm.group));
// Share of the pool this value beats (lower: true when a smaller number is better).
export const pctile = (pool, f, v, lower = false) => { if (v == null || !Number.isFinite(v) || !pool.length) return null; const vs = pool.map(f).filter((q) => q != null && Number.isFinite(q)); return vs.length ? Math.min(99, Math.round((100 * vs.filter((q) => (lower ? q > v : q < v)).length) / vs.length)) : null; };
const pbar = (l, p, extra = '', t = '') => `<div class="ppbar"${t}><span>${l}</span><span class="ppbt"><span style="width:${p ?? 0}%"></span></span><b class="num">${p == null ? '–' : ord(p)}</b>${extra}</div>`;
function ppctCard(x, d) {
  const g = GROUP[x.bm?.group], ctl = g ? pseg('pctl', St.PG.pctl, [['all', 'All NBA'], ['pos', `${g[0].toUpperCase()}${g.slice(1)}`]], 'Compare with') : '';
  if (!isCur(d)) return pcard('Percentile Rankings', `${seasonLbl(d)}`, `<p class="mute">Percentiles compare this season's ranked players. Pick ${esc(St.B.season)} in the season menu to see them.</p>`);
  const pool = pctPool(x);
  return pcard('Percentile Rankings', `Among ${pool.length} ranked ${St.PG.pctl === 'all' ? 'NBA players' : g} (${esc(St.B.season)}, 5+ games, 15+ MPG)`, `<div class="ppbars">${PCT_M.map(([l, f]) => { const p = pctile(pool, f, f(x)); return pbar(l, p, '', p == null ? '' : tipText(`${l}: better than ${p}% of the ${pool.length} players compared.`)); }).join('')}</div>`, { ctl });
}
// Season summary: per-game numbers and shooting, plus a fantasy line.
function sumCard(x, d) {
  const gs = d ? pgPlayed(d) : null, S = d ? lineSums(gs) : x.wins.Season, a = St.B.avail?.[x.p.id];
  const fpS = d ? (gs.length ? avg(gs, (g) => lineFP(g, St.prof)) : null) : x.wins.Season?.gp ? x.W.Season : null;
  const T = [['PPG', pf1(perG(S, 'pts'))], ['RPG', pf1(perG(S, 'reb'))], ['APG', pf1(perG(S, 'ast'))], ['MPG', pf1(perG(S, 'min'))], ['SPG', pf1(perG(S, 'stl'))], ['BPG', pf1(perG(S, 'blk'))], ['TOV', pf1(perG(S, 'tov'))], ['3PM', pf1(perG(S, 'tpm'))], ['FG%', pp1(shareOf(S?.fgm, S?.fga))], ['3P%', pp1(shareOf(S?.tpm, S?.tpa))], ['FT%', pp1(shareOf(S?.ftm, S?.fta))], ['TS%', pp1(tsOf(S))]];
  const foot = isCur(d) ? [`FP/G <b class="num">${pf1(fpS)}</b>`, `Rank <b class="num">${x.n.eligible ? '#' + x.nRank : '–'}</b>`, `Value <b class="num">${f1(x.n.value)}</b>`, a ? `Played <b class="num">${a[1]} of ${a[0]}</b>` : '', x.av ? `${riskChip(x)}` : ''] : [`FP/G <b class="num">${pf1(fpS)}</b>`, `${S?.gp ?? 0} games`];
  const last = gs?.length ? ` (through ${dlabel(gs.at(-1).date)})` : '';
  return pcard('Season Summary', `${seasonLbl(d)}${last}`, `<div class="ppsum">${T.map(([l, v]) => `<div${abbr(l)}><b class="num">${v}</b><small>${l}</small></div>`).join('')}</div><p class="ppfoot">${foot.filter(Boolean).join('<span aria-hidden="true">·</span>')}</p>`);
}
// Recent games: the last 6 on the log (newest first), with the result.
function recentCard(d) {
  if (!d) return pcard('Recent Games', '', wait(d));
  const gs = (d.log || []).slice(-6).reverse();
  const row = (g) => { const o = `<span class="ppopp">${g.home ? 'vs' : '@'} ${logo(g.oppId, 18)}${esc(g.opp)}${g.type !== 'regular' ? ` <span class="bd role">${g.type === 'playoffs' ? 'Playoffs' : 'Play-in'}</span>` : ''}</span>`;
    return g.dnp ? `<tr class="dnp"><td>${dlabel(g.date)}</td><td>${o}</td><td>${resultTxt(g)}</td><td colspan="11">Did not play</td></tr>`
      : `<tr><td>${dlabel(g.date)}</td><td>${o}</td><td>${resultTxt(g)}</td><td class="num">${Math.round(g.minutes)}</td><td class="num">${g.pts}</td><td class="num">${g.reb}</td><td class="num">${g.ast}</td><td class="num">${g.stl}</td><td class="num">${g.blk}</td><td class="num">${g.fgm}-${g.fga}</td><td class="num">${g.tpm}-${g.tpa}</td><td class="num">${g.ftm}-${g.fta}</td><td class="num">${pp1(tsOf(lineSums([g])))}</td><td class="num"><b>${fmt(lineFP(g, St.prof))}</b></td></tr>`; };
  return pcard('Recent Games', `Last ${gs.length} on the log · ${esc(scoreName())} scoring`, gs.length ? `<div class="pptw"><table class="gl"><thead><tr><th>Date</th><th>Opponent</th><th>Result</th>${['MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'FG', '3P', 'FT', 'TS%', 'FP'].map((h) => `<th class="num"${abbrG(h)}>${h}</th>`).join('')}</tr></thead><tbody>${gs.map(row).join('')}</tbody></table></div>` : '<p class="mute">No games this season.</p>', { ctl: `<button type="button" class="lnk" data-ptab="log">Full game log</button>` });
}
// Advanced metrics: efficiency and role figures from the box scores, with
// percentiles (current season). USG% and AST% need team totals (the API).
function advCard(x, d) {
  const cur = isCur(d), S = d ? lineSums(pgPlayed(d)) : x.wins.Season, pool = cur ? pctPool(x) : [], A = cur ? d?.adv : null;
  const per = (z) => z.wins.Season;
  const M = [
    ['TS% (true shooting)', pp1(tsOf(S)), cur ? pctile(pool, (z) => tsOf(per(z)), tsOf(S)) : null, 'Points per shooting chance: PTS ÷ (2 × (FGA + 0.44 × FTA)).'],
    ['eFG% (effective FG)', pp1(efgOf(S)), cur ? pctile(pool, (z) => efgOf(per(z)), efgOf(S)) : null, 'FG% with a made 3 worth 1.5 makes: (FGM + 0.5 × 3PM) ÷ FGA.'],
    ['USG% (usage)', A?.usg == null ? '–' : pp1(A.usg), A?.usgP ?? null, 'Share of his team\'s plays he finishes with a shot, free throws or a turnover while on the floor, estimated from box scores (the Basketball-Reference method; NBA.com counts possessions from on-court tracking and reads about 1 point lower). Current season only.'],
    ['AST% (assist rate)', A?.astp == null ? '–' : pp1(A.astp), A?.astpP ?? null, 'Share of teammates\' made field goals he assisted while on the floor. Current season only.'],
    ['AST/TOV', S?.tov ? (S.ast / S.tov).toFixed(2) : '–', cur ? pctile(pool, (z) => (per(z)?.tov ? per(z).ast / per(z).tov : null), S?.tov ? S.ast / S.tov : null) : null, 'Assists per turnover.'],
    ['TOV% (turnover rate)', pp1(tovPOf(S)), cur ? pctile(pool, (z) => tovPOf(per(z)), tovPOf(S), true) : null, 'Turnovers per 100 plays he finishes. Lower is better, so a high percentile means fewer turnovers.'],
    ['3PA rate', pp1(shareOf(S?.tpa, S?.fga)), cur ? pctile(pool, (z) => shareOf(per(z)?.tpa, per(z)?.fga), shareOf(S?.tpa, S?.fga)) : null, 'Share of his shots that are 3-pointers.'],
    ['FT rate', S?.fga ? (S.fta / S.fga).toFixed(3) : '–', cur ? pctile(pool, (z) => (per(z)?.fga ? per(z).fta / per(z).fga : null), S?.fga ? S.fta / S.fga : null) : null, 'Free-throw attempts per field-goal attempt.'],
    ['FP per minute', S?.min && d ? (avg(pgPlayed(d), (g) => lineFP(g, St.prof)) * S.gp / S.min).toFixed(2) : !d && x.M.Season ? (x.W.Season / x.M.Season).toFixed(2) : '–', cur && x.M.Season ? pctile(pool, (z) => (z.M.Season ? z.W.Season / z.M.Season : null), x.W.Season / x.M.Season) : null, 'Fantasy points per minute played, your scoring.'],
  ];
  return pcard('Advanced Metrics', `${seasonLbl(d)}${cur ? ` · percentile among ${pool.length} ranked` : ''}`, `<div class="pptw"><table class="ppadv"><thead><tr><th>Metric</th><th class="num">Value</th><th>Percentile</th></tr></thead><tbody>${M.map(([l, v, p, t]) => `<tr${tipText(t)}><td>${l}</td><td class="num">${v}</td><td><span class="ppbt sm"><span style="width:${p ?? 0}%"></span></span><b class="num">${p == null ? '–' : ord(p)}</b></td></tr>`).join('')}</tbody></table></div>${cur && A?.usg == null && d ? '<p class="mute">USG% and AST% need 5+ games and 15+ MPG for a percentile.</p>' : ''}`);
}
// Season splits: situations, months, home / away.
function splitRows(d) {
  const all = pgPlayed(d), rows = [['Overall', all, true]];
  if (St.PG.split === 'sit') rows.push(['Wins', all.filter(won)], ['Losses', all.filter((g) => g.ts != null && !won(g))], ['Starter', all.filter((g) => g.starter)], ['Bench', all.filter((g) => !g.starter)], ['Back-to-back', all.filter((g) => g.rest === 0)], ['1 day rest', all.filter((g) => g.rest === 1)], ['2+ days rest', all.filter((g) => g.rest >= 2)]);
  else if (St.PG.split === 'month') { const m = new Map(); for (const g of all) { const k = g.date.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k).push(g); } for (const [k, gs] of m) rows.push([`${MON[+k.slice(5) - 1]} ${k.slice(0, 4)}`, gs]); }
  else rows.push(['Home', all.filter((g) => g.home)], ['Away', all.filter((g) => !g.home)], ['Home wins', all.filter((g) => g.home && won(g))], ['Home losses', all.filter((g) => g.home && g.ts != null && !won(g))], ['Away wins', all.filter((g) => !g.home && won(g))], ['Away losses', all.filter((g) => !g.home && g.ts != null && !won(g))]);
  return rows.filter(([, gs, keep]) => keep || gs.length);
}
function splitsCard(d) {
  const ctl = pseg('split', St.PG.split, [['sit', 'By Situation'], ['month', 'By Month'], ['ha', 'Home / Away']], 'Split by');
  if (!d) return pcard('Season Splits', '', wait(d), { cls: 'full', ctl });
  const head = ['GP', 'MIN', 'PPG', 'RPG', 'APG', 'SPG', 'BPG', 'FG%', '3P%', 'FT%', 'TS%', 'FP/G'];
  const body = splitRows(d).map(([l, gs, top]) => { const S = lineSums(gs); return `<tr class="${top ? 'ovr' : ''}"><td>${l}</td><td class="num">${S.gp}</td><td class="num">${pf1(perG(S, 'min'))}</td><td class="num">${pf1(perG(S, 'pts'))}</td><td class="num">${pf1(perG(S, 'reb'))}</td><td class="num">${pf1(perG(S, 'ast'))}</td><td class="num">${pf1(perG(S, 'stl'))}</td><td class="num">${pf1(perG(S, 'blk'))}</td><td class="num">${pp1(shareOf(S.fgm, S.fga))}</td><td class="num">${pp1(shareOf(S.tpm, S.tpa))}</td><td class="num">${pp1(shareOf(S.ftm, S.fta))}</td><td class="num">${pp1(tsOf(S))}</td><td class="num"><b>${gs.length ? f1(avg(gs, (g) => lineFP(g, St.prof))) : '–'}</b></td></tr>`; }).join('');
  return pcard('Season Splits', `${seasonLbl(d)} averages · shown, not used in the rank`, `<div class="pptw"><table class="gl ppsp"><thead><tr><th>Split</th>${head.map((h) => `<th class="num"${abbr(h)}>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`, { cls: 'full', ctl });
}
// The older sections, folded into cards.
const outlookCard = (x) => pcard('Fantasy Outlook', `Rank ${x.n.eligible ? '#' + x.nRank : '–'} · value ${f1(x.n.value)} · ${esc(scoreName())} scoring, ${esc(St.B.season)}`, `<h4 class="pph4">Why it moved</h4>${whyHTML(x)}<h4 class="pph4">Fantasy points by window</h4>${winGrid(x)}`);
const availCard = (x) => pcard('Availability & Benchmarks', `${esc(St.B.season)} · durability and how he compares`, `${availLine(x)}<h4 class="pph4">Benchmarks</h4><div class="win bmk">${benchTiles(x)}</div>`);
const profileCard = (x, d) => pcard('Profile', 'Bio, player story and stat nuggets', d ? `<div class="pprof">${profileHTML(x, d)}</div>` : wait(d));
const newsCard = (x) => pcard('News', 'Status, reports and signals (display only)', `<div class="ppnews">${newsHTML(x)}</div>`);
const pastCard = (x, d) => pcard('Past Seasons', 'Regular seasons on file, your scoring', d ? pastHTML(x, d) : wait(d));
const barsCard = (d) => pcard('Last 15 Games', 'FP (bars) and minutes (line)', `<div class="fig ppbars15"></div>`);
const logCard = (d) => pcard('Game Log', `${seasonLbl(d)} and playoffs`, d ? logTable(d.log, true) : `<p class="mute">${d === null ? 'Game log unavailable right now.' : 'Loading game log…'}</p>`, { cls: 'full' });
function pageBody(x, d) {
  const r = (cols, ...cards) => `<div class="pprow2" style="--cols:${cols}">${cards.join('')}</div>`;
  if (St.PG.tab === 'log') return r('1fr', logCard(d)) + (isCur(d) ? r('1fr', barsCard(d)) : '');
  if (St.PG.tab === 'adv') return r('1fr 1fr', advCard(x, d), ppctCard(x, d)) + r('1fr 1fr', outlookCard(x), availCard(x));
  if (St.PG.tab === 'shoot') return r('1fr', shotCard(d, true)) + r('1fr', shootProfCard(d));
  if (St.PG.tab === 'splits') return r('1fr', splitsCard(d)) + r('1fr', pastCard(x, d));
  const lu = lineupCard(x);
  return (lu ? r('1fr', lu) : '') + r('1fr 1fr', perfCard(d), shotCard(d)) + r('1.15fr 1fr', ppctCard(x, d), sumCard(x, d)) + r('1.45fr 1fr', recentCard(d), advCard(x, d)) + r('1fr', splitsCard(d))
    + r('1fr 1fr', outlookCard(x), availCard(x)) + r('1fr 1fr', profileCard(x, d), newsCard(x));
}
// Draw a player view into root with its state st (PAGE or DRW); d: the detail
// for st.season (undefined while loading, null if it failed).
function fillPage(root, x, d, st) {
  if (!root?.isConnected) return;
  st.ros.forEach((r) => r.disconnect()); st.ros = [];
  St.PG = st;
  root.innerHTML = pageHead(x, d) + pageTabs() + `<div class="ppbody" role="tabpanel">${pageBody(x, d)}</div>`;
  St.PG = PAGE;
  const again = () => fillPage(root, x, d, st);
  sharpen(root);
  bindLog(root);
  bindExport(root, () => playerExport(x));
  bindDD(`${st.pre}season`, (v) => { st.season = v === d?.cur ? '' : v; loadView(root, x, st); });
  const toTab = (t) => {
    const previous = root.querySelector('.ppts button.on')?.getBoundingClientRect();
    st.tab = t;
    again();
    const current = root.querySelector('.ppts button.on');
    if (previous && current && !calm()) glidePill(current, previous);
    root.querySelector('.ppt')?.scrollIntoView({ block: 'nearest' });
    current?.focus();
  };
  root.querySelectorAll('[data-ptab]').forEach((b) => (b.onclick = () => toTab(b.dataset.ptab)));
  // Narrow screens: the tab track scrolls; its right edge fades while more
  // tabs lie past it (either side), and the chosen tab is kept in view.
  const trk = root.querySelector('.ppts'), more = () => { trk.classList.toggle('ml', trk.scrollLeft > 2); trk.classList.toggle('mr', trk.scrollLeft + trk.clientWidth < trk.scrollWidth - 2); };
  trk.onscroll = more;
  const trackObserver = new ResizeObserver(() => trk.isConnected && more());
  trackObserver.observe(trk);
  st.ros.push(trackObserver);
  // The bar gets its backdrop only while pinned over content: then it sits
  // further from the hero above it than the layout gap between them.
  const nav = root.querySelector('.ppt'), above = nav.previousElementSibling;
  const pin = () => { if (!nav.isConnected) { removeEventListener('scroll', pin, true); return; } const gap = (parseFloat(getComputedStyle(nav.parentElement).rowGap) || 0) + (parseFloat(getComputedStyle(nav).marginTop) || 0); nav.classList.toggle('stuck', !!above && nav.getBoundingClientRect().top - above.getBoundingClientRect().bottom > gap + 1); };
  addEventListener('scroll', pin, { capture: true, passive: true }); requestAnimationFrame(pin);
  requestAnimationFrame(() => { if (!trk.isConnected) return; const on = trk.querySelector('.on'); if (on && trk.scrollWidth > trk.clientWidth) trk.scrollLeft = Math.max(0, on.offsetLeft + on.offsetWidth / 2 - trk.clientWidth / 2); more(); });
  trk.onkeydown = (e) => {
    const i = PTABS.findIndex(([k]) => k === st.tab), j = e.key === 'ArrowRight' ? (i + 1) % PTABS.length : e.key === 'ArrowLeft' ? (i + PTABS.length - 1) % PTABS.length : -1;
    if (j < 0) return; e.preventDefault(); e.stopPropagation(); toTab(PTABS[j][0]);
  };
  root.querySelectorAll('[data-pseg] button').forEach((b) => (b.onclick = () => { glideStart(b); st[b.parentNode.dataset.pseg] = b.dataset.v; again(); glideEnd(); }));
  requestAnimationFrame(() => {
    if (!root.isConnected) return;
    St.PG = st; St.obsSink = st.ros;
    try { drawPTrend(d, root); if (d && isCur(d)) drawBars(x, d, root.querySelector('.ppbars15')); } finally { St.PG = PAGE; St.obsSink = null; }
  });
}
// still: whether this view still shows this player and season.
export function loadView(root, x, st) {
  const id = x.p.id, season = st.season;
  fillPage(root, x, undefined, st);
  loadDetail(id, season).then((det) => { if (st.id === id && st.season === season && root.isConnected) fillPage(root, x, det, st); });
}
export const loadPage = (x) => loadView($('#pp'), x, PAGE);
// The drawer: the same view as the full page, one column.
export function openDrawer(id) {
  const x = St.R.find((z) => z.p.id === id); if (!x) return;
  St.openId = id; bumpView(id);
  Object.assign(DRW, { id, tab: 'overview', season: '' });
  const d = $('#drawer');
  d.innerHTML = `<div class="dh pdh"><button type="button" class="btn sm" id="dfull">Open full page ${dic('arrow', 14)}</button><button class="x" id="dx" aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><div class="pp pdw"></div>`;
  d.scrollTop = 0;
  loadView(d.querySelector('.pdw'), x, DRW);
  $('#dfull').onclick = () => { location.hash = `player-${x.p.id}`; };
  d.inert = false; d.setAttribute('aria-hidden', 'false');
  d.classList.add('on'); $('#scrim').classList.add('on'); $('#dx').onclick = closeDrawer; $('#dx').focus();
}
// Closed, the drawer sits off-screen: keep it out of the tab order and the
// accessibility tree, like the Leagues panel.
export function closeDrawer() { St.openId = null; DRW.id = null; DRW.ros.forEach((r) => r.disconnect()); DRW.ros = []; const d = $('#drawer'); d.classList.remove('on'); d.setAttribute('aria-hidden', 'true'); d.inert = true; $('#scrim').classList.remove('on'); }
