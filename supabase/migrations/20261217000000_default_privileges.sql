-- Security audit (Dec 7, 2026). Supabase's default privileges give the public
-- roles rights on every new object created in `public` (TRUNCATE, REFERENCES,
-- TRIGGER on tables; EXECUTE on functions). Every migration so far revokes
-- them and grants SELECT on purpose; this removes the defaults at the source,
-- so a future migration that forgets its `revoke` still exposes nothing.
-- Existing grants (SELECT on the published views) are unchanged.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, public;
