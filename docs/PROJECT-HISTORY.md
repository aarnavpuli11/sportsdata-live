# SportsData Live: project history, plan and build record

Covers everything planned and built from the first prototype (Dec 5, 2026) to release v1.1.1 (Dec 6, 2026). Repository: https://github.com/aarnavpuli11/sportsdata-live

## Summary

SportsData Live is a free, public, read-only website that ranks every NBA player by rest-of-season fantasy value, under scoring rules each visitor can edit. All nine planned build steps and four extra batches are built and tested on real NBA data, and the site runs on this laptop. It is not on the internet yet: going live needs a Supabase project, a Vercel project and a `DATABASE_URL` secret on GitHub, all under Aarnav's accounts. The current release is v1.1.1. Every version has a git tag and a GitHub release; [CHANGELOG.md](../CHANGELOG.md) lists what each one changed.

- Cost target: $0 a month (Vercel Hobby, Supabase free tier, GitHub Actions free minutes).
- Data: ESPN public endpoints, NBA CDN box scores and the official NBA injury report, plus a one-time career backfill from stats.nba.com run on the laptop.
- Accuracy check: 212 of 212 player lines from 10 games matched ESPN's own fantasy points exactly.
- Tests: `npm test` runs unit tests and a full smoke test against a temporary Postgres database. It passed at every release.

## Timeline

| When | What happened |
| --- | --- |
| Dec 5, 2026 | Planning chat on claude.ai: the spec was agreed and a single-file prototype (`index.html`, 150 invented sample players) was built to settle the look and the features. The spec lives as an editable artifact (the master copy) and as `SPEC.md` in the repo. |
| Dec 6, morning | The work moved to this folder and Claude Code. Build steps 1 to 9 were built in order (data layer, scoring, ranking, website, news, schedules, vault sync, security, ESPN check). |
| Dec 6 | Batches 3, 4 and 5: historical analytics, layout and player profiles, visual polish, themes and the Contact page. The site was renamed from "Fantasy Hoops Live" to "StatLine Live" and then to "SportsData Live". |
| Dec 6, 11:59 to 12:06 | First commit (90 files), `.env.example` and docs fixes, tagged v1.0.0 and pushed to GitHub. |
| Dec 6, 12:56 | v1.0.1: site icons from the basketball logo; the Next.js dev badge hidden. |
| Dec 6, 15:39 | v1.0.2: batch 6, labelled news (Official, Reported, Rumor, Box-score signal), light-mode outlines and a motion pass. |
| Dec 6, 16:19 | v1.1.0: the obsidian glass redesign, the Board overview, sharper portraits, the new Compare, header search results and the dropdown fix. |
| Dec 6, evening | This document added. v1.1.1: Contact form fix, sidebar and page open/close motion, CHANGELOG for every version. |

## Decisions that shape everything

These were agreed during planning and are recorded in `CLAUDE.md`. They are not changed without Aarnav's say.

