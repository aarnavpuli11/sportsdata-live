// Draft hindsight card (lib/draft-hindsight.mjs): once a draft is over, the
// rounds where a clearly better player was still on the board. One card, two
// homes: the mock draft's Breakdown and My team's league roster. Like the
// other page modules, nothing here runs at load.
import { avatar, esc, f1, sd, tipText } from './ui-kit.mjs';
import { St } from './ui-state.mjs';
import { draftHindsight } from '../../lib/draft-hindsight.mjs';
import { teamAt } from '../../lib/mock-draft.mjs';
import { lgFetch, lgKey, route, scoreName } from './ui.mjs';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const who = (p, extra = '') => `<span class="pl" data-pid="${p.id}" tabindex="0" role="button">${avatar(p.x.p, 28)}<span class="dhn"><span class="nm">${esc(p.x.p.name)}</span><small class="mute">${esc(p.x.p.team)} · ${esc(p.x.p.pos.join('/'))} · <span class="num">${f1(p.value)}</span>${extra}</small></span></span>`;
// Why the swap: projection, games missed, and where he really went.
function why(r, teamName) {
  const out = [], g = r.missedLess == null ? 0 : Math.round(r.missedLess);
  if (Math.abs(r.projGain) >= 0.05) out.push(`${sd(r.projGain)} projected FP/G`);
  if (Math.abs(g) >= 1) out.push(`about ${Math.abs(g)} ${g > 0 ? 'fewer' : 'more'} game${Math.abs(g) === 1 ? '' : 's'} missed`);
  out.push(r.taken ? `went to ${esc(teamName(r.taken.team))} at pick ${r.taken.pick}` : 'nobody drafted him');
  return out.join(' · ');
}
function keep(r) {
  const n = r.alt ? esc(r.alt.x.p.name) : '';
  if (r.kind === 'best') return '<span class="dhok">Best player left</span>';
  if (r.kind === 'close') return `<span class="dhok">Good pick</span>: ${n} was only ${f1(r.gain)} higher`;
  if (r.kind === 'used') return `Keep: the better players left are already suggested (${n}, round ${r.altRound})`;
  if (r.kind === 'fit') return `Keep: ${n} was worth more but would not have improved this lineup`;
  if (r.kind === 'keeper') return 'Keeper, not a draft choice';
  return 'Not on the board, so there is nothing to compare';
}
// h: draftHindsight's answer. you: the visitor's own team (else teamTitle).
function card(h, { you = true, teamTitle = '', teamName, scoring, live }) {
  const n = h.swaps.length, judged = h.rows.filter((r) => r.kind !== 'keeper' && r.kind !== 'unknown').length;
  const Y = you ? 'You' : 'They';
  const sum = !judged ? 'None of these picks can be compared.' : n
    ? `<b>${n} of ${plural(judged, 'pick')}</b> had a clearly better player on the board. Making ${n === 1 ? 'that swap' : n === 2 ? 'both swaps' : `all ${n} swaps`}: <b class="up num">${sd(h.gain)}</b> total value, roster FP/G <span class="num">${f1(h.before.fppg)} → ${f1(h.after.fppg)}</span>.`
    : `<b>No clear misses.</b> At every pick ${you ? 'you' : 'they'} took the best player left, or one as good for this lineup.`;
  const head = (r) => `<span class="dhr"><b>R${r.round}</b><small class="mute num">pick ${r.pick}</small></span>`;
  const rows = h.rows.map((r) => (r.kind === 'swap'
    ? `<li class="dhs">${head(r)}<div class="dhp"><small class="mute">${Y} took</small>${who(r.player)}</div><div class="dhp to"><small class="mute">Better pick</small>${who(r.alt)}</div><span class="dhg num up"${tipText('Difference in rest-of-season value.')}>${sd(r.gain)}</span><p class="dhw mute">${why(r, teamName)}</p></li>`
    : `<li>${head(r)}<div class="dhp">${r.player ? who(r.player) : `<span class="mute">${esc(r.name ?? 'Unknown player')}</span>`}</div><p class="dhk mute">${keep(r)}</p></li>`)).join('');
  return `<section class="card dhc" id="dhind" tabindex="-1" aria-labelledby="dhindh"><header class="mdhd"><h2 id="dhindh">Draft hindsight${you ? '' : `: ${esc(teamTitle)}`}</h2><span class="mute">${esc(scoring)} scoring</span></header>
  <p class="dhsum">${sum}</p><ol class="dhl">${rows}</ol>
  <p class="mute mdnote">Value is the site’s rest-of-season value as of today${live ? ', so it already knows about injuries and breakouts since your league drafted' : ''}. A better pick was still undrafted at that pick, is suggested once only, and improves the lineup as a whole (starters count in full, bench half, no starting slot left empty). Everyone else’s picks are assumed to stay the same.${h.unmatched ? ` ${plural(h.unmatched, 'drafted player')} could not be matched to the board; after the first of those picks, only players seen going later in the draft are suggested.` : ''}</p></section>`;
}

