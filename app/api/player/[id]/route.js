import { buildPlayer } from '../../../../lib/server/board.mjs';

export async function GET(req, { params }) {
  const { id } = await params;
  // Unknown ids are cached too, so random ids can't hammer the database.
  if (!/^\d{1,10}$/.test(id)) return Response.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'public, s-maxage=86400' } });
  try {
    // ?season=2025-26 shows an earlier season; anything else is the current one.
    const want = new URL(req.url).searchParams.get('season');
    const body = await buildPlayer(Number(id), /^\d{4}-\d{2}$/.test(want ?? '') ? want : null);
    if (!body) return Response.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'public, s-maxage=3600' } });
    return Response.json(body, {
      headers: { 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' },
    });
  } catch (e) {
    console.error('player', e);
    return Response.json({ error: 'Data is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
