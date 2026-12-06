// Admin news inbox: save confirmed paste cards, withdraw them. Writes
// core.status_reports + core.player_tags, then re-resolves statuses and
// re-ranks. Callers must already have checked getAdmin() + sameOrigin().
import { applyStatuses } from '../../ingest/injuries.mjs';
import { rankRun } from '../../ingest/rank.mjs';
import { STATUSES, etDate, addDays } from '../news.mjs';
import { TAGS } from '../ranking.mjs';
import { safeUrl } from '../links.mjs';

// News items a pasted post can carry (display only; box-score kinds come from ingest/signals.mjs).
const PASTE_KINDS = ['trade', 'injury', 'practice', 'lineup', 'article'];

const OPPOSITE = { starting: 'bench', bench: 'starting', min_up: 'min_down', min_down: 'min_up' };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function sourceTier(sql, handle) {
  if (!handle) return { label: null, tier: 3 };
  const [s] = await sql`select label, tier from core.news_sources where handle = ${handle.toLowerCase()}`;
  return s ?? { label: handle, tier: 3 };
}

// Clean one card from the browser; returns null if there is nothing to save.
export function cleanCard(c) {
  const player_id = Number(c?.player_id);
  if (!Number.isInteger(player_id) || player_id <= 0) throw new Error('Pick a player on every card.');
  const status = c.status ? String(c.status) : null;
  if (status && !STATUSES.includes(status)) throw new Error(`Unknown status “${status}”.`);
  const tags = [...new Set((Array.isArray(c.tags) ? c.tags : []).map(String))].filter((t) => Object.hasOwn(TAGS, t));
  // Optional news item: trade talk, practice note… shown on the site, never ranked.
  let item = null;
  if (c.item_kind) {
    if (!PASTE_KINDS.includes(c.item_kind)) throw new Error(`Unknown news type “${c.item_kind}”.`);
    const headline = String(c.headline ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!headline) throw new Error('Give the news item a headline.');
    item = { kind: c.item_kind, confidence: c.item_conf === 'rumor' ? 'rumor' : 'reported', headline };
  }
  if (!status && !tags.length && !item) return null;
  const return_date = c.return_date && ISO.test(c.return_date) ? c.return_date : null;
  const games = Number.isInteger(Number(c.games)) && Number(c.games) > 0 && Number(c.games) < 83 ? Number(c.games) : null;
  const cap = c.cap === '' || c.cap == null ? null : Math.round(Number(c.cap));
  if (cap != null && !(cap > 0 && cap < 48)) throw new Error('Minutes cap must be between 1 and 47.');
  // A typed date counts as confirmed only when the admin ticked that the
  // source stated it (a timeframe like "2-4 weeks" prefills an estimate).
  const return_confirmed = status === 'Out' && !!return_date && c.return_confirmed === true;
  return { player_id, status, return_date, return_confirmed, games, game_only: !!c.game_only && status === 'Out', cap: status === 'Min restriction' ? cap : null, tags, item };
}

