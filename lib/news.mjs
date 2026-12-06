// News: name matching, the official injury report reader, the status
// resolver and the paste parser. Pure functions (no database, no network) so
// tests and the admin page share them.
import { safeUrl } from './links.mjs';
import { classifyItem } from './news-items.mjs';

export const STATUSES = ['Healthy', 'Probable', 'Questionable', 'Doubtful', 'Out', 'Min restriction', 'Rest'];
export const OFFICIAL = 'NBA injury report';

// ---------- names ----------
const SUFFIX = /\b(jr|sr|ii|iii|iv|v)\b/g;
export const stripAccents = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function normName(s) {
  return stripAccents(s).toLowerCase().replace(/[.'’`]/g, '').replace(/-/g, ' ')
    .replace(SUFFIX, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
}
// "Jackson Jr., Jaren" -> "Jaren Jackson Jr."
export function flipName(s) {
  const i = s.indexOf(',');
  return i < 0 ? s.trim() : `${s.slice(i + 1).trim()} ${s.slice(0, i).trim()}`;
}

// players: [{ player_id, full_name, team_id }]
export function playerIndex(players) {
  const byName = new Map(), byLast = new Map();
  for (const p of players) {
    const n = normName(p.full_name);
    if (!byName.has(n)) byName.set(n, []);
    byName.get(n).push(p);
    const last = n.split(' ').slice(1).join(' ') || n;
    if (!byLast.has(last)) byLast.set(last, []);
    byLast.get(last).push(p);
  }
  return {
    // Exact (normalised) name, narrowed by team when it is ambiguous; else
    // a unique last name on that team (ESPN and NBA spell some first names
    // differently: "Nic" / "Nicolas").
    match(name, teamId) {
      const n = normName(name);
      let c = byName.get(n) ?? [];
      if (c.length > 1 && teamId) c = c.filter((p) => p.team_id === teamId);
      if (c.length === 1) return c[0];
      if (!teamId) return null;
      const last = n.split(' ').slice(1).join(' ');
      const l = (byLast.get(last) ?? []).filter((p) => p.team_id === teamId);
      return l.length === 1 ? l[0] : null;
    },
    players,
  };
}

// ---------- dates ----------
export function etDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---------- official injury report ----------
// URL like .../Injury-Report_2026-12-05_07_30PM.pdf -> '2026-12-05 19:30' (Eastern).
export function reportTime(url) {
  const m = /Injury-Report_(\d{4}-\d{2}-\d{2})_(\d{2})(?:_(\d{2}))?(AM|PM)\.pdf$/.exec(url);
  if (!m) return null;
  let h = Number(m[2]) % 12;
  if (m[4] === 'PM') h += 12;
  return `${m[1]} ${String(h).padStart(2, '0')}:${m[3] ?? '00'}`;
}
export function latestReportUrl(html) {
  const urls = [...new Set(html.match(/https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_[\w-]+\.pdf/g) ?? [])];
  return urls.filter(reportTime).sort((a, b) => reportTime(a).localeCompare(reportTime(b))).pop() ?? null;
}

const REPORT_STATUS = { Available: 'Healthy', Probable: 'Probable', Questionable: 'Questionable', Doubtful: 'Doubtful', Out: 'Out' };

// pages: [[{ s, x, y }]] text items per page (PDF coordinates: y grows upward).
// Returns [{ game_date, team, player, status, reason }]. Rows carry the last
// date/team seen above them, across pages too.
export function parseInjuryReport(pages) {
  const col = { date: 20, matchup: 195, team: 260, player: 420, status: 582, reason: 662 };
  const head = pages[0] ?? [];
  const hx = (s, after = 0) => head.find((i) => i.s === s && i.x >= after)?.x;
  if (hx('Player') != null) {
    col.matchup = hx('Matchup') - 5; col.team = hx('Team') - 5; col.player = hx('Player') - 5;
    col.status = hx('Current') - 5; col.reason = hx('Reason') - 5;
  }
  const which = (x) => (x >= col.reason ? 'reason' : x >= col.status ? 'status' : x >= col.player ? 'player'
    : x >= col.team ? 'team' : x >= col.matchup ? 'matchup' : x >= col.date + 70 ? 'time' : 'date');
  const lines = (items) => {
    const m = new Map();
    for (const i of items) {
      const k = [...m.keys()].find((y) => Math.abs(y - i.y) <= 2) ?? i.y;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(i);
    }
    return [...m.entries()].map(([y, a]) => ({ y, s: a.sort((p, q) => p.x - q.x).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim() }))
      .sort((a, b) => b.y - a.y);
  };
  const rows = [];
  let team = null, date = null;
  for (const page of pages) {
    const body = page.filter((i) => i.s.trim() && i.y > 60 && i.y < 525 && !(i.y > 470 && /^(Game|Date|Time|Matchup|Team|Player|Name|Current|Status|Reason)$/.test(i.s)));
    const by = { date: [], team: [], player: [], status: [], reason: [] };
    for (const i of body) { const c = which(i.x); if (by[c]) by[c].push(i); }
    const P = lines(by.player), S = lines(by.status), T = lines(by.team), D = lines(by.date), Rz = lines(by.reason);
    const anchors = P.map((p) => ({ ...p, reason: [] }));
    for (const r of Rz) {
      if (/NOT YET SUBMITTED/i.test(r.s)) continue;
      let best = null;
      for (const a of anchors) if (!best || Math.abs(a.y - r.y) < Math.abs(best.y - r.y)) best = a;
      if (best && Math.abs(best.y - r.y) <= 16) best.reason.push(r);
    }
    for (const a of anchors) {
      const t = T.filter((l) => l.y >= a.y - 2).pop(); if (t) team = t.s;
      const d = D.filter((l) => l.y >= a.y - 2).pop(); if (d && /^\d\d\/\d\d\/\d{4}$/.test(d.s)) date = d.s;
      if (/NOT YET SUBMITTED/i.test(a.s)) continue;
      const st = S.find((l) => Math.abs(l.y - a.y) <= 3)?.s;
      if (!st || !REPORT_STATUS[st] || !team || !date) continue;
      const [mm, dd, yyyy] = date.split('/');
      rows.push({
        game_date: `${yyyy}-${mm}-${dd}`, team, player: flipName(a.s), status: REPORT_STATUS[st],
        reason: a.reason.sort((p, q) => q.y - p.y).map((r) => r.s).join(' ').replace(/ - /, ' - ').slice(0, 200) || null,
      });
    }
  }
  return rows;
}

// ---------- ESPN injuries ----------
// One entry from site.api.espn.com/.../injuries -> status fields.
export function espnStatus(e) {
  const fant = e.details?.fantasyStatus?.abbreviation ?? e.details?.fantasyStatus?.description;
  const ret = e.details?.returnDate ? String(e.details.returnDate).slice(0, 10) : null;
  if (fant === 'OFS') return { status: 'Out', return_date: null };
  if (e.status === 'Out' || e.status === 'Suspension') return { status: 'Out', return_date: ret };
  if (e.status === 'Day-To-Day') return { status: 'Questionable', return_date: null };
  return null;
}
export function espnAthleteId(e) {
  const href = e.athlete?.links?.find((l) => /\/id\/\d+/.test(l.href ?? ''))?.href;
  return href ? Number(/\/id\/(\d+)/.exec(href)[1]) : null;
}

// ---------- resolver ----------
// reports: active reports for one player ({ kind, source, tier, status,
// return_date, game_only, cap, url, reported_at }). Returns the status to
// publish, or null for healthy with nothing on file.
export function resolveStatus(reports, today) {
  const live = reports.filter((r) => r.status && !(r.status === 'Out' && r.return_date && r.return_date <= today));
  if (!live.length) return null;
  const t = (r) => +new Date(r.reported_at);
  const newest = (a) => a.reduce((b, r) => (!b || t(r) > t(b) || (t(r) === t(b) && r.tier < b.tier) ? r : b), null);
  const top = live.filter((r) => r.tier <= 2);
  const win = newest(top.length ? top : live);
  // return_confirmed: the date was stated by the source (not an ESPN estimate,
  // a one-game official "Out", or a timeframe we turned into a date).
  const confirmed = (r) => !!(r.return_date && r.return_confirmed && !r.game_only);
  const out = { status: win.status, return_date: win.return_date ?? null, return_confirmed: confirmed(win), cap: win.cap ?? null, source: win.source, tier: win.tier, url: win.url ?? null, reported_at: win.reported_at };
  // An official (or tonight-only) "Out" covers one game; keep a longer
  // absence another source has on file (higher tiers first).
  if (win.status === 'Out' && win.game_only) {
    const longer = live.filter((r) => r !== win && r.status === 'Out' && !r.game_only && (r.return_date == null || r.return_date > win.return_date));
    const b = newest(longer.filter((r) => r.tier <= 2)) ?? newest(longer);
    if (b) { out.return_date = b.return_date; out.return_confirmed = confirmed(b); }
  }
  return out.status === 'Healthy' ? { ...out, return_date: null, return_confirmed: false, cap: null } : out;
}

// ---------- paste parser ----------
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2, few: 3, several: 3 };
const N = '(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|couple|few|several)';
const num = (s) => (s == null ? null : /^\d+$/.test(s) ? Number(s) : WORDS[s] ?? null);
const UNIT = { day: 1, week: 7, month: 30 };

const RX = {
  season: /\b(out for the (rest of the |remainder of the )?season|season[- ]ending|miss the (rest|remainder) of the (regular )?season|out for the year)\b/,
  indef: /\b(out indefinitely|sidelined indefinitely|indefinitely)\b/,
  dur: new RegExp(`\\b(?:miss|out|sidelined|shelved|sideline|return|back)\\b[^.;]{0,25}?\\b${N}(?:\\s*(?:to|-|or)\\s*${N})?(?:\\s+|-)(?:more\\s+)?(day|week|month|game)s?\\b`),
  reeval: new RegExp(`\\bre-?evaluated in(?: about| roughly| approximately)? ${N}(?:\\s*(?:to|-|or)\\s*${N})?(?:\\s+|-)(day|week|month)s?\\b`),
  rest: /\b(will rest|resting|rest day|load management|\(rest\))\b/,
  out: /\b(ruled out|won't play|will not play|not playing|will miss|out tonight|is out|are out|remains out|will sit|sit out|won't suit up|out (sunday|monday|tuesday|wednesday|thursday|friday|saturday)|has been downgraded to out|downgraded to out|not expected to play|won't return)\b/,
  doubtful: /\bdoubtful\b/,
  questionable: /\b(questionable|game[- ]time decision|gtd)\b/,
  probable: /\bprobable\b/,
  minutes: /\b(minutes? restriction|minutes? limit|limited minutes|minutes cap|(\d{1,2})[- ]minute (limit|cap|restriction))\b/,
  healthy: /\b(available|cleared|will play|will return|returns? tonight|set to return|expected to play|is active|in the lineup|make (his|her) (season )?debut|will suit up|upgraded to available|good to go)\b/,
  bench: /\b(come off the bench|coming off the bench|comes off the bench|move(?:d|s)? to the bench|bench role|out of the starting lineup|removed from the starting lineup|moved to a reserve role)\b/,
  starting: /\b(will start|to start|starting lineup|start tonight|enter(s|ing)? the starting|get(s)? the start|draw(s)? the start|make (his|her) first start|will be starting|replace\w* \w+ in the starting)\b/,
  min_up: /\b(more minutes|increased (role|minutes)|expanded role|bigger role|uptick in minutes|minutes (will|to|should) (go up|increase))\b/,
  min_down: /\b(fewer minutes|reduced (role|minutes)|out of the rotation|decreased role|smaller role|minutes (will|to|should) (go down|decrease))\b/,
};

// One sentence -> { status, return_date | 'game', cap } or null.
export function statusFromText(s, today) {
  const t = s.toLowerCase().replace(/[’`]/g, "'");
  if (RX.season.test(t) || RX.indef.test(t)) return { status: 'Out', return_date: null };
  let m = RX.dur.exec(t) || RX.reeval.exec(t);
  if (m) {
    const n = Math.max(num(m[1]) ?? 0, num(m[2]) ?? 0);
    if (n && m[3] === 'game') return { status: 'Out', games: n };
    if (n) return { status: 'Out', return_date: addDays(today, n * UNIT[m[3]] + 1) };
  }
  if (RX.rest.test(t) && !/rest of/.test(t)) return { status: 'Rest' };
  if (RX.out.test(t)) return { status: 'Out', game_only: true };
  if (RX.doubtful.test(t)) return { status: 'Doubtful' };
  if (RX.questionable.test(t)) return { status: 'Questionable' };
  if (RX.probable.test(t)) return { status: 'Probable' };
  if ((m = RX.minutes.exec(t))) {
    const c = m[2] ?? /\b(?:around|about|under|roughly|limited to|capped at|max of|up to)?\s*(\d{1,2})\s*minutes\b/.exec(t)?.[1];
    return { status: 'Min restriction', cap: c ? Number(c) : null };
  }
  if (RX.healthy.test(t)) return { status: 'Healthy' };
  return null;
}
export function tagsFromText(s) {
  const t = s.toLowerCase().replace(/[’`]/g, "'");
  const tags = [];
  if (RX.bench.test(t)) tags.push('bench');
  else if (RX.starting.test(t)) tags.push('starting');
  if (RX.min_up.test(t)) tags.push('min_up');
  else if (RX.min_down.test(t)) tags.push('min_down');
  return tags;
}

export function handleFromText(text) {
  const u = /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/.exec(text);
  if (u) return { handle: u[1], url: `https://x.com/${u[1]}/status/${u[2]}` };
  const h = /\(@([A-Za-z0-9_]{1,15})\)/.exec(text) || /(?:^|\n)\s*@([A-Za-z0-9_]{1,15})\b/.exec(text) || /—\s*[^\n(]*\(?@([A-Za-z0-9_]{1,15})/.exec(text);
  // No post link: the first article link from a site we show (ESPN, The Athletic…).
  const a = (text.match(/https?:\/\/[^\s)\]>"']+/g) ?? []).map(safeUrl).find(Boolean) ?? null;
  return { handle: h ? h[1] : null, url: a };
}

const COMMON = new Set(['will', 'love', 'green', 'house', 'king', 'brown', 'white', 'black', 'young', 'little', 'hunter', 'price', 'temple', 'wells', 'holiday', 'smart', 'banks', 'payne', 'christmas', 'rose', 'bridges', 'mills', 'walker', 'porter', 'cook', 'sharpe', 'murray', 'gay', 'hill', 'ball', 'wood', 'blue']);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// text + active players [{ player_id, full_name, team_id }] -> candidates.
export function parsePaste(text, players, today) {
  const src = handleFromText(text);
  // Drop links and handles before reading names and statuses.
  const body = stripAccents(text).replace(/https?:\/\/\S+/g, ' ').replace(/@\w+/g, ' ').replace(/pic\.twitter\.com\/\S+/g, ' ');
  const lastCount = new Map();
  for (const p of players) { const l = normName(p.full_name).split(' ').slice(1).join(' '); lastCount.set(l, (lastCount.get(l) ?? 0) + 1); }
  const pats = players.map((p) => {
    const full = stripAccents(p.full_name).replace(/\s+(Jr\.?|Sr\.?|II|III|IV)$/i, '');
    const last = normName(p.full_name).split(' ').slice(1).join(' ');
    return {
      p,
      full: new RegExp(`(^|[^A-Za-z])${esc(full).replace(/\\\./g, '\\.?').replace(/'/g, "['’]?").replace(/ /g, '\\s+')}(?![A-Za-z])`, 'i'),
      last: last.length >= 4 && lastCount.get(last) === 1 && !COMMON.has(last)
        ? new RegExp(`(^|[^A-Za-z])${esc(stripAccents(full.split(' ').slice(1).join(' ')))}(?![A-Za-z])`) : null,
    };
  });
  const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z"(])|\n+/).map((s) => s.trim()).filter(Boolean);
  const found = new Map();   // player_id -> candidate
  let prev = [];
  for (const s of sentences) {
    let here = pats.filter((x) => x.full.test(s)).map((x) => ({ x, how: 'full' }));
    if (!here.length) here = pats.filter((x) => x.last && x.last.test(s)).map((x) => ({ x, how: 'last' }));
    const who = here.length ? here : prev;
    if (here.length) prev = here;
    const st = statusFromText(s, today), tags = tagsFromText(s);
    for (const { x, how } of who) {
      const c = found.get(x.p.player_id) ?? { player_id: x.p.player_id, name: x.p.full_name, team_id: x.p.team_id, match: how, status: null, return_date: null, games: null, game_only: false, cap: null, tags: [], evidence: [], item_kind: null, item_conf: null, headline: null };
      if (how === 'full') c.match = 'full';
      if (st && !c.status) Object.assign(c, { status: st.status, return_date: st.return_date ?? null, games: st.games ?? null, game_only: !!st.game_only, cap: st.cap ?? null });
      for (const g of tags) if (!c.tags.includes(g)) c.tags.push(g);
      // Trade talk, practice or injury wording -> a suggested news item (display only).
      const it = classifyItem(s);
      if (!c.item_kind && it.kind !== 'article') Object.assign(c, { item_kind: it.kind, item_conf: it.confidence, headline: s.slice(0, 300) });
      const ev = s.slice(0, 280);
      if ((st || tags.length || it.kind !== 'article') && c.evidence.length < 3 && !c.evidence.includes(ev)) c.evidence.push(ev);
      found.set(x.p.player_id, c);
    }
  }
  const useful = (c) => (c.status || c.tags.length || c.item_kind ? 1 : 0);
  const players_ = [...found.values()].sort((a, b) => useful(b) - useful(a) || (a.match === 'full' ? -1 : 1));
  return { handle: src.handle, url: src.url, players: players_ };
}
