-- Player bios for the profile drawer: birth date, size, college, birthplace
-- and draft, from ESPN's public roster and athlete endpoints (ingest/bios.mjs).
-- null = not known yet. draft_checked_at set + draft_year null = undrafted.
alter table core.players add column if not exists birth_date date;
alter table core.players add column if not exists height text;            -- ESPN display, e.g. 6' 9"
alter table core.players add column if not exists weight text;            -- e.g. 250 lbs
alter table core.players add column if not exists college text;
alter table core.players add column if not exists birthplace text;        -- e.g. Akron, OH
alter table core.players add column if not exists draft_year integer;
alter table core.players add column if not exists draft_round integer;
alter table core.players add column if not exists draft_pick integer;
alter table core.players add column if not exists draft_team text;        -- ESPN abbreviation at the time
alter table core.players add column if not exists bio_checked_at timestamptz;
alter table core.players add column if not exists draft_checked_at timestamptz;

create or replace view public.players as
  select player_id, first_name, last_name, full_name, team_id, position, jersey, is_active, photo,
         first_season, birth_date, height, weight, college, birthplace,
         draft_year, draft_round, draft_pick, draft_team, draft_checked_at is not null as draft_checked
  from core.players;
grant select on public.players to anon, authenticated;
