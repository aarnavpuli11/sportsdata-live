// Moved out of app/board/ui.mjs: mock draft page and roster & draft intelligence.
import { $, DOW, avatar, dlabel, esc, f1, store, tipText, wkLabel } from './ui-kit.mjs';
import { PRESETS, fromPreset, lineFP } from '../../lib/scoring.mjs';
import { St } from './ui-state.mjs';
import { rankAll } from '../../lib/ranking.mjs';
import { DEFAULTS as MD_DEFAULTS, ROUND_OPTIONS as MD_ROUNDS, SAVED_MAX, TEAM_OPTIONS as MD_TEAMS, advance, available as draftAvail, createDraft, dayLineup, defaultName, deleteDraft, depth, draftPlayer, eligibleSlots, monthDay, pickValue, renameDraft, restore as restoreDraft, roster as draftRoster, rosterTotals, saveDraft, snakeOrder, status as draftStatus, teamAt } from '../../lib/mock-draft.mjs';
import { addDays, weekOf } from '../../lib/et.mjs';
import { lineupWeek, slotRank } from '../../lib/league.mjs';
import { playProbs } from '../../lib/lockin.mjs';
import { playerRisk, rating } from '../../lib/roster-insights.mjs';
import { bindDD, dd, dic, lastName, luGame, luPts, oppTxt, route, scoreName, slotBadge, stPill, starRoster, triOf } from './ui.mjs';

