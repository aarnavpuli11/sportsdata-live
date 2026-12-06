import { supabaseServer, adminConfigured, sameOrigin } from '../../../lib/server/admin.mjs';

// POST only (a form button on the admin page), so other sites can't sign the admin out.
export async function POST(req) {
  if (!sameOrigin(req)) return new Response('Bad origin.', { status: 403 });
  if (adminConfigured()) await (await supabaseServer()).auth.signOut();
  return Response.redirect(new URL('/', req.url), 303);
}
