import { asPublic } from '../../../../lib/server/db.mjs';

// Poll the public views without downloading every player's stat windows.
export async function GET() {
  try {
    const version = await asPublic(async (sql) => {
      const [row] = await sql`
        select (select run_at from public.ranking_snapshots where slot = 'now' limit 1) as run,
               (select max(updated_at) from public.player_status) as statuses`;
      const [item] = await sql.savepoint((sp) => sp`
        select id from public.news_items order by reported_at desc, id desc limit 1
      `).catch((e) => { if (e.code === '42P01') return []; throw e; });
      return { ...row, item: Number(item?.id ?? 0) };
    });
    return Response.json(version, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' } });
  } catch {
    return Response.json({ error: 'Update check unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
