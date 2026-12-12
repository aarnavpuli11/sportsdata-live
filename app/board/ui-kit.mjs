// Shared building blocks for the browser app (app/board/ui.mjs): escaping,
// number and date formatting, source links and confidence chips, hover tips,
// headshots, team logos and schedule bits. Pure functions only: nothing here
// reads the page's state (board, rankings, scoring profile, filters), so any
// page module can import them.
import { localStamp, localShort, localGameWhen } from '../../lib/et.mjs';
import { safeUrl } from '../../lib/links.mjs';
import { CONFIDENCE } from '../../lib/news-items.mjs';

export const $ = (s) => document.querySelector(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// fmt: exact points (single games, per-stat values). f1: every FP/G, value
// and per-game average on every page, so Rankings, Compare, cards and the
// drawer print the same figure. r1/d1 make "vs season" differences add up
// from the figures shown, not from unrounded values.
export const fmt = (n) => (Number.isFinite(n) ? +n.toFixed(2) : 0);
export const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–');
export const r1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : 0);
export const d1 = (a, b) => { const d = r1(r1(a) - r1(b)); return `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}`; };
// Signed benchmark delta cell text: "+3.2" / "−1.0", rounded like every FP/G.
export const sd = (d) => { const v = r1(d); return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`; };
export const avg = (a, f) => (a.length ? a.reduce((x, g) => x + f(g), 0) / a.length : 0);
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dlabel = (iso) => { const d = new Date(iso + 'T12:00:00Z'); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
// "Dec 7 – 13", or "Nov 30 – Dec 6" across a month.
export const wkLabel = (wk) => { const a = dlabel(wk.start), b = dlabel(wk.end); return a.split(' ')[0] === b.split(' ')[0] ? `${a} – ${b.split(' ')[1]}` : `${a} – ${b}`; };
export const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// Times of day print in the visitor's own zone, labelled: "Dec 6, 2:02 AM MST".
export const etTime = (ts) => localStamp(ts);
// Today: "2:00 AM MST"; earlier: "Dec 5".
export const etShort = (ts) => localShort(ts);
export const gameWhen = (g) => localGameWhen(g);
export const store = {
  get(k) { try { const v = localStorage.getItem(k) ?? localStorage.getItem(k.replace(/^sl-/, 'fhl-')); return JSON.parse(v); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } },
};

// ---------- sources and links ----------
// Links we show: the allowlist in lib/links.mjs (x.com posts, NBA report PDFs,
// ESPN, nba.com, The Athletic, HoopsHype). Anything else is dropped.
// No link on file: send ESPN to its injuries page and a tracked reporter
// ("@handle") to their X profile, so every source opens somewhere real.
export const ESPN_INJ = 'https://www.espn.com/nba/injuries';
export const srcHref = (source, url) => safeUrl(url) ?? (source === 'ESPN' ? ESPN_INJ : /^@[A-Za-z0-9_]{1,15}$/.test(source ?? '') ? `https://x.com/${source.slice(1)}` : null);
export const TIER = ['Official', 'Tier 1', 'Tier 2', 'Tier 3'];
export const ext = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${label} (opens in a new tab)">${label}<span aria-hidden="true"> ↗</span></a>`;
export const srcLine = (source, tier, url, at, short) => {
  if (!source) return '';
  const u = srcHref(source, url), name = esc(source);
  return `<small class="src">${u ? ext(u, name) : name}${source === 'ESPN' || (tier === 0 && /NBA/.test(source)) ? '' : ` · ${TIER[tier] ?? ''}`}${at ? ' · ' + (short ? etShort(at) : etTime(at)) : ''}</small>`;
};
// ---------- confidence labels and news items ----------
// Every claim on the site carries one label (wording in lib/news-items.mjs):
// Official = the NBA injury report; Reported = ESPN or a Tier 1-2 reporter;
// Rumor = trade talk, "per sources", Tier 3 accounts; Box-score signal.
export const confOf = (source, tier) => (source === 'ESPN' ? 'reported' : tier === 0 ? 'official' : tier === 3 ? 'rumor' : 'reported');
export const confChip = (c) => (CONFIDENCE[c] ? `<span class="cf ${c}" data-tip="${esc(CONFIDENCE[c].tip)}">${esc(CONFIDENCE[c].label)}</span>` : '');
// The headline links to its source when the link is one we show; otherwise
// plain text, marked so nobody hunts for a link that isn't there.
export const headLink = (i) => {
  const u = safeUrl(i.url);
  return u ? ext(u, esc(i.headline)) : `${esc(i.headline)}<span class="mute nolink"> · no link on file</span>`;
};
// Source line for an item: the source (linked when we can), its tier, the time.
export const itemSrc = (i, short) => {
  const u = srcHref(i.source, i.url), name = esc(i.source);
  return `<small class="src">${u ? ext(u, name) : name}${i.tier ? ` · ${TIER[i.tier]}` : ''}${i.at ? ' · ' + (short ? etShort(i.at) : etTime(i.at)) : ''}</small>`;
};

// ---------- hover tips ----------
// ` data-tip="…"` with escaped text (the page's tip() looks up its TIPS).
export const tipText = (t) => ` data-tip="${esc(t)}"`;
// Stat abbreviations shown as labels and column heads, explained on hover.
export const ABBR = {
  GP: 'Games played.', MIN: 'Minutes per game.', MPG: 'Minutes per game.', PTS: 'Points per game.', PPG: 'Points per game.', REB: 'Rebounds per game.', RPG: 'Rebounds per game.',
  AST: 'Assists per game.', APG: 'Assists per game.', STL: 'Steals per game.', SPG: 'Steals per game.', BLK: 'Blocks per game.', BPG: 'Blocks per game.', TOV: 'Turnovers per game.',
  '3PM': '3-pointers made per game.', 'FG%': 'Field-goal percentage: made ÷ attempted.', '3P%': '3-point percentage: made ÷ attempted.', 'FT%': 'Free-throw percentage: made ÷ attempted.',
  'TS%': 'True shooting %: PTS ÷ (2 × (FGA + 0.44 × FTA)). Counts 3s and free throws, unlike FG%.', 'eFG%': 'Effective field goal %: (FGM + 0.5 × 3PM) ÷ FGA. A made 3 counts as 1.5 makes.',
  '3PA rate': 'Share of his field-goal attempts that are 3-pointers.', 'FP/G': 'Fantasy points per game with your scoring.', FP: 'Fantasy points in that game with your scoring.',
  FG: 'Field goals made-attempted.', '3P': '3-pointers made-attempted.', FT: 'Free throws made-attempted.', Pos: 'Primary position: G (guard), F (forward) or C (center).',
};
export const abbr = (l) => (ABBR[l] ? tipText(ABBR[l]) : '');
// The same, for one game (game logs).
export const abbrG = (l) => (ABBR[l] ? tipText(ABBR[l].replace(' per game', ' in the game')) : '');

// ---------- headshots and logos ----------
export const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('');
// Real NBA headshot, hot-linked from the NBA CDN "latest" address: the NBA
// replaces the photo there when it publishes a new one, and browsers re-check
// it every 12 hours, so the site always shows the current headshot. Never
// copied or re-hosted. If it fails to load, the initials tile underneath shows.
// Set false to drop every NBA photo on the site.
export const HEADSHOTS = true;
export const shot = (p, big) => `https://cdn.nba.com/headshots/nba/latest/${big ? '1040x760' : '260x190'}/${encodeURIComponent(p.id)}.png`;
// Both sizes the NBA publishes; the browser fetches the large one only where
// the photo is shown big (hero, Compare, drawer) or on high-density screens.
export const shotSet = (p) => `srcset="${shot(p)} 260w, ${shot(p, true)} 1040w"`;
// The large portrait in a card (Compare hero, podiums, spotlight, watchlist):
// its holder gets "ok" once it loads, which hides the initials under it; a
// missing photo (no NBA id, the NBA's silhouette, a failed load) keeps them.
export const bigShot = (p) => (HEADSHOTS && p?.id && p.photo !== false ? `<img src="${shot(p, true)}" alt="" decoding="async" referrerpolicy="no-referrer" onload="this.parentNode.classList.add('ok')" onerror="this.remove()">` : '');
// Players the NBA has no photo for (its grey silhouette, flagged by the
// nightly photo check: p.photo === false) keep the plain initials tile.
export function avatar(p, s = 84) {
  const f = `<span class="ini" style="font-size:${Math.round(s * 0.36)}px">${esc(initials(p.name))}</span>`;
  return `<span class="avw" style="width:${s}px;height:${s}px">${f}${HEADSHOTS && p.photo !== false ? `<img src="${shot(p)}" ${shotSet(p)} sizes="${Math.round(s * 1.37)}px" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="this.parentNode.classList.add('ok')" onerror="this.remove()">` : ''}</span>`;
}
// Official team logos, hot-linked from the NBA CDN like the headshots (never
// copied); a missing logo just leaves its slot blank. Set false to drop them.
export const LOGOS = true;
export const logo = (id, s = 20) => `<span class="tlogo" style="width:${s}px;height:${s}px">${LOGOS && id ? `<img src="/team-marks/${encodeURIComponent(id)}.svg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>`;
export const teamName = (t) => `<span class="tn"><span class="tc">${esc(t.city)}</span> ${esc(t.nick)}</span>`;

// ---------- games ----------
// Live = the NBA marks the game in progress (status 2, refreshed by the live
// job every 15–30 minutes on game nights). No guessing from tip-off times:
// a game that tipped off may be over already.
export const isLive = (g) => g.status === 2;
// Countdown to tip-off, filled in by tick(): "in 2h 14m", then "live".
export const cdSpan = (g) => (g?.start ? `<span class="cd" data-cd="${esc(g.start)}"></span>` : '');
export const b2bTag = (g) => (g.b2b ? `<em class="b2b${g.b2b === 2 ? ' b2' : ''}">B2B</em>` : '');
