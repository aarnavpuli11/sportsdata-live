-- Scoring categories the fantasy apps have and the site did not (v1.8.2):
-- games started, team wins, flagrant fouls, ejections, times fouled out,
-- quadruple-doubles, 15+ assist and 20+ rebound games.
--
-- Flagrants and ejections are not in the NBA box score; ingest/run.mjs counts
-- them from the play-by-play. null = not read (every season before 2026-27).
alter table core.player_games add column ff smallint, add column ej smallint;
-- When a game's flagrants and ejections were read (null = still to do).
alter table core.games add column fouls_at timestamptz;

create or replace view public.player_games as
  select game_id, player_id, team_id, season, season_type, game_date, played,
         dnp_reason, dnp_detail, starter, minutes, pts, fgm, fga, tpm, tpa, ftm, fta,
         oreb, dreb, reb, ast, stl, blk, tov, pf, tf, ff, ej
  from core.player_games;

-- Same windows as before (20261207000000_player_windows.sql) with the new
-- sums. A materialized view cannot gain columns, so it is rebuilt.
--   gs   games started (on file from 2026-27)
--   tw   games he played that his team won
--   dq   games with 6+ personal fouls
--   qd   games with 4+ doubles (also counted in dd and td)
drop view public.player_windows;
drop materialized view core.player_windows;
create materialized view core.player_windows as
with cur as (
  select max(season) as season from core.games where season_type = 'regular'
),
seasons as (
  select season as cur,
         (left(season, 4)::int - 1) || '-' || right((left(season, 4)::int)::text, 2)     as p1,
         (left(season, 4)::int - 2) || '-' || right((left(season, 4)::int - 1)::text, 2) as p2
  from cur
),
lines as (
  select l.*,
         case l.season when s.cur then 'cur' when s.p1 then 'P1' when s.p2 then 'P2' end as tag,
         ((l.pts >= 10)::int + (l.reb >= 10)::int + (l.ast >= 10)::int + (l.stl >= 10)::int + (l.blk >= 10)::int) as dbl,
         case when g.home_team_id = l.team_id then g.home_score > g.away_score else g.away_score > g.home_score end as won,
         row_number() over (partition by l.player_id, l.season order by l.game_date desc, l.game_id desc) as rn
  from core.player_games l
  join core.games g using (game_id)
  cross join seasons s
  where l.played and l.season_type = 'regular' and l.season in (s.cur, s.p1, s.p2)
),
windowed as (
  select w.win, l.*
  from lines l
  join (values ('L3', 3, 'cur'), ('L5', 5, 'cur'), ('L7', 7, 'cur'), ('L14', 14, 'cur'),
               ('Season', null, 'cur'), ('P1', null, 'P1'), ('P2', null, 'P2')) as w(win, n, tag)
    on w.tag = l.tag and (w.n is null or l.rn <= w.n)
)
select player_id, win, min(season) as season,
       count(*)::int                       as gp,
       coalesce(sum(minutes), 0)::numeric(7,2) as min,
       coalesce(sum(pts), 0)::int  as pts,  coalesce(sum(fgm), 0)::int as fgm, coalesce(sum(fga), 0)::int as fga,
       coalesce(sum(tpm), 0)::int  as tpm,  coalesce(sum(tpa), 0)::int as tpa,
       coalesce(sum(ftm), 0)::int  as ftm,  coalesce(sum(fta), 0)::int as fta,
       coalesce(sum(oreb), 0)::int as oreb, coalesce(sum(dreb), 0)::int as dreb, coalesce(sum(reb), 0)::int as reb,
       coalesce(sum(ast), 0)::int  as ast,  coalesce(sum(stl), 0)::int as stl, coalesce(sum(blk), 0)::int as blk,
       coalesce(sum(tov), 0)::int  as tov,  coalesce(sum(pf), 0)::int as pf,  coalesce(sum(tf), 0)::int as tech,
       count(*) filter (where dbl >= 2)::int  as dd,
       count(*) filter (where dbl >= 3)::int  as td,
       count(*) filter (where pts >= 40)::int as p40,
       count(*) filter (where pts >= 50)::int as p50,
       count(*) filter (where starter)::int   as gs,
       count(*) filter (where won)::int       as tw,
       coalesce(sum(ff), 0)::int as ff, coalesce(sum(ej), 0)::int as ej,
       count(*) filter (where pf >= 6)::int   as dq,
       count(*) filter (where dbl >= 4)::int  as qd,
       count(*) filter (where ast >= 15)::int as a15,
       count(*) filter (where reb >= 20)::int as r20,
       max(game_date) as last_date
from windowed
group by player_id, win;

create unique index player_windows_pk on core.player_windows (player_id, win);
revoke all on core.player_windows from public, anon, authenticated;

create view public.player_windows as
  select player_id, win, season, gp, min, pts, fgm, fga, tpm, tpa, ftm, fta, oreb, dreb, reb,
         ast, stl, blk, tov, pf, tech, dd, td, p40, p50, gs, tw, ff, ej, dq, qd, a15, r20, last_date
  from core.player_windows;

revoke all on public.player_windows from public, anon, authenticated;
grant select on public.player_windows to anon, authenticated;