// ---------- mock draft ----------
let MOCK = { pool: null, key: '', h: null };
export function mockHindsight(st, pool) {
  if (st.picks.length < st.teams * st.rounds) return null;
  const key = `${st.teams}:${st.userTeam}:${st.picks.join()}`;
  if (MOCK.pool !== pool || MOCK.key !== key) MOCK = { pool, key, h: draftHindsight({ team: st.userTeam, pool, picks: st.picks.map((id, i) => ({ pick: i + 1, round: Math.ceil((i + 1) / st.teams), team: teamAt(st.teams, i + 1), id })) }) };
  return MOCK.h;
}
export function mockHindsightCard(st, pool, scoring) {
  const h = mockHindsight(st, pool);
  return h ? card(h, { teamName: (t) => `Team ${t}`, scoring }) : '';
}

// ---------- connected league ----------
// The league's real draft (/api/league?…&draft=1), once per league per visit.
const LGDRAFT = new Map();   // league key -> { state: 'loading'|'ok'|'err', draft?, err? }
function loadDraft(l) {
  const k = lgKey(l);
  if (LGDRAFT.has(k)) return LGDRAFT.get(k);
  LGDRAFT.set(k, { state: 'loading' });
  lgFetch({ src: l.src, id: l.id, draft: '1' })
    .then((draft) => LGDRAFT.set(k, { state: 'ok', draft }))
    .catch((e) => LGDRAFT.set(k, { state: 'err', err: e.message }))
    .finally(() => { if (St.lgActive === k && location.hash === '#favorites') route(true); });
  return LGDRAFT.get(k);
}
const note = (text) => `<section class="card dhc" id="dhind"><header class="mdhd"><h2>Draft hindsight</h2></header><p class="mute mdnone">${text}</p></section>`;
// V: the league view (ui.mjs leagueView), T: the team shown, pts: a points league.
export function leagueHindsightCard(V, T, pts) {
  const d = loadDraft(V.l), D = d.draft;
  if (d.state === 'loading') return note('Loading your league’s draft…');
  if (d.state === 'err') return note(`Your league’s draft did not load: ${esc(d.err)}`);
  if (D.type === 'auction') return note('This league drafted by auction. Any team could bid on any player, so there is no “who was still available” at each pick to compare.');
  if (D.state !== 'done') return note(D.state === 'open' ? 'This shows the better picks you could have made once your league’s draft is finished.' : 'Your league app has no draft results for this season, so there is no pick order to check who was still available.');
  const memo = (V.hind ??= new Map()), id = String(T.id);
  if (!memo.has(id)) {
    const pool = (V.hindPool ??= St.R.map((x) => { const n = (pts ? V.evals.get(x.p.id) : null) ?? x.n; return { id: x.p.id, value: n.value, proj: n.proj, rank: n.eligible ? n.rank : null, pos: x.p.pos, n, x }; }));
    const h = draftHindsight({ picks: D.picks.map((p) => ({ ...p, id: p.pid })), team: T.id, pool, slots: D.slots.length ? D.slots : undefined });
    const names = new Map(D.picks.map((p) => [p.pick, p.name]));
    memo.set(id, h && { ...h, rows: h.rows.map((r) => ({ ...r, name: names.get(r.pick) })) });
  }
  const h = memo.get(id), you = V.me && id === String(V.me.id);
  if (!h) return note(`No draft picks on file for ${esc(T.name)}.`);
  return card(h, { you, teamTitle: T.name, teamName: (t) => V.team(t)?.name ?? `Team ${t}`, scoring: pts ? 'League' : scoreName(), live: true });
}
