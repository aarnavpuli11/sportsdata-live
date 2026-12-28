// End-to-end smoke test without a Supabase project: an in-memory Postgres
// (PGlite) behind a local socket, the real migration, the real ingest against
// the live NBA CDN, the backfill loader if data/backfill exists, then RLS checks.
//   npm run smoke
import { readFile, readdir, access } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { connect, track } from '../ingest/lib/db.mjs';
import { ingest } from '../ingest/run.mjs';
import { loadBackfill } from '../ingest/load-backfill.mjs';
import { PRESETS, fromPreset, normalizeProfile, STAT_KEYS, lineFP, sumsFP, badges } from '../lib/scoring.mjs';
import { rankAll, explain } from '../lib/ranking.mjs';
import { rankRun } from '../ingest/rank.mjs';
import { loadOfficialReport, loadEspn, applyStatuses } from '../ingest/injuries.mjs';
import { savePaste, withdrawPaste, withdrawItem } from '../lib/server/news.mjs';
import { etDate } from '../lib/news.mjs';
import { JOBS } from '../ingest/scheduled.mjs';

const db = new PGlite();
// Roles Supabase provides.
await db.exec(`create role anon nologin; create role authenticated nologin;`);
const MIG = new URL('../supabase/migrations/', import.meta.url);
for (const f of (await readdir(MIG)).filter((f) => f.endsWith('.sql')).sort()) {
  await db.exec(await readFile(new URL(f, MIG), 'utf8'));
}
const server = new PGLiteSocketServer({ db, port: 54330 });
await server.start();
process.env.DB_POOL_MAX = '1'; // PGlite is single-session
const sql = connect('postgres://postgres@127.0.0.1:54330/postgres');

