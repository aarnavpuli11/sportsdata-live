// News items: trade talk, early injury signals, practice and lineup notes and
// box-score signals, shown on the site with a confidence label and a source
// link. Display only: they never change a player's status or the ranking
// (that stays with core.status_reports and the resolver in lib/news.mjs).
// Pure functions here; ingest/news-feed.mjs, ingest/signals.mjs and the admin
// inbox (lib/server/news.mjs) write core.news_items.
import { safeUrl, gameUrl } from './links.mjs';

export const ITEM_KIND = {
  trade: 'Trade talk',
  injury: 'Injury',
  practice: 'Practice',
  lineup: 'Lineup',
  minutes: 'Minutes',
  dnp: 'Did not play',
  article: 'Story',
};
// How sure the item is, strongest first. "official" is reserved for the NBA
// injury report (kept in status_reports); items are reported, rumor or signal.
export const CONFIDENCE = {
  official: { label: 'Official', tip: 'The NBA’s official injury report.' },
  reported: { label: 'Reported', tip: 'Reported by ESPN or a tracked Tier 1–2 reporter. Not yet official.' },
  rumor: { label: 'Rumor', tip: 'Unconfirmed: trade talk, “per sources”, or an aggregator account.' },
  signal: { label: 'Box-score signal', tip: 'Worked out from box scores (minutes, starts, DNPs). A hint, not a report.' },
};
export const KINDS = Object.keys(ITEM_KIND);
export const CONFIDENCES = Object.keys(CONFIDENCE);

const RX = {
  trade: /\b(trade[sd]?|trading|acquir(e|es|ed|ing)|swap|trade deadline|sign-and-trade|on the (trade )?block|shopping|trade market|trade talks?|trade request|buyout|waive[sd]?)\b/,
  practice: /\b(practiced?|practices|practicing|shootaround|went through|participated|did not practice|sat out practice|full practice|limited practice|ramp(s|ed|ing)? up|on-court work|scrimmag(e|ed|ing)|individual work|contact work)\b/,
  injury: /\b(injur(y|ies|ed)|sprain(ed)?|strain(ed)?|soreness|sore|ruled out|day-to-day|mri|surgery|fracture[sd]?|torn|tear|concussion|illness|re-evaluated|sidelined|out indefinitely|miss(es|ed)? (the )?(next|rest|remainder)|rehab)\b/,
  lineup: /\b(starting lineup|start(s|ed)? (at|in place)|will start|to start|move[sd]? (in)?to the bench|off the bench|bench role|rotation|minutes (restriction|limit|increase|bump)|bigger role|reduced role)\b/,
  // Speculative wording: trade talk with any of these is a rumor.
  spec: /\b(rumou?rs?|interest(ed)? in|explor(e|es|ed|ing)|monitor(s|ed|ing)?|could|might|potential(ly)?|linked to|weighing|considering|listening|eyeing|target(s|ed|ing)?|in the mix|have discussed|discussions|talks|engaged|if the price|open to)\b/,
  // Any item worded like this stays a rumor.
  unconfirmed: /\b(rumou?rs?|unconfirmed|speculat(e|ion|ive)|could|might)\b/,
};

