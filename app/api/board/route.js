import { buildBoard } from '../../../lib/server/board.mjs';

// Cached at the CDN for 2 minutes. After that one stale copy may be served
// (for up to 5 more minutes) while a fresh one is built, so a visitor never
// sees data more than about 7 minutes older than the database: a finished
// game shows up within minutes of the job that loads it.
export async function GET() {
  try {
    const body = await buildBoard();
    return Response.json(body, {
      headers: { 'Cache-Control': 'public, max-age=0, s-maxage=120, stale-while-revalidate=300' },
    });
  } catch (e) {
    console.error('board', e);
    return Response.json({ error: 'Data is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
