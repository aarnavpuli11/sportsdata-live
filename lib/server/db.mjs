// Server-only database access for the Next.js app.
import { connect } from '../../ingest/lib/db.mjs';

// One pool per server instance (reused across hot reloads in dev).
export function getSql() {
  return (globalThis.__statlineSql ??= connect());
}

// Public pages read as the `anon` role, so they get exactly what the public
// key would: the published views, nothing in `core`.
export function asPublic(fn) {
  return getSql().begin(async (tx) => {
    await tx`set local role anon`;
    return fn(tx);
  });
}
