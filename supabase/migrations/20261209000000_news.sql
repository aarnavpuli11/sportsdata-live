-- Build step 5: injury feeds + news paste inbox.
--
-- Every status claim is kept as a report (official NBA injury report, ESPN,
-- or a pasted post the admin confirmed). A resolver (lib/news.mjs) turns the
-- active reports into core.player_status:
--   * newest wins among the official report and Tier 1/2 sources;
--   * ESPN and Tier 3 sources only fill gaps;
--   * an official "Out" covers that game only, unless another source has a
--     longer absence on file.
-- Pasted raw text stays here (admin only); the public sees status, tags,
-- handle and link.

-- Sources from the vault's Tracked-Sources.md. Unknown handles = Tier 3.
create table core.news_sources (
  handle text primary key check (handle = lower(handle)),  -- without '@'
  label  text not null,                                    -- display form, e.g. ShamsCharania
  tier   smallint not null check (tier between 1 and 3)
);
insert into core.news_sources (handle, label, tier)
select lower(h), h, t from (values
  ('ShamsCharania', 1), ('TheSteinLine', 1), ('ChrisBHaynes', 1), ('WindhorstESPN', 1), ('MarcJSpearsESPN', 1), ('mcten', 1),
  ('anthonyVslater', 2), ('JonKrawczynski', 2), ('IanBegley', 2), ('DaneMooreNBA', 2), ('rodboone', 2),
  ('DustinDopirak', 2), ('BrandonRahbar', 2), ('CAlmanza1007', 2), ('joe_mussatto', 2), ('therealBeede', 2),
  ('Underdog__NBA', 3), ('FantasyLabsNBA', 3), ('Rotoworld_BK', 3), ('BaskMonster', 3)
) v(h, t);

-- Official injury reports read so far (PDFs published every 15 minutes).
create table core.injury_reports (
  url          text primary key,
  published_at timestamptz not null,
  teams        integer[] not null default '{}',   -- teams with at least one listed player
  players      integer not null default 0,
  unmatched    jsonb,                              -- names we could not map to a player
  fetched_at   timestamptz not null default now()
);

create table core.status_reports (
  id          bigint generated always as identity primary key,
  player_id   integer not null references core.players,
  kind        text not null check (kind in ('nba_report', 'espn', 'paste')),
  source      text not null,            -- 'NBA injury report', 'ESPN', '@handle'
  tier        smallint not null check (tier between 0 and 3),   -- 0 = official report
  status      text check (status in ('Healthy','Probable','Questionable','Doubtful','Out','Min restriction','Rest')),
  return_date date,                     -- Out: first game date back; null = indefinite (season)
  game_only   boolean not null default false,   -- official Out: covers one game
  cap         smallint,
  tags        text[] not null default '{}',
  reason      text,                     -- official report reason (e.g. 'Injury/Illness - Left Ankle; Sprain')
  url         text,
  raw_text    text,                     -- pasted text; admin only
  reported_at timestamptz not null default now(),
  expires_at  timestamptz,              -- null = until replaced
  withdrawn   boolean not null default false,   -- admin took a paste back
  created_by  text,
  created_at  timestamptz not null default now()
);
create index status_reports_player_idx on core.status_reports (player_id, reported_at desc);
create index status_reports_kind_idx on core.status_reports (kind, expires_at);

-- Which report set the current status, for the site's "source" line.
alter table core.player_status add column tier smallint, add column url text, add column reported_at timestamptz;

-- Tags confirmed from a paste remember it, so the paste can be withdrawn.
alter table core.player_tags add column report_id bigint references core.status_reports on delete cascade;

alter table core.news_sources   enable row level security;
alter table core.injury_reports enable row level security;
alter table core.status_reports enable row level security;

-- Published views ------------------------------------------------------------
create or replace view public.player_status as
  select player_id, status, return_date, cap, updated_at, source, tier, url, reported_at from core.player_status;

-- Confirmed news posts from the last 14 days: no pasted text.
create view public.news as
  select r.id, r.player_id, r.source, r.tier, r.status, r.return_date, r.cap, r.tags, r.url, r.reported_at
  from core.status_reports r
  where r.kind = 'paste' and r.reported_at > now() - interval '14 days'
    and not r.withdrawn;

revoke all on public.player_status, public.news from public, anon, authenticated;
grant select on public.player_status, public.news to anon, authenticated;
