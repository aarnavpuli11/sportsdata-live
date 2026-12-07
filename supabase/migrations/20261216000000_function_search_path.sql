-- Supabase security advisor (Dec 7, 2026): pin the search path of the two
-- maintenance functions so a caller's search_path can never change which
-- tables they touch. Both already name every table in full (core.*).
alter function core.refresh_derived() set search_path = '';
alter function core.prune_ranking_runs() set search_path = '';
