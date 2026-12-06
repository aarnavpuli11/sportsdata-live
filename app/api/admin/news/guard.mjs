import { getAdmin, sameOrigin } from '../../../../lib/server/admin.mjs';
import { allow, tooMany } from '../../../../lib/server/ratelimit.mjs';

export const NO_STORE = { 'Cache-Control': 'no-store' };
export const fail = (error, status) => Response.json({ error }, { status, headers: NO_STORE });

// Every admin news call: same-origin POST, signed-in admin with 2FA, JSON body under 20 KB.
export async function guard(req) {
  if (!allow(req, 'admin')) return { res: tooMany() };
  if (!sameOrigin(req)) return { res: fail('Bad origin.', 403) };
  const admin = await getAdmin();
  if (!admin) return { res: fail('Sign in again.', 401) };
  const text = await req.text();
  if (text.length > 20_000) return { res: fail('Too long.', 413) };
  try { return { admin, body: JSON.parse(text || '{}') }; } catch { return { res: fail('Bad request.', 400) }; }
}
