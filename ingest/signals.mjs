// Box-score signals -> core.news_items: coach's-decision DNPs, big minutes
// drops and players moving into or out of the starting lineup, from games in
// the last `days` days (lib/news-items.mjs signalsFor). Display only.
//   node ingest/signals.mjs [--days 3]
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { connect, track, upsert } from './lib/db.mjs';
import { signalsFor } from '../lib/news-items.mjs';
import { etDate, addDays } from '../lib/news.mjs';

export async function boxSignals(sql, { days = 1, today = etDate() } = {}) {
  const since = addDays(today, -days);
  // Each player in a recent final game: his last 11 regular-season lines.
  const lines = await sql`
    with who as (
      select distinct l.player_id from core.player_games l join core.games g using (game_id)
      where g.status = 3 and l.game_date >= ${since}::date and l.season_type = 'regular'
    )
    select * from (
      select l.player_id, l.game_id, l.game_date::text as game_date, g.start_time as at, l.played, l.dnp_reason, l.starter, l.minutes,
             t.tricode as opp,
             row_number() over (partition by l.player_id order by l.game_date desc) as rn
      from core.player_games l
      join who using (player_id)
      join core.games g using (game_id)
      join core.teams t on t.team_id = case when g.home_team_id = l.team_id then g.away_team_id else g.home_team_id end
      where l.season_type = 'regular' and g.status = 3
    ) x where rn <= 11
    order by player_id, game_date desc`;
  const by = new Map();
  for (const l of lines) (by.get(l.player_id) ?? by.set(l.player_id, []).get(l.player_id)).push(l);
  const rows = [...by].flatMap(([pid, ls]) => signalsFor(pid, ls, since));
  await upsert(sql, 'core.news_items', rows, 'ext_id', { touch: false });
  return { players: by.size, signals: rows.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: o } = parseArgs({ options: { days: { type: 'string' } } });
  const sql = connect();
  try {
    console.log(JSON.stringify(await track(sql, 'signals', () => boxSignals(sql, { days: Number(o.days ?? 3) })), null, 1));
  } finally {
    await sql.end();
  }
}
