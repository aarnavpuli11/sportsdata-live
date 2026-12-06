-- Build step 7: Obsidian vault sync.
-- The site's copy of the two notes that sync both ways with the vault
-- (Tracked-Sources.md, Scoring-and-Rules.md). The laptop script
-- (scripts/vault-sync.mjs) reads and writes them through /api/sync with a
-- sync token; saving Tracked-Sources.md also rebuilds core.news_sources.
create table core.vault_docs (
  name       text primary key check (name in ('Tracked-Sources.md', 'Scoring-and-Rules.md')),
  body       text not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default 'site'
);
alter table core.vault_docs enable row level security;