// Headline / sentence -> { kind, confidence }. tier: the source's tier when
// known (pasted posts); Tier 3 is always a rumor.
export function classifyItem(text, tier = null) {
  const t = String(text ?? '').toLowerCase().replace(/[’`]/g, "'");
  const kind = RX.trade.test(t) ? 'trade' : RX.practice.test(t) ? 'practice' : RX.injury.test(t) ? 'injury' : RX.lineup.test(t) ? 'lineup' : 'article';
  let confidence = (kind === 'trade' ? RX.spec : RX.unconfirmed).test(t) ? 'rumor' : 'reported';
  if (tier === 3) confidence = 'rumor';
  return { kind, confidence };
}

const SKIP_TYPES = new Set(['Preview', 'Recap', 'Media', 'Video', 'Podcast', 'dStory']);
const ROUNDUP = /\b(fantasy|bets?|betting|picks|odds|dfs|power rankings|mailbag|takeaways)\b/i;

// ESPN's public NBA news feed (site.api.espn.com/.../nba/news) -> rows for
// core.news_items. players: Map ESPN athlete id -> player_id; teams: Map ESPN
// team id -> team_id. One row per player an article is about; team-only rows
// for trade stories that name no player we know.
// The feed is undocumented and can change shape: anything unexpected (a
// missing list, an odd field, a bad date) drops that article only, never the
// batch, and a story listed twice gives one row (Postgres refuses a batch
// that upserts the same key twice).
const list = (v) => (Array.isArray(v) ? v : []);
const when = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);
export function espnItems(feed, players, teams) {
  const rows = new Map();
  for (const a of list(feed?.articles)) {
    try {
      if (!a || !['string', 'number'].includes(typeof a.id) || typeof a.headline !== 'string' || !a.headline.trim() || SKIP_TYPES.has(a.type)) continue;
      const reported_at = when(a.published) ?? when(a.lastModified);
      if (!reported_at) continue;
      const cats = list(a.categories).filter((c) => c && typeof c === 'object');
      const pids = [...new Set(cats.filter((c) => c.type === 'athlete').map((c) => players.get(Number(c.athleteId ?? c.athlete?.id))).filter(Boolean))];
      const tids = [...new Set(cats.filter((c) => c.type === 'team').map((c) => teams.get(Number(c.teamId ?? c.team?.id))).filter(Boolean))];
      const desc = typeof a.description === 'string' ? a.description : '';
      const { kind, confidence } = classifyItem(`${a.headline}. ${desc}`);
      // Roundups (fantasy tips, power rankings) and plain stories about many
      // players are noise on a player's wire.
      if (pids.length > 3 || (ROUNDUP.test(a.headline) && kind === 'article')) continue;
      if (kind === 'article' && pids.length !== 1) continue;
      const href = a.links?.web?.href;
      const base = {
        kind, confidence, source: 'ESPN', tier: null,
        headline: a.headline.slice(0, 300),
        url: typeof href === 'string' ? safeUrl(href) : null,
        origin: 'espn',
        reported_at,
      };
      const add = (r) => rows.set(r.ext_id, r);
      if (pids.length) for (const p of pids) add({ ...base, player_id: p, team_id: null, ext_id: `espn:${a.id}:p${p}` });
      else if (kind === 'trade' && tids.length && tids.length <= 2) for (const t of tids) add({ ...base, player_id: null, team_id: t, ext_id: `espn:${a.id}:t${t}` });
    } catch { /* one malformed article: skip it */ }
  }
  return [...rows.values()];
}

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const r0 = (n) => Math.round(n);

// One player's recent box-score lines, newest first:
//   [{ game_id, game_date, at, opp, played, dnp_reason, starter, minutes }]
// -> signal rows for the lines dated `since` or later. Needs at least 4 of the
// player's earlier games to compare against, and a real role (20+ minutes a
// game) for minutes and DNP signals, so garbage-time players stay quiet.
export function signalsFor(player_id, lines, since) {
  const out = [];
  lines.forEach((g, i) => {
    if (g.game_date < since) return;
    const prev = lines.slice(i + 1).filter((x) => x.played).slice(0, 5);
    if (prev.length < 4) return;
    const avgMin = mean(prev.map((x) => Number(x.minutes) || 0));
    const vs = g.opp ? ` vs ${g.opp}` : '';
    const row = (kind, headline) => out.push({
      player_id, team_id: null, kind, confidence: 'signal', source: 'Box score', tier: null,
      headline, url: gameUrl(g.game_id), origin: 'boxscore', ext_id: `box:${g.game_id}:${player_id}:${kind}`,
      reported_at: g.at ?? `${g.game_date}T23:00:00-05:00`,
    });
    if (!g.played) {
      if (/COACH/i.test(g.dnp_reason ?? '') && avgMin >= 20) row('dnp', `Did not play (coach’s decision)${vs}, after averaging ${r0(avgMin)} min over his last ${prev.length} games`);
      return;
    }
    const m = Number(g.minutes) || 0;
    if (avgMin >= 20 && m <= avgMin * 0.6 && avgMin - m >= 8) row('minutes', `Played ${r0(m)} min${vs}, down from ${r0(avgMin)} a game over his last ${prev.length}`);
    if (g.starter === true && prev.every((x) => x.starter === false)) row('lineup', `Started${vs} after coming off the bench in his last ${prev.length} games`);
    if (g.starter === false && prev.every((x) => x.starter === true)) row('lineup', `Came off the bench${vs} after starting his last ${prev.length} games`);
  });
  return out;
}
