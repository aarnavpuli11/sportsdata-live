-- Fantasy-app player ids (Dec 6, 2026) for connected leagues (lib/league.mjs).
-- Sleeper's NBA player list has no ESPN or NBA ids, so ingest/sleeper-ids.mjs
-- matches it to core.players by name (team only to break ties) every night.
-- player_id is null when no single player matched: the site then shows the
-- name as "not on the board" instead of guessing.
create table core.player_ext_ids (
  source     text not null check (source in ('sleeper')),
  ext_id     text not null,
  name       text not null,
  team       text,                           -- the app's own team code, as given
  player_id  integer references core.players,
  updated_at timestamptz not null default now(),
  primary key (source, ext_id)
);
create index player_ext_ids_player_idx on core.player_ext_ids (player_id);
alter table core.player_ext_ids enable row level security;

-- Published: Sleeper rows plus ESPN ids already on core.players.
create view public.player_ext_ids as
  select source, ext_id, name, player_id from core.player_ext_ids
  union all
  select 'espn', espn_id::text, full_name, player_id from core.players where espn_id is not null;
revoke all on public.player_ext_ids from public, anon, authenticated;
grant select on public.player_ext_ids to anon, authenticated;