export async function savePaste(sql, { cards, handle, tier, url, raw_text, by }) {
  const clean = cards.map(cleanCard).filter(Boolean);
  if (!clean.length) throw new Error('Nothing to save: every card has no status, no tags and no news item.');
  if (url && !safeUrl(url)) throw new Error('Use a link to an x.com post, ESPN, NBA.com, The Athletic or HoopsHype.');
  url = url ? safeUrl(url) : null;
  if (handle && !/^[A-Za-z0-9_]{1,15}$/.test(handle)) throw new Error('That handle doesn’t look right.');
  const src = await sourceTier(sql, handle);
  const t = [1, 2, 3].includes(Number(tier)) ? Number(tier) : src.tier;
  const source = handle ? `@${src.label ?? handle}` : 'Admin';
  const today = etDate();
  const ids = [], items = [];
  const t3 = t === 3;
  await sql.begin(async (tx) => {
    for (const c of clean) {
      // A card with only a news item: no status report, nothing re-ranked.
      if (!c.status && !c.tags.length) {
        items.push(await addItem(tx, c, null, { source, t, t3, url, raw_text, by }));
        continue;
      }
      const [p] = await tx`select team_id from core.players where player_id = ${c.player_id}`;
      if (!p) throw new Error(`Unknown player ${c.player_id}.`);
      const next = await tx`
        select game_date::text as d from core.games
        where status <> 3 and game_date >= ${today} and ${p.team_id} in (home_team_id, away_team_id)
        order by game_date limit 10`;
      let { return_date, game_only, return_confirmed } = c;
      let expires = null;
      if (c.status === 'Out') {
        // "Out N games" / "out tonight": back the day after the Nth team game.
        // A stated game count is confirmed when the schedule gives the date;
        // the no-schedule fallback (2 days a game) is only an estimate.
        const n = c.games ?? (game_only && !return_date ? 1 : null);
        if (n) { return_date = next[n - 1] ? addDays(next[n - 1].d, 1) : null; return_confirmed = !!return_date && !!c.games; }
        if (n && !return_date) { return_date = addDays(today, n * 2); return_confirmed = false; }
        expires = return_date ? tx`(${return_date}::date + time '06:00') at time zone 'America/New_York'` : null;
        game_only = !!game_only && n === 1;
      } else if (c.status === 'Min restriction') {
        expires = tx`now() + interval '14 days'`;
      } else if (c.status) {
        // Game-day statuses last through the team's next game.
        const d = next[0]?.d ?? addDays(today, 1);
        expires = tx`((${d}::date + 1) + time '06:00') at time zone 'America/New_York'`;
      }
      const [{ id }] = await tx`
        insert into core.status_reports (player_id, kind, source, tier, status, return_date, return_confirmed, game_only, cap, tags, url, raw_text, expires_at, created_by)
        values (${c.player_id}, 'paste', ${source}, ${t}, ${c.status}, ${c.status === 'Out' ? return_date : null}, ${c.status === 'Out' && !!return_date && !!return_confirmed && !game_only}, ${game_only}, ${c.cap},
                ${c.tags}, ${url ?? null}, ${String(raw_text ?? '').slice(0, 5000)}, ${expires}, ${by})
        returning id`;
      ids.push(Number(id));
      for (const tag of c.tags) {
        await tx`delete from core.player_tags where player_id = ${c.player_id} and tag = ${OPPOSITE[tag]}`;
        await tx`insert into core.player_tags (player_id, tag, source, report_id) values (${c.player_id}, ${tag}, ${source}, ${id})`;
      }
      if (c.item) items.push(await addItem(tx, c, id, { source, t, t3, url, raw_text, by }));
    }
  });
  if (!ids.length) return { saved: ids, items };
  return { saved: ids, items, apply: await applyStatuses(sql), rank: await rankRun(sql, { kind: 'news' }) };
}

async function addItem(tx, c, report_id, { source, t, t3, url, raw_text, by }) {
  const [p] = await tx`select 1 from core.players where player_id = ${c.player_id}`;
  if (!p) throw new Error(`Unknown player ${c.player_id}.`);
  const [{ id }] = await tx`
    insert into core.news_items (player_id, kind, confidence, source, tier, headline, url, origin, report_id, raw_text, created_by)
    values (${c.player_id}, ${c.item.kind}, ${t3 ? 'rumor' : c.item.confidence}, ${source}, ${t}, ${c.item.headline}, ${url}, 'paste', ${report_id},
            ${String(raw_text ?? '').slice(0, 5000)}, ${by})
    returning id`;
  return Number(id);
}

export async function withdrawItem(sql, id) {
  const [r] = await sql`update core.news_items set withdrawn = true where id = ${id} and origin = 'paste' and not withdrawn returning id`;
  if (!r) throw new Error('That item was already withdrawn or does not exist.');
  return { withdrawn_item: Number(id) };
}

export function recentItems(sql) {
  return sql`
    select i.id, i.player_id, p.full_name, i.kind, i.confidence, i.source, i.tier, i.headline, i.url, i.reported_at, i.withdrawn, i.report_id
    from core.news_items i join core.players p using (player_id)
    where i.origin = 'paste' order by i.reported_at desc, i.id desc limit 30`;
}

export async function withdrawPaste(sql, id) {
  const [r] = await sql`update core.status_reports set withdrawn = true where id = ${id} and kind = 'paste' and not withdrawn returning id`;
  if (!r) throw new Error('That post was already withdrawn or does not exist.');
  await sql`delete from core.player_tags where report_id = ${id}`;
  await sql`update core.news_items set withdrawn = true where report_id = ${id}`;
  return { withdrawn: Number(id), apply: await applyStatuses(sql), rank: await rankRun(sql, { kind: 'news' }) };
}

export function recentPastes(sql) {
  return sql`
    select r.id, r.player_id, p.full_name, r.source, r.tier, r.status, r.return_date::text as return_date, r.return_confirmed, r.cap, r.tags,
           r.url, r.reported_at, r.expires_at, r.withdrawn, r.created_by
    from core.status_reports r join core.players p using (player_id)
    where r.kind = 'paste' order by r.reported_at desc, r.id desc limit 30`;
}
