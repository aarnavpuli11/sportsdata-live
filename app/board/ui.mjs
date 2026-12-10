import { registerCourt } from './court.mjs';
// SportsData Live browser app: the prototype's UI (index.html) on real data.
// Scoring and ranking run here, under the visitor's own scoring, from the
// cached board (/api/board); player details load on demand (/api/player/:id).
import { PRESETS, STATS, STAT_KEYS, DEFAULT_PRESET, fromPreset, normalizeProfile, syncPreset, lineFP, lineBreakdown, fpg, mpg, badges, encodeProfile, decodeProfile } from '../../lib/scoring.mjs';
import { rankAll, explain, statusLabel, TAG_LABEL } from '../../lib/ranking.mjs';
import { COLS, LINE_COLS, unpack, unpackInput, unpackLine } from '../../lib/board-format.mjs';
import { ZONES, zoneOf } from '../../lib/shots.mjs';
import { etDay, localDay, addDays, dayDiff, weekOf, countdown, localStamp, localShort, localClock, localZone, localGameWhen, gameDayName } from '../../lib/et.mjs';
import { nextUpdate } from '../../lib/schedule.mjs';
import { standings, winPct, projectLeague, leagueProfile, espnLeagueId, SLEEPER_USER, lineupWeek, slotRank } from '../../lib/league.mjs';
import { playProbs, fpSamples, lockCall } from '../../lib/lockin.mjs';
import { LEGENDS, LEGEND_BY_ID, legendSums, noBonus, untracked, perGameBreakdown } from '../../lib/history.mjs';
import { BRAND, THEME_KEY } from '../../lib/brand.mjs';
import { CONTACT_EMAIL, TOPICS, mailto } from '../../lib/contact.mjs';
import { benchmarks, benchContext, availability, posGroup } from '../../lib/benchmarks.mjs';
import { safeUrl } from '../../lib/links.mjs';
import { ITEM_KIND, CONFIDENCE } from '../../lib/news-items.mjs';
import { playerRisk, rating } from '../../lib/roster-insights.mjs';
import { TEAM_OPTIONS as MD_TEAMS, ROUND_OPTIONS as MD_ROUNDS, DEFAULTS as MD_DEFAULTS, createDraft, restore as restoreDraft, advance, status as draftStatus, snakeOrder, draftPlayer, roster as draftRoster, available as draftAvail, eligibleSlots, teamAt, savedList, saveDraft, renameDraft, deleteDraft, defaultName, monthDay, rosterTotals, dayLineup, depth, pickValue, SAVED_MAX } from '../../lib/mock-draft.mjs';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// fmt: exact points (single games, per-stat values). f1: every FP/G, value
// and per-game average on every page, so Rankings, Compare, cards and the
// drawer print the same figure. r1/d1 make "vs season" differences add up
// from the figures shown, not from unrounded values.
const fmt = (n) => (Number.isFinite(n) ? +n.toFixed(2) : 0);
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–');
const r1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : 0);
const d1 = (a, b) => { const d = r1(r1(a) - r1(b)); return `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}`; };
const avg = (a, f) => (a.length ? a.reduce((x, g) => x + f(g), 0) / a.length : 0);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dlabel = (iso) => { const d = new Date(iso + 'T12:00:00Z'); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
// Links we show: the allowlist in lib/links.mjs (x.com posts, NBA report PDFs,
// ESPN, nba.com, The Athletic, HoopsHype). Anything else is dropped.
// No link on file: send ESPN to its injuries page and a tracked reporter
// ("@handle") to their X profile, so every source opens somewhere real.
const ESPN_INJ = 'https://www.espn.com/nba/injuries';
const srcHref = (source, url) => safeUrl(url) ?? (source === 'ESPN' ? ESPN_INJ : /^@[A-Za-z0-9_]{1,15}$/.test(source ?? '') ? `https://x.com/${source.slice(1)}` : null);
const TIER = ['Official', 'Tier 1', 'Tier 2', 'Tier 3'];
const ext = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${label} (opens in a new tab)">${label}<span aria-hidden="true"> ↗</span></a>`;
const srcLine = (source, tier, url, at, short) => {
  if (!source) return '';
  const u = srcHref(source, url), name = esc(source);
  return `<small class="src">${u ? ext(u, name) : name}${source === 'ESPN' || (tier === 0 && /NBA/.test(source)) ? '' : ` · ${TIER[tier] ?? ''}`}${at ? ' · ' + (short ? etShort(at) : etTime(at)) : ''}</small>`;
};
// ---------- confidence labels and news items ----------
// Every claim on the site carries one label (wording in lib/news-items.mjs):
// Official = the NBA injury report; Reported = ESPN or a Tier 1-2 reporter;
// Rumor = trade talk, "per sources", Tier 3 accounts; Box-score signal.
const confOf = (source, tier) => (source === 'ESPN' ? 'reported' : tier === 0 ? 'official' : tier === 3 ? 'rumor' : 'reported');
const confChip = (c) => (CONFIDENCE[c] ? `<span class="cf ${c}" data-tip="${esc(CONFIDENCE[c].tip)}">${esc(CONFIDENCE[c].label)}</span>` : '');
// The headline links to its source when the link is one we show; otherwise
// plain text, marked so nobody hunts for a link that isn't there.
const headLink = (i) => {
  const u = safeUrl(i.url);
  return u ? ext(u, esc(i.headline)) : `${esc(i.headline)}<span class="mute nolink"> · no link on file</span>`;
};
// Source line for an item: the source (linked when we can), its tier, the time.
const itemSrc = (i, short) => {
  const u = srcHref(i.source, i.url), name = esc(i.source);
  return `<small class="src">${u ? ext(u, name) : name}${i.tier ? ` · ${TIER[i.tier]}` : ''}${i.at ? ' · ' + (short ? etShort(i.at) : etTime(i.at)) : ''}</small>`;
};
// News items from the board: [id, player, team, kind, confidence, source, tier, headline, url, at].
let ITEMS = [];
const unpackItems = (rows) => (rows ?? []).map(([id, pid, tid, kind, conf, source, tier, headline, url, at]) => ({ id, pid, tid, kind, conf, source, tier, headline, url, at }));
// Times of day print in the visitor's own zone, labelled: "Dec 6, 2:02 AM MST".
const etTime = (ts) => localStamp(ts);
// Today: "2:00 AM MST"; earlier: "Dec 5".
const etShort = (ts) => localShort(ts);
const gameWhen = (g) => localGameWhen(g);
const store = {
  get(k) { try { const v = localStorage.getItem(k) ?? localStorage.getItem(k.replace(/^sl-/, 'fhl-')); return JSON.parse(v); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } },
};
const WINS = ['L3', 'L5', 'L7', 'L14', 'Season'];
const ST = ['Healthy', 'Probable', 'Questionable', 'Doubtful', 'Out', 'Min restriction', 'Rest'];
const SINCE = { d1: '24h', d7: '7d' };

// ---------- state ----------
let B, TEAMS, PL, IN = {}, R = [], view;
// League day (Eastern), never the visitor's own date: slates, the lock-in
// week and "Today" all follow it. Re-read on every tick.
let TODAY = etDay();
let SCHED = new Map(); // team id -> [{ date, start, opp, home, status, b2b }]
let prof = normalizeProfile(store.get('sl-prof') ?? fromPreset(DEFAULT_PRESET));
// Starred players: numeric ids, saved under 'sl-stars'. Anything odd in
// storage (strings from an old build, junk) is cleaned on load.
const loadStars = () => new Set((Array.isArray(store.get('sl-stars')) ? store.get('sl-stars') : []).map(Number).filter((n) => Number.isInteger(n) && n > 0));
let stars = loadStars();
let F = Object.assign({ team: '', grp: '', status: '', win: 'L5', all: false, sort: 'rank', dir: null, since: 'd1', rview: 'list' }, store.get('sl-filters') || {});
// Lock-in page: its own sort (edge first) so it never fights the Rankings sort.
// fin / idle: show players with no games left / none this week (the old
// single "every" switch turned both on).
const LF = Object.assign({ sort: 'edge', dir: null, fin: false, idle: false }, store.get('sl-lockin') || {});
if ('every' in LF) { LF.fin = LF.idle = !!LF.every; delete LF.every; }
// Week shown (0 this week, −1 last, +1 next) and the day tile picked: this visit only.
let LW = 0, LD = '';
const saveLF = () => store.set('sl-lockin', LF);
// Durability & rookies page and All-time page: their own sorts and filters.
const DF = Object.assign({ sort: 'risk', dir: null, show: '', scope: 'all' }, store.get('sl-dur') || {});
// Hand-picked players the Durability summary counts ('Count: Hand-picked').
const DPICK = new Set((Array.isArray(store.get('sl-durpick')) ? store.get('sl-durpick') : []).filter(Number.isInteger));
const saveDPICK = () => store.set('sl-durpick', [...DPICK]);
const saveDF = () => store.set('sl-dur', DF);
const HF = Object.assign({ sort: 'fpg', dir: null, grp: '', era: '', active: true }, store.get('sl-legends') || {});
const saveHF = () => store.set('sl-legends', HF);
let cmp = store.get('sl-cmp') || null;
const saveF = () => store.set('sl-filters', F);
const details = new Map(); // player id -> detail (promise)
const scoreName = () => PRESETS.find((x) => x.id === prof.preset)?.name || 'Custom';
// Short form for the sidebar badge: "ESPN", "Yahoo", "Sleeper", "Custom".
const SHORT = { site: 'ESPN+', espn: 'ESPN', espnold: 'ESPN', sleeper: 'Sleeper', yahoo: 'Yahoo', yahoohs: 'Yahoo', nba: 'NBA', fd: 'FanDuel', dk: 'DK', cbs: 'CBS', fantrax: 'Fantrax' };
function paintScore() {
  const b = $('#sideScore'); if (!b) return;
  b.textContent = SHORT[prof.preset] ?? 'Custom';
  b.dataset.tip = `Active scoring: ${scoreName()}`;
  b.setAttribute('aria-label', `Active scoring preset: ${scoreName()}`);
}

// season: an earlier season for the player page's season picker; leave it
// out for the current one. Log rows carry the score, the opponent's id and
// whether he started after the box-score columns (lib/server/board.mjs).
const LOG_X = 7 + LINE_COLS.length;
function loadDetail(id, season = '') {
  const key = `${id}|${season}`;
  if (!details.has(key)) {
    const query = season ? { season } : { run: B.runs.now };
    details.set(key, fetch(`/api/player/${id}?${new URLSearchParams(query)}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && {
      ...d,
      log: d.log.map((a) => ({ date: a[0], opp: a[1], home: a[2], rest: a[3], dnp: !a[4], dnpReason: a[5], type: a[6], ...unpackLine(a, 7), ts: a[LOG_X] ?? null, os: a[LOG_X + 1] ?? null, oppId: a[LOG_X + 2] ?? null, starter: !!a[LOG_X + 3] })),
      past: d.past.map(([season, s]) => ({ season, ...unpack(s) })),
    }).catch(() => null));
  }
  return details.get(key);
}

// ---------- schedule (Eastern dates) ----------
// Each team's games around today, with back-to-back legs flagged: b2b 1 =
// first night (plays again tomorrow), 2 = second night (played yesterday).
function buildSched(games) {
  const m = new Map();
  for (const [date, start, home, away, status] of games) {
    (m.get(home) ?? m.set(home, []).get(home)).push({ date, start, opp: away, home: true, status });
    (m.get(away) ?? m.set(away, []).get(away)).push({ date, start, opp: home, home: false, status });
  }
  for (const list of m.values()) {
    const days = new Set(list.map((g) => g.date));
    for (const g of list) g.b2b = days.has(addDays(g.date, -1)) ? 2 : days.has(addDays(g.date, 1)) ? 1 : 0;
  }
  return m;
}
// Games still to come (today's count until they are final).
const nextGames = (teamId) => (SCHED.get(teamId) ?? []).filter((g) => g.date >= TODAY && g.status !== 3);
const triOf = (id) => TEAMS.get(id)?.tri ?? '';

// ---------- Sleeper lock-in (lib/lockin.mjs) ----------
// This week = Monday–Sunday, Eastern. Last = his newest game this week; the
// games left are his team's games after it. One game is worth his projection
// with his real recent spread; play chances come from his status.
// wk: another Monday–Sunday week for the lock-in page's week arrows (a past
// week comes out final, a later one all still to play).
function lockInfo(p, n, wk = weekOf(TODAY)) {
  const games = (SCHED.get(p.teamId) ?? []).filter((g) => g.date >= wk.start && g.date <= wk.end);
  const played = (p.recent || []).filter((l) => l.date >= wk.start && l.date <= wk.end);
  const lastG = played.at(-1), last = lastG ? lineFP(lastG, prof) : null;
  const left = games.filter((g) => g.date >= TODAY && g.status !== 3 && (!lastG || g.date > lastG.date));
  const xs = fpSamples((p.recent || []).map((l) => lineFP(l, prof)), n.proj * (1 + n.adj));
  const probs = playProbs(n.status, left.length, IN.now.get(p.id)?.r);
  return { ...lockCall({ last, left: left.length, probs, xs }), last, lastDate: lastG?.date ?? null, left: left.length, next: left[0] ?? null, wk: games.length, played: played.length };
}

// ---------- ranking under this visitor's scoring ----------
function rankAllUI() {
  TODAY = etDay();
  const nowR = rankAll([...IN.now.values()], prof);
  const thenIn = IN[F.since];
  const thenR = thenIn ? rankAll([...thenIn.values()], prof) : null;
  R = [];
  for (const [id, inp] of IN.now) {
    const p = PL.get(id);
    if (!p) continue;
    const n = nowR.get(id), o = thenR?.get(id) ?? null;
    const ex = B.extra[id] || {};
    // Every window comes from the ranking run's snapshot (same moment as the
    // value); runs from before L3/L7 rode along fall back to current windows.
    const wins = { ...inp.w, L3: inp.w.L3 ?? unpack(ex.L3), L7: inp.w.L7 ?? unpack(ex.L7) };
    const W = {}, M = {};
    for (const w of WINS) { W[w] = fpg(wins[w], prof); M[w] = mpg(wins[w]); }
    const why = o ? explain(n, o) : { delta: null, factors: [] };
    R.push({
      p, inp, n, o, W, M, wins,
      nRank: n.rank, oRank: o?.rank ?? null,
      delta: why.delta,
      factors: why.factors.map((f) => f.text),
      badges: badges(wins, prof).map((b) => [b.id.startsWith('role') ? 'role' : b.id, b.label]),
      st: n.status,
      lk: lockInfo(p, n),
    });
  }
  // Benchmarks (this season vs position, own last season, all-time) and
  // availability, all under this visitor's scoring.
  BCTX = benchContext(R.map((x) => ({ pos: x.p.pos, gp: x.inp.gp, mpg: x.inp.mpg, season: x.wins.Season })), prof);
  for (const x of R) {
    x.bm = benchmarks({ pos: x.p.pos, season: x.wins.Season, prev: x.inp.w.P1 }, prof, BCTX);
    const a = B.avail?.[x.p.id];
    x.av = availability({ tg: a?.[0] ?? 0, gp: a?.[1] ?? 0, b2b: a?.[2] ?? 0, b2bPlayed: a?.[3] ?? 0, r: x.inp.r, status: x.st });
    // Rookie = no past NBA seasons on file, so the engine assumes the 25+ MPG
    // median miss rate (about 21%) for his durability.
    x.rookie = !!x.inp.r_default;
  }
}
let BCTX = { pos: {}, hist: {} };
// '2026-27' -> '2025-26' (the season P1 covers).
const prevSeason = () => { const y = Number(String(B?.season ?? '').slice(0, 4)); return y ? `${y - 1}-${String(y).slice(2)}` : 'last season'; };
const GROUP = { G: 'guards', F: 'forwards', C: 'centers' };
// Signed benchmark delta cell text: "+3.2" / "−1.0", rounded like every FP/G.
const sd = (d) => { const v = r1(d); return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`; };
const bmCls = (b) => (b ? (r1(b.d) >= 0 ? 'up' : 'dn') : '');
const bmTip = (k, x) => {
  const b = x.bm?.[k], g = GROUP[x.bm?.group] ?? 'his position';
  if (!b) return tipText(k === 'prev' ? `No ${prevSeason()} games on file.` : 'Not enough games yet this season.');
  if (k === 'pos') return tipText(`Season ${f1(x.bm.cur)} FP/G vs ${f1(b.ref)}, the 2026-27 average of the ${b.n} ranked ${g}. Your scoring.`);
  if (k === 'prev') return tipText(`Season ${f1(x.bm.cur)} FP/G vs ${f1(b.ref)} in ${prevSeason()} (${b.gp} games). Your scoring.`);
  return tipText(`Season ${f1(b.cur)} FP/G vs ${f1(b.ref)}, the average of the ${b.n} all-time ${g} seasons on the All-time page. Bonuses left out on both sides (historical seasons have no game logs). Your scoring.`);
};
const bmCell = (k, x) => `<td class="num hm ${bmCls(x.bm?.[k])}"${bmTip(k, x)}>${x.bm?.[k] ? sd(x.bm[k].d) : '<span class="mute">–</span>'}</td>`;

// ---------- plain-language explanations (hover any stat) ----------
const WIN_WORDS = { L3: 'last 3 games', L5: 'last 5 games', L7: 'last 7 games', L14: 'last 14 games', Season: 'whole season' };
const WIN_N = { L3: 3, L5: 5, L7: 7, L14: 14 };
const TIPS = {
  rank: 'Where this player ranks for the rest of the season under your scoring. #1 is the most valuable player to have.',
  delta: () => `How many places the player moved in the rankings over the last ${F.since === 'd7' ? '7 days' : '24 hours'}. Green means up, red means down.`,
  value: 'Rest-of-season worth: the fantasy points per game we expect, lowered for injuries, news and games they will likely miss. Rankings are sorted by this.',
  fpg: (w) => `Fantasy points per game over the ${WIN_WORDS[w]}, counted with your scoring settings. Higher is better.`,
  win: (w) => w === 'Season'
    ? 'Season: every regular-season game played this season. FP/G and minutes are per-game averages with your scoring.'
    : `${w}: the ${WIN_WORDS[w]} each player actually played this regular season (games they sat out are skipped). FP/G and minutes are averages over those games, with your scoring.`,
  vsSeason: 'How this stretch compares with the season average. A plus means the player has been better lately.',
  season: 'Fantasy points per game across the whole season, with your scoring settings.',
  pts: 'Points scored per game this season.',
  reb: 'Rebounds per game this season: grabbing the ball after a missed shot.',
  ast: 'Assists per game this season: passes that lead straight to a teammate scoring.',
  stl: 'Steals: taking the ball away from the other team.',
  blk: 'Blocks: swatting away an opponent’s shot.',
  tov: 'Turnovers: losing the ball to the other team. These usually cost fantasy points.',
  fg: 'Field goals: shots made out of shots taken (free throws not included).',
  tp: '3-pointers made out of 3-pointers taken.',
  ft: 'Free throws made out of free throws taken.',
  fp: 'Fantasy points earned in that game with your scoring settings. Tap a game to see how they add up.',
  min: 'Minutes played per game this season. More minutes usually means more chances to score fantasy points.',
  minGame: 'Minutes played in that game.',
  last12: 'Fantasy points in each of the player’s last 12 games, oldest on the left, newest on the right.',
  gleft: 'Games their team has left this season. More games left means more chances to score for you.',
  trend: 'Short-term signals: Hot or Cold compares the last 5 games with the season; Role ↑ or ↓ means their minutes changed a lot.',
  status: 'Injury status from the official NBA report, ESPN or trusted reporters. Blank means healthy.',
  Hot: 'Hot: averaging at least 15% more fantasy points over the last 5 games than for the season.',
  Cold: 'Cold: averaging at least 15% fewer fantasy points over the last 5 games than for the season.',
  'Role ↑': 'Bigger role: playing at least 4 more minutes per game lately than for the season.',
  'Role ↓': 'Smaller role: playing at least 4 fewer minutes per game lately than for the season.',
  Out: 'Out: not playing. If no return date is given, we assume they miss the rest of the season.',
  Doubtful: 'Doubtful: unlikely to play in the next game.',
  Questionable: 'Questionable: might not play; usually decided close to game time.',
  Probable: 'Probable: expected to play.',
  Rest: 'Resting: sitting out a game to rest, not because of an injury.',
  'Min restriction': 'Minutes cap: expected to play, but for fewer minutes than usual.',
  new: 'New in the rankings since the earlier comparison.',
  bpos: 'Season FP/G minus the 2026-27 average of ranked players at the same position (guards, forwards or centers, by primary position). Your scoring.',
  bprev: () => `Season FP/G minus his own ${prevSeason()} FP/G. Your scoring.`,
  bhist: 'Season FP/G minus the average of the all-time seasons at his position on the All-time page. Bonuses left out on both sides, since historical seasons have no game logs. Your scoring.',
  gpd: 'Games played this regular season.',
  missed: 'Team games this season he was on the roster for but did not play (injury, rest, coach’s decision or inactive).',
  availp: 'Share of his team’s games this season that he played.',
  b2bp: 'Back-to-back rest rate: of his team’s second nights of back-to-backs this season, the share he sat out.',
  dur: 'Share of team games missed over the last 3 seasons. Rookies have none, so the ranking assumes the median of players averaging 25+ minutes (about 21%).',
  risk: 'Durability risk. High: out now, or missed 45%+ of games over 3 seasons (about the top eighth of ranked players). Medium: missed 30%+, sat half or more of 3+ back-to-back second nights, questionable or doubtful, or played under 75% of games this season. Low: none of these (the median ranked player misses about 23%).',
  raw: 'Season FP/G with your scoring, before any availability adjustment.',
  adj: 'Raw FP/G × (1 − durability haircut). Haircut = half his 3-season miss rate, capped at 15%: the same durability term the rankings use. Rookies: half of 21% = 10.5%.',
  hc: 'Durability haircut: min(15%, ½ × 3-season miss rate). The ranking takes this share off his remaining games.',
  thr: 'Lock-in threshold: the score where locking in and waiting are worth the same, given his games left this week, the chance he plays each one and his game-to-game spread. Your scoring.',
  edge: 'Lock-in edge: his newest game this week minus the threshold. Positive: lock it in. Negative: the games left are worth more on average, so wait.',
  wkg: 'Games left this week (Monday to Sunday, Eastern time) that he could still score in. After the slash: his team’s games this week.',
  last: 'Fantasy points in his newest game this week, with your scoring, and its date. It counts unless you lock in an earlier game.',
  avail: 'Availability from the official NBA injury report, ESPN or trusted reporters. Active: no injury listed (or probable).',
  wst: 'Where his week stands: Live (his team is playing now), Upcoming, Questionable or Doubtful for his next game, Out, Final (no games left; his score stands) or Idle (no games this week).',
  next: 'Next games, with tip-off times in your own time zone. B2B: a back-to-back, games on consecutive days; the second night carries rest risk.',
};
// Lock-in chip: LOCK / WAIT with the edge, FINAL when no games are left,
// "Lock ≥ x" before his first game of the week. Hover explains the numbers.
function lockChip(x) {
  const k = x.lk;
  if (!k || k.call === 'none') return '';
  const left = `${k.left} game${k.left === 1 ? '' : 's'} left this week`;
  if (k.call === 'final') return `<span class="lk fin"${tipText(`Final: no games left this week, so his newest game (${f1(k.last)} FP, ${dlabel(k.lastDate)}) stands.`)}>Final</span>`;
  if (k.call === 'next') return k.thr == null ? `<span class="lk nx"${tipText(`Not played yet this week and nothing to wait for after his next game (${left}), so that game is his score.`)}>Next counts</span>` : `<span class="lk nx"${tipText(`Not played yet this week. If his next game scores ${f1(k.thr)} FP or more, lock it in; otherwise wait (${left}). Your scoring.`)}>Lock ≥ ${f1(k.thr)}</span>`;
  if (k.thr == null) return `<span class="lk lock"${tipText(`Lock: he is not expected to play again this week (${left}), so keep ${f1(k.last)} FP.`)}>Lock</span>`;
  const e = `${k.edge >= 0 ? '+' : '−'}${Math.abs(k.edge).toFixed(1)}`;
  return `<span class="lk ${k.call}"${tipText(`${k.call === 'lock' ? 'Lock in' : 'Wait'}: newest game ${f1(k.last)} FP (${dlabel(k.lastDate)}) vs threshold ${f1(k.thr)} with ${left}. Edge ${e}. Your scoring.`)}>${k.call === 'lock' ? 'Lock' : 'Wait'} <b>${e}</b></span>`;
}
// ---------- lock-in page pieces ----------
// Live = the NBA marks the game in progress (status 2, refreshed by the live
// job every 15–30 minutes on game nights). No guessing from tip-off times:
// a game that tipped off may be over already.
const isLive = (g) => g.status === 2;
const WST_ORDER = { Live: 0, Questionable: 1, Doubtful: 1, Upcoming: 2, Out: 3, Final: 4, Idle: 5 };
const WST_TIP = {
  Live: 'His team is playing right now.',
  Upcoming: 'Games still to come this week.',
  Questionable: 'Questionable for his next game: might not play.',
  Doubtful: 'Doubtful for his next game: unlikely to play.',
  Out: 'Out: not expected to play. With no return date he is treated as out for the week.',
  Final: 'No games left for him this week: his newest game is his score.',
  Idle: 'His team has no games this week.',
};
function weekStatus(x, wk) {
  const k = x.lk, s = x.st?.status;
  const live = (SCHED.get(x.p.teamId) ?? []).some((g) => g.date >= wk.start && g.date <= wk.end && isLive(g));
  if (s === 'Out' && k.left) return 'Out';
  if (live) return 'Live';
  if (k.call === 'final' || (k.call === 'none' && k.wk)) return 'Final';
  if (k.call === 'none') return 'Idle';
  if (s === 'Questionable' || s === 'Doubtful') return s;
  return 'Upcoming';
}
const wstPill = (w) => `<span class="wkst ${w.toLowerCase()}"${tipText(WST_TIP[w])}>${esc(w)}</span>`;
// Availability: a coloured dot and Active / the status.
function availCell(st) {
  const s = st?.status ?? 'Healthy', ok = s === 'Healthy' || s === 'Probable';
  const cls = ok ? 'up' : s === 'Out' ? 'dn' : s === 'Doubtful' ? 'dbt' : s === 'Min restriction' ? 'min' : 'q';
  return `<span class="avl ${cls}"${s === 'Healthy' ? '' : stTip(st)}>${ok ? 'Active' : esc(s === 'Min restriction' ? 'Min cap' : s)}</span>`;
}
// "Dec 7 – 13", or "Nov 30 – Dec 6" across a month.
const wkLabel = (wk) => { const a = dlabel(wk.start), b = dlabel(wk.end); return a.split(' ')[0] === b.split(' ')[0] ? `${a} – ${b.split(' ')[1]}` : `${a} – ${b}`; };
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// Countdown to tip-off, filled in by tick(): "in 2h 14m", then "live".
const cdSpan = (g) => (g?.start ? `<span class="cd" data-cd="${esc(g.start)}"></span>` : '');
const b2bTag = (g) => (g.b2b ? `<em class="b2b${g.b2b === 2 ? ' b2' : ''}">B2B</em>` : '');
const oppTxt = (g) => `${g.home ? 'vs' : '@'} ${esc(triOf(g.opp))}`;
// Upcoming matchups for a card: the next game in full, then two more.
function sked(x) {
  const g = nextGames(x.p.teamId).slice(0, 3);
  if (!g.length) return `<div class="sk"${tip('next')}><span class="mute">No games in the next 10 days</span></div>`;
  const [a, ...rest] = g;
  return `<div class="sk"${tip('next')}><span class="g0"><b>${gameWhen(a)}</b> ${oppTxt(a)}${b2bTag(a)}${cdSpan(a)}</span>${rest.map((z) => `<span>${gameDayName(z)} ${oppTxt(z)}${b2bTag(z)}</span>`).join('')}</div>`;
}
// Next game for a table row.
function nextCell(x) {
  const g = nextGames(x.p.teamId)[0];
  return g ? `<span class="nxc">${oppTxt(g)} <small>${gameWhen(g)}</small>${b2bTag(g)}</span>` : '<span class="mute">–</span>';
}
// ` data-tip="…"` for any element; text is escaped.
const tip = (k, ...a) => { const t = typeof TIPS[k] === 'function' ? TIPS[k](...a) : TIPS[k]; return t ? ` data-tip="${esc(t)}"` : ''; };
const tipText = (t) => ` data-tip="${esc(t)}"`;
// Stat abbreviations shown as labels and column heads, explained on hover.
const ABBR = {
  GP: 'Games played.', MIN: 'Minutes per game.', MPG: 'Minutes per game.', PTS: 'Points per game.', PPG: 'Points per game.', REB: 'Rebounds per game.', RPG: 'Rebounds per game.',
  AST: 'Assists per game.', APG: 'Assists per game.', STL: 'Steals per game.', SPG: 'Steals per game.', BLK: 'Blocks per game.', BPG: 'Blocks per game.', TOV: 'Turnovers per game.',
  '3PM': '3-pointers made per game.', 'FG%': 'Field-goal percentage: made ÷ attempted.', '3P%': '3-point percentage: made ÷ attempted.', 'FT%': 'Free-throw percentage: made ÷ attempted.',
  'TS%': 'True shooting %: PTS ÷ (2 × (FGA + 0.44 × FTA)). Counts 3s and free throws, unlike FG%.', 'eFG%': 'Effective field goal %: (FGM + 0.5 × 3PM) ÷ FGA. A made 3 counts as 1.5 makes.',
  '3PA rate': 'Share of his field-goal attempts that are 3-pointers.', 'FP/G': 'Fantasy points per game with your scoring.', FP: 'Fantasy points in that game with your scoring.',
  FG: 'Field goals made-attempted.', '3P': '3-pointers made-attempted.', FT: 'Free throws made-attempted.', Pos: 'Primary position: G (guard), F (forward) or C (center).',
};
const abbr = (l) => (ABBR[l] ? tipText(ABBR[l]) : '');
// The same, for one game (game logs).
const abbrG = (l) => (ABBR[l] ? tipText(ABBR[l].replace(' per game', ' in the game')) : '');
// Shot-chart areas (lib/shots.mjs), as the NBA draws them.
const ZONE_TIP = { ra: 'within 4 ft of the rim (the arc under the basket).', paint: 'inside the painted lane, outside the restricted area.', mid: 'any 2-pointer outside the paint.', ab3: '3-pointers from the top of the arc and the wings.', c3: '3-pointers from the corners, the shortest 3 (22 ft).' };

// One player's rolling window on hover: games, the dates they cover, FP/G,
// minutes and the change vs season, all from the same numbers the page shows.
// Dates come from the player's recent games up to the ranking run.
let runDay = '';
function winTip(x, w) {
  const s = x.wins[w], gp = s?.gp ?? 0;
  if (!gp) return tipText(`${w}: no games played yet this regular season.`);
  const n = WIN_N[w], g = (x.p.recent || []).filter((l) => !runDay || l.date <= runDay);
  const span = n && g.length >= gp ? g.slice(-gp) : null;
  const range = span?.length ? ` (${dlabel(span[0].date)}${span.length > 1 ? ' – ' + dlabel(span.at(-1).date) : ''})` : '';
  const head = w === 'Season' ? `Season: ${gp} games played` : `${w}: last ${gp} game${gp === 1 ? '' : 's'} played${range}${gp < n ? `, only ${gp} so far` : ''}`;
  const vs = w === 'Season' ? '' : ` · ${d1(x.W[w], x.W.Season)} vs season (${f1(x.W.Season)})`;
  return tipText(`${head} · ${f1(x.W[w])} FP/G · ${f1(x.M[w])} min/G${vs}. Your scoring; games they sat out are skipped.`);
}
// Status chip hover: the plain meaning, plus a note when a return date is
// only an estimate (never printed as a date).
function stTip(s) {
  if (s.status === 'Out' && s.return_date && !s.return_confirmed) return tipText('Out. No return date has been confirmed by a source. The ranking uses the latest estimate for games missed; it is not shown as a date because it is not confirmed.');
  if (s.status === 'Out' && s.return_date) return tipText(`Out: a source has confirmed a return date (${statusLabel(s).replace('Out until ', '')}).`);
  return tip(s.status);
}

// ---------- small pieces ----------
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('');
// Real NBA headshot, hot-linked from the NBA CDN "latest" address: the NBA
// replaces the photo there when it publishes a new one, and browsers re-check
// it every 12 hours, so the site always shows the current headshot. Never
// copied or re-hosted. If it fails to load, the initials tile underneath shows.
const HEADSHOTS = true;
const shot = (p, big) => `https://cdn.nba.com/headshots/nba/latest/${big ? '1040x760' : '260x190'}/${encodeURIComponent(p.id)}.png`;
// Both sizes the NBA publishes; the browser fetches the large one only where
// the photo is shown big (hero, Compare, drawer) or on high-density screens.
const shotSet = (p) => `srcset="${shot(p)} 260w, ${shot(p, true)} 1040w"`;
// The large portrait in a card (Compare hero, podiums, spotlight, watchlist):
// its holder gets "ok" once it loads, which hides the initials under it; a
// missing photo (no NBA id, the NBA's silhouette, a failed load) keeps them.
const bigShot = (p) => (HEADSHOTS && p?.id && p.photo !== false ? `<img src="${shot(p, true)}" alt="" decoding="async" referrerpolicy="no-referrer" onload="this.parentNode.classList.add('ok')" onerror="this.remove()">` : '');
// Players the NBA has no photo for (its grey silhouette, flagged by the
// nightly photo check: p.photo === false) keep the plain initials tile.
function avatar(p, s = 84) {
  const f = `<span class="ini" style="font-size:${Math.round(s * 0.36)}px">${esc(initials(p.name))}</span>`;
  return `<span class="avw" style="width:${s}px;height:${s}px">${f}${HEADSHOTS && p.photo !== false ? `<img src="${shot(p)}" ${shotSet(p)} sizes="${Math.round(s * 1.37)}px" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="this.parentNode.classList.add('ok')" onerror="this.remove()">` : ''}</span>`;
}
// Places moved since the earlier run. No earlier run at all: show nothing;
// earlier run without this player: "new".
const dchip = (d) => (d === null ? (IN[F.since] ? `<span class="d nw"${tip('new')}>new</span>` : '') : d > 0 ? `<span class="d up"${tip('delta')}>+${d}</span>` : d < 0 ? `<span class="d dn"${tip('delta')}>−${-d}</span>` : `<span class="d eq"${tip('delta')}>0</span>`);
const stchip = (s) => (!s || s.status === 'Healthy' ? '' : `<span class="st ${esc(s.status.split(' ')[0])}"${stTip(s)}>${esc(s.status === 'Min restriction' ? 'Min cap' : s.status)}</span>`);
// One star button everywhere (cards, table rows, drawer, player page).
const starBtn = (p) => { const on = stars.has(p.id); return `<button type="button" class="star ${on ? 'on' : ''}" data-star="${p.id}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${esc(p.name)} ${on ? 'from' : 'to'} my team">★</button>`; };
// The player page's favourite button: bigger, with a label that follows .on.
const favBtn = (p) => { const on = stars.has(p.id); return `<button type="button" class="btn pfav ${on ? 'on' : ''}" data-star="${p.id}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${esc(p.name)} ${on ? 'from' : 'to'} my team"><span class="pfs" aria-hidden="true">★</span><span class="pfa"><span class="pfadd">Add to </span>My team</span><span class="pfo">On My team</span></button>`; };
// Position · jersey · team. The team shows as its logo with the nickname
// (cards, Compare) or full name (drawer, player page) instead of a tricode;
// tables keep the compact tricode column.
const metaRich = (p, full) => {
  const t = TEAMS.get(p.teamId), bits = [esc(p.pos.join('/')), p.num ? '#' + esc(p.num) : ''].filter(Boolean).join(' · ');
  return `<span class="meta">${bits}${t ? `${bits ? '<span aria-hidden="true"> · </span>' : ''}${logo(t.id, 14)}<span>${esc(full ? t.name : t.nick)}</span>` : ''}</span>`;
};
const pstat = (x, k) => (x.wins.Season?.gp ? x.wins.Season[k] / x.wins.Season.gp : 0);
const pct = (x, m, a) => (x.wins.Season?.[a] ? (x.wins.Season[m] / x.wins.Season[a]) * 100 : 0);

function area(p, W = 260, H = 46) {
  const g = (p.recent || []).slice(-12).map((l) => lineFP(l, prof));
  if (g.length < 2) return `<div class="area"></div>`;
  const mn = Math.min(...g, 0), mx = Math.max(...g, 1), y = (v) => H - 4 - ((v - mn) / (mx - mn || 1)) * (H - 10);
  const pts = g.map((v, i) => `${((i / (g.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`);
  return `<svg class="area" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" width="100%" aria-hidden="true"><polygon class="sparkFill" points="0,${H} ${pts.join(' ')} ${W},${H}" fill="currentColor" opacity=".07"/><polyline pathLength="1" points="${pts.join(' ')}" fill="none" stroke="#a1a1aa" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

function filtered(st = F) {
  const q = ($('#gsearch').value || '').trim().toLowerCase(), G = { g: 'G', f: 'F', c: 'C' }[F.grp];
  const list = R.filter((x) => (F.all || x.n.eligible)
    && (!q || x.p.name.toLowerCase().includes(q) || x.p.team.toLowerCase() === q || x.p.teamName.toLowerCase().includes(q))
    && (!F.team || x.p.team === F.team) && (!G || x.p.pos.includes(G))
    && (!F.status || x.st.status === F.status) && (!F.mine || stars.has(x.p.id)));
  return sortList(list, st);
}

// ---------- sorting ----------
// Each sort: the value to compare and its natural direction (the first click
// on a column uses it, the next click flips it). Unranked players and blank
// values always go last; ties fall back to value, then name.
const SEV = Object.fromEntries(['Out', 'Doubtful', 'Questionable', 'Min restriction', 'Rest', 'Probable', 'Healthy'].map((s, i) => [s, i]));
const SORTS = {
  rank: { l: 'Rank (value)', dir: 'asc', f: (x) => (x.n.eligible ? x.nRank : null) },
  value: { l: 'Value', dir: 'desc', f: (x) => x.n.value },
  delta: { l: 'Biggest risers', dir: 'desc', f: (x) => x.delta },
  name: { l: 'Name', dir: 'asc', f: (x) => x.p.name, s: true },
  team: { l: 'Team', dir: 'asc', f: (x) => x.p.team || null, s: true },
  pos: { l: 'Position', dir: 'asc', f: (x) => x.p.pos.join('/') || null, s: true },
  status: { l: 'Injury status', dir: 'asc', f: (x) => SEV[x.st.status] ?? 6 },
  win: { l: 'FP/G in window', dir: 'desc', f: (x) => (x.wins[F.win]?.gp ? x.W[F.win] : null) },
  season: { l: 'Season FP/G', dir: 'desc', f: (x) => (x.wins.Season?.gp ? x.W.Season : null) },
  pts: { l: 'Points per game', dir: 'desc', f: (x) => pstat(x, 'pts') },
  mpg: { l: 'Minutes', dir: 'desc', f: (x) => x.M.Season },
  trend: { l: 'Trend (L5 vs season)', dir: 'desc', f: (x) => (x.wins.L5?.gp && x.wins.Season?.gp ? x.W.L5 - x.W.Season : null) },
  gleft: { l: 'Games left', dir: 'desc', f: (x) => x.n.G },
  wkg: { l: 'Games left this week', dir: 'desc', f: (x) => x.lk.left },
  next: { l: 'Next game (soonest)', dir: 'asc', f: (x) => { const g = nextGames(x.p.teamId)[0]; return g ? Date.parse(g.start ?? g.date + 'T23:59:00Z') : null; } },
  edge: { l: 'Lock-in edge', dir: 'desc', f: (x) => x.lk.edge },
  thr: { l: 'Lock-in threshold', dir: 'desc', f: (x) => x.lk.thr },
  // The Rankings Lock-in column: players with an edge (played this week) by
  // edge, then the rest by the threshold the column shows ("Lock ≥ 63.2").
  lkc: { l: 'Lock-in (edge, then threshold)', dir: 'desc', f: (x) => (x.lk.edge != null ? 1e6 + x.lk.edge : x.lk.thr ?? null) },
  last: { l: 'Newest game this week (FP)', dir: 'desc', f: (x) => x.lk.last },
  star: { l: 'Starred', dir: 'desc', f: (x) => (stars.has(x.p.id) ? 1 : 0) },
  wst: { l: 'Weekly status', dir: 'asc', f: (x) => WST_ORDER[x.ws] ?? null },
  bpos: { l: 'vs position average', dir: 'desc', f: (x) => x.bm?.pos?.d ?? null },
  bprev: { l: 'vs last season', dir: 'desc', f: (x) => x.bm?.prev?.d ?? null },
  bhist: { l: 'vs all-time at position', dir: 'desc', f: (x) => x.bm?.hist?.d ?? null },
  // Durability & rookies
  gp: { l: 'Games played', dir: 'desc', f: (x) => B.avail?.[x.p.id]?.[1] ?? null },
  missed: { l: 'Games missed', dir: 'desc', f: (x) => (B.avail?.[x.p.id] ? x.av.missed : null) },
  availp: { l: 'Availability', dir: 'desc', f: (x) => x.av?.availPct },
  b2b: { l: 'B2B rest rate', dir: 'desc', f: (x) => x.av?.b2bRest },
  dur: { l: '3-season miss rate', dir: 'desc', f: (x) => x.inp.r },
  hc: { l: 'Durability haircut', dir: 'desc', f: (x) => x.av?.haircut ?? null },
  risk: { l: 'Durability risk', dir: 'desc', f: (x) => ({ high: 2, med: 1, low: 0 })[x.av?.risk] ?? null },
  raw: { l: 'Raw FP/G', dir: 'desc', f: (x) => (x.wins.Season?.gp ? x.W.Season : null) },
  adj: { l: 'Adjusted FP/G', dir: 'desc', f: (x) => (x.wins.Season?.gp ? x.W.Season * (1 - x.av.haircut) : null) },
};
// Sorts that only make sense on the Durability page stay out of the Board's
// "Sort by" menu.
const DUR_SORTS = new Set(['hc', 'gp', 'missed', 'availp', 'b2b', 'dur', 'risk', 'raw', 'adj', 'star', 'wst']);
// st: the sort state (F for Board/Rankings, LF for the Lock-in page).
const sortDir = (st = F) => (st.dir === 'asc' || st.dir === 'desc' ? st.dir : SORTS[st.sort]?.dir ?? 'desc');
function sortList(list, st = F) {
  const S = SORTS[st.sort] ?? SORTS.rank, k = sortDir(st) === 'asc' ? 1 : -1;
  const v = new Map(list.map((x) => [x, S.f(x)]));
  return list.sort((a, b) => {
    const va = v.get(a), vb = v.get(b), na = va == null || va === '', nb = vb == null || vb === '';
    if (na !== nb) return na ? 1 : -1;
    const c = na ? 0 : S.s ? String(va).localeCompare(String(vb)) : va - vb;
    return k * c || b.n.value - a.n.value || a.p.name.localeCompare(b.p.name);
  });
}
// Header click: same column flips direction, a new column starts natural.
const setSort = (key, st = F) => { if (!SORTS[key]) return; st.dir = st.sort === key ? (sortDir(st) === 'asc' ? 'desc' : 'asc') : null; st.sort = key; };
// Sortable header cell, shared by the Rankings and Lock-in tables.
const thS = (st, k, l, c = '', t = '') => { const on = st.sort === k, dir = sortDir(st); return `<th class="sort ${c} ${on ? 'on ' + dir : ''}" data-sort="${k}" tabindex="0" aria-sort="${on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}"${t}>${l}</th>`; };

// Player card for the board and My Team: who, rank, FP/G in the chosen
// window (vs season), last 12 games, then the box-score basics.
function card(x) {
  const p = x.p, n = x.n, fp = x.W[F.win], vs = r1(r1(fp) - r1(x.W.Season));
  const tags = [stchip(x.st), x.lk.call === 'final' ? '' : lockChip(x), ...x.badges.map((b) => `<span class="bd ${b[0]}"${tip(b[1])}>${esc(b[1])}</span>`)].filter(Boolean).join('');
  return `<article class="pc" data-pid="${p.id}" tabindex="0" aria-label="${esc(p.name)}">
  <div class="pt">${avatar(p, 48)}<div><h3>${esc(p.name)}</h3><small>${metaRich(p, false)}</small></div><div class="rk"><b${tip('rank')}><i>#</i>${n.eligible ? x.nRank : '–'}</b><span>${dchip(x.delta)}${starBtn(p)}</span></div></div>
  <div class="fpg"><div${winTip(x, F.win)}><small>FP per game · ${F.win}</small><b>${f1(fp)}</b>${F.win === 'Season' || !x.wins.Season?.gp ? '' : `<em class="${vs >= 0 ? 'up' : 'dn'}">${d1(fp, x.W.Season)} vs season</em>`}</div><div${tip('last12')}>${area(p, 120, 40)}</div></div>
  <dl class="sx"><div${tip('value')}><dt>Value</dt><dd>${f1(n.value)}</dd></div><div${tip('pts')}><dt>PTS</dt><dd>${f1(pstat(x, 'pts'))}</dd></div><div${tip('reb')}><dt>REB</dt><dd>${f1(pstat(x, 'reb'))}</dd></div><div${tip('ast')}><dt>AST</dt><dd>${f1(pstat(x, 'ast'))}</dd></div><div${tip('min')}><dt>MIN</dt><dd>${f1(x.M.Season)}</dd></div></dl>
  ${sked(x)}
  ${tags ? `<div class="pf">${tags}</div>` : ''}</article>`;
}

function table(list) {
  const th = (...a) => thS(F, ...a);
  return `<div class="tw"><table><thead><tr>${th('rank', '#', 'num', tip('rank'))}${IN[F.since] ? th('delta', 'Δ ' + SINCE[F.since], '', tip('delta')) : ''}${th('name', 'Player')}${th('team', 'Team')}${th('pos', 'Pos', 'hm')}${th('status', 'Status', '', tip('status'))}${th('value', 'Value', 'num', tip('value'))}${th('win', F.win + ' FP/G', 'num', tip('win', F.win))}${th('season', 'Season', 'num hm', tip('season'))}${th('bpos', 'vs Pos', 'num hm', tip('bpos'))}${th('bprev', 'vs ' + prevSeason().slice(2), 'num hm', tip('bprev'))}${th('bhist', 'vs All-time', 'num hm', tip('bhist'))}${th('mpg', 'MPG', 'num hm', tip('min'))}${th('trend', 'Trend', 'hm', tip('trend'))}<th class="hm"${tip('last12')}>Last 12 FP</th>${th('next', 'Next (ET)', 'hm', tip('next'))}${th('wkg', 'Wk', 'num hm', tip('wkg'))}${th('lkc', 'Lock-in', 'hm', tip('edge'))}${th('gleft', 'G left', 'num hm', tip('gleft'))}</tr></thead><tbody>
  ${list.map((x) => { const n = x.n, p = x.p; return `<tr class="p" data-pid="${p.id}" tabindex="0"><td class="num rk0">${n.eligible ? x.nRank : '–'}</td>${IN[F.since] ? `<td>${dchip(x.delta)}</td>` : ''}<td><div class="pl">${starBtn(p)}${avatar(p, 28)}<span class="nm">${esc(p.name)}</span></div></td><td>${esc(p.team)}</td><td class="hm">${esc(p.pos.join('/'))}</td><td>${stchip(x.st)}</td><td class="num"><b>${f1(n.value)}</b></td><td class="num"${winTip(x, F.win)}>${f1(x.W[F.win])}</td><td class="num hm"${winTip(x, 'Season')}>${f1(x.W.Season)}</td>${bmCell('pos', x)}${bmCell('prev', x)}${bmCell('hist', x)}<td class="num hm">${f1(x.M.Season)}</td><td class="hm">${x.badges.map((b) => `<span class="bd ${b[0]}"${tip(b[1])}>${esc(b[1])}</span>`).join('')}</td><td class="hm" style="width:96px">${area(p, 96, 24)}</td><td class="hm">${nextCell(x)}</td><td class="num hm">${x.lk.left}</td><td class="hm">${lockChip(x)}</td><td class="num hm">${n.G}</td></tr>`; }).join('')}</tbody></table>${list.length ? '' : '<div class="empty">No players match these filters.</div>'}</div>`;
}
// Lock-in table: who, availability, his week so far and what is left, then
// the threshold for the games he has left, the edge and the call. Sorted by
// edge by default; every header sorts.
function lockTable(list) {
  const th = (...a) => thS(LF, ...a), dash = '<span class="mute">–</span>';
  const fp = (k) => (k.last == null ? dash : `<b>${f1(k.last)}</b> <small class="mute">${dlabel(k.lastDate)}</small>`);
  return `<div class="tw lwt"><table class="lkt"><thead><tr>${th('rank', '#', 'num', tip('rank'))}${th('star', '<span aria-hidden="true">★</span><span class="sr">Starred</span>', 'lwsc', tipText('Starred players (My team): tap a star to add or remove. Starred players lead the Featured watchlist.'))}${th('name', 'Player')}${th('team', 'Team', 'hm')}${th('status', 'Availability', 'hm', tip('avail'))}${th('last', 'Latest fantasy score', 'num', tip('last'))}${th('wkg', 'Games remaining', 'num', tip('wkg'))}${th('next', 'Next matchup', 'hm', tip('next'))}${th('wst', 'Weekly status', '', tip('wst'))}${th('thr', 'Threshold', 'num', tip('thr'))}${th('edge', 'Edge', 'num', tip('edge'))}<th>Call</th></tr></thead><tbody>
  ${list.map((x) => { const k = x.lk, p = x.p; return `<tr class="p" data-pid="${p.id}" tabindex="0"><td class="num rk0">${x.n.eligible ? x.nRank : '–'}</td><td class="lwsc">${starBtn(p)}</td><td><div class="pl">${avatar(p, 28)}<span class="nm">${esc(p.name)}</span></div></td><td class="hm">${esc(p.team)}</td><td class="hm">${availCell(x.st)}</td><td class="num">${fp(k)}</td><td class="num">${k.left}<small class="mute">/${k.wk}</small></td><td class="hm">${k.next ? `<span class="nxc">${oppTxt(k.next)} <small>${gameWhen(k.next, TODAY)}</small>${b2bTag(k.next)}${cdSpan(k.next)}</span>` : dash}</td><td>${wstPill(x.ws)}</td><td class="num">${k.thr == null ? dash : f1(k.thr)}</td><td class="num ${k.edge == null ? '' : k.edge >= 0 ? 'up' : 'dn'}">${k.edge == null ? dash : `${k.edge >= 0 ? '+' : '−'}${Math.abs(k.edge).toFixed(1)}`}</td><td>${lockChip(x)}</td></tr>`; }).join('')}</tbody></table>${list.length ? '' : '<div class="empty">No players match these filters.</div>'}</div>`;
}

// ---------- dropdowns ----------
// One custom dropdown for every picker on the site (team, status, sort,
// scoring preset, Compare's player/season pickers): hairline border,
// rounded-md corners, a search box for long lists, and listbox keys:
// ↑ ↓ PgUp PgDn Home End move, Enter picks, Esc / Tab / a click outside
// close, and with no search box a letter jumps to the next match.
// opts: [{ v, text, html?, bhtml?, group?, disabled? }]; text is what
// search and type-ahead match (it may hold more than is shown).
const CHEV = '<svg class="chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
function dd(id, { label, value, opts, search = false, cls = '', show }) {
  const val = String(value ?? ''), cur = opts.find((o) => String(o.v) === val);
  let grp = null;
  const items = opts.map((o, i) => {
    const g = o.group && o.group !== grp ? `<li class="ddg" role="presentation">${esc(o.group)}</li>` : '';
    if (o.group) grp = o.group;
    return `${g}<li role="option" id="${id}-o${i}" data-v="${esc(o.v)}" data-t="${esc(String(o.text ?? '').toLowerCase())}" aria-selected="${String(o.v) === val}"${o.disabled ? ' aria-disabled="true"' : ''}>${o.html ?? `<span class="tn">${esc(o.text)}</span>`}</li>`;
  }).join('');
  const face = show ?? (cur ? cur.bhtml ?? cur.html ?? `<span class="tn">${esc(cur.text)}</span>` : `<span class="tn">${esc(label)}</span>`);
  return `<div class="dd ${cls}" id="${id}"><button type="button" class="sel ddb" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}: ${esc(cur?.text ?? 'none')}">${face}${CHEV}</button><div class="ddp" hidden>${search ? `<input type="search" class="dds" placeholder="Search" aria-label="Search ${esc(label)}" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="${id}-l">` : ''}<ul role="listbox" id="${id}-l" tabindex="-1" aria-label="${esc(label)}">${items}</ul><p class="dde" hidden>No matches</p></div></div>`;
}
// onPick(value) runs only for a new value; focus returns to the (re-drawn) button.
function bindDD(id, onPick) {
  const w = document.getElementById(id); if (!w) return;
  const btn = w.querySelector('.ddb'), pop = w.querySelector('.ddp'), ul = pop.querySelector('ul'), q = pop.querySelector('.dds'), none = pop.querySelector('.dde');
  const all = [...ul.querySelectorAll('li[role=option]')], ok = (li) => li.getAttribute('aria-disabled') !== 'true';
  const holder = q ?? ul;
  let vis = all.filter(ok), i = 0;
  const mark = () => {
    all.forEach((li) => li.classList.remove('act'));
    const li = vis[i];
    if (!li) { holder.removeAttribute('aria-activedescendant'); return; }
    li.classList.add('act'); holder.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' });
  };
  const filter = () => {
    const s = (q?.value ?? '').trim().toLowerCase();
    all.forEach((li) => (li.hidden = !!s && !li.dataset.t.includes(s)));
    ul.querySelectorAll('.ddg').forEach((g) => { let n = g.nextElementSibling, any = false; while (n && !n.classList.contains('ddg')) { if (!n.hidden) any = true; n = n.nextElementSibling; } g.hidden = !any; });
    vis = all.filter((li) => !li.hidden && ok(li)); i = 0; none.hidden = vis.length > 0; mark();
  };
  const away = (e) => { if (!w.contains(e.target) && !pop.contains(e.target)) close(false); };
  // While open, the menu lives on <body> (a glass card's backdrop-filter would
  // otherwise trap even a fixed element inside it) and is fixed to the viewport under its button, so no card
  // (each glass card is its own layer) can cover or clip it. Right-aligned
  // pickers (.dd.r) line up with the button's right edge; it opens upward
  // when there is more room above, and its list fits the window.
  const place = () => {
    if (!w.isConnected) { removeEventListener('scroll', place, true); removeEventListener('resize', place); pop.remove(); return; }
    if (pop.hidden) return;
    const r = btn.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, gap = 6, pad = 8;
    const wide = w.classList.contains('wide') ? 340 : 260, width = Math.min(Math.max(r.width, wide), vw - pad * 2);
    let left = w.classList.contains('r') ? r.right - width : r.left;
    left = Math.max(pad, Math.min(left, vw - width - pad));
    const below = vh - r.bottom - gap - pad, above = r.top - gap - pad, up = below < 220 && above > below;
    const room = Math.max(120, up ? above : below), head = q ? q.offsetHeight : 0;
    ul.style.maxHeight = Math.min(420, room - head - 2) + 'px';
    pop.style.cssText = `position:fixed;left:${Math.round(left)}px;width:${Math.round(width)}px;${up ? `bottom:${Math.round(vh - r.top + gap)}px;top:auto` : `top:${Math.round(r.bottom + gap)}px`}`;
    pop.classList.toggle('up', up);
    if (r.bottom < 0 || r.top > vh) close(false);
  };
  let shut = 0;
  const open = () => {
    clearTimeout(shut); pop.classList.remove('out'); document.body.append(pop); pop.hidden = false; w.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
    // Fix it under the button before anything highlights (and scrolls to) an
    // option: until then the menu sits at the end of <body>, so scrolling an
    // option into view would scroll the page and close the menu again.
    place();
    if (q) { q.value = ''; filter(); }
    i = Math.max(0, vis.findIndex((li) => li.getAttribute('aria-selected') === 'true')); mark(); holder.focus();
    setTimeout(() => document.addEventListener('pointerdown', away), 0);
    addEventListener('scroll', place, true); addEventListener('resize', place);
  };
  function close(focus = true) { removeEventListener('scroll', place, true); removeEventListener('resize', place); const home = () => { pop.hidden = true; pop.classList.remove('out', 'up'); pop.removeAttribute('style'); if (w.isConnected) w.append(pop); else pop.remove(); };
    if (calm()) home(); else { pop.classList.add('out'); shut = setTimeout(home, 120); } w.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away); if (focus) btn.focus(); }
  const pick = (li) => {
    if (!li || !ok(li)) return;
    close();
    if (li.getAttribute('aria-selected') === 'true') return;
    onPick(li.dataset.v);
    document.querySelector(`#${id} .ddb`)?.focus();
  };
  btn.onclick = () => (pop.hidden ? open() : close());
  btn.onkeydown = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } };
  ul.onclick = (e) => pick(e.target.closest('li[role=option]'));
  ul.onpointermove = (e) => { const j = vis.indexOf(e.target.closest('li[role=option]')); if (j >= 0 && j !== i) { i = j; mark(); } };
  const keys = (e) => {
    const k = e.key, typing = e.target === q, n = vis.length;
    if (k === 'ArrowDown') i = Math.min(n - 1, i + 1);
    else if (k === 'ArrowUp') i = Math.max(0, i - 1);
    else if (k === 'PageDown') i = Math.min(n - 1, i + 8);
    else if (k === 'PageUp') i = Math.max(0, i - 8);
    else if (!typing && k === 'Home') i = 0;
    else if (!typing && k === 'End') i = n - 1;
    else if (k === 'Enter' || (!typing && k === ' ')) { e.preventDefault(); e.stopPropagation(); pick(vis[i]); return; }
    else if (k === 'Escape' || k === 'Tab') { e.stopPropagation(); if (k === 'Escape') e.preventDefault(); close(k === 'Escape'); return; }
    else if (!typing && k.length === 1 && /\S/.test(k)) {
      const s = k.toLowerCase();
      for (let d = 1; d <= n; d++) { const j = (i + d) % n; if (vis[j].textContent.trim().toLowerCase().startsWith(s)) { i = j; break; } }
    } else return;
    e.preventDefault(); e.stopPropagation(); mark();
  };
  ul.onkeydown = keys;
  if (q) { q.onkeydown = keys; q.oninput = filter; }
}

// ---------- team picker ----------
// Official team logos, hot-linked from the NBA CDN like the headshots (never
// copied); a missing logo just leaves its slot blank. Set false to drop them.
const LOGOS = true;
const logo = (id, s = 20) => `<span class="tlogo" style="width:${s}px;height:${s}px">${LOGOS && id ? `<img src="/team-marks/${encodeURIComponent(id)}.svg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>`;
const teamName = (t) => `<span class="tn"><span class="tc">${esc(t.city)}</span> ${esc(t.nick)}</span>`;
// Teams with players on the board, by city ("Los Angeles Clippers" … ).
const teamList = () => { const on = new Set([...PL.values()].map((p) => p.teamId)); return [...TEAMS.values()].filter((t) => on.has(t.id)).sort((a, b) => a.name.localeCompare(b.name)); };
// Logo + city + nickname; the tricode only feeds the search ("bos" finds Boston).
const teamPicker = () => dd('tsel', {
  label: 'Team', value: F.team, search: true, cls: 'tsel',
  opts: [{ v: '', text: 'All teams', html: '<span class="tlogo"></span><span class="tn">All teams</span>', bhtml: '<span class="tn">Team: all</span>' },
    ...teamList().map((t) => ({ v: t.tri, text: `${t.name} ${t.tri}`, html: `${logo(t.id)}${teamName(t)}` }))],
});

const winSeg = () => `<div class="seg" id="win" aria-label="Rolling window">${WINS.map((w) => `<button type="button" data-v="${w}" class="${F.win === w ? 'on' : ''}" aria-pressed="${F.win === w}"${tip('win', w)}>${w}</button>`).join('')}</div>`;
const statusPicker = () => dd('status', { label: 'Status', value: F.status, opts: [{ v: '', text: 'Any status', bhtml: '<span class="tn">Status: any</span>' }, ...ST.map((s) => ({ v: s, text: s }))] });
const sortPicker = () => dd('sort', {
  label: 'Sort by', value: F.sort, cls: 'r',
  opts: Object.entries(SORTS).filter(([v]) => (v !== 'delta' || IN[F.since]) && !DUR_SORTS.has(v)).map(([v, s]) => ({ v, text: s.l, bhtml: `<span class="tn"><span class="tc">Sort</span> ${esc(s.l)}</span>` })),
});
// One filter bar per list: position, team, status, window, Δ period, then
// sort on the right. The Board shows the top `cap` cards (after the same
// filters and sort) and hands the rest to Rankings; Rankings adds a list /
// cards switch (`toggle`), saved with the other filters as F.rview.
const RVIEW = [['list', 'List', '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'], ['cards', 'Cards', '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>']];
const viewSeg = () => `<div class="seg vseg" id="rview" role="group" aria-label="Show players as">${RVIEW.map(([v, l, d]) => `<button type="button" data-v="${v}" class="${F.rview === v ? 'on' : ''}" aria-pressed="${F.rview === v}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>${l}</button>`).join('')}</div>`;
const allLink = (n) => `<a class="btn sm cta" href="#rankings">View full rankings <span class="mute num">${n}</span><span aria-hidden="true">→</span></a>`;
function playersSection(title, sub, mode, cap, toggle = false) {
  const list = filtered(), shown = cap ? list.slice(0, cap) : list;
  return `<div class="sh"><div><h2>${title}</h2><p>${sub}</p></div><div class="row"><span class="mute num">${cap && list.length > shown.length ? `Top ${shown.length} of ${list.length}` : `${list.length} players`}</span>${toggle ? viewSeg() : ''}${cap ? allLink(list.length) : ''}</div></div>
  <div class="fbar"><div class="seg" id="grp" aria-label="Position">${[['', 'All'], ['g', 'Guards'], ['f', 'Forwards'], ['c', 'Centers']].map(([v, l]) => `<button type="button" data-v="${v}" class="${F.grp === v ? 'on' : ''}" aria-pressed="${F.grp === v}">${l}</button>`).join('')}</div>
  ${teamPicker()}${statusPicker()}${winSeg()}
  ${IN.d1 || IN.d7 ? `<div class="seg" id="since" aria-label="Rank change since">${Object.entries(SINCE).map(([k, l]) => `<button type="button" data-v="${k}" class="${F.since === k ? 'on' : ''}" aria-pressed="${F.since === k}" ${IN[k] ? '' : 'disabled title="No ranking from that long ago yet"'}>Δ ${l}</button>`).join('')}</div>` : ''}
  <label class="tog"><input type="checkbox" id="all" ${F.all ? 'checked' : ''}>Unranked</label>
  <span class="fsp"></span>${sortPicker()}<button type="button" class="btn dirb" id="sdir" aria-label="Sort ${sortDir() === 'asc' ? 'ascending' : 'descending'}; switch direction"${tipText(sortDir() === 'asc' ? 'Ascending: lowest first. Click to flip.' : 'Descending: highest first. Click to flip.')}>${sortDir() === 'asc' ? '↑' : '↓'}</button></div>
  ${mode === 'grid'
    ? `<div class="grid${cap ? '' : ' gall'}">${shown.map(card).join('')}</div>${cap && list.length ? `<div class="more"><a class="btn" href="#rankings">View full rankings: all ${list.length} players →</a></div>` : ''}${list.length ? '' : '<div class="empty">No players match these filters.</div>'}`
    : table(shown)}`;
}

function bindSection() {
  const re = () => { saveF(); route(true); };
  view.querySelectorAll('#grp button').forEach((b) => (b.onclick = () => { F.grp = b.dataset.v; re(); }));
  view.querySelectorAll('#win button').forEach((b) => (b.onclick = () => { F.win = b.dataset.v; re(); }));
  view.querySelectorAll('#since button').forEach((b) => (b.onclick = () => { F.since = b.dataset.v; saveF(); rankAllUI(); route(true); }));
  // Header sorts: the Lock-in table keeps its own sort state.
  const st = view.querySelector('table.lkt') ? LF : view.querySelector('table.dut') ? DF : F, reS = () => { saveLF(); saveDF(); re(); };
  view.querySelectorAll('th[data-sort]').forEach((t) => {
    t.onclick = () => { setSort(t.dataset.sort, st); reS(); };
    t.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSort(t.dataset.sort, st); reS(); view.querySelector(`th[data-sort="${t.dataset.sort}"]`)?.focus(); } };
  });
  bindDD('tsel', (v) => { F.team = v; re(); });
  bindDD('status', (v) => { F.status = v; re(); });
  bindDD('sort', (v) => { F.sort = v; F.dir = null; re(); });
  const d = $('#sdir'); if (d) d.onclick = () => { F.dir = sortDir() === 'asc' ? 'desc' : 'asc'; re(); $('#sdir')?.focus(); };
  const a = $('#all'); if (a) a.onchange = (e) => { F.all = e.target.checked; re(); };
  view.querySelectorAll('#rview button').forEach((b) => (b.onclick = () => { if (F.rview === b.dataset.v) return; F.rview = b.dataset.v; re(); view.querySelector(`#rview button[data-v="${F.rview}"]`)?.focus(); }));
}

// ---------- comparison ----------
// A historical season shaped like a board row, so Compare can put it on
// either side. id 'h:<season id>'. Only Season exists; no value or rank.
function legendX(L) {
  const s = legendSums(L), f = fpg(s, prof), m = mpg(s);
  return {
    legend: L,
    p: { id: 'h:' + L.id, name: L.name, pos: [L.pos], team: L.team, num: '', photo: false },
    wins: { Season: s }, W: Object.fromEntries(WINS.map((w) => [w, f])), M: Object.fromEntries(WINS.map((w) => [w, m])),
    n: { value: null, eligible: false }, st: { status: 'Healthy' },
  };
}
const cmpId = (v) => (/^h:[a-z0-9]+$/.test(String(v)) ? String(v) : +v);
function cmpPair() {
  const el = R.filter((x) => x.n.eligible).sort((a, b) => a.nRank - b.nRank);
  let [a, b] = cmp || [el[0]?.p.id, el[1]?.p.id];
  const find = (id) => (typeof id === 'string' && id.startsWith('h:') ? (LEGEND_BY_ID.has(id.slice(2)) ? legendX(LEGEND_BY_ID.get(id.slice(2))) : null) : R.find((x) => x.p.id === id));
  return [find(a) || el[0], find(b) || el[1]];
}
// The head-to-head rows: [label, value fn, decimals (0 = percent), tip fn].
// Same numbers, same rounding and same window as the Rankings table; with a
// historical season on either side: whole seasons, bonuses left out on both
// sides (no game logs for old seasons), and no rest-of-season value.
function cmpRows(A, B2) {
  const hist = !!(A.legend || B2.legend), pnb = noBonus(prof);
  return hist
    ? [['FP/G', (x) => fpg(x.wins.Season, pnb), 1, () => tipText('Season fantasy points per game with your scoring, double-double, triple-double and 40/50-point bonuses left out on both sides: historical seasons have no game logs.')], ['MPG', (x) => x.M.Season, 1], ['PPG', (x) => pstat(x, 'pts'), 1], ['RPG', (x) => pstat(x, 'reb'), 1], ['APG', (x) => pstat(x, 'ast'), 1], ['SPG', (x) => pstat(x, 'stl'), 1], ['BPG', (x) => pstat(x, 'blk'), 1], ['FG%', (x) => pct(x, 'fgm', 'fga'), 0]]
    : [[`FP/G ${F.win}`, (x) => x.W[F.win], 1, (x) => winTip(x, F.win)], ['Value', (x) => x.n.value, 1, () => tip('value')], ['PPG', (x) => pstat(x, 'pts'), 1], ['RPG', (x) => pstat(x, 'reb'), 1], ['APG', (x) => pstat(x, 'ast'), 1], ['FG%', (x) => pct(x, 'fgm', 'fga'), 0], ['3P%', (x) => pct(x, 'tpm', 'tpa'), 0]];
}
// Player / season picker for one side of Compare: every player on the board
// (searchable by name or team), then the all-time seasons.
function cmpPicker(id, sel) {
  const tn = (t) => TEAMS.get(t)?.name ?? '';
  const opts = [
    ...R.slice().sort((x, y) => x.p.name.localeCompare(y.p.name)).map((x) => ({ v: String(x.p.id), group: `${B.season} players`, text: `${x.p.name} ${x.p.team} ${tn(x.p.teamId)}`, html: `${avatar(x.p, 20)}<span class="tn">${esc(x.p.name)}</span><small>${x.n.eligible ? '#' + x.nRank : ''}</small>`, bhtml: `<span class="tn">${esc(x.p.name)}</span>` })),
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
const lastName = (n) => n.split(/\s+/).slice(1).join(' ') || n;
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
    const t = x.legend ? null : TEAMS.get(x.p.teamId);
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
    return `<div class="cr${la ? ' la' : ''}${lb ? ' lb' : ''}"><span class="cv a"${t ? t(A) : ''}>${fmtv(a, dec)}</span><span class="tk l"><i style="--w:${w(a)}%"></i></span><span class="cl"${tipText(`${ABBR[l] ?? (l === 'Value' ? 'Rest-of-season value: projected FP/G × news × expected share of games played.' : name === 'Fantasy points' ? `Fantasy points per game${hist ? ', whole season, bonuses left out' : `, ${F.win} window`}.` : name)} The bracket is Player 1 minus Player 2: green ahead, red behind.`)}><b>${name}</b>${dl}</span><span class="tk"><i style="--w:${w(b)}%"></i></span><span class="cv b"${t ? t(B2) : ''}>${fmtv(b, dec)}</span></div>`;
  }).join('');
  return `<section class="card h2h"><header class="ch"><div><h3>Head-to-head (${hist ? 'whole seasons' : F.win})</h3><p class="csub">${esc(scoreName())} scoring${hist ? ', bonuses left out on both sides' : ''}</p></div><span class="h2lg" aria-hidden="true"><span><i class="w"></i>= higher (winner)</span><span><i></i>= lower</span></span></header><div class="crs">${body}</div></section>`;
}
// The trend chart rolls over the selected window (L5 = 5-game average,
// Season = season-to-date), so its last point matches the FP/G shown.
const rollN = () => WIN_N[F.win] ?? Infinity;
const rollTitle = () => (F.win === 'Season' ? 'Fantasy points, season-to-date average' : `Fantasy points, ${WIN_N[F.win]}-game rolling average (${F.win})`);
function trendCard(link) {
  const [A, B2] = cmpPair();
  if (!A || !B2) return '';
  if (A.legend || B2.legend) return splitCard(A, B2, link);
  return `<section class="card chartc"><h3>${rollTitle()}${link ? '<a href="#compare">Change players</a>' : ''}</h3><div class="lg"><span><i style="background:#4c8df6"></i>${esc(A.p.name)} <b class="num">${f1(A.W[F.win])}</b></span><span><i style="background:#71717a"></i>${esc(B2.p.name)} <b class="num">${f1(B2.W[F.win])}</b></span><span class="mute">${esc(scoreName())} scoring · regular season</span></div><div class="fig" id="trend"><p class="mute">Loading game logs…</p></div></section>`;
}
// Compare's chart card: the same rolling chart as the Board, in the bottom grid.
function cmpTrendCard(A, B2) {
  const [na, nb] = cmpNames(A, B2);
  return `<section class="card cgc"><header class="ch"><div><h3>Rolling fantasy point performance</h3><p class="csub">Game-by-game (${F.win === 'Season' ? 'season-to-date average' : `${WIN_N[F.win]}-game rolling average`})</p></div></header><div class="fig" id="trend"><p class="mute">Loading game logs…</p></div><div class="lg clg"><span><i style="background:#4c8df6"></i>${esc(na)} (${F.win} avg: <b class="num">${f1(A.W[F.win])}</b>)</span><span><i style="background:#71717a"></i>${esc(nb)} (${F.win} avg: <b class="num">${f1(B2.W[F.win])}</b>)</span></div></section>`;
}
// Stat sums the bottom cards read: the selected window, or the whole season
// for an all-time season (and for a player with no games in the window).
const cmpWin = (x) => (x.legend || !x.wins[F.win]?.gp ? 'Season' : F.win);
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
  const w = cmpWin(x), pool = R.filter((z) => z.n.eligible && z.wins[w]?.gp).map((z) => z.wins[w]), S = x.wins[w];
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
  return `<section class="card cgc"><header class="ch"><div><h3>Player profile</h3><p class="csub">Relative strengths (higher = further out)</p></div><span class="rlg"><span><i style="background:#4c8df6"></i>${esc(na)}</span><span><i style="background:#71717a"></i>${esc(nb)}</span></span></header><div class="rfig"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Percentiles, ${esc(na)} vs ${esc(nb)}: ${esc(sum)}">${rings}${spokes}${shape(sb, '#71717a', 'rb')}${shape(sa, '#4c8df6', 'ra')}${labels}</svg></div><p class="cnote">Percentile among this season's ranked players, ${hist ? 'whole seasons' : F.win + ' window'}. Hover a label for both numbers.</p></section>`;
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
  return `<section class="card cgc"><header class="ch"><div><h3>Efficiency breakdown (${hist ? 'whole seasons' : F.win})</h3></div></header><table class="ceff"><thead><tr><th>Metric</th><th class="num">${esc(na)}</th><th class="num">${esc(nb)}</th><th class="num"${tipText('Player 1 minus Player 2, in percentage points: green ahead, red behind.')}>Diff.</th></tr></thead><tbody id="effb">${effBody(A, B2)}</tbody></table><p class="cnote">eFG% and TS%: ${hist ? 'whole seasons' : F.win + ' window'}. USG%, AST% and REB%: this season, from team box scores${hist ? '; none for all-time seasons' : ''}.</p></section>`;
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
  const pnb = noBonus(prof), ba = perGameBreakdown(A.wins.Season, pnb), bb = perGameBreakdown(B2.wins.Season, pnb);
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
let ros = [];
// obsSink: where a player view (page or drawer) collects its own observers,
// so re-drawing one view leaves the other's charts alone.
let obsSink = null;
const obs = (el, fn) => { const r = new ResizeObserver(fn); r.observe(el); (obsSink ?? ros).push(r); };
// Crosshair and readout for a chart drawn in el (a .fig whose SVG is drawn in
// pixels). pts: [{ x, dots: [{ y, c }], html }] in x order. Follows the
// pointer to the nearest point; with the chart focused, ← → Home End step
// through games and Esc hides it. The readout is a live region.
function crosshair(el, pts, top, bottom) {
  const svg = el.querySelector('svg');
  if (!svg || !pts.length) return;
  const NS = 'http://www.w3.org/2000/svg', H = el.clientHeight, W = el.clientWidth;
  const g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'xh'); g.style.display = 'none'; svg.append(g);
  const box = document.createElement('div'); box.className = 'ctip'; box.setAttribute('aria-live', 'polite'); el.append(box);
  el.tabIndex = 0; el.classList.add('hov');
  let cur = -1;
  const show = (i) => {
    cur = i; const p = pts[i];
    const fresh = g.style.display === 'none';
    g.innerHTML = `<line x1="0" x2="0" y1="${top}" y2="${H - bottom}"/>${p.dots.map((d) => `<circle cx="0" cy="${d.y}" r="4" fill="${d.c}"/>`).join('')}`;
    g.classList.toggle('snap', fresh); g.style.transform = `translateX(${p.x}px)`;
    g.style.display = '';
    box.innerHTML = p.html; box.classList.add('on');
    const bw = box.offsetWidth, left = p.x + 12 + bw > W ? p.x - 12 - bw : p.x + 12;
    box.style.left = Math.max(0, left) + 'px'; box.style.top = top + 'px';
    el.querySelectorAll('[data-i]').forEach((r) => r.classList.toggle('hl', +r.dataset.i === i));
  };
  const hide = () => { cur = -1; g.style.display = 'none'; box.classList.remove('on'); el.querySelectorAll('.hl').forEach((r) => r.classList.remove('hl')); };
  const near = (cx) => { const x = cx - el.getBoundingClientRect().left; let b = 0; pts.forEach((p, i) => { if (Math.abs(p.x - x) < Math.abs(pts[b].x - x)) b = i; }); return b; };
  el.onpointermove = (e) => { const i = near(e.clientX); if (i !== cur) show(i); };
  el.onpointerleave = () => { if (document.activeElement !== el) hide(); };
  el.onfocus = () => show(cur >= 0 ? cur : pts.length - 1);
  el.onblur = hide;
  el.onkeydown = (e) => {
    const k = e.key, n = pts.length;
    const i = k === 'ArrowLeft' ? Math.max(0, cur - 1) : k === 'ArrowRight' ? Math.min(n - 1, cur + 1) : k === 'Home' ? 0 : k === 'End' ? n - 1 : null;
    if (k === 'Escape' && cur >= 0) { e.preventDefault(); e.stopPropagation(); hide(); return; }
    if (i == null) return;
    e.preventDefault(); e.stopPropagation(); show(i);
  };
}
const gameTxt = (z) => `${z.home ? 'vs' : '@'} ${esc(z.opp)}`;
async function drawTrend() {
  const el = $('#trend'); if (!el) return;
  const [A, B2] = cmpPair();
  const [da, db] = await Promise.all([loadDetail(A.p.id), loadDetail(B2.p.id)]);
  if (!el.isConnected) return;
  // Games up to the ranking run only, so the last point is the same window
  // the FP/G figures use.
  const N = rollN();
  const roll = (d) => { const g = (d?.log || []).filter((z) => !z.dnp && z.type === 'regular' && (!runDay || z.date <= runDay)), f = g.map((z) => lineFP(z, prof)); return g.map((z, i) => ({ d: z.date, v: avg(f.slice(Number.isFinite(N) ? Math.max(0, i - N + 1) : 0, i + 1), (q) => q), fp: f[i], min: z.minutes, opp: z.opp, home: z.home })); };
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
  const set = (i) => (v) => { const c = [A?.p.id, B2?.p.id]; c[i] = cmpId(v); cmp = c; store.set('sl-cmp', cmp); route(true); };
  bindDD('ca', set(0)); bindDD('cb', set(1));
  bindExport(view, cmpExport);
  view.querySelectorAll('#cmpwin #win button').forEach((w) => (w.onclick = () => { F.win = w.dataset.v; saveF(); route(true); }));
}

// ---------- pages ----------
// Quick picker: the presets with numbers, plus the current one when it has
// none (Custom, CBS, Fantrax) so the picker always shows what is in use.
const presetSelect = () => dd('qpre', {
  label: 'Scoring', value: prof.preset, cls: 'r wide',
  opts: PRESETS.filter((p) => p.w || p.id === prof.preset).map((p) => ({ v: p.id, text: p.name, disabled: !p.w, html: `<span class="tn">${esc(p.name)}<small>${esc(p.note ?? '')}</small></span>`, bhtml: `<span class="tn"><span class="tc">Scoring</span> ${esc(p.name)}</span>` })),
});
const bindPreset = () => bindDD('qpre', (v) => { prof = fromPreset(v); basePreset = prof.preset; commit(); route(true); });
// Compact wire above the rankings table: newest injury-report and reporter
// items for ranked players, one per player, each with its source tag.
function wireItems() {
  const byId = new Map(R.map((x) => [x.p.id, x])), items = [];
  for (const [pid, source, tier, status, ret, cap, tags, url, at, conf] of B.news ?? []) {
    const x = byId.get(pid);
    if (x) items.push({ x, source, tier, url, at, st: status ? { status, return_date: ret, return_confirmed: !!conf, cap } : null, tags });
  }
  for (const x of R) {
    const s = B.src?.[x.p.id];
    if (s && x.n.eligible && x.st.status !== 'Healthy') items.push({ x, source: s[0], tier: s[1], url: s[2], at: s[3], st: x.st, tags: [] });
  }
  // Trade talk, early signals and stories about ranked players.
  for (const it of ITEMS) { const x = it.pid && byId.get(it.pid); if (x) items.push({ x, item: it, source: it.source, tier: it.tier, url: it.url, at: it.at }); }
  const seen = new Set();
  const list = items.sort((a, b) => (Date.parse(b.at ?? 0) || 0) - (Date.parse(a.at ?? 0) || 0) || b.x.n.value - a.x.n.value)
    .filter((i) => !seen.has(i.x.p.id) && seen.add(i.x.p.id)).slice(0, 8);
  return list;
}
function wire() {
  const list = wireItems();
  if (!list.length) return '';
  const what = (i) => i.item
    ? `${esc(ITEM_KIND[i.item.kind] ?? '')}: ${headLink(i.item)}`
    : [i.st ? `<span class="st ${esc(i.st.status.split(' ')[0])}"${stTip(i.st)}>${esc(statusLabel(i.st))}</span>` : '', ...i.tags.map((t) => esc(TAG_LABEL[t] ?? t))].filter(Boolean).join(' · ');
  const chip = (i) => confChip(i.item ? i.item.conf : confOf(i.source, i.tier));
  return `<section class="wire" aria-label="Injury and news wire"><header><h2>Injury and news wire</h2><span class="mute">NBA report · ESPN · reporters · box scores</span><a href="#news">All news</a></header>
  <ol>${list.map((i) => `<li data-pid="${i.x.p.id}">${avatar(i.x.p, 28)}<b><span class="wn">${esc(i.x.p.name)}</span><span class="mute">${esc(i.x.p.team)}</span>${chip(i)}</b><span class="what"${i.item ? ` title="${esc(i.item.headline)}"` : ''}>${what(i)}</span>${i.item ? itemSrc(i.item, true) : srcLine(i.source, i.tier, i.url, i.at, true)}</li>`).join('')}</ol></section>`;
}
// ---------- overview (v1.1.0): hero, summary strip, widgets ----------
// Real data only. "My team" is the starred players (saved in this browser);
// league figures (rank, record, matchup, standings, activity) need a league
// data source the site does not have yet, so those widgets show an empty state.
const DI = {
  ball: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.6 5.6c3.5 3 3.5 9.8 0 12.8M18.4 5.6c-3.5 3-3.5 9.8 0 12.8"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
  bars: '<path d="M5 20V12M10 20V6M15 20v-9M20 20V4"/>',
  trend: '<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  pct: '<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a5.5 5.5 0 0 1 3.5 6"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8 5.7-5.8"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  live: '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  chl: '<path d="m15 6-6 6 6 6"/>',
  cap: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c2 2 10 2 12 0v-5M22 9v6"/>',
  warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  chr: '<path d="m9 6 6 6-6 6"/>',
};
const dic = (k, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DI[k]}</svg>`;
const NOLEAGUE = 'Connect a Sleeper or public ESPN league to fill this in.';
const ago = (at) => { const ms = Date.now() - Date.parse(at); if (!Number.isFinite(ms)) return ''; return ms < 90e3 ? 'just now' : ms < 3600e3 ? `${Math.round(ms / 60e3)} min ago` : ms < 48 * 3600e3 ? `${Math.round(ms / 3600e3)}h ago` : `${Math.round(ms / 864e5)}d ago`; };
const more = (href, label) => href ? `<a class="vall" href="${href}">${label} ${dic('arrow', 14)}</a>` : `<span class="vall off" aria-disabled="true"${tipText(NOLEAGUE)}>${label} ${dic('arrow', 14)}</span>`;
const nol = (msg) => `<div class="nol">${dic('link', 20)}<b>No league connected</b><span>${msg}</span>${lgOpenBtn()}</div>`;
function bmwHero() {
  const top = R.filter(x => x.n.eligible).sort((a,b) => a.nRank-b.nRank).slice(0,3);
  const shots = top.map(({p,n,nRank}) => {
    const photo = HEADSHOTS && p.photo !== false
      ? `<img class="leaderPhoto" onload="this.classList.add('ready')" src="${shot(p)}" data-hi="${shot(p,true)}" alt="" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
    const team = esc(p.team || triOf(p.teamId));
    return `<button type="button" class="leader" data-open="${p.id}" data-rank="${nRank}" aria-label="Rank ${nRank}, ${esc(p.name)}, ${team}, value ${f1(n.value)}. Open profile">
      <span class="leaderArt" aria-hidden="true">
        <span class="leaderMark">${logo(p.teamId,180)}</span>
          ${photo}
      </span>
      <span class="leaderBody"><strong>${esc(p.name)}</strong><small>#${nRank} · ${team} · ${f1(n.value)}</small></span>
    </button>`;
  }).join('');

  return `<section class="bmw" aria-labelledby="bmw-h"><svg class="silk" viewBox="0 0 1200 230" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="fold" x1="0" y1="0" x2=".34" y2="1"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".65" stop-color="#fff" stop-opacity=".035"/><stop offset=".96" stop-color="#fff" stop-opacity=".13"/><stop offset="1" stop-color="#fff" stop-opacity=".24"/></linearGradient><linearGradient id="sweep" x1="0" y1="0" x2=".94" y2=".38"><stop stop-color="#fff" stop-opacity=".24"/><stop offset=".36" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path fill="url(#fold)" d="M260 230C440 60 600 168 725 0H440L260 230Z"/><path fill="url(#fold)" d="M480 228C770 5 922 201 1115 0H650Z"/><path fill="url(#sweep)" d="M930 230Q1040 98 1220 47V230Z"/><path fill="url(#sweep)" opacity=".5" d="M550 230Q692 148 727 0Q689 152 810 230Z"/></svg><div class="bmt"><p class="bml">Fantasy basketball</p><h1 id="bmw-h">Build. Manage. Win.</h1><p class="bms">Track your roster and see how injuries and your scoring rules shape the rankings.</p><div class="row"><a class="btn pri" href="#favorites">My Team ${dic('arrow', 16)}</a><a class="btn" href="#rankings">Player Rankings</a></div></div><div class="leaders" role="group" aria-label="Top ranked players"><div class="leaderGrid">${shots}</div></div></section>`;
}
// ---------- connected leagues (lib/league.mjs, /api/league) ----------
// Sleeper (by username) and public ESPN leagues, saved in this browser only
// ('sl-leagues': [{ src, id, team, name, teamName }], 'sl-league': active
// 'src:id'). The league's own scoring drives its projection; the visitor's
// scoring settings are left alone unless they press "Use this league's scoring".
const lgKey = (l) => `${l.src}:${l.id}`;
const okLeague = (l) => l && (l.src === 'sleeper' || l.src === 'espn') && /^\d{1,25}$/.test(String(l.id)) && l.team != null;
let LEAGUES = (Array.isArray(store.get('sl-leagues')) ? store.get('sl-leagues') : []).filter(okLeague);
let lgActive = LEAGUES.some((l) => lgKey(l) === store.get('sl-league')) ? store.get('sl-league') : '';
let myView = store.get('sl-myteam') === 'league' ? 'league' : 'stars';
// Which team's roster My Team shows in league view: any team in the league
// (yours by default), for this visit only. k is the league it belongs to.
let LT = { k: '', id: '' };
// Star a whole roster at once: every player on it that is on the board. Already
// all starred: unstar them instead. Returns how many changed.
function starRoster(ids, on = !ids.every((id) => stars.has(id))) {
  let n = 0;
  for (const id of ids) if (on !== stars.has(id)) { on ? stars.add(id) : stars.delete(id); n++; }
  if (n) { store.set('sl-stars', [...stars]); paintStars(); }
  return n;
}
const boardIds = (team) => [...new Set((team?.players ?? []).map((p) => p.pid).filter((id) => id != null && R.some((x) => x.p.id === id)))];
let lgNote = '';
const saveLeagues = () => { store.set('sl-leagues', LEAGUES); store.set('sl-league', lgActive); };
const curLeague = () => LEAGUES.find((l) => lgKey(l) === lgActive) ?? null;
const LGDATA = new Map();   // key -> { state: 'loading'|'ok'|'err', lg?, err? }
const SRC_NAME = { sleeper: 'Sleeper', espn: 'ESPN' };
async function lgFetch(q) {
  const r = await fetch(`/api/league?${new URLSearchParams(q)}`);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'The league could not be loaded.');
  return d;
}
function loadLeague(l, force) {
  const k = lgKey(l), have = LGDATA.get(k);
  if (have && !force && have.state !== 'err') return;
  LGDATA.set(k, { state: 'loading' });
  lgFetch({ src: l.src, id: l.id })
    .then((lg) => LGDATA.set(k, { state: 'ok', lg }))
    .catch((e) => LGDATA.set(k, { state: 'err', err: e.message }))
    .finally(() => { lgMemo = null; if (lgActive === k && ['', '#dashboard', '#favorites'].includes(location.hash)) route(true); if ($('#lgpanel')?.classList.contains('on')) paintPanel(); });
}
// Everything the Board and My Team show for the active league, worked out
// once per league load: standings, my team, the projection.
let lgMemo = null;
function leagueView() {
  const l = curLeague(); if (!l) return null;
  const d = LGDATA.get(lgKey(l));
  if (!d || d.state !== 'ok') return { l, d: d ?? { state: 'loading' } };
  if (lgMemo?.d === d) return lgMemo;
  const lg = d.lg, table = standings(lg), me = table.find((t) => String(t.id) === String(l.team)) ?? null;
  const lprof = normalizeProfile(leagueProfile(lg.scoring));
  const evals = rankAll([...IN.now.values()], lprof);
  // Game-to-game spread from his last 14 games under the league's scoring;
  // fewer than 3 games: the same ±40% band the lock-in page uses.
  const sdOf = (pid, mu) => {
    const fps = (PL.get(pid)?.recent || []).map((g) => lineFP(g, lprof));
    if (fps.length < 3) return 0.28 * mu;
    const m = fps.reduce((a, b) => a + b, 0) / fps.length;
    return Math.sqrt(fps.reduce((a, b) => a + (b - m) ** 2, 0) / (fps.length - 1));
  };
  // Weeks of NBA season left: to the last regular-season game day; a board
  // without that date estimates it from the most games any team has left
  // (about 3.4 games a week).
  const gMax = Math.max(0, ...[...IN.now.values()].map((i) => i.g_rem ?? 0));
  const nbaWeeks = Math.max(1, B.end ? (dayDiff(TODAY, B.end) + 1) / 7 : gMax / 3.4);
  // Share of the current week still to play: Monday–Sunday by the calendar,
  // or all of it when the app says the week has not begun.
  const wk = weekOf(TODAY), frac = lg.weekStarted === false ? 1 : Math.min(1, Math.max(0, (dayDiff(TODAY, wk.end) + 1) / 7));
  const proj = me ? projectLeague(lg, { evals, sdOf, nbaWeeks, frac }) : null;
  const team = (id) => lg.teams.find((t) => String(t.id) === String(id));
  lgMemo = { l, d, lg, table, me, proj, evals, lprof, team, mine: me ? proj?.teams?.find((t) => String(t.id) === String(me.id)) : null };
  return lgMemo;
}
const record = (t) => `${t.w}–${t.l}${t.t ? `–${t.t}` : ''}`;
const lgOpenBtn = (label = 'Connect a league', cls = 'btn sm') => `<button type="button" class="${cls}" data-lgopen>${dic('link', 14)}${label}</button>`;
// League picker for the Board and My Team headers (the site's one dropdown).
function leagueSwitch() {
  if (!LEAGUES.length) return lgOpenBtn('Connect a league', 'btn sm lgc');
  const opts = [{ v: '', text: 'No league' }, ...LEAGUES.map((l) => ({ v: lgKey(l), text: `${l.name} ${l.teamName ?? ''}`, html: `<span class="tn"><span class="lgsrc">${SRC_NAME[l.src]}</span> ${esc(l.name)}<small class="mute"> · ${esc(l.teamName ?? '')}</small></span>`, bhtml: `<span class="tn">${dic('link', 14)} ${esc(l.name)}</span>` })), { v: '__manage', text: 'Connect or manage leagues', html: '<span class="tn mute">Connect or manage leagues…</span>' }];
  return dd('lgsel', { label: 'League', value: lgActive, opts, cls: 'r lgdd', show: lgActive ? undefined : `<span class="tn">${dic('link', 14)} No league</span>` });
}
function bindLeagueSwitch() {
  bindDD('lgsel', (v) => {
    if (v === '__manage') { openLeagues(); return; }
    lgActive = v; saveLeagues(); lgMemo = null;
    const l = curLeague(); if (l) loadLeague(l);
    route(true);
  });
}
const lgState = (V) => (!V ? 'none' : V.d.state === 'ok' ? 'ok' : V.d.state);
// Widget bodies for the Board.
function perfChart(V) {
  const weeks = [...new Set(V.lg.schedule.filter((m) => m.week < (V.lg.week ?? Infinity) && m.pa != null).map((m) => m.week))].sort((a, b) => a - b).slice(-10);
  PERF = null;
  if (!weeks.length || !V.me) return '<p class="mute nol1">No finished weeks yet.</p>';
  const mine = [], avg = [];
  for (const w of weeks) {
    const ms = V.lg.schedule.filter((m) => m.week === w), pts = [];
    let me = null;
    for (const m of ms) { if (m.pa != null) pts.push(m.pa); if (m.b != null && m.pb != null) pts.push(m.pb); if (String(m.a) === String(V.me.id)) me = m.pa; if (String(m.b) === String(V.me.id)) me = m.pb; }
    mine.push(me); avg.push(pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : null);
  }
  PERF = { weeks, mine, avg };
  const label = weeks.map((w, i) => `Week ${w}: ${mine[i] == null ? 'bye' : f1(mine[i])} vs league average ${avg[i] == null ? '–' : f1(avg[i])}`).join('; ');
  return `<div class="fig lgperf" id="lgperf" role="img" aria-label="${esc(label)}"></div><div class="pfx" aria-hidden="true">${weeks.map((w) => `<span>W${w}</span>`).join('')}</div>`;
}
// The Team Performance chart, drawn in pixels once it is on the page (and again
// when its card changes size) so the crosshair readout can sit on each week.
let PERF = null;
function drawPerf() {
  const el = $('#lgperf'); if (!el || !PERF) return;
  const { weeks, mine, avg } = PERF;
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
    const all = [...mine, ...avg].filter((v) => v != null), lo = Math.min(...all) * 0.95, hi = Math.max(...all) * 1.02 || 1;
    const pad = 8, x = (i) => (weeks.length === 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (weeks.length - 1)), y = (v) => H - pad - ((v - lo) / (hi - lo || 1)) * (H - 2 * pad);
    const line = (arr, cls) => { const p = arr.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean); return p.length ? `<polyline class="${cls}" points="${p.map((q) => q.map((n) => n.toFixed(1)).join(',')).join(' ')}"/>${p.map((q) => `<circle class="${cls}" cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="3"/>`).join('')}` : ''; };
    el.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true">${line(avg, 'avg')}${line(mine, 'me')}</svg>`;
    const css = getComputedStyle(el), cA = css.getPropertyValue('--chartA').trim(), cB = css.getPropertyValue('--chartB').trim();
    crosshair(el, weeks.map((w, i) => {
      const d = mine[i] != null && avg[i] != null ? mine[i] - avg[i] : null;
      return {
        x: x(i),
        dots: [...(avg[i] != null ? [{ y: y(avg[i]), c: cB }] : []), ...(mine[i] != null ? [{ y: y(mine[i]), c: cA }] : [])],
        html: `<header>Week ${w}</header><div><i style="background:${cA}"></i>My team <b>${mine[i] == null ? 'bye' : f1(mine[i])}</b></div><div><i style="background:${cB}"></i>League avg <b>${avg[i] == null ? '–' : f1(avg[i])}</b></div>${d == null ? '' : `<div><small class="${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : '−'}${f1(Math.abs(d))} vs avg</small></div>`}`,
      };
    }), 0, 0);
  };
  draw();
  let w0 = el.clientWidth;
  obs(el, () => { if (el.clientWidth !== w0) { w0 = el.clientWidth; draw(); } });
}
function matchupBody(V) {
  const me = V.me, c = me ? V.proj?.current?.find((z) => String(z.a) === String(me.id) || String(z.b) === String(me.id)) : null;
  if (!me) return '<p class="mute nol1">Pick your team in this league.</p>';
  const m = c ?? V.lg.schedule.find((z) => z.week === V.lg.week && (String(z.a) === String(me.id) || String(z.b) === String(me.id)));
  if (!m) return `<p class="mute nol1">${V.lg.week && V.lg.regWeeks && V.lg.week > V.lg.regWeeks ? 'The regular season is over.' : 'No matchup this week.'}</p>`;
  if (m.b == null) return '<p class="mute nol1">Bye week.</p>';
  const meA = String(m.a) === String(me.id), opp = V.team(meA ? m.b : m.a);
  const side = (t, pts, mu, p) => `<div><span class="kic">${dic('ball', 22)}</span><b>${esc(t?.name ?? 'Team')}</b><strong class="num lgon">${pts == null ? '—' : f1(pts)}</strong><small>${mu == null ? 'Now' : `Proj. ${f1(mu)}`}${p == null ? '' : ` · ${p > 0.99 ? '>99' : p < 0.01 ? '<1' : Math.round(p * 100)}% to win`}</small></div>`;
  return `<div class="mu">${side(me, meA ? m.pa : m.pb, c ? (meA ? c.muA : c.muB) : null, c ? (meA ? c.p : 1 - c.p) : null)}<i>VS</i>${side(opp, meA ? m.pb : m.pa, c ? (meA ? c.muB : c.muA) : null, c ? (meA ? 1 - c.p : c.p) : null)}</div>`;
}
function standRows(V, all) {
  const t = V.table, mine = V.me ? String(V.me.id) : null;
  let rows = all ? t : t.slice(0, 6);
  if (!all && mine && !rows.some((r) => String(r.id) === mine)) rows = [...rows.slice(0, 5), t.find((r) => String(r.id) === mine)];
  return rows.map((r) => `<tr class="${String(r.id) === mine ? 'me' : ''}"><td class="num">${r.rank}</td><td><button type="button" class="lgtn lgtb" data-lgteam="${esc(r.id)}"${tipText(`See ${r.name}’s players`)}>${esc(r.name)}</button>${all && r.owner ? `<small class="lgow">${esc(r.owner)}</small>` : ''}</td><td class="num">${record(r)}</td><td class="num">${fmt(Math.round(r.pf)).toLocaleString('en-US')}</td></tr>`).join('');
}
const ACT_ICON = { add: '+', drop: '−', trade: '⇄' }, ACT_L = { add: 'Added', drop: 'Dropped', trade: 'Traded to' };
function activityBody(V) {
  if (V.lg.activity == null) return `<p class="mute nol1">${SRC_NAME[V.lg.src]} did not share this league’s activity.</p>`;
  const list = V.lg.activity.slice(0, 5);
  if (!list.length) return '<p class="mute nol1">No recent adds, drops or trades.</p>';
  return `<ul class="lga">${list.map((a) => { const nm = a.name ?? 'Unknown player', team = V.team(a.team)?.name ?? 'a team'; return `<li><i class="${a.kind}" aria-hidden="true">${ACT_ICON[a.kind]}</i><div>${a.pid && PL.has(a.pid) ? `<button type="button" class="lnk" data-open="${a.pid}">${esc(nm)}</button>` : `<b>${esc(nm)}</b>`}<span>${ACT_L[a.kind]} ${a.kind === 'trade' ? '' : 'by '}${esc(team)}</span></div><small>${a.at ? ago(a.at) : ''}</small></li>`; }).join('')}</ul>`;
}

// ---------- League activity page (#activity) ----------
// Every add, drop and trade in the active league this season. The league load
// carries only the last week or two; the whole season comes from
// /api/league?…&history=1 when this page opens (once per league per visit).
// Until it arrives the page shows what the league load already has.
const ACTH = new Map();   // league key -> { state: 'loading'|'ok'|'err', list?, err? }
const AF = { kind: '', team: '', q: '' };
function loadHistory(l) {
  const k = lgKey(l), have = ACTH.get(k);
  if (have && have.state !== 'err') return;
  ACTH.set(k, { state: 'loading' });
  lgFetch({ src: l.src, id: l.id, history: '1' })
    .then((d) => ACTH.set(k, { state: 'ok', list: d.activity }))
    .catch((e) => ACTH.set(k, { state: 'err', err: e.message }))
    .finally(() => { if (location.hash === '#activity' && lgActive === k) route(true); });
}
// Items of one transaction together (a waiver claim is an add and a drop; a
// trade is several players). Without a transaction id: same time + team.
function groupMoves(list) {
  const out = [], by = new Map();
  for (const a of list) {
    const k = a.tx ?? `${a.at}|${a.kind === 'trade' ? 'trade' : a.team}`;
    let g = by.get(k);
    if (!g) { g = { at: a.at, items: [] }; by.set(k, g); out.push(g); }
    g.items.push(a);
  }
  return out;
}
function leagueActivity() {
  const V = leagueView(), st = lgState(V);
  const head = (sub) => `<div class="ph"><div><h1>League activity</h1><p>${sub}</p></div><div class="row"><a class="btn sm" href="#dashboard">← Board</a></div></div>`;
  if (st !== 'ok') {
    view.innerHTML = `${head('Every add, drop and trade in your league this season.')}<div class="card">${st === 'none' ? nol('Connect a Sleeper or public ESPN league to see its adds, drops and trades.') : st === 'loading' ? '<p class="mute nol1">Loading your league…</p>' : `<div class="nol">${dic('link', 20)}<b>League did not load</b><span>${esc(V.d.err)}</span>${lgOpenBtn('Open leagues')}</div>`}</div>`;
    return;
  }
  const l = V.l; loadHistory(l);
  const h = ACTH.get(lgKey(l)), full = h?.state === 'ok' && h.list != null;
  const src = full ? h.list : V.lg.activity;
  const tname = (id) => V.team(id)?.name ?? 'a team';
  if (AF.team && !V.team(AF.team)) AF.team = '';
  const q = AF.q.trim().toLowerCase();
  const moves = groupMoves(src ?? []).map((g) => ({ ...g, items: g.items.filter((a) => (!AF.kind || a.kind === AF.kind) && (!q || (a.name ?? '').toLowerCase().includes(q))) }))
    .filter((g) => g.items.length && (!AF.team || g.items.some((a) => String(a.team) === AF.team || String(a.from) === AF.team)));
  const count = (k) => groupMoves(src ?? []).filter((g) => g.items.some((a) => a.kind === k)).length;
  const note = h?.state === 'loading' ? `<p class="mute actnote" role="status">Loading the whole season from ${SRC_NAME[l.src]}… showing the latest moves meanwhile.</p>`
    : h?.state === 'err' ? `<p class="lgerr actnote">Could not load the whole season (${esc(h.err)}). Showing the latest moves. <button type="button" class="lnk" id="actretry">Try again</button></p>` : '';
  const pl = (a) => (a.pid && PL.has(a.pid) ? `<button type="button" class="lnk" data-open="${a.pid}">${esc(a.name ?? 'Unknown player')}</button>` : `<b>${esc(a.name ?? 'Unknown player')}</b>`);
  const move = (g) => {
    const trade = g.items.some((a) => a.kind === 'trade'), kind = trade ? 'trade' : g.items.some((a) => a.kind === 'add') ? 'add' : 'drop';
    const teams = trade ? [...new Set(g.items.flatMap((a) => [a.from, a.team]).filter((t) => t != null).map(String))] : [String(g.items[0].team)];
    const who = trade ? teams.map((t) => esc(tname(t))).join(' ⇄ ') : esc(tname(teams[0]));
    const lines = g.items.map((a) => `<li><i class="${a.kind}" aria-hidden="true">${ACT_ICON[a.kind]}</i>${pl(a)}<span>${a.kind === 'trade' ? `to ${esc(tname(a.team))}${a.from != null ? ` from ${esc(tname(a.from))}` : ''}` : a.kind === 'add' ? 'added' : 'dropped'}</span></li>`).join('');
    return `<li class="actm ${kind}"><div class="acth"><b>${who}</b><small>${trade ? 'Trade' : kind === 'add' ? (g.items.some((a) => a.kind === 'drop') ? 'Add / drop' : 'Add') : 'Drop'}${g.at ? ` · ${localClock(g.at)}` : ''}</small></div><ul>${lines}</ul></li>`;
  };
  // One heading per calendar day, in the visitor's own zone.
  const days = [];
  for (const g of moves) { const d = g.at ? localDay(g.at) : ''; if (days.at(-1)?.d !== d) days.push({ d, at: g.at, list: [] }); days.at(-1).list.push(g); }
  const dayLbl = (x) => { if (!x.d) return 'Date unknown'; const today = localDay(); return x.d === today ? 'Today' : x.d === addDays(today, -1) ? 'Yesterday' : new Date(x.at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
  const topts = [{ v: '', text: 'All teams' }, ...V.table.map((t) => ({ v: String(t.id), text: t.name + (t.owner ? ` ${t.owner}` : ''), html: `<span class="tn">${esc(t.name)}</span>` }))];
  const total = groupMoves(src ?? []).length;
  view.innerHTML = `${head(`${esc(V.lg.name)} · ${SRC_NAME[l.src]} · every add, drop and trade ${full ? 'this season' : 'so far loaded'}. Times in your time zone (${esc(localZone())}).`)}
  <div class="fbar"><div class="seg" id="actk" aria-label="Show">${[['', `All <span class="num">${total}</span>`], ['add', `Adds <span class="num">${count('add')}</span>`], ['drop', `Drops <span class="num">${count('drop')}</span>`], ['trade', `Trades <span class="num">${count('trade')}</span>`]].map(([v, t]) => `<button type="button" data-v="${v}" class="${AF.kind === v ? 'on' : ''}" aria-pressed="${AF.kind === v}">${t}</button>`).join('')}</div>
  ${dd('actt', { label: 'Team', value: AF.team, search: V.table.length > 8, opts: topts })}<input class="inp actq" id="actq" type="search" placeholder="Find a player" aria-label="Find a player" value="${esc(AF.q)}" autocomplete="off" spellcheck="false"><span class="mute">${moves.length} ${moves.length === 1 ? 'move' : 'moves'}</span></div>
  ${note}
  <section class="card actc">${src == null ? `<p class="mute nol1">${SRC_NAME[l.src]} did not share this league’s activity.</p>` : days.length ? days.map((x) => `<h3 class="actd">${dayLbl(x)}</h3><ul class="actl">${x.list.map(move).join('')}</ul>`).join('') : `<p class="mute nol1">${total ? 'No moves match these filters.' : 'No adds, drops or trades yet this season.'}</p>`}</section>`;
  view.querySelectorAll('#actk button').forEach((b) => (b.onclick = () => { AF.kind = b.dataset.v; route(true); }));
  bindDD('actt', (v) => { AF.team = v; route(true); });
  const qi = $('#actq');
  qi.oninput = () => { AF.q = qi.value; const at = qi.selectionStart; route(true); const n = $('#actq'); n.focus(); n.setSelectionRange(at, at); };
  const rt = $('#actretry'); if (rt) rt.onclick = () => { ACTH.delete(lgKey(l)); route(true); };
}

// ---------- league panel (connect, switch, remove, full standings) ----------
const P = { src: 'sleeper', step: 'start', busy: false, err: '', input: '', user: null, leagues: [], lg: null, team: null, star: true };
let panelBack = null;
function openLeagues(focusStandings) {
  panelBack = document.activeElement; lgNote = '';
  const p = $('#lgpanel'); paintPanel();
  p.inert = false; p.classList.add('on'); $('#scrim').classList.add('on'); p.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => (focusStandings ? p.querySelector('#lgfull') : p.querySelector('#lgin') ?? p.querySelector('.x'))?.focus({ preventScroll: !focusStandings }));
  if (focusStandings) p.querySelector('#lgfull')?.scrollIntoView({ block: 'start' });
}
function closeLeagues() {
  const p = $('#lgpanel'); if (!p?.classList.contains('on')) return;
  p.classList.remove('on'); p.setAttribute('aria-hidden', 'true'); p.inert = true;
  if (!$('#drawer').classList.contains('on')) $('#scrim').classList.remove('on');
  panelBack?.focus?.();
}
function resetConnect(src = P.src) { Object.assign(P, { src, step: 'start', busy: false, err: '', input: '', user: null, leagues: [], lg: null, team: null, star: P.star ?? true }); }
function panelHTML() {
  const V = leagueView(), st = lgState(V);
  const xbtn = '<button class="x" id="lgx" aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>';
  const rows = LEAGUES.map((l) => { const on = lgKey(l) === lgActive; return `<li class="${on ? 'on' : ''}"><span class="lgsrc">${SRC_NAME[l.src]}</span><div><b>${esc(l.name)}</b><small>${esc(l.teamName ?? '')}</small></div><button type="button" class="btn sm" data-lguse="${esc(lgKey(l))}" aria-pressed="${on}">${on ? 'In use' : 'Use'}</button><button type="button" class="x sm" data-lgdel="${esc(lgKey(l))}" aria-label="Remove ${esc(l.name)}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></li>`; }).join('');
  let scoringNote = '';
  if (st === 'ok') {
    const u = V.lg.scoring.unsupported, same = STAT_KEYS.every((k) => (prof.w[k] ?? 0) === (V.lprof.w[k] ?? 0));
    scoringNote = `<div class="lgscore"><p>${V.lg.kind === 'points' ? 'This league’s points rules drive its projection.' : V.lg.kind === 'categories' ? 'This is a category league: standings and activity work, but projected finish is for points leagues only.' : 'Could not tell whether this league uses points; projected finish is off.'}${u.length ? ` Not tracked by this site, so left out: ${u.map((x) => `${esc(x.label)} (${x.points > 0 ? '+' : ''}${x.points})`).join(', ')}.` : ''}</p>${V.lg.kind === 'points' ? `<button type="button" class="btn sm" id="lguse"${same ? ' disabled' : ''}>${same ? 'Your scoring already matches' : 'Use this league’s scoring'}</button>` : ''}</div>`;
  }
  const form = (() => {
    const seg = `<div class="seg" id="lgsrcseg" role="group" aria-label="App">${['sleeper', 'espn'].map((s) => `<button type="button" data-v="${s}" class="${P.src === s ? 'on' : ''}" aria-pressed="${P.src === s}">${SRC_NAME[s]}</button>`).join('')}</div>`;
    const err = P.err ? `<p class="lgerr" role="alert">${esc(P.err)}</p>` : '';
    if (P.step === 'leagues') return `${seg}<p class="mute">${esc(P.user?.name ?? '')}’s NBA leagues this season:</p>${P.leagues.length ? `<ul class="lgpick">${P.leagues.map((x) => `<li><button type="button" data-lgpick="${esc(x.id)}"${P.busy ? ' disabled' : ''}><b>${esc(x.name)}</b><small>${x.teams ? `${x.teams} teams` : ''}${x.status === 'pre_draft' ? ' · Pre-draft' : x.status === 'in_season' ? ' · In season' : ''}</small></button></li>`).join('')}</ul>` : '<p class="lgerr">No Sleeper NBA leagues this season for that user.</p>'}${err}<button type="button" class="btn sm" data-lgback>Back</button>`;
    if (P.step === 'teams') {
      const mineId = P.src === 'sleeper' && P.user ? P.lg.teams.find((t) => t.ownerId === P.user.id || (t.coOwners ?? []).includes(P.user.id))?.id : null;
      if (P.team == null && mineId != null) P.team = mineId;
      return `${seg}<p class="mute">${esc(P.lg.name)} · pick your team:</p><div class="lgteams" role="radiogroup" aria-label="Your team">${P.lg.teams.map((t) => `<label><input type="radio" name="lgteam" value="${esc(t.id)}"${String(P.team) === String(t.id) ? ' checked' : ''}><span><b>${esc(t.name)}</b><small>${esc(t.owner ?? '')}${String(t.id) === String(mineId) ? ' · you' : ''}</small></span></label>`).join('')}</div><label class="tog"${tipText('Adds every player on the team you pick to My team (saved in this browser), so News favorites and the lock-in watchlist follow them. Unstar anyone later.')}><input type="checkbox" id="lgstar"${P.star ? ' checked' : ''}>Star every player on my team</label>${err}<div class="row"><button type="button" class="btn pri sm" id="lgadd"${P.team == null ? ' disabled' : ''}>Connect</button><button type="button" class="btn sm" data-lgback>Back</button></div>`;
    }
    const sl = P.src === 'sleeper';
    return `${seg}<form id="lgform" class="lgform" novalidate><label for="lgin">${sl ? 'Sleeper username' : 'ESPN league ID or league web address'}</label><div class="row"><input class="inp" id="lgin" name="q" value="${esc(P.input)}" autocomplete="off" spellcheck="false" maxlength="${sl ? 40 : 200}" placeholder="${sl ? 'username' : 'e.g. 123456 or fantasy.espn.com/…leagueId=123456'}" aria-describedby="lghint"><button class="btn pri sm" type="submit"${P.busy ? ' disabled' : ''}>${P.busy ? 'Looking…' : sl ? 'Find leagues' : 'Find league'}</button></div><small id="lghint" class="mute">${sl ? 'Your Sleeper username, not your email. No password is ever asked for.' : 'Public ESPN leagues only. If yours is private, the league manager can make it viewable to the public in League settings. ESPN sign-in cookies are never asked for.'}</small></form>${err}`;
  })();
  return `<div class="dh"><div><h2>Leagues</h2><small>Saved in this browser only</small></div>${xbtn}</div><div class="lgbody">
  ${LEAGUES.length ? `<section class="lgsec"><h3>Connected</h3>${lgNote ? `<p class="lgok" role="status">${esc(lgNote)}</p>` : ''}<ul class="lgl">${rows}</ul>${scoringNote}</section>` : ''}
  <section class="lgsec"><h3>Connect a league</h3>${form}</section>
  ${st === 'ok' ? `<section class="lgsec" id="lgfull" tabindex="-1"><h3>Standings <span class="mute">${esc(V.lg.name)}</span></h3><table class="stt lgst"><thead><tr><th>#</th><th>Team</th><th class="num">Record</th><th class="num">Pts</th></tr></thead><tbody>${standRows(V, true)}</tbody></table></section>` : st === 'err' ? `<section class="lgsec"><p class="lgerr">${esc(V.d.err)}</p><button type="button" class="btn sm" id="lgretry">Try again</button></section>` : ''}
  <p class="lgpriv mute">Your Sleeper username or league ID is saved only in this browser. To show your league, this site passes it to Sleeper or ESPN and reads the league’s public data; nothing is stored on our server. <a href="/privacy">Privacy Policy</a></p></div>`;
}
function paintPanel() {
  const p = $('#lgpanel'); if (!p) return;
  const had = document.activeElement?.id;
  p.innerHTML = panelHTML();
  $('#lgx').onclick = closeLeagues;
  p.querySelectorAll('#lgsrcseg button').forEach((b) => (b.onclick = () => { if (P.src !== b.dataset.v) { resetConnect(b.dataset.v); paintPanel(); $('#lgin')?.focus(); } }));
  p.querySelectorAll('[data-lgback]').forEach((b) => (b.onclick = () => { if (P.step === 'teams' && P.src === 'sleeper' && P.leagues.length) { P.step = 'leagues'; P.lg = null; P.team = null; } else P.step = 'start'; P.err = ''; paintPanel(); }));
  const form = $('#lgform');
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    const q = $('#lgin').value.trim(); P.input = q; P.err = '';
    if (P.src === 'sleeper' && !SLEEPER_USER.test(q)) { P.err = 'Enter a Sleeper username (letters, numbers and underscores).'; paintPanel(); $('#lgin').focus(); return; }
    if (P.src === 'espn' && !espnLeagueId(q)) { P.err = 'Enter the number after leagueId= in your ESPN league’s web address.'; paintPanel(); $('#lgin').focus(); return; }
    P.busy = true; paintPanel();
    (P.src === 'sleeper' ? lgFetch({ src: 'sleeper', user: q }).then((d) => { P.user = d.user; P.leagues = [...d.leagues].sort((a,b) => Number(b.status === 'in_season') - Number(a.status === 'in_season')); P.step = 'leagues'; })
      : lgFetch({ src: 'espn', id: espnLeagueId(q) }).then((lg) => { P.lg = lg; P.team = null; P.step = 'teams'; }))
      .catch((e2) => { P.err = e2.message; })
      .finally(() => { P.busy = false; paintPanel(); (p.querySelector('[data-lgpick],input[name=lgteam]') ?? $('#lgin'))?.focus(); });
  };
  p.querySelectorAll('[data-lgpick]').forEach((b) => (b.onclick = () => {
    P.busy = true; P.err = ''; paintPanel();
    lgFetch({ src: 'sleeper', id: b.dataset.lgpick }).then((lg) => { P.lg = lg; P.team = null; P.step = 'teams'; })
      .catch((e2) => { P.err = e2.message; })
      .finally(() => { P.busy = false; paintPanel(); p.querySelector('input[name=lgteam]:checked,input[name=lgteam]')?.focus(); });
  }));
  p.querySelectorAll('input[name=lgteam]').forEach((r) => (r.onchange = () => { P.team = r.value; const a = $('#lgadd'); if (a) a.disabled = false; }));
  const sc = $('#lgstar'); if (sc) sc.onchange = () => { P.star = sc.checked; };
  const add = $('#lgadd');
  if (add) add.onclick = () => {
    const t = P.lg.teams.find((x) => String(x.id) === String(P.team)); if (!t) return;
    const l = { src: P.lg.src, id: P.lg.id, team: t.id, name: P.lg.name, teamName: t.name };
    LEAGUES = [...LEAGUES.filter((x) => lgKey(x) !== lgKey(l)), l];
    lgActive = lgKey(l); saveLeagues(); lgMemo = null;
    LGDATA.set(lgKey(l), { state: 'ok', lg: P.lg });
    const ids = P.star ? boardIds(t) : [], n = ids.length ? starRoster(ids, true) : 0;
    lgNote = P.star ? (ids.length ? `Starred ${n} new player${n === 1 ? '' : 's'} from ${t.name} (${ids.length} on the board).` : `None of ${t.name}’s players are on the board yet, so none were starred.`) : '';
    LT = { k: '', id: '' };
    resetConnect(); paintPanel(); route(true);
    $('#lgpanel').querySelector(`[data-lguse="${CSS.escape(lgActive)}"]`)?.focus();
  };
  p.querySelectorAll('[data-lguse]').forEach((b) => (b.onclick = () => { lgActive = b.dataset.lguse; saveLeagues(); lgMemo = null; const l = curLeague(); if (l) loadLeague(l); paintPanel(); route(true); }));
  p.querySelectorAll('[data-lgdel]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.lgdel; LEAGUES = LEAGUES.filter((x) => lgKey(x) !== k);
    if (lgActive === k) lgActive = ''; saveLeagues(); LGDATA.delete(k); lgMemo = null; paintPanel(); route(true);
    ($('#lgpanel').querySelector('[data-lgdel]') ?? $('#lgin'))?.focus();
  }));
  const use = $('#lguse');
  if (use) use.onclick = () => { const V = leagueView(); if (!V?.lprof) return; prof = syncPreset(normalizeProfile(V.lprof)); basePreset = PRESETS.find((x) => x.id === prof.preset)?.w ? prof.preset : DEFAULT_PRESET; commit(); paintPanel(); route(true); $('#lguse')?.focus(); };
  const retry = $('#lgretry'); if (retry) retry.onclick = () => { const l = curLeague(); if (l) loadLeague(l, true); paintPanel(); };
  if (had && document.getElementById(had) && !P.busy) document.getElementById(had).focus();
}

function kpis() {
  const mine = R.filter((x) => stars.has(x.p.id));
  const tot = mine.reduce((t, x) => t + (x.wins.Season?.gp ? x.W.Season * x.wins.Season.gp : 0), 0);
  const ppg = mine.reduce((t, x) => t + (x.wins.Season?.gp ? x.W.Season : 0), 0);
  const tile = (ic, label, val, sub, t, cls = '') => `<div class="kpi ${cls}"${t ? tipText(t) : ''}><span class="kic">${dic(ic)}</span><div><small>${label}</small><b class="num">${val}</b>${sub ? `<em>${sub}</em>` : ''}</div></div>`;
  const V = leagueView(), st = lgState(V), ok = st === 'ok' && V.me;
  // No league connected: the tile is a button that opens the Leagues panel,
  // through the same [data-lgopen] handler as the "Connect a league" button.
  const connect = (ic, label) => `<button type="button" class="kpi emp kcon" data-lgopen aria-label="${esc(label)}: no league connected. Connect a league"${tipText(NOLEAGUE)}><span class="kic">${dic(ic)}</span><div><small>${label}</small><b class="num">—</b><em>${dic('link', 12)}Connect a league</em></div></button>`;
  const lgTile = (ic, label, val, sub, t) => (st === 'none' ? connect(ic, label)
    : st === 'loading' ? tile(ic, label, '…', 'Loading league', 'Loading your league from ' + SRC_NAME[V.l.src] + '.', 'emp')
    : st === 'err' ? tile(ic, label, '—', 'League did not load', V.d.err, 'emp')
    : !V.me ? tile(ic, label, '—', 'Pick your team', 'Your team is not in this league any more. Open Leagues to pick it again.', 'emp')
    : tile(ic, label, val, sub, t));
  const P2 = ok ? V.proj : null, pm = ok ? V.mine : null, wp = ok ? winPct(V.me) : null;
  const drafted = ok && V.lg.teams.some((t) => t.players.length);
  const finish = !ok ? null : !drafted ? ['—', 'After the draft', 'Rosters are empty until the league drafts.'] : !P2?.ok ? ['—', 'Points leagues only', V.lg.kind === 'categories' ? 'Projected finish is for points leagues; this is a category league.' : 'Could not tell whether this league scores points.']
    : pm ? [ord(pm.rank), `Proj. ${Math.round(pm.w)}–${Math.round(pm.l)}`, `${P2.over ? 'Final regular-season standing.' : `Projected regular-season finish: ${ord(pm.rank)} of ${V.lg.teams.length}, about ${f1(pm.w)} wins. Your current record plus each remaining matchup’s win chance, from this site’s rest-of-season projections under the league’s scoring (best ${V.lg.slots ?? 'all'} players each week, with a ±10% margin for what the projection cannot see).${P2.vsAverage ? ' Future matchups are not on file, so remaining weeks are played against the league-average team.' : ''}`}`] : ['—', '', ''];
  return `<section class="kpis" aria-label="Summary">
  <a class="kpi kme" href="#favorites"><span class="kic">${dic('ball')}</span><div><small>${ok ? esc(V.me.name) : 'My Team'}</small><b>${ok ? `${record(V.me)}` : mine.length ? `${mine.length} starred player${mine.length === 1 ? '' : 's'}` : 'No players yet'}</b><em>${ok ? esc(V.lg.name) : mine.length ? 'Record needs a league' : 'Tap ★ on any player'}</em></div></a>
  ${ok && V.me.w + V.me.l + V.me.t === 0 ? tile('trophy', 'League Rank', '—', 'No games yet', 'Your place in the standings appears after the first week is decided.', 'emp') : lgTile('trophy', 'League Rank', ok ? ord(V.me.rank) : '—', ok ? `of ${V.lg.teams.length} · ${record(V.me)}` : '', 'Your place in the league standings now: wins, then fewer losses, then points for.')}
  ${tile('bars', 'Total Points', mine.length ? fmt(Math.round(tot)).toLocaleString('en-US') : '—', 'Starred players, season', 'Season fantasy points of your starred players added up, under your scoring.')}
  ${tile('trend', 'Points / Game', mine.length ? f1(ppg) : '—', 'Starred players combined', 'Season FP/G of your starred players added up, under your scoring.')}
  ${finish && (!P2?.ok || !drafted) ? tile('target', 'Projected Finish', finish[0], finish[1], finish[2], 'emp') : lgTile('target', 'Projected Finish', finish?.[0] ?? '—', finish?.[1] ?? '', finish?.[2] ?? '')}
  ${lgTile('pct', 'Win %', wp == null ? '—' : `${(wp * 100).toFixed(1)}%`, ok ? `${record(V.me)} · ties count half` : '', 'Wins plus half of ties, over games played.')}</section>`;
}
// Top performers this week (Monday–Sunday, Eastern): FP per game this week from each player's game log, your scoring.
function topWeek() {
  const wk = weekOf(TODAY);
  const rows = R.map((x) => { const g = (x.p.recent || []).filter((l) => l.date >= wk.start && l.date <= wk.end); return { x, g: g.length, fp: g.length ? g.reduce((t, l) => t + lineFP(l, prof), 0) / g.length : 0 }; })
    .filter((r) => r.g).sort((a, b) => b.fp - a.fp).slice(0, 4);
  const body = rows.length ? `<div class="tps">${rows.map(({ x, g, fp }) => `<button type="button" class="tpc" data-open="${x.p.id}"><span class="tph">${avatar(x.p, 44)}<span><b>${esc(x.p.name)}</b><small>${esc(x.p.pos.join('/'))} · ${esc(x.p.team)}</small></span></span><span class="tpv"><b class="num">${f1(fp)}</b><small>FPPG · ${g} game${g === 1 ? '' : 's'}</small></span>${area(x.p, 140, 28)}</button>`).join('')}</div>`
    : '<p class="mute nol1">No games played yet this week.</p>';
  return `<section class="card wd wtp"><header><h2>Top Performers <span class="mute">This week</span></h2>${more('#rankings', 'View All')}</header>${body}</section>`;
}
function leagueNews() {
  const list = wireItems().slice(0, 3);
  const body = list.length ? `<ul class="lnw">${list.map((i) => `<li data-pid="${i.x.p.id}" tabindex="0">${avatar(i.x.p, 44)}<div><b><em class="lnn">${esc(i.x.p.name)}</em>${confChip(i.item ? i.item.conf : confOf(i.source, i.tier))}</b><span>${i.item ? esc(i.item.headline) : esc(statusLabel(i.st ?? { status: 'News' }))}</span><small>${esc(i.source ?? '')}${i.at ? ` · ${ago(i.at)}` : ''}</small></div></li>`).join('')}</ul>` : '<p class="mute nol1">No news right now.</p>';
  return `<section class="card wd wln"><header><h2>League News</h2>${more('#news', 'View All')}</header>${body}</section>`;
}
function overview() {
  const V = leagueView(), st = lgState(V), ok = st === 'ok';
  // Without a league (or while it loads / if it failed) each widget keeps its empty state.
  const empty = (msg) => (st === 'loading' ? '<p class="mute nol1">Loading your league…</p>' : st === 'err' ? `<div class="nol">${dic('link', 20)}<b>League did not load</b><span>${esc(V.d.err)}</span>${lgOpenBtn('Open leagues')}</div>` : nol(msg));
  const fullBtn = (label) => (ok ? `<button type="button" class="vall" data-lgfull>${label} ${dic('arrow', 14)}</button>` : more('', label));
  const wkLabel = ok && V.lg.week ? `Week ${V.lg.week}` : `Week of ${dlabel(weekOf(TODAY).start)}`;
  return `<div class="dsh">${bmwHero()}<div class="lgbar">${ok ? `<span class="mute">${esc(SRC_NAME[V.lg.src])} league</span>` : ''}${leagueSwitch()}</div>${kpis()}
  <div class="dg">
  <section class="card wd wperf"><header><div><h2>Team Performance</h2><p class="mute">Weekly fantasy points vs. league average</p></div><span class="lgd"><i></i>My Team <i class="avg"></i>League Avg</span></header>${ok ? perfChart(V) : `<div class="pfx" aria-hidden="true">${['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'W10'].map((w) => `<span>${w}</span>`).join('')}</div>${empty('Weekly team totals and the league average come from your league’s matchups.')}`}</section>
  <section class="card wd wmu"><header><h2>This Week’s Matchup</h2><span class="mute">${wkLabel}</span></header>${ok ? matchupBody(V) : `<div class="mu"><div><span class="kic">${dic('ball', 22)}</span><b>Your team</b><strong class="num">—</strong><small>Proj. Pts</small></div><i>VS</i><div><span class="kic">${dic('ball', 22)}</span><b>Opponent</b><strong class="num">—</strong><small>Proj. Pts</small></div></div><p class="mute nolp">${st === 'none' ? `${NOLEAGUE} ${lgOpenBtn('Connect a league', 'lnk')}` : st === 'loading' ? 'Loading your league…' : esc(V.d.err)}</p>`}</section>
  <section class="card wd wst"><header><h2>League Standings</h2>${fullBtn('View Full')}</header><table class="stt"><thead><tr><th>#</th><th>Team</th><th class="num">Record</th><th class="num">Pts</th></tr></thead>${ok ? `<tbody>${standRows(V, false)}</tbody>` : ''}</table>${ok ? '' : empty('Standings appear once a league is connected.')}</section>
  ${topWeek()}
  <section class="card wd wact${ok ? ' actgo' : ''}"${ok ? ' data-href="#activity"' : ''}><header><h2>Recent Activity</h2>${ok ? more('#activity', 'View All') : more('', 'View All')}</header>${ok ? activityBody(V) : empty('Trades, adds and drops come from your league.')}</section>
  ${leagueNews()}
  </div></div>`;
}
function dashboard() {
  view.innerHTML = `${overview()}<div class="ph"><div><h1>Rest-of-season board</h1><p>${esc(scoreName())} scoring · ranking run ${etTime(B.runs.now)}${IN[F.since] ? ` · moves vs ${F.since === 'd7' ? '7 days' : '24 hours'} ago` : ''}</p></div>
  <div class="row">${presetSelect()}<a class="btn" href="#scoring">Edit points</a></div></div>
  ${viewedStrip()}${trendCard(true)}${wire()}${nuggetStrip()}${playersSection('Top players', 'Ranked by rest-of-season value: projected FP/G × news × availability. Tap a card for game logs, bio and news.', 'grid', 25)}`;
  bindSection(); bindViewed(); drawTrend(); drawPerf();
  bindPreset(); bindLeagueSwitch();
}
function rankings() {
  view.innerHTML = `<div class="ph"><div><h1>Rest-of-season rankings</h1><p>Scoring: ${esc(scoreName())}. Value = projected FP/G × news × availability. Updated ${etTime(B.runs.now)}.</p></div></div>${playersSection('All players', F.rview === 'cards' ? 'Every matching player as a card; sort and filters apply as in the list.' : 'Sortable list; switch the window to change the FP/G column.', F.rview === 'cards' ? 'grid' : 'list', 0, true)}`;
  bindSection();
}
// Sleeper lock-in: the week at a glance (games done / to come / live, games
// by day, a featured watchlist), then who to lock in now and who to wait on,
// sorted by edge. The arrows show last or next week: a past week's calls come
// out final, a later week's are all "next game" bars.
function lockin() {
  const wk0 = weekOf(TODAY), wk = LW ? { start: addDays(wk0.start, 7 * LW), end: addDays(wk0.end, 7 * LW) } : wk0;
  const lab = wkLabel(wk);
  // Rows for the week shown: copies, so another week never touches x.lk elsewhere.
  const rows = filtered(LF).map((x) => { const y = { ...x, lk: LW ? lockInfo(x.p, x.n, wk) : x.lk }; y.ws = weekStatus(y, wk); return y; });
  sortList(rows, LF);
  const playsOn = (x, d) => (SCHED.get(x.p.teamId) ?? []).some((g) => g.date === d);
  // A past week is all finished players: show them whatever the toggle says.
  const list = rows.filter((x) => (LF.fin || LW < 0 || x.lk.call !== 'final') && (LF.idle || x.lk.call !== 'none') && (!LD || playsOn(x, LD)));
  const n = (c) => rows.filter((x) => x.lk.call === c).length;
  // The week's NBA games, once each.
  const games = (B.games ?? []).filter(([d]) => d >= wk.start && d <= wk.end).map(([date, start, , , status]) => ({ date, start, status }));
  const live = games.filter((g) => isLive(g)).length;
  const byDay = {}; for (const g of games) byDay[g.date] = (byDay[g.date] ?? 0) + 1;
  const kpi = (ic, label, val, sub, t) => `<div class="kpi"${tipText(t)}><span class="kic">${dic(ic)}</span><div><small>${label}</small><b class="num">${val}</b><em>${sub}</em></div></div>`;
  // Lock now: newest game beats the threshold; best = biggest edge. Top score:
  // the best single game of the week so far, your scoring.
  const locks = rows.filter((x) => x.lk.call === 'lock'), best = locks.filter((x) => x.lk.edge != null).sort((a, b) => b.lk.edge - a.lk.edge)[0];
  let top = null;
  for (const x of rows) for (const l of x.p.recent || []) if (l.date >= wk.start && l.date <= wk.end) { const v = lineFP(l, prof); if (!top || v > top.v) top = { x, v, date: l.date }; }
  // Can still play: his team has games left and he is not listed Out.
  const canPlay = rows.filter((x) => x.lk.left > 0 && x.st.status !== 'Out').length, outN = rows.filter((x) => x.lk.left > 0 && x.st.status === 'Out').length;
  // Featured watchlist: starred players with games left first, then the
  // biggest lock edges, then the most valuable players still to play.
  const pool = rows.filter((x) => x.lk.left > 0 && x.st.status !== 'Out'), pick = [], seen = new Set();
  const add = (arr, why) => { for (const x of arr) { if (pick.length >= 3) return; if (!seen.has(x.p.id)) { seen.add(x.p.id); pick.push([x, why]); } } };
  add(pool.filter((x) => stars.has(x.p.id)).sort((a, b) => b.n.value - a.n.value), 'star');
  add(pool.filter((x) => x.lk.call === 'lock' && x.lk.edge != null).sort((a, b) => b.lk.edge - a.lk.edge), 'lock');
  add([...pool].sort((a, b) => b.n.value - a.n.value), 'top');
  const WHY = { star: 'Starred', lock: 'Top lock-in', top: 'Top value' };
  const wcard = ([x, why]) => {
    const p = x.p, k = x.lk, t = TEAMS.get(p.teamId), g = k.next;
    const img = bigShot(p);
    return `<button type="button" class="lwc" data-open="${p.id}" aria-label="${esc(p.name)}: open profile"><span class="lwwm" aria-hidden="true">${t ? logo(t.id, 92) : ''}</span><span class="lwph"><span class="ini">${esc(initials(p.name))}</span>${img}</span><span class="lwi"><b class="lwn">${esc(p.name)}</b><span class="lwm">${esc(p.team)}<i aria-hidden="true">|</i>${g ? oppTxt(g) : 'No game left'}</span><span class="lwg">Games remaining: <b class="num">${k.left}</b></span><span class="lwy"><span class="lwtag" data-why="${why}">${WHY[why]}</span>${lockChip(x)}</span></span></button>`;
  };
  const days = DOW.map((d, i) => [d, addDays(wk.start, i)]);
  view.innerHTML = `<div class="ph lwhd"><div><h1>Sleeper lock-in</h1><p>Track your roster, monitor upcoming games, and catch sleeper performances for the week.</p></div>
  <div class="row"><div class="lwp" role="group" aria-label="Week"><button type="button" id="lwprev" aria-label="Previous week"${LW <= -1 ? ' disabled' : ''}>${dic('chl', 16)}</button><span class="num"${tipText(`${LW ? (LW < 0 ? 'Last week' : 'Next week') : 'This week'}: Monday to Sunday, Eastern time.`)}>${lab}</span><button type="button" id="lwnext" aria-label="Next week"${LW >= 1 ? ' disabled' : ''}>${dic('chr', 16)}</button></div><span class="hvr" aria-hidden="true"></span>${presetSelect()}</div></div>
  <section class="lwk" aria-label="The week in numbers">
  ${kpi('users', 'Players tracked', rows.length, `${canPlay} can still play${outN ? ` · ${outN} out` : ''}`, 'Ranked players (5+ games, 15+ minutes a game) matching the team and position filters. Can still play: his team has games left this week and he is not listed Out.')}
  ${kpi('check', 'Lock now', locks.length, best ? `Best: ${esc(best.p.name)} +${best.lk.edge.toFixed(1)}` : `${n('wait')} waiting · ${n('next')} not played yet`, 'Players whose newest game this week already beats their lock-in threshold: lock those scores in. Best: the biggest edge (newest game minus threshold).')}
  ${kpi('trend', 'Top score this week', top ? f1(top.v) : '—', top ? `${esc(top.x.p.name)} · ${dlabel(top.date)}` : 'No games played yet', 'The best single game this week among these players, with your scoring.')}
  ${kpi('live', 'Live games', live, live ? '<span class="lwlive">Playing now</span>' : 'None right now', 'NBA games in progress, as the NBA reports them. Checked every 15–30 minutes on game nights.')}</section>
  <section class="lwx lws" aria-label="Weekly schedule"><div class="lwh"><h2>Weekly schedule</h2><p>Games by day · ${lab}</p></div><div class="lwd" role="group" aria-label="Show players who play on a day">${days.map(([d, iso]) => { const c = byDay[iso] ?? 0; return `<button type="button" data-day="${iso}" class="${iso === TODAY ? 'now ' : ''}${LD === iso ? 'on' : ''}" aria-pressed="${LD === iso}"${tipText(LD === iso ? 'Showing players whose team plays this day. Click again to show everyone.' : `Show only players whose team plays on ${d} ${dlabel(iso)}.`)}><b>${d}</b><span>${dlabel(iso)}</span><small class="num">${c} game${c === 1 ? '' : 's'}</small></button>`; }).join('')}</div></section>
  <section class="lwx lwf" aria-label="Featured watchlist"><div class="lwh"><h2>Featured watchlist</h2><p>Key players to track this week.</p></div><div class="lwcs">${pick.length ? pick.map(wcard).join('') : '<p class="mute">No players with games left this week.</p>'}</div></section>
  <div class="lwx lwb"><span class="lwl">Filters:</span>${teamPicker()}<span class="lwpos"><span class="lwl">Position:</span><div class="seg" id="grp">${[['', 'All'], ['g', 'G'], ['f', 'F'], ['c', 'C']].map(([v, l]) => `<button type="button" data-v="${v}" class="${F.grp === v ? 'on' : ''}" aria-pressed="${F.grp === v}">${l}</button>`).join('')}</div></span>
  <label class="tog${LW < 0 ? ' dis' : ''}"${tipText(LW < 0 ? 'Last week is over: every player is finished, so all are shown.' : 'Players with no games left this week: their newest game is their score.')}><input type="checkbox" id="lkfin" ${LF.fin || LW < 0 ? 'checked' : ''}${LW < 0 ? ' disabled' : ''}>Show finished players</label>
  <label class="tog"${tipText('Players with no games, or no score, this week.')}><input type="checkbox" id="lkidle" ${LF.idle ? 'checked' : ''}>Show idle players</label>
  <span class="fsp"></span><span class="mute lwcount num">${list.length} player${list.length === 1 ? '' : 's'} · ${LD ? `${DOW[days.findIndex(([, d]) => d === LD)]} ${dlabel(LD)}` : lab}</span></div>
  ${lockTable(list)}
  <p class="mute" style="margin-top:12px">${esc(scoreName())} scoring. Lock when his newest game beats the threshold for the games he has left; wait when it does not. Threshold: the score where locking in and waiting are worth the same, from his projection (your scoring), his game-to-game spread over his last 14 games and the chance he plays each game left (injury status and durability). It rises with every game he has left. A guide, not a promise: check your league’s lock deadlines in Sleeper.</p>`;
  bindSection();
  $('#lkfin').onchange = (e) => { LF.fin = e.target.checked; saveLF(); route(true); };
  $('#lkidle').onchange = (e) => { LF.idle = e.target.checked; saveLF(); route(true); };
  const wkGo = (d) => { LW = Math.max(-1, Math.min(1, LW + d)); LD = ''; route(true); };
  $('#lwprev').onclick = () => { wkGo(-1); $('#lwprev')?.focus(); };
  $('#lwnext').onclick = () => { wkGo(1); $('#lwnext')?.focus(); };
  view.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => { LD = LD === b.dataset.day ? '' : b.dataset.day; route(true); view.querySelector(`[data-day="${b.dataset.day}"]`)?.focus(); }));
  bindPreset();
}
// Durability & rookies: games played and missed, availability, back-to-back
// rest, 3-season miss rate and a risk badge, with raw vs durability-adjusted
// FP/G side by side (the haircut is the ranking engine's own durability term).
// Durability page pieces.
const ST_PILL = { Healthy: 'ok', Probable: 'ok', Questionable: 'q', Rest: 'q', 'Min restriction': 'q', Doubtful: 'dbt', Out: 'out' };
const stPill = (s) => { const st = s?.status ?? 'Healthy'; return `<span class="stp ${ST_PILL[st] ?? 'q'}"${st === 'Healthy' ? tipText('No injury designation.') : stTip(s)}>${esc(st === 'Healthy' ? 'Active' : st === 'Min restriction' ? 'Min cap' : st)}</span>`; };
const availBar = (v) => (v == null ? '<span class="mute">–</span>' : `<span class="avb"><span class="num">${pctTxt(v)}</span><i aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, v * 100)).toFixed(1)}%"></i></i></span>`);
// League availability ring: share of team games the players shown played.
const ring = (v, s = 64) => { const r = (s - 8) / 2, c = 2 * Math.PI * r; return `<svg class="ring" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" aria-hidden="true"><circle cx="${s / 2}" cy="${s / 2}" r="${r}"/><circle class="on" cx="${s / 2}" cy="${s / 2}" r="${r}" stroke-dasharray="${(c * v).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${s / 2} ${s / 2})"/><text x="50%" y="50%" dy=".35em" text-anchor="middle">${Math.round(v * 100)}%</text></svg>`; };
function durability() {
  const all = filtered(DF), rook = all.filter((x) => x.rookie), risky = all.filter((x) => x.av.risk !== 'low');
  const list = DF.show === 'rookies' ? rook : DF.show === 'risk' ? risky : all;
  const th = (...a) => thS(DF, ...a), dash = '<span class="mute">–</span>';
  // Which players the summary cards and the risk overview count: the table's
  // rows (team, position, unranked filters), the top of the rankings, starred
  // players, the connected league roster, or players picked by hand.
  const V = leagueView(), lgIds = lgState(V) === 'ok' && V.me ? new Set(boardIds(V.me)) : null;
  if (DF.scope === 'league' && !lgIds) DF.scope = 'all';
  const topN = (k) => R.filter((x) => x.n.eligible && x.nRank <= k);
  const SCOPES = [
    ['all', 'Everyone shown', () => all, 'The players in the table below (team, position and “Include unranked” filters).'],
    ['top50', 'Top 50 ranked', () => topN(50)], ['top100', 'Top 100 ranked', () => topN(100)], ['top150', 'Top 150 ranked', () => topN(150)],
    ['mine', `★ My team (${R.filter((x) => stars.has(x.p.id)).length})`, () => R.filter((x) => stars.has(x.p.id)), 'Your starred players.'],
    ...(lgIds ? [['league', `League roster: ${V.me.name}`, () => R.filter((x) => lgIds.has(x.p.id))]] : []),
    ['pick', `Hand-picked (${R.filter((x) => DPICK.has(x.p.id)).length})`, () => R.filter((x) => DPICK.has(x.p.id)), 'Tick players in the table’s Count column.'],
  ];
  const sc = SCOPES.find((z) => z[0] === DF.scope) ?? SCOPES[0], cnt = sc[2](), picking = sc[0] === 'pick';
  const scopeName = sc[0] === 'all' ? 'players shown' : sc[1].replace(/ \(\d+\)$/, '').replace(/^★ /, '');
  let tg = 0, pl = 0, missed = 0, ahead = 0, left = 0;
  for (const x of cnt) { const a = B.avail?.[x.p.id]; if (a) { tg += a[0]; pl += a[1]; missed += x.av.missed; } ahead += x.n.E ?? 0; left += x.n.G ?? 0; }
  const lav = tg ? pl / tg : null, n = cnt.length || 1, cRisky = cnt.filter((x) => x.av.risk !== 'low').length;
  const outNow = cnt.filter((x) => x.st.status === 'Out').length;
  const tiers = [['low', 'Low risk'], ['med', 'Medium risk'], ['high', 'High risk']].map(([k, l]) => { const c = cnt.filter((x) => x.av.risk === k).length; return { k, l, c, p: c / n }; });
  const pc1 = (v) => `${(v * 100).toFixed(1)}%`;
  // Rookie spotlight: the two rookies with the most adjusted FP/G × availability
  // (5+ games), so a productive rookie who also plays every night leads.
  const spot = rook.filter((x) => (B.avail?.[x.p.id]?.[1] ?? 0) >= 5 && x.wins.Season?.gp)
    .map((x) => ({ x, s: x.W.Season * (1 - x.av.haircut) * (x.av.availPct ?? 0) })).sort((a, b) => b.s - a.s).slice(0, 2).map((z) => z.x);
  const kpi = (ic, val, label, t, sub = '') => `<div class="kpi dk"${tipText(t)}><span class="kic">${dic(ic, 22)}</span><div><b class="num">${val}</b><small>${label}</small>${sub ? `<em>${sub}</em>` : ''}</div></div>`;
  const rcard = (x) => { const a = B.avail?.[x.p.id]; return `<button type="button" class="rsp" data-open="${x.p.id}" aria-label="${esc(x.p.name)}: open profile"><span class="rspp">${HEADSHOTS && x.p.photo !== false ? `<img src="${shot(x.p, true)}" alt="" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : `<span class="ini">${esc(initials(x.p.name))}</span>`}</span><span class="rspi"><span class="rspn"><b>${esc(x.p.name)}</b><em>Rookie</em></span><span class="rspm">${esc(x.p.pos.join('/'))}<i aria-hidden="true">|</i>${logo(x.p.teamId, 14)}${esc(x.p.team)}</span><span class="rsps num"><span>GP: <b>${a ? a[1] : 0}</b></span><span>Availability: <b>${pctTxt(x.av.availPct)}</b></span></span></span></button>`; };
  const row = (x) => {
    const p = x.p, a = B.avail?.[p.id], av = x.av, has = x.wins.Season?.gp > 0;
    return `<tr class="p${picking && DPICK.has(p.id) ? ' dpk-on' : ''}" data-pid="${p.id}" tabindex="0">${picking ? `<td class="dpk"><input type="checkbox" data-dpick="${p.id}"${DPICK.has(p.id) ? ' checked' : ''} aria-label="Count ${esc(p.name)}"></td>` : ''}<td class="num rk0">${x.n.eligible ? x.nRank : '–'}</td><td class="dst">${starBtn(p)}</td><td><div class="pl">${avatar(p, 28)}<span class="nm">${esc(p.name)}</span>${x.rookie ? `<span class="bd"${tipText('Rookie: no past NBA seasons on file, so durability uses the 25+ MPG median miss rate (about 21%).')}>R</span>` : ''}</div></td><td><span class="dtm">${logo(p.teamId, 18)}${esc(p.team)}</span></td><td class="hm">${esc(p.pos.join('/'))}</td><td>${stPill(x.st)}</td>
    <td class="num">${a ? a[1] : dash}</td><td class="num">${a ? av.missed : dash}</td><td>${availBar(av.availPct)}</td><td class="num hm"${a?.[2] ? tipText(`Sat ${a[2] - a[3]} of ${a[2]} second nights of back-to-backs.`) : ''}>${pctTxt(av.b2bRest)}</td><td class="num hm"${x.rookie ? tipText(`No past seasons: durability uses the rookie default miss rate (${pctTxt(x.inp.r)}).`) : ''}>${x.rookie ? '<span class="mute">—</span>' : pctTxt(x.inp.r)}</td><td class="num hm">${av.haircut ? `−${(av.haircut * 100).toFixed(1)}%` : '0%'}</td><td>${riskChip(x)}</td>
    <td class="num">${has ? f1(x.W.Season) : dash}</td><td class="num dadj"><b>${has ? f1(x.W.Season * (1 - av.haircut)) : dash}</b></td></tr>`;
  };
  const season = dd('dur-season', { label: 'Season', value: B.season, opts: [{ v: B.season, text: `${B.season.replace('-', '–')}`, bhtml: `<span class="tn">Season: ${esc(B.season.replace('-', '–'))}</span>` }] });
  view.innerHTML = `<div class="ph"><div><h1>Durability &amp; rookies</h1><p>Player availability, games missed and rookie development · ${esc(scoreName())} scoring</p></div><div class="row">${season}${presetSelect()}</div></div>
  <div class="dscope">${dd('dur-scope', { label: 'Stats count', value: sc[0], opts: SCOPES.map(([v, t]) => ({ v, text: t })), show: `<span class="tn">Count: ${esc(sc[1])}</span>` })}<span class="mute">${cnt.length} player${cnt.length === 1 ? '' : 's'} counted in the cards and risk overview${sc[3] ? ` · ${esc(sc[3])}` : ''}</span>${picking ? `<span class="fsp"></span><button type="button" class="btn sm" id="dpkall"${tipText('Tick every player the table shows right now.')}>Add all shown (${list.length})</button><button type="button" class="btn sm" id="dpkclr"${DPICK.size ? '' : ' disabled'}>Clear picks</button>` : ''}</div>
  <section class="kpis dkpis" aria-label="Summary">
  ${kpi('cal', missed.toLocaleString('en-US'), 'Games missed so far', `Games missed this season by the ${cnt.length} ${scopeName}, counting team games while on the roster.`, cnt.length ? `${f1(missed / n)} per player` : 'no players counted')}
  ${kpi('trend', Math.round(ahead).toLocaleString('en-US'), 'Expected to miss', `Games the rankings expect the ${cnt.length} ${scopeName} to miss the rest of the season: current injuries (out with no return date = the rest of the season) plus the durability haircut.`, left ? `of ${Math.round(left).toLocaleString('en-US')} games left (${pc1(ahead / left)})` : cnt.length ? 'no games left' : 'no players counted')}
  ${kpi('warn', cRisky, 'Medium &amp; high risk', TIPS.risk, cnt.length ? `${pc1(cRisky / n)} · ${outNow} out now` : 'no players counted')}
  <div class="kpi dk dlav"${tipText(`Games played out of team games while on the roster, summed over the ${cnt.length} ${scopeName}.`)}>${lav == null ? '' : ring(lav)}<div><b>${sc[0] === 'all' ? 'League availability' : 'Availability'}</b><small>${lav == null ? 'No games yet' : `${pc1(lav)} of games played`}</small><small>${lav == null ? '' : `${pc1(1 - lav)} missed`}</small></div></div>
  </section>
  <div class="dmid">
  <section class="card dov"><header><h2>Availability overview</h2><p class="mute">Durability risk distribution (${sc[0] === 'all' ? `${cnt.length} players` : `${esc(sc[1].replace(/ \(\d+\)$/, '').replace(/^★ /, ''))}: ${cnt.length} players`})</p></header><ul class="dtier">${tiers.map((t) => `<li${tipText(`${t.l}: ${t.c} of ${cnt.length} players. ${TIPS.risk}`)}><span class="dtl"><i class="rk-${t.k}" aria-hidden="true"></i>${t.l}</span><span class="mute num dtc">${t.c} players (${pc1(t.p)})</span><span class="dtb" aria-hidden="true"><i class="rk-${t.k}" style="width:${(t.p * 100).toFixed(1)}%"></i></span><span class="num dtp">${pc1(t.p)}</span></li>`).join('')}</ul></section>
  <section class="card drk"><header><h2>Rookie spotlight</h2><p class="mute">Top rookies by availability and production</p></header>${spot.length ? `<div class="rspg">${spot.map(rcard).join('')}</div>` : '<p class="mute nol1">No rookies with 5+ games under these filters.</p>'}</section>
  </div>
  <div class="fbar dbar">${teamPicker()}<div class="seg" id="grp" aria-label="Position">${[['', 'All'], ['g', 'G'], ['f', 'F'], ['c', 'C']].map(([v, l]) => `<button data-v="${v}" class="${F.grp === v ? 'on' : ''}">${l}</button>`).join('')}</div>
  <div class="seg" id="dshow" aria-label="Show">${[['', `Everyone <span class="num">(${all.length})</span>`], ['rookies', `Rookies <span class="num">(${rook.length})</span>`], ['risk', `Medium + high risk <span class="num">(${risky.length})</span>`]].map(([v, l]) => `<button data-v="${v}" class="${DF.show === v ? 'on' : ''}" aria-pressed="${DF.show === v}">${l}</button>`).join('')}</div>
  <span class="fsp"></span><label class="tog"><input type="checkbox" id="all" ${F.all ? 'checked' : ''}>Include unranked</label><button type="button" class="btn hdl" id="dcsv"${tipText('Download the table as shown (these rows, this order, your scoring) as a spreadsheet file.')}>${dlIcon()}Download CSV</button></div>
  <div class="tw"><table class="dut"><thead><tr>${picking ? `<th class="dpk"${tipText('Tick to count a player in the summary cards.')}>Count</th>` : ''}${th('rank', '#', 'num', tip('rank'))}${th('star', '<span aria-label="Starred">★</span>', 'dst')}${th('name', 'Player')}${th('team', 'Team')}${th('pos', 'Pos', 'hm')}${th('status', 'Status', '', tip('status'))}${th('gp', 'GP', 'num', tip('gpd'))}${th('missed', 'Missed', 'num', tip('missed'))}${th('availp', 'Avail', '', tip('availp'))}${th('b2b', 'B2B rest', 'num hm', tip('b2bp'))}${th('dur', '3-yr miss', 'num hm', tip('dur'))}${th('hc', 'Haircut', 'num hm', tip('hc'))}${th('risk', 'Risk', '', tip('risk'))}${th('raw', 'Raw FP/G', 'num', tip('raw'))}${th('adj', 'Adj FP/G', 'num', tip('adj'))}</tr></thead><tbody>
  ${list.map(row).join('')}</tbody></table>${list.length ? '' : '<div class="empty">No players match these filters.</div>'}</div>
  <p class="mute" style="margin-top:12px">${list.length} players shown. Adjusted FP/G = raw FP/G × (1 − haircut), haircut = min(15%, ½ × 3-season miss rate): the share of remaining games the rankings expect him to miss for durability alone. Rookies have no past seasons (3-yr miss shows —), so they get the median miss rate of players averaging 25+ minutes (about 21%), a 10.5% haircut. B2B rest rate: second nights of his team’s back-to-backs he sat out. Games missed count team games he was on the roster for. Only the ${esc(B.season)} season has game-by-game availability so far.</p>`;
  bindSection();
  view.querySelectorAll('#dshow button').forEach((b) => (b.onclick = () => { DF.show = b.dataset.v; saveDF(); route(true); }));
  bindDD('dur-scope', (v) => { DF.scope = v; saveDF(); route(true); });
  view.querySelectorAll('[data-dpick]').forEach((c) => (c.onchange = () => { const id = +c.dataset.dpick; c.checked ? DPICK.add(id) : DPICK.delete(id); saveDPICK(); route(true); }));
  const pa = $('#dpkall'); if (pa) pa.onclick = () => { list.forEach((x) => DPICK.add(x.p.id)); saveDPICK(); route(true); };
  const pc = $('#dpkclr'); if (pc) pc.onclick = () => { DPICK.clear(); saveDPICK(); route(true); };
  // The table as shown: these rows, this order, these figures.
  $('#dcsv').onclick = () => {
    const pc = (v) => (v == null ? '' : Math.round(v * 100)), out = [['#', 'Player', 'Rookie', 'Team', 'Pos', 'Status', 'GP', 'Missed', 'Avail %', 'B2B rest %', '3-yr miss %', 'Haircut %', 'Risk', 'Raw FP/G', 'Adj FP/G', 'Scoring'],
      ...list.map((x) => { const a = B.avail?.[x.p.id], has = x.wins.Season?.gp > 0; return [x.n.eligible ? x.nRank : '', x.p.name, x.rookie ? 'Yes' : '', x.p.team, x.p.pos.join('/'), x.st.status, a ? a[1] : '', a ? x.av.missed : '', pc(x.av.availPct), pc(x.av.b2bRest), pc(x.inp.r), r1(x.av.haircut * 100), x.av.risk ?? '', has ? r1(x.W.Season) : '', has ? r1(x.W.Season * (1 - x.av.haircut)) : '', scoreName()]; })];
    download('sportsdata-durability.csv', new Blob([toCSV(out)], { type: 'text/csv;charset=utf-8' }));
  };
  bindPreset();
}

// ---------- All-time: historical seasons under your scoring ----------
// A row for the All-time table: a historical season (lib/history.mjs) or,
// with "Include 2026-27 players" on, an active player's season so far.
// Bonuses are left out for every row: historical seasons have no game logs.
const PGK = ['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'tpm', 'fgm', 'fga', 'ftm', 'fta', 'tpa', 'oreb', 'dreb', 'pf'];
function legendRow(L, pnb) {
  const sums = legendSums(L);
  return { kind: 'h', id: L.id, L, name: L.name, season: L.season, team: L.team, pos: L.pos, gp: L.gp, pg: L.pg, sums, fpg: fpg(sums, pnb), miss: untracked(L, pnb) };
}
function activeRow(x, pnb) {
  const s = x.wins.Season, gp = s.gp;
  return { kind: 'a', id: x.p.id, x, name: x.p.name, season: B.season, team: x.p.team, pos: posGroup(x.p.pos) ?? '', gp, pg: Object.fromEntries(PGK.map((k) => [k, s[k] / gp])), sums: s, fpg: fpg(s, pnb), miss: [] };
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
const pctH = (m, a) => (a ? ((m / a) * 100).toFixed(1) : '<span class="mute">–</span>');
// Per-stat breakdown for one row: per game × points each = FP per game.
function splitHTML(r, pnb) {
  const lines = perGameBreakdown(r.sums, pnb);
  const miss = r.miss.length ? `<p class="mute">Not tracked in ${esc(r.season)} (counted as 0): ${r.miss.map((k) => esc(STATS.find((s) => s.k === k)?.l ?? k)).join(', ')}.</p>` : '';
  const peak = Math.max(1, ...lines.map(b => Math.abs(b.fpg)));
  const cells = lines.map(b => `<div class="contribution">
    <small>${esc(b.label)}</small>
    <div class="equation"><span>${fmt(b.perGame)} × ${fmt(b.points)} =</span> <b class="${b.fpg < 0 ? 'dn' : ''}">${fmt(b.fpg)}</b></div>
    <i aria-hidden="true" style="--share:${100 * Math.abs(b.fpg) / peak}%"></i>
  </div>`).join('');
  return `<div class="contributions">${cells}</div>${miss}`;
}
// Era filter: by the year a season started.
const ERAS = [['', 'All eras'], ['60', '1960s–70s'], ['80', '1980s–90s'], ['00', '2000s–10s'], ['20', '2020s']];
const GROUP_NAME = { G: 'guards', F: 'forwards', C: 'centers' };
const eraOf = (season) => { const y = +String(season).slice(0, 4); return y < 1980 ? '60' : y < 2000 ? '80' : y < 2020 ? '00' : '20'; };
// The player a row's headshot belongs to: the active player, or the
// historical one by NBA person id (no id: initials only).
const rowP = (r) => (r.kind === 'a' ? r.x.p : { id: r.L.nba, name: r.name, photo: r.L.nba ? undefined : false });
const dlIcon = () => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${XICON.csv}</svg>`;
// Top 3 by FP/G of the rows shown: watermark place, cut-out photo, the season.
function podium(top) {
  if (!top.length) return '';
  return `<div class="hpod">${top.map((r, i) => {
    const p = rowP(r), cur = r.kind === 'a', [first, ...rest] = r.name.split(' ');
    const img = bigShot(p);
    const attr = cur ? `data-open="${r.id}" aria-label="${esc(r.name)}, ${i + 1}: open profile"` : `data-hpod="${esc(r.id)}" aria-label="${esc(r.name)} ${esc(r.season)}, ${i + 1}: show the stat breakdown"`;
    return `<button type="button" class="hpc" ${attr}${tipText(`#${i + 1} by FP/G among the seasons shown: ${f1(r.fpg)} FP/G with your ${scoreName()} scoring (bonuses left out: old seasons have no game logs). ${cur ? 'Click to open his profile.' : 'Click for the stat-by-stat breakdown.'}`)}><span class="hpn" aria-hidden="true">${i + 1}</span><span class="hpp"><span class="ini">${esc(initials(r.name))}</span>${img}</span><span class="hpi"><span class="hpnm"><span>${esc(first)}</span>${rest.length ? `<span>${esc(rest.join(' '))}</span>` : ''}${cur ? `<span class="hnow"${tipText(`${B.season} season so far: ${r.gp} games played.`)}>NOW</span>` : ''}</span><span class="hpsub num">${esc(r.season.replace('-', '–'))}<i aria-hidden="true">|</i>${esc(r.team)}</span><span class="hpv"><b class="num">${f1(r.fpg)}</b> FP/G</span><span class="podMeter" aria-hidden="true"><i style="width:${100*Math.max(0,r.fpg)/Math.max(1,top[0].fpg)}%"></i></span></span></button>`;
  }).join('')}</div>`;
}
function legends() {
  const pnb = noBonus(prof), q = ($('#gsearch').value || '').trim().toLowerCase();
  // 2026-27 positional averages, bonuses off so they match historical rows.
  const posNB = benchContext(R.map((x) => ({ pos: x.p.pos, gp: x.inp.gp, mpg: x.inp.mpg, season: x.wins.Season })), pnb).pos;
  let rows = LEGENDS.map((L) => legendRow(L, pnb));
  if (HF.active) rows.push(...R.filter((x) => x.n.eligible && x.wins.Season?.gp).map((x) => activeRow(x, pnb)));
  rows = rows.filter((r) => (!HF.grp || r.pos === HF.grp) && (!HF.era || eraOf(r.season) === HF.era) && (!q || r.name.toLowerCase().includes(q) || r.team.toLowerCase() === q));
  for (const r of rows) r.vpos = posNB[r.pos] ? r.fpg - posNB[r.pos].fpg : null;
  const S = HS[HF.sort] ?? HS.fpg, k = hDir() === 'asc' ? 1 : -1;
  rows.sort((a, b) => { const va = S.f(a), vb = S.f(b), na = va == null, nb = vb == null; if (na !== nb) return na ? 1 : -1; return k * (na ? 0 : S.s ? String(va).localeCompare(String(vb)) : va - vb) || b.fpg - a.fpg; });
  const byFpg = [...rows].sort((a, b) => b.fpg - a.fpg), place = new Map(byFpg.map((r, i) => [r, i + 1]));
  const nh = LEGENDS.length, cs = B.season.slice(2);
  view.innerHTML = `<div class="ph"><div><h1>All-time seasons</h1><p>${nh} notable regular seasons scored with ${esc(scoreName())} points, per game. Change your scoring and every figure here recalculates from the full box score.</p></div>
  <div class="row">${presetSelect()}<a class="btn" href="#scoring">Edit points</a></div></div>
  ${podium(byFpg.slice(0, 3))}
  <div class="hbar"><div class="seg" id="hgrp"${tipText('Filter by primary position: guards, forwards or centers.')}>${[['', 'All'], ['G', 'Guards'], ['F', 'Forwards'], ['C', 'Centers']].map(([v, l]) => `<button data-v="${v}" class="${HF.grp === v ? 'on' : ''}" aria-pressed="${HF.grp === v}">${l}</button>`).join('')}</div>
  <span class="hvr" aria-hidden="true"></span>
  <span class="hera"${tipText('Filter by the decade each season started in.')}><span class="hl">Era:</span>${dd('hera', { label: 'Era', value: HF.era, opts: ERAS.map(([v, text]) => ({ v, text })) })}</span>
  <label class="tog"${tipText(`Adds every ranked ${B.season} player's season so far.`)}><input type="checkbox" id="hact" ${HF.active ? 'checked' : ''}>Include current season</label>
  <span class="fsp"></span><span class="mute hcount"${tipText('Seasons matching the filters and the search box.')}>${rows.length} season${rows.length === 1 ? '' : 's'}</span>
  <button type="button" class="btn hdl" id="hcsv"${tipText('Download the table as shown (these rows, this order, your scoring) as a spreadsheet file.')}>${dlIcon()}Download (CSV)</button></div>
  <div class="tw seasonTable" tabindex="0" role="region" aria-label="All-time season statistics"><table class="ht"><thead><tr>${thH('rk', '#', 'num', tipText('Place by FP/G among the rows shown.'))}${thH('name', 'Player')}${thH('season', 'Season')}${thH('team', 'Team', 'hm')}${thH('pos', 'Pos', 'hm', abbr('Pos'))}${thH('gp', 'GP', 'num hm', abbr('GP'))}${thH('min', 'MIN', 'num hm', abbr('MIN'))}${thH('pts', 'PTS', 'num', abbr('PTS'))}${thH('reb', 'REB', 'num', abbr('REB'))}${thH('ast', 'AST', 'num', abbr('AST'))}${thH('stl', 'STL', 'num hm', abbr('STL'))}${thH('blk', 'BLK', 'num hm', abbr('BLK'))}${thH('tov', 'TOV', 'num hm', abbr('TOV'))}${thH('tpm', '3PM', 'num hm', abbr('3PM'))}${thH('fgp', 'FG%', 'num hm', abbr('FG%'))}${thH('ftp', 'FT%', 'num hm', abbr('FT%'))}${thH('fpg', 'FP/G', 'num', tipText('Fantasy points per game with your scoring, bonuses left out (historical seasons have no game logs). Tap a row for the stat-by-stat breakdown.'))}${thH('vpos', `vs ${esc(cs)} pos. avg`, 'num hm', tipText(`FP/G minus the ${B.season} average of ranked players at the same position, bonuses left out on both sides.`))}</tr></thead><tbody>
  ${rows.map((r) => { const P = r.pg, cur = r.kind === 'a', v = r.vpos == null ? null : r1(r.vpos);
    return `<tr class="${cur ? 'p cur' : 'hrow'}" ${cur ? `data-pid="${r.id}"` : `data-hid="${r.id}"`} tabindex="0"><td class="num rk0">${place.get(r)}</td><td><div class="pl">${avatar(rowP(r), 28)}<span class="nm">${esc(r.name)}</span></div></td><td class="num">${esc(r.season)}</td><td class="hm">${esc(r.team)}</td><td class="hm">${esc(r.pos)}</td><td class="num hm">${r.gp}</td><td class="num hm">${pg1(P.min)}</td><td class="num">${pg1(P.pts)}</td><td class="num">${pg1(P.reb)}</td><td class="num">${pg1(P.ast)}</td><td class="num hm">${pg1(P.stl)}</td><td class="num hm">${pg1(P.blk)}</td><td class="num hm">${pg1(P.tov)}</td><td class="num hm">${pg1(P.tpm)}</td><td class="num hm">${pctH(P.fgm, P.fga)}</td><td class="num hm">${pctH(P.ftm, P.fta)}</td><td class="num hfp"><b>${f1(r.fpg)}</b></td><td class="num hm">${v == null ? '<span class="mute">–</span>' : `<span class="dbg ${v >= 0 ? 'up' : 'dn'}"${tipText(`${f1(r.fpg)} FP/G vs ${f1(posNB[r.pos].fpg)}, the ${B.season} average for ranked ${GROUP_NAME[r.pos] ?? r.pos} (bonuses left out).`)}>${sd(r.vpos)}</span>`}</td></tr>${cur ? '' : `<tr class="bk" hidden data-hbk="${r.id}"><td colspan="18"><div class="seasonDetail"><div class="seasonActions"><strong>${esc(r.name)} · ${esc(r.season)}</strong><a class="btn sm" href="#season-${r.id}">Open full profile ${dic("arrow",14)}</a><a class="btn sm" href="#compare" data-hcmp="${r.id}">Compare players</a></div>${splitHTML(r, pnb)}</div></td></tr>`}`; }).join('')}</tbody></table>${rows.length ? '' : '<div class="empty">No seasons match these filters.</div>'}</div>
  <p class="mute seasonNote">Per-game regular-season averages as published by Basketball-Reference. Stats the NBA had not started tracking count as 0 (3-pointers from 1979-80; steals, blocks and offensive rebounds from 1973-74; turnovers from 1977-78); tap an older season to see which. Double-double, triple-double and 40/50-point bonuses need game logs, so they are left out for every row, active players included, to keep the comparison fair.</p>`;
  const re = () => { saveHF(); route(true); };
  view.querySelectorAll('#hgrp button').forEach((b) => (b.onclick = () => { HF.grp = b.dataset.v; re(); }));
  bindDD('hera', (v) => { HF.era = v; re(); });
  $('#hact').onchange = (e) => { HF.active = e.target.checked; re(); };
  // The table as shown: these rows, this order, these figures.
  $('#hcsv').onclick = () => {
    const pc = (m, a) => (a ? r1((m / a) * 100) : ''), n1 = (x) => (x == null ? '' : r1(x));
    const out = [['#', 'Player', 'Season', 'Team', 'Pos', 'GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', '3PM', 'FG%', 'FT%', 'FP/G', `vs ${B.season} pos avg`, 'Scoring'],
      ...rows.map((r) => [place.get(r), r.name, r.season, r.team, r.pos, r.gp, ...['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'tpm'].map((s) => n1(r.pg[s])), pc(r.pg.fgm, r.pg.fga), pc(r.pg.ftm, r.pg.fta), r1(r.fpg), n1(r.vpos), `${scoreName()}, bonuses left out`])];
    download('sportsdata-all-time-seasons.csv', new Blob([toCSV(out)], { type: 'text/csv;charset=utf-8' }));
  };
  view.querySelectorAll('th[data-hsort]').forEach((t) => {
    const go = () => { const key = t.dataset.hsort; HF.dir = HF.sort === key ? (hDir() === 'asc' ? 'desc' : 'asc') : null; HF.sort = key; re(); view.querySelector(`th[data-hsort="${key}"]`)?.focus(); };
    t.onclick = go; t.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  });
  const flip = (r, open) => { const b = view.querySelector(`[data-hbk="${r.dataset.hid}"]`); b.hidden = open == null ? !b.hidden : !open; r.setAttribute('aria-expanded', String(!b.hidden)); };
  view.querySelectorAll('tr[data-hid]').forEach((r) => {
    r.setAttribute('aria-expanded', 'false');
    r.onclick = () => flip(r); r.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(r); } };
  });
  // A historical podium card opens its row's breakdown and scrolls to it.
  view.querySelectorAll('[data-hpod]').forEach((b) => (b.onclick = () => { const r = view.querySelector(`tr[data-hid="${b.dataset.hpod}"]`); if (!r) return; flip(r, true); r.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); r.focus({ preventScroll: true }); }));
  view.querySelectorAll('[data-hcmp]').forEach((a) => (a.onclick = () => { const [, b] = cmpPair(); cmp = ['h:' + a.dataset.hcmp, b && !b.legend ? b.p.id : null]; store.set('sl-cmp', cmp); }));
  bindPreset();
}

function favorites() {
  const V = leagueView(), st = lgState(V);
  const seg = V ? `<div class="seg" id="myv" role="group" aria-label="Show">${[['stars', 'Starred'], ['league', 'Weekly lineup']].map(([v, l]) => `<button type="button" data-v="${v}" class="${myView === v ? 'on' : ''}" aria-pressed="${myView === v}">${l}</button>`).join('')}</div>` : '';
  const head = (sub) => `<div class="ph"><div><h1>My Team</h1><p>${sub}</p></div><div class="row">${seg}${leagueSwitch()}</div></div>`;
  const bind = () => { bindLeagueSwitch(); view.querySelectorAll('#myv button').forEach((b) => (b.onclick = () => { myView = b.dataset.v; store.set('sl-myteam', myView); route(true); })); };
  if (V && myView === 'league') {
    if (st !== 'ok') { view.innerHTML = `${head('Your roster in a connected league.')}<div class="card empty">${st === 'loading' ? 'Loading your league…' : esc(V.d.err)}</div>`; bind(); return; }
    // Any team's roster: yours unless another was picked (here or from the
    // standings). The picker lists every team in standings order.
    const T = (LT.k === lgActive && V.team(LT.id)) || V.me;
    if (!T) { view.innerHTML = `${head(esc(V.lg.name))}<div class="card empty">Your team is not in this league any more. ${lgOpenBtn('Open leagues', 'lnk')}</div>`; bind(); return; }
    weeklyLineup(V, T, head, bind);
    return;
  }
  const mine = R.filter((x) => stars.has(x.p.id)).sort((a, b) => b.n.value - a.n.value);
  // Starred players no longer on the board (released, retired) stay saved;
  // say so instead of silently dropping them.
  const gone = [...stars].filter((id) => !PL.has(id) || !R.some((x) => x.p.id === id)).length;
  view.innerHTML = `${head(`Players you starred, saved in this browser.${mine.length ? ` <span class="num">${mine.length}</span> player${mine.length === 1 ? '' : 's'}.` : ''}`)}${mine.length ? `<div class="grid">${mine.map(card).join('')}</div>` : '<div class="card empty">Tap the ★ on any player to add them here.</div>'}${gone ? `<p class="mute" style="margin-top:12px">${gone} starred player${gone === 1 ? ' is' : 's are'} not on the current board.</p>` : ''}`;
  bind();
}
// ---------- weekly lineup (My team, league view; lib/league.mjs lineupWeek) ----------
// Each day of the Monday–Sunday matchup week: who is in a starting slot, who
// is on the bench or IR, and whose NBA team plays. Only starters with a game
// that day score. Days already played use his real box score under the
// league's scoring; days to come use his projection (league scoring, news)
// × the chance he plays (injury status, durability), as on the lock-in page.
// ESPN keeps a lineup per day (fetched once per league per visit); Sleeper
// shares only the lineup set now, used for every day.
const LUD = new Map();   // league key -> { state: 'loading'|'ok'|'err', days?: Map date -> { teamId: { ext: slot } } }
let LUDAY = '';          // '' = today, 'week' = the whole week, or a date (this visit only)
function loadLineups(l) {
  const k = lgKey(l), have = LUD.get(k);
  if (l.src !== 'espn' || (have && have.state !== 'err')) return;
  LUD.set(k, { state: 'loading' });
  lgFetch({ src: 'espn', id: l.id, lineup: '1' })
    .then((d) => LUD.set(k, { state: 'ok', days: new Map((d.days ?? []).filter((x) => x.slots).map((x) => [x.date, x.slots])) }))
    .catch((e) => LUD.set(k, { state: 'err', err: e.message }))
    .finally(() => {
      if (lgActive !== k) return;
      if (location.hash === '#favorites') route(true);
      else if (openId != null && DRW.id === openId) { const x = R.find((z) => z.p.id === openId); if (x) loadView($('#drawer .pdw'), x, DRW); }
    });
}
// Everything lineupWeek needs for one team in the active league.
function lineupCtx(V, T) {
  const wk = weekOf(TODAY), dates = DOW.map((_, i) => addDays(wk.start, i));
  const lu = V.lg.lineups === 'daily' ? LUD.get(lgKey(V.l)) : null;
  const daily = lu?.state === 'ok' ? lu.days : null;
  const slotOf = (p, d) => { const m = daily?.get(d)?.[T.id]; return m ? m[p.ext] ?? null : p.slot ?? null; };
  const gameOf = (p, d) => (SCHED.get(PL.get(p.pid)?.teamId) ?? []).find((g) => g.date === d) ?? null;
  const pointsOf = (p, d, g) => {
    const pl = PL.get(p.pid), e = V.evals.get(p.pid);
    const line = (pl?.recent || []).find((l) => l.date === d);
    if (line) return { pts: lineFP(line, V.lprof), actual: true, played: true };
    if (g.status === 3 || d < TODAY) return { pts: 0, actual: true, played: false };
    const left = (SCHED.get(pl?.teamId) ?? []).filter((x) => x.date >= TODAY && x.status !== 3);
    const chance = playProbs(e?.status, left.length, IN.now.get(p.pid)?.r)[Math.max(0, left.findIndex((x) => x.date === d))] ?? 1;
    return { pts: (e ? e.proj * (1 + e.adj) : 0) * chance, actual: false, played: false, chance };
  };
  const known = T.players.filter((p) => p.pid != null && PL.has(p.pid));
  return { dates, wk, daily, lu, known, off: T.players.filter((p) => !known.includes(p)), W: lineupWeek(known, dates, { slotOf, gameOf, pointsOf, slots: V.lg.slots }) };
}
const slotBadge = (slot) => `<span class="lus${slot === 'BE' ? ' be' : slot === 'IR' ? ' ir' : ''}">${esc(slot ?? '–')}</span>`;
const luGame = (r) => (!r.game ? '<span class="luoff">Off</span>' : `<span class="nxc">${oppTxt(r.game)} <small>${r.actual ? 'Final' : isLive(r.game) ? 'Live' : gameWhen(r.game, TODAY)}</small></span>`);
// The note after the points (DNP or the chance he plays) always takes the same
// width, so the numbers line up on every day.
const luPts = (r, pts) => {
  if (!pts) return '';
  const v = !r.game ? '<span class="mute num">0.0</span>' : r.actual ? `<b class="num">${f1(r.pts)}</b>` : `<span class="num">${f1(r.pts)}</span>`;
  const note = !r.game ? '' : r.actual ? (r.played ? '' : 'DNP') : r.chance < 0.995 ? `${Math.round(r.chance * 100)}%` : '';
  return `${v}<small class="mute lupc">${note}</small>`;
};
function weeklyLineup(V, T, head, bind) {
  loadLineups(V.l);
  const { dates, wk, daily, lu, known, off, W } = lineupCtx(V, T);
  const mineT = V.me && String(T.id) === String(V.me.id);
  const pts = Object.values(V.lg.scoring.w).some((v) => v !== 0);   // categories leagues: games only
  const sel = LUDAY === 'week' ? 'week' : dates.includes(LUDAY) ? LUDAY : TODAY;
  const D = sel === 'week' ? null : W.days[dates.indexOf(sel)];
  const xOf = (pid) => R.find((x) => x.p.id === pid);
  const ids = known.map((p) => p.pid).filter((id) => xOf(id)), allOn = ids.length && ids.every((id) => stars.has(id));
  // This week's opponent, marked in the team picker.
  const mu = V.lg.schedule.find((m) => m.week === V.lg.week && V.me && (String(m.a) === String(V.me.id) || String(m.b) === String(V.me.id)));
  const oppId = mu ? String(String(mu.a) === String(V.me.id) ? mu.b : mu.a) : null;
  const topts = V.table.map((t) => { const me = V.me && String(t.id) === String(V.me.id); return { v: String(t.id), text: `${t.name} ${t.owner ?? ''}`, html: `<span class="tn">${esc(t.name)}${me ? ' <small class="mute">· you</small>' : String(t.id) === oppId ? ' <small class="mute">· this week’s opponent</small>' : ''}<small class="mute"> · ${record(t)}</small></span>`, bhtml: `<span class="tn">${/^team\b/i.test(t.name) ? '' : '<span class="tc">Team</span> '}${esc(t.name)}</span>` }; });   // no "Team Team 7"
  const isOpp = String(T.id) === oppId;
  const quick = mineT ? (oppId ? '<button type="button" class="btn sm" id="lgopp">View opponent</button>' : '') : V.me ? '<button type="button" class="btn sm" id="lgmine">Back to my team</button>' : '';
  const dayTabs = `<div class="seg lutabs" id="ludays" role="group" aria-label="Day">${[['week', 'Full week'], ...dates.map((d, i) => [d, DOW[i]])].map(([v, l]) => `<button type="button" data-d="${v}" class="${sel === v ? 'on' : ''}${v === TODAY ? ' now' : ''}" aria-pressed="${sel === v}"${v === 'week' ? '' : tipText(`${dlabel(v)}${v === TODAY ? ' (today)' : ''}`)}>${l}</button>`).join('')}</div>`;
  const bar = `<div class="fbar lgrb">${dd('lgtm', { label: 'Team', value: String(T.id), search: V.table.length > 8, opts: topts })}${quick}${dayTabs}<span class="fsp"></span>${ids.length ? `<button type="button" class="btn sm" id="lgstarall"${tipText(allOn ? 'Remove every player on this roster from My team.' : 'Add every player on this roster to My team, so the rest of the site (News favorites, lock-in watchlist) follows them.')}>${allOn ? 'Unstar all' : `★ Star all ${ids.length}`}</button>` : ''}</div>`;
  // Summary strip.
  const kpi = (ic, label, val, sub, t) => `<div class="kpi"${tipText(t)}><span class="kic">${dic(ic)}</span><div><small>${label}</small><b class="num">${val}</b><em>${sub}</em></div></div>`;
  const dayName = (d) => (d === TODAY ? 'today' : `${DOW[dates.indexOf(d)]} ${dlabel(d)}`);
  const S = D ?? W.week;
  const intel = known.some((p) => xOf(p.pid)) ? leagueIntel(V, T, W) : null;
  const strip = `<section class="lwk${intel ? '' : ' luk'}" aria-label="Lineup summary">
    ${kpi('users', 'Active starters playing', `${S.active} / ${S.slots ?? '–'}`, D ? `starting slots with a game ${dayName(sel)}` : 'starter games across the week', 'Starters whose NBA team plays that day and who are not ruled out, out of the league’s starting slots. Full week: the same, added up over Monday to Sunday.')}
    ${pts ? kpi('trend', 'Projected points', f1(S.proj), S.actual ? `${f1(S.actual)} scored · ${f1(S.proj - S.actual)} still to come` : D ? `starters with a game ${dayName(sel)}` : 'starters with games, Mon–Sun', `Only players in a starting slot whose team plays that day count; bench, IR and off days add nothing. Played games use the real box score, games to come the projection under this league’s scoring × the chance he plays.`) : kpi('trend', 'Starter games', S.active, 'categories league: games, not points', 'This league scores categories, so points are not projected.')}
    ${kpi('warn', 'Benched with a game', S.benchGames, S.benchGames && pts ? `≈ ${f1(S.benchPts)} pts left on the bench` : S.benchGames ? 'could start instead' : 'nobody wasted on the bench', 'Players in a bench (BE) slot whose team plays that day: their points do not count unless they are moved into the lineup.')}
    ${intel ? ratingKpi({ rate: intel.rate, title: 'Roster strength', ctxLine: `Value compares this team’s best ${V.lg.slots || 10} projected FP/G (league scoring) with the other ${V.lg.teams.length - 1} teams.` }) : ''}
  </section>`;
  const rk = (pid) => intel?.risk.get(pid);
  const status = (pid) => { const x = xOf(pid); return x ? stPill(x.st) : ''; };
  const riskCell = (pid) => { const k = rk(pid); return k ? riskPill(k, true) : '<span class="mute">–</span>'; };
  const pcell = (p) => { const pl = PL.get(p.pid), k = rk(p.pid); return `<div class="pl">${avatar(pl, 28)}<span class="nm">${esc(pl.name)}</span>${k ? riskDot(k) : ''}<small class="mute">${esc(pl.team ?? '')}</small></div>`; };
  const rowHTML = (r) => `<tr class="p${r.slot && !r.starter && r.plays ? ' luwarn' : ''}${r.slot == null ? ' luna' : ''}" data-pid="${r.p.pid}" tabindex="0"><td>${slotBadge(r.slot)}</td><td>${pcell(r.p)}</td><td class="hm">${status(r.p.pid)}</td>${intel ? `<td class="hm">${riskCell(r.p.pid)}</td>` : ''}<td class="lug">${luGame(r)}${!r.starter && r.plays && r.slot ? ` <span class="lubad">${r.slot === 'IR' ? 'Playing on IR' : 'Playing on bench'}</span>` : ''}</td>${pts ? `<td class="num">${r.starter ? luPts(r, true) : r.game ? `<span class="mute num">${f1(r.pts)}</span><small class="lupc"></small>` : ''}</td>` : ''}</tr>`;
  const thead = (first) => `<thead><tr><th class="lc-s">Slot</th><th>${first}</th><th class="hm lc-st">Status</th>${intel ? `<th class="hm lc-rk"${tipText('Injury risk (Low, Moderate, High) and its reason; hover a pill for the estimated games missed.')}>Risk</th>` : ''}<th class="lc-g">Game</th>${pts ? '<th class="num lc-n">Pts</th>' : ''}</tr></thead>`;
  let body;
  if (D) {
    const order = (a, b) => slotRank(a.slot) - slotRank(b.slot) || (b.pts - a.pts);
    const st = D.rows.filter((r) => r.starter).sort(order), bn = D.rows.filter((r) => !r.starter && r.slot != null).sort(order), gone = D.rows.filter((r) => r.slot == null);
    const empty = Math.max(0, (D.slots ?? 0) - st.length);
    body = `<section class="card lut"><header><h2>Active lineup</h2><p class="mute">${st.length} starter${st.length === 1 ? '' : 's'}${empty ? ` · ${empty} empty slot${empty === 1 ? '' : 's'}` : ''} · ${dayName(sel)}</p></header><div class="tw"><table class="lkt lutb">${thead('Starter')}<tbody>${st.map(rowHTML).join('') || `<tr><td colspan="6" class="mute">No starters set for this day.</td></tr>`}</tbody>${pts ? `<tfoot><tr><td colspan="2">Counted (starters with a game)</td><td class="hm"></td>${intel ? '<td class="hm"></td>' : ''}<td></td><td class="num"><b>${f1(D.proj)}</b></td></tr></tfoot>` : ''}</table></div></section>
    <section class="card lut"><header><h2>Bench &amp; IR</h2><p class="mute">Not counted${D.benchGames ? ` · ${D.benchGames} on the bench with a game` : ''}</p></header><div class="tw"><table class="lkt lutb">${thead('Player')}<tbody>${bn.map(rowHTML).join('') || `<tr><td colspan="6" class="mute">Nobody on the bench or IR.</td></tr>`}</tbody></table></div></section>
    ${gone.length ? `<p class="mute">Not on this roster ${dayName(sel)}: ${gone.map((r) => esc(PL.get(r.p.pid)?.name ?? '')).join(', ')}.</p>` : ''}`;
  } else {
    // Full week: one row per player, a cell per day (slot + opponent).
    const today = W.days[dates.indexOf(TODAY)] ?? W.days[0];
    const rowsT = [...today.rows].sort((a, b) => slotRank(a.slot) - slotRank(b.slot) || b.pts - a.pts);
    const cell = (d, p) => {
      const r = W.days[dates.indexOf(d)].rows.find((z) => z.p === p);
      if (!r || r.slot == null) return '<td class="luc luna"><span class="mute">–</span></td>';
      if (!r.game) return `<td class="luc"><span class="mute">${r.starter ? `${esc(r.slot)} · off` : '—'}</span></td>`;
      const cls = r.starter ? (r.plays ? 'on' : 'out') : r.slot === 'BE' && r.plays ? 'warn' : '';
      return `<td class="luc ${cls}"${tipText(`${DOW[dates.indexOf(d)]} ${dlabel(d)}: ${r.slot} ${r.game.home ? 'vs' : '@'} ${triOf(r.game.opp)}${pts && r.starter ? ` · ${f1(r.pts)} pts${r.actual ? '' : ' projected'}` : ''}${r.starter ? '' : ' · not counted'}`)}><b>${esc(r.slot)}</b> <span>${oppTxt(r.game)}</span>${pts && r.starter && r.actual && !r.played ? '<small>DNP</small>' : pts && r.starter && (r.actual || r.plays) ? `<small class="num">${f1(r.pts)}</small>` : r.starter && !r.plays ? '<small>Out</small>' : ''}</td>`;
    };
    const wkPts = (p) => W.days.reduce((a, d) => { const r = d.rows.find((z) => z.p === p); return a + (r?.starter && r.game ? r.pts : 0); }, 0);
    body = `<section class="card lut"><header><h2>Week at a glance</h2><p class="mute">${wkLabel(wk)} · slot and opponent each day; amber = on the bench with a game</p></header><div class="tw"><table class="lkt lumx"><thead><tr><th class="lc-p">Player</th>${dates.map((d, i) => `<th class="${d === TODAY ? 'now' : ''}">${DOW[i]} <small>${dlabel(d).split(' ')[1]}</small></th>`).join('')}${pts ? '<th class="num lc-w">Week</th>' : ''}</tr></thead><tbody>${rowsT.map((r) => `<tr class="p" data-pid="${r.p.pid}" tabindex="0"><td>${pcell(r.p)}</td>${dates.map((d) => cell(d, r.p)).join('')}${pts ? `<td class="num"><b>${f1(wkPts(r.p))}</b></td>` : ''}</tr>`).join('')}</tbody>${pts ? `<tfoot><tr><td>Counted</td>${W.days.map((d) => `<td class="num lutot${d.proj ? '' : ' z'}">${f1(d.proj)}</td>`).join('')}<td class="num"><b>${f1(W.week.proj)}</b></td></tr></tfoot>` : ''}</table></div></section>`;
  }
  const src = V.lg.lineups === 'daily'
    ? (lu?.state === 'ok' ? 'Lineups day by day from ESPN: past days as they were set, later days as set now.' : lu?.state === 'err' ? `ESPN’s daily lineups did not load (${esc(lu.err)}); every day shows the lineup set now.` : 'Loading ESPN’s daily lineups; until then every day shows the lineup set now.')
    : 'Sleeper shares only the lineup set now, so every day of the week uses it.';
  view.innerHTML = `${head(`${esc(T.name)}${mineT ? ' (you)' : isOpp ? ' (this week’s opponent)' : T.owner ? ` · ${esc(T.owner)}` : ''} in ${esc(V.lg.name)} (${SRC_NAME[V.lg.src]}) · <span class="num">${record(T)}</span> · week of ${wkLabel(wk)}`)}${bar}${strip}${known.length ? body : '<div class="card empty">None of this roster is on the board.</div>'}
  ${off.length ? `<p class="mute" style="margin-top:12px">Not on the board (no single match, or not in the NBA data), so not counted: ${off.map((p) => esc(p.name ?? `${SRC_NAME[V.lg.src]} player ${p.ext}`)).join(', ')}.</p>` : ''}
  <p class="mute" style="margin-top:12px">${src} Points use this league’s scoring. Only starters whose team plays that day count; bench and IR never do. Played games use the box score; games to come use the projection × the chance he plays (the % shown), from his injury status and durability.</p>`;
  bind();
  bindDD('lgtm', (v) => { LT = { k: lgActive, id: v }; route(true); });
  const mb = $('#lgmine'); if (mb) mb.onclick = () => { LT = { k: '', id: '' }; route(true); };
  const ob = $('#lgopp'); if (ob) ob.onclick = () => { LT = { k: lgActive, id: oppId }; route(true); };
  view.querySelectorAll('#ludays button').forEach((b) => (b.onclick = () => { LUDAY = b.dataset.d === TODAY ? '' : b.dataset.d; route(true); view.querySelector(`#ludays [data-d="${b.dataset.d}"]`)?.focus(); }));
  const sa = $('#lgstarall'); if (sa) sa.onclick = () => { starRoster(ids, !allOn); route(true); $('#lgstarall')?.focus(); };
}
// Player view: his Monday–Sunday in the active league (first team that has him).
function lineupCard(x) {
  const V = leagueView(); if (!V || V.d.state !== 'ok') return '';
  const T = V.lg.teams.find((t) => t.players.some((p) => p.pid === x.p.id)); if (!T) return '';
  loadLineups(V.l);
  const { dates, W } = lineupCtx({ ...V }, { ...T, players: T.players.filter((p) => p.pid === x.p.id) });
  const pts = Object.values(V.lg.scoring.w).some((v) => v !== 0);
  const cells = W.days.map((d, i) => {
    const r = d.rows[0]; if (!r) return '';
    const cls = r.slot == null ? 'luna' : !r.game ? '' : r.starter ? (r.plays ? 'on' : 'out') : r.slot === 'BE' && r.plays ? 'warn' : '';
    return `<div class="lud ${cls}${dates[i] === TODAY ? ' now' : ''}"><small>${DOW[i]} ${dlabel(dates[i]).split(' ')[1]}</small>${r.slot == null ? '<span class="mute">–</span>' : slotBadge(r.slot)}<span>${r.game ? oppTxt(r.game) : '<span class="mute">Off</span>'}</span>${r.game && r.actual && !r.played ? '<small>DNP</small>' : pts && r.game && r.starter && (r.actual || r.plays) ? `<b class="num">${f1(r.pts)}</b>` : r.game && !r.plays ? '<small>Out</small>' : ''}</div>`;
  }).join('');
  return pcard('This Week in Your League', `${esc(T.name)}${V.me && String(T.id) === String(V.me.id) ? ' (you)' : ''} · ${esc(V.lg.name)} · slot and opponent, Mon–Sun`, `<div class="ludays">${cells}</div>`);
}
// Star / unstar one player: saved at once, every star button for that player
// on the page (card, table row, drawer, compare) updated in place, the My Team
// page and sidebar count re-drawn. Other tabs follow through the storage event.
function paintStars() {
  document.querySelectorAll('[data-star]').forEach((b) => {
    const id = +b.dataset.star, on = stars.has(id), name = PL.get(id)?.name ?? 'player';
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', `${on ? 'Remove' : 'Add'} ${name} ${on ? 'from' : 'to'} my team`);
  });
  const c = $('#starCount'); if (c) c.textContent = stars.size ? String(stars.size) : '';
}
function toggleStar(id) {
  if (!Number.isInteger(id) || id <= 0) return;
  stars.has(id) ? stars.delete(id) : stars.add(id);
  store.set('sl-stars', [...stars]);
  paintStars();
  // My Team, and the lock-in page's Featured watchlist (starred players first).
  if (location.hash === '#favorites' || location.hash === '#lockin' || location.hash === '#news') route(true);
}
function compare() {
  const [A, B2] = cmpPair(), hist = !!(A?.legend || B2?.legend);
  view.innerHTML = `<div class="cph"><h1>Player comparison</h1><div class="row" id="cmpwin">${hist ? '<span class="mute cwn">Whole seasons, bonuses left out</span>' : winSeg()}</div><span class="fsp"></span>${exportBar(true)}</div>${hero()}${h2hCard()}${A && B2 ? `<div class="cg3${hist ? ' c2' : ''}">${hist ? '' : cmpTrendCard(A, B2)}${radarCard(A, B2)}${effCard(A, B2)}</div>${hist ? splitCard(A, B2, false) : ''}` : ''}`;
  bindCmp(); if (!hist) drawTrend(); fillEff();
}
// News page filter: which label to show (saved per browser). Team filter,
// how many feed rows are shown and the full injury list: this visit only.
const NEWS_FILTERS = [['all', 'All'], ['official', 'Official'], ['reported', 'Reported'], ['rumor', 'Rumor'], ['signal', 'Signals']];
let newsConf = NEWS_FILTERS.some(([k]) => k === store.get('sl-nconf')) ? store.get('sl-nconf') : 'all';
let NT = '', NMORE = 30, NINJ = false;
// Favorites only: news for starred players (My team), saved per browser.
let NFAV = store.get('sl-nfav') === true;
// Card titles for the spotlight: what kind of update it is.
const SPOT_TITLE = { injury: 'Injury update', trade: 'Trade talk', practice: 'Practice note', lineup: 'Lineup change', minutes: 'Minutes trend', dnp: 'Did not play', article: 'Story', status: 'Availability update' };
// Status pill colour: Out rose, Questionable / Doubtful amber, the rest calm.
const stPillCls = (s) => (s === 'Out' ? 'out' : s === 'Doubtful' ? 'dbt' : s === 'Questionable' ? 'q' : 'ok');
// "Out (counted as season)" -> "Counted as season"; "Out until Dec 12" -> "Until Dec 12".
function stDetail(st) {
  const l = statusLabel(st), s = st.status;
  const d = (s === 'Min restriction' ? l.replace(/^Minutes (cap|restriction)\s*/, (m, k) => (k === 'cap' ? 'Cap ' : '')) : l.startsWith(s) ? l.slice(s.length) : l).replace(/^[\s·(]+|\)$/g, '');
  return d ? d[0].toUpperCase() + d.slice(1) : '';
}
// Box-score signal direction from its kind and headline (lib/news-items.mjs signalsFor).
const sigDir = (r) => (r.kind === 'dnp' ? ['dn', 'DNP'] : r.kind === 'minutes' ? ['dn', 'Minutes'] : /^Started/.test(r.item?.headline ?? '') ? ['up', 'Starter'] : /bench/i.test(r.item?.headline ?? '') ? ['dn', 'Bench'] : ['', ITEM_KIND[r.kind] ?? 'Signal']);
// Minutes over his last games: a small line plus "31 → 18 MIN", the average
// of the 5 games before his newest → the newest, as the box-score signal
// compares them. A coach's-decision DNP has no minutes line: "21 → DNP".
function minSpark(p, dnp = false) {
  const m = (p.recent || []).slice(dnp ? -5 : -6).map((l) => Number(l.minutes) || 0);
  if (m.length < 4) return `<span class="mute"${tipText('Fewer than 4 games this season on file: too few for a trend.')}>–</span>`;
  const W = 84, H = 24, mx = Math.max(...m, 1), mn = Math.min(...m, 0), y = (v) => H - 3 - ((v - mn) / (mx - mn || 1)) * (H - 6);
  const prior = dnp ? m : m.slice(0, -1), avg = prior.reduce((a, b) => a + b, 0) / prior.length;
  const pts = m.map((v, i) => [((i / (m.length - 1)) * (W - 6) + 3).toFixed(1), y(v).toFixed(1)]);
  return `<span class="nrl"${tipText(`Minutes in his last ${m.length} games, oldest first: ${m.map((v) => Math.round(v)).join(', ')}. ${dnp ? `Average ${Math.round(avg)}; then he did not play (coach’s decision).` : `${Math.round(avg)} is the average of the first ${m.length - 1}.`}`)}><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>${pts.map(([x, yy]) => `<circle cx="${x}" cy="${yy}" r="2" fill="currentColor"/>`).join('')}</svg><b class="num">${Math.round(avg)} → ${dnp ? 'DNP' : `${Math.round(m.at(-1))} MIN`}</b></span>`;
}
function news() {
  let hurt = R.filter((x) => x.st.status !== 'Healthy').sort((a, b) => b.n.value - a.n.value || a.p.name.localeCompare(b.p.name));
  const byId = new Map(R.map((x) => [x.p.id, x]));
  const tagTxt = (tags) => tags.map((t) => TAG_LABEL[t] ?? t).join(' · ');
  // One feed, newest first: reporter posts, news items (trade talk, signals,
  // stories) and the statuses the official report and ESPN set. head / sub
  // are HTML for the row; plain is the same words as text (spotlight, search).
  let feed = [
    ...(B.news ?? []).map(([pid, source, tier, status, ret, cap, tags, url, at, conf]) => {
      const sl = status ? statusLabel({ status, return_date: ret, return_confirmed: !!conf, cap }) : '';
      const plain = sl || tagTxt(tags) || 'Role news';
      return { x: byId.get(pid), conf: confOf(source, tier), kind: status ? 'injury' : 'lineup', spot: status ? 'status' : 'lineup', source, tier, url, at, plain, head: esc(plain), sub: esc(sl && tags.length ? tagTxt(tags) : status ? 'Injury status' : 'Role news') };
    }),
    ...ITEMS.map((i) => {
      const u = safeUrl(i.url);
      return { x: i.pid ? byId.get(i.pid) : null, tid: i.tid, conf: i.conf, kind: i.kind, spot: i.kind, item: i, source: i.source, tier: i.tier, url: i.url, at: i.at, plain: i.headline, head: u ? ext(u, esc(i.headline)) : esc(i.headline), sub: `${esc(ITEM_KIND[i.kind] ?? '')}${u ? '' : '<span class="nolink"> · no link on file</span>'}` };
    }),
    ...hurt.map((x) => [x, B.src?.[x.p.id]]).filter(([, s]) => s && (s[1] === 0 || s[0] === 'ESPN')).map(([x, s]) => ({
      x, conf: confOf(s[0], s[1]), kind: 'injury', spot: 'status', source: s[0], tier: s[1], url: s[2], at: s[3], plain: statusLabel(x.st), head: esc(statusLabel(x.st)), sub: esc(s[1] === 0 ? 'Official injury report' : 'ESPN injury list'),
    })),
  ].filter((r) => r.x || r.tid).sort((a, b) => (Date.parse(b.at ?? 0) || 0) - (Date.parse(a.at ?? 0) || 0));
  // Favorites only: every part of the page narrows to starred players.
  const isFav = (x) => !!x && stars.has(x.p.id), favN = feed.filter((r) => isFav(r.x)).length;
  if (NFAV) { feed = feed.filter((r) => isFav(r.x)); hurt = hurt.filter(isFav); }
  const count = {}; for (const r of feed) count[r.conf] = (count[r.conf] ?? 0) + 1;
  const byConf = feed.filter((r) => newsConf === 'all' || r.conf === newsConf);
  const shown = byConf.filter((r) => !NT || String(r.x?.p.teamId ?? r.tid) === NT);
  const label = NEWS_FILTERS.find(([k]) => k === newsConf)[1];

  // Spotlight: the newest update for each of the most valuable players (last
  // 48 hours when there are three, else the whole window), one per player.
  const fresh = (r) => Date.now() - (Date.parse(r.at ?? 0) || 0) < 48 * 3600e3;
  const spotPool = byConf.filter((r) => r.x), seen = new Set(), spots = [];
  for (const pool of [spotPool.filter(fresh), spotPool]) {
    for (const r of [...pool].sort((a, b) => b.x.n.value - a.x.n.value)) { if (spots.length >= 3) break; if (!seen.has(r.x.p.id)) { seen.add(r.x.p.id); spots.push(r); } }
  }
  const srcName = (r) => { const u = srcHref(r.source, r.url); return r.source ? (u ? ext(u, esc(r.source)) : esc(r.source)) : ''; };
  const spotCard = (r) => {
    const p = r.x.p, t = TEAMS.get(p.teamId);
    const img = bigShot(p);
    return `<article class="nrc" data-pid="${p.id}" tabindex="0" aria-label="${esc(p.name)}: ${esc(SPOT_TITLE[r.spot] ?? 'Update')}"><span class="nrph"><span class="ini">${esc(initials(p.name))}</span>${img}</span><div class="nri"><b class="nrn">${esc(p.name)}</b><span class="nrm">${t ? logo(t.id, 16) : ''}${esc(p.team)}<i aria-hidden="true">•</i>${esc(p.pos.join('/'))}</span><h3>${esc(SPOT_TITLE[r.spot] ?? 'Update')}</h3><p>${r.head}</p><div class="nrf">${confChip(r.conf)}<span class="nrsrc">${srcName(r)}</span><span class="nrt"${r.at ? tipText(etTime(r.at)) : ''}>${r.at ? etShort(r.at) : ''}</span></div></div></article>`;
  };

  // Latest updates rows.
  const who = (r) => {
    const t = TEAMS.get(r.x?.p.teamId ?? r.tid);
    const pic = r.x ? avatar(r.x.p, 40) : logo(r.tid, 40);
    const nm = r.x ? `<b>${esc(r.x.p.name)}</b><small>${esc(r.x.p.team)}${r.x.p.pos.length ? ` • ${esc(r.x.p.pos.join('/'))}` : ''}</small>` : `<b>${t ? esc(t.name) : 'Team'}</b><small>${t ? esc(t.tri) : ''} • Team</small>`;
    return `<span class="nra">${pic}${r.x && t ? `<span class="nrb">${logo(t.id, 16)}</span>` : ''}</span><span class="nrw">${nm}</span>`;
  };
  const q = (r) => esc(`${r.x?.p.name ?? ''} ${r.x?.p.team ?? ''} ${r.plain ?? ''} ${r.source ?? ''}`.toLowerCase());
  const feedRow = (r, i) => `<div class="nrr"${i >= NMORE ? ' hidden data-more' : ''}${r.x ? ` data-pid="${r.x.p.id}"` : ''} data-q="${q(r)}">${who(r)}<div class="nrx"><div class="nrhd"><span class="nrtg">${confChip(r.conf)}</span>${r.head}</div><small>${r.sub}</small></div><div class="nrz"><span class="num">${r.at ? etTime(r.at) : ''}</span><small>${srcName(r)}${r.tier ? ` · ${TIER[r.tier]}` : ''}</small></div></div>`;
  // Every row is on the page (a few hundred at most); rows past NMORE wait
  // behind "Show more", and the search box looks through all of them.
  const page = shown;
  const teamOpts = [{ v: '', text: 'All teams', html: '<span class="tlogo"></span><span class="tn">All teams</span>', bhtml: '<span class="tn">All teams</span>' }, ...teamList().map((t) => ({ v: String(t.id), text: `${t.name} ${t.tri}`, html: `${logo(t.id)}${teamName(t)}` }))];
  const offUrl = Object.values(B.src ?? {}).filter((s) => s[1] === 0 && safeUrl(s[2])).sort((a, b) => (Date.parse(b[3] ?? 0) || 0) - (Date.parse(a[3] ?? 0) || 0))[0]?.[2];
  const reportHref = safeUrl(offUrl) ?? ESPN_INJ;
  const reportLink = `<a class="btn sm nrv" href="${esc(reportHref)}" target="_blank" rel="noopener noreferrer"${tipText(offUrl ? 'The newest official NBA injury report (PDF), in a new tab.' : 'ESPN’s NBA injury list, in a new tab.')}>View report <span aria-hidden="true">↗</span></a>`;

  // Injury report: every ranked player not healthy, most valuable first.
  const was = new Map(R.filter((x) => x.o && (x.o.status?.status ?? 'Healthy') !== x.st.status).map((x) => [x.p.id, statusLabel(x.o.status)]));
  const injRows = (NINJ ? hurt : hurt.slice(0, 8)).map((x) => {
    const s = x.st.status, d = stDetail(x.st), t = TEAMS.get(x.p.teamId), w = was.get(x.p.id);
    return `<tr data-pid="${x.p.id}" tabindex="0"><td><span class="nrw1">${esc(x.p.name)}</span>${w ? `<span class="nrnew"${tipText(`Changed in the last ${F.since === 'd7' ? '7 days' : '24 hours'}: was ${w}.`)}>New</span>` : ''}</td><td><span class="nrtm">${t ? logo(t.id, 16) : ''}${esc(x.p.team)}</span></td><td><span class="nrst"><span class="nrq ${stPillCls(s)}"${stTip(x.st)}>${esc(s === 'Min restriction' ? 'Min cap' : s)}</span>${d ? `<small>${esc(d)}</small>` : ''}</span></td></tr>`;
  }).join('');
  // Early signals: the newest box-score signal for each player.
  const sigSeen = new Set(), sigs = feed.filter((r) => r.conf === 'signal' && r.x && !sigSeen.has(r.x.p.id) && sigSeen.add(r.x.p.id)).slice(0, 6);
  const sigRows = sigs.map((r) => { const [dir, l] = sigDir(r), t = TEAMS.get(r.x.p.teamId); return `<tr data-pid="${r.x.p.id}" tabindex="0"><td><span class="nrw1">${esc(r.x.p.name)}</span><span class="nrtm">${t ? logo(t.id, 14) : ''}${esc(r.x.p.team)}</span></td><td><span class="nrdir ${dir}"${tipText(r.item.headline)}>${dir === 'up' ? '↑' : dir === 'dn' ? '↓' : ''} ${esc(l)}</span></td><td>${minSpark(r.x.p, r.kind === 'dnp')}</td></tr>`; }).join('');
  const favNone = 'You haven’t starred anyone yet. Tap the ☆ next to any player (Rankings, Board, a player page) and his news shows here.';
  const favQuiet = 'None of your starred players has news in the last 14 days.';
  const info = (t) => `<span class="nrinfo" tabindex="0" role="img" aria-label="${esc(t)}"${tipText(t)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg></span>`;

  view.innerHTML = `<div class="ph nrhd0"><div><h1>News &amp; injuries</h1><p>Player availability, breaking news and early signals</p></div></div>
  <div class="nrp" role="group" aria-label="Show news labelled">${NEWS_FILTERS.map(([k, l]) => `<button type="button" data-nf="${k}" class="${newsConf === k ? 'on' : ''}" aria-pressed="${newsConf === k}"${k === 'all' ? '' : tipText(CONFIDENCE[k]?.tip ?? '')}>${l}<span class="num">${k === 'all' ? feed.length : count[k] ?? 0}</span></button>`).join('')}<span class="nrsep" aria-hidden="true"></span><button type="button" id="nfav" class="nrfav${NFAV ? ' on' : ''}" aria-pressed="${NFAV}"${tipText(stars.size ? `Only news for the ${stars.size} player${stars.size === 1 ? '' : 's'} you starred (My team).` : 'Star players anywhere on the site, then show only their news here.')}><i class="nrfi" aria-hidden="true">${NFAV ? '★' : '☆'}</i>Favorites only<span class="num">${favN}</span></button></div>
  ${spots.length ? `<section class="nrs" aria-label="Top updates">${spots.map(spotCard).join('')}</section>` : ''}
  <div class="nrg">
  <section class="nrcard nru" aria-label="Latest updates"><header class="nrh"><h2>Latest updates <span class="mute num" id="nrcnt">(${shown.length})</span></h2><div class="nrctl">${dd('nteam', { label: 'Team', value: NT, search: true, cls: 'tsel', opts: teamOpts })}<label class="nrsrch"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" id="nsearch" placeholder="Search updates…" aria-label="Search updates" autocomplete="off" spellcheck="false"></label>${reportLink}</div></header>
  <div class="nrlist">${page.map(feedRow).join('')}</div>
  <p class="mute nrempty" id="nrempty"${shown.length ? ' hidden' : ''}>${NFAV && !stars.size ? favNone : NFAV && !feed.length ? favQuiet : feed.length ? `Nothing labelled “${esc(label)}”${NT ? ' for this team' : ''}${NFAV ? ' for your starred players' : ''} in the last 14 days.` : 'No news in the last 14 days.'}</p>
  ${shown.length > NMORE ? `<div class="nrmore"><button type="button" class="btn sm" id="nmore">Show more <span class="mute num">${shown.length - NMORE} left</span></button></div>` : ''}</section>
  <div class="nrside">
  <section class="nrcard nrj" aria-label="Injury report"><header class="nrh"><h2>Injury report</h2>${info('Every ranked player not listed healthy, from the official NBA injury report, ESPN and tracked reporters, most valuable first. The newest official report or Tier 1–2 reporter wins; ESPN and Tier 3 only fill gaps. Tap a player for details.')}<span class="fsp"></span>${hurt.length > 8 ? `<button type="button" class="btn sm nrv" id="ninj" aria-expanded="${NINJ}">${NINJ ? 'Show fewer' : `View all ${hurt.length}`} <span aria-hidden="true">${NINJ ? '↑' : '→'}</span></button>` : ''}</header>
  ${hurt.length ? `<table class="nrtb"><thead><tr><th>Player</th><th>Team</th><th>Status</th></tr></thead><tbody>${injRows}</tbody></table>` : `<p class="mute">${NFAV ? (stars.size ? 'All your starred players are healthy.' : favNone) : 'No injuries on file right now.'}</p>`}</section>
  <section class="nrcard nrk" aria-label="Early signals"><header class="nrh"><h2>Early signals <span class="mute num">(${count.signal ?? 0})</span></h2>${info('Worked out from box scores: a big drop in minutes, a coach’s-decision DNP, or a move into or out of the starting lineup. A hint, not a report; it never moves the rankings. The line shows minutes over his last 6 games: the average of the first 5, then the newest.')}<span class="fsp"></span>${sigs.length ? `<button type="button" class="btn sm nrv" id="nsig"${tipText('Show every box-score signal in Latest updates.')}>View all <span aria-hidden="true">→</span></button>` : ''}</header>
  ${sigs.length ? `<table class="nrtb"><thead><tr><th>Player</th><th>Signal</th><th>Minutes trend (last 6)</th></tr></thead><tbody>${sigRows}</tbody></table>` : `<p class="mute">No box-score signals${NFAV ? ' for your starred players' : ''} in the last 14 days.</p>`}</section>
  </div></div>
  <p class="mute" style="margin-top:12px">Labels: <b>Official</b> is the NBA's injury report; <b>Reported</b> is ESPN or a Tier 1–2 reporter; <b>Rumor</b> is trade talk, "per sources" or a Tier 3 account; <b>Box-score signal</b> is worked out from minutes, starts and DNPs. Rumors, signals and stories are shown for context only: they never move a player's ranking. "Out" with no return date counts as out for the season. A return date is shown only when a source states it; estimates show as "return not confirmed". Headlines and source names open the post, report or story they came from. Updated ${etTime(B.runs.now)}.</p>`;
  view.querySelectorAll('[data-nf]').forEach((b) => (b.onclick = () => { newsConf = b.dataset.nf; NMORE = 30; store.set('sl-nconf', newsConf); route(true); view.querySelector(`[data-nf="${newsConf}"]`)?.focus(); }));
  bindDD('nteam', (v) => { NT = v; NMORE = 30; route(true); });
  $('#nfav').onclick = () => { NFAV = !NFAV; NMORE = 30; store.set('sl-nfav', NFAV); route(true); $('#nfav')?.focus(); };
  // Search filters the rows on this page in place, so typing keeps focus.
  const box = $('#nsearch'), rows = [...view.querySelectorAll('.nrr')], none = $('#nrempty').textContent, moreBox = view.querySelector('.nrmore');
  box.oninput = () => {
    const s = box.value.trim().toLowerCase();
    let n = 0; rows.forEach((r) => { const ok = s ? r.dataset.q.includes(s) : !r.hasAttribute('data-more'); r.hidden = !ok; if (ok) n++; });
    $('#nrcnt').textContent = `(${s ? n : shown.length})`;
    if (moreBox) moreBox.hidden = !!s;
    const e = $('#nrempty'); e.hidden = n > 0; e.textContent = s ? `No updates match “${box.value.trim()}”.` : none;
  };
  const more = $('#nmore'); if (more) more.onclick = () => { NMORE += 30; route(true); };
  const inj = $('#ninj'); if (inj) inj.onclick = () => { NINJ = !NINJ; route(true); $('#ninj')?.focus(); };
  const sigBtn = $('#nsig'); if (sigBtn) sigBtn.onclick = () => { newsConf = 'signal'; NMORE = 30; store.set('sl-nconf', newsConf); route(true); view.querySelector('.nru')?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' }); };
}
// The preset "Reset" goes back to: the last preset with numbers you chose.
let basePreset = PRESETS.find((p) => p.id === prof.preset)?.w ? prof.preset : DEFAULT_PRESET;
let hideZero = store.get('sl-hidezero') === true;
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(fmt(n));
function scoring() {
  view.innerHTML = `<div class="ph"><div><h1>Scoring settings</h1><p>Every stat is worth whatever your league says: any number, including decimals, negatives or 100. Saved only in this browser.</p></div><button class="btn" id="reset"></button></div>
  <div class="presets">${PRESETS.map((p) => `<button type="button" class="pre" data-pre="${p.id}" aria-pressed="false"><b>${esc(p.name)}</b><small>${esc(p.note)}</small></button>`).join('')}</div>
  <div class="sc"><div><div class="sbar"><label class="tog"><input type="checkbox" id="hidez" ${hideZero ? 'checked' : ''}>Hide unused stats</label><span class="mute" id="nact"></span></div>
  <div class="tw"><table class="wt"><thead><tr><th>Stat</th><th class="num">Points each</th><th>Counts</th></tr></thead><tbody>${STATS.map((s) => (s.g ? `<tr class="grp" data-grp><td colspan="3">${s.g}</td></tr>` : `<tr data-row="${s.k}"><td><label for="w-${s.k}">${s.l}</label></td><td class="num"><input type="text" inputmode="decimal" id="w-${s.k}" data-k="${s.k}" value="${prof.w[s.k]}" autocomplete="off"></td><td><label class="tog"><input type="checkbox" data-on="${s.k}" ${prof.on[s.k] ? 'checked' : ''}>On</label></td></tr>`)).join('')}
  <tr><td colspan="3"><label class="tog"><input type="checkbox" id="stack" ${prof.stack ? 'checked' : ''}>A triple-double also earns the double-double bonus</label><span class="mute">A 50-point game earns both the 40+ and 50+ bonuses.</span></td></tr></tbody></table></div><p class="mute hzn" id="hzn" hidden></p></div>
  <div class="card ex" id="ex"></div></div>`;
  // Unused = worth 0 points or switched off. Dimmed always; hidden with the
  // toggle on. Rows only hide on a full repaint, a toggle or leaving a box,
  // never while you type in them, so a row you set to 0 does not vanish
  // under the cursor.
  const unused = (k) => !prof.on[k] || prof.w[k] === 0;
  const tidy = (hide) => {
    if (!$('#nact')) return; // left the page
    const rows = [...view.querySelectorAll('tr[data-row]')];
    rows.forEach((r) => { const u = unused(r.dataset.row); r.classList.toggle('zero', u); if (hide) r.hidden = hideZero && u && !r.contains(document.activeElement); });
    if (hide) view.querySelectorAll('tr[data-grp]').forEach((g) => { let n = g.nextElementSibling, any = false; while (n && n.dataset.row) { if (!n.hidden) any = true; n = n.nextElementSibling; } g.hidden = !any; });
    const on = rows.filter((r) => !unused(r.dataset.row)).length, hid = rows.filter((r) => r.hidden).length;
    $('#nact').textContent = `${on} of ${rows.length} stats count`;
    const h = $('#hzn'); h.hidden = !hid; h.textContent = hid ? `${hid} unused stat${hid === 1 ? '' : 's'} hidden. Untick “Hide unused stats” to edit them.` : '';
  };
  $('#hidez').onchange = (e) => { hideZero = e.target.checked; store.set('sl-hidezero', hideZero); tidy(true); };
  const ex = () => {
    const top = R.filter((x) => x.n.eligible).sort((a, b) => a.nRank - b.nRank).slice(0, 3);
    const g = (o) => lineFP({ fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, pts: 0, ...o }, prof);
    const rules = STATS.filter((s) => s.k && prof.on[s.k] && prof.w[s.k]).map((s) => `<li><span>${esc(s.l)}</span><b class="num">${signed(prof.w[s.k])}</b></li>`).join('');
    const stackNote = prof.on.td && prof.w.td && prof.on.dd && prof.w.dd ? `<p class="mute">${prof.stack ? 'A triple-double also earns the double-double bonus.' : 'A triple-double earns only the triple-double bonus.'}</p>` : '';
    $('#ex').innerHTML = `<h3>What your scoring means</h3><p class="mute" id="exname">${esc(scoreName())}</p>
    <p class="mute" style="margin-top:12px">Rules in effect</p>${rules ? `<ul class="rules">${rules}</ul>` : '<p>No stat is worth any points yet. Enter your league’s values.</p>'}${stackNote}
    <p class="mute" style="margin-top:12px">Made 3-pointer</p><span class="big">${fmt(g({ fgm: 1, fga: 1, tpm: 1, tpa: 1, pts: 3 }))} FP</span><p class="mute">Made 2-pointer</p><span class="big">${fmt(g({ fgm: 1, fga: 1, pts: 2 }))} FP</span><p class="mute">Missed shot</p><span class="big">${fmt(g({ fga: 1 }))} FP</span><p class="mute">Made free throw</p><span class="big">${fmt(g({ ftm: 1, fta: 1, pts: 1 }))} FP</span>
    <p class="mute" style="margin-top:14px"><a href="#legends">How all-time seasons score under this →</a></p>
    <p class="mute" style="margin-top:14px">Top 3 under this scoring</p>${top.map((x) => `<div class="pl" style="margin:6px 0">${avatar(x.p, 34)}<b>${esc(x.p.name)}</b><span class="mute num">${f1(x.n.value)}</span></div>`).join('')}
    <p class="mute" style="margin-top:14px">Share this scoring: copy the code; anyone can paste it here.</p><textarea id="code" readonly aria-label="Scoring code">${esc(encodeProfile(prof))}</textarea><div class="row"><button class="btn" id="copy">Copy code</button><span id="msg" class="mute"></span></div>
    <textarea id="paste" aria-label="Paste a scoring code" placeholder="Paste a scoring code"></textarea><div class="row"><button class="btn pri" id="imp">Use pasted scoring</button></div>`;
    $('#copy').onclick = () => { navigator.clipboard?.writeText($('#code').value).then(() => ($('#msg').textContent = 'Copied.'), () => ($('#msg').textContent = 'Select the code and copy it.')); };
    $('#imp').onclick = () => { const p = decodeProfile($('#paste').value); if (!p) { $('#msg').textContent = 'That code is not valid.'; return; } prof = p; if (PRESETS.find((x) => x.id === p.preset)?.w) basePreset = p.preset; paint(true); };
  };
  // One repaint from `prof` for everything on the page: the preset buttons,
  // the reset label, every point box and switch (except the box being typed
  // in), the preview, the sidebar and the saved copy. The label follows the
  // numbers: edit ESPN's values and it reads Custom; type them back and it
  // reads ESPN again.
  const paint = (all) => {
    prof = syncPreset(prof);
    const B0 = PRESETS.find((x) => x.id === basePreset);
    view.querySelectorAll('.pre').forEach((b) => { const on = b.dataset.pre === prof.preset; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    $('#reset').textContent = `Reset to ${B0?.name ?? 'site default'}`;
    view.querySelectorAll('input[data-k]').forEach((i) => { if (all || (i !== document.activeElement && !i.classList.contains('bad'))) { i.value = String(prof.w[i.dataset.k]); i.classList.remove('bad'); } });
    view.querySelectorAll('input[data-on]').forEach((i) => { i.checked = !!prof.on[i.dataset.on]; });
    $('#stack').checked = prof.stack;
    commit(); ex(); tidy(all);
  };
  view.querySelectorAll('input[data-k]').forEach((i) => {
    i.oninput = () => {
      const t = i.value.trim(), n = Number(t);
      if (t === '' || t === '-' || !Number.isFinite(n)) { i.classList.add('bad'); i.setAttribute('aria-invalid', 'true'); return; }
      i.classList.remove('bad'); i.removeAttribute('aria-invalid'); prof.w[i.dataset.k] = n; paint();
    };
    // Leaving a box with something that is not a number puts the saved value back.
    i.onblur = () => { if (i.classList.contains('bad')) { i.value = String(prof.w[i.dataset.k]); i.classList.remove('bad'); i.removeAttribute('aria-invalid'); } setTimeout(() => tidy(true)); };
  });
  view.querySelectorAll('input[data-on]').forEach((i) => (i.onchange = () => { prof.on[i.dataset.on] = i.checked; paint(); }));
  $('#stack').onchange = (e) => { prof.stack = e.target.checked; paint(); };
  // A preset with numbers loads them. CBS / Fantrax / Custom have none: they
  // keep your current numbers as a starting point under that name.
  view.querySelectorAll('.pre').forEach((b) => (b.onclick = () => { const p = PRESETS.find((x) => x.id === b.dataset.pre); if (p.w) { prof = fromPreset(p.id); basePreset = p.id; } else prof = { ...prof, preset: p.id }; paint(true); }));
  $('#reset').onclick = () => { prof = fromPreset(basePreset); paint(true); };
  paint(true);
}

// ---------- benchmarks + availability (drawer, durability page) ----------
function benchTiles(x) {
  const g = GROUP[x.bm?.group] ?? 'position';
  return [['pos', `vs 2026-27 ${g}`], ['prev', `vs his ${prevSeason()}`], ['hist', `vs all-time ${g}`]].map(([k, l]) => {
    const b = x.bm?.[k];
    return `<div${bmTip(k, x)}><small>${esc(l)}</small><b class="${bmCls(b)}">${b ? sd(b.d) : '–'}</b><small>${b ? `${f1(k === 'hist' ? b.cur : x.bm.cur)} vs ${f1(b.ref)} FP/G` : k === 'prev' ? 'no games on file' : 'not enough games'}</small></div>`;
  }).join('');
}
const RISK_L = { high: 'High risk', med: 'Medium risk', low: 'Low risk' };
const riskChip = (x) => (x.av ? `<span class="bd rk-${x.av.risk}"${tipText(`${RISK_L[x.av.risk]}${x.av.why.length ? ': ' + x.av.why.join('; ') : ''}. ${TIPS.risk}`)}>${RISK_L[x.av.risk].split(' ')[0]}</span>` : '');
const pctTxt = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
function availLine(x) {
  const a = B.avail?.[x.p.id], av = x.av;
  if (!a) return '<p class="mute">No box scores for him yet this season.</p>';
  const raw = x.W.Season, adj = raw * (1 - av.haircut);
  return `<div class="win bmk"><div${tip('availp')}><small>Played</small><b>${a[1]}<small class="mute">of ${a[0]} · ${pctTxt(av.availPct)}</small></b></div><div${tip('b2bp')}><small>B2B rest rate</small><b>${pctTxt(av.b2bRest)}</b><small>${a[2] ? `sat ${a[2] - a[3]} of ${a[2]} second nights` : 'no back-to-backs yet'}</small></div><div${tip('dur')}><small>3-season miss rate</small><b>${pctTxt(x.inp.r)}</b><small>${x.rookie ? 'rookie default' : 'last 3 seasons'} · ${riskChip(x)}</small></div><div${tip('adj')}><small>Raw → adjusted FP/G</small><b>${f1(raw)} → ${f1(adj)}</b><small>−${(av.haircut * 100).toFixed(1)}% durability</small></div></div>`;
}

// ---------- most viewed ----------
// Drawer and player-page opens, counted in this browser only ('sl-views':
// id -> [opens, last opened ms], the 60 most recent kept). Never sent anywhere.
const loadViews = () => { const v = store.get('sl-views'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
let views = loadViews();
function bumpView(id) {
  const v = views[id] ?? [0, 0];
  views[id] = [Math.min(9999, (+v[0] || 0) + 1), Date.now()];
  views = Object.fromEntries(Object.entries(views).sort((a, b) => (+b[1][1] || 0) - (+a[1][1] || 0)).slice(0, 60));
  store.set('sl-views', views);
}
function mostViewed(n = 8) {
  const by = new Map(R.map((x) => [x.p.id, x]));
  return Object.entries(views).map(([id, v]) => ({ x: by.get(+id), n: +v[0] || 0, t: +v[1] || 0 })).filter((z) => z.x).sort((a, b) => b.n - a.n || b.t - a.t).slice(0, n);
}
function viewedStrip() {
  const list = mostViewed();
  if (!list.length) return '';
  return `<section class="mv" aria-label="Most viewed players"><h2>Most viewed</h2><ol>${list.map(({ x, n }) => `<li><button type="button" data-open="${x.p.id}"${tipText(`Opened ${n} time${n === 1 ? '' : 's'} in this browser`)}>${avatar(x.p, 24)}<span class="tn">${esc(x.p.name)}</span><span class="num">${x.n.eligible ? '#' + x.nRank : '–'}</span></button></li>`).join('')}</ol><button type="button" class="lnk" id="mvclr">Clear</button></section>`;
}
function bindViewed() {
  const c = $('#mvclr'); if (c) c.onclick = () => { views = {}; store.set('sl-views', views); route(true); };
}

// ---------- stat nuggets ----------
// Standout numbers computed from the board under this visitor's scoring.
// Streaks read each player's last 14 games played (what the board carries),
// so a run that fills all 14 shows as "14+".
const isDD = (l) => ['pts', 'reb', 'ast', 'stl', 'blk'].filter((k) => (l[k] ?? 0) >= 10).length >= 2;
const runOf = (lines, ok) => { let n = 0; for (let i = lines.length - 1; i >= 0 && ok(lines[i]); i--) n++; return n; };
const bestBy = (arr, f) => arr.reduce((b, x) => { const v = f(x); return v != null && Number.isFinite(v) && (!b || v > b.v) ? { x, v } : b; }, null);
const pctTxt1 = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`;
function nuggets() {
  const el = R.filter((x) => x.n.eligible && x.wins.Season?.gp >= 5 && x.W.Season > 0);
  if (!el.length) return [];
  const out = [], run = (x, ok) => { const r = x.p.recent || []; const n = runOf(r, ok); return { n, all: n > 0 && n >= r.length }; };
  const hot = bestBy(el.filter((x) => x.wins.L5?.gp >= 3), (x) => x.W.L5 / x.W.Season - 1);
  if (hot && hot.v > 0) out.push({ x: hot.x, k: 'Hottest stretch', big: pctTxt1(hot.v), sub: `${f1(hot.x.W.L5)} FP/G over his last 5 vs ${f1(hot.x.W.Season)} for the season` });
  const eff = bestBy(el.filter((x) => x.M.Season >= 20), (x) => x.W.Season / x.M.Season);
  if (eff) out.push({ x: eff.x, k: 'Most efficient', big: eff.v.toFixed(2), sub: 'FP per minute, best of everyone at 20+ MPG' });
  const role = bestBy(el.filter((x) => x.wins.L5?.gp >= 3), (x) => x.M.L5 - x.M.Season);
  if (role && role.v >= 2) out.push({ x: role.x, k: 'Minutes spike', big: `+${role.v.toFixed(1)}`, sub: `min/G over his last 5 (${f1(role.x.M.L5)} vs ${f1(role.x.M.Season)} season)` });
  const streak = bestBy(el, (x) => run(x, (l) => lineFP(l, prof) >= x.W.Season).n);
  if (streak && streak.v >= 3) out.push({ x: streak.x, k: 'Above-average run', big: `${streak.v}${run(streak.x, (l) => lineFP(l, prof) >= streak.x.W.Season).all ? '+' : ''}`, sub: 'straight games at or above his season FP/G' });
  const dbl = bestBy(el, (x) => run(x, isDD).n);
  if (dbl && dbl.v >= 3) out.push({ x: dbl.x, k: 'Double-double streak', big: `${dbl.v}${run(dbl.x, isDD).all ? '+' : ''}`, sub: 'straight games with a double-double' });
  // Season pace against the All-time page, bonuses off on both sides.
  const pnb = noBonus(prof), hist = LEGENDS.map((L) => fpg(legendSums(L), pnb));
  const pace = bestBy(el.filter((x) => x.wins.Season.gp >= 10), (x) => fpg(x.wins.Season, pnb));
  if (pace && hist.length) out.push({ x: pace.x, k: 'All-time pace', big: `#${hist.filter((v) => v > pace.v).length + 1}`, sub: `of ${hist.length + 1} next to the all-time seasons: ${f1(pace.v)} FP/G, no bonuses` });
  const pos = bestBy(el, (x) => x.bm?.pos?.d);
  if (pos) out.push({ x: pos.x, k: `Best vs ${GROUP[pos.x.bm.group] ?? 'position'}`, big: sd(pos.v), sub: `FP/G above the ${B.season} average at his position` });
  return out;
}
function nuggetStrip() {
  const list = nuggets();
  if (!list.length) return '';
  return `<section class="ng" aria-label="Stat nuggets"><header><h2>Stat nuggets</h2><span class="mute">${esc(scoreName())} scoring · regular season</span></header><div class="ngl">${list.map((g) => `<button type="button" class="ngt" data-open="${g.x.p.id}"><small>${esc(g.k)}</small><b class="num">${esc(g.big)}</b><span class="ngp">${avatar(g.x.p, 20)}<span class="tn">${esc(g.x.p.name)}</span></span><small>${esc(g.sub)}</small></button>`).join('')}</div></section>`;
}
// One player's standout numbers for the drawer (game log + board).
function playerNuggets(x, d) {
  const out = [], played = (d?.log || []).filter((g) => !g.dnp && g.type === 'regular');
  if (played.length) {
    const fps = played.map((g) => lineFP(g, prof));
    let hi = 0; fps.forEach((v, i) => { if (v > fps[hi]) hi = i; });
    out.push(['Season high', `${fmt(fps[hi])} FP`, `${played[hi].home ? 'vs' : '@'} ${played[hi].opp}, ${dlabel(played[hi].date)}`]);
    const r = runOf(played, (l) => lineFP(l, prof) >= x.W.Season);
    if (r >= 2) out.push(['Current run', `${r} straight`, 'games at or above his season FP/G']);
    const n = played.filter(isDD).length;
    if (n) out.push(['Double-doubles', String(n), `in ${played.length} games this season`]);
  }
  if (x.wins.L5?.gp >= 3 && x.W.Season > 0) out.push(['Last 5 vs season', pctTxt1(x.W.L5 / x.W.Season - 1), `${f1(x.W.L5)} vs ${f1(x.W.Season)} FP/G`]);
  if (x.M.Season >= 20 && x.wins.Season?.gp >= 5) {
    const pool = R.filter((z) => z.n.eligible && z.M.Season >= 20 && z.wins.Season?.gp >= 5).map((z) => z.W.Season / z.M.Season), v = x.W.Season / x.M.Season;
    out.push(['FP per minute', v.toFixed(2), `#${pool.filter((q) => q > v).length + 1} of ${pool.length} at 20+ MPG`]);
  }
  const g = x.bm?.group;
  if (g && x.n.eligible && x.wins.Season?.gp) {
    const pool = R.filter((z) => z.n.eligible && z.bm?.group === g && z.wins.Season?.gp).map((z) => z.W.Season);
    out.push([`Among ${GROUP[g]}`, `#${pool.filter((v) => v > x.W.Season).length + 1}`, `of ${pool.length} ranked, by season FP/G`]);
  }
  return out;
}

// ---------- profile: bio, story, career ----------
const ord = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const ageOn = (born, day) => { const [y, m, dd0] = born.split('-').map(Number), [Y, M, D] = day.split('-').map(Number); return Y - y - (M < m || (M === m && D < dd0) ? 1 : 0); };
const longDate = (iso) => { const d = new Date(iso + 'T12:00:00Z'); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
// Sums of every past regular season on file (career box scores go back to
// 2003-04, the first season of the longest active career).
const careerSums = (past) => { const t = {}; for (const s of past) for (const k of COLS) t[k] = (t[k] ?? 0) + (Number(s[k]) || 0); return t; };
function profileHTML(x, d) {
  const b = d?.bio ?? null, first = x.p.name.split(' ')[0];
  const seasonY = Number(String(B.season).slice(0, 4)), sinceY = Number(String(b?.since ?? '').slice(0, 4));
  const nth = sinceY && seasonY >= sinceY ? seasonY - sinceY + 1 : null;
  const age = b?.born ? ageOn(b.born, TODAY) : null;
  const draft = b?.draft ? `${b.draft.y} · Rd ${b.draft.r}, Pk ${b.draft.p}` : b?.undrafted ? 'Undrafted' : '–';
  const tiles = [
    ['Born', b?.born ? longDate(b.born) : '–', age != null ? `age ${age}` : ''],
    ['Height · weight', [b?.height, b?.weight].filter(Boolean).join(' · ') || '–', ''],
    ['From', b?.from || '–', ''],
    // No college: the team he came from (a club abroad, G League Ignite, a high school…).
    b?.college ? ['College', b.college, ''] : b?.pre ? ['Before the NBA', b.pre, ''] : ['College', '–', b ? 'none listed' : ''],
    ['Draft', draft, b?.draft?.t ? `by ${b.draft.t}` : ''],
    ['NBA since', b?.since || '–', nth ? `${ord(nth)} season` : ''],
  ];
  // The story: plain sentences from the facts above and his box scores.
  const S = [], src = b?.college || b?.pre;
  if (b?.draft) S.push(`${first} was drafted in ${b.draft.y}, round ${b.draft.r}, pick ${b.draft.p}${b.draft.t ? ` by ${b.draft.t}` : ''}${src ? `, out of ${src}` : ''}.`);
  else if (b?.undrafted) S.push(`${first} went undrafted${src ? ` out of ${src}` : ''} and earned his NBA roster spot anyway.`);
  if (b?.born) S.push(`Born ${longDate(b.born)}${b.from ? ` in ${b.from}` : ''}, he is ${age}.`);
  if (nth) S.push(nth === 1 ? `${B.season} is his rookie season.` : `${B.season} is his ${ord(nth)} NBA season.`);
  const past = d?.past ?? [], car = past.length ? careerSums(past) : null, has = x.wins.Season?.gp > 0;
  if (car?.gp) {
    const cf = fpg(car, prof), pool = past.filter((s) => s.gp >= 10), best = (pool.length ? pool : past).reduce((m, s) => (fpg(s, prof) > fpg(m, prof) ? s : m));
    S.push(`Over ${past.length} earlier regular season${past.length === 1 ? '' : 's'} (${car.gp} games) he averaged ${f1(cf)} FP/G under your scoring, peaking at ${f1(fpg(best, prof))} in ${best.season}.`);
    if (has) S.push(`This season's ${f1(x.W.Season)} is ${d1(x.W.Season, cf)} against that career mark${r1(x.W.Season) > r1(fpg(best, prof)) ? ': a career-high pace' : ''}.`);
  } else if (has) S.push(`No earlier NBA seasons on file, so this season's ${f1(x.W.Season)} FP/G over ${x.wins.Season.gp} games is his whole record so far.`);
  const nug = playerNuggets(x, d);
  return `<section><h3>Profile</h3><div class="bio">${tiles.map(([k, v, s]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b>${s ? `<small>${esc(s)}</small>` : ''}</div>`).join('')}</div>
  <h3 class="h3b">Player story</h3><p class="story">${S.length ? esc(S.join(' ')) : '<span class="mute">No bio on file yet.</span>'}</p>${b?.born || b?.draft || b?.undrafted ? '' : '<p class="mute">Birth date, college and draft fill in after the nightly bio update.</p>'}</section>
  ${nug.length ? `<section><h3>Stat nuggets</h3><div class="win bmk">${nug.map(([k, v, s]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b><small>${esc(s)}</small></div>`).join('')}</div></section>` : ''}`;
}

// ---------- export: copy, CSV, snapshot image ----------
// Built in the browser from the numbers on screen; nothing is uploaded.
// icons: the Compare header's version, with an icon on each button.
const XICON = { copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>', csv: '<path d="M12 4v11m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>', png: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>' };
const svgI = (d, n = 16) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const XMENU = [['copy', 'Copy summary'], ['csv', 'Download CSV'], ['png', 'Download image']];
const XSHARE = '<path d="M12 15V3m0 0-4 4m4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>';
// icons: true = icon and label buttons (Compare); 'menu' = one round Export
// button opening a small menu of the three actions (player tab bar).
const exportBar = (icons = false) => icons === 'menu'
  ? `<div class="xbar xio"><button type="button" class="btn xi xmb" aria-haspopup="menu" aria-expanded="false" aria-label="Export"${tipText('Export: copy a summary, or download a CSV or an image')}>${svgI(XSHARE)}</button><div class="xmn" role="menu" aria-label="Export" hidden>${XMENU.map(([k, l]) => `<button type="button" role="menuitem" tabindex="-1" data-xa="${k}">${svgI(XICON[k], 15)}${l}</button>`).join('')}</div><span class="mute xmsg" role="status" aria-live="polite"></span></div>`
  : `<div class="xbar${icons ? ' xic' : ''}">${[['copy', 'Copy summary'], ['csv', 'CSV'], ['png', icons ? 'Snapshot' : 'Snapshot image']].map(([k, l]) => `<button type="button" class="btn sm" data-xa="${k}"${icons && k === 'png' ? ' aria-label="Snapshot image"' : ''}>${icons ? svgI(XICON[k], 15) : ''}${l}</button>`).join('')}<span class="mute xmsg" role="status" aria-live="polite"></span></div>`;
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const csvCell = (v) => { if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''; let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCSV = (rows) => '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const CSV_HEAD = ['Player', 'Season', 'Team', 'Pos', 'Rank', 'Value', 'Status', 'L3 FP/G', 'L5 FP/G', 'L7 FP/G', 'L14 FP/G', 'Season FP/G', 'GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', '3PM', 'FG%', '3P%', 'FT%', 'Scoring'];
function csvRow(x) {
  const L = x.legend, w = (k) => (x.wins[k]?.gp && !L ? r1(x.W[k]) : '');
  return [x.p.name, L ? L.season : B.season, L ? L.team : TEAMS.get(x.p.teamId)?.name ?? x.p.team, x.p.pos.join('/'), x.n.eligible ? x.nRank : '', x.n.value == null ? '' : r1(x.n.value), L ? '' : x.st.status,
    w('L3'), w('L5'), w('L7'), w('L14'), x.wins.Season?.gp ? r1(L ? fpg(x.wins.Season, noBonus(prof)) : x.W.Season) : '', x.wins.Season?.gp ?? 0, r1(x.M.Season),
    ...['pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'tpm'].map((k) => r1(pstat(x, k))), r1(pct(x, 'fgm', 'fga')), r1(pct(x, 'tpm', 'tpa')), r1(pct(x, 'ftm', 'fta')), scoreName()];
}
const perGameTxt = (x) => `${f1(pstat(x, 'pts'))} PTS · ${f1(pstat(x, 'reb'))} REB · ${f1(pstat(x, 'ast'))} AST · ${f1(pstat(x, 'stl'))} STL · ${f1(pstat(x, 'blk'))} BLK · ${f1(x.M.Season)} MIN · FG ${pct(x, 'fgm', 'fga').toFixed(1)}%`;
function playerExport(x) {
  const t = TEAMS.get(x.p.teamId), g = nextGames(x.p.teamId)[0];
  const text = [
    `${x.p.name} · ${x.p.pos.join('/')} · ${t?.name ?? x.p.team}`,
    `${x.n.eligible ? `Rank #${x.nRank}` : 'Not ranked'}${x.delta ? ` (${x.delta > 0 ? '+' : '−'}${Math.abs(x.delta)} vs ${SINCE[F.since]})` : ''} · Value ${f1(x.n.value)}${x.st.status !== 'Healthy' ? ` · ${statusLabel(x.st)}` : ''}`,
    `FP/G: ${WINS.map((w) => `${w} ${x.wins[w]?.gp ? f1(x.W[w]) : '–'}`).join(' · ')}`,
    `Per game: ${perGameTxt(x)}`,
    g ? `Next: ${g.home ? 'vs' : '@'} ${triOf(g.opp)} ${gameWhen(g)}` : '',
    `${scoreName()} scoring · ${BRAND} · ${longDate(TODAY)}`,
  ].filter(Boolean).join('\n');
  const tiles = [...WINS.map((w) => [`${w} FP/G`, x.wins[w]?.gp ? f1(x.W[w]) : '–']), ...[['PTS', 'pts'], ['REB', 'reb'], ['AST', 'ast'], ['STL', 'stl'], ['BLK', 'blk']].map(([l, k]) => [l, f1(pstat(x, k))]), ['MIN', f1(x.M.Season)]];
  return { name: slug(x.p.name), text, rows: [CSV_HEAD, csvRow(x)], card: { title: x.p.name, sub: `${x.p.pos.join('/')} · ${t?.name ?? x.p.team} · ${x.n.eligible ? `Rank #${x.nRank}` : 'Not ranked'} · Value ${f1(x.n.value)}`, tiles } };
}
function cmpExport() {
  const [A, B2] = cmpPair(); if (!A || !B2) return null;
  const rows = cmpRows(A, B2).map(([l, f, dec]) => { const a = r1(f(A)), b = r1(f(B2)), s = (v) => (dec ? f1(v) : v.toFixed(1) + '%'); return [l, s(a), s(b), a > b ? 0 : b > a ? 1 : -1]; });
  const nm = (x) => (x.legend ? `${x.p.name} ${x.legend.season}` : x.p.name);
  const text = [`${nm(A)} vs. ${nm(B2)}`, `${scoreName()} scoring · ${A.legend || B2.legend ? 'whole seasons, no bonuses' : F.win + ' window'}`, ...rows.map(([l, a, b]) => `${l}: ${a} | ${b}`), `${BRAND} · ${longDate(TODAY)}`].join('\n');
  return { name: `${slug(nm(A))}-vs-${slug(nm(B2))}`, text, rows: [CSV_HEAD, csvRow(A), csvRow(B2)], card: { title: `${nm(A)} vs. ${nm(B2)}`, sub: A.legend || B2.legend ? 'Whole seasons, bonuses left out' : `${F.win} window`, cmp: { a: nm(A), b: nm(B2), rows } } };
}
// A 1200 × 630 share card in the site's look, drawn on a canvas (text only:
// NBA photos and logos are hot-linked and are not copied into images).
async function snapshot(spec) {
  await document.fonts?.ready;
  const W = 1200, H = 630, k = 2, c = document.createElement('canvas'); c.width = W * k; c.height = H * k;
  const g = c.getContext('2d'); g.scale(k, k);
  const css = getComputedStyle(document.documentElement), sans = getComputedStyle(document.body).fontFamily, mono = css.getPropertyValue('--mono').trim() || 'monospace';
  const C = { bg: '#09090b', card: '#111113', line: 'rgba(237,237,239,.08)', ink: '#ededef', sec: '#a1a1aa', mute: '#8b8b93', blue: '#4c8df6', blueInk: '#7aa9f8' };
  const font = (w, s, f = sans) => (g.font = `${w} ${s}px ${f}`);
  const fit = (t, max) => { let s = String(t); while (s.length > 1 && g.measureText(s).width > max) s = s.slice(0, -2) + '…'; return s; };
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  [6, 10, 16].forEach((h, i) => { g.fillStyle = C.blue; g.fillRect(56 + i * 7, 62 - h, 5, h); });
  g.fillStyle = C.ink; font(600, 18); g.fillText('SportsData', 82, 62); g.fillStyle = C.sec; font(400, 18); g.fillText('Live', 82 + g.measureText('SportsData ').width + 4, 62);
  g.fillStyle = C.ink; font(500, 44); g.fillText(fit(spec.title, W - 112), 56, 132);
  g.fillStyle = C.sec; font(400, 20); g.fillText(fit(spec.sub, W - 112), 56, 168);
  const box = (x, y, w, h) => { g.fillStyle = C.card; g.strokeStyle = C.line; g.lineWidth = 1; g.beginPath(); g.roundRect(x + 0.5, y + 0.5, w, h, 8); g.fill(); g.stroke(); };
  if (spec.tiles) {
    const cols = 6, gap = 12, w = (W - 112 - gap * (cols - 1)) / cols, h = 112;
    spec.tiles.slice(0, 12).forEach(([l, v], i) => {
      const x = 56 + (i % cols) * (w + gap), y = 204 + Math.floor(i / cols) * (h + gap);
      box(x, y, w, h);
      g.fillStyle = C.mute; font(400, 15); g.fillText(l, x + 16, y + 32);
      g.fillStyle = i === WINS.indexOf(F.win) ? C.blueInk : C.ink; font(500, 34, mono); g.fillText(v, x + 16, y + 80);
    });
  } else if (spec.cmp) {
    const { a, b, rows } = spec.cmp, x0 = 56, w = W - 112, rh = Math.min(48, (H - 290) / rows.length), y0 = 214;
    box(x0, y0 - 18, w, rh * rows.length + 60);
    g.font = `500 18px ${sans}`; g.fillStyle = C.blueInk; g.textAlign = 'left'; g.fillText(fit(a, w / 2 - 120), x0 + 24, y0 + 14);
    g.fillStyle = C.ink; g.textAlign = 'right'; g.fillText(fit(b, w / 2 - 120), x0 + w - 24, y0 + 14);
    rows.forEach(([l, va, vb, win], i) => {
      const y = y0 + 52 + i * rh;
      g.strokeStyle = C.line; g.beginPath(); g.moveTo(x0 + 24, y - rh + 14); g.lineTo(x0 + w - 24, y - rh + 14); g.stroke();
      g.textAlign = 'center'; g.fillStyle = C.mute; font(400, 16); g.fillText(l, W / 2, y);
      font(500, 26, mono);
      g.textAlign = 'left'; g.fillStyle = win === 0 ? C.ink : C.mute; g.fillText(va, x0 + 24, y);
      g.textAlign = 'right'; g.fillStyle = win === 1 ? C.ink : C.mute; g.fillText(vb, x0 + w - 24, y);
    });
    g.textAlign = 'left';
  }
  g.fillStyle = C.mute; font(400, 15, mono); g.fillText(`${scoreName()} scoring · ${longDate(TODAY)} · ${location.host}`, 56, H - 40);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}
// Wire one export bar; make() returns { name, text, rows, card } at click time.
function bindExport(root, make) {
  const bar = root?.querySelector('.xbar'); if (!bar) return;
  const msg = bar.querySelector('.xmsg'), say = (t) => { msg.textContent = t; clearTimeout(bar._t); bar._t = setTimeout(() => (msg.textContent = ''), 4000); };
  const mb = bar.querySelector('.xmb'), mn = bar.querySelector('.xmn'), items = mn ? [...mn.querySelectorAll('[data-xa]')] : [];
  const away = (e) => { if (!bar.contains(e.target)) shut(false); };
  const shut = (focus = true) => { if (!mn || mn.hidden) return; mn.hidden = true; mb.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away); if (focus) mb.focus(); };
  const open = () => { mn.hidden = false; mb.setAttribute('aria-expanded', 'true'); items[0]?.focus(); setTimeout(() => document.addEventListener('pointerdown', away), 0); };
  if (mn) bar.onkeydown = (e) => {
    if (mn.hidden) return;
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); shut(e.key === 'Escape'); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1].focus(); }
  };
  bar.onclick = async (e) => {
    if (mb && e.target.closest('.xmb')) { mn.hidden ? open() : shut(); return; }
    const b = e.target.closest('[data-xa]'); if (!b) return;
    shut();
    const s = make(); if (!s) return;
    if (b.dataset.xa === 'copy') navigator.clipboard?.writeText(s.text).then(() => say('Summary copied.'), () => say('The browser blocked copying.')) ?? say('The browser blocked copying.');
    else if (b.dataset.xa === 'csv') { download(`sportsdata-${s.name}.csv`, new Blob([toCSV(s.rows)], { type: 'text/csv;charset=utf-8' })); say('CSV downloaded.'); }
    else { const png = await snapshot(s.card); if (png) { download(`sportsdata-${s.name}.png`, png); say('Image downloaded.'); } else say('Could not draw the image.'); }
  };
}

// ---------- drawer + player page ----------
// Pieces shared by the drawer and the full player page.
const whyHTML = (x) => { const n = x.n; return `<ul class="why">${x.factors.length ? x.factors.map((f) => `<li>${esc(f)}</li>`).join('') : `<li>${x.o ? `No change since ${F.since === 'd7' ? '7 days' : '24 hours'} ago.` : 'No earlier ranking to compare with yet.'}</li>`}</ul><p class="mute">Value ${f1(n.value)} = projected ${f1(n.proj)} FP/G × ${(1 + n.adj).toFixed(2)} news × ${(n.avail * 100).toFixed(0)}% availability (${n.E.toFixed(1)} of ${n.G} games expected missed${x.st.status === 'Out' && x.st.return_date && !x.st.return_confirmed ? ', from an unconfirmed return estimate' : ''}). Past-season weight ${(n.wp * 100).toFixed(0)}%.</p>`; };
const winGrid = (x) => `<div class="win">${WINS.map((w) => `<div${winTip(x, w)}><small>${w}</small><b>${x.wins[w]?.gp ? f1(x.W[w]) : '–'}</b><small>${w === 'Season' ? '' : d1(x.W[w], x.W.Season) + ' · '}${f1(x.M[w])} min</small></div>`).join('')}</div>`;
const lineBk = (g) => lineBreakdown(g, prof).map((b) => b.k === 'dd' || b.k === 'td' || b.k === 'p40' || b.k === 'p50' ? `${b.label} +${fmt(b.points)}` : `${b.label} ${b.value} × ${fmt(b.points)} = ${fmt(b.fp)}`).join(' · ') || 'No scoring stats counted.';
// Game log, newest first; a tap on a game opens how its fantasy points add up.
// res: add the Result column (W/L and score) and TS% (player page).
function logTable(log, res = false) {
  const gs = log.slice().reverse(), span = res ? 15 : 13;
  if (!gs.length) return '<p class="mute">No games this season.</p>';
  return `<div class="tw"><table class="gl"><thead><tr><th>Date</th><th>Opp</th>${res ? '<th>Result</th>' : ''}<th class="num"${tip('minGame')}>MIN</th><th class="num"${tip('pts')}>PTS</th><th class="num"${tip('reb')}>REB</th><th class="num"${tip('ast')}>AST</th><th class="num"${tip('stl')}>STL</th><th class="num"${tip('blk')}>BLK</th><th class="num"${tip('tov')}>TOV</th><th class="num"${tip('fg')}>FG</th><th class="num"${tip('tp')}>3P</th><th class="num"${tip('ft')}>FT</th>${res ? '<th class="num">TS%</th>' : ''}<th class="num"${tip('fp')}>FP</th></tr></thead><tbody>
  ${gs.map((g, i) => { const opp = `${g.home ? 'vs' : '@'} ${esc(g.opp)}${g.type !== 'regular' ? ' <span class="bd role">' + (g.type === 'playoffs' ? 'Playoffs' : 'Play-in') + '</span>' : ''}`;
    const rc = res ? `<td>${resultTxt(g)}</td>` : '';
    return g.dnp ? `<tr class="dnp"><td>${dlabel(g.date)}</td><td>${opp}</td>${rc}<td colspan="${span - (res ? 3 : 2)}">Did not play${g.dnpReason ? ' (' + esc(g.dnpReason.replace(/_/g, ' ').toLowerCase()) + ')' : ''}</td></tr>`
      : `<tr class="p" data-gi="${i}"><td>${dlabel(g.date)}${g.rest === 0 ? ' <span class="bd role">B2B</span>' : ''}</td><td>${opp}</td>${rc}<td class="num">${Math.round(g.minutes)}</td><td class="num">${g.pts}</td><td class="num">${g.reb}</td><td class="num">${g.ast}</td><td class="num">${g.stl}</td><td class="num">${g.blk}</td><td class="num">${g.tov}</td><td class="num">${g.fgm}-${g.fga}</td><td class="num">${g.tpm}-${g.tpa}</td><td class="num">${g.ftm}-${g.fta}</td>${res ? `<td class="num">${pf1(tsOf(lineSums([g])))}</td>` : ''}<td class="num"><b>${fmt(lineFP(g, prof))}</b></td></tr><tr class="bk" hidden data-bk="${i}"><td colspan="${span}">${esc(lineBk(g))}</td></tr>`; }).join('')}</tbody></table></div><p class="mute">Tap a game to see how its fantasy points add up.</p>`;
}
const pastHTML = (x, d) => (d.past.length ? `<div class="tw"><table class="gl"><thead><tr><th>Season</th><th class="num">GP</th><th class="num">MPG</th><th class="num">FP/G (your scoring)</th></tr></thead><tbody>${d.past.map((s) => `<tr><td>${esc(s.season)}</td><td class="num">${s.gp}</td><td class="num">${f1(mpg(s))}</td><td class="num">${f1(fpg(s, prof))}</td></tr>`).join('')}</tbody></table></div><p class="mute">${x.inp.r_default ? `No past seasons to judge durability, so the projection assumes the typical starter's ${(x.inp.r * 100).toFixed(0)}% missed games.` : `Missed ${(x.inp.r * 100).toFixed(0)}% of team games over the last 3 seasons.`}</p>` : `<p class="mute">Rookie: no past seasons, so the projection uses this season only and assumes the typical starter's ${(x.inp.r * 100).toFixed(0)}% missed games.</p>`);
function newsHTML(x) {
  const p = x.p, s = B.src?.[p.id], posts = (B.news ?? []).filter((n) => n[0] === p.id).slice(0, 5), tags = x.n.tags.map((t) => TAG_LABEL[t]);
  const out = [];
  if (x.st.status !== 'Healthy') out.push(`<div class="nt t1"><div>${s ? confChip(confOf(s[0], s[1])) + ' ' : ''}${esc(statusLabel(x.st))}${s ? srcLine(...s) : ''}</div></div>`);
  if (tags.length) out.push(`<div class="nt t2">${esc(tags.join(', '))}</div>`);
  for (const [, source, tier, status, ret, cap, tg, url, at, conf] of posts) out.push(`<div class="nt"><div>${confChip(confOf(source, tier))} ${[status ? esc(statusLabel({ status, return_date: ret, return_confirmed: !!conf, cap })) : '', ...tg.map((t) => esc(TAG_LABEL[t] ?? t))].filter(Boolean).join(' · ')}${srcLine(source, tier, url, at)}</div></div>`);
  // Trade talk, early signals and stories: labelled, linked, display only.
  for (const i of ITEMS.filter((i) => i.pid === p.id).slice(0, 6)) out.push(`<div class="nt ni2"><div>${confChip(i.conf)} <span class="nk">${esc(ITEM_KIND[i.kind] ?? '')}</span> ${headLink(i)}${itemSrc(i)}</div></div>`);
  return out.join('') || '<p class="mute">No recent notes.</p>';
}
function drawBars(x, d, el = $('#bars')) {
  if (!el || !d) return;
  const gs = d.log.filter((g) => !g.dnp && g.type === 'regular').slice(-15), avgS = x.W.Season;
  if (!gs.length) { el.innerHTML = '<p class="mute">No games yet.</p>'; return; }
  obs(el, () => {
    const W = el.clientWidth, H = el.clientHeight, pad = 28, bw = (W - pad * 2) / Math.max(1, gs.length), fps = gs.map((g) => lineFP(g, prof));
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
// ---------- full player page (v1.4.0) ----------
// A hero banner, section tabs, then a two-column dashboard of cards. Season
// figures come from the game log of the season picked in the hero (regular
// season only); until the log arrives the hero shows the board's numbers.
// Rank, value, news and the rolling windows are always the current season.
// The same view fills the drawer (one column, its own state): PG points at the
// view being drawn, so ids and choices never mix between the two.
const newView = (pre) => ({ pre, id: null, tab: 'overview', season: '', met: 'pts', split: 'sit', pctl: 'all', shots: 'season', ros: [] });
const PAGE = newView('p'), DRW = newView('d');
let PG = PAGE;
const PTABS = [['overview', 'Overview'], ['log', 'Game Log'], ['adv', 'Advanced'], ['shoot', 'Shooting'], ['splits', 'Splits']];
// Season sums from game lines, in the board's COLS names (min, not minutes).
const SUM_K = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf'];
function lineSums(gs) {
  const t = { gp: gs.length, min: 0 };
  for (const k of SUM_K) t[k] = 0;
  for (const g of gs) { t.min += g.minutes || 0; for (const k of SUM_K) t[k] += g[k] || 0; }
  return t;
}
const perG = (S, k) => (S?.gp ? S[k] / S.gp : null);
const shareOf = (m, a) => (a ? (100 * m) / a : null);
const tsOf = (S) => (S && S.fga + S.fta ? (100 * S.pts) / (2 * (S.fga + 0.44 * S.fta)) : null);
const efgOf = (S) => (S?.fga ? (100 * (S.fgm + 0.5 * S.tpm)) / S.fga : null);
const tovPOf = (S) => (S && S.fga + 0.44 * S.fta + S.tov ? (100 * S.tov) / (S.fga + 0.44 * S.fta + S.tov) : null);
const pf1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1));
const pp1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1) + '%');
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
function historicalProfile(L) {
  const r=legendRow(L,noBonus(prof)), p={...rowP(r),team:L.team,teamId:[...TEAMS.values()].find(t=>t.tri===L.team)?.id,num:L.num};
  const stats=[['PPG',pf1(L.pg.pts)],['RPG',pf1(L.pg.reb)],['APG',pf1(L.pg.ast)],['FG%',pctH(L.pg.fgm,L.pg.fga)],['MPG',pf1(L.pg.min)],['FP/G',pf1(r.fpg)]];
  view.innerHTML='<a class="btn sm ppback" href="#legends">← All-time seasons</a><div class="pp" id="pp">'+
    '<section class="pph jerseyHero"><div class="pphbg"></div><div class="pphimg" '+jerseyData(p,L.season)+'></div>'+
    '<div class="pphtx"><p class="ppl">NBA player profile</p><h1>'+playerName(L.name)+'</h1></div>'+
    '<div class="pphin"><p class="ppteam">'+esc(L.team)+' · '+esc(L.pos)+'</p><p class="ppmeta">'+esc(L.season)+' · '+L.gp+' games</p></div>'+
    '<dl class="ppstat">'+stats.map(([k,v])=>'<div><dd class="num">'+v+'</dd><dt>'+k+'</dt></div>').join('')+'</dl></section>'+
    pcard('Season breakdown',L.season+' · Regular season · Historical scoring excludes game bonuses',splitHTML(r,noBonus(prof)))+'</div>';
}

function pageHead(x, d) {
  const p = x.p, t = TEAMS.get(p.teamId), b = d?.bio, played = pgPlayed(d);
  const S = d ? lineSums(played) : x.wins.Season, fpS = d ? (played.length ? avg(played, (g) => lineFP(g, prof)) : null) : x.wins.Season?.gp ? x.W.Season : null;
  const age = b?.born ? ageOn(b.born, TODAY) : null;
  const meta = [p.num ? `No. ${esc(p.num)}` : '', p.pos.length ? esc(p.pos.join(' / ')) : '', age != null ? `Age ${age}` : '', b?.height ? `Height ${esc(heightTxt(b.height))}` : ''].filter(Boolean);
  const stats = [['PPG', pf1(perG(S, 'pts'))], ['RPG', pf1(perG(S, 'reb'))], ['APG', pf1(perG(S, 'ast'))], ['FG%', pp1(shareOf(S?.fgm, S?.fga))], ['TS%', pp1(tsOf(S))], ['FP/G', pf1(fpS)]];
  const seasons = d?.seasons ?? [B.season];
  const pick = dd(`${PG.pre}season`, { label: 'Season', value: d?.season ?? B.season, cls: 'r', opts: seasons.map((s) => ({ v: s, text: `${s} Regular Season` })) });
  const jersey = PG === PAGE;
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
  <div class="pphimg" ${jersey ? jerseyData(p,d?.season || B.season) : 'aria-hidden="true"'}>${img}</div>
  <div class="pphtx"><p class="ppl">NBA player profile</p>
    <h1>${jersey ? playerName(p.name) : esc(p.name)} <span class="pprk${x.n.eligible ? '' : ' no'}"${tipText(x.n.eligible ? `Rest-of-season rank with ${scoreName()} scoring (value ${f1(x.n.value)}).` : 'Not ranked: fewer than 5 games or under 15 minutes per game.')}>${x.n.eligible ? `Rank #${x.nRank}` : 'Not ranked'}</span></h1></div>
  <div class="pphpk">${pick}${favBtn(p)}</div>
  <div class="pphin">${t ? `<p class="ppteam">${logo(t.id, 28)}<span>${esc(t.name)}</span></p>` : ''}
    ${meta.length ? `<p class="ppmeta">${facts}</p>` : ''}
    ${stchip(x.st) || dchip(x.delta) ? `<div class="row pprow">${stchip(x.st)}${dchip(x.delta)}</div>` : ''}</div>
  <dl class="ppstat" aria-label="${esc(d?.season ?? B.season)} per game">${stats.map(([l, v]) => `<div${abbr(l)}><dd class="num">${v}</dd><dt>${l}</dt></div>`).join('')}</dl>
</section>`;
}
const pageTabs = () => `<nav class="ppt" aria-label="Player sections"><div class="ppts" role="tablist">${PTABS.map(([k, l]) => `<button type="button" role="tab" data-ptab="${k}" aria-selected="${PG.tab === k}" class="${PG.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>${exportBar('menu')}</nav>`;
// Card frame: title, a short line under it, optional controls on the right.
const pcard = (title, sub, body, { cls = '', ctl = '', id = '' } = {}) => `<section class="card ppc ${cls}"${id ? ` id="${id}"` : ''}><header class="ppch"><div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${ctl}</header>${body}</section>`;
const pseg = (id, cur, opts, label) => `<div class="seg" data-pseg="${id}" role="group" aria-label="${esc(label)}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
const seasonLbl = (d) => `${esc(d?.season ?? B.season)} Regular Season`;

// Performance trend: one point per game, the season average as a dashed line.
const TMET = [['pts', 'PTS', (g) => g.pts], ['reb', 'REB', (g) => g.reb], ['ast', 'AST', (g) => g.ast], ['fp', 'FP', (g) => lineFP(g, prof)], ['min', 'MIN', (g) => g.minutes]];
const perfCard = (d) => pcard('Player Performance Trend', `Per game, ${seasonLbl(d)}`, `<div class="fig ppfig"></div>`, { ctl: pseg('met', PG.met, TMET.map(([k, l]) => [k, l]), 'Stat') });
function drawPTrend(d, root) {
  const el = root.querySelector('.ppfig'); if (!el) return;
  const gs = pgPlayed(d), m = TMET.find((z) => z[0] === PG.met) ?? TMET[0];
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
      <defs><linearGradient id="${PG.pre}tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      ${gy.map((v) => `<line class="ppgrid" x1="${L}" x2="${W - Rp}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ppax" x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`).join('')}
      <path class="pparea" d="${path} L${pts.at(-1)[0]},${H - Bm} L${pts[0][0]},${H - Bm} Z" fill="url(#${PG.pre}tg)"/>
      <path class="ppline" d="${path}"/>
      ${pts.map(([px, py], i) => `<circle class="ppdot" data-i="${i}" cx="${px}" cy="${py}" r="${gs.length > 50 ? 2 : 3}"/>`).join('')}
      <line class="ppavg" x1="${L}" x2="${W - Rp}" y1="${ya}" y2="${ya}"/>
      <g class="ppbadge" transform="translate(${W - Rp - 8 - lbl.length * 7},${Math.max(2, ya - 24)})"><rect width="${lbl.length * 7 + 12}" height="19" rx="5"/><text x="6" y="13">${lbl}</text></g>
      ${gs.map((g, i) => (i % every ? '' : `<text class="ppax" x="${X(i)}" y="${H - 6}" text-anchor="${X(i) > W - Rp - 24 ? 'end' : i === 0 ? 'start' : 'middle'}">${dlabel(g.date)}</text>`)).join('')}</svg>`;
    crosshair(el, gs.map((g, i) => ({ x: pts[i][0], dots: [{ y: pts[i][1], c: 'currentColor' }], html: `<header>${dlabel(g.date)} · ${gameTxt(g)} ${g.ts != null ? (won(g) ? 'W' : 'L') : ''}</header><div>${m[1]} <b>${m[0] === 'fp' ? fmt(vals[i]) : m[0] === 'min' ? Math.round(vals[i]) : vals[i]}</b> <small class="${vals[i] >= mean ? 'up' : 'dn'}">${d1(vals[i], mean)} vs avg</small></div><div>MIN <b>${Math.round(g.minutes)}</b> · FP <b>${fmt(lineFP(g, prof))}</b></div>` })), T, Bm);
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
  if (PG.shots === 'l10') days = days.slice(-10);
  return days.flatMap((k) => d.shots[k]);
}
function zoneRows(list) {
  const z = Object.fromEntries(ZONES.map(([k]) => [k, [0, 0]]));
  for (const [x, y, m, t] of list) { const r = z[zoneOf(x, y, t)]; r[1]++; if (m) r[0]++; }
  return z;
}
function shotCard(d, big = false) {
  const list = shotData(d), ctl = pseg('shots', PG.shots, [['season', 'Season'], ['l10', 'Last 10']], 'Shots shown');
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
  return pcard('Shot Chart', `${seasonLbl(d)} · ${list.length} shots${PG.shots === 'l10' ? ', last 10 games' : ''}`, `<div class="ppsc"><div class="ppcourt"><shot-map data-points="${esc(JSON.stringify(list))}"><div class="courtTools"><output aria-live="polite"></output><button type="button" class="btn sm">2D view</button></div><canvas tabindex="0" aria-label="3D shot chart. Drag to rotate, hover or tap to inspect distance, or use the left and right arrows to select shots. Home resets the view."></canvas><div hidden class="flatCourt"><svg viewBox="-316 -100 590 524" role="img" aria-label="Shot chart: ${made} made and ${list.length - made} missed field goals">${COURT}${RULER}${dots}</svg></div></shot-map><div class="pplgs">${legend}</div></div>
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
    mix = `<h4 class="pph4">Shot mix${PG.shots === 'l10' ? ', last 10 games' : ''}</h4><div class="ppbars">${ZONES.map(([k, l]) => { const [m, a] = z[k], sh = Math.round(shareOf(a, list.length) ?? 0); return `<div class="ppbar"${tipText(`${l}: ${ZONE_TIP[k]} ${sh}% of his shots.`)}><span>${l}</span><span class="ppbt"><span style="width:${sh}%"></span></span><b class="num">${sh}%</b></div><p class="ppbsub mute">${a} attempts · ${pp1(shareOf(m, a))} FG</p>`; }).join('')}</div>`;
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
const pctPool = (x) => R.filter((z) => z.n.eligible && z.wins.Season?.gp && (PG.pctl === 'all' || !x.bm?.group || z.bm?.group === x.bm.group));
// Share of the pool this value beats (lower: true when a smaller number is better).
const pctile = (pool, f, v, lower = false) => { if (v == null || !Number.isFinite(v) || !pool.length) return null; const vs = pool.map(f).filter((q) => q != null && Number.isFinite(q)); return vs.length ? Math.min(99, Math.round((100 * vs.filter((q) => (lower ? q > v : q < v)).length) / vs.length)) : null; };
const pbar = (l, p, extra = '', t = '') => `<div class="ppbar"${t}><span>${l}</span><span class="ppbt"><span style="width:${p ?? 0}%"></span></span><b class="num">${p == null ? '–' : ord(p)}</b>${extra}</div>`;
function ppctCard(x, d) {
  const g = GROUP[x.bm?.group], ctl = g ? pseg('pctl', PG.pctl, [['all', 'All NBA'], ['pos', `${g[0].toUpperCase()}${g.slice(1)}`]], 'Compare with') : '';
  if (!isCur(d)) return pcard('Percentile Rankings', `${seasonLbl(d)}`, `<p class="mute">Percentiles compare this season's ranked players. Pick ${esc(B.season)} in the season menu to see them.</p>`);
  const pool = pctPool(x);
  return pcard('Percentile Rankings', `Among ${pool.length} ranked ${PG.pctl === 'all' ? 'NBA players' : g} (${esc(B.season)}, 5+ games, 15+ MPG)`, `<div class="ppbars">${PCT_M.map(([l, f]) => { const p = pctile(pool, f, f(x)); return pbar(l, p, '', p == null ? '' : tipText(`${l}: better than ${p}% of the ${pool.length} players compared.`)); }).join('')}</div>`, { ctl });
}
// Season summary: per-game numbers and shooting, plus a fantasy line.
function sumCard(x, d) {
  const gs = d ? pgPlayed(d) : null, S = d ? lineSums(gs) : x.wins.Season, a = B.avail?.[x.p.id];
  const fpS = d ? (gs.length ? avg(gs, (g) => lineFP(g, prof)) : null) : x.wins.Season?.gp ? x.W.Season : null;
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
      : `<tr><td>${dlabel(g.date)}</td><td>${o}</td><td>${resultTxt(g)}</td><td class="num">${Math.round(g.minutes)}</td><td class="num">${g.pts}</td><td class="num">${g.reb}</td><td class="num">${g.ast}</td><td class="num">${g.stl}</td><td class="num">${g.blk}</td><td class="num">${g.fgm}-${g.fga}</td><td class="num">${g.tpm}-${g.tpa}</td><td class="num">${g.ftm}-${g.fta}</td><td class="num">${pp1(tsOf(lineSums([g])))}</td><td class="num"><b>${fmt(lineFP(g, prof))}</b></td></tr>`; };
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
    ['FP per minute', S?.min && d ? (avg(pgPlayed(d), (g) => lineFP(g, prof)) * S.gp / S.min).toFixed(2) : !d && x.M.Season ? (x.W.Season / x.M.Season).toFixed(2) : '–', cur && x.M.Season ? pctile(pool, (z) => (z.M.Season ? z.W.Season / z.M.Season : null), x.W.Season / x.M.Season) : null, 'Fantasy points per minute played, your scoring.'],
  ];
  return pcard('Advanced Metrics', `${seasonLbl(d)}${cur ? ` · percentile among ${pool.length} ranked` : ''}`, `<div class="pptw"><table class="ppadv"><thead><tr><th>Metric</th><th class="num">Value</th><th>Percentile</th></tr></thead><tbody>${M.map(([l, v, p, t]) => `<tr${tipText(t)}><td>${l}</td><td class="num">${v}</td><td><span class="ppbt sm"><span style="width:${p ?? 0}%"></span></span><b class="num">${p == null ? '–' : ord(p)}</b></td></tr>`).join('')}</tbody></table></div>${cur && A?.usg == null && d ? '<p class="mute">USG% and AST% need 5+ games and 15+ MPG for a percentile.</p>' : ''}`);
}
// Season splits: situations, months, home / away.
function splitRows(d) {
  const all = pgPlayed(d), rows = [['Overall', all, true]];
  if (PG.split === 'sit') rows.push(['Wins', all.filter(won)], ['Losses', all.filter((g) => g.ts != null && !won(g))], ['Starter', all.filter((g) => g.starter)], ['Bench', all.filter((g) => !g.starter)], ['Back-to-back', all.filter((g) => g.rest === 0)], ['1 day rest', all.filter((g) => g.rest === 1)], ['2+ days rest', all.filter((g) => g.rest >= 2)]);
  else if (PG.split === 'month') { const m = new Map(); for (const g of all) { const k = g.date.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k).push(g); } for (const [k, gs] of m) rows.push([`${MON[+k.slice(5) - 1]} ${k.slice(0, 4)}`, gs]); }
  else rows.push(['Home', all.filter((g) => g.home)], ['Away', all.filter((g) => !g.home)], ['Home wins', all.filter((g) => g.home && won(g))], ['Home losses', all.filter((g) => g.home && g.ts != null && !won(g))], ['Away wins', all.filter((g) => !g.home && won(g))], ['Away losses', all.filter((g) => !g.home && g.ts != null && !won(g))]);
  return rows.filter(([, gs, keep]) => keep || gs.length);
}
function splitsCard(d) {
  const ctl = pseg('split', PG.split, [['sit', 'By Situation'], ['month', 'By Month'], ['ha', 'Home / Away']], 'Split by');
  if (!d) return pcard('Season Splits', '', wait(d), { cls: 'full', ctl });
  const head = ['GP', 'MIN', 'PPG', 'RPG', 'APG', 'SPG', 'BPG', 'FG%', '3P%', 'FT%', 'TS%', 'FP/G'];
  const body = splitRows(d).map(([l, gs, top]) => { const S = lineSums(gs); return `<tr class="${top ? 'ovr' : ''}"><td>${l}</td><td class="num">${S.gp}</td><td class="num">${pf1(perG(S, 'min'))}</td><td class="num">${pf1(perG(S, 'pts'))}</td><td class="num">${pf1(perG(S, 'reb'))}</td><td class="num">${pf1(perG(S, 'ast'))}</td><td class="num">${pf1(perG(S, 'stl'))}</td><td class="num">${pf1(perG(S, 'blk'))}</td><td class="num">${pp1(shareOf(S.fgm, S.fga))}</td><td class="num">${pp1(shareOf(S.tpm, S.tpa))}</td><td class="num">${pp1(shareOf(S.ftm, S.fta))}</td><td class="num">${pp1(tsOf(S))}</td><td class="num"><b>${gs.length ? f1(avg(gs, (g) => lineFP(g, prof))) : '–'}</b></td></tr>`; }).join('');
  return pcard('Season Splits', `${seasonLbl(d)} averages · shown, not used in the rank`, `<div class="pptw"><table class="gl ppsp"><thead><tr><th>Split</th>${head.map((h) => `<th class="num"${abbr(h)}>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`, { cls: 'full', ctl });
}
// The older sections, folded into cards.
const outlookCard = (x) => pcard('Fantasy Outlook', `Rank ${x.n.eligible ? '#' + x.nRank : '–'} · value ${f1(x.n.value)} · ${esc(scoreName())} scoring, ${esc(B.season)}`, `<h4 class="pph4">Why it moved</h4>${whyHTML(x)}<h4 class="pph4">Fantasy points by window</h4>${winGrid(x)}`);
const availCard = (x) => pcard('Availability & Benchmarks', `${esc(B.season)} · durability and how he compares`, `${availLine(x)}<h4 class="pph4">Benchmarks</h4><div class="win bmk">${benchTiles(x)}</div>`);
const profileCard = (x, d) => pcard('Profile', 'Bio, player story and stat nuggets', d ? `<div class="pprof">${profileHTML(x, d)}</div>` : wait(d));
const newsCard = (x) => pcard('News', 'Status, reports and signals (display only)', `<div class="ppnews">${newsHTML(x)}</div>`);
const pastCard = (x, d) => pcard('Past Seasons', 'Regular seasons on file, your scoring', d ? pastHTML(x, d) : wait(d));
const barsCard = (d) => pcard('Last 15 Games', 'FP (bars) and minutes (line)', `<div class="fig ppbars15"></div>`);
const logCard = (d) => pcard('Game Log', `${seasonLbl(d)} and playoffs`, d ? logTable(d.log, true) : `<p class="mute">${d === null ? 'Game log unavailable right now.' : 'Loading game log…'}</p>`, { cls: 'full' });

function pageBody(x, d) {
  const r = (cols, ...cards) => `<div class="pprow2" style="--cols:${cols}">${cards.join('')}</div>`;
  if (PG.tab === 'log') return r('1fr', logCard(d)) + (isCur(d) ? r('1fr', barsCard(d)) : '');
  if (PG.tab === 'adv') return r('1fr 1fr', advCard(x, d), ppctCard(x, d)) + r('1fr 1fr', outlookCard(x), availCard(x));
  if (PG.tab === 'shoot') return r('1fr', shotCard(d, true)) + r('1fr', shootProfCard(d));
  if (PG.tab === 'splits') return r('1fr', splitsCard(d)) + r('1fr', pastCard(x, d));
  const lu = lineupCard(x);
  return (lu ? r('1fr', lu) : '') + r('1fr 1fr', perfCard(d), shotCard(d)) + r('1.15fr 1fr', ppctCard(x, d), sumCard(x, d)) + r('1.45fr 1fr', recentCard(d), advCard(x, d)) + r('1fr', splitsCard(d))
    + r('1fr 1fr', outlookCard(x), availCard(x)) + r('1fr 1fr', profileCard(x, d), newsCard(x));
}
// Draw a player view into root with its state st (PAGE or DRW); d: the detail
// for st.season (undefined while loading, null if it failed).
function fillPage(root, x, d, st) {
  if (!root?.isConnected) return;
  st.ros.forEach((r) => r.disconnect()); st.ros = [];
  PG = st;
  root.innerHTML = pageHead(x, d) + pageTabs() + `<div class="ppbody" role="tabpanel">${pageBody(x, d)}</div>`;
  PG = PAGE;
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
    PG = st; obsSink = st.ros;
    try { drawPTrend(d, root); if (d && isCur(d)) drawBars(x, d, root.querySelector('.ppbars15')); } finally { PG = PAGE; obsSink = null; }
  });
}
// still: whether this view still shows this player and season.
function loadView(root, x, st) {
  const id = x.p.id, season = st.season;
  fillPage(root, x, undefined, st);
  loadDetail(id, season).then((det) => { if (st.id === id && st.season === season && root.isConnected) fillPage(root, x, det, st); });
}
const loadPage = (x) => loadView($('#pp'), x, PAGE);

let openId = null;
// The drawer: the same view as the full page, one column.
function openDrawer(id) {
  const x = R.find((z) => z.p.id === id); if (!x) return;
  openId = id; bumpView(id);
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
function closeDrawer() { openId = null; DRW.id = null; DRW.ros.forEach((r) => r.disconnect()); DRW.ros = []; const d = $('#drawer'); d.classList.remove('on'); d.setAttribute('aria-hidden', 'true'); d.inert = true; $('#scrim').classList.remove('on'); }

// ---------- Mock draft: a practice snake draft against bots ----------
// The engine is lib/mock-draft.mjs; the draft (settings, seed, picks) is saved
// in this browser (sl-mock). Players come in rankings order, under the active
// scoring or a preset picked here for the draft only.
const MDS = (() => { const s = store.get('sl-mock'); return s && typeof s === 'object' ? s : {}; })();
const saveMD = () => store.set('sl-mock', MDS);
function mdPoolFor(scoring) {
  const ps = scoring && scoring !== 'active' && PRESETS.find((p) => p.id === scoring && p.w), key = ps ? ps.id : 'active:' + JSON.stringify(prof);
  const hit = MD_POOLS.get(key); if (hit && hit.R === R) return hit.pool;
  const ev = ps ? rankAll([...IN.now.values()], fromPreset(ps.id)) : null;
  const pool = R.map((x) => { const n = ev?.get(x.p.id) ?? x.n; return { id: x.p.id, value: n.value, proj: n.proj, rank: n.eligible ? n.rank : null, pos: x.p.pos, n, x }; })
    .sort((a, b) => (a.rank == null) - (b.rank == null) || (a.rank ?? 0) - (b.rank ?? 0) || b.value - a.value);
  for (const [k, v] of MD_POOLS) if (v.R !== R) MD_POOLS.delete(k);
  MD_POOLS.set(key, { R, pool });
  return pool;
}
const draftPool = () => mdPoolFor(MDS.scoring);
function newMock(o = {}) {
  const d = MDS.draft ?? {};
  MDS.draft = createDraft({ teams: o.teams ?? d.teams, rounds: o.rounds ?? d.rounds, slot: o.slot ?? d.slot ?? MD_DEFAULTS.slot }); MDS.times = []; MDS.savedId = '';
  saveMD(); route(true);
}
// Saved mock drafts (sl-mocks, this browser only) and the shared pool cache:
// one ranking per scoring, recomputed when the board re-ranks (R changes).
let MOCKS = savedList(store.get('sl-mocks'));
const saveMOCKS = () => store.set('sl-mocks', MOCKS);
const MD_POOLS = new Map();   // scoring -> { R, pool, prof }
const mdProf = (scoring) => { const ps = scoring && scoring !== 'active' && PRESETS.find((p) => p.id === scoring && p.w); return ps ? fromPreset(ps.id) : prof; };
const mdScoreName = (scoring) => (scoring && scoring !== 'active' ? PRESETS.find((p) => p.id === scoring)?.name ?? scoring : `Active (${scoreName()})`);
let MDREN = '';      // saved draft being renamed (this visit only)
let MDDAY = '';      // breakdown day: '' = whole week, or a date
// The user's team for a week, connected-league style (lib/league.mjs
// lineupWeek): each day the players whose team plays get the starting slots
// first (most projected points first); only starters with a game score. Past
// days use the real box score under the draft's scoring, days to come the
// projection × the chance he plays.
function mdWeek(st, pool, P) {
  const wk = weekOf(TODAY), dates = DOW.map((_, i) => addDays(wk.start, i));
  const players = draftRoster(st, pool).filter((s) => s.player).map((s) => s.player);
  const gameOf = (p, d) => (SCHED.get(PL.get(p.id)?.teamId) ?? []).find((g) => g.date === d) ?? null;
  const pointsOf = (p, d, g) => {
    const pl = PL.get(p.id), e = p.n;
    const line = (pl?.recent || []).find((l) => l.date === d);
    if (line) return { pts: lineFP(line, P), actual: true, played: true };
    if (g.status === 3 || d < TODAY) return { pts: 0, actual: true, played: false };
    const left = (SCHED.get(pl?.teamId) ?? []).filter((x) => x.date >= TODAY && x.status !== 3);
    const chance = playProbs(e?.status, left.length, IN.now.get(p.id)?.r)[Math.max(0, left.findIndex((x) => x.date === d))] ?? 1;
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
  MOCKS = saveDraft(MOCKS, { id: MDS.savedId, name: name || MOCKS.find((e) => e.id === MDS.savedId)?.name || defaultName(d, monthDay(Date.now())), scoring: MDS.scoring || 'active', draft: d, times: MDS.times ?? [] });
  MDS.savedId = MOCKS[0].id; saveMOCKS(); saveMD();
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
  const sel = dates.includes(MDDAY) ? MDDAY : '', D = sel ? W.days[dates.indexOf(sel)] : null, S = D ?? W.week;
  const todayD = W.days[dates.indexOf(TODAY)];
  const dayName = (d) => (d === TODAY ? 'today' : `${DOW[dates.indexOf(d)]} ${dlabel(d)}`);
  const kpi = (ic, label, val, sub, t) => `<div class="kpi"${tipText(t)}><span class="kic">${dic(ic)}</span><div><small>${label}</small><b class="num">${val}</b><em>${sub}</em></div></div>`;
  const intel = mdIntel(st, pool, W.week);
  const strip = `<section class="lwk five" aria-label="Team summary">
    ${ratingKpi({ rate: intel.rate, title: 'Draft rating', ctxLine: `Value compares your average projected FP/G per pick with the other ${st.teams - 1} teams in this draft.` })}
    ${kpi('trend', D ? `Projected points, ${dayName(sel)}` : 'Projected points this week', f1(S.proj), S.actual ? `${f1(S.actual)} scored · ${f1(S.proj - S.actual)} to come` : D ? 'starters with a game' : `starters with games, ${wkLabel(wk)}`, 'Only players in a starting slot whose team plays that day count; bench adds nothing. Each day your best players with a game start. Played games use the real box score, games to come the projection × the chance he plays.')}
    ${kpi('users', 'Active starters playing', `${S.active} / ${S.slots}`, D ? `starting slots with a game ${dayName(sel)}` : 'starter games across the week', 'Starters whose NBA team plays that day and who are not ruled out, out of the 8 starting slots. Full week: the same, added up over Monday to Sunday.')}
    ${kpi('warn', 'Benched with a game', S.benchGames, S.benchGames ? `≈ ${f1(S.benchPts)} pts left on the bench` : 'nobody wasted on the bench', 'Bench players whose team plays that day: more players with a game than starting slots that fit them.')}
    ${kpi('cal', 'Roster FP/G', f1(tot.fppg), `starters ${f1(tot.starters)} · ${tot.n} players · ${esc(mdScoreName(MDS.scoring))}`, 'Projected fantasy points per game added up over the whole roster, and over the eight starting slots as drafted.')}
  </section>`;
  const dayTabs = `<div class="seg lutabs" id="mdday" role="group" aria-label="Day">${[['', 'Full week'], ...dates.map((d, i) => [d, DOW[i]])].map(([v, l]) => `<button type="button" data-d="${v}" class="${sel === v ? 'on' : ''}${v === TODAY ? ' now' : ''}" aria-pressed="${sel === v}">${l}</button>`).join('')}</div>`;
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
    body = `<section class="card lut"><header><h2>Week at a glance</h2><p class="mute">${wkLabel(wk)} · each day’s slot and opponent; amber = on the bench with a game</p></header><div class="tw"><table class="lkt lumx"><thead><tr><th class="lc-p">Player</th>${dates.map((d, i) => `<th class="${d === TODAY ? 'now' : ''}">${DOW[i]} <small>${dlabel(d).split(' ')[1]}</small></th>`).join('')}<th class="num lc-w">Week</th></tr></thead><tbody>${rowsT.map((r) => `<tr class="p" data-pid="${r.p.id}" tabindex="0"><td>${pcell(r.p)}</td>${dates.map((d) => cell(d, r.p)).join('')}<td class="num"><b>${f1(wkPts(r.p))}</b></td></tr>`).join('')}</tbody><tfoot><tr><td>Counted</td>${W.days.map((d) => `<td class="num lutot${d.proj ? '' : ' z'}">${f1(d.proj)}</td>`).join('')}<td class="num"><b>${f1(W.week.proj)}</b></td></tr></tfoot></table></div></section>`;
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
  const ids = players.map((p) => p.id), allOn = ids.every((id) => stars.has(id));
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
  const cur = MOCKS.find((e) => e.id === MDS.savedId);
  const def = cur?.name ?? defaultName(st, monthDay(Date.now()));
  const sums = MOCKS.map((e) => ({ e, s: mdSummary(e.draft, e.scoring) }));
  const best = (f) => Math.max(...sums.filter((z) => z.s).map((z) => f(z.s)));
  const bW = best((s) => s.week), bF = best((s) => s.tot.fppg), bS = best((s) => s.tot.starters);
  const bR = best((s) => (s.intel.players.length ? s.intel.rate.score : -1));
  const markI = (v, b) => `<b class="num">${v}</b>${sums.length > 1 && v === b ? ' <span class="mdbest">Best</span>' : ''}`;
  const mark = (v, b) => `<span class="num">${f1(v)}</span>${sums.length > 1 && v === b && v > 0 ? ' <span class="mdbest">Best</span>' : ''}`;
  const row = ({ e, s }) => {
    const on = e.id === MDS.savedId, ren = MDREN === e.id;
    return `<tr class="${on ? 'mdcur' : ''}"><td>${ren ? `<input type="text" class="mdren" id="mdren" value="${esc(e.name)}" maxlength="60" aria-label="New name">` : `<b>${esc(e.name)}</b>${on ? ' <span class="mdbest cur">Loaded</span>' : ''}`}<br><small class="mute">${esc(`${e.draft.teams} teams · slot ${e.draft.userTeam} · ${e.draft.rounds} rounds · ${mdScoreName(e.scoring)}`)}</small></td>
      <td class="num">${s ? (s.at.done ? 'Complete' : `${s.at.pick - 1} / ${s.at.total}`) : '–'}</td><td class="num">${s ? mark(s.tot.fppg, bF) : '–'}</td><td class="num">${s ? mark(s.tot.starters, bS) : '–'}</td><td class="num">${s ? mark(s.week, bW) : '–'}</td><td class="num">${s?.intel.players.length ? `${markI(fmtScore(s.intel.rate.score), fmtScore(bR))} <small class="mute">${s.intel.rate.grade}</small>` : '–'}</td><td>${s?.intel.players.length ? `<span class="stp ${RK_CLS[s.intel.rate.risk.tier]}">${s.intel.rate.risk.label}</span> <small class="mute num">${s.intel.rate.risk.missed} g</small>` : '–'}</td><td class="mute">${esc(monthDay(e.at))}</td>
      <td class="mdacts">${ren ? `<button type="button" class="btn sm pri" data-mdrenok="${e.id}">Save name</button><button type="button" class="btn sm" data-mdrenx="1">Cancel</button>` : `<button type="button" class="btn sm${on ? '' : ' pri'}" data-mdload="${e.id}">${on ? 'Open' : 'Load'}</button><button type="button" class="btn sm" data-mdrename="${e.id}">Rename</button><button type="button" class="btn sm" data-mddel="${e.id}" aria-label="Delete ${esc(e.name)}">Delete</button>`}</td></tr>`;
  };
  return `<section class="card mdsv"><header class="mdhd"><h2>Save this draft</h2><span class="mute">Saved in this browser only, never on our servers</span></header>
  <form class="mdsform" id="mdsform"><input type="text" id="mdsname" value="${esc(def)}" maxlength="60" aria-label="Draft name"><button type="submit" class="btn pri">${cur ? 'Update saved draft' : 'Save draft'}</button></form></section>
  <section class="card mdsv"><header class="mdhd"><h2>Saved mock drafts</h2><span class="mute">${MOCKS.length} of ${SAVED_MAX}</span></header>
  ${MOCKS.length ? `<div class="tw"><table class="mdsvt"><thead><tr><th>Draft</th><th class="num">Picks</th><th class="num"${tipText('Projected FP/G of the whole roster under that draft’s scoring.')}>Roster FP/G</th><th class="num"${tipText('Projected FP/G of the eight starting slots as drafted.')}>Starters FP/G</th><th class="num"${tipText('Projected points this week (Mon–Sun): each day the best players with a game start; bench does not count.')}>Week proj.</th><th class="num"${tipText('Draft rating 0–100: value against the other teams, durability, positional balance and pick value.')}>Rating</th><th${tipText('Team injury risk and estimated games the roster misses over the rest of the season.')}>Injury risk</th><th>Saved</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${sums.map(row).join('')}</tbody></table></div>
  <p class="mute mdnote">Figures use today’s projections and schedule, so they move as the season goes on. “Best” marks the top draft in each column. Ratings compare each draft with the other teams in that draft.</p>` : '<p class="mute mdnone">No saved drafts yet. Save the one above to compare it with later drafts.</p>'}</section>`;
}
// ---------- Roster & Draft Intelligence (lib/roster-insights.mjs) ----------
// A roster-insights player from a board row x and an evaluation n (the
// active, a preset's or a league's scoring).
function riP(x, n, extra = {}) {
  const a = B.avail?.[x.p.id];
  return { id: x.p.id, name: x.p.name, pos: x.p.pos, proj: n?.proj ?? 0, status: x.st, r: x.inp?.r ?? null, rookie: !!x.rookie, G: n?.G ?? null, E: n?.E ?? null, tg: a?.[0] ?? 0, gp: a?.[1] ?? 0, b2b: a?.[2] ?? 0, b2bPlayed: a?.[3] ?? 0, ...extra };
}
const RK_CLS = { low: 'ok', med: 'q', high: 'out' };
const gm = (v) => (v == null || !Number.isFinite(v) ? '–' : v >= 10 ? String(Math.round(v)) : v.toFixed(1));
const riskPill = (k, short = false) => `<span class="stp ${RK_CLS[k.tier]} rkp"${tipText(`${k.label} injury risk: ${k.reason}. Est. games missed: ${gm(k.missed)}${k.G != null ? ` of ${k.G} left` : ''} (rest of season: current injury plus durability, as in the rankings).`)}>${short ? k.label : `${k.label} risk`}</span>`;
const riskDot = (k) => `<i class="rkd rk-${k.tier}"${tipText(`${k.label} injury risk: ${k.reason}. Est. ${gm(k.missed)} games missed.`)} aria-label="${k.label} injury risk"></i>`;
// The summary card both pages use. title: 'Draft rating' or 'Roster strength'.
// Rating tile for a summary strip: a ring filled to the exact score
// (0.0–100.0) with the score inside and the letter beside it. The colour
// slides continuously red → amber → green with the score (no grade buckets).
const fmtScore = (v) => (Number.isFinite(+v) ? (+v).toFixed(1) : '–');
const rateColor = (sh) => { const t = Math.max(0, Math.min(1, +sh || 0)); return t < 0.5 ? `color-mix(in oklab, var(--q) ${Math.round(t * 200)}%, var(--dn))` : `color-mix(in oklab, var(--up) ${Math.round((t - 0.5) * 200)}%, var(--q))`; };
function ratingKpi({ rate, title, ctxLine }) {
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
function leagueIntel(V, T, W) {
  const today = W.days[W.days.findIndex((d) => d.date === TODAY)] ?? W.days[0];
  const slotOf = new Map((today?.rows ?? []).map((r) => [r.p.pid, r.slot]));
  const xOf = (pid) => R.find((x) => x.p.id === pid);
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
function mockDraft() {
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
  view.innerHTML = `<div class="ph"><div><h1>Practice mock draft</h1><p>Build your roster in a simulated snake draft.</p></div></div>
  <div class="mdctl" role="group" aria-label="Draft settings">
  ${fld('Teams', dd('mdteams', { label: 'Teams', value: st.teams, opts: MD_TEAMS.map((n) => opt(n, String(n))) }))}
  ${fld('Rounds', dd('mdrounds', { label: 'Rounds', value: st.rounds, opts: MD_ROUNDS.map((n) => opt(n, String(n))) }))}
  ${fld('Draft slot', dd('mdslot', { label: 'Draft slot', value: st.slot, opts: [...Array.from({ length: st.teams }, (_, i) => opt(i + 1, String(i + 1))), opt('random', 'Random')], show: st.slot === 'random' ? `<span class="tn">Random <span class="tc">(${st.userTeam})</span></span>` : undefined }))}
  ${fld('Scoring', dd('mdscore', { label: 'Scoring', value: sc, cls: 'wide', opts: [{ v: 'active', text: 'Active preset', html: `<span class="tn">Active preset<small>${esc(scoreName())}, from your Scoring page</small></span>`, bhtml: '<span class="tn">Active preset</span>' }, ...PRESETS.filter((p) => p.w).map((p) => ({ v: p.id, text: p.name, html: `<span class="tn">${esc(p.name)}<small>${esc(p.note ?? '')}</small></span>`, bhtml: `<span class="tn">${esc(p.name)}</span>` }))] }))}
  <span class="fsp"></span><button type="button" class="btn" id="mdreset"${tipText('Start a new draft with these settings. Bots pick differently each time.')}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>Reset</button>
  </div>
  <div class="mdst"><h2>${at.done ? `Draft complete · ${at.total} picks` : `Round ${at.round} · Pick ${at.pick} of ${at.total}`}</h2>${badge ? `<span class="mdsep" aria-hidden="true"></span>${badge}` : ''}<span class="fsp"></span>${st.picks.some((_, i) => teamAt(st.teams, i + 1) === st.userTeam) ? (() => { const r = mdIntel(st, pool).rate; return `<button type="button" class="mdrate" id="mdrate"${tipText(`Draft rating ${fmtScore(r.score)}/100 (${r.grade}). Open the breakdown for the details.`)}><b class="num">${fmtScore(r.score)}</b> ${r.grade}</button>`; })() : ''}<span class="mute">You pick ${ordinal(st.userTeam)} of ${st.teams}${nextUser && !at.userTurn ? ` · next at pick ${nextUser.pick}` : ''}</span></div>
  <div class="mdvbar">${mdViews(MOCKS.length)}<span class="fsp"></span><span class="mute mdsvd" id="mdsvd" role="status">${MDS.savedId && MOCKS.some((e) => e.id === MDS.savedId) ? `Saved as “${esc(MOCKS.find((e) => e.id === MDS.savedId).name)}”` : ''}</span><button type="button" class="btn sm" id="mdsave"${tipText('Save this draft in this browser to load or compare it later.')}>${MDS.savedId && MOCKS.some((e) => e.id === MDS.savedId) ? 'Update save' : 'Save draft'}</button></div>
  ${vw === 'breakdown' ? mdBreakdown(st, pool) : vw === 'board' ? mdFullBoard(st, idx) : vw === 'saved' ? mdSaved(st) : `${mdTicker(st, at, idx)}
  <div class="mdgrid">${mdBoard(st, at, pool)}<div class="mdside">${mdRoster(st, pool)}${mdRecent(st, idx, times)}</div></div>`}`;
  const mk = (k) => (v) => { const o = { [k]: k === 'slot' && v === 'random' ? 'random' : +v }; if (k === 'teams' && st.slot !== 'random') o.slot = Math.min(+v, st.userTeam); newMock(o); };
  bindDD('mdteams', mk('teams')); bindDD('mdrounds', mk('rounds')); bindDD('mdslot', mk('slot'));
  bindDD('mdscore', (v) => { MDS.scoring = v; newMock(); });
  $('#mdreset').onclick = () => newMock();
  view.querySelectorAll('#mdview button').forEach((b) => (b.onclick = () => { MDS.view = b.dataset.v; MDREN = ''; saveMD(); route(true); view.querySelector(`#mdview [data-v="${MDS.view}"]`)?.focus(); }));
  $('#mdsave').onclick = () => { mdSaveCurrent(); route(true); $('#mdsave')?.focus(); };
  const rb = $('#mdrate'); if (rb) rb.onclick = () => { MDS.view = 'breakdown'; saveMD(); route(true); };
  if (vw === 'breakdown') {
    view.querySelectorAll('#mdday button').forEach((b) => (b.onclick = () => { MDDAY = b.dataset.d; route(true); view.querySelector(`#mdday [data-d="${MDDAY}"]`)?.focus(); }));
    const sb = $('#mdstar'); if (sb) sb.onclick = () => { const ids = draftRoster(st, pool).filter((s) => s.player).map((s) => s.player.id); starRoster(ids); route(true); $('#mdstar')?.focus(); };
  }
  if (vw === 'saved') {
    $('#mdsform').onsubmit = (e) => { e.preventDefault(); mdSaveCurrent($('#mdsname').value); route(true); };
    view.querySelectorAll('[data-mdload]').forEach((b) => (b.onclick = () => { const e = MOCKS.find((z) => z.id === b.dataset.mdload); if (!e) return; Object.assign(MDS, { draft: e.draft, scoring: e.scoring, times: e.times, savedId: e.id, view: 'room' }); saveMD(); route(true); }));
    view.querySelectorAll('[data-mdrename]').forEach((b) => (b.onclick = () => { MDREN = b.dataset.mdrename; route(true); const i = $('#mdren'); i?.focus(); i?.select(); }));
    const ren = (id) => { MOCKS = renameDraft(MOCKS, id, $('#mdren')?.value ?? ''); saveMOCKS(); MDREN = ''; route(true); };
    view.querySelectorAll('[data-mdrenok]').forEach((b) => (b.onclick = () => ren(b.dataset.mdrenok)));
    view.querySelectorAll('[data-mdrenx]').forEach((b) => (b.onclick = () => { MDREN = ''; route(true); }));
    const ri = $('#mdren'); if (ri) ri.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ren(MDREN); } else if (e.key === 'Escape') { MDREN = ''; route(true); } };
    view.querySelectorAll('[data-mddel]').forEach((b) => (b.onclick = () => { const e = MOCKS.find((z) => z.id === b.dataset.mddel); if (!e || !confirm(`Delete “${e.name}”? It is removed from this browser and cannot be brought back.`)) return; MOCKS = deleteDraft(MOCKS, e.id); if (MDS.savedId === e.id) MDS.savedId = ''; saveMOCKS(); saveMD(); route(true); }));
  }
  if (vw !== 'room') return;
  view.querySelectorAll('#mdpos button').forEach((b) => (b.onclick = () => { MDF.pos = b.dataset.v; route(true); view.querySelector(`#mdpos [data-v="${MDF.pos}"]`)?.focus(); }));
  const qi = $('#mdq'); qi.oninput = () => { MDF.q = qi.value; const c = qi.selectionStart; route(true); const n = $('#mdq'); n.focus(); n.setSelectionRange(c, c); };
  view.querySelectorAll('th[data-mdsort]').forEach((t) => {
    const go = () => { const k = t.dataset.mdsort; MDF.dir = MDF.sort === k ? (MDF.dir === 'asc' ? 'desc' : 'asc') : MD_SORT[k].dir; MDF.sort = k; route(true); view.querySelector(`th[data-mdsort="${k}"]`)?.focus(); };
    t.onclick = go; t.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  });
  view.querySelectorAll('[data-draft]').forEach((b) => (b.onclick = () => {
    const next = draftPlayer(st, pool, +b.dataset.draft);
    if (next === st) return;
    MDS.draft = next; saveMD(); route(true);
    view.querySelector('#mdq')?.value ? view.querySelector('#mdq').focus() : view.querySelector('[data-draft]:not([disabled])')?.focus({ preventScroll: true });
  }));
}

function commit() { store.set('sl-prof', prof); rankAllUI(); paintScore(); }
function route(keep) {
  ros.forEach((r) => r.disconnect()); ros = [];
  PAGE.ros.forEach((r) => r.disconnect()); PAGE.ros = [];
  const h = location.hash.slice(1) || 'dashboard', y = window.scrollY;
  markNav(h);
  document.querySelectorAll('body > .ddp').forEach((p) => p.remove());
  // A page change closes the overlay sidebar; a re-draw in place (keep, e.g. a
  // league arriving in the background) leaves it as the visitor left it.
  if (!keep) { $('#side').classList.remove('on'); closeDrawer(); }
  paintNav();
  view.classList.remove('enter'); void view.offsetWidth; if (!keep) view.classList.add('enter');
  if (h === 'contact') contact(); else if (h === 'rankings') rankings(); else if (h === 'lockin') lockin(); else if (h === 'compare') compare(); else if (h === 'favorites') favorites(); else if (h === 'news') news(); else if (h === 'scoring') scoring();
  else if (h === 'legends') legends(); else if (h === 'durability') durability(); else if (h === 'activity') leagueActivity(); else if (h === 'mock-draft') mockDraft();
  else if (h === 'terms' || h === 'privacy') { location.replace('/' + h); return; }  // old links
  else if (h.startsWith('season-') && LEGEND_BY_ID.has(h.slice(7))) historicalProfile(LEGEND_BY_ID.get(h.slice(7)));
  else if (h.startsWith('player-')) {
    const x = R.find((z) => z.p.id === +h.slice(7));
    if (!x) { dashboard(); return; }
    if (!keep) bumpView(x.p.id);
    // A different player starts on Overview, current season.
    if (PAGE.id !== x.p.id) Object.assign(PAGE, { id: x.p.id, tab: 'overview', season: '' });
    view.innerHTML = `<button type="button" class="btn sm ppback" id="ppback">← Dashboard</button><div class="pp" id="pp"></div>`;
    $('#ppback').onclick = () => { location.hash = 'dashboard'; };
    loadPage(x);
  } else dashboard();
  if (keep) {
    window.scrollTo(0, y);
    if (openId) { const x = R.find((z) => z.p.id === openId), w = $('#drawer .pdw'); if (x && w) loadView(w, x, DRW); }
  } else { window.scrollTo(0, 0); stagger(view); animateValues(view); }
  sharpen(view);
  tick();
}

// Big photos (hero, Compare): the small NBA headshot shows at once; the
// 1040px one replaces it when it has loaded, so there is never an empty spot.
function sharpen(root) {
  root.querySelectorAll('img[data-hi]').forEach((img) => {
    const hi = img.dataset.hi; img.removeAttribute('data-hi');
    const big = new Image(); big.referrerPolicy = 'no-referrer';
    big.onload = () => { if (img.isConnected) img.src = hi; };
    big.src = hi;
  });
}
// ---------- motion helpers (CSS in the "motion pass" block of globals.css) ----------
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Entrance order: each group of cards / items counts from 0, capped at 5.
const STAGGER = ['.hpc', '.nrc', '.lwc', '.nrr:nth-child(-n+8)', ':scope > *', '.kpi', '.dg > .wd', '.tpc', '.lnw li', '.pc', '.wire li', '.ngt', '.nt.pl', '.ni', '.mv li'];
// Only small summary groups count up. Sorting, filtering and exports retain exact values.
function animateValues(root) {
  if (calm()) return;
  const entries = [...root.querySelectorAll('.hpv b, .tpv b, .kpi b.num, .jerseyHero .ppstat dd')]
    .filter(el => el.childNodes.length === 1 && el.firstChild.nodeType === Node.TEXT_NODE && /^-?\d+(?:\.\d+)?%?$/.test(el.textContent))
    .map(el => {
      const text = el.textContent;
      return { el, text, value: parseFloat(text), decimals: text.split('.')[1]?.replace('%','').length || 0, suffix: text.endsWith('%') ? '%' : '' };
    });
  if (!entries.length) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const start = performance.now();
  function tick(now) {
    const t = motion.matches ? 1 : Math.min(1,Math.max(0,(now-start)/260));
    let active = false;
    for (const {el,text,value,decimals,suffix} of entries) {
      if (!el.isConnected) continue;
      active = true;
      el.firstChild.nodeValue = t === 1 ? text : (value * (1-(1-t)**3)).toFixed(decimals) + suffix;
    }
    if (active && t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
function stagger(root) {
  for (const sel of STAGGER) root.querySelectorAll(sel).forEach((e, i) => e.style.setProperty('--i', Math.min(i, 5)));
}
// Segmented toggles re-render on click; remember where the "on" fill was and
// let it glide from there to the new choice.
let glideFrom = null;
function glideStart(btn) {
  const seg = btn.closest('.seg'), on = seg?.querySelector('button.on');
  if (!on || on === btn || calm()) { glideFrom = null; return; }
  glideFrom = { i: [...document.querySelectorAll('.seg')].indexOf(seg), r: on.getBoundingClientRect() };
}
function glideEnd() {
  const g = glideFrom; glideFrom = null; if (!g) return;
  const on = document.querySelectorAll('.seg')[g.i]?.querySelector('button.on'); if (!on) return;
  glidePill(on, g.r);
}
function glidePill(on, from) {
  const r = on.getBoundingClientRect();
  if (!r.width || Math.abs(r.top-from.top)>35 || Math.abs(r.left-from.left)<1) return;
  on.style.setProperty('--gx', `${from.left - r.left}px`); on.style.setProperty('--gs', String(from.width / r.width));
  on.classList.remove('glide'); void on.offsetWidth; on.classList.add('glide');
  on.addEventListener('animationend', () => on.classList.remove('glide'), { once: true });
}
// Dialogs close with a short reverse pop, then become hidden.
function hideDialog(d) {
  d.inert = true;
  if (calm()) { d.hidden = true; return; }
  d.classList.add('out');
  setTimeout(() => { d.hidden = true; d.classList.remove('out'); }, 160);
}

// Sidebar: the current page gets the active surface and aria-current.
function markNav(h) {
  document.querySelectorAll('.side a').forEach((a) => {
    const on = a.getAttribute('href') === '#' + h;
    a.classList.toggle('on', on);
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  navPill();
}
// One pill per nav box (groups, rail); it slides to the active link and hides
// in the box that has none. Re-measured when the sidebar resizes or reappears.
function navPill() {
  const side = $('#side'); if (!side) return;
  const a = side.querySelector('a.on');
  side.querySelectorAll('.nvs, .rail').forEach((box) => {
    let p = box.querySelector(':scope > .nvi');
    if (!p) { p = document.createElement('i'); p.className = 'nvi'; p.setAttribute('aria-hidden', 'true'); box.prepend(p); }
    const mine = !!a && box.contains(a) && a.offsetHeight > 0;
    if (mine) {
      p.classList.toggle('snap', !p.classList.contains('on') || calm());
      p.style.transform = `translateY(${a.offsetTop}px)`; p.style.height = a.offsetHeight + 'px';
    }
    p.classList.toggle('on', mine);
  });
  if (!side.classList.contains('pilled')) { side.classList.add('pilled'); new ResizeObserver(() => navPill()).observe(side); }
}

// ---------- theme ----------
// Dark (default) or light, saved per browser. lib/brand.mjs THEME_EARLY sets
// data-theme before first paint; this keeps the toggle in step with it.
const theme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
function paintTheme() {
  const b = $('#themeb'); if (!b) return;
  const light = theme() === 'light';
  b.setAttribute('aria-pressed', String(light));
  $('#themel').textContent = light ? 'Dark mode' : 'Light mode';
  b.dataset.tip = `Switch to ${light ? 'dark' : 'light'} mode`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#fafafa' : '#09090b');
}
function setTheme(t) {
  const root = document.documentElement;
  root.classList.add('thx');                       // cross-fade colours, briefly
  root.dataset.theme = t; store.set(THEME_KEY, t); paintTheme();
  clearTimeout(setTheme.t); setTheme.t = setTimeout(() => root.classList.remove('thx'), 220);
  if (B && view && !location.hash.startsWith('#contact')) route(true);   // charts redraw in the new palette
}
function setupTheme() {
  if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = store.get(THEME_KEY) === 'light' ? 'light' : 'dark';
  paintTheme();
  $('#themeb').onclick = () => setTheme(theme() === 'light' ? 'dark' : 'light');
  addEventListener('storage', (e) => { if (e.key === THEME_KEY) { document.documentElement.dataset.theme = store.get(THEME_KEY) === 'light' ? 'light' : 'dark'; paintTheme(); } });
}

// ---------- contact ----------
// Email with one-click copy, and a composer that opens the
// visitor's own mail app with the message filled in (mailto:). Nothing is
// sent to or stored on this site's servers.
const CF = { topic: TOPICS[0], name: '', message: '' };
const MAXMSG = 1500;
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch {
    const a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.cssText = 'position:fixed;opacity:0';
    document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* blocked */ } a.remove(); return ok;
  }
}
function contact() {
  const cpy = (v, l) => `<button type="button" class="btn sm cpy" data-copy="${esc(v)}" aria-label="Copy ${l}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg><span>Copy</span></button>`;
  const topicDD = () => dd('ctopic', { label: 'Topic', value: CF.topic, opts: TOPICS.map((t) => ({ v: t, text: t })), cls: 'full' });
  view.innerHTML = `<div class="ph"><div><h1>Contact</h1><p>Questions, bug reports, data corrections or ideas for ${esc(BRAND)}.</p></div></div>
  <div class="ct">
    <section class="card ctd" aria-label="Contact details">
      <div class="cline"><span class="clab">Email</span><a class="cval" href="mailto:${esc(CONTACT_EMAIL)}">${esc(CONTACT_EMAIL)}</a>${cpy(CONTACT_EMAIL, 'email address')}</div>
      <p class="mute">Replies usually within a couple of days. For a wrong stat or status, include the player and the game date (ET).</p>
    </section>
    <form class="card cform" id="cform" novalidate>
      <h3>Write a message</h3>
      <div class="cfr">
        <div class="cfl"><span aria-hidden="true">Topic</span>${topicDD()}</div>
        <label class="cfl" for="cname"><span>Name <small>(optional)</small></span><input class="inp" id="cname" maxlength="80" autocomplete="name" value="${esc(CF.name)}"></label>
      </div>
      <label class="cfl" for="cmsg"><span>Message</span><textarea id="cmsg" class="inp" rows="7" maxlength="${MAXMSG}" required aria-describedby="ccount cerr">${esc(CF.message)}</textarea></label>
      <div class="cff"><span class="mute num" id="ccount" aria-live="polite"></span><span class="err" id="cerr" role="alert"></span>
        <span class="fsp"></span><button type="button" class="btn" id="ccopy">Copy message</button><button type="submit" class="btn pri" id="csend">Open in email app</button></div>
      <p class="mute cfn">Opens your own email app with this message filled in. Nothing is sent from or saved on this site.</p>
      <span class="xmsg" id="cmsgok" role="status"></span>
    </form>
  </div>`;
  const msg = $('#cmsg'), count = () => { $('#ccount').textContent = `${msg.value.length} / ${MAXMSG}`; };
  const bindTopic = () => bindDD('ctopic', (v) => { CF.topic = v; $('#ctopic').outerHTML = topicDD(); bindTopic(); $('#ctopic .ddb').focus(); });
  bindTopic(); count();
  msg.oninput = () => { CF.message = msg.value; count(); if (msg.value.trim()) { $('#cerr').textContent = ''; msg.removeAttribute('aria-invalid'); } };
  $('#cname').oninput = (e) => { CF.name = e.target.value; };
  const ok = (t) => { const m = $('#cmsgok'); m.textContent = t; clearTimeout(m._t); m._t = setTimeout(() => (m.textContent = ''), 3000); };
  const need = () => { if (msg.value.trim()) return true; $('#cerr').textContent = 'Write a message first.'; msg.setAttribute('aria-invalid', 'true'); msg.focus(); return false; };
  $('#cform').onsubmit = (e) => { e.preventDefault(); if (!need()) return; location.href = mailto(CF); ok('Opening your email app…'); };
  $('#ccopy').onclick = async () => { if (!need()) return; ok(await copyText(`To: ${CONTACT_EMAIL}\nSubject: [${BRAND}] ${CF.topic}\n\n${msg.value.trim()}${CF.name.trim() ? `\n\n— ${CF.name.trim()}` : ''}`) ? 'Message copied.' : 'Could not copy.'); };
  view.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = async () => {
    const done = await copyText(b.dataset.copy), sp = b.querySelector('span');
    sp.textContent = done ? 'Copied' : 'Failed'; b.classList.toggle('ok', done);
    clearTimeout(b._t); b._t = setTimeout(() => { sp.textContent = 'Copy'; b.classList.remove('ok'); }, 1600);
  }));
}

// ---------- hover explanations ----------
// One floating box for every [data-tip]: shows on mouse hover or keyboard
// focus, above the element (below if there is no room), kept on screen.
function tooltips() {
  const box = document.createElement('div');
  box.className = 'tip'; box.setAttribute('role', 'tooltip'); box.id = 'tip';
  document.body.append(box);
  let cur = null;
  const show = (el) => {
    cur = el; box.textContent = el.dataset.tip; box.style.left = '0px'; box.classList.add('on');
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(), m = 8;
    const left = Math.min(Math.max(m, r.left + r.width / 2 - b.width / 2), innerWidth - b.width - m);
    const above = r.top - b.height - m >= m;
    box.style.left = left + 'px'; box.style.top = (above ? r.top - b.height - m : r.bottom + m) + 'px';
    el.setAttribute('aria-describedby', 'tip');
  };
  const hide = () => { if (cur) cur.removeAttribute('aria-describedby'); cur = null; box.classList.remove('on'); };
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; const el = e.target.closest('[data-tip]'); if (el !== cur) (el ? show(el) : hide()); });
  // Focus shows a tip only from the keyboard: a tap or click also focuses the
  // button, and on a phone there is no hover-out to clear it again.
  document.addEventListener('focusin', (e) => { const el = e.target.closest?.('[data-tip]'); el && e.target.matches(':focus-visible') ? show(el) : hide(); });
  document.addEventListener('pointerdown', hide);
  document.addEventListener('focusout', hide);
  addEventListener('scroll', hide, { passive: true, capture: true });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
}

// ---------- data freshness ----------
// Header badge: when the rankings ran and when the next scheduled update is
// (lib/schedule.mjs), plus, on hover, the newest game in the stats and the
// newest injury/news change. Amber when the ranking run is over 26 hours old
// (the nightly run plus slack), so a stuck schedule is visible.
function freshness() {
  const el = $('#sync'); if (!el) return;
  const at = (t) => (t ? Date.parse(t) : NaN);
  const news = Math.max(...[...(B.news ?? []).map((n) => at(n[8])), ...Object.values(B.src ?? {}).map((s) => at(s[3])), at(B.fresh?.statuses)].filter(Number.isFinite), -Infinity);
  const run = at(B.runs?.now), age = Date.now() - run, stale = !Number.isFinite(run) || age > 26 * 3600e3;
  const next = nextUpdate();
  const ago = (ms) => (ms < 90e3 ? 'just now' : ms < 3600e3 ? `${Math.round(ms / 60e3)} min ago` : ms < 48 * 3600e3 ? `${Math.round(ms / 3600e3)} h ago` : `${Math.round(ms / 864e5)} days ago`);
  const lines = [
    `Rankings: run ${Number.isFinite(run) ? etTime(B.runs.now) + ' (' + ago(age) + ')' : 'not yet'}`,
    `Stats: games through ${B.fresh?.games ? dlabel(B.fresh.games) : 'n/a'}`,
    `News and injuries: last change ${Number.isFinite(news) ? etTime(news) : 'none on file'}`,
    B.fresh?.built ? `This page's data: built ${etTime(B.fresh.built)}` : '',
    next ? `Next update: ${etTime(next.at)}. ${next.job === 'nightly' ? 'Full nightly re-rank.' : 'Checks for finished games and injury news; rankings change only if something did.'} Every 15 min 7 PM – 1 AM ET, every 30 min 10 AM – 3 AM ET, full re-rank 4 AM ET; runs can start a few minutes late.` : '',
    stale ? 'Rankings are older than expected; the schedule may be behind.' : '',
  ].filter(Boolean);
  // "Updated 6:47 PM · Next 7:07 PM MST": one zone label when both are today.
  const upd = Number.isFinite(run) ? etShort(B.runs.now) : '–', zone = ' ' + localZone(next?.at ?? Date.now());
  const nextTxt = next ? (localDay(next.at) === localDay() ? '' : new Date(next.at).toLocaleDateString('en-US', { weekday: 'short' }) + ' ') + localClock(next.at) : '';
  const updTxt = next && upd.endsWith(zone) && nextTxt.endsWith(zone) ? upd.slice(0, -zone.length) : upd;
  el.className = 'sync' + (stale ? ' stale' : '');
  el.innerHTML = `<i aria-hidden="true"></i><span><em class="up">${stale ? 'Stale · ' : 'Updated '}${esc(updTxt)}</em>${next ? `<b class="nx"><s> · </s>Next ${esc(nextTxt)}</b>` : ''}</span>`;
  el.dataset.tip = lines.join('\n');
  el.setAttribute('aria-label', lines.join('. '));
}

// ---------- countdowns ----------
// Every [data-cd] holds a tip-off instant (UTC); the text is the time left,
// so it reads the same in every time zone. A new Eastern day re-ranks (the
// slate and the lock-in week move with it).
function tick() {
  if (!B) return;
  // The visitor's own midnight moves "Today" / "Tmrw" on tip-off times.
  if (localDay() !== tick.ld) { const first = !tick.ld; tick.ld = localDay(); if (!first && etDay() === TODAY) { route(true); return; } }
  if (etDay() !== TODAY) { rankAllUI(); route(true); return; }
  const now = Date.now();
  document.querySelectorAll('[data-cd]').forEach((e) => {
    const ms = Date.parse(e.dataset.cd) - now;
    e.textContent = ms > 0 ? 'in ' + countdown(ms) : ms > -3.5 * 3600e3 ? 'live' : '';
    e.classList.toggle('live', ms <= 0);
  });
}

// ---------- quick search + keyboard ----------
// One palette for players, teams and pages: / or Ctrl/Cmd+K opens it.
const PAGES = [['dashboard', 'Board', 'b'], ['rankings', 'Rankings', 'r'], ['lockin', 'Sleeper lock-in', 'l'], ['compare', 'Compare', 'c'], ['favorites', 'My team', 'm'], ['news', 'News and injuries', 'n'], ['durability', 'Durability & rookies', 'd'], ['legends', 'All-time seasons', 'a'], ['mock-draft', 'Mock draft', 'k'], ['scoring', 'Scoring', 's'], ['contact', 'Contact', 'e']];
const GO = Object.fromEntries(PAGES.map(([h, , k]) => [k, h]));
let qsHits = [], qsI = 0, qsBack = null;
function qsSearch(q) {
  q = q.trim().toLowerCase();
  const out = [];
  if (!q) {
    // Your most viewed players first, then the top of the rankings.
    const mv = mostViewed(4).map((z) => z.x);
    [...mv, ...R.filter((x) => x.n.eligible && !mv.includes(x)).sort((a, b) => a.nRank - b.nRank)].slice(0, 6).forEach((x) => out.push({ k: 'p', x }));
    PAGES.forEach(([h, l, key]) => out.push({ k: 'g', h, l, key }));
    return out;
  }
  // Players: name start beats word start beats anywhere; then value.
  const score = (x) => { const n = x.p.name.toLowerCase(); return n.startsWith(q) ? 3 : n.split(/[\s.'-]+/).some((w) => w.startsWith(q)) ? 2 : n.includes(q) ? 1 : x.p.team.toLowerCase() === q ? 1 : 0; };
  R.map((x) => [x, score(x)]).filter(([, s]) => s).sort((a, b) => b[1] - a[1] || b[0].n.value - a[0].n.value).slice(0, 8).forEach(([x]) => out.push({ k: 'p', x }));
  teamList().filter((t) => [t.tri, t.city, t.nick, t.name].some((s) => s.toLowerCase().startsWith(q)) || t.name.toLowerCase().includes(q)).slice(0, 4).forEach((t) => out.push({ k: 't', t }));
  PAGES.filter(([, l]) => l.toLowerCase().includes(q)).forEach(([h, l, key]) => out.push({ k: 'g', h, l, key }));
  return out;
}
function qsPaint() {
  const ul = $('#qsl'), inp = $('#qsi');
  qsHits = qsSearch(inp.value); qsI = Math.min(qsI, Math.max(0, qsHits.length - 1));
  const kb = (k) => `<kbd>g</kbd><kbd>${k}</kbd>`;
  ul.innerHTML = qsHits.length ? qsHits.map((h, i) => `<li role="option" id="qs-${i}" data-i="${i}" aria-selected="${i === qsI}">${
    h.k === 'p' ? `${avatar(h.x.p, 24)}<span class="qn">${esc(h.x.p.name)}<small>${esc(h.x.p.team)} · ${esc(h.x.p.pos.join('/'))}</small></span>${stchip(h.x.st)}<span class="qr num">${h.x.n.eligible ? '#' + h.x.nRank : '–'}</span>`
    : h.k === 't' ? `${logo(h.t.id, 24)}<span class="qn">${teamName(h.t)}<small>Filter rankings</small></span>`
    : `<span class="qg" aria-hidden="true">→</span><span class="qn">${esc(h.l)}<small>Go to page</small></span><span class="qr">${kb(h.key)}</span>`}</li>`).join('') : '<li class="qe">No players, teams or pages match.</li>';
  inp.setAttribute('aria-activedescendant', qsHits.length ? `qs-${qsI}` : '');
  ul.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function openQS() {
  const d = $('#qs'); if (!d || !d.hidden) return;
  qsBack = document.activeElement; d.inert = false; d.hidden = false; $('#scrim2').classList.add('on');
  const inp = $('#qsi'); inp.value = ''; qsI = 0; qsPaint(); inp.focus();
}
function closeQS(restore = true) { const d = $('#qs'); if (!d || d.hidden || d.classList.contains('out')) return; hideDialog(d); $('#scrim2').classList.remove('on'); if (restore) qsBack?.focus?.(); }
function qsGo(i) {
  const h = qsHits[i]; if (!h) return;
  closeQS(false);
  if (h.k === 'p') openDrawer(h.x.p.id);
  else if (h.k === 't') { F.team = h.t.tri; saveF(); location.hash === '#rankings' ? route(true) : (location.hash = 'rankings'); }
  else location.hash = h.h;
}
// ---------- header search: results attached under the box ----------
// The box still filters the lists in place (filtered()); while it has text, a
// panel under it lists matching players and teams from the loaded board.
let gsHits = [], gsI = 0, gsAll = 0;
const markQ = (name, q) => { const i = name.toLowerCase().indexOf(q); return i < 0 ? esc(name) : `${esc(name.slice(0, i))}<mark>${esc(name.slice(i, i + q.length))}</mark>${esc(name.slice(i + q.length))}`; };
// One badge at most: injury status first, else the newest rumor or box-score signal.
const gsBadge = (x) => {
  if (x.st && x.st.status !== 'Healthy') return stchip(x.st);
  const it = ITEMS.filter((i) => i.pid === x.p.id && (i.conf === 'rumor' || i.conf === 'signal')).sort((a, b) => (Date.parse(b.at ?? 0) || 0) - (Date.parse(a.at ?? 0) || 0))[0];
  return it ? confChip(it.conf) : '';
};
function gsPlace() {
  const box = $('#gsr'), r = document.querySelector('.srch').getBoundingClientRect();
  const w = Math.min(Math.max(r.width, 400), innerWidth - 16), left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
  box.style.cssText = `top:${Math.round(r.bottom + 6)}px;left:${Math.round(left)}px;width:${Math.round(w)}px`;
}
function gsPaint() {
  const inp = $('#gsearch'), box = $('#gsr'), raw = inp.value.trim(), q = raw.toLowerCase();
  if (!q) { gsClose(); return; }
  const hits = qsSearch(raw).filter((h) => h.k !== 'g');
  gsAll = filtered().length;
  gsHits = [...hits.filter((h) => h.k === 'p').slice(0, 7), ...hits.filter((h) => h.k === 't').slice(0, 3)];
  gsI = Math.min(gsI, Math.max(0, gsHits.length - 1));
  const win = (x) => (x.wins[F.win]?.gp ? `${f1(x.W[F.win])} <i>FP/G ${F.win}</i>` : x.wins.Season?.gp ? `${f1(x.W.Season)} <i>FP/G</i>` : '<i>no games</i>');
  const row = (h, i) => `<li role="option" id="gs-${i}" data-i="${i}" aria-selected="${i === gsI}">${h.k === 'p'
    ? `${avatar(h.x.p, 32)}<span class="gsn"><b>${markQ(h.x.p.name, q)}</b><small>${esc(h.x.p.team)} · ${esc(h.x.p.pos.join('/'))}</small></span><span class="gsb">${gsBadge(h.x)}</span><span class="gss num"><b>${h.x.n.eligible ? '#' + h.x.nRank : '–'}</b><small>${win(h.x)}</small></span>`
    : `${logo(h.t.id, 28)}<span class="gsn"><b>${teamName(h.t)}</b><small>Team · filter Rankings</small></span><span class="gss num"><small>${R.filter((x) => x.p.teamId === h.t.id && x.n.eligible).length} ranked</small></span>`}</li>`;
  box.innerHTML = gsHits.length
    ? `<ul id="gsl" role="listbox" aria-label="Search results">${gsHits.map(row).join('')}</ul><footer><span><kbd>↑</kbd><kbd>↓</kbd> move <kbd>Enter</kbd> open <kbd>Esc</kbd> close</span>${gsAll ? `<a href="#rankings" id="gsallb">All ${gsAll} in Rankings →</a>` : ''}</footer>`
    : `<p class="gse">No players or teams match “${esc(raw)}”.</p>`;
  inp.setAttribute('aria-activedescendant', gsHits.length ? `gs-${gsI}` : '');
  if (box.hidden || box.classList.contains('out')) {
    box.classList.remove('out'); clearTimeout(gsPaint.t); box.hidden = false; inp.setAttribute('aria-expanded', 'true');
    document.querySelector('.srch').classList.add('open');
  }
  gsPlace();
  box.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function gsClose() {
  const box = $('#gsr'); if (!box || box.hidden || box.classList.contains('out')) return;
  $('#gsearch').setAttribute('aria-expanded', 'false'); $('#gsearch').setAttribute('aria-activedescendant', '');
  document.querySelector('.srch').classList.remove('open');
  if (calm()) { box.hidden = true; return; }
  box.classList.add('out'); gsPaint.t = setTimeout(() => { box.hidden = true; box.classList.remove('out'); }, 120);
}
function gsGo(i) {
  const h = gsHits[i]; if (!h) return;
  gsClose();
  if (h.k === 'p') openDrawer(h.x.p.id);
  else { F.team = h.t.tri; saveF(); $('#gsearch').value = ''; location.hash === '#rankings' ? route(true) : (location.hash = 'rankings'); }
}
function setupSearchDD() {
  const inp = $('#gsearch'); if (!inp) return;
  // Phones: the full hint doesn't fit beside the header buttons.
  const narrow = matchMedia('(max-width: 480px)');
  const hint = () => { inp.placeholder = narrow.matches ? 'Players or teams' :'Filter players or teams'; };
  hint(); narrow.addEventListener('change', hint);
  document.body.insertAdjacentHTML('beforeend', '<div class="gsr glass" id="gsr" hidden></div>');
  inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-controls', 'gsr'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false'); inp.autocomplete = 'off';
  inp.addEventListener('input', () => { gsI = 0; gsPaint(); });
  inp.addEventListener('focus', () => { if (inp.value.trim()) gsPaint(); });
  inp.addEventListener('keydown', (e) => {
    const open = !$('#gsr').hidden && !$('#gsr').classList.contains('out');
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && gsHits.length) {
      e.preventDefault(); if (!open) { gsPaint(); return; }
      gsI = (gsI + (e.key === 'ArrowDown' ? 1 : -1) + gsHits.length) % gsHits.length;
      $('#gsr').querySelectorAll('li[data-i]').forEach((l) => l.setAttribute('aria-selected', String(+l.dataset.i === gsI)));
      inp.setAttribute('aria-activedescendant', `gs-${gsI}`); $('#gsr [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && open && gsHits.length) { e.preventDefault(); gsGo(gsI); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); gsClose(); }
  });
  const box = $('#gsr');
  box.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the box
  box.addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) gsGo(+li.dataset.i); else if (e.target.closest('#gsallb')) gsClose(); });
  box.addEventListener('pointermove', (e) => { const li = e.target.closest('li[data-i]'); if (li && +li.dataset.i !== gsI) { gsI = +li.dataset.i; box.querySelectorAll('li[data-i]').forEach((l) => l.setAttribute('aria-selected', String(+l.dataset.i === gsI))); inp.setAttribute('aria-activedescendant', `gs-${gsI}`); } });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.srch,#gsr')) gsClose(); });
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) gsClose(); }, 0));
  addEventListener('resize', () => { if (!box.hidden) gsPlace(); });
}
function keysHelp() {
  const d = $('#keys'); if (!d) return;
  if (!d.hidden) { if (!d.classList.contains('out')) { hideDialog(d); $('#scrim2').classList.remove('on'); } return; }
  d.inert = false; d.hidden = false; $('#scrim2').classList.add('on'); d.querySelector('button').focus();
}
function setupKeys() {
  const kb = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join('');
  document.body.insertAdjacentHTML('beforeend', `<div class="scrim2" id="scrim2"></div>
  <div class="qs" id="qs" role="dialog" aria-modal="true" aria-label="Quick search" hidden><div class="qsb"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="qsi" role="combobox" aria-expanded="true" aria-controls="qsl" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Jump to a player, team or page">${kb('Esc')}</div>
  <ul id="qsl" role="listbox" aria-label="Results"></ul><footer>${kb('↑', '↓')} move ${kb('Enter')} open ${kb('?')} all shortcuts</footer></div>
  <div class="qs keys" id="keys" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" hidden><div class="qsb"><b>Keyboard shortcuts</b><button class="x" type="button" aria-label="Close">${kb('Esc')}</button></div><dl>
  <dt>${kb('/')} or ${kb('Ctrl', 'K')}</dt><dd>Quick search: players, teams, pages</dd>
  <dt>${kb('j')} ${kb('k')} or ${kb('↓')} ${kb('↑')}</dt><dd>Next / previous player in the list</dd>
  <dt>${kb('Enter')}</dt><dd>Open the focused player</dd>
  <dt>${kb('←')} ${kb('→')}</dt><dd>Previous / next player while the drawer is open</dd>
  <dt>${kb('x')}</dt><dd>Star or unstar the open or focused player</dd>
  <dt>${kb('[')}</dt><dd>Hide or show the navigation</dd>
  <dt>${kb('t')}</dt><dd>Switch between dark and light mode</dd>
  <dt>${kb('Esc')}</dt><dd>Close the drawer, search or menu</dd>
  ${PAGES.map(([, l, k]) => `<dt>${kb('g', k)}</dt><dd>${esc(l)}</dd>`).join('')}
  <dt>${kb('?')}</dt><dd>This list</dd></dl></div>`);
  const inp = $('#qsi');
  inp.oninput = () => { qsI = 0; qsPaint(); };
  inp.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); qsI = (qsI + (e.key === 'ArrowDown' ? 1 : -1) + qsHits.length) % Math.max(1, qsHits.length); qsPaint(); }
    else if (e.key === 'Enter') { e.preventDefault(); qsGo(qsI); }
  };
  $('#qsl').onclick = (e) => { const li = e.target.closest('li[data-i]'); if (li) qsGo(+li.dataset.i); };
  $('#qsl').onpointermove = (e) => { const li = e.target.closest('li[data-i]'); if (li && +li.dataset.i !== qsI) { qsI = +li.dataset.i; $('#qsl').querySelectorAll('li[data-i]').forEach((l) => l.setAttribute('aria-selected', String(+l.dataset.i === qsI))); inp.setAttribute('aria-activedescendant', `qs-${qsI}`); } };
  $('#scrim2').onclick = () => { closeQS(); if (!$('#keys').hidden) keysHelp(); };
  $('#keys button').onclick = keysHelp;
  // The header search box keeps filtering the lists in place; its "/" hint
  // opens the palette.
  $('#qsk').onclick = openQS;
  $('#keyh').onclick = keysHelp;
  $('#gsearch').setAttribute('aria-keyshortcuts', '/ Control+K Meta+K');

  let gWait = 0;
  const items = () => [...view.querySelectorAll('article.pc[data-pid], tr.p[data-pid]')];
  const stepDrawer = (d) => { const ids = [...new Set(items().map((e) => +e.dataset.pid))], i = ids.indexOf(openId); if (i >= 0 && ids[i + d]) { openDrawer(ids[i + d]); view.querySelector(`[data-pid="${ids[i + d]}"]`)?.scrollIntoView({ block: 'nearest' }); } };
  document.addEventListener('keydown', (e) => {
    const k = e.key, typing = e.target.closest?.('input,textarea,select,[contenteditable="true"]');
    if ((e.metaKey || e.ctrlKey) && !e.altKey && k.toLowerCase() === 'k') { e.preventDefault(); $('#qs').hidden ? openQS() : closeQS(); return; }
    if (k === 'Escape') {
      if (!$('#qs').hidden) { closeQS(); return; }
      if (!$('#keys').hidden) { keysHelp(); return; }
      if (openId) { const back = openId; closeDrawer(); view.querySelector(`[data-pid="${back}"][tabindex]`)?.focus(); return; }
      if (navOpen()) { closeNav(true); return; }
      if (e.target.id === 'gsearch') e.target.blur();
      return;
    }
    if (!$('#qs').hidden || !$('#keys').hidden || typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (k === '/') { e.preventDefault(); openQS(); return; }
    if (k === '?') { e.preventDefault(); keysHelp(); return; }
    if (k === '[') { e.preventDefault(); toggleNav(); return; }
    if (k === 't' && !(gWait && Date.now() - gWait < 1500)) { e.preventDefault(); setTheme(theme() === 'light' ? 'dark' : 'light'); return; }
    if (gWait && Date.now() - gWait < 1500) { gWait = 0; if (GO[k]) { e.preventDefault(); location.hash = GO[k]; } return; }
    if (k === 'g') { gWait = Date.now(); return; }
    const onItem = e.target.closest?.('article.pc[data-pid], tr.p[data-pid]');
    if (k === 'Enter' && onItem) { e.preventDefault(); openDrawer(+onItem.dataset.pid); return; }
    if (k === 'x') { const id = openId ?? (onItem ? +onItem.dataset.pid : null); if (id) { e.preventDefault(); toggleStar(id); } return; }
    if (openId && (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'j' || k === 'k')) { e.preventDefault(); stepDrawer(k === 'ArrowRight' || k === 'j' ? 1 : -1); return; }
    if (!openId && (k === 'j' || k === 'k' || (onItem && (k === 'ArrowDown' || k === 'ArrowUp')))) {
      const list = items(); if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(onItem), n = k === 'j' || k === 'ArrowDown' ? (i < 0 ? 0 : Math.min(list.length - 1, i + 1)) : (i < 0 ? 0 : Math.max(0, i - 1));
      list[n].focus(); list[n].scrollIntoView({ block: 'nearest' });
    }
  });
}

// ---------- navigation toggle ----------
// Wide screens: the sidebar collapses away so tables get the full width; the
// choice is saved ('sl-nav'). Narrow screens: the same button opens the
// sidebar over the page, as before.
// Narrow, the open sidebar is a panel over the page with its own backdrop
// (#nscrim): a click anywhere outside it, Escape, or any link inside it
// closes it, and the page underneath keeps its place.
const narrow = () => matchMedia('(max-width:1000px)').matches;
const navOpen = () => narrow() && $('#side').classList.contains('on');
function paintNav() {
  const b = $('#burger'); if (!b) return;
  const shut = narrow() ? !$('#side').classList.contains('on') : document.documentElement.classList.contains('navc');
  b.setAttribute('aria-expanded', String(!shut));
  b.setAttribute('aria-label', shut ? 'Show navigation' : 'Hide navigation');
  b.dataset.tip = `${shut ? 'Show' : 'Hide'} navigation ( [ )`;
  // Off-screen (narrow and closed), its links leave the tab order.
  $('#side').inert = narrow() && shut;
  $('#nscrim')?.classList.toggle('on', narrow() && !shut);
}
function openNav() {
  $('#side').classList.add('on'); paintNav();
  ($('#side a.on') ?? $('#side a'))?.focus({ preventScroll: true });
}
// focus: put focus back on the menu button (Escape, outside click), not after a link.
function closeNav(focus) {
  if (!$('#side').classList.contains('on')) return;
  $('#side').classList.remove('on'); paintNav();
  if (focus) $('#burger')?.focus({ preventScroll: true });
}
function toggleNav() {
  if (narrow()) navOpen() ? closeNav(true) : openNav();
  else { const c = document.documentElement.classList.toggle('navc'); store.set('sl-nav', c ? 'c' : 'o'); paintNav(); }
}
function setupNav() {
  $('#nscrim').onclick = () => closeNav(true);
  // A link closes it, also one to the page already showing (no hashchange then).
  $('#side').addEventListener('click', (e) => { if (navOpen() && e.target.closest('a[href^="#"]')) closeNav(false); });
  // Crossing 1000px switches between the docked column and the overlay.
  matchMedia('(max-width:1000px)').addEventListener('change', () => { $('#side').classList.remove('on'); paintNav(); });
}

// ---------- start ----------
function applyBoard(next) {
  B = next;
  IN = {};
  details.clear();
  lgMemo = null;
  // [id, tricode, full name, city, nickname]; older boards had no city/nickname.
  TEAMS = new Map(B.teams.map(([id, tri, name, city, nick]) => [id, { id, tri, name, city: city ?? '', nick: nick ?? name }]));
  SCHED = buildSched(B.games ?? []);
  PL = new Map(B.players.map(([id, name, teamId, pos, num, photo]) => [id, {
    id, name, teamId, photo: photo !== 0, team: TEAMS.get(teamId)?.tri || '', teamName: TEAMS.get(teamId)?.name || '',
    pos: pos ? pos.split('-') : [], num,
    recent: (B.recent[id] || []).map((a) => ({ date: a[0], ...unpackLine(a) })),
  }]));
  ITEMS = unpackItems(B.items);
  for (const [slot, rows] of Object.entries(B.inputs)) IN[slot] = new Map(rows.map((row) => { const i = unpackInput(row); return [i.player_id, i]; }));
  if (!IN[F.since]) F.since = 'd1';
  if (!SORTS[F.sort]) { F.sort = 'rank'; F.dir = null; }
  if (!WINS.includes(F.win)) F.win = 'L5';
  if (F.rview !== 'cards') F.rview = 'list';
  if (B.runs?.now) runDay = etDay(B.runs.now);
  rankAllUI();
  paintScore();
}

// Leave edits, active gestures and drafts alone. Retry on the next check.
function watchBoard() {
  let busy = false, checked = 0, dragging = false;
  const blocked = () => document.hidden || dragging || !navigator.onLine ||
    ['#scoring', '#mock-draft', '#contact'].includes(location.hash) ||
    document.activeElement?.matches('input,textarea,select,[contenteditable=true]') ||
    document.querySelector('.qs:not([hidden]), #lgpanel.on, dialog[open]');
  async function check() {
    if (busy || blocked() || Date.now() - checked < 30000) return;
    busy = true;
    checked = Date.now();
    try {
      const res = await fetch('/api/board/version', { signal: AbortSignal.timeout(15000) });
      if (!res.ok) return;
      const v = await res.json();
      if (!v.run || Date.parse(v.run) < Date.parse(B.runs.now) ||
          (v.run === B.runs.now && v.statuses === B.fresh.statuses && v.item === (B.items?.[0]?.[0] ?? 0))) return;
      const r = await fetch('/api/board', { cache: 'no-cache', signal: AbortSignal.timeout(30000) });
      if (!r.ok) return;
      const next = await r.json();
      if (blocked() || !next.inputs?.now?.length || next.v !== B.v ||
          !(Date.parse(next.runs?.now) >= Date.parse(v.run)) ||
          !(Date.parse(next.fresh?.built) > Date.parse(B.fresh.built))) return;
      applyBoard(next);
      freshness();
      paintStars();
      route(true);
    } catch (error) {
      console.warn('Board update deferred', error);
    } finally { busy = false; }
  }
  addEventListener('pointerdown', () => { dragging = true; }, true);
  for (const event of ['pointerup', 'pointercancel', 'blur']) addEventListener(event, () => { dragging = false; }, true);
  document.addEventListener('visibilitychange', check);
  for (const event of ['online', 'pageshow', 'hashchange']) addEventListener(event, check);
  setInterval(check, 120000);
}

// React Strict Mode can mount twice. Install one listener set and poller.
let started = false;
export async function start() {
  if (started) return;
  started = true;
  if (store.get('sl-nav') === 'c') document.documentElement.classList.add('navc');
  paintNav();
  matchMedia('(max-width:1000px)').addEventListener('change', paintNav);
  view = $('#view');
  setupTheme(); paintScore();
  // Contact (and the theme toggle) work even while, or if, the data can't load.
  const early = () => { if (location.hash !== '#contact') return false; markNav('contact'); contact(); return true; };
  addEventListener('hashchange', early);
  if (!early()) view.innerHTML = '<div class="empty">Loading the latest rankings…</div>';
  const fail = (html) => { removeEventListener('hashchange', early); addEventListener('hashchange', () => { markNav(location.hash.slice(1)); if (!early()) view.innerHTML = html; }); if (!early()) view.innerHTML = html; };
  try {
    const r = await fetch('/api/board');
    if (!r.ok) throw new Error(r.status);
    B = await r.json();
  } catch {
    B = null;
    fail('<div class="card empty">The rankings could not be loaded right now. Please try again in a few minutes.</div>');
    return;
  }
  if (!B.inputs?.now) { B = null; fail('<div class="card empty">No rankings yet. They appear after the first nightly run.</div>'); return; }
  removeEventListener('hashchange', early);
  applyBoard(B);
  watchBoard();
  freshness(); setInterval(freshness, 60e3);
  paintStars();

  tooltips();
  setupKeys(); setupSearchDD();
  setInterval(tick, 30e3);
  $('#scrim').onclick = () => { closeDrawer(); closeLeagues(); };
  // Connected league: load it in the background; the Board fills in when it arrives.
  { const l = curLeague(); if (l) loadLeague(l); }
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-lgopen]'); if (o) { e.preventDefault(); openLeagues(false); return; }
    const f = e.target.closest('[data-lgfull]'); if (f) { e.preventDefault(); openLeagues(true); }
    // The Recent Activity card: a click anywhere but a player or link opens League activity.
    const card = e.target.closest('.actgo[data-href]'); if (card && !e.target.closest('a,button,input,[data-pid]')) { location.hash = card.dataset.href; return; }
    // A team name in any standings table: that team's players on My Team.
    const tm = e.target.closest('[data-lgteam]');
    if (tm) { e.preventDefault(); LT = { k: lgActive, id: tm.dataset.lgteam }; myView = 'league'; store.set('sl-myteam', myView); closeLeagues(); if (location.hash === '#favorites') route(true); else location.hash = '#favorites'; }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#lgpanel')?.classList.contains('on') && !document.querySelector('body > .ddp:not([hidden])')) { e.preventDefault(); e.stopPropagation(); closeLeagues(); } }, true);
  // Leagues changed in another tab: follow them here.
  addEventListener('storage', (e) => { if (e.key === 'sl-leagues' || e.key === 'sl-league') { LEAGUES = (Array.isArray(store.get('sl-leagues')) ? store.get('sl-leagues') : []).filter(okLeague); lgActive = LEAGUES.some((l) => lgKey(l) === store.get('sl-league')) ? store.get('sl-league') : ''; lgMemo = null; const l = curLeague(); if (l) loadLeague(l); route(true); } });
  // Runs before the toggle's own handler re-renders; the glide plays on the next frame.
  document.addEventListener('click', (e) => { const b = e.target.closest('.seg button'); if (b) { glideStart(b); requestAnimationFrame(glideEnd); } }, true);
  // Stars changed in another tab: follow them here.
  addEventListener('storage', (e) => { if (e.key === 'sl-stars') { stars = loadStars(); paintStars(); if (['#favorites', '#lockin', '#news'].includes(location.hash)) route(true); } });
  document.addEventListener('click', (e) => {
    const s = e.target.closest('[data-star]');
    if (s) {
      e.preventDefault(); e.stopPropagation();
      toggleStar(+s.dataset.star);
      return;
    }
    const o = e.target.closest('[data-open]'); if (o) { openDrawer(+o.dataset.open); return; }
    if (e.target.closest('#drawer')) return;
    const r = e.target.closest('[data-pid]'); if (r && !e.target.closest('select,button,a,input,label')) openDrawer(+r.dataset.pid);
  });
  $('#burger').onclick = toggleNav; setupNav();
  let st; $('#gsearch').oninput = () => { clearTimeout(st); st = setTimeout(() => { const h = location.hash.slice(1); if (!['dashboard', 'rankings', 'legends', 'durability', ''].includes(h)) location.hash = 'rankings'; else route(true); }, 150); };
  window.addEventListener('hashchange', () => route(false));
  route(false);
}
