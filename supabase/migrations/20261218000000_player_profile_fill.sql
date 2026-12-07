-- Fuller, current player profiles (Dec 7, 2026).
-- 1. The NBA's own player index (stats.nba.com, read from the laptop by
--    ingest/nba-index.mjs): official height and weight, country, and the
--    team a player came from when he did not play college ball (pre_nba,
--    e.g. "Mega Basket", "Overtime Elite").
-- 2. Roster moves from ESPN's rosters (ingest/bios.mjs, nightly):
--    team_since = the day a roster put him on his current team, so a traded
--    player is not moved back by his last box score for the old team;
--    inactive_since = the day he dropped off every roster (waived), so his
--    old box scores do not mark him active again until he plays a new game.
alter table core.players add column if not exists pre_nba text;
alter table core.players add column if not exists country text;
alter table core.players add column if not exists nba_height text;      -- NBA format, e.g. 6-9
alter table core.players add column if not exists nba_weight text;      -- pounds, e.g. 250
alter table core.players add column if not exists nba_checked_at timestamptz;
alter table core.players add column if not exists team_since date;
alter table core.players add column if not exists inactive_since date;

-- Same columns as before, new ones at the end.
create or replace view public.players as
  select player_id, first_name, last_name, full_name, team_id, position, jersey, is_active, photo,
         first_season, birth_date, height, weight, college, birthplace,
         draft_year, draft_round, draft_pick, draft_team, draft_checked_at is not null as draft_checked,
         pre_nba, country, nba_height, nba_weight
  from core.players;
grant select on public.players to anon, authenticated;
