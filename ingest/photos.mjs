// Which active players have a real NBA headshot. The CDN answers every id,
// serving the same grey silhouette when it has no photo; that file is found
// by asking for a player id that cannot exist, and any headshot identical to
// it (same size and ETag) is flagged photo = false. Only HEAD requests: no
// image is downloaded or stored.
//   node ingest/photos.mjs [--all]   (default: unchecked or older than 7 days)
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { connect } from './lib/db.mjs';

const URL_ = (id) => `https://cdn.nba.com/headshots/nba/latest/260x190/${id}.png`;
const head = async (id) => {
  const r = await fetch(URL_(id), { method: 'HEAD', signal: AbortSignal.timeout(15_000) });
  return { ok: r.ok, size: r.headers.get('content-length'), etag: r.headers.get('etag') };
};
export const isSilhouette = (h, s) => !h.ok || (h.size === s.size && (!s.etag || !h.etag || h.etag === s.etag));

export async function checkPhotos(sql, { all = false, concurrency = 8 } = {}) {
  const sil = await head(0);
  if (!sil.ok || !sil.size) return { skipped: 'could not read the CDN silhouette' };
  const todo = await sql`
    select player_id from core.players
    where is_active and (${all} or photo_checked_at is null or photo_checked_at < now() - interval '7 days')`;
  const out = { checked: 0, no_photo: 0, errors: 0 };
  let i = 0;
  const work = async () => {
    while (i < todo.length) {
      const { player_id } = todo[i++];
      try {
        const photo = !isSilhouette(await head(player_id), sil);
        await sql`update core.players set photo = ${photo}, photo_checked_at = now() where player_id = ${player_id}`;
        out.checked++; if (!photo) out.no_photo++;
      } catch { out.errors++; }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, work));
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: o } = parseArgs({ options: { all: { type: 'boolean' } } });
  const sql = connect();
  try { console.log(JSON.stringify(await checkPhotos(sql, { all: !!o.all }))); } finally { await sql.end(); }
}
