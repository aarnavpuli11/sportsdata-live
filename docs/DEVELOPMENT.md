# SportsData Live: developer notes

See the [README](../README.md) for the overview and copyright notice. This file is the detailed record of how each part works and how to run it.

(Renamed from StatLine Live on Dec 6, 2026. Code identifiers such as the `sl-` browser storage keys keep the old prefix so visitors' saved settings survive.)

Fantasy basketball rankings site: a Next.js app on real NBA data (`app/`). `index.html` is the original single-file prototype with sample players, kept for reference.

The full plan and build record, from the first prototype to v1.1.0, is in [PROJECT-HISTORY.md](PROJECT-HISTORY.md).

## Run the site on this computer
For a local preview, use Node.js 24 with npm and an internet connection. From the repository root, run

```sh
npm ci
npm run preview
```

Wait for Next.js to start, then open [the dashboard](http://127.0.0.1:3000/#dashboard). The first run creates `data/devdb`, applies the migrations and downloads current-season data from public feeds. Allow several minutes. The preview runs Next.js and PGlite locally on ports 3000 and 54329. It needs no environment file or Supabase account. Stop with Ctrl+C and wait for shutdown before closing the terminal.

Career history and past-season durability estimates require the optional Python backfill. To include them, install the packages in `backfill/requirements.txt` in a Python virtual environment and run `python backfill/backfill.py` before the first preview. If the database already exists, stop the preview and run `npm run preview -- --fresh` after the backfill. Admin sign-in and hosted jobs require separate credentials.

Run `npm test` for unit tests and a smoke test that uses public feeds and a temporary database on port 54330. The smoke test checks historical data when the backfill is present and verifies the current-season fallback otherwise.

To run the database and web server separately, set `DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres` and `DB_POOL_MAX=1` in `.env.local`. Run one command per terminal.
```
npm run dev:db
npm run dev
```
Open http://127.0.0.1:3000 when both servers are ready. Later starts reuse the saved database. Use `npm run dev:db -- --update` to pull new games and re-rank. The `--fresh` option keeps the previous database under `data/devdb-backup-*`.

Your scoring, starred players and filters are saved in the browser only.

## Data layer (build step 1)
| Path | What it does |
| --- | --- |
| `supabase/migrations/20261206000000_core_schema.sql` | Tables in a private `core` schema (teams, players, games, player_games, team_season_games, ingest_runs). Row Level Security is on for all of them. Read-only `public` views are what the site's public key can see. |
| `ingest/run.mjs` | Live ingest from the NBA CDN: the season schedule, then box scores for finished games, re-checking the last 3 days for stat corrections. Safe to re-run. |
| `backfill/backfill.py` | One-time career backfill from stats.nba.com, run on the laptop: every season since 2003-04, regular season + playoffs, players on a current roster only. Writes to `data/backfill/`. |
| `ingest/load-backfill.mjs` | Loads `data/backfill/` into the database. |
| `test/smoke.mjs` | Runs the real migrations, ingest and loader against a temporary in-memory Postgres, then checks the totals, the window sums and the permissions. Needs no Supabase project. |

## Scoring and form windows (build step 2)
| Path | What it does |
| --- | --- |
| `lib/scoring.mjs` | Shared by the browser and the server jobs: the stat list, the presets, per-game FP and its breakdown, FP from stat sums, Hot/Cold and Role badges, and profile share codes (`SL1.…`). Profiles use the same format the prototype already saves in browsers. |
| `supabase/migrations/20261207000000_player_windows.sql` | `core.player_windows` holds stat sums and bonus counts per player for L3, L5, L7, L14 and the full season (games played only), plus the two previous seasons (P1, P2) for the projection prior. Regular season only. The public view is `public.player_windows`. Rebuilt after every ingest and backfill load. |
| `test/scoring.test.mjs` | Unit tests: hand-checked ESPN math, bonus stacking, 40+/50+, any-number weights, badges, share codes. |

The stat list covers every counting stat ESPN, Sleeper and Yahoo offer. `gp` is 1 per game line, `dq` is fouling out as ESPN counts it (6 personals, unless the sixth is a charge or a flagrant; plain 6+ where the play-by-play was not read), `tw` is a game he played that his team won, and `qd`/`a15`/`r20` are flat bonuses like `p40`. `ff` and `ej` are not in the NBA box score, and its technicals leave out flopping: `loadShots` counts `tf`, `ff`, `ej` and `dq` from the play-by-play (`parseFouls`) into `core.player_games`, once per game (`core.games.fouls_at`, `dq` not null). `dq` was added by `20261221000000_espn_fouls.sql`. Added by migration `20261220000000_more_scoring_stats.sql`, which must be applied before the code that uses it runs; the first ingest afterwards re-reads the season's play-by-play feeds to fill them in, and the next ranking run puts them on the board. Past seasons have no starts, technicals, flagrants or ejections on file, so for `gs`, `ff` and `ej` the board gives the projection prior (P1, P2) this season's per-game rate. The All-time page leaves out every stat that needs game logs (`BONUS_KEYS`, `LOG_KEYS`).

Because FP is linear, the server never stores FP. Each visitor's browser runs `fpg(window, profile)` on the window sums, so a scoring change re-scores everything instantly.

## Ranking engine (build step 3)
| Path | What it does |
| --- | --- |
| `lib/ranking.mjs` | Shared ranking engine. It computes rest-of-season value = projected FP/G × (1 + news) × share of remaining games available. It covers the fading past-season prior, minutes caps, expected games missed, durability, eligibility, `rankAll`, and `explain` ("why it moved": Form, News, Health, Scoring, Field, split exactly). |
| `ingest/rank.mjs` | One ranking run (`npm run rank`). It gathers every active player's inputs, ranks them under the site default and stores the run. Inputs that haven't changed since an earlier run are stored only once. |
| `supabase/migrations/20261208000000_rankings.sql` | Adds `player_status` and `player_tags`, which step 5 fills; tags expire after 5 team games. Also adds durability (last-3-season miss rate), the run history tables and pruning: every run is kept for 8 days, then one per day for 30 days. The public views are `ranking_snapshots` (the latest run plus the runs from 24 h and 7 days earlier), `ranking_runs`, `player_status` and `player_tags`. |
| `test/ranking.test.mjs` | Hand-worked tests of every formula in the spec. |

The stored inputs don't depend on scoring, so a browser re-ranks the latest run and the 24 h / 7 day runs under the visitor's own scoring. That's how rank deltas and "why it moved" work for any scoring.

## Website (build step 4)
| Path | What it does |
| --- | --- |
| `app/page.jsx`, `app/shell.mjs`, `app/globals.css` | The page shell and styles ("obsidian glass" since v1.1.0; see below). |
| `app/board/ui.mjs` | The browser app's core: routing, dashboard, rankings, My Team and connected leagues, news and injuries, lock-in, durability, scoring editor, search. It ranks under the visitor's own scoring with `lib/scoring.mjs` and `lib/ranking.mjs`. |
| `app/board/ui-player.mjs`, `ui-compare.mjs`, `ui-legends.mjs`, `ui-draft.mjs`, `ui-hindsight.mjs` | One page each (`ui-hindsight.mjs` is the Draft hindsight card, below): the player drawer and full player page (shot map, splits, game log), Compare, All-time, and Mock draft with roster & draft intelligence. They import shared pieces from `ui-kit.mjs`, `ui-state.mjs` and `ui.mjs`. Nothing in them runs at load, so the circular imports with `ui.mjs` are safe; keep it that way (no top-level code that reads `ui.mjs`). |
| `app/board/ui-kit.mjs` | Pure helpers the pages share: `esc`, number and date formatting, source links and confidence chips, hover tips, headshots, team logos, game chips. Nothing in it reads page state. |
| `app/board/ui-state.mjs` | `St`, the one object holding the app's reassignable state (board, rankings, scoring profile, filters, per-visit picks); `ui.mjs` fills it in at load. |
| `app/api/board`, `app/api/player/[id]` | Public data, read as the `anon` role (published views only) and cached at the CDN for 5 and 10 minutes. |
| `lib/server/board.mjs`, `lib/board-format.mjs` | Build and unpack those payloads (about 150 KB compressed for the whole board). |
| `app/admin/*`, `proxy.js`, `lib/server/admin.mjs`, `app/api/admin/refresh` | Admin: Supabase email + password + authenticator-app 2FA, one allowed email (`ADMIN_EMAIL`). Every admin page and API call re-checks the session. The admin page shows job and ranking-run history and has a "Refresh now" button (once per 5 minutes) that starts the GitHub Actions live job, since cdn.nba.com refuses Vercel's servers (`GITHUB_DISPATCH_TOKEN`). |
| `scripts/dev-db.mjs` | Local Postgres (PGlite) for development; no Supabase needed. |

**Headshots** are real NBA photos, hot-linked from `cdn.nba.com/headshots/nba/latest/260x190/{playerId}.png` and never copied:
- The NBA swaps the file at that "latest" address when it takes new photos, and browsers re-check it every 12 hours (the CDN's own cache setting), so photos stay current with no job of ours.
- New players get theirs as soon as they appear in a box score.
- Players without an NBA photo show their initials, not the NBA's grey silhouette: `ingest/photos.mjs` (nightly, `npm run photos`) sends HEAD requests only and flags any headshot identical to the CDN's silhouette (`core.players.photo = false`). If an image fails to load, initials show too.
- Turn photos off with `HEADSHOTS = false` in `app/board/ui-kit.mjs`.

**Positions** come from the NBA player index in the laptop backfill (`npm run backfill -- --refresh-active` updates it, one request). Box scores only list positions for starters, so they're used just for brand-new players.

## News and injuries (build step 5)
| Path | What it does |
| --- | --- |
| `ingest/injuries.mjs` | Injury poll (`npm run injuries`). It reads the newest official NBA injury report (a PDF published every 15 minutes, listed on official.nba.com) and ESPN's public injuries feed, maps every name to an NBA player id (ESPN ids are saved as they're matched), resolves statuses and re-ranks if any changed. If one feed fails, the other still runs. |
| `lib/news.mjs` | Shared logic: name matching, the PDF table reader, the status resolver and the paste parser. |
| `app/admin/NewsInbox.jsx`, `app/api/admin/news/*`, `lib/server/news.mjs` | Admin paste inbox. Paste a post and its x.com link, and the parser suggests one card per player (status, return date or games out, minutes cap, role tags). Edit the cards, then save: the site re-ranks. Any post can be withdrawn later, which removes its status and tags. |
| `supabase/migrations/20261209000000_news.sql` | `news_sources` (the tiers from the vault's Tracked-Sources), `status_reports` (every claim, with its source), `injury_reports`. Public views `news` and `player_status` show status, tags, handle and link; pasted text is never published. |

How statuses are decided (`resolveStatus`):
- Newest wins among the official report and Tier 1/2 reporters. ESPN and Tier 3 (and unknown handles) only fill gaps.
- An official "Out" covers that game. If another source has a longer absence on file (a return date, or out for the season), that is kept.
- A team that filed the official report: its players who aren't listed count as available, and that retires older pasted absences (not minutes caps).
- Pasted game-day statuses (questionable, probable, rest…) last through the team's next game; minutes caps for 14 days; "Out" until its return date. "Out" with no date counts as the rest of the season, so the inbox warns about it.

## Schedules (build step 6)
`.github/workflows/jobs.yml` runs `ingest/scheduled.mjs` on GitHub Actions:

| Job | When (Eastern) | What |
| --- | --- | --- |
| `live` | 10 AM – 3 AM: every 15 min 7 PM – 1 AM, every 30 min otherwise | Official injury report + ESPN news; from noon, box scores of every game that has finished (afternoon games included); one re-rank if a status changed or a game finished |
| `nightly` | 4 AM | Re-check 3 days of box scores, injuries, full re-rank, headshot check, trim old logs |

- GitHub cron is UTC and ignores daylight saving, so each job fires in both possible UTC hours and the script skips runs outside its Eastern window (tested in `test/scheduled.test.mjs`).
- Setup: push the repo to GitHub, then Settings → Secrets and variables → Actions → New repository secret `DATABASE_URL` (Supabase session pooler string).
- Run any job by hand: Actions → jobs → Run workflow, or locally `npm run jobs -- --job nightly --force`. `injuries` and `gamenight` (the two halves of `live`) can still be run by hand.
- Cost: 52 short runs a day (50 `live`, a few skipped outside the window), about 1,750 of the 2,000 free Actions minutes a month for a private repo (each run is billed as at least a minute). This is the most the free minutes allow: every 15 min all day would be about 2,300. `test/scheduled.test.mjs` fails if the schedule would go over 1,800. Scheduled runs can start a few minutes late.

## Obsidian vault sync (build step 7)
`scripts/vault-sync.mjs` runs hourly on the laptop (Windows Task Scheduler) and writes only inside `01-Projects/Fantasy-Basketball/`, never `.obsidian/`:
- `Tracked-Sources.md` and `Scoring-and-Rules.md` sync both ways with the site (`core.vault_docs`, through `/api/sync` with a sync token). Whichever side changed since the last sync wins; if both changed, the newer wins and the other version is logged under "Sync conflicts" in `Build-Log.md`. Saving `Tracked-Sources.md` rebuilds the source tiers the news resolver uses.
- `Snapshots/YYYY-MM-DD.md` (top 50) and `Digests/YYYY-MM-DD.md` (5+ place movers, status changes, role tags): once a day after the 4 AM re-rank, site default scoring.
- `Players/<Name>.md`: create a note named after any player (e.g. `Players/Nikola Jokić.md`); the script keeps rank, status, FP/G windows and tags current between `<!-- fbb:start -->` and `<!-- fbb:end -->`. Your own text around that block is left alone. (Stars on the site live only in your browser, so the vault uses its own list.)
- Setup, once the site is deployed:
  ```
  powershell -ExecutionPolicy Bypass -File scripts\install-vault-sync.ps1 -Url https://sportsdata-live.vercel.app -Vault "<your vault folder>"
  ```
  It saves the site address, the vault folder (`STATLINE_VAULT`) and a new sync token in your Windows user environment variables, schedules the task hourly, and prints the token: add it to Vercel as `SYNC_TOKEN`. Log: `data/vault-sync.log`. Try it first with `npm run vault-sync -- --dry-run`.

## Security and legal (build step 8)
- **Audit, Dec 7, 2026:** penetration test plus a responsive/zoom audit at 7 screen sizes and 6 zoom levels; results and fixes in [docs/SECURITY-AUDIT.md](SECURITY-AUDIT.md). Re-run: `npm test`, then `scripts/audit/` (fuzz, XSS, layout) against `npx next start -p 3100`.
- Headers on every page (`lib/security.mjs`, `next.config.mjs`): HSTS, nosniff, framing only by this site on public pages (`X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`, for the admin site preview) and never on admin pages (`DENY`, `frame-ancestors 'none'`), strict referrer, Permissions-Policy, COOP, and a Content-Security-Policy that only allows this site plus `cdn.nba.com` images.
  - Public pages are static and CDN-cached, so their script policy needs `'unsafe-inline'` for Next's inline bootstrap. Everything the page writes is escaped, and links are limited to x.com posts and NBA report PDFs.
  - Admin pages get a stricter per-request nonce policy from `proxy.js`.
- Fonts are self-hosted (`next/font`), so visitors' browsers contact only this site and NBA.com (photos).
- Rate limits on the uncached endpoints (`lib/server/ratelimit.mjs`): admin APIs 30/min, sync 10/min per IP, per server instance. Public data is CDN-cached (unknown player ids too).
- Sign-out is a same-origin POST. `robots.txt` keeps `/admin` and `/api/` out of search engines.
- `/terms` and `/privacy` (`lib/legal.mjs`): templates, not legal advice. The contact line is the Contact page email (`lib/contact.mjs`).
- Review notes (Dec 6): RLS and grants are covered by `npm test`; all SQL is parameterised; no secrets in code; `npm audit` clean; pasted text, admin email and source notes are never in public views; the sync token is compared in constant time.
- Supabase settings to check at setup: sign-ups off, TOTP on, keep the default 1,000-row API limit. Anyone with the public anon key can read the published views directly; they hold only public data.

## Accuracy check (build step 9)
`npm run verify-espn` compares our box scores for the 10 latest games with ESPN's own box scores, both scored with ESPN's points rules, and writes `VERIFY-ESPN.md`. Dec 6 run: 212 player lines, every stat and every point total identical. The report includes one worked example to check by hand.

## Historical and trend analytics (batch 3, Dec 6)
| Path | What it does |
| --- | --- |
| `lib/history.mjs` | 35 notable all-time regular seasons (per-game box scores, Basketball-Reference), scored under any profile. Untracked stats (3P before 1979-80, STL/BLK/OREB before 1973-74, TOV before 1977-78) count as 0 and are flagged. Bonuses need game logs, so they are left out of every comparison with a historical season, on both sides. |
| `lib/benchmarks.mjs` | Benchmark deltas (vs 2026-27 positional average of ranked players, vs his own last season, vs the all-time seasons at his position) and availability: games missed, availability %, back-to-back rest rate, durability haircut = min(15%, ½ × 3-season miss rate) (the ranking engine's own term; rookies 21% → 10.5%) and a risk badge (High: out or 45%+ missed; Medium: 30%+, B2B rest ≥ 50% over 3+ nights, Q/D, or under 75% played). |
| `app/board/ui.mjs` | `#legends` (All-time: top-3 podium, position / era / current-season filters, CSV download, a table sortable on every column with NBA headshots (person ids in `lib/history.mjs`), tap a season for its stat-by-stat breakdown), `#durability` (Durability & rookies table, raw vs adjusted FP/G), benchmark columns on Rankings, Benchmarks + Availability in the player drawer, and all-time seasons as a choice on either side of Compare. |
| `lib/server/board.mjs` | Board now carries `avail`: per player, team games on the roster, games played, back-to-back second nights and how many he played. |
| `test/history.test.mjs` | Checks every historical row adds up (PTS = 2×FG + 3P + FT, REB = OREB + DREB, era nulls), the scoring, benchmarks and availability math. |

The historical numbers were entered by hand: the test catches typos that break a row's arithmetic, not a wrong-but-consistent figure, so spot-check against Basketball-Reference before launch.

## Layout, navigation and profiles (batch 4, Dec 6)
| Path | What it does |
| --- | --- |
| `app/board/ui.mjs` | Sidebar toggle (top-bar button or `[`; collapsed state saved as `sl-nav`, applied before first paint by `app/page.jsx`). One custom dropdown (`dd` / `bindDD`) for every picker: team, status, sort, scoring preset and Compare's player/season pickers (search box on long lists, ↑ ↓ PgUp PgDn Home End, Enter, Esc, click outside). One filter bar per list; the Board shows the top 25 cards (after filters and sort) with a "View full rankings" button; Rankings has a List / Cards switch (cards show every matching player), saved as `sl-filters.rview`. Team shown as logo + name instead of a tricode outside tables. Drawer: Profile (born + age, height/weight, birthplace, college, draft, NBA since), a Player story built from those facts and his past seasons, and per-player Stat nuggets. Board: Most viewed strip (drawer opens counted in this browser, `sl-views`) and league Stat nuggets. Export on the drawer and Compare: copy summary, CSV, 1200 × 630 snapshot PNG (text only, no NBA images). |
| `ingest/bios.mjs` | Bios from ESPN's public roster endpoint (30 calls) and athlete endpoint (draft, once per player). Nightly; `npm run bios` by hand. Matched by ESPN id, else name + team. Undrafted = checked with no draft. |
| `supabase/migrations/20261213000000_player_bios.sql` | Bio columns on `core.players`, exposed through `public.players`. |
| `test/bios.test.mjs` | Draft line and roster bio parsing. The smoke test checks the live load and LeBron's bio through the public API path. |

Existing dev databases pick up the migration on the next `npm run dev:db`; run `npm run dev:db -- --update` once to load the bios.

## Visual polish, HUD, motion and themes (batch 5, Dec 6)
| Path | What it does |
| --- | --- |
| `lib/brand.mjs` | Site name (`BRAND`), logo markup, and the inline theme script (`THEME_EARLY`) that sets `html[data-theme]` from `sl-theme` before first paint (no flash). Used by `app/page.jsx` and `app/legal-page.jsx`; admin pages stay dark (their nonce CSP blocks inline scripts). |
| `app/shell.mjs` | Sidebar HUD: **Core** (Board, Rankings, Compare, My team) and **Scouting & edge** (News & injuries, Sleeper lock-in, Durability & rookies, All-time) groups, and a bottom utility rail: Scoring (badge shows the active preset), Contact, theme toggle, keyboard shortcuts. |
| `app/globals.css` | Dark (default) and light token sets; glass recipe (translucent fill, backdrop blur, 1px hairline + top specular edge) on the drawer, dropdown menus, quick search, shortcuts dialog, tooltips, chart readouts and the header status badge; 150–200 ms transform/opacity motion, off under `prefers-reduced-motion`. Chart SVGs keep their attribute colours and CSS remaps them per theme. |
| `lib/et.mjs` | Two kinds of time. League dates (slates, game dates, back-to-backs, the lock-in week) stay on the NBA's Eastern calendar. Every time of day shown (tip-offs, "updated", "reported", "ran") prints in the visitor's own zone with its label, e.g. "Today 5:00 PM MST" (`localClock`, `localStamp`, `localGameWhen`). Countdowns are instant-to-instant. Tests pin explicit zones, so they pass on any machine. |
| `app/LocalTime.jsx` | Admin page timestamps: rendered in Eastern on the server, switched to the viewer's zone in the browser. `scripts/vault-sync.mjs` writes times in the laptop's own zone. |
| `lib/contact.mjs` + `#contact` | Contact page: email with a copy button, and a composer that opens the visitor's own mail app (`mailto:`); nothing is sent to or stored by the site. `/contact` redirects to `/#contact`. Works even when the rankings fail to load. |

Shortcuts added: `t` switches theme, `g e` opens Contact.

## Rumors, early signals, light-mode outlines and motion (batch 6, Dec 6)
| Path | What it does |
| --- | --- |
| `supabase/migrations/20261214000000_news_items.sql` | `core.news_items`: trade talk, injury and practice news, lineup notes and box-score signals, each with a kind, a confidence (`reported`, `rumor`, `signal`), a source and a link. **Display only**: the status resolver and the ranking never read it. Public view `news_items` (last 14 days, no pasted text). |
| `lib/news-items.mjs` | Labels (`ITEM_KIND`, `CONFIDENCE`), the headline sorter (`classifyItem`: trade / practice / injury / lineup / story; speculative wording or a Tier 3 source = rumor), ESPN feed parsing (`espnItems`; previews, roundups and multi-player stories skipped) and box-score signals (`signalsFor`: coach's-decision DNPs and big minutes drops for 20+ MPG players, moves into or out of the starting lineup). |
| `lib/links.mjs` | The one link allowlist for the site, jobs and admin inbox: x.com posts, NBA injury report PDFs, ESPN, nba.com, The Athletic, HoopsHype. Anything else is shown as plain text. |
| `ingest/news-feed.mjs` | ESPN's public NBA news feed → items, every 30 min with the injury poll and nightly. `node ingest/news-feed.mjs` by hand. |
| `ingest/signals.mjs` | Box-score signals from the last day (game nights) or 3 days (nightly), linked to the nba.com game page. `node ingest/signals.mjs --days 3` by hand. Failures in either job are logged in the job detail and never stop the injury poll or the re-rank. |
| Admin inbox | A card can carry a news item (type, Reported / Rumor, headline) with or without a status change. Article links from the allowlisted sites are picked up from the paste. Item-only saves don't re-rank. Items can be withdrawn on their own. |
| `app/board/ui.mjs` | Every claim gets a label chip: **Official** (NBA report), **Reported** (ESPN, Tier 1–2), **Rumor**, **Box-score signal**. The wire mixes items in; the News page has *Trade talk & rumors*, *Early signals* and *Latest reports* sections with an All / Official / Reported / Rumor / Signals filter (saved as `sl-nconf`); the drawer lists the player's items. Headlines link to the source in a new tab; without an allowed link they show "no link on file". |
| `app/globals.css` | Light mode: grey page (`#f3f3f5`), section outline `--edge` and hairline shadow `--surf` on cards, wire, nuggets, tables and player cards (dark mode unchanged). Motion block at the end: staggered entrances (`--i`, set by `stagger()`, max 12 × 20 ms), hover/focus lift, the segmented-toggle glide (`glide()`), quick search closing smoothly. Tables and sorting stay instant; `prefers-reduced-motion` turns it all off. |

Existing dev databases pick up the migration on the next `npm run dev:db`; until then the site simply shows no items.

### Admin setup (once Supabase exists)
1. In Supabase, go to Authentication → Sign In / Providers and turn off "Allow new users to sign up". Then under Authentication → Users → Add user, create your admin account with a strong password.
2. Under Authentication → Multi-Factor, make sure TOTP (authenticator app) is enabled.
3. Set these environment variables, in `.env.local` and in Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `ADMIN_EMAIL`, `DATABASE_URL` and `SYNC_TOKEN` (step 7).
4. Go to `/admin`, sign in, and scan the QR code with your authenticator app the first time.
5. In Supabase, Authentication → URL Configuration: set Site URL to `https://sportsdata-live.vercel.app/admin/login` and add `https://sportsdata-live.vercel.app/admin/login` and `http://localhost:3000/admin/login` to Redirect URLs, so reset emails come back to the sign-in page.
6. "Refresh now" starts the GitHub Actions live job, because cdn.nba.com refuses Vercel's servers. On GitHub, create a fine-grained personal access token (Settings → Developer settings → Fine-grained tokens): repository access only `sportsdata-live`, permission Actions: Read and write. Add it in Vercel as `GITHUB_DISPATCH_TOKEN` (Production), then redeploy. Set a calendar reminder for its expiry date. The same token powers the backup schedule (below).
7. Backup schedule: GitHub's own cron has not been firing, so Vercel's `jobs-backup` schedule (`vercel.json`, Vercel Schedules, Hobby: every 15 min within a 15-minute window) calls `/api/jobs/backup`, which starts the GitHub live job when none started in the last 13 min (7 PM – 1 AM ET) or 27 min (rest of 10 AM – 3 AM), and the nightly job (the end-of-night sweep) from 4:15 AM ET if none ran in 20 hours (`lib/schedule.mjs` `backupJob`). If GitHub's cron does fire, the backup skips. Only Vercel can call it: it checks `CRON_SECRET` (set in Vercel Production). Starts show under Recent jobs as `backup_trigger`; check runs with `vercel schedules executions list jobs-backup`.
8. Forgot the password? Use "Forgot password?" on the sign-in page and open the emailed link in the same browser within an hour.

### First-time setup
1. Create a free Supabase project.
2. Copy `.env.example` to `.env` and paste in the database connection string (Project Settings → Database → Connect → Session pooler).
3. Run the following. `npm run migrate` applies every file in `supabase/migrations/`, oldest first, and records each in `public.schema_migrations`; run it again after pulling a new migration.
   ```
   npm install
   npm run migrate
   npm run ingest
   npm run backfill
   npm run load-backfill
   npm run injuries
   npm run rank
   npm run sleeper-ids
   ```
   `npm run backfill` needs the Python venv: `python -m venv .venv`, then `.venv\Scripts\pip install -r backfill\requirements.txt`.

### Check without Supabase
```
npm test
```

### Notes
- IDs are NBA ids everywhere, so headshots, box scores and the backfill all line up.
- The NBA CDN rejects requests without browser-style headers; `ingest/lib/nba.mjs` sends them.
- Preseason and All-Star games are not stored. The NBA Cup final is stored as `cup_final` and will be left out of projections. Cup group and knockout games count as regular season.
- Backfill rows have no technical fouls (stats.nba.com game logs don't include them) and no DNP rows.
- The official injury report PDFs are read with `unpdf`; column positions come from the header row on page 1.

## Player page redesign (v1.4.0, Dec 7)

The full player page (`#player-ID`) is a dashboard; the player drawer renders the same view in one column (`fillPage` / `loadView` in `app/board/ui.mjs`, one state for the page and one for the drawer). Navigation, sidebar and site colours are unchanged.

| Where | What |
|---|---|
| `app/board/ui.mjs` (`pageHead`, `pageTabs`, `pageBody`, `fillPage`, `loadPage`) | Hero banner: NBA headshot cut-out over a faint grayscale team logo, "NBA player profile" label, name + jersey number, team, Position · Age · Height, status / rank / Δ / star, a season picker (current season first, then every regular season he has on file) and six per-game figures (PPG, RPG, APG, FG%, TS%, FP/G). Section tabs: **Overview**, **Game Log**, **Advanced**, **Shooting**, **Splits** (← → move between them); copy / CSV / snapshot sit at the right of the tab bar. |
| same | Overview cards, two per row: Performance trend (per game PTS / REB / AST / FP / MIN with the season average) · Shot chart · Percentile rankings (all ranked players or the same position group) · Season summary · Recent games (last 6, result and TS%) · Advanced metrics · Season splits (by situation, by month, home / away) · then the older sections folded into cards: Fantasy outlook (why it moved, FP windows), Availability & benchmarks, Profile (bio, story, nuggets), News. Game Log: the full log with Result and TS%, plus the last-15 bars. Advanced: metrics, percentiles, outlook, availability. Shooting: the chart large plus a shooting profile (shot mix by zone). Splits: splits plus past seasons. |
| `lib/shots.mjs`, `ingest/run.mjs` (`loadShots`), migration `20261219000000_player_shots.sql` | Shot locations from the NBA CDN play-by-play (`playbyplay_{gameId}.json`), read once per finished game after its box score (`core.games.shots_at`), into `core.player_shots` (published as `public.player_shots`). Zones (restricted area, paint, mid-range, corner 3, above the break 3) come from the coordinates by the court's lines, since the feed no longer labels them. From 2026-27 on only: the career backfill has no shot spots. |
| `lib/server/board.mjs` (`buildPlayer`), `/api/player/[id]?season=` | Adds the season list, any earlier season's log, each game's score and opponent id, whether he started, the season's shots, and usage / assist rate (USG%, AST%) with their percentile among ranked players. |

What each number is, and what is not available:
- Percentiles compare the players the rankings count (5+ games, 15+ MPG) this season; for an earlier season the card says so instead. TOV% is ranked the other way round (fewer turnovers = higher).
- Shot zones (`lib/shots.mjs`) follow stats.nba.com's SHOT_ZONE_BASIC edges, fitted on 2,612 shots (2,611 agree).
- USG% is the box-score estimate (Basketball-Reference method); NBA.com's tracking-based USG% reads about 1 point lower.
- USG% and AST% use team totals from the box scores, so they are current-season only (earlier seasons hold only players still active, so their team totals are incomplete).
- BPM and VORP are not computed (they need league-wide play-by-play models); the "impact" slots use FP/G, rest-of-season value and FP per minute instead.
- Season figures on the page come from the picked season's regular-season box scores; rank, value, news and the rolling windows are always the current season.

## Connected leagues (Dec 6)

Sleeper and public ESPN leagues, with no visitor accounts. Approved by Aarnav on Dec 6: a Leagues side panel (no new page), a league picker on the Board and My Team, a Starred | League roster toggle on My Team, and projected finish for points leagues only.

- **Saved in the browser** like scoring: `sl-leagues` (`[{ src, id, team, name, teamName }]`), `sl-league` (active `src:id`), `sl-myteam` (`stars`/`league`). Nothing about the visitor is stored on the server.
- **`GET /api/league`** (`app/api/league/route.js`, `lib/server/league.mjs`): `?src=sleeper&user=NAME` lists a Sleeper user's NBA leagues; `?src=sleeper&id=…` and `?src=espn&id=…` return one normalised league (`lib/league.mjs`). Cached at the CDN for 5 minutes, 30 requests a minute per IP. ESPN is called without cookies; a private league answers "ask the league manager to make it public".
- **Player ids:** ESPN ids are already on `core.players`. Sleeper's NBA list has no ESPN or NBA ids, so `ingest/sleeper-ids.mjs` (nightly, and `npm run sleeper-ids`) matches it by name, with team only to break ties, into `core.player_ext_ids` (migration `20261215000000_player_ext_ids.sql`). No single match means `player_id` null, and the site lists the name as "not on the board". In the first full test 538 Sleeper players matched.
- **Board:** League Rank, Win %, Projected Finish, Team Performance (weekly points vs league average), This Week's Matchup, Standings (full table in the panel) and Recent Activity come from the league. Without a league each keeps its empty state with a Connect button.
- **Projection** (`projectLeague` in `lib/league.mjs`): each player's rest-of-season projection under the league's own scoring (the ranking engine, not the visitor's scoring) × his expected games left spread over the NBA weeks left (to the last regular-season day, `end` on the board payload); best `slots` players per team each week. Week variance = game-to-game spread from his last 14 games plus ±10% projection error. Each matchup becomes a win chance; current record + chances = projected record and finish. Weeks with no pairings on file are played against the league-average team. Category leagues: standings and activity only.
- **"Use this league's scoring"** in the panel copies the league's points into the visitor's scoring settings (only on that click). ESPN stat ids and Sleeper keys are mapped in `lib/league.mjs` (`ESPN_STAT`, `SLEEPER_STAT`); what the site cannot score (percentages, averages, ratios) is listed, never dropped silently.
- Tested with fixtures in `test/league.test.mjs` and the real Sleeper player list in `test/smoke.mjs`; a real public ESPN league and a real Sleeper username still need a check.

## Draft hindsight (v1.8.1, Dec 21)

Once a draft is complete, a card lists every round: the picks where a clearly better player was still available (who you took, who to take instead, why, and the value difference) and, for the rest, why the pick stands.

| Path | What it does |
| --- | --- |
| `lib/draft-hindsight.mjs` | `draftHindsight({ picks, team, pool, slots })`, pure and shared by both drafts. A suggestion must still have been undrafted at that pick, be worth at least 10% more than the player taken and at least 4% of the top player's value, and raise the roster score (best starting lineup in full + half the bench) without emptying a starting slot. Swaps are chosen together, so no player is suggested twice. Everyone else's picks are assumed unchanged. |
| `app/board/ui-hindsight.mjs` | The card (`#dhind`) for both homes: Mock draft → Breakdown under the rating (the status bar gets a "Draft hindsight" button too), and My team → Weekly lineup at the bottom, for any team in the connected league. |
| `lib/league.mjs` (`parseSleeperDraft`, `parseEspnDraft`), `lib/server/league.mjs`, `GET /api/league?src=…&id=…&draft=1` | The league's real draft: state, type, starting slots and picks. Fetched once per league per visit, only when My team's league view opens. |
| `test/draft-hindsight.test.mjs` | The rules above plus both parsers. |

- Value is the rest-of-season value on the board **now**, under the league's scoring (points leagues) or the visitor's own (mock drafts, category leagues). For a real draft it therefore already knows about later injuries and breakouts; the card says so.
- Not shown: auction drafts (no "who was left" at each pick), unfinished drafts, and the Starred list (no pick order). Keepers are listed but not judged.
- A drafted player who cannot be matched to the board might be anyone, so after such a pick only players seen going later in the draft are suggested.
- The parsers are tested on fixtures; a real Sleeper draft and a real public ESPN draft still need a check.

## Contact fix and open/close motion (v1.1.1, Dec 6)

- Contact form: its class is now `.cform`. It used to share `.cf` with the news label chips (batch 6), whose rules collapsed the form.
- Sidebar (wide screens): opening and closing animates the column width and slides the sidebar in step (200 ms, last block of `app/globals.css`); closed, it is `visibility:hidden`, so it can't take focus. The toggle icon's left panel (`.bpn` in `app/shell.mjs`) fills when the sidebar is open.
- Page changes fade the old page out for 110 ms (`leaveThen()` in `app/board/ui.mjs`) before the new one rises in; only real page changes (hash changes) use it, so sorting and filters stay instant.
- Drawer slide 220 ms. All motion off under `prefers-reduced-motion`.
- Release history: [CHANGELOG.md](../CHANGELOG.md).

## Obsidian glass redesign (v1.1.0, Dec 6)

Styling and motion only; pages, routes, data and ranking logic are unchanged. All of it is one block at the end of `app/globals.css` ("v1.1.0 — obsidian glass"), so it can be read or reverted in one place.

- Canvas: `--bg`/`--bg2` with a fixed vignette and faint curve lines (`--canvas`, `--arch`, drawn by `body::before`).
- Surfaces: `.card`, `.wire`, `.ng`, `.tw`, `.hero`, `.pc` and page headers (`.ph`) share one glass recipe (`--surface`, `--edge`, `--spec`, `--surf`). The all-player card grid skips the per-card blur for speed. Browsers without backdrop-filter get solid fills.
- Accents: monochrome pills (`--pill`, `--pill-line`), white primary buttons (`--pri`), chart lines mapped to `--chartA`/`--chartB`.
- Motion (`app/board/ui.mjs`): a sliding sidebar pill (`navPill()`), sections and cards rise in with a 20 ms stagger capped at 12 steps, trend and sparkline lines draw in once, the chart crosshair glides between games, dropdowns close with a short reverse pop, the drawer slides and fades both ways. Hover and keyboard focus lift tiles 2 px with a brighter border and a soft inner glow.

### Board overview (v1.1.0)

The Board now opens with a "Build. Manage. Win." overview (`overview()` in `app/board/ui.mjs`, styles in the last block of `app/globals.css`); the earlier Board (trend chart, news wire, nuggets, player cards) follows below it unchanged.

- Hero: headline, My Team and Player Rankings pills, and the top three ranked players' NBA headshots (hot-linked, same rules as everywhere else; they disappear with `HEADSHOTS = false`).
- Summary strip: My Team, Total Points and Points / Game come from the visitor's starred players (season, their scoring). League Rank, Projected Finish and Win % come from the connected league and show "—" without one.
- Top Performers: FP per game this week (Monday–Sunday, Eastern) from each player's game log, top four. League News: the newest three items of the injury and news wire.
- Team Performance, This Week's Matchup, League Standings and Recent Activity come from the connected league (see "Connected leagues"); without one they show an empty state with a Connect button. Nothing is invented.

### Portraits and Compare (v1.1.0)

- Headshots: avatars list both NBA sizes (260x190 and 1040x760) so the browser fetches the big one only where a photo is shown large. The hero line-up and Compare show the small photo at once and swap in the 1040px one when it has loaded (`sharpen()` in `app/board/ui.mjs`). Still hot-linked from cdn.nba.com, never copied.
- Hero line-up: #1 in front, #2 and #3 set back, standing on the card's bottom edge, with outlined rank numerals and name plates (last name, rank, season FP/G). Each is a button that opens the player drawer.
- Compare: a framed panel per side (portrait or, for all-time seasons, initials with the short year), name, star, meta and picker; between them the rows grow out from a centre line, the leader of each row in white with the gap on its side, and a "leads X of Y" tally. A missing number shows "–" with no bar and no leader.

### Header search results (v1.1.0)

The header box still filters the lists in place. While it has text, a glass panel attached under it (`setupSearchDD()` in `app/board/ui.mjs`, `#gsr` in `app/globals.css`) lists up to 7 matching players (headshot, name with the match underlined, team · position, one badge: injury status, else the newest Rumor or Box-score signal item, then rank and FP/G in the current window) and up to 3 teams, with a link to all matches in Rankings. Up and Down move, Enter opens the player drawer (a team filters Rankings), Esc or a click outside closes. Same matching as the quick-search palette (/ or Ctrl+K), which is unchanged.