try {
  console.time('ingest');
  const d = await track(sql, 'ingest', () => ingest(sql, { days: 3 }));
  console.timeEnd('ingest');
  console.log(d);
  assert.equal(d.failed.length, 0);

  const [c] = await sql`
    select (select count(*) from core.teams)::int teams,
           (select count(*) from core.players)::int players,
           (select count(*) from core.players where is_active and team_id is not null)::int active,
           (select count(*) from core.games where status = 3)::int finals,
           (select count(*) from core.games where status = 3 and boxscore_at is null)::int finals_missing_box,
           (select count(*) from core.player_games)::int lines,
           (select count(*) from core.player_games where not played)::int dnp`;
  console.log(c);
  assert.equal(c.teams, 30);
  assert.equal(c.finals_missing_box, 0);
  assert.ok(c.players > 400 && c.lines > c.finals * 20);

  // Team points in box score lines must equal the final score.
  const bad = await sql`
    select g.game_id from core.games g
    join core.player_games l using (game_id)
    where g.status = 3
    group by g.game_id, g.home_team_id, g.home_score, g.away_score
    having sum(l.pts) filter (where l.team_id = g.home_team_id) <> g.home_score
        or sum(l.pts) filter (where l.team_id <> g.home_team_id) <> g.away_score`;
  assert.equal(bad.length, 0, 'player points add up to the final score');

  // Shot locations (play-by-play): every finished game read, and each
  // player's made / attempted shots match his box score (a stray stat fix
  // between the two feeds is allowed, at most 1% of lines).
  assert.equal(d.shots.failed, 0, 'play-by-play feeds read');
  const [sh] = await sql`
    select (select count(*) from core.games where status = 3 and shots_at is null)::int unread,
           (select count(*) from core.player_shots)::int shots,
           (select count(*) from core.player_games where played)::int played,
           (select count(*) from core.player_games l
              left join (select game_id, player_id, count(*) fga, count(*) filter (where made) fgm from core.player_shots group by 1, 2) s using (game_id, player_id)
              where l.played and (coalesce(s.fga, 0) <> l.fga or coalesce(s.fgm, 0) <> l.fgm))::int off`;
  console.log('shots', sh);
  assert.equal(sh.unread, 0, 'every finished game has its shots read');
  assert.ok(sh.shots > c.finals * 120, 'about 170 shots a game');
  assert.ok(sh.off <= sh.played * 0.01, `shots match box scores (${sh.off} of ${sh.played} lines off)`);

  // Flagrant fouls and ejections come from the same feeds.
  const [fl] = await sql`
    select (select count(*) from core.games where status = 3 and fouls_at is null)::int unread,
           (select count(*) from core.player_games where played and (ff is null or ej is null or dq is null))::int empty,
           (select sum(ff) from core.player_games)::int ff, (select sum(ej) from core.player_games)::int ej`;
  console.log('fouls', fl);
  assert.equal(fl.unread, 0, 'every finished game has its flagrants and ejections read');
  assert.equal(fl.empty, 0, 'and every line that was played has a count');
  assert.ok(fl.ff > 0 && fl.ej > 0);

  // Re-running is idempotent.
  const again = await ingest(sql, { days: 1 });
  assert.equal(again.shots.games, 0, 'play-by-play is read once per game');
  const [{ n }] = await sql`select count(*)::int n from core.player_games`;
  assert.equal(n, c.lines, 'rerun adds no duplicate rows');
  console.log('rerun ok', again.boxscores, 'box scores re-checked');

  // Backfill loader (only if backfill.py has been run).
  const hasBackfill = await access(new URL('../data/backfill/active_players.json', import.meta.url)).then(() => true, () => false);
  if (hasBackfill) {
    console.log(await loadBackfill(sql));
    const [b] = await sql`
      select count(*)::int lines, count(distinct player_id)::int players, count(distinct season)::int seasons
      from core.player_games where source = 'nba_api'`;
    console.log('backfill', b);
    assert.ok(b.lines > 0);
  }

  // Form windows: the database's sums must give the same FP as scoring every
  // game line one by one, for every window, player and preset.
  const wins = await sql`select * from core.player_windows`;
  const raw = await sql`
    select l.*, l.starter::int as gs,
           (case when g.home_team_id = l.team_id then g.home_score > g.away_score else g.away_score > g.home_score end)::int as tw,
           row_number() over (partition by l.player_id, l.season order by l.game_date desc, l.game_id desc)::int rn
    from core.player_games l join core.games g using (game_id) where l.played and l.season_type = 'regular'`;
  const cur = (await sql`select max(season) s from core.games where season_type = 'regular'`)[0].s;
  const y = +cur.slice(0, 4), P = { P1: `${y - 1}-${String(y).slice(2)}`, P2: `${y - 2}-${String(y - 1).slice(2)}` };
  const N = { L3: 3, L5: 5, L7: 7, L14: 14 };
  const byPS = Map.groupBy(raw, (l) => `${l.player_id}|${l.season}`);
  const profs = [...PRESETS.filter((p) => p.w).map((p) => fromPreset(p.id)),
    normalizeProfile({ w: Object.fromEntries(STAT_KEYS.map((k, i) => [k, (i % 7) - 3.5])), stack: false })];
  let checked = 0;
  for (const w of wins) {
    const season = P[w.win] ?? cur;
    const games = (byPS.get(`${w.player_id}|${season}`) ?? []).filter((l) => !N[w.win] || l.rn <= N[w.win]);
    assert.equal(w.gp, games.length, `${w.player_id} ${w.win} gp`);
    for (const prof of profs) {
      const a = sumsFP(w, prof), b = games.reduce((s, l) => s + lineFP(l, prof), 0);
      assert.ok(Math.abs(a - b) < 1e-6, `${w.player_id} ${w.win} ${prof.preset}: ${a} vs ${b}`);
    }
    checked++;
  }
  const winCount = Object.fromEntries(Object.entries(Object.groupBy(wins, (w) => w.win)).map(([k, v]) => [k, v.length]));
  console.log('windows ok:', checked, 'player-windows x', profs.length, 'profiles', winCount);
  assert.ok(winCount.Season > 400 && winCount.L5 === winCount.Season);

  // Badges on real data under the site default.
  const site = fromPreset('site');
  const perPlayer = Map.groupBy(wins, (w) => w.player_id);
  const tally = {};
  for (const ws of perPlayer.values()) {
    for (const b of badges(Object.fromEntries(ws.map((w) => [w.win, { ...w, min: +w.min }])), site)) tally[b.id] = (tally[b.id] ?? 0) + 1;
  }
  console.log('badges (site default):', tally);
  assert.ok(tally.hot > 0 && tally.cold > 0);

  // Ranking runs: run, move it back 25 h, injure the #1 player and tag
  // another as starting, run again, then compare through the public views.
  const run1 = await rankRun(sql, { kind: 'test' });
  console.log('run 1', run1);
  assert.ok(run1.eligible > 250 && run1.top.length === 5);
  await sql`update core.ranking_runs set run_at = now() - interval '25 hours' where id = ${run1.run_id}`;
  const [hurt, tagged] = [run1.top[0][1], run1.top[4][1]];
  const ret = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  await sql`insert into core.player_status (player_id, status, return_date, source) values (${hurt}, 'Out', ${ret}, 'test')`;
  await sql`insert into core.player_tags (player_id, tag, source) values (${tagged}, 'starting', 'test')`;
  const run2 = await rankRun(sql, { kind: 'test' });
  console.log('run 2', run2);

  const dur = await sql`select count(*)::int n, min(r) lo, max(r) hi, avg(r)::real avg from core.player_durability`;
  console.log('durability', dur[0], 'median', run2.r_median.toFixed(3));
  if (hasBackfill) {
    assert.ok(dur[0].n > 400 && dur[0].lo >= 0 && dur[0].hi <= 1);
    assert.ok(run2.r_median > 0.18 && run2.r_median < 0.24, 'rookie default = 25+ MPG median, about 21%');
  } else {
    assert.equal(dur[0].n, 0, 'no historical durability rows without past seasons');
    assert.equal(run2.r_median, 0, 'no durability penalty without past seasons');
  }

  const snaps = await sql.begin(async (tx) => { await tx`set local role anon`; return tx`select * from public.ranking_snapshots`; });
  const bySlot = Map.groupBy(snaps, (r) => r.slot);
  assert.ok(bySlot.get('now')?.length && bySlot.get('d1')?.length, 'now + 24 h snapshots');
  const nowR = rankAll(bySlot.get('now').map((r) => r.input), site);
  const thenR = rankAll(bySlot.get('d1').map((r) => r.input), site);
  for (const r of bySlot.get('now')) {
    assert.ok(Math.abs(nowR.get(r.player_id).value - r.value) < 1e-3 * Math.max(1, r.value), 'browser re-rank = stored value');
    assert.equal(nowR.get(r.player_id).rank, r.rank, 'browser re-rank = stored rank');
  }
  const why = (id) => explain(nowR.get(id), thenR.get(id));
  console.log('injured', hurt, why(hurt));
  console.log('tagged', tagged, why(tagged));
  assert.ok(why(hurt).factors.some((f) => f.kind === 'health') && why(hurt).delta < 0);
  assert.ok(why(tagged).factors.some((f) => f.kind === 'news') && why(tagged).delta > 0);
  const fieldOnly = [...nowR.values()].filter((e) => e.rank && why(e.player_id).factors[0]?.kind === 'field').length;
  console.log('players moved only by the field:', fieldOnly);

  // A visitor with different scoring gets a different order from the same inputs.
  const yahoo = rankAll(bySlot.get('now').map((r) => r.input), fromPreset('yahoo'));
  const names = new Map((await sql`select player_id, full_name from core.players`).map((p) => [p.player_id, p.full_name]));
  const top = (m) => [...m.values()].filter((e) => e.rank && e.rank <= 10).sort((a, b) => a.rank - b.rank)
    .map((e) => `${e.rank}. ${names.get(e.player_id)} ${e.value.toFixed(1)}`);
  console.log('top 10, site default:\n  ' + top(nowR).join('\n  '));
  console.log('top 10, Yahoo points:\n  ' + top(yahoo).join('\n  '));

  // News (step 5): official report + ESPN + pastes -> player_status.
  await sql`delete from core.player_status`;
  await sql`delete from core.player_tags`;
  const pick = await sql`
    select p.player_id, p.full_name, p.team_id, t.city || ' ' || t.name as team
    from core.players p join core.teams t using (team_id) where p.is_active and p.team_id = (select team_id from core.players where player_id = ${hurt})
    order by p.player_id limit 3`;
  const [A, Bp, C] = pick;
  const today = etDate();
  const it = (s, x, y) => s.split(' ').map((w, k) => ({ s: w, x: x + k * 40, y }));
  const flip = (n) => { const a = n.split(' '); return `${a.slice(1).join(' ')}, ${a[0]}`; };
  const [yy, mm, dd] = today.split('-');
  const page = [
    ...it('Player Name', 425, 480), ...it('Current Status', 586, 480), { s: 'Reason', x: 666, y: 480 }, { s: 'Matchup', x: 200, y: 480 }, { s: 'Team', x: 264, y: 480 },
    { s: `${mm}/${dd}/${yy}`, x: 24, y: 452 }, ...it(A.team, 265, 452), ...it(flip(A.full_name), 426, 452), { s: 'Out', x: 587, y: 452 },
  ];
  const hh = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: true }).replace(/\s/g, '');
  const repUrl = `https://ak-static.cms.nba.com/referee/injury/Injury-Report_${today}_${hh.slice(0, 2)}_00${hh.slice(2)}.pdf`;
  const off = await loadOfficialReport(sql, repUrl, [page]);
  assert.equal(off.rows, 1, 'official row matched');
  const later = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  await loadEspn(sql, { injuries: [{ displayName: A.team, injuries: [
    { status: 'Out', date: new Date(Date.now() - 864e5).toISOString(), details: { returnDate: later }, athlete: { displayName: A.full_name, links: [] } },
    { status: 'Out', date: new Date().toISOString(), details: {}, athlete: { displayName: Bp.full_name, links: [] } },
  ] }] });
  await applyStatuses(sql);
  const st = async (id) => (await sql`select status, return_date::text r, source from core.player_status where player_id = ${id}`)[0];
  assert.deepEqual(await st(A.player_id), { status: 'Out', r: later, source: 'NBA injury report' }, 'official Out keeps ESPN return date');
  assert.equal(await st(Bp.player_id), undefined, 'not on the filed report = available, beats ESPN');
  const saved = await savePaste(sql, { cards: [{ player_id: C.player_id, status: 'Questionable', tags: ['starting'] }], handle: 'shamscharania', url: 'https://x.com/ShamsCharania/status/1', raw_text: 'SECRET PASTE', by: 'test' });
  assert.equal((await st(C.player_id))?.status, 'Questionable');
  assert.equal((await st(C.player_id))?.source, '@ShamsCharania', 'tier-1 label from the source list');
  const [pub] = await sql.begin(async (tx) => { await tx`set local role anon`; return tx`select * from public.news`; });
  assert.ok(pub && !('raw_text' in pub) && pub.source === '@ShamsCharania', 'public news has no pasted text');
  await withdrawPaste(sql, saved.saved[0]);
  assert.equal(await st(C.player_id), undefined, 'withdrawn paste stops counting');
  assert.equal((await sql`select count(*)::int n from core.player_tags where player_id = ${C.player_id}`)[0].n, 0, 'its tags go too');
  console.log('news ok', off, saved.apply);

  // News items: a rumor-only paste saves an item, re-ranks nothing, and the
  // public view hides the pasted text; withdrawing hides the item.
  const runsBefore = (await sql`select count(*)::int n from core.ranking_runs`)[0].n;
  const rumor = await savePaste(sql, { cards: [{ player_id: C.player_id, item_kind: 'trade', item_conf: 'reported', headline: 'Team exploring trades for him' }],
    handle: 'Underdog__NBA', url: 'https://www.espn.com/nba/story/_/id/1/x', raw_text: 'SECRET RUMOR', by: 'test' });
  assert.equal(rumor.saved.length, 0); assert.equal(rumor.items.length, 1); assert.equal(rumor.rank, undefined, 'rumor-only paste does not re-rank');
  assert.equal((await sql`select count(*)::int n from core.ranking_runs`)[0].n, runsBefore);
  const asAnonN = (q) => sql.begin(async (tx) => { await tx`set local role anon`; return q(tx); });
  const [ni] = await asAnonN((tx) => tx`select * from public.news_items where id = ${rumor.items[0]}`);
  assert.ok(ni && !('raw_text' in ni) && ni.confidence === 'rumor' && ni.url === 'https://www.espn.com/nba/story/_/id/1/x', 'Tier 3 item is a rumor, link kept, no pasted text');
  await assert.rejects(savePaste(sql, { cards: [{ player_id: C.player_id, item_kind: 'trade', headline: 'x' }], url: 'https://evil.example/x', by: 'test' }), /Use a link/, 'unknown link host refused');
  await withdrawItem(sql, rumor.items[0]);
  assert.equal((await asAnonN((tx) => tx`select count(*)::int n from public.news_items where id = ${rumor.items[0]}`))[0].n, 0, 'withdrawn item hidden');
  console.log('news items ok');

  // Step 6: the nightly scheduled job end to end (live NBA + ESPN feeds).
  const nightly = await track(sql, 'nightly', () => JOBS.nightly(sql));
  assert.ok(nightly.rank.players > 400 && !nightly.injuries.espn?.error, 'nightly job ran');
  assert.ok(!nightly.news_feed?.error && !nightly.signals?.error, 'news feed and signals ran: ' + JSON.stringify([nightly.news_feed, nightly.signals]));
  console.log('nightly ok', { news_feed: nightly.news_feed, signals: nightly.signals, new_games: nightly.ingest.new_games, official: nightly.injuries.official, espn: nightly.injuries.espn?.rows, statuses: nightly.injuries.apply });

  // Sleeper player ids (connected leagues): real list, matched by name.
  assert.ok(nightly.sleeper_ids?.matched > 400, 'Sleeper ids matched: ' + JSON.stringify(nightly.sleeper_ids));
  const [{ n: extRows }] = await sql.begin(async (tx) => { await tx`set local role anon`; return tx`select count(*)::int n from public.player_ext_ids where player_id is not null`; });
  assert.ok(extRows > 800, 'public ext ids (Sleeper + ESPN): ' + extRows);
  console.log('sleeper ids ok', nightly.sleeper_ids, { public_rows: extRows });

  // The 30-minute live job (box scores forced on regardless of the hour).
  const live = await track(sql, 'live', () => JOBS.live(sql, { force: true }));
  assert.ok(live.ingest && live.injuries.apply && !live.news_feed?.error, 'live job ran: ' + JSON.stringify(live).slice(0, 300));
  console.log('live ok', { new_games: live.ingest.new_games, statuses: live.injuries.apply, ranked: Boolean(live.rank) });

  const asAnonBio = (q) => sql.begin(async (tx) => { await tx`set local role anon`; return q(tx); });
  // Player bios (ESPN rosters + drafts) reach the drawer through the anon view.
  assert.ok(nightly.bios.matched > 400 && nightly.bios.drafts > 400, 'bios loaded: ' + JSON.stringify(nightly.bios));
  globalThis.__statlineSql = sql;
  const { buildPlayer } = await import('../lib/server/board.mjs');
  const lebron = await buildPlayer(2544);
  assert.equal(lebron.bio.born, '1984-12-30', 'LeBron birth date');
  assert.deepEqual(lebron.bio.draft, { y: 2003, r: 1, p: 1, t: 'CLE' }, 'LeBron draft');
  // Player page: seasons on file, scores on the log, shots and usage.
  assert.equal(lebron.seasons[0], lebron.cur, 'season list, current first');
  const lp = lebron.log.find((a) => a[4]);
  if (lp) assert.ok(Number.isInteger(lp[24]) && Number.isInteger(lp[25]) && lp[26] > 0, 'log rows carry the score and opponent id');
  const lshots = Object.values(lebron.shots ?? {}).flat();
  const lfga = lebron.log.filter((a) => a[4] && a[6] === 'regular').reduce((t, a) => t + a[10], 0);
  assert.ok(Math.abs(lshots.length - lfga) <= 2, `LeBron's shots on the chart (${lshots.length}) match his FGA (${lfga})`);
  if (lebron.adv) assert.ok(lebron.adv.usg > 5 && lebron.adv.usg < 50 && lebron.adv.pool > 100, 'usage rate: ' + JSON.stringify(lebron.adv));
  if (lebron.adv) assert.ok(lebron.adv.rebp > 1 && lebron.adv.rebp < 40, 'rebound rate: ' + JSON.stringify(lebron.adv));
  if (lebron.seasons.length > 3) {  // with the career backfill loaded
    const old = await buildPlayer(2544, lebron.seasons[3]);
    assert.equal(old.season, lebron.seasons[3], 'an earlier season is served');
    assert.equal(old.adv, null, 'no usage for past seasons');
  }
  assert.equal((await buildPlayer(2544, '1999-00')).season, lebron.cur, 'a season he has no games in falls back to the current one');
  const [{ n: undrafted }] = await asAnonBio((tx) => tx`select count(*)::int n from public.players where is_active and draft_checked and draft_year is null`);
  console.log('bios ok', { ...nightly.bios, unmatched: nightly.bios.unmatched.length, undrafted }, lebron.bio);

  // Public key: published views yes, raw tables no.
  const asAnon = (q) => sql.begin(async (tx) => { await tx`set local role anon`; return q(tx); });
  const [v] = await asAnon((tx) => tx`select count(*)::int n from public.player_games`);
  assert.ok(v.n > 0, 'anon reads public view');
  const [pw] = await asAnon((tx) => tx`select count(*)::int n from public.player_windows`);
  assert.equal(pw.n, wins.length, 'anon reads window sums');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.player_windows limit 1`), /permission denied/, 'anon cannot read core windows');
  await assert.rejects(asAnon((tx) => tx`select core.refresh_derived()`), /permission denied/, 'anon cannot trigger refresh');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.player_games limit 1`), /permission denied/, 'anon cannot read core');
  const [ps] = await asAnon((tx) => tx`select count(*)::int n from public.player_shots`);
  assert.ok(ps.n > 0, 'anon reads the shot view');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.player_shots limit 1`), /permission denied/, 'anon cannot read core shots');
  await assert.rejects(asAnon((tx) => tx`insert into public.teams values (1,'X','X','X')`), /permission denied|cannot insert/, 'anon cannot write');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.ingest_runs limit 1`), /permission denied/, 'anon cannot read job log');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.ranking_inputs limit 1`), /permission denied/, 'anon cannot read raw ranking tables');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.player_tags limit 1`), /permission denied/, 'anon cannot read tag sources');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.status_reports limit 1`), /permission denied/, 'anon cannot read pasted text');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.news_sources limit 1`), /permission denied/, 'anon cannot read source list');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.news_items limit 1`), /permission denied/, 'anon cannot read pasted news items');
  await assert.rejects(asAnon((tx) => tx`select 1 from core.vault_docs limit 1`), /permission denied/, 'anon cannot read synced notes');
  await assert.rejects(asAnon((tx) => tx`select 1 from public.player_ext_ids where false union all select 1 from core.player_ext_ids limit 1`), /permission denied/, 'anon cannot read raw Sleeper ids');
  await assert.rejects(asAnon((tx) => tx`delete from public.player_ext_ids where false`), /permission denied|cannot delete/, 'anon cannot delete ext ids');
  await assert.rejects(asAnon((tx) => tx`update public.players set full_name = full_name where false`), /permission denied/, 'anon cannot update players');
  // The public roles hold SELECT and nothing else, anywhere; no function is theirs to run.
  const extra = await sql`
    select table_schema || '.' || table_name || ' ' || privilege_type as g from information_schema.role_table_grants
    where grantee in ('anon', 'authenticated') and table_schema in ('public', 'core') and privilege_type <> 'SELECT'`;
  assert.deepEqual(extra.map((r) => r.g), [], 'public roles have no write grants');
  const fns = await sql`
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'core') and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`;
  assert.deepEqual(fns.map((r) => r.proname), [], 'public roles cannot run any function');
  // A table created later without its own revoke still gives the public roles nothing.
  await sql`create table public.audit_probe (x int)`;
  const [probe] = await sql`select has_table_privilege('anon', 'public.audit_probe', 'TRUNCATE') t, has_table_privilege('anon', 'public.audit_probe', 'SELECT') s`;
  await sql`drop table public.audit_probe`;
  assert.deepEqual(probe, { t: false, s: false }, 'default privileges give new public tables to no one');
  console.log('RLS / grants ok');
  console.log('SMOKE PASSED');
} finally {
  await sql.end();
  await server.stop();
  await db.close();
}
