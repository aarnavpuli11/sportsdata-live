// Vault sync on the server side: token check, read/write the synced notes.
import { createHash, timingSafeEqual } from 'node:crypto';
import { SYNCED_DOCS, parseSourcesDoc } from '../vault.mjs';

// Bearer token = SYNC_TOKEN (at least 32 characters). Compared as hashes so
// length and timing reveal nothing.
export function syncAuthorized(req) {
  const want = process.env.SYNC_TOKEN;
  if (!want || want.length < 32) return false;
  const got = /^Bearer\s+(\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1] ?? '';
  const h = (s) => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(got), h(want));
}

export function readDocs(sql) {
  return sql`select name, body, updated_at from core.vault_docs`;
}

// Save one note from the vault. Tracked-Sources.md also rebuilds the source
// tiers the news resolver uses (only if it still lists at least one handle).
export async function writeDoc(sql, name, body) {
  if (!SYNCED_DOCS.includes(name)) throw new Error('Unknown note.');
  if (typeof body !== 'string' || body.length > 100_000) throw new Error('Bad note body.');
  let sources = null;
  await sql.begin(async (tx) => {
    await tx`
      insert into core.vault_docs (name, body, updated_at, updated_by) values (${name}, ${body}, now(), 'vault')
      on conflict (name) do update set body = excluded.body, updated_at = now(), updated_by = 'vault'`;
    if (name === 'Tracked-Sources.md') {
      const list = parseSourcesDoc(body);
      if (list.length) {
        await tx`delete from core.news_sources`;
        await tx`insert into core.news_sources ${tx(list)}`;
        sources = list.length;
      }
    }
  });
  const [{ updated_at }] = await sql`select updated_at from core.vault_docs where name = ${name}`;
  return { name, updated_at, sources };
}
