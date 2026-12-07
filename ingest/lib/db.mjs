import postgres from 'postgres';

// DATABASE_URL: the Supabase Postgres connection string (Project Settings ->
// Database). Keep it in GitHub/Vercel secrets or a local .env, never in git.
export function connect(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('DATABASE_URL is not set');
  return postgres(url, {
    max: Number(process.env.DB_POOL_MAX ?? 4),
    onnotice: () => {},
    // Supabase's transaction pooler (port 6543) does not support prepared statements.
    prepare: !/:6543\//.test(url),
  });
}

const chunks = (rows, n = 500) => Array.from({ length: Math.ceil(rows.length / n) }, (_, i) => rows.slice(i * n, i * n + n));

// Insert or update rows keyed by `key`. Columns come from the first row.
// `keep` lists columns left untouched on conflict.
export async function upsert(sql, table, rows, key, { keep = [], doNothing = false, touch = true } = {}) {
  if (!rows.length) return 0;
  const cols = Object.keys(rows[0]);
  const keys = [key].flat();
  const set = cols.filter((c) => !keys.includes(c) && !keep.includes(c));
  const [schema, name] = table.split('.');
  for (const part of chunks(rows)) {
    await sql`
      insert into ${sql(schema)}.${sql(name)} ${sql(part, cols)}
      on conflict (${sql(keys)}) ${
        doNothing || !set.length
          ? sql`do nothing`
          : sql`do update set ${sql.unsafe(set.map((c) => `"${c}" = excluded."${c}"`).join(', ') + (touch ? ', updated_at = now()' : ''))}`
      }`;
  }
  return rows.length;
}

// Record a job run in core.ingest_runs.
export async function track(sql, job, fn) {
  const [{ id }] = await sql`insert into core.ingest_runs (job) values (${job}) returning id`;
  try {
    const detail = await fn();
    await sql`update core.ingest_runs set finished_at = now(), ok = true, detail = ${sql.json(detail ?? {})} where id = ${id}`;
    return detail;
  } catch (e) {
    await sql`update core.ingest_runs set finished_at = now(), ok = false, detail = ${sql.json({ error: String(e.stack ?? e) })} where id = ${id}`;
    throw e;
  }
}

// After loading lines: each player's current team = team in their latest
// current-season game; active = appeared in a current-season box score.
// Roster moves (ingest/bios.mjs) win over older games: a trade (team_since)
// holds until he plays a game on or after that day, and a waived player
// (inactive_since) comes back only with a game after he was dropped.
export async function refreshPlayerTeams(sql, season) {
  await sql`
    update core.players p
    set team_id = l.team_id, is_active = true, inactive_since = null, updated_at = now()
    from (
      select distinct on (player_id) player_id, team_id, game_date
      from core.player_games
      where season = ${season}
      order by player_id, game_date desc
    ) l
    where p.player_id = l.player_id and (p.team_id is distinct from l.team_id or not p.is_active)
      and l.game_date >= coalesce(p.team_since, l.game_date)
      and (p.is_active or l.game_date > coalesce(p.inactive_since, l.game_date - 1))`;
}

// Rebuild derived tables (form-window sums). Run after any load.
export const refreshDerived = (sql) => sql`select core.refresh_derived()`;
