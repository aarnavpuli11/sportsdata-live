-- Headshot flag: false when the NBA CDN serves its grey silhouette for this
-- player (no real photo yet), so the site shows initials instead.
-- null = not checked yet (the site tries the photo). Set by ingest/photos.mjs.
alter table core.players add column if not exists photo boolean;
alter table core.players add column if not exists photo_checked_at timestamptz;

create or replace view public.players as
  select player_id, first_name, last_name, full_name, team_id, position, jersey, is_active, photo
  from core.players;