| Area | Decision |
| --- | --- |
| Price and access | Free, public and read-only for visitors. One admin login (email, password and an authenticator-app code) for the news inbox, settings and manual refresh. |
| Hosting | Vercel Hobby (non-commercial use only, free `*.vercel.app` address), Supabase free Postgres and auth, GitHub Actions for schedules. |
| What a rank means | Rest-of-season value: projected fantasy points per game × (1 + news adjustment) × the share of remaining games the player is expected to play. |
| Projection | 50% season, 30% last 14 days, 20% last 5 games, plus a prior from past seasons (65% last season, 35% the season before) that fades out by game 25. |
| Health | Expected games missed. "Out indefinitely" counts as out for the season until a return date appears. Durability adds half the player's last-3-season miss rate, capped at 15%. |
| Scoring | Every visitor can set any number of points for every stat (for example 100 per 3-pointer), saved only in their browser. Site default: ESPN points plus double-double +3 and triple-double +5. |
| News from X | A manual paste inbox for the admin. No paid X API. |
| Headshots | Real NBA photos hot-linked from the NBA CDN, never copied. Initials when a player has no photo. Removed if the NBA objects (`HEADSHOTS = false`). |
| Eligibility | 5+ games and 15+ minutes per game to be ranked; a toggle shows everyone. |
| League data | The site has no league connection. League-only widgets show "No league connected" until a source is chosen (Aarnav's call, Dec 6). |
| News items | Trade talk, rumors and box-score signals are display only. They never move a ranking (Aarnav's call, Dec 6). |

## How the site works

Data moves in one direction:

1. **Collect.** Jobs read NBA CDN box scores, ESPN feeds and the official injury report PDF, and write them to Postgres (Supabase in production, a local PGlite database during development).
2. **Summarise.** After each load the database rebuilds per-player stat sums for each form window (last 3, 5, 7 and 14 days, the season, and the two previous seasons).
3. **Rank.** `ingest/rank.mjs` gathers every player's inputs (window sums, status, tags, durability, games left) and stores a ranking run. Old runs are pruned: every run is kept for 8 days, then one a day for 30 days.
4. **Serve.** `/api/board` and `/api/player/[id]` read only the published views, as the public role, and are cached at the CDN for 5 and 10 minutes.
5. **Score in the browser.** Fantasy points are linear in the stats, so the server never stores points. The visitor's browser applies their own scoring to the stat sums and re-ranks instantly, including the runs from 24 hours and 7 days earlier, which is how rank changes and "why it moved" work under any scoring.

## Scoring (build step 2)

- Points per game = Σ (points per stat × stat) + bonuses, recomputed from raw box scores, so a scoring change re-scores all history.
- Editable stats: points, 3-pointers made and attempted, field goals made, attempted and missed, free throws made, attempted and missed, rebounds (total, offensive, defensive), assists, steals, blocks, turnovers, personal fouls, technical fouls, double-double, triple-double, 40+ point game, 50+ point game, and a stacking switch (a triple-double also earns the double-double bonus). Every stat can be switched off.
- Presets: ESPN + bonuses (default), ESPN, ESPN classic (before 2020), Sleeper (values from fantasy guides, because Sleeper does not publish them), Yahoo points, Yahoo High Score, NBA official, FanDuel, DraftKings. CBS and Fantrax start blank because no published default was found.
- Scoring profiles can be shared as a copy-paste code (`SL1.…`).
- Badges: Hot or Cold when the last 5 games are 15% above or below the season average; Role shift when minutes move by 4 or more.
- Code: `lib/scoring.mjs` (shared by browser and server), `supabase/migrations/20261207000000_player_windows.sql`, tests in `test/scoring.test.mjs`.

## Ranking engine (build step 3)

- Value = projected FP/G × (1 + news adjustment) × (remaining games − expected games missed) ÷ remaining games.
- Blend = 0.5 × season + 0.3 × last 14 days + 0.2 × last 5 games.
- Projection = w × prior + (1 − w) × blend, where w = max(0, 1 − games played ÷ 25). The prior is 65% last season + 35% the season before, re-scored under the visitor's scoring. Seasons under 20 games count in proportion. Rookies use the blend only.
- Minutes restriction: × min(1, cap ÷ last-14 minutes); an unknown cap counts as × 0.8.
- Expected games missed: Out with a date = team games before the return; Out indefinitely or for the season = all remaining games; Doubtful 0.85, Questionable 0.5, Probable 0.1 of the next game; Rest 1 game.
- Durability: adds 0.5 × miss rate × remaining unmissed games, capped at 15% of remaining games. The miss rate is the share of team games missed over the last 3 seasons. Rookies use the median of players averaging 25+ minutes (about 21%), not the whole-league median (about 31%, inflated by bench players who don't play). Aarnav's call, Dec 6.
- News tags: starting +5%, minutes up +5%, bench −5%, minutes down −5%, capped at ±10% in total, expiring after 5 team games.
- "Why it moved": the change since 24 hours ago is split exactly into Form, Health, News, Scoring and Field.
- Code: `lib/ranking.mjs`, `ingest/rank.mjs`, `supabase/migrations/20261208000000_rankings.sql`, tests in `test/ranking.test.mjs` (every formula worked by hand).

## Data layer (build step 1)

- Schema: tables in a private `core` schema (teams, players, games, player games, team season games, ingest runs) with Row Level Security on every table. The public key can read only the `public` views.
- Live ingest (`ingest/run.mjs`): the season schedule, then box scores of finished games, re-checking the last 3 days for stat corrections. Safe to run again.
- Career backfill (`backfill/backfill.py`): every season since 2003-04, regular season and playoffs, for players on a current roster, from stats.nba.com. It runs once from the laptop because stats.nba.com blocks cloud servers. `ingest/load-backfill.mjs` loads it.
- Details: NBA ids are used everywhere so photos, box scores and the backfill line up. The NBA CDN needs browser-style request headers. Preseason and All-Star games are not stored; the NBA Cup final is stored but left out of projections. Backfill rows have no technical fouls.
- Local development: `npm run dev:db` builds a local Postgres (PGlite) from the live feeds; `npm run dev` starts the site at http://localhost:3000.

## Website (build step 4)

- Next.js app in `app/`. The browser app is `app/board/ui.mjs`, ported from the prototype.
- Pages: Board, Rankings (list or cards), Compare, My team (starred players), News & injuries, Sleeper lock-in, Durability & rookies, All-time, Scoring editor, Contact, Terms and Privacy, plus the player drawer and full player page.
- Sleeper lock-in (`lib/lockin.mjs`): in a Sleeper lock-in league one game counts per starter per week. The page works out, from the games left this week and the chance the player plays each one, the score at which locking in beats waiting, and shows the edge of the last game over that threshold.
- Admin (`app/admin`): Supabase email and password plus an authenticator code, one allowed email. Every admin page and API call checks the session again. "Refresh now" is limited to once per 5 minutes. Not yet tested end to end, because the Supabase project doesn't exist yet.

## News and injuries (build step 5 and batch 6)

- Injury poll (`ingest/injuries.mjs`): reads the newest official NBA injury report PDF and ESPN's injury feed, matches every name to an NBA player, resolves statuses and re-ranks if anything changed. If one feed fails, the other still runs.
- Status rules: the newest report wins among the official report and Tier 1 and Tier 2 reporters; ESPN and Tier 3 only fill gaps. Game-day statuses last through the next game, minutes caps for 14 days, Out until its return date. Only a confirmed return date is shown as a date; estimates show "return not confirmed".
- Paste inbox (admin): paste a post and its x.com link; the parser suggests a card per player (status, return date, minutes cap, role tags) to edit and save. Any post can be withdrawn later. Pasted text is never published.
- Source tiers come from `Tracked-Sources.md` in the vault (Tier 1 national insiders, Tier 2 beat writers, Tier 3 aggregators).
- Batch 6 added news items (`ingest/news-feed.mjs`, `ingest/signals.mjs`, `lib/news-items.mjs`): trade talk, practice and lineup notes from ESPN's news feed, and box-score signals (coach's-decision DNPs, big minutes drops, moves into or out of the starting lineup). Every claim carries a label: Official, Reported, Rumor or Box-score signal. Links are limited to an allowlist (`lib/links.mjs`): x.com posts, NBA report PDFs, ESPN, nba.com, The Athletic and HoopsHype.

## Schedules (build step 6)

GitHub Actions (`.github/workflows/jobs.yml` running `ingest/scheduled.mjs`), Eastern time:

| Job | When | What it does |
| --- | --- | --- |
| injuries | Every 30 minutes, 10 AM to midnight | Official report, ESPN, news feed; re-rank if a status changed |
| gamenight | Hourly, 7 PM to 2 AM | New box scores and signals; re-rank if a game finished |
| nightly | 4 AM | Re-check 3 days of box scores, injuries, full re-rank, headshot and bio checks, trim old logs |

GitHub's schedule runs on UTC and ignores daylight saving, so each job is set for both possible UTC hours and the script skips runs outside its Eastern window. About 35 runs a day use roughly 1,100 of the 2,000 free minutes a month.

## Obsidian vault sync (build step 7)

`scripts/vault-sync.mjs` runs hourly from Windows Task Scheduler and writes only inside `01-Projects/Fantasy-Basketball/`, never `.obsidian/`.

- `Tracked-Sources.md` and `Scoring-and-Rules.md` sync both ways through `/api/sync`; if both sides changed, the newer wins and the other version is logged in `Build-Log.md`.
- Daily `Snapshots/` (top 50) and `Digests/` (movers, status changes, role tags) after the 4 AM re-rank.
- `Players/<Name>.md`: the script keeps a block of rank, status and form current inside any player note Aarnav creates, and leaves the rest of the note alone.
- Tested on a copy of the vault. Not scheduled yet, because it needs the deployed site's address (`scripts/install-vault-sync.ps1`).

## Security, privacy and legal (build step 8)

- Headers on every page: HSTS, nosniff, `X-Frame-Options: DENY`, strict referrer policy, Permissions-Policy and a Content Security Policy that allows only this site plus `cdn.nba.com` images. Admin pages get a stricter per-request policy.
- No ads, trackers or visitor cookies (cookieless Vercel Web Analytics page-view counts were added in v1.3.7). Visitor settings stay in their browser. Fonts are self-hosted.
- Rate limits on uncached endpoints (admin 30 a minute, sync 10 a minute per address). All SQL is parameterised; no secrets in code; `npm audit` clean.
- Terms of Use and Privacy Policy pages (templates, not legal advice). Before launch, `CONTACT` in `lib/legal.mjs` must be set to an alias address.

## Accuracy check (build step 9)

`npm run verify-espn` scores our box scores and ESPN's own box scores for the 10 latest games with ESPN's points rules and writes `VERIFY-ESPN.md`. Dec 6 result: 212 player lines, every stat and every point total identical.

## Extra batches

- **Batch 3, historical analytics:** an All-time page of 35 notable seasons scored under any scoring (stats not tracked in their era count as 0 and are flagged; bonuses are left out on both sides), benchmark columns (vs position average, vs last season, vs all-time seasons) and a Durability & rookies page with availability and a risk badge. The historical numbers were typed in by hand and need a spot-check against Basketball-Reference before launch.
- **Batch 4, layout and profiles:** a collapsible sidebar, one custom dropdown for every picker, the Board capped at the top 25 cards, a Rankings list/cards switch, player bios from ESPN (`ingest/bios.mjs`), a generated Player story, Most viewed, Stat nuggets, and export as copy, CSV or a 1200 × 630 image.
- **Batch 5, polish and themes:** sidebar groups (Core, Scouting & edge) and a utility rail, light and dark themes chosen before first paint, glass surfaces, motion, and a Contact page. Times of day show in the visitor's own time zone with a label; game dates and the lock-in week stay on the Eastern calendar.
- **Batch 6, news labels:** described under News and injuries, plus light-mode section outlines and a motion pass.

## Release v1.1.0 in detail

The look changed from the navy broadcast style of the spec, then an interim "unslop" look, to "obsidian glass" (Aarnav's call, Dec 6). Pages, routes, data and ranking logic did not change.

- **Look:** a near-black canvas (#0B0C0E and #101215) with a soft vignette and faint curves; every section a smoked-glass card (translucent fill, 16 px blur, 1 px hairline, a lighter top edge); white and silver accents, with blue only where it means something (the Official chip, the lock call); status colours unchanged; a matching light theme.
- **Motion:** 160 to 200 ms on one easing curve, sections and cards rising in with a 20 ms stagger, chart lines drawing in once, a sliding sidebar highlight. Tables and sorting stay instant. All motion is off when the visitor's system asks for reduced motion.
- **Board overview ("Build. Manage. Win."):** a hero with the top three ranked players' photos (each opens the player drawer), a summary strip from the visitor's starred players, Top Performers this week, and League News. Team Performance, Matchup, Standings and Recent Activity show "No league connected". Nothing is invented.
- **Portraits:** the browser loads the small NBA photo first and swaps in the 1040 px one where a photo is shown large.
- **Compare:** a framed panel per player, rows of bars growing from a centre line with the leader of each row highlighted, a "leads X of Y" tally, and "–" where a number is missing.
- **Header search:** a results panel under the search box with photo, team and position, a status or news badge, rank and FP/G. Arrow keys, Enter and Escape work.
- **Dropdown fix:** menus were hidden behind the next card and squeezed into a small scroll box, because each glass card is drawn as its own layer. While open, a menu now moves to the top level of the page, lines up under its button, flips upward near the bottom of the window and fits the window height. Checked in both themes.

## Release v1.1.1 in detail

- **Contact form fix:** the form card had collapsed into an 18 px strip because v1.0.2 gave the news label chips the class `.cf`, which the Contact form already used. The form now has its own class (`.cform`). Checked in both themes, including contrast, the empty-message error and the Topic picker.
- **Sidebar motion (wide screens):** the sidebar column narrows to 0 while the sidebar slides out by its own width, in step, over 200 ms; a closed sidebar is hidden from keyboard focus. The toggle icon's left panel fills when the sidebar is open and empties when it is closed, with a press state and a focus ring. Narrow screens keep the slide-over sidebar.
- **Page changes:** the old page fades out for 110 ms (`leaveThen()` in `app/board/ui.mjs`), then the new one rises in. Sorting and filters re-draw without it, so tables stay instant.
- **Drawer:** slide shortened to 220 ms. Everything is instant under reduced motion.
- **Records:** CHANGELOG.md now covers v1.0.0 to v1.1.1 from the tags and commit messages.

## What is left before launch

1. Create the Supabase project, run the migrations in `supabase/migrations/` oldest first, turn off sign-ups and turn on authenticator codes.
2. Create the Vercel project and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `ADMIN_EMAIL`, `DATABASE_URL` and `SYNC_TOKEN`.
3. Add the `DATABASE_URL` secret on GitHub so the scheduled jobs run.
4. Run the first load: ingest, backfill, load-backfill, injuries, rank.
5. Test the admin login and paste inbox end to end.
6. Schedule the vault sync with the deployed address.
7. Set `CONTACT` in `lib/legal.mjs` to an alias.
8. Spot-check the hand-typed historical seasons.

Open idea, not approved: connect a league through a Sleeper league ID read in the visitor's browser, which would fill the empty league widgets. It would need `api.sleeper.app` allowed in the security policy and a line in the Privacy Policy.

## Where things are

| Path | Contents |
| --- | --- |
| `SPEC.md` | The agreed specification (snapshot of Dec 6) |
| `CLAUDE.md` | Decisions and build status for Claude Code |
| `README.md` | Project overview |
| `docs/DEVELOPMENT.md` | How to run the site and what every part does |
| `app/` | The Next.js site; `app/board/ui.mjs` is the browser app, `app/globals.css` the styles |
| `lib/` | Shared logic: scoring, ranking, news, lock-in, history, benchmarks, security, brand |
| `ingest/`, `backfill/` | Data jobs and the one-time career backfill |
| `supabase/migrations/` | Database schema, nine migrations |
| `scripts/` | Local database, vault sync, ESPN check |
| `test/` | Unit tests and the smoke test (`npm test`) |
| `index.html` | The original prototype with 150 invented players, kept for reference |
