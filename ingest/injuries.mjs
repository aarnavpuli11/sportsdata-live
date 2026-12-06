// Injury poll: the official NBA injury report (PDF, every 15 minutes) and
// ESPN's public injuries feed -> core.status_reports, then the resolver
// (lib/news.mjs) -> core.player_status. Re-ranks when any status changed.
//   node ingest/injuries.mjs [--no-rank] [--no-official] [--no-espn]
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { connect, track } from './lib/db.mjs';
import { rankRun } from './rank.mjs';
import { OFFICIAL, etDate, normName, playerIndex, latestReportUrl, reportTime, parseInjuryReport, espnStatus, espnAthleteId, resolveStatus } from '../lib/news.mjs';

// The NBA keeps one index page per season; both of these list the current PDFs.
export const REPORT_INDEXES = ['https://official.nba.com/nba-injury-report-2026-27-season/', 'https://official.nba.com/nba-injury-report-2025-26-season/'];
export const ESPN_INJURIES = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Referer: 'https://official.nba.com/',
};
// 6 AM Eastern on the morning after date d: when a game-day report stops counting.
const morningAfter = (sql, d) => sql`((${d}::date + 1) + time '06:00') at time zone 'America/New_York'`;

async function get(url, as) {
  const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return as === 'json' ? r.json() : as === 'bytes' ? new Uint8Array(await r.arrayBuffer()) : r.text();
}

export async function pdfPages(bytes) {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const c = await (await pdf.getPage(i)).getTextContent();
    pages.push(c.items.filter((t) => t.str?.trim()).map((t) => ({ s: t.str.trim(), x: Math.round(t.transform[4]), y: Math.round(t.transform[5]) })));
  }
  return pages;
}

async function lookups(sql) {
  const players = await sql`select player_id, full_name, team_id, espn_id from core.players where is_active`;
  const teams = await sql`select team_id, tricode, city, name, espn_id from core.teams`;
  const teamByName = new Map(teams.map((t) => [normName(`${t.city} ${t.name}`), t]));
  return { players, ix: playerIndex(players), teamByName };
}

// Read one official report (bytes or pages) into status_reports. The newest
// report replaces the previous one's rows.
export async function loadOfficialReport(sql, url, pages) {
  const at = reportTime(url);
  const rows = parseInjuryReport(pages);
  if (!rows.length) return { url, rows: 0, skipped: 'no rows read' };
  const { ix, teamByName } = await lookups(sql);
  const out = [], unmatched = [], teams = new Set();
  for (const r of rows) {
    const team = teamByName.get(normName(r.team));
    const p = ix.match(r.player, team?.team_id);
    if (!p) { unmatched.push(`${r.player} (${r.team})`); continue; }
    if (team) teams.add(team.team_id);
    out.push({ ...r, player_id: p.player_id });
  }
  await sql.begin(async (tx) => {
    const [{ published }] = await tx`select (${at}::timestamp at time zone 'America/New_York') as published`;
    await tx`delete from core.status_reports where kind = 'nba_report'`;
    for (const r of out) {
      const out_ = r.status === 'Out';
      await tx`
        insert into core.status_reports (player_id, kind, source, tier, status, return_date, game_only, reason, url, reported_at, expires_at)
        values (${r.player_id}, 'nba_report', ${OFFICIAL}, 0, ${r.status}, ${out_ ? tx`${r.game_date}::date + 1` : null},
                ${out_}, ${r.reason}, ${url}, ${published}, ${morningAfter(tx, r.game_date)})`;
    }
    await tx`
      insert into core.injury_reports (url, published_at, teams, players, unmatched)
      values (${url}, ${published}, ${[...teams]}, ${out.length}, ${tx.json(unmatched)})
      on conflict (url) do update set fetched_at = now(), teams = excluded.teams, players = excluded.players, unmatched = excluded.unmatched`;
    // A newer official "available" (listed Available, or not listed for a
    // team that filed a report) retires older pasted absences. Minutes caps
    // stay: restricted players are usually listed Available.
    const listed = out.map((r) => r.player_id);
    const healthy = out.filter((r) => r.status === 'Healthy').map((r) => r.player_id);
    await tx`
      update core.status_reports s set expires_at = now()
      from core.players p
      where s.player_id = p.player_id and s.kind = 'paste' and not s.withdrawn
        and s.status is not null and s.status not in ('Healthy', 'Min restriction')
        and s.reported_at < ${published} and (s.expires_at is null or s.expires_at > now())
        and (p.player_id in ${tx(healthy.length ? healthy : [-1])}
             or (p.team_id in ${tx(teams.size ? [...teams] : [-1])} and p.player_id not in ${tx(listed.length ? listed : [-1])}))`;
  });
  return { url, rows: out.length, unmatched };
}

export async function pollOfficial(sql) {
  let url = null;
  for (const page of REPORT_INDEXES) {
    try { url = latestReportUrl(await get(page)); } catch { /* try the next page */ }
    if (url) break;
  }
  if (!url) return { skipped: 'no report link found' };
  const [seen] = await sql`select 1 from core.injury_reports where url = ${url}`;
  if (seen) return { url, skipped: 'already read' };
  return loadOfficialReport(sql, url, await pdfPages(await get(url, 'bytes')));
}

