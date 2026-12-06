-- Build step 3: ranking inputs, run history, "why it moved".
--
-- A ranking run stores each player's scoring-independent inputs (window sums,
-- games left, status, tags, durability) plus value and rank under the site
-- default scoring. Browsers re-score the latest run and the runs from 24 h
-- and 7 days earlier under the visitor's own scoring (lib/ranking.mjs), so
-- rank deltas and "why it moved" work for any scoring.
-- Identical inputs are stored once (content hash), so frequent runs stay small.

-- Current health status per player (written by step 5: injury feeds + paste inbox).
create table core.player_status (
  player_id   integer primary key references core.players,
  status      text not null check (status in ('Healthy','Probable','Questionable','Doubtful','Out','Min restriction','Rest')),
  return_date date,          -- Out: expected return; null = indefinite = season
  cap         smallint,      -- Min restriction: minutes cap; null = unknown
  source      text,          -- 'nba_report', 'espn', '@handle' ...
  updated_at  timestamptz not null default now()
);

-- News role tags; each lasts until the player's team has played 5 games
-- (counting a game on added_on).
create table core.player_tags (
  id         bigint generated always as identity primary key,
  player_id  integer not null references core.players,
  tag        text not null check (tag in ('starting','min_up','bench','min_down')),
  added_on   date not null default (now() at time zone 'America/New_York')::date,
  source     text,
  created_at timestamptz not null default now()
);
create index player_tags_player_idx on core.player_tags (player_id, added_on desc);

create view core.active_tags as
  select t.player_id, t.tag, t.added_on, t.source
  from core.player_tags t
  join core.players p using (player_id)
  where (select count(*) from core.games g
         where g.status = 3 and g.game_date >= t.added_on
           and p.team_id in (g.home_team_id, g.away_team_id)) < 5;

-- Durability: miss rate over the player's last 3 regular seasons in the league
-- (games played / games of the team they played most for that season).
-- Rookies have no row; the engine gives them the median r of players who
-- averaged 25+ minutes over these seasons (bench players inflate the overall
-- median: stats.nba.com logs have no coach's-decision DNPs, so a healthy
-- scratch counts as a missed game).
create view core.player_durability as
with cur as (
  select max(season) as season from core.games where season_type = 'regular'
),
past as (
  select y, y || '-' || right((y + 1)::text, 2) as season
  from cur, generate_series(left(cur.season, 4)::int - 3, left(cur.season, 4)::int - 1) as y
),
pl as (
  select p.player_id,
         coalesce(left(p.first_season, 4)::int,
                  (select min(left(g.season, 4)::int) from core.player_games g where g.player_id = p.player_id)) as first_y
  from core.players p where p.is_active
),
gp as (
  select player_id, season, count(*) filter (where played) as gp,
         sum(minutes) filter (where played) as min,
         mode() within group (order by team_id) as team_id
  from core.player_games where season_type = 'regular'
  group by player_id, season
),
season_max as (
  select season, max(games) as games from core.team_season_games where season_type = 'regular' group by season
)
select pl.player_id,
       count(*)::int as seasons,
       greatest(0, 1 - sum(coalesce(gp.gp, 0))::numeric / nullif(sum(coalesce(t.games, m.games)), 0))::real as r,
       (sum(gp.min) / nullif(sum(gp.gp), 0))::real as mpg
from pl
join past on past.y >= pl.first_y
left join gp on gp.player_id = pl.player_id and gp.season = past.season
left join core.team_season_games t on t.season = past.season and t.season_type = 'regular' and t.team_id = gp.team_id
left join season_max m on m.season = past.season
group by pl.player_id
having sum(coalesce(t.games, m.games)) > 0;

-- Run history ----------------------------------------------------------------
create table core.ranking_runs (
  id      bigint generated always as identity primary key,
  run_at  timestamptz not null default now(),
  kind    text not null,            -- 'nightly', 'injury', 'manual', 'ingest'
  season  text not null,
  players integer not null default 0
);
create index ranking_runs_at_idx on core.ranking_runs (run_at desc);

create table core.ranking_inputs (
  hash  text primary key,           -- sha1 of the input JSON
  input jsonb not null
);

create table core.ranking_entries (
  run_id     bigint not null references core.ranking_runs on delete cascade,
  player_id  integer not null references core.players,
  input_hash text not null references core.ranking_inputs,
  value      real not null,         -- site default scoring
  rank       smallint,              -- site default; null = not eligible
  primary key (run_id, player_id)
);
create index ranking_entries_hash_idx on core.ranking_entries (input_hash);

-- Keep every run for 8 days, then the last run of each (Eastern) day for 30
-- days; drop the rest and any inputs no run uses.
create function core.prune_ranking_runs() returns void language sql as $$
  delete from core.ranking_runs r
  where r.run_at < now() - interval '30 days'
     or (r.run_at < now() - interval '8 days'
         and r.id <> (select r2.id from core.ranking_runs r2
                      where (r2.run_at at time zone 'America/New_York')::date = (r.run_at at time zone 'America/New_York')::date
                      order by r2.run_at desc limit 1));
  delete from core.ranking_inputs i
  where not exists (select 1 from core.ranking_entries e where e.input_hash = i.hash);
$$;
revoke all on function core.prune_ranking_runs() from public;

alter table core.player_status   enable row level security;
alter table core.player_tags     enable row level security;
alter table core.ranking_runs    enable row level security;
alter table core.ranking_inputs  enable row level security;
alter table core.ranking_entries enable row level security;

-- Published views ------------------------------------------------------------
create view public.ranking_runs as
  select id, run_at, kind, season, players from core.ranking_runs;

-- The runs the site compares: latest ('now'), the latest at least 24 h older
-- ('d1') and at least 7 days older ('d7').
create view public.ranking_snapshots as
with latest as (
  select id, run_at from core.ranking_runs order by run_at desc limit 1
),
slots as (
  select 'now' as slot, id from latest
  union all
  select 'd1', (select r.id from core.ranking_runs r, latest l
                where r.run_at <= l.run_at - interval '24 hours' order by r.run_at desc limit 1)
  union all
  select 'd7', (select r.id from core.ranking_runs r, latest l
                where r.run_at <= l.run_at - interval '7 days' order by r.run_at desc limit 1)
)
select s.slot, r.id as run_id, r.run_at, e.player_id, e.value, e.rank, i.input
from slots s
join core.ranking_runs r on r.id = s.id
join core.ranking_entries e on e.run_id = s.id
join core.ranking_inputs i on i.hash = e.input_hash;

create view public.player_status as
  select player_id, status, return_date, cap, updated_at from core.player_status;

create view public.player_tags as
  select player_id, tag, added_on from core.active_tags;

revoke all on public.ranking_runs, public.ranking_snapshots, public.player_status, public.player_tags
  from public, anon, authenticated;
grant select on public.ranking_runs, public.ranking_snapshots, public.player_status, public.player_tags
  to anon, authenticated;
