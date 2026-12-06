import { buildBoard } from '../../../lib/server/board.mjs';

// Cached at the CDN for 5 minutes; a stale copy may be served for up to an
// hour while a fresh one is built, so the database sees few requests.
export async function GET() {
  try {
    const body = await buildBoard();
    return Response.json(body, {
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600' },
    });
  } catch (e) {
    console.error('board', e);
    return Response.json({ error: 'Data is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
