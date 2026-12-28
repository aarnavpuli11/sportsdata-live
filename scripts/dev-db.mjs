// Local Postgres for development, no Supabase needed: PGlite saved in
// data/devdb, served on 127.0.0.1:54329. First start builds it: migrations,
// live NBA CDN ingest, the career backfill from data/backfill, a ranking run.
//   npm run dev:db              start (build on first run)
//   npm run dev:db -- --update  also pull new games and re-rank
//   npm run dev:db -- --fresh   rebuild from scratch (after a migration change)
// Then `npm run dev` in another terminal (.env.local points at this database).
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFile, readdir, rename, access, mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const { values: opt } = parseArgs({ options: { web: { type: 'boolean' }, fresh: { type: 'boolean' }, update: { type: 'boolean' } } });
const DIR = new URL('../data/devdb/', import.meta.url);
const PORT = 54329;
const URL_ = `postgres://postgres@127.0.0.1:${PORT}/postgres`;

// Check the listener before opening the data directory a second time.
async function checkPort(port) {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', () => reject(new Error(`Local port ${port} is already in use. Stop the existing server first.`)));
    probe.listen(port, '127.0.0.1', () => probe.close(resolve));
  });
}
await checkPort(PORT);
if (opt.web) await checkPort(3000);
if (opt.fresh) {
  const backup = new URL('../data/devdb-backup-' + Date.now(), import.meta.url);
  await rename(DIR, backup).catch(e => { if (e.code !== 'ENOENT') throw e; });
}
await mkdir(DIR, { recursive: true });
const db = new PGlite(fileURLToPath(DIR));
const [{ ready }] = (await db.query(`select to_regclass('core.ranking_runs') is not null as ready`)).rows;

if (!ready) {
  console.log('Building the dev database (first run)...');
  await db.exec(`do $$ begin
    if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$;`);
}
// Apply migrations this database has not seen yet (dev only; Supabase tracks
// its own). Databases built before this list existed had steps 1-3.
const MIG = new URL('../supabase/migrations/', import.meta.url);
const files = (await readdir(MIG)).filter((f) => f.endsWith('.sql')).sort();
const [{ has }] = (await db.query(`select to_regclass('public.dev_migrations') is not null as has`)).rows;
await db.exec(`create table if not exists public.dev_migrations (name text primary key); revoke all on public.dev_migrations from anon, authenticated;`);
if (ready && !has) for (const f of files.filter((f) => f <= '20261208000000_rankings.sql')) await db.query('insert into public.dev_migrations values ($1)', [f]);
const done = new Set((await db.query('select name from public.dev_migrations')).rows.map((r) => r.name));
for (const f of files.filter((f) => !done.has(f))) {
  await db.exec(await readFile(new URL(f, MIG), 'utf8'));
  await db.query('insert into public.dev_migrations values ($1)', [f]);
  console.log('  migration', f);
}

const server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1' });
await server.start();

if (!ready || opt.update) {
  process.env.DB_POOL_MAX = '1';
  const { connect } = await import('../ingest/lib/db.mjs');
  const { ingest } = await import('../ingest/run.mjs');
  const { loadBackfill } = await import('../ingest/load-backfill.mjs');
  const { rankRun } = await import('../ingest/rank.mjs');
  const sql = connect(URL_);
  console.log('  ingest', JSON.stringify(await ingest(sql, { days: 3 })));
  const hasBackfill = await access(new URL('../data/backfill/active_players.json', import.meta.url)).then(() => true, () => false);
  if (!ready && hasBackfill) console.log('  backfill', JSON.stringify(await loadBackfill(sql)));
  const { pollInjuries } = await import('../ingest/injuries.mjs');
  console.log('  injuries', JSON.stringify(await pollInjuries(sql, { rank: false }).catch((e) => ({ error: String(e.message) }))));
  const { checkPhotos } = await import('../ingest/photos.mjs');
  console.log('  photos', JSON.stringify(await checkPhotos(sql, { concurrency: 4 })));
  // Bios and the NBA player index before ranking: rosters decide who is active.
  const { loadBios } = await import('../ingest/bios.mjs');
  console.log('  bios', JSON.stringify(await loadBios(sql, { concurrency: 4 }).catch((e) => ({ error: String(e.message) }))));
  const { loadNbaIndex } = await import('../ingest/nba-index.mjs');
  console.log('  nba-index', JSON.stringify(await loadNbaIndex(sql).catch((e) => ({ error: String(e.message) }))));
  console.log('  rank', JSON.stringify(await rankRun(sql, { kind: 'manual' })));
  // Sleeper player ids, so a connected Sleeper league maps to players locally too.
  const { loadSleeperIds } = await import('../ingest/sleeper-ids.mjs');
  console.log('  sleeper-ids', JSON.stringify(await loadSleeperIds(sql).catch((e) => ({ error: String(e.message) }))));
  await sql.end();
}

console.log(`Dev database ready at ${URL_}  (Ctrl+C to stop)`);
let web, stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  if (web && web.exitCode === null) web.kill('SIGTERM');
  await server.stop();
  await db.close();
  process.exit(code);
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

if (opt.web) {
  const cli = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url));
  web = spawn(process.execPath, [cli, 'dev', '--hostname', '127.0.0.1', '--port', '3000'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: URL_, DB_POOL_MAX: '1' },
  });
  web.once('error', () => stop(1));
  web.once('exit', code => stop(code ?? 0));
}
