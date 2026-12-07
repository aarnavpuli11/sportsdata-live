-- Shot locations for the player page's shot chart (v1.4.0, Dec 7, 2026).
-- One row per field-goal attempt, from the NBA CDN play-by-play feed
-- (ingest/run.mjs, next to the box scores). x, y = the feed's xLegacy /
-- yLegacy: tenths of a foot from the rim, x across the court, y toward half
-- court. Zones (restricted area, paint, mid-range, corner 3, above the break)
-- are worked out from x, y and `three` in lib/shots.mjs, so a zone rule
-- change needs no reload. Current season onward only: the nba_api career
-- backfill has no shot locations.
create table if not exists core.player_shots (
  game_id     text not null references core.games on delete cascade,
  action_no   integer not null,                -- the feed's actionNumber
  player_id   integer not null references core.players,
  team_id     integer not null references core.teams,
  season      text not null,
  season_type text not null,
  game_date   date not null,
  period      smallint,
  x           smallint not null,
  y           smallint not null,
  made        boolean not null,
  three       boolean not null,
  primary key (game_id, action_no)
);
create index if not exists player_shots_player_idx on core.player_shots (player_id, season);
alter table core.player_shots enable row level security;

-- When the play-by-play was last read for this game (null = not yet).
alter table core.games add column if not exists shots_at timestamptz;

create or replace view public.player_shots as
  select game_id, player_id, team_id, season, season_type, game_date, period, x, y, made, three
  from core.player_shots;
revoke all on public.player_shots from public, anon, authenticated;
grant select on public.player_shots to anon, authenticated;