export async function loadEspn(sql, json) {
  const { players, ix, teamByName } = await lookups(sql);
  const byEspn = new Map(players.filter((p) => p.espn_id).map((p) => [Number(p.espn_id), p]));
  const out = [], unmatched = [], newIds = [];
  for (const t of json.injuries ?? []) {
    const team = teamByName.get(normName(t.displayName));
    for (const e of t.injuries ?? []) {
      const st = espnStatus(e);
      if (!st) continue;
      const eid = espnAthleteId(e);
      let p = eid && byEspn.get(eid);
      if (!p) {
        p = ix.match(e.athlete?.displayName ?? '', team?.team_id);
        if (p && eid && !p.espn_id && !byEspn.has(eid)) { newIds.push({ player_id: p.player_id, espn_id: eid }); byEspn.set(eid, p); }
      }
      if (!p) { unmatched.push(`${e.athlete?.displayName} (${t.displayName})`); continue; }
      out.push({ player_id: p.player_id, ...st, reported_at: e.date ? new Date(e.date) : new Date() });
    }
  }
  await sql.begin(async (tx) => {
    for (const n of newIds) await tx`update core.players set espn_id = ${n.espn_id} where player_id = ${n.player_id} and espn_id is null`;
    await tx`delete from core.status_reports where kind = 'espn'`;
    if (out.length) {
      const rows = out.map((r) => ({ player_id: r.player_id, kind: 'espn', source: 'ESPN', tier: 3, status: r.status, return_date: r.return_date, reported_at: r.reported_at }));
      await tx`insert into core.status_reports ${tx(rows)}`;
    }
  });
  return { rows: out.length, unmatched, new_ids: newIds.length };
}

export async function pollEspn(sql) {
  return loadEspn(sql, await get(ESPN_INJURIES, 'json'));
}

// Active reports -> core.player_status. Returns the players whose status changed.
export async function applyStatuses(sql, { now = new Date() } = {}) {
  const today = etDate(now);
  const reports = await sql`
    select player_id, kind, source, tier, status, return_date::text as return_date, return_confirmed, game_only, cap, url, reported_at
    from core.status_reports
    where not withdrawn and status is not null and (expires_at is null or expires_at > ${now})`;
  // Latest official report still in force: players on teams that filed it but
  // are not listed count as available.
  const [rep] = await sql`
    select url, published_at, teams from core.injury_reports
    where ${now} < (((published_at at time zone 'America/New_York')::date + 1) + time '06:00') at time zone 'America/New_York'
    order by published_at desc limit 1`;
  const by = new Map();
  for (const r of reports) { if (!by.has(r.player_id)) by.set(r.player_id, []); by.get(r.player_id).push(r); }
  if (rep?.teams?.length) {
    const onTeams = await sql`select player_id from core.players where is_active and team_id in ${sql(rep.teams)}`;
    for (const { player_id } of onTeams) {
      const a = by.get(player_id) ?? [];
      if (!a.some((r) => r.kind === 'nba_report')) by.set(player_id, [...a, { kind: 'nba_report', source: OFFICIAL, tier: 0, status: 'Healthy', url: rep.url, reported_at: rep.published_at }]);
    }
  }
  const want = new Map();
  for (const [pid, a] of by) {
    const s = resolveStatus(a, today);
    if (s && s.status !== 'Healthy') want.set(pid, s);
  }
  const cur = new Map((await sql`select player_id, status, return_date::text as return_date, return_confirmed, cap, source, url from core.player_status`).map((r) => [r.player_id, r]));
  const same = (a, b) => a.status === b.status && (a.return_date ?? null) === (b.return_date ?? null) && !!a.return_confirmed === !!b.return_confirmed && (a.cap ?? null) === (b.cap ?? null) && a.source === b.source && (a.url ?? null) === (b.url ?? null);
  const changed = [];
  await sql.begin(async (tx) => {
    for (const [pid, s] of want) {
      const c = cur.get(pid);
      if (c && same(c, s)) continue;
      changed.push(pid);
      await tx`
        insert into core.player_status (player_id, status, return_date, return_confirmed, cap, source, tier, url, reported_at)
        values (${pid}, ${s.status}, ${s.return_date}, ${!!s.return_confirmed}, ${s.cap}, ${s.source}, ${s.tier}, ${s.url}, ${s.reported_at})
        on conflict (player_id) do update set status = excluded.status, return_date = excluded.return_date, return_confirmed = excluded.return_confirmed, cap = excluded.cap,
          source = excluded.source, tier = excluded.tier, url = excluded.url, reported_at = excluded.reported_at, updated_at = now()`;
    }
    const gone = [...cur.keys()].filter((pid) => !want.has(pid));
    if (gone.length) await tx`delete from core.player_status where player_id in ${tx(gone)}`;
    changed.push(...gone);
  });
  return { statuses: want.size, changed: changed.length };
}

export async function pollInjuries(sql, { official = true, espn = true, rank = true } = {}) {
  const detail = {};
  // One feed failing should not stop the other.
  if (official) try { detail.official = await pollOfficial(sql); } catch (e) { detail.official = { error: String(e.message ?? e) }; }
  if (espn) try { detail.espn = await pollEspn(sql); } catch (e) { detail.espn = { error: String(e.message ?? e) }; }
  detail.apply = await applyStatuses(sql);
  if (rank && detail.apply.changed) detail.rank = await rankRun(sql, { kind: 'injury' });
  if (detail.official?.error && detail.espn?.error) throw new Error(`both feeds failed: ${detail.official.error}; ${detail.espn.error}`);
  return detail;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: o } = parseArgs({ options: { 'no-rank': { type: 'boolean' }, 'no-official': { type: 'boolean' }, 'no-espn': { type: 'boolean' } } });
  const sql = connect();
  try {
    const d = await track(sql, 'injuries', () => pollInjuries(sql, { rank: !o['no-rank'], official: !o['no-official'], espn: !o['no-espn'] }));
    console.log(JSON.stringify(d, null, 1));
  } finally {
    await sql.end();
  }
}
