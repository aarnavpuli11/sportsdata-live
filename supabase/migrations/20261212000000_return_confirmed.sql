-- Return dates: only a date a source actually confirmed is shown as one.
-- ESPN's returnDate is an estimate, an official-report "Out" covers one game,
-- and a timeframe in a post ("re-evaluated in two weeks") is a guess; those
-- keep their date for the ranking's expected games missed but the site shows
-- "return not confirmed" instead of "Out until <date>".
alter table core.status_reports add column return_confirmed boolean not null default false;
alter table core.player_status  add column return_confirmed boolean not null default false;

-- New columns go last so the views can be replaced in place.
create or replace view public.player_status as
  select player_id, status, return_date, cap, updated_at, source, tier, url, reported_at, return_confirmed from core.player_status;

create or replace view public.news as
  select r.id, r.player_id, r.source, r.tier, r.status, r.return_date, r.cap, r.tags, r.url, r.reported_at, r.return_confirmed
  from core.status_reports r
  where r.kind = 'paste' and r.reported_at > now() - interval '14 days'
    and not r.withdrawn;
