# SportsData Live: Claude Code context

The site is called **SportsData Live** (renamed from "Fantasy Hoops Live", then "StatLine Live", both on Dec 6, 2026; the folder was renamed to `sportsdata-live` on Dec 6, 2026; internal ids such as `sl-` storage keys keep old names). The name lives in `lib/brand.mjs`. This folder continues a claude.ai chat (Dec 5–6, 2026) in which Aarnav and Claude specced and prototyped a fantasy basketball rankings website. Read this file and `SPEC.md` before changing anything.

## What exists now
- The site: a Next.js app in `app/` on real data (run locally with `npm run dev:db` + `npm run dev`, then http://localhost:3000). Supabase project `zfwefpdinaslzbjonnko` (us-west-2) is live with data (Dec 7); GitHub Actions `jobs` workflow is on with the `DATABASE_URL` secret. Vercel project `sportsdata-live` (Hobby, 5 production env vars) connected to the GitHub repo since Dec 7 (v1.3.8): every push to `main` deploys to production, so push only what is ready to go live; address https://sportsdata-live.vercel.app (Dec 7, Aarnav's call: free, no custom domain).
- `index.html`: the original single-file prototype with 150 invented sample players, kept for reference; the live UI is ported from it into `app/board/ui.mjs`.
- Data layer (step 1): `supabase/migrations/`, `ingest/`, `backfill/`, `test/smoke.mjs`. See docs/DEVELOPMENT.md "Data layer". `npm test` runs it all against a temporary Postgres.
- `SPEC.md`: the full agreed specification (scoring math, ranking engine, data sources, hosting, safety, Obsidian sync).
- Live spec doc (editable, the master copy): https://claude.ai/artifact/D1TK5ydi9wiCVbsuPLMBHH
- Hosted prototype (private to Aarnav): https://claude.ai/artifact/TSskxV1Q8sLECXArW4RYgY

## Key decisions (do not change without asking Aarnav)
- Free ($0/month), public, read-only site; one admin login (2FA) for inbox, settings, refresh.
- Hosting: Vercel Hobby (non-commercial only) at https://sportsdata-live.vercel.app (address in `lib/brand.mjs` `SITE_URL`), Supabase free Postgres + auth, GitHub Actions for schedules.
- Rank = rest-of-season value = projected FP/G × (1 + news adj) × expected share of remaining games played.
- Projection: 50% season / 30% L14 / 20% L5, plus a fading past-season prior (65% last season + 35% season before), weight = max(0, 1 − GP/25).
- Health: expected-games-missed. Out indefinitely = out for the season until a return date appears. Durability: + 0.5 × last-3-season miss rate × remaining games, capped 15%.
- Every stat's points are editable by every visitor, any number (e.g. 100 per 3-pointer), saved in their browser. Presets: ESPN + bonuses (site default), ESPN, ESPN classic, Sleeper (guide values; Sleeper doesn't publish), Yahoo points, Yahoo High Score, NBA official, FanDuel, DraftKings. CBS and Fantrax start blank (no published default).
- Analytics (Dec 7, v1.3.7, Aarnav's call): cookieless Vercel Web Analytics via `app/analytics.jsx` (hash pages counted as paths, players grouped as `/player-[id]`, never on admin pages); the Privacy Policy describes it.
- X/news: manual paste inbox (no paid X API). Tracked handles and tiers are in the vault's `Tracked-Sources.md`.
- Data: ESPN public endpoints + NBA CDN box scores in the cloud; one-time nba_api career backfill of all active players run from the laptop (stats.nba.com blocks cloud IPs).
- Headshots: real NBA headshots from `https://cdn.nba.com/headshots/nba/latest/260x190/{nbaId}.png`. The NBA swaps the file at that "latest" address when new photos come out, so no update job is needed. Drawn figure is the fallback. These images belong to the NBA: hot-link only (never copy/re-host), keep the site non-commercial, and remove them if the NBA objects (set `HEADSHOTS = false` in `app/board/ui.mjs`). The CDN tells browsers to re-check every 12 h, so photo updates show within a day. Players with no NBA photo get initials, not the silhouette (`ingest/photos.mjs`, nightly, HEAD requests only).
- Look (v1.1.0 "obsidian glass", Dec 6, Aarnav's call, replacing the unslop look): #0B0C0E/#101215 canvas with a soft vignette and faint architectural curves, every section a smoked-glass card (rgba(24,26,31,.72), 16px blur, 1px hairline, top specular edge), monochrome accents (white pills, white/silver chart lines); blue only where it means something (Official chip, lock call); semantic status colours unchanged; light theme mirrors it. Motion 160–200 ms on cubic-bezier(.22,1,.36,1), tables/sorting instant, all off under prefers-reduced-motion. Inter + JetBrains Mono; one nav (sidebar). Board = "Build. Manage. Win." overview (hero, summary strip, widgets; league-only widgets show a connected Sleeper or public ESPN league, else empty states with a Connect button) → trend chart → injury/news wire → player cards; Rankings = dense table.

## Obsidian vault rules (from the vault's own CLAUDE.md)
- Vault: `C:\Users\Aarnav Puli\Desktop\aarnav's vault`, project folder `01-Projects/Fantasy-Basketball/`.
- Never touch `.obsidian/`. Never rename files or break `[[wikilinks]]` without asking.
- New notes: concise bullets with YAML frontmatter.
- App code lives here in `Projects/sportsdata-live`, never in the vault.

## Next build steps (from SPEC.md, build phases 2–9)
1. ~~Supabase schema + ESPN/NBA CDN ingest + one-time laptop career backfill.~~ Built Dec 6 (see docs/DEVELOPMENT.md "Data layer"); not yet pointed at a real Supabase project. ESPN mapping moved to step 5.
2. ~~Scoring profiles + FP recompute + rolling windows + badges.~~ Built Dec 6: `lib/scoring.mjs` + `core.player_windows` (see docs/DEVELOPMENT.md). The prototype `index.html` still has its own copy of the scoring code until step 4.
3. ~~Ranking engine with run history and "why it moved" explanations.~~ Built Dec 6: `lib/ranking.mjs` + `ingest/rank.mjs` + rankings migration (see docs/DEVELOPMENT.md). Rookies' durability = median miss rate of players averaging 25+ MPG (~21%), not the whole-league median (~31%, inflated by bench DNPs) — Aarnav's call, Dec 6.
4. ~~Next.js app (port the prototype's look from `index.html`), admin login.~~ Built Dec 6 (see docs/DEVELOPMENT.md "Website"). Admin login is untested end to end until the Supabase project exists.
5. ~~News: injury report polling + paste inbox parser with confirm cards.~~ Built Dec 6: `ingest/injuries.mjs` (official NBA injury report PDF + ESPN), `lib/news.mjs` (resolver + paste parser), admin inbox (see docs/DEVELOPMENT.md). Admin inbox untested in a browser until the Supabase login exists.
6. ~~GitHub Actions schedules (one `live` job 10 AM–3 AM ET, every 15 min 7 PM–1 AM and every 30 min otherwise, the most the 2,000 free Actions minutes allow: injuries, plus box scores of finished games from noon; nightly 4 AM ET full re-rank).~~ Schedule changed Dec 6 at Aarnav's request (was injuries every 30 min + game-night hourly 7 PM–2 AM). Built Dec 6: `.github/workflows/jobs.yml` + `ingest/scheduled.mjs` (see docs/DEVELOPMENT.md). Needs the repo on GitHub with a `DATABASE_URL` secret.
7. ~~Windows Task Scheduler vault sync script (hourly).~~ Built Dec 6: `scripts/vault-sync.mjs`, `/api/sync`, `scripts/install-vault-sync.ps1` (see docs/DEVELOPMENT.md). Tested on a copy of the vault; not scheduled yet (needs the deployed site URL). Player notes come from files Aarnav creates in `Players/` (site stars are browser-only).
8. ~~Terms, Privacy, security headers, security review before going public.~~ Built Dec 6 (see docs/DEVELOPMENT.md "Security and legal"). `CONTACT` in `lib/legal.mjs` is Aarnav's Contact page email (his call, Dec 7).
9. ~~Verify 10 games' FP against ESPN by hand.~~ Done Dec 6: `npm run verify-espn` → `VERIFY-ESPN.md`, 212/212 lines identical.

Batch 3 (historical & trend analytics) built Dec 6: All-time page (`#legends`, `lib/history.mjs`), benchmarks and Durability & rookies page (`#durability`, `lib/benchmarks.mjs`); see docs/DEVELOPMENT.md "Historical and trend analytics". The historical box scores were typed in by hand: spot-check them before launch.

Batch 4 (layout, navigation & profiles) built Dec 6: sidebar toggle, one custom dropdown for every picker, decluttered Board, player bios from ESPN (`ingest/bios.mjs`, nightly) with a generated Player story, Most viewed, Stat nuggets, export (copy / CSV / PNG); see docs/DEVELOPMENT.md "Layout, navigation and profiles".

Batch 5 (visual polish, sidebar HUD groups + utility rail, light/dark themes, glass, motion, Contact page; times of day show in the visitor's own zone with a label while slates and the lock-in week stay on the Eastern calendar, Aarnav's call Dec 6) built Dec 6; see docs/DEVELOPMENT.md. The Contact page shows Aarnav's real email and phone (`lib/contact.mjs`), at his request.

Batch 6 (Dec 6): light-mode section outlines, a motion pass, and news items (trade talk, early injury signals, box-score signals) labelled Official / Reported / Rumor / Box-score signal with source links; see docs/DEVELOPMENT.md. Aarnav's calls: items are display only (never move the ranking), and the link allowlist (`lib/links.mjs`) is x.com posts, NBA report PDFs, ESPN, nba.com, The Athletic and HoopsHype.

v1.1.1 (Dec 6): Contact form fix (class `.cform`; `.cf` belongs to the news label chips), sidebar and page open/close motion, CHANGELOG.md for every version. Releases are tagged `vX.Y.Z` with a matching GitHub release (`gh` is signed in on the laptop); add each version to CHANGELOG.md.

Connected leagues (Dec 6, Aarnav approved the plan): Sleeper by username and public ESPN by league ID, no visitor accounts, saved in the browser (`sl-leagues`); `/api/league`, `lib/league.mjs`, `core.player_ext_ids` + nightly `ingest/sleeper-ids.mjs`; Leagues side panel (no new page), Starred | League roster toggle on My Team, projected finish for points leagues only; private ESPN leagues are never read with cookies. See docs/DEVELOPMENT.md "Connected leagues". Not yet checked against a real public ESPN league or a real Sleeper username.

v1.5.0 (Dec 7): GitHub's Actions cron has never fired for this private repo, so Vercel's `jobs-backup` schedule (`/api/jobs/backup`) starts every live and nightly run as a workflow_dispatch; the nightly sweep starts from 4:15 AM ET. The box-score load no longer waits for the NBA schedule file to say final: a game 2+ hours past tip-off is read from its box score directly (`ingest/run.mjs`).

All build steps are done. Deploy = push the release commit to `main` (Vercel builds it from GitHub); `vercel deploy --prod` from a clean checkout of the tag still works as a fallback. Then set `STATLINE_SYNC_TOKEN` for the vault sync (the token is `SYNC_TOKEN` in `.env`).
