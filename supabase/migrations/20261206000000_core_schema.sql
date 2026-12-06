-- StatLine Live: core data layer (build step 1).
--
-- Layout:
--   core.*   raw tables. Not exposed through the Supabase API; only the
--            ingest jobs (direct Postgres connection) read and write them.
--   public.* published read-only views for the site (anon key).
-- RLS is on for every table, with no policies for anon/authenticated, so even
-- if `core` were exposed by mistake the public key would read nothing.
--
-- IDs are NBA ids everywhere (team 1610612737.., player personId, game
-- '0022600123'), so live box scores and the nba_api backfill share one key space.

create schema if not exists core;
revoke all on schema core from public;

-- Teams -----------------------------------------------------------------
create table core.teams (
  team_id    integer primary key,
  tricode    text not null,
  city       text not null,
  name       text not null,
  espn_id    integer unique,                -- filled when ESPN injuries/news are mapped (step 5)
  updated_at timestamptz not null default now()
);

-- Players ---------------------------------------------------------------
create table core.players (
  player_id  integer primary key,            -- NBA personId (also the headshot id)
  first_name text not null default '',
  last_name  text not null default '',
  full_name  text not null,
  team_id    integer references core.teams,   -- current team (latest game seen)
  position   text,
  jersey     text,
  espn_id    integer unique,
  is_active  boolean not null default true,   -- on a 2026-27 roster
  first_season text,                          -- e.g. '2019-20', from career backfill
  updated_at timestamptz not null default now()
);
create index players_team_idx on core.players (team_id);

-- Games -----------------------------------------------------------------
-- season_type from the NBA game id prefix: 001 preseason, 002 regular season
-- (includes NBA Cup group + knockout games), 004 playoffs, 005 play-in,
-- 006 NBA Cup final (does not count in stats).
create table core.games (
  game_id      text primary key,
  season       text not null,                 -- '2026-27'
  season_type  text not null check (season_type in ('preseason','regular','allstar','playoffs','playin','cup_final')),
  game_date    date not null,                 -- US Eastern date
  start_time   timestamptz,
  home_team_id integer not null references core.teams,
  away_team_id integer not null references core.teams,
  home_score   smallint,
  away_score   smallint,
  status       smallint not null default 1 check (status in (1,2,3)),  -- 1 scheduled, 2 live, 3 final
  label        text,                          -- e.g. 'Emirates NBA Cup'
  boxscore_at  timestamptz,                   -- when player rows were last loaded
  updated_at   timestamptz not null default now()
);
create index games_season_date_idx on core.games (season, game_date);
create index games_home_idx on core.games (home_team_id, game_date);
create index games_away_idx on core.games (away_team_id, game_date);

-- Player game lines -------------------------------------------------------
-- One row per player per game, including DNPs (played = false), so the game
-- log can show them while averages skip them. Raw counting stats only: FP,
-- missed shots and double/triple-double flags are derived (step 2), so any
-- scoring change re-scores all history.
create table core.player_games (
  game_id     text not null references core.games on delete cascade,
  player_id   integer not null references core.players,
  team_id     integer not null references core.teams,
  season      text not null,
  season_type text not null,
  game_date   date not null,
  played      boolean not null,
  dnp_reason  text,                           -- e.g. 'INACTIVE_INJURY', 'DNP_COACH'
  dnp_detail  text,                           -- e.g. 'Left Shoulder Inflammation'
  starter     boolean,
  minutes     numeric(5,2),
  pts  smallint, fgm smallint, fga smallint, tpm smallint, tpa smallint,
  ftm  smallint, fta smallint, oreb smallint, dreb smallint, reb smallint,
  ast  smallint, stl smallint, blk smallint, tov smallint, pf smallint,
  tf   smallint,                              -- technical fouls; null in nba_api backfill rows
  source      text not null check (source in ('nba_cdn','nba_api')),
  updated_at  timestamptz not null default now(),
  primary key (game_id, player_id),
  check (played or minutes is null or minutes = 0)
);
create index player_games_player_idx on core.player_games (player_id, game_date desc);
create index player_games_season_idx on core.player_games (season, season_type);

-- Games each team played per past season (from the backfill); the base for
-- the career durability miss rate (step 3).
create table core.team_season_games (
  season      text not null,
  season_type text not null,
  team_id     integer not null references core.teams,
  games       smallint not null,
  primary key (season, season_type, team_id)
);

-- Job runs: audit trail, and the manual-refresh "once per 5 minutes" check.
create table core.ingest_runs (
  id          bigint generated always as identity primary key,
  job         text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  ok          boolean,
  detail      jsonb not null default '{}'
);
create index ingest_runs_job_idx on core.ingest_runs (job, started_at desc);

-- Lock everything down ---------------------------------------------------
alter table core.teams             enable row level security;
alter table core.players           enable row level security;
alter table core.games             enable row level security;
alter table core.player_games      enable row level security;
alter table core.team_season_games enable row level security;
alter table core.ingest_runs       enable row level security;

-- Published views (read-only for the public key) -------------------------
-- Views run with the owner's rights, so they can read core.* while anon
-- cannot. They expose only display columns.
create view public.teams as
  select team_id, tricode, city, name from core.teams;

create view public.players as
  select player_id, first_name, last_name, full_name, team_id, position, jersey, is_active
  from core.players;

create view public.games as
  select game_id, season, season_type, game_date, start_time,
         home_team_id, away_team_id, home_score, away_score, status, label
  from core.games;

create view public.player_games as
  select game_id, player_id, team_id, season, season_type, game_date, played,
         dnp_reason, dnp_detail, starter, minutes, pts, fgm, fga, tpm, tpa, ftm, fta,
         oreb, dreb, reb, ast, stl, blk, tov, pf, tf
  from core.player_games;

-- Supabase's default privileges grant everything on new public objects to
-- anon/authenticated; take that back and allow SELECT only.
revoke all on public.teams, public.players, public.games, public.player_games from public, anon, authenticated;
grant select on public.teams, public.players, public.games, public.player_games to anon, authenticated;
