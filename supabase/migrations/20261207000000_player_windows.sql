-- Build step 2: per-player stat sums for each form window.
--
-- FP is linear, so the server stores raw sums and bonus counts per window and
-- each visitor's browser turns them into FP/G for their own scoring
-- (lib/scoring.mjs sumsFP / fpg).
--
-- win:
--   L3, L5, L7, L14  last N games played this regular season (DNPs skipped)
--   Season           whole current regular season
--   P1, P2           the two previous regular seasons (projection prior)
-- Regular season only: playoffs, play-in and the NBA Cup final never count.
-- dd counts every game with 2+ doubles (triple-doubles included), td 3+;
-- p40 counts every 40+ game (50+ included), p50 50+.
--
-- Refreshed by the ingest jobs: select core.refresh_derived();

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
         row_number() over (partition by l.player_id, l.season order by l.game_date desc, l.game_id desc) as rn
  from core.player_games l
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
       max(game_date) as last_date
from windowed
group by player_id, win;

create unique index player_windows_pk on core.player_windows (player_id, win);

create function core.refresh_derived() returns void language sql as $$
  refresh materialized view core.player_windows;
$$;
revoke all on function core.refresh_derived() from public;

create view public.player_windows as
  select player_id, win, season, gp, min, pts, fgm, fga, tpm, tpa, ftm, fta, oreb, dreb, reb,
         ast, stl, blk, tov, pf, tech, dd, td, p40, p50, last_date
  from core.player_windows;

revoke all on public.player_windows from public, anon, authenticated;
grant select on public.player_windows to anon, authenticated;
