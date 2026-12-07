// Applies supabase/migrations/*.sql to the database in DATABASE_URL (your
// Supabase project), oldest first, each in its own transaction. Applied files
// are recorded in public.schema_migrations, so running it again only applies
// new ones. Usage: npm run migrate   (add -- --dry to list what would run)
import { readdir, readFile } from 'node:fs/promises';
import { connect } from '../ingest/lib/db.mjs';

const DIR = new URL('../supabase/migrations/', import.meta.url);
const dry = process.argv.includes('--dry');
const sql = connect();

try {
  const files = (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort();
  const [{ tracked, built }] = await sql`select to_regclass('public.schema_migrations') is not null as tracked, to_regclass('core.players') is not null as built`;
  if (!tracked && built) {
    throw new Error('This database already has tables but no record of which migrations ran (were some pasted into the SQL Editor?). Apply the rest by hand, or start from an empty project.');
  }
  await sql`create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  await sql`alter table public.schema_migrations enable row level security`;
  await sql`revoke all on public.schema_migrations from anon, authenticated`;
  const done = new Set((await sql`select name from public.schema_migrations`).map((r) => r.name));
  const todo = files.filter((f) => !done.has(f));
  if (!todo.length) console.log('Up to date: all', files.length, 'migrations applied.');
  for (const f of todo) {
    if (dry) { console.log('would apply', f); continue; }
    const text = await readFile(new URL(f, DIR), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into public.schema_migrations (name) values (${f})`;
    });
    console.log('applied', f);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
