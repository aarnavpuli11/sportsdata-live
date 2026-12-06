import { getSql } from '../../../lib/server/db.mjs';
import { syncAuthorized, readDocs, writeDoc } from '../../../lib/server/sync.mjs';
import { allow, tooMany } from '../../../lib/server/ratelimit.mjs';

// Vault sync (scripts/vault-sync.mjs on the laptop). Sync token only.
const NO_STORE = { 'Cache-Control': 'no-store' };
const deny = () => Response.json({ error: 'Not allowed.' }, { status: 401, headers: NO_STORE });

export async function GET(req) {
  if (!allow(req, 'sync', { limit: 10 })) return tooMany();
  if (!syncAuthorized(req)) return deny();
  const docs = await readDocs(getSql());
  return Response.json({ docs: Object.fromEntries(docs.map((d) => [d.name, { body: d.body, updated_at: d.updated_at }])) }, { headers: NO_STORE });
}

export async function POST(req) {
  if (!allow(req, 'sync', { limit: 10 })) return tooMany();
  if (!syncAuthorized(req)) return deny();
  const text = await req.text();
  if (text.length > 110_000) return Response.json({ error: 'Too long.' }, { status: 413, headers: NO_STORE });
  try {
    const { name, body } = JSON.parse(text);
    return Response.json(await writeDoc(getSql(), name, body), { headers: NO_STORE });
  } catch (e) {
    return Response.json({ error: e.message?.length < 80 ? e.message : 'Bad request.' }, { status: 400, headers: NO_STORE });
  }
}