// The engine is lib/mock-draft.mjs; the draft (settings, seed, picks) is saved
// in this browser (sl-mock). Players come in rankings order, under the active
// scoring or a preset picked here for the draft only.
const MDS = (() => { const s = store.get('sl-mock'); return s && typeof s === 'object' ? s : {}; })();
const saveMD = () => store.set('sl-mock', MDS);
function mdPoolFor(scoring) {
  const ps = scoring && scoring !== 'active' && PRESETS.find((p) => p.id === scoring && p.w), key = ps ? ps.id : 'active:' + JSON.stringify(St.prof);
  const hit = MD_POOLS.get(key); if (hit && hit.R === St.R) return hit.pool;
  const ev = ps ? rankAll([...St.IN.now.values()], fromPreset(ps.id)) : null;
  const pool = St.R.map((x) => { const n = ev?.get(x.p.id) ?? x.n; return { id: x.p.id, value: n.value, proj: n.proj, rank: n.eligible ? n.rank : null, pos: x.p.pos, n, x }; })
    .sort((a, b) => (a.rank == null) - (b.rank == null) || (a.rank ?? 0) - (b.rank ?? 0) || b.value - a.value);
  for (const [k, v] of MD_POOLS) if (v.R !== St.R) MD_POOLS.delete(k);
  MD_POOLS.set(key, { R: St.R, pool });
  return pool;
}
const draftPool = () => mdPoolFor(MDS.scoring);
function newMock(o = {}) {
  const d = MDS.draft ?? {};
  MDS.draft = createDraft({ teams: o.teams ?? d.teams, rounds: o.rounds ?? d.rounds, slot: o.slot ?? d.slot ?? MD_DEFAULTS.slot }); MDS.times = []; MDS.savedId = '';
  saveMD(); route(true);
}
const saveMOCKS = () => store.set('sl-mocks', St.MOCKS);
const MD_POOLS = new Map();
// scoring -> { R, pool, prof }
const mdProf = (scoring) => { const ps = scoring && scoring !== 'active' && PRESETS.find((p) => p.id === scoring && p.w); return ps ? fromPreset(ps.id) : St.prof; };
const mdScoreName = (scoring) => (scoring && scoring !== 'active' ? PRESETS.find((p) => p.id === scoring)?.name ?? scoring : `Active (${scoreName()})`);
// breakdown day: '' = whole week, or a date
// The user's team for a week, connected-league style (lib/league.mjs
// lineupWeek): each day the players whose team plays get the starting slots
// first (most projected points first); only starters with a game score. Past
// days use the real box score under the draft's scoring, days to come the
// projection × the chance he plays.
function mdWeek(st, pool, P) {
  const wk = weekOf(St.TODAY), dates = DOW.map((_, i) => addDays(wk.start, i));
  const players = draftRoster(st, pool).filter((s) => s.player).map((s) => s.player);
  const gameOf = (p, d) => (St.SCHED.get(St.PL.get(p.id)?.teamId) ?? []).find((g) => g.date === d) ?? null;
  const pointsOf = (p, d, g) => {
    const pl = St.PL.get(p.id), e = p.n;
    const line = (pl?.recent || []).find((l) => l.date === d);
    if (line) return { pts: lineFP(line, P), actual: true, played: true };
    if (g.status === 3 || d < St.TODAY) return { pts: 0, actual: true, played: false };
    const left = (St.SCHED.get(pl?.teamId) ?? []).filter((x) => x.date >= St.TODAY && x.status !== 3);
    const chance = playProbs(e?.status, left.length, St.IN.now.get(p.id)?.r)[Math.max(0, left.findIndex((x) => x.date === d))] ?? 1;
    return { pts: (e ? e.proj * (1 + e.adj) : 0) * chance, actual: false, played: false, chance };
  };
  const day = new Map(dates.map((d) => [d, dayLineup(players, st.rounds, (p) => { const g = gameOf(p, d); return g ? pointsOf(p, d, g).pts : 0; })]));
  const W = lineupWeek(players, dates, { slotOf: (p, d) => day.get(d)?.get(p.id) ?? 'BE', gameOf, pointsOf, slots: STARTERS_N });
  return { wk, dates, players, W };
}
const STARTERS_N = 8;
// Figures for one saved (or the current) draft, for the compare table.
function mdSummary(draft, scoring) {
  const pool = mdPoolFor(scoring), st = restoreDraft(draft, pool);
  if (!st) return null;
  const tot = rosterTotals(draftRoster(st, pool)), at = draftStatus(st);
  const W = mdWeek(st, pool, mdProf(scoring)).W;
  return { st, at, tot, week: W.week.proj, intel: mdIntel(st, pool, W.week) };
}
function mdSaveCurrent(name) {
  const d = MDS.draft; if (!d) return;
  St.MOCKS = saveDraft(St.MOCKS, { id: MDS.savedId, name: name || St.MOCKS.find((e) => e.id === MDS.savedId)?.name || defaultName(d, monthDay(Date.now())), scoring: MDS.scoring || 'active', draft: d, times: MDS.times ?? [] });
  MDS.savedId = St.MOCKS[0].id; saveMOCKS(); saveMD();
}
function mdViews(n) {
  const V = [['room', 'Draft room'], ['breakdown', 'Breakdown'], ['board', 'Full board'], ['saved', `Saved drafts <span class="nc">${n}</span>`]];
  return `<div class="seg" id="mdview" role="group" aria-label="View">${V.map(([v, l]) => `<button type="button" data-v="${v}" class="${(MDS.view || 'room') === v ? 'on' : ''}" aria-pressed="${(MDS.view || 'room') === v}">${l}</button>`).join('')}</div>`;
}
// ---- Breakdown ----
function mdBreakdown(st, pool) {
  const P = mdProf(MDS.scoring), { wk, dates, players, W } = mdWeek(st, pool, P);
  if (!players.length) return '<div class="card empty">Draft a player to see your team’s projections.</div>';
  const slots = draftRoster(st, pool), tot = rosterTotals(slots), dp = depth(players);
  const sel = dates.includes(St.MDDAY) ? St.MDDAY : '', D = sel ? W.days[dates.indexOf(sel)] : null, S = D ?? W.week;
  const todayD = W.days[dates.indexOf(St.TODAY)];
  const dayName = (d) => (d === St.TODAY ? 'today' : `${DOW[dates.indexOf(d)]} ${dlabel(d)}`);
  const kpi = (ic, label, val, sub, t) => `<div class="kpi"${tipText(t)}><span class="kic">${dic(ic)}</span><div><small>${label}</small><b class="num">${val}</b><em>${sub}</em></div></div>`;
  const intel = mdIntel(st, pool, W.week);
  const strip = `<section class="lwk five" aria-label="Team summary">
    ${ratingKpi({ rate: intel.rate, title: 'Draft rating', ctxLine: `Value compares your average projected FP/G per pick with the other ${st.teams - 1} teams in this draft.` })}
    ${kpi('trend', D ? `Projected points, ${dayName(sel)}` : 'Projected points this week', f1(S.proj), S.actual ? `${f1(S.actual)} scored · ${f1(S.proj - S.actual)} to come` : D ? 'starters with a game' : `starters with games, ${wkLabel(wk)}`, 'Only players in a starting slot whose team plays that day count; bench adds nothing. Each day your best players with a game start. Played games use the real box score, games to come the projection × the chance he plays.')}
    ${kpi('users', 'Active starters playing', `${S.active} / ${S.slots}`, D ? `starting slots with a game ${dayName(sel)}` : 'starter games across the week', 'Starters whose NBA team plays that day and who are not ruled out, out of the 8 starting slots. Full week: the same, added up over Monday to Sunday.')}
    ${kpi('warn', 'Benched with a game', S.benchGames, S.benchGames ? `≈ ${f1(S.benchPts)} pts left on the bench` : 'nobody wasted on the bench', 'Bench players whose team plays that day: more players with a game than starting slots that fit them.')}
    ${kpi('cal', 'Roster FP/G', f1(tot.fppg), `starters ${f1(tot.starters)} · ${tot.n} players · ${esc(mdScoreName(MDS.scoring))}`, 'Projected fantasy points per game added up over the whole roster, and over the eight starting slots as drafted.')}
  </section>`;
  const dayTabs = `<div class="seg lutabs" id="mdday" role="group" aria-label="Day">${[['', 'Full week'], ...dates.map((d, i) => [d, DOW[i]])].map(([v, l]) => `<button type="button" data-d="${v}" class="${sel === v ? 'on' : ''}${v === St.TODAY ? ' now' : ''}" aria-pressed="${sel === v}">${l}</button>`).join('')}</div>`;
  const pcell = (p) => `<div class="pl">${avatar(p.x.p, 28)}<span class="nm">${esc(p.x.p.name)}</span><small class="mute">${esc(p.x.p.team)}</small></div>`;
  let body;
  if (D) {
    const order = (a, b) => slotRank(a.slot) - slotRank(b.slot) || b.pts - a.pts;
    const row = (r) => `<tr class="p${!r.starter && r.plays ? ' luwarn' : ''}" data-pid="${r.p.id}" tabindex="0"><td>${slotBadge(r.slot)}</td><td>${pcell(r.p)}</td><td class="hm">${stPill(r.p.x.st)}</td><td class="lug">${luGame(r)}${!r.starter && r.plays ? ' <span class="lubad">Playing on bench</span>' : ''}</td><td class="num">${r.starter ? luPts(r, true) : r.game ? `<span class="mute num">${f1(r.pts)}</span><small class="lupc"></small>` : ''}</td></tr>`;
    const thead = '<thead><tr><th class="lc-s">Slot</th><th>Player</th><th class="hm lc-st">Status</th><th class="lc-g">Game</th><th class="num lc-n">Pts</th></tr></thead>';
    const stR = D.rows.filter((r) => r.starter).sort(order), bn = D.rows.filter((r) => !r.starter).sort(order);
    body = `<section class="card lut"><header><h2>Active lineup</h2><p class="mute">${stR.length} starters · ${dayName(sel)}</p></header><div class="tw"><table class="lkt lutb">${thead}<tbody>${stR.map(row).join('')}</tbody><tfoot><tr><td colspan="2">Counted (starters with a game)</td><td class="hm"></td><td></td><td class="num"><b>${f1(D.proj)}</b></td></tr></tfoot></table></div></section>
    <section class="card lut"><header><h2>Bench</h2><p class="mute">Not counted${D.benchGames ? ` · ${D.benchGames} with a game` : ''}</p></header><div class="tw"><table class="lkt lutb">${thead}<tbody>${bn.map(row).join('') || '<tr><td colspan="5" class="mute">Nobody on the bench.</td></tr>'}</tbody></table></div></section>`;
  } else {
    const ref = todayD ?? W.days[0];
    const rowsT = [...ref.rows].sort((a, b) => slotRank(a.slot) - slotRank(b.slot) || b.pts - a.pts);
    const cell = (d, p) => {
      const r = W.days[dates.indexOf(d)].rows.find((z) => z.p === p);
      if (!r.game) return '<td class="luc"><span class="mute">—</span></td>';
      const cls = r.starter ? (r.plays ? 'on' : 'out') : r.plays ? 'warn' : '';
      return `<td class="luc ${cls}"${tipText(`${DOW[dates.indexOf(d)]} ${dlabel(d)}: ${r.slot} ${r.game.home ? 'vs' : '@'} ${triOf(r.game.opp)}${r.starter ? ` · ${f1(r.pts)} pts${r.actual ? '' : ' projected'}` : ' · on the bench, not counted'}`)}><b>${esc(r.slot)}</b> <span>${oppTxt(r.game)}</span>${r.starter && r.actual && !r.played ? '<small>DNP</small>' : r.starter && (r.actual || r.plays) ? `<small class="num">${f1(r.pts)}</small>` : r.starter && !r.plays ? '<small>Out</small>' : ''}</td>`;
    };
    const wkPts = (p) => W.days.reduce((a, d) => { const r = d.rows.find((z) => z.p === p); return a + (r?.starter && r.game ? r.pts : 0); }, 0);
    body = `<section class="card lut"><header><h2>Week at a glance</h2><p class="mute">${wkLabel(wk)} · each day’s slot and opponent; amber = on the bench with a game</p></header><div class="tw"><table class="lkt lumx"><thead><tr><th class="lc-p">Player</th>${dates.map((d, i) => `<th class="${d === St.TODAY ? 'now' : ''}">${DOW[i]} <small>${dlabel(d).split(' ')[1]}</small></th>`).join('')}<th class="num lc-w">Week</th></tr></thead><tbody>${rowsT.map((r) => `<tr class="p" data-pid="${r.p.id}" tabindex="0"><td>${pcell(r.p)}</td>${dates.map((d) => cell(d, r.p)).join('')}<td class="num"><b>${f1(wkPts(r.p))}</b></td></tr>`).join('')}</tbody><tfoot><tr><td>Counted</td>${W.days.map((d) => `<td class="num lutot${d.proj ? '' : ' z'}">${f1(d.proj)}</td>`).join('')}<td class="num"><b>${f1(W.week.proj)}</b></td></tr></tfoot></table></div></section>`;
  }
  // Positional depth: players able to fill each slot (2+ = covered).
  const filledN = (s) => slots.filter((x) => x.slot === s && x.player).length, slotsN = (s) => slots.filter((x) => x.slot === s).length;
  const dmax = Math.max(1, ...Object.values(dp));
  const depthCard = `<section class="card mdbal"><header class="mdhd"><h2>Positional balance</h2><span class="mute">${tot.n} of ${st.rounds} drafted</span></header><ul class="mddep">${Object.entries(dp).map(([s, c]) => `<li${tipText(`${c} of your players can play ${s}.${c < 2 ? ' Thin: one injury leaves this slot empty.' : ''}`)}><b>${s}</b><span class="mddb" aria-hidden="true"><i class="${c === 0 ? 'z' : c < 2 ? 'lo' : ''}" style="width:${(c / dmax) * 100}%"></i></span><span class="num">${c}</span><span class="mute">${filledN(s)}/${slotsN(s)} slot</span></li>`).join('')}<li><b>UTIL</b><span class="mddb" aria-hidden="true"><i style="width:${(tot.n / Math.max(tot.n, 1)) * 100}%"></i></span><span class="num">${tot.n}</span><span class="mute">${filledN('UTIL')}/1 slot</span></li><li><b>BE</b><span class="mddb" aria-hidden="true"></span><span class="num">${filledN('BE')}</span><span class="mute">of ${slotsN('BE')} bench</span></li></ul><p class="mute mdnote">Bars: how many of your players can fill each slot. The NBA lists guards, forwards and centers, so a guard covers PG, SG and G.</p></section>`;
  // Draft grades: picks against the board, injuries.
  const pv = pickValue(st, pool), steals = [...pv].filter((v) => v.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 3), reaches = [...pv].filter((v) => v.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 3);
  const top = [...players].sort((a, b) => b.proj - a.proj).slice(0, 3);
  const li = (p, right) => `<li data-pid="${p.id}" tabindex="0"><span class="pl">${avatar(p.x.p, 24)}<span class="nm">${esc(p.x.p.name)}</span></span>${right}</li>`;
  const pickTxt = (v) => `<span class="mute num">pick ${v.pick} · rank ${v.p.rank ?? '–'}</span>`;
  const grades = `<section class="card mdgr"><header class="mdhd"><h2>Draft highlights</h2></header>
    <h3>Top projected</h3><ul class="mdli">${top.map((p) => li(p, `<span class="num">${f1(p.proj)} FP/G</span>`)).join('')}</ul>
    <h3>Best value</h3>${steals.length ? `<ul class="mdli">${steals.map((v) => li(v.p, `${pickTxt(v)}<span class="d up num">+${v.diff}</span>`)).join('')}</ul>` : '<p class="mute">No picks below their rank yet.</p>'}
    <h3>Biggest reaches</h3>${reaches.length ? `<ul class="mdli">${reaches.map((v) => li(v.p, `${pickTxt(v)}<span class="d dn num">−${-v.diff}</span>`)).join('')}</ul>` : '<p class="mute">No picks above their rank.</p>'}
  </section>`;
  const ids = players.map((p) => p.id), allOn = ids.every((id) => St.stars.has(id));
  return `<div class="fbar mdbbar">${dayTabs}<span class="fsp"></span><button type="button" class="btn sm" id="mdstar"${tipText(allOn ? 'Remove these players from My team (your starred players).' : 'Star every drafted player so My team, the News favorites and the lock-in watchlist follow them.')}>${allOn ? 'Unstar roster in My team' : `★ Add ${ids.length} to My team`}</button><a class="btn sm" href="#favorites">Open My team</a></div>
  ${strip}${body}${healthTable(intel.rate.risk.rows, (id) => pool.find((p) => p.id === id).x)}<div class="mdgrid2">${depthCard}${grades}</div>
  <p class="mute" style="margin-top:12px">Points use ${esc(mdScoreName(MDS.scoring))} scoring. Each day your best players with a game fill the 8 starting slots (PG, SG, G, SF, PF, F, C, UTIL); the rest sit on the bench and do not count. Played games use the box score; games to come use the projection × the chance he plays, from his injury status and durability, the same way a connected league’s weekly lineup does.</p>`;
}
// ---- Full board: rounds × teams ----
function mdFullBoard(st, idx) {
  const head = Array.from({ length: st.teams }, (_, i) => `<th class="${i + 1 === st.userTeam ? 'you' : ''}">${i + 1 === st.userTeam ? 'You' : 'T' + (i + 1)}</th>`).join('');
  const rows = [];
  for (let r = 1; r <= st.rounds; r++) {
    const cells = [];
    for (let t = 1; t <= st.teams; t++) {
      const pick = (r - 1) * st.teams + (r % 2 ? t : st.teams + 1 - t), p = idx.get(st.picks[pick - 1]);
      cells.push(`<td class="${t === st.userTeam ? 'you' : ''}${p ? '' : ' open'}"${p ? ` data-pid="${p.id}"` : ''}><small class="num">${pick}</small>${p ? `<b>${esc(lastName(p.x.p.name))}</b><span>${esc(p.x.p.team)} · ${esc(p.x.p.pos.join('/'))}</span>` : pick === st.picks.length + 1 ? '<b class="mute">On the clock</b>' : ''}</td>`);
    }
    rows.push(`<tr><th class="num">R${r}</th>${cells.join('')}</tr>`);
  }
  return `<section class="card mdfb"><header class="mdhd"><h2>Full draft board</h2><span class="mute">Snake order: odd rounds left to right, even rounds right to left</span></header><div class="mdfbw"><table class="mdfbt"><thead><tr><th></th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div></section>`;
}
// ---- Saved drafts ----
function mdSaved(st) {
  const cur = St.MOCKS.find((e) => e.id === MDS.savedId);
  const def = cur?.name ?? defaultName(st, monthDay(Date.now()));
  const sums = St.MOCKS.map((e) => ({ e, s: mdSummary(e.draft, e.scoring) }));
  const best = (f) => Math.max(...sums.filter((z) => z.s).map((z) => f(z.s)));
  const bW = best((s) => s.week), bF = best((s) => s.tot.fppg), bS = best((s) => s.tot.starters);
  const bR = best((s) => (s.intel.players.length ? s.intel.rate.score : -1));
  const markI = (v, b) => `<b class="num">${v}</b>${sums.length > 1 && v === b ? ' <span class="mdbest">Best</span>' : ''}`;
  const mark = (v, b) => `<span class="num">${f1(v)}</span>${sums.length > 1 && v === b && v > 0 ? ' <span class="mdbest">Best</span>' : ''}`;
  const row = ({ e, s }) => {
    const on = e.id === MDS.savedId, ren = St.MDREN === e.id;
    return `<tr class="${on ? 'mdcur' : ''}"><td>${ren ? `<input type="text" class="mdren" id="mdren" value="${esc(e.name)}" maxlength="60" aria-label="New name">` : `<b>${esc(e.name)}</b>${on ? ' <span class="mdbest cur">Loaded</span>' : ''}`}<br><small class="mute">${esc(`${e.draft.teams} teams · slot ${e.draft.userTeam} · ${e.draft.rounds} rounds · ${mdScoreName(e.scoring)}`)}</small></td>
      <td class="num">${s ? (s.at.done ? 'Complete' : `${s.at.pick - 1} / ${s.at.total}`) : '–'}</td><td class="num">${s ? mark(s.tot.fppg, bF) : '–'}</td><td class="num">${s ? mark(s.tot.starters, bS) : '–'}</td><td class="num">${s ? mark(s.week, bW) : '–'}</td><td class="num">${s?.intel.players.length ? `${markI(fmtScore(s.intel.rate.score), fmtScore(bR))} <small class="mute">${s.intel.rate.grade}</small>` : '–'}</td><td>${s?.intel.players.length ? `<span class="stp ${RK_CLS[s.intel.rate.risk.tier]}">${s.intel.rate.risk.label}</span> <small class="mute num">${s.intel.rate.risk.missed} g</small>` : '–'}</td><td class="mute">${esc(monthDay(e.at))}</td>
      <td class="mdacts">${ren ? `<button type="button" class="btn sm pri" data-mdrenok="${e.id}">Save name</button><button type="button" class="btn sm" data-mdrenx="1">Cancel</button>` : `<button type="button" class="btn sm${on ? '' : ' pri'}" data-mdload="${e.id}">${on ? 'Open' : 'Load'}</button><button type="button" class="btn sm" data-mdrename="${e.id}">Rename</button><button type="button" class="btn sm" data-mddel="${e.id}" aria-label="Delete ${esc(e.name)}">Delete</button>`}</td></tr>`;
  };
  return `<section class="card mdsv"><header class="mdhd"><h2>Save this draft</h2><span class="mute">Saved in this browser only, never on our servers</span></header>
  <form class="mdsform" id="mdsform"><input type="text" id="mdsname" value="${esc(def)}" maxlength="60" aria-label="Draft name"><button type="submit" class="btn pri">${cur ? 'Update saved draft' : 'Save draft'}</button></form></section>
  <section class="card mdsv"><header class="mdhd"><h2>Saved mock drafts</h2><span class="mute">${St.MOCKS.length} of ${SAVED_MAX}</span></header>
  ${St.MOCKS.length ? `<div class="tw"><table class="mdsvt"><thead><tr><th>Draft</th><th class="num">Picks</th><th class="num"${tipText('Projected FP/G of the whole roster under that draft’s scoring.')}>Roster FP/G</th><th class="num"${tipText('Projected FP/G of the eight starting slots as drafted.')}>Starters FP/G</th><th class="num"${tipText('Projected points this week (Mon–Sun): each day the best players with a game start; bench does not count.')}>Week proj.</th><th class="num"${tipText('Draft rating 0–100: value against the other teams, durability, positional balance and pick value.')}>Rating</th><th${tipText('Team injury risk and estimated games the roster misses over the rest of the season.')}>Injury risk</th><th>Saved</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${sums.map(row).join('')}</tbody></table></div>
  <p class="mute mdnote">Figures use today’s projections and schedule, so they move as the season goes on. “Best” marks the top draft in each column. Ratings compare each draft with the other teams in that draft.</p>` : '<p class="mute mdnone">No saved drafts yet. Save the one above to compare it with later drafts.</p>'}</section>`;
}
// A roster-insights player from a board row x and an evaluation n (the
// active, a preset's or a league's scoring).
function riP(x, n, extra = {}) {
  const a = St.B.avail?.[x.p.id];
  return { id: x.p.id, name: x.p.name, pos: x.p.pos, proj: n?.proj ?? 0, status: x.st, r: x.inp?.r ?? null, rookie: !!x.rookie, G: n?.G ?? null, E: n?.E ?? null, tg: a?.[0] ?? 0, gp: a?.[1] ?? 0, b2b: a?.[2] ?? 0, b2bPlayed: a?.[3] ?? 0, ...extra };
}
const RK_CLS = { low: 'ok', med: 'q', high: 'out' };
const gm = (v) => (v == null || !Number.isFinite(v) ? '–' : v >= 10 ? String(Math.round(v)) : v.toFixed(1));
export const riskPill = (k, short = false) => `<span class="stp ${RK_CLS[k.tier]} rkp"${tipText(`${k.label} injury risk: ${k.reason}. Est. games missed: ${gm(k.missed)}${k.G != null ? ` of ${k.G} left` : ''} (rest of season: current injury plus durability, as in the rankings).`)}>${short ? k.label : `${k.label} risk`}</span>`;
export const riskDot = (k) => `<i class="rkd rk-${k.tier}"${tipText(`${k.label} injury risk: ${k.reason}. Est. ${gm(k.missed)} games missed.`)} aria-label="${k.label} injury risk"></i>`;
// The summary card both pages use. title: 'Draft rating' or 'Roster strength'.
// Rating tile for a summary strip: a ring filled to the exact score
// (0.0–100.0) with the score inside and the letter beside it. The colour
// slides continuously red → amber → green with the score (no grade buckets).
const fmtScore = (v) => (Number.isFinite(+v) ? (+v).toFixed(1) : '–');
const rateColor = (sh) => { const t = Math.max(0, Math.min(1, +sh || 0)); return t < 0.5 ? `color-mix(in oklab, var(--q) ${Math.round(t * 200)}%, var(--dn))` : `color-mix(in oklab, var(--up) ${Math.round((t - 0.5) * 200)}%, var(--q))`; };
export function ratingKpi({ rate, title, ctxLine }) {
  const r = 22, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, rate.score)) / 100, sc = fmtScore(rate.score);
  return `<div class="kpi rkpi" style="--rg:${rateColor(rate.shade ?? v)}"${tipText(`${title} ${sc}/100 (${rate.grade}): ${Object.entries(rate.weights).map(([k, w]) => `${Math.round(w * 100)}% ${k} ${Math.round(rate.parts[k] * 100)}`).join(', ')}. The letter follows the score in even steps. ${ctxLine}`)} aria-label="${esc(title)}: ${sc} out of 100, ${rate.grade}"><span class="rring" aria-hidden="true"><svg width="56" height="56" viewBox="0 0 56 56"><circle cx="28" cy="28" r="${r}"/><circle class="on" cx="28" cy="28" r="${r}" stroke-dasharray="${(c * v).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 28 28)"/></svg><b class="num">${sc}</b></span><div><small>${esc(title)}</small><b class="rgrade">${rate.grade}</b><em>out of 100</em></div></div>`;
}
// Mock draft: the user's team rated against the other teams in the draft.
function mdIntel(st, pool, week = null) {
  const pickOf = new Map(st.picks.map((id, i) => [id, i + 1]));
  const players = draftRoster(st, pool).filter((s) => s.player).map((s) => riP(s.player.x, s.player.n, { slot: s.slot, pick: pickOf.get(s.player.id), rank: s.player.rank }));
  const idx = new Map(pool.map((p) => [p.id, p])), per = (t) => { const ps = st.picks.filter((_, i) => teamAt(st.teams, i + 1) === t).map((id) => idx.get(id)?.proj ?? 0); return ps.length ? ps.reduce((a, v) => a + v, 0) / ps.length : null; };
  const others = Array.from({ length: st.teams }, (_, i) => i + 1).filter((t) => t !== st.userTeam).map(per).filter((v) => v != null);
  const rate = rating(players, { teamProj: per(st.userTeam), baseline: others.length ? others.reduce((a, v) => a + v, 0) / others.length : null, teams: st.teams });
  return { players, rate };
}
// Per-player health table (mock breakdown).
function healthTable(rows, xOf) {
  const sorted = [...rows].sort((a, b) => ({ high: 0, med: 1, low: 2 })[a.k.tier] - ({ high: 0, med: 1, low: 2 })[b.k.tier] || (b.k.missed ?? 0) - (a.k.missed ?? 0));
  return `<section class="card lut"><header><h2>Roster health</h2><p class="mute">Injury risk and estimated games missed over the rest of the season (current injury + durability, as the rankings estimate it)</p></header><div class="tw"><table class="lkt rih"><thead><tr><th class="lc-s">Slot</th><th>Player</th><th>Status</th><th>Injury risk</th><th>Why</th><th class="num">Est. missed</th></tr></thead><tbody>${sorted.map(({ p, k }) => { const x = xOf(p.id); return `<tr class="p" data-pid="${p.id}" tabindex="0"><td>${slotBadge(p.slot)}</td><td><div class="pl">${avatar(x.p, 28)}<span class="nm">${esc(x.p.name)}</span><small class="mute">${esc(x.p.team)}</small></div></td><td>${stPill(x.st)}</td><td>${riskPill(k, true)}</td><td class="riwhy">${esc(k.reason)}</td><td class="num">${gm(k.missed)}${k.G != null ? `<small class="mute"> / ${k.G}</small>` : ''}</td></tr>`; }).join('')}</tbody></table></div></section>`;
}
// Connected league (My team): this team against the league, by the top
// `slots` projections (its starting lineup at full strength).
export function leagueIntel(V, T, W) {
  const today = W.days[W.days.findIndex((d) => d.date === St.TODAY)] ?? W.days[0];
  const slotOf = new Map((today?.rows ?? []).map((r) => [r.p.pid, r.slot]));
  const xOf = (pid) => St.R.find((x) => x.p.id === pid);
  const players = T.players.filter((p) => p.pid != null && xOf(p.pid)).map((p) => riP(xOf(p.pid), V.evals.get(p.pid), { slot: slotOf.get(p.pid) ?? p.slot ?? null }));
  const n = V.lg.slots || 10, strength = (t) => t.players.map((p) => V.evals.get(p.pid)?.proj ?? 0).sort((a, b) => b - a).slice(0, n).reduce((a, v) => a + v, 0);
  const others = V.lg.teams.filter((t) => String(t.id) !== String(T.id)).map(strength);
  const rate = rating(players, { teamProj: strength(T), baseline: others.length ? others.reduce((a, v) => a + v, 0) / others.length : null });
  return { players, rate, risk: new Map(rate.risk.rows.map((r) => [r.p.id, r.k])) };
}
// Draft room pieces. Available-players filter, search and sort: this visit only.
const MDF = { pos: '', q: '', sort: 'rank', dir: 'asc' };
const MD_SORT = {
  rank: { dir: 'asc', f: (p) => p.rank ?? 1e9 }, name: { dir: 'asc', s: true, f: (p) => p.x.p.name }, team: { dir: 'asc', s: true, f: (p) => p.x.p.team },
  pos: { dir: 'asc', s: true, f: (p) => p.x.p.pos.join('/') }, proj: { dir: 'desc', f: (p) => p.proj },
};
const relAgo = (t) => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
const mdTeam = (st, t, you = 'Team ' + t + ' (YOU)') => (t === st.userTeam ? you : 'Team ' + t);
// Seven picks around the current one: four before, two after.
function mdTicker(st, at, idx) {
  const cur = at.done ? at.total : at.pick, lo = Math.max(1, Math.min(cur - 4, at.total - 6)), hi = Math.min(at.total, lo + 6);
  const cards = [];
  for (let k = lo; k <= hi; k++) {
    const t = teamAt(st.teams, k), id = st.picks[k - 1], p = id != null ? idx.get(id) : null, now = k === cur && !at.done;
    cards.push(`<li class="mdtk${now ? ' now' : ''}${now && at.userTurn ? ' you' : ''}${p ? '' : ' open'}"${now ? ' aria-current="step"' : ''}><b class="num">${k}</b><span><small>${mdTeam(st, t)}</small><span class="mdtn">${p ? esc(lastName(p.x.p.name)) : '—'}</span></span></li>`);
  }
  return `<ol class="mdtick" aria-label="Picks ${lo} to ${hi}">${cards.join('')}</ol>`;
}
function mdBoard(st, at, pool) {
  const av = draftAvail(st, pool), q = MDF.q.trim().toLowerCase();
  const POSF = { PG: 'PG', SG: 'SG', SF: 'SF', PF: 'PF', C: 'C' };
  let list = av.filter((p) => (!MDF.pos || eligibleSlots(p.x.p.pos).has(POSF[MDF.pos])) && (!q || p.x.p.name.toLowerCase().includes(q) || p.x.p.team.toLowerCase() === q));
  const S = MD_SORT[MDF.sort] ?? MD_SORT.rank, k = MDF.dir === 'desc' ? -1 : 1;
  list = [...list].sort((a, b) => k * (S.s ? String(S.f(a)).localeCompare(String(S.f(b))) : S.f(a) - S.f(b)) || (a.rank ?? 1e9) - (b.rank ?? 1e9) || b.value - a.value);
  const shown = list.slice(0, 200), can = at.userTurn && !at.done;
  const th = (key, l, c = '') => { const on = MDF.sort === key; return `<th class="mds ${c}${on ? ' on' : ''}" data-mdsort="${key}" tabindex="0" aria-sort="${on ? (MDF.dir === 'asc' ? 'ascending' : 'descending') : 'none'}">${l}${on ? `<span aria-hidden="true">${MDF.dir === 'asc' ? ' ▲' : ' ▼'}</span>` : ''}</th>`; };
  const row = (p) => `<tr class="p" data-pid="${p.id}" tabindex="0"><td class="num">${p.rank ?? '–'}</td><td><div class="pl">${avatar(p.x.p, 28)}<span class="nm">${esc(p.x.p.name)}</span></div></td><td>${esc(p.x.p.team)}</td><td>${esc(p.x.p.pos.join(', '))}</td><td class="num">${f1(p.proj)}</td><td class="mdact"><button type="button" class="btn sm pri mddraft" data-draft="${p.id}"${can ? '' : ' disabled'} aria-label="Draft ${esc(p.x.p.name)}">Draft</button></td></tr>`;
  return `<section class="card mdav" aria-labelledby="mdavh"><header class="mdhd"><h2 id="mdavh">Available players <span class="num mute">(${av.length})</span></h2><label class="mdsrch"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" id="mdq" placeholder="Search available players..." aria-label="Search available players" value="${esc(MDF.q)}" autocomplete="off" spellcheck="false"></label></header>
  <div class="seg mdpos" id="mdpos" aria-label="Position"${tipText('Slots each player can fill. The NBA lists guards, forwards and centers, so a guard counts for PG and SG alike.')}>${[['', 'All'], ['PG', 'PG'], ['SG', 'SG'], ['SF', 'SF'], ['PF', 'PF'], ['C', 'C']].map(([v, l]) => `<button type="button" data-v="${v}" class="${MDF.pos === v ? 'on' : ''}" aria-pressed="${MDF.pos === v}">${l}</button>`).join('')}</div>
  <div class="mdtw"><table class="mdt"><thead><tr>${th('rank', 'Rank', 'num')}${th('name', 'Player')}${th('team', 'Team')}${th('pos', 'Pos')}${th('proj', 'Proj. FPPG', 'num')}<th><span class="sr">Draft</span></th></tr></thead><tbody>${shown.map(row).join('')}</tbody></table>${shown.length ? '' : '<div class="empty">No available players match.</div>'}</div>
  ${list.length > shown.length ? `<p class="mute mdmore">Showing the first ${shown.length} of ${list.length}. Search to find the rest.</p>` : ''}</section>`;
}
function mdRoster(st, pool) {
  const r = draftRoster(st, pool), n = r.filter((s) => s.player).length;
  return `<section class="card mdro" aria-labelledby="mdroh"><header class="mdhd"><h2 id="mdroh">My drafted roster</h2><span class="mdcnt num">${n} / ${st.rounds} filled</span></header><ul class="mdslots">${r.map((s) => {
    const p = s.player;
    return `<li${p ? ` data-pid="${p.id}" tabindex="0"` : ''}><b>${s.slot}</b>${p ? `<span class="pl">${avatar(p.x.p, 26)}<span class="nm">${esc(p.x.p.name)}</span>${riskDot(playerRisk(riP(p.x, p.n)))}</span><span class="mute">${esc(p.x.p.team)}</span><span class="mute">${esc(p.x.p.pos[0] ?? '')}</span><span class="num">${f1(p.proj)} <small class="mute">(proj.)</small></span>` : '<span class="mdempty">— Empty —</span>'}</li>`;
  }).join('')}</ul></section>`;
}
function mdRecent(st, idx, times) {
  const out = [];
  for (let i = st.picks.length - 1; i >= 0 && out.length < 8; i--) {
    const p = idx.get(st.picks[i]); if (!p) continue;
    const t = teamAt(st.teams, i + 1), rd = Math.ceil((i + 1) / st.teams);
    out.push(`<li data-pid="${p.id}" tabindex="0"><b class="num">${i + 1}</b><span class="mdrt">${t === st.userTeam ? 'You' : 'Team ' + t}</span><span class="pl">${avatar(p.x.p, 26)}<span><span class="nm">${esc(p.x.p.name)}</span> <span class="mute">(${esc(p.x.p.team)}, ${esc(p.x.p.pos.join('/'))})</span></span></span><span class="mute mdwhen">R${rd} · ${relAgo(times[i])}</span></li>`);
  }
  return `<section class="card mdrc" aria-labelledby="mdrch"><header class="mdhd"><h2 id="mdrch">Recent picks</h2></header>${out.length ? `<ul class="mdfeed">${out.join('')}</ul>` : '<p class="mute mdnone">No picks yet.</p>'}</section>`;
}
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
export function mockDraft() {
  const pool = draftPool(), idx = new Map(pool.map((p) => [p.id, p]));
  let st = restoreDraft(MDS.draft, pool);
  if (!st) st = advance(createDraft(MD_DEFAULTS), pool);
  // When each pick was made (for "R2 · 3 min ago"): picks without a time
  // are new, so they get now.
  const times = (Array.isArray(MDS.times) ? MDS.times : []).slice(0, st.picks.length);
  while (times.length < st.picks.length) times.push(Date.now());
  if (JSON.stringify(st) !== JSON.stringify(MDS.draft) || JSON.stringify(times) !== JSON.stringify(MDS.times)) { MDS.draft = st; MDS.times = times; saveMD(); }
  const vw = ['breakdown', 'board', 'saved'].includes(MDS.view) ? MDS.view : 'room';
  const at = draftStatus(st), sc = MDS.scoring && MDS.scoring !== 'active' ? MDS.scoring : 'active';
  const fld = (label, html) => `<span class="mdf"><span class="mdl">${label}</span>${html}</span>`;
  const opt = (v, text) => ({ v, text });
  const nextUser = st.picks.length < at.total ? snakeOrder(st.teams, st.rounds).find((o) => o.pick > st.picks.length && o.team === st.userTeam) : null;
  const badge = at.done ? '' : at.userTurn ? '<span class="mdturn" role="status">YOUR TURN</span>' : `<span class="mdturn wait">Team ${at.team} on the clock</span>`;
  St.view.innerHTML = `<div class="ph"><div><h1>Practice mock draft</h1><p>Build your roster in a simulated snake draft.</p></div></div>
  <div class="mdctl" role="group" aria-label="Draft settings">
  ${fld('Teams', dd('mdteams', { label: 'Teams', value: st.teams, opts: MD_TEAMS.map((n) => opt(n, String(n))) }))}
  ${fld('Rounds', dd('mdrounds', { label: 'Rounds', value: st.rounds, opts: MD_ROUNDS.map((n) => opt(n, String(n))) }))}
  ${fld('Draft slot', dd('mdslot', { label: 'Draft slot', value: st.slot, opts: [...Array.from({ length: st.teams }, (_, i) => opt(i + 1, String(i + 1))), opt('random', 'Random')], show: st.slot === 'random' ? `<span class="tn">Random <span class="tc">(${st.userTeam})</span></span>` : undefined }))}
  ${fld('Scoring', dd('mdscore', { label: 'Scoring', value: sc, cls: 'wide', opts: [{ v: 'active', text: 'Active preset', html: `<span class="tn">Active preset<small>${esc(scoreName())}, from your Scoring page</small></span>`, bhtml: '<span class="tn">Active preset</span>' }, ...PRESETS.filter((p) => p.w).map((p) => ({ v: p.id, text: p.name, html: `<span class="tn">${esc(p.name)}<small>${esc(p.note ?? '')}</small></span>`, bhtml: `<span class="tn">${esc(p.name)}</span>` }))] }))}
  <span class="fsp"></span><button type="button" class="btn" id="mdreset"${tipText('Start a new draft with these settings. Bots pick differently each time.')}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>Reset</button>
  </div>
  <div class="mdst"><h2>${at.done ? `Draft complete · ${at.total} picks` : `Round ${at.round} · Pick ${at.pick} of ${at.total}`}</h2>${badge ? `<span class="mdsep" aria-hidden="true"></span>${badge}` : ''}<span class="fsp"></span>${st.picks.some((_, i) => teamAt(st.teams, i + 1) === st.userTeam) ? (() => { const r = mdIntel(st, pool).rate; return `<button type="button" class="mdrate" id="mdrate"${tipText(`Draft rating ${fmtScore(r.score)}/100 (${r.grade}). Open the breakdown for the details.`)}><b class="num">${fmtScore(r.score)}</b> ${r.grade}</button>`; })() : ''}<span class="mute">You pick ${ordinal(st.userTeam)} of ${st.teams}${nextUser && !at.userTurn ? ` · next at pick ${nextUser.pick}` : ''}</span></div>
  <div class="mdvbar">${mdViews(St.MOCKS.length)}<span class="fsp"></span><span class="mute mdsvd" id="mdsvd" role="status">${MDS.savedId && St.MOCKS.some((e) => e.id === MDS.savedId) ? `Saved as “${esc(St.MOCKS.find((e) => e.id === MDS.savedId).name)}”` : ''}</span><button type="button" class="btn sm" id="mdsave"${tipText('Save this draft in this browser to load or compare it later.')}>${MDS.savedId && St.MOCKS.some((e) => e.id === MDS.savedId) ? 'Update save' : 'Save draft'}</button></div>
  ${vw === 'breakdown' ? mdBreakdown(st, pool) : vw === 'board' ? mdFullBoard(st, idx) : vw === 'saved' ? mdSaved(st) : `${mdTicker(st, at, idx)}
  <div class="mdgrid">${mdBoard(st, at, pool)}<div class="mdside">${mdRoster(st, pool)}${mdRecent(st, idx, times)}</div></div>`}`;
  const mk = (k) => (v) => { const o = { [k]: k === 'slot' && v === 'random' ? 'random' : +v }; if (k === 'teams' && st.slot !== 'random') o.slot = Math.min(+v, st.userTeam); newMock(o); };
  bindDD('mdteams', mk('teams')); bindDD('mdrounds', mk('rounds')); bindDD('mdslot', mk('slot'));
  bindDD('mdscore', (v) => { MDS.scoring = v; newMock(); });
  $('#mdreset').onclick = () => newMock();
  St.view.querySelectorAll('#mdview button').forEach((b) => (b.onclick = () => { MDS.view = b.dataset.v; St.MDREN = ''; saveMD(); route(true); St.view.querySelector(`#mdview [data-v="${MDS.view}"]`)?.focus(); }));
  $('#mdsave').onclick = () => { mdSaveCurrent(); route(true); $('#mdsave')?.focus(); };
  const rb = $('#mdrate'); if (rb) rb.onclick = () => { MDS.view = 'breakdown'; saveMD(); route(true); };
  if (vw === 'breakdown') {
    St.view.querySelectorAll('#mdday button').forEach((b) => (b.onclick = () => { St.MDDAY = b.dataset.d; route(true); St.view.querySelector(`#mdday [data-d="${St.MDDAY}"]`)?.focus(); }));
    const sb = $('#mdstar'); if (sb) sb.onclick = () => { const ids = draftRoster(st, pool).filter((s) => s.player).map((s) => s.player.id); starRoster(ids); route(true); $('#mdstar')?.focus(); };
  }
  if (vw === 'saved') {
    $('#mdsform').onsubmit = (e) => { e.preventDefault(); mdSaveCurrent($('#mdsname').value); route(true); };
    St.view.querySelectorAll('[data-mdload]').forEach((b) => (b.onclick = () => { const e = St.MOCKS.find((z) => z.id === b.dataset.mdload); if (!e) return; Object.assign(MDS, { draft: e.draft, scoring: e.scoring, times: e.times, savedId: e.id, view: 'room' }); saveMD(); route(true); }));
    St.view.querySelectorAll('[data-mdrename]').forEach((b) => (b.onclick = () => { St.MDREN = b.dataset.mdrename; route(true); const i = $('#mdren'); i?.focus(); i?.select(); }));
    const ren = (id) => { St.MOCKS = renameDraft(St.MOCKS, id, $('#mdren')?.value ?? ''); saveMOCKS(); St.MDREN = ''; route(true); };
    St.view.querySelectorAll('[data-mdrenok]').forEach((b) => (b.onclick = () => ren(b.dataset.mdrenok)));
    St.view.querySelectorAll('[data-mdrenx]').forEach((b) => (b.onclick = () => { St.MDREN = ''; route(true); }));
    const ri = $('#mdren'); if (ri) ri.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ren(St.MDREN); } else if (e.key === 'Escape') { St.MDREN = ''; route(true); } };
    St.view.querySelectorAll('[data-mddel]').forEach((b) => (b.onclick = () => { const e = St.MOCKS.find((z) => z.id === b.dataset.mddel); if (!e || !confirm(`Delete “${e.name}”? It is removed from this browser and cannot be brought back.`)) return; St.MOCKS = deleteDraft(St.MOCKS, e.id); if (MDS.savedId === e.id) MDS.savedId = ''; saveMOCKS(); saveMD(); route(true); }));
  }
  if (vw !== 'room') return;
  St.view.querySelectorAll('#mdpos button').forEach((b) => (b.onclick = () => { MDF.pos = b.dataset.v; route(true); St.view.querySelector(`#mdpos [data-v="${MDF.pos}"]`)?.focus(); }));
  const qi = $('#mdq'); qi.oninput = () => { MDF.q = qi.value; const c = qi.selectionStart; route(true); const n = $('#mdq'); n.focus(); n.setSelectionRange(c, c); };
  St.view.querySelectorAll('th[data-mdsort]').forEach((t) => {
    const go = () => { const k = t.dataset.mdsort; MDF.dir = MDF.sort === k ? (MDF.dir === 'asc' ? 'desc' : 'asc') : MD_SORT[k].dir; MDF.sort = k; route(true); St.view.querySelector(`th[data-mdsort="${k}"]`)?.focus(); };
    t.onclick = go; t.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  });
  St.view.querySelectorAll('[data-draft]').forEach((b) => (b.onclick = () => {
    const next = draftPlayer(st, pool, +b.dataset.draft);
    if (next === st) return;
    MDS.draft = next; saveMD(); route(true);
    St.view.querySelector('#mdq')?.value ? St.view.querySelector('#mdq').focus() : St.view.querySelector('[data-draft]:not([disabled])')?.focus({ preventScroll: true });
  }));
}
