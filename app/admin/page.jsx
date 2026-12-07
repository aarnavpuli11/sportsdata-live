import { redirect } from 'next/navigation';
import LocalTime from '../LocalTime.jsx';
import { getAdmin } from '../../lib/server/admin.mjs';
import { getSql } from '../../lib/server/db.mjs';
import RefreshButton from './RefreshButton.jsx';
import NewsInbox from './NewsInbox.jsx';
import SitePreview from './SitePreview.jsx';
import { recentPastes, recentItems } from '../../lib/server/news.mjs';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Admin · SportsData Live', robots: { index: false } };

const et = (d) => <LocalTime at={d ? new Date(d).toISOString() : null} />;

export default async function AdminPage() {
  const admin = await getAdmin();
  if (!admin) redirect('/admin/login');
  const sql = getSql();
  const jobs = await sql`select id, job, started_at, finished_at, ok, detail from core.ingest_runs order by started_at desc limit 15`;
  const runs = await sql`select id, run_at, kind, players from core.ranking_runs order by run_at desc limit 5`;
  const players = await sql`select p.player_id, p.full_name, t.tricode from core.players p left join core.teams t using (team_id) where p.is_active order by p.full_name`;
  const now = Date.now();
  const recent = (await recentPastes(sql)).map((r) => ({
    id: Number(r.id), full_name: r.full_name, source: r.source, tier: r.tier, status: r.status, return_date: r.return_date, return_confirmed: !!r.return_confirmed,
    cap: r.cap, tags: r.tags, url: r.url, withdrawn: r.withdrawn, when: r.reported_at ? new Date(r.reported_at).toISOString() : null, expired: r.expires_at && +new Date(r.expires_at) < now,
  }));
  const items = (await recentItems(sql)).map((r) => ({
    id: Number(r.id), full_name: r.full_name, kind: r.kind, confidence: r.confidence, source: r.source, tier: r.tier, headline: r.headline,
    url: r.url, withdrawn: r.withdrawn, with_status: r.report_id != null, when: r.reported_at ? new Date(r.reported_at).toISOString() : null,
  }));
  const [report] = await sql`select url, published_at, players, unmatched from core.injury_reports order by published_at desc limit 1`;
  const [{ n: espnRows }] = await sql`select count(*)::int as n from core.status_reports where kind = 'espn'`;
  const [{ n: statuses }] = await sql`select count(*)::int as n from core.player_status`;

  return (
    <main className="admin wide">
      <a className="logo" href="/"><span className="bars"><b style={{ height: 6 }} /><b style={{ height: 10 }} /><b style={{ height: 16 }} /></span>SportsData <i>Live</i></a>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Admin</h1>
        <form method="post" action="/admin/logout" className="mute">Signed in as {admin.email} · <button className="btn">Sign out</button></form>
      </div>

      <section className="card">
        <h2>Refresh now</h2>
        <p className="mute">Starts the scheduled update on GitHub now: latest box scores, injury reports and a re-rank, done in about a minute (it shows up below as a “live” job). Allowed once every 5 minutes.</p>
        <RefreshButton />
      </section>

      <section className="card">
        <h2>Site preview</h2>
        <p className="mute">The public site as visitors see it, on a laptop or a phone. Desktop is scaled to fit; mobile is actual size and uses the site's phone layout.</p>
        <SitePreview />
      </section>

      <section className="card">
        <h2>News paste inbox</h2>
        <p className="mute">Paste a post to set a player’s status or role. Check each card, then save. Newest Tier 1/2 news and the official report win; Tier 3 and ESPN only fill gaps. The pasted text stays private; the site shows the status, tags, handle and link.</p>
        <NewsInbox players={players.map((p) => [p.player_id, p.full_name, p.tricode])} recent={recent} items={items} />
      </section>

      <section className="card">
        <h2>Injury feeds</h2>
        <p className="mute">
          Official report: {report ? <><a href={report.url} target="_blank" rel="noopener noreferrer">{et(report.published_at)}</a>, {report.players} players{report.unmatched?.length ? `, not matched: ${report.unmatched.join(', ')}` : ''}</> : 'not read yet'}
          {' · '}ESPN: {espnRows} entries · {statuses} players not fully healthy
        </p>
      </section>

      <section className="card">
        <h2>Ranking runs</h2>
        <div className="tw"><table>
          <thead><tr><th>When</th><th>Kind</th><th className="num">Players</th></tr></thead>
          <tbody>{runs.map((r) => <tr key={r.id}><td>{et(r.run_at)}</td><td>{r.kind}</td><td className="num">{r.players}</td></tr>)}</tbody>
        </table></div>
      </section>

      <section className="card">
        <h2>Recent jobs</h2>
        <div className="tw"><table>
          <thead><tr><th>Started</th><th>Job</th><th>Result</th><th>Details</th></tr></thead>
          <tbody>{jobs.map((j) => (
            <tr key={j.id}>
              <td>{et(j.started_at)}</td><td>{j.job}</td>
              <td className={j.ok ? 'up' : j.ok === false ? 'dn' : 'mute'}>{j.ok ? 'OK' : j.ok === false ? 'Failed' : 'Running'}</td>
              <td className="mute" style={{ whiteSpace: 'normal', maxWidth: 420 }}>{summary(j.detail)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
    </main>
  );
}

function summary(d) {
  if (!d) return '';
  if (d.error) return String(d.error).split('\n')[0].slice(0, 200);
  const parts = [];
  if (d.boxscores != null) parts.push(`${d.boxscores} box scores, ${d.lines} lines`);
  if (d.players != null) parts.push(`${d.players} players ranked`);
  if (d.ingest) parts.push(`${d.ingest.boxscores} box scores`);
  if (d.rank) parts.push(`${d.rank.players} players ranked`);
  if (d.failed?.length) parts.push(`${d.failed.length} failed`);
  return parts.join(' · ');
}
