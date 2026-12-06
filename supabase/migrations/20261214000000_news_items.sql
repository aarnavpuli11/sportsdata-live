-- News items (Dec 6, 2026): trade talk, early injury signals, practice and
-- lineup notes, and box-score signals, each with a confidence label and a
-- source link. Display only: nothing here feeds the status resolver or the
-- ranking (those read core.status_reports). See lib/news-items.mjs.
--   origin espn      ESPN's public NBA news feed (ingest/news-feed.mjs)
--   origin boxscore  minutes / starts / coach's-decision DNPs (ingest/signals.mjs)
--   origin paste     admin-confirmed posts from the news inbox
create table core.news_items (
  id          bigint generated always as identity primary key,
  player_id   integer references core.players,
  team_id     integer references core.teams,
  kind        text not null check (kind in ('trade','injury','practice','lineup','minutes','dnp','article')),
  confidence  text not null check (confidence in ('reported','rumor','signal')),
  source      text not null,                 -- 'ESPN', '@handle', 'Box score'
  tier        smallint check (tier between 1 and 3),
  headline    text not null check (length(headline) between 1 and 300),
  url         text,                          -- checked against lib/links.mjs before it is stored
  origin      text not null check (origin in ('espn','boxscore','paste')),
  ext_id      text unique,                   -- 'espn:<article>:p<player>', 'box:<game>:<player>:<kind>'; null for pastes
  report_id   bigint references core.status_reports on delete cascade,  -- paste that also set a status
  raw_text    text,                          -- pasted text; admin only
  reported_at timestamptz not null default now(),
  withdrawn   boolean not null default false,
  created_by  text,
  created_at  timestamptz not null default now(),
  check (player_id is not null or team_id is not null)
);
create index news_items_time_idx on core.news_items (reported_at desc);
create index news_items_player_idx on core.news_items (player_id, reported_at desc);

alter table core.news_items enable row level security;

-- Published: the last 14 days, withdrawn items and pasted text left out.
create view public.news_items as
  select id, player_id, team_id, kind, confidence, source, tier, headline, url, origin, reported_at
  from core.news_items
  where reported_at > now() - interval '14 days' and not withdrawn;
revoke all on public.news_items from public, anon, authenticated;
grant select on public.news_items to anon, authenticated;
