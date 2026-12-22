# SportsData Live

> **© 2026 Aarnav Puli. All Rights Reserved.**
> This repository is publicly visible for portfolio and recruiter review only. No permission is granted to copy, modify, distribute, or use this code without explicit written permission.

**Live site: [sportsdata-live.vercel.app](https://sportsdata-live.vercel.app)**

SportsData Live ranks every NBA player by rest-of-season fantasy value under *your* league's points scoring. It's built on real NBA data that updates through each game night. It's a free, non-commercial project: no accounts, no ads, and every visitor setting lives in the browser.

## Features

- **Rankings that follow your scoring.** Change the points for any stat, or pick a preset (ESPN, Yahoo, Sleeper, NBA Fantasy, FanDuel, DraftKings and more), and the whole site re-ranks instantly in the browser.
- **Rest-of-season value, not just averages.** Each rank blends season, last-14 and last-5 form with a fading prior from past seasons, adjusts for news, and multiplies by the share of remaining games the player is expected to play.
- **"Why it moved."** Every ranking run is stored, so each player shows what changed since the last run and why.
- **Board and Rankings.** An overview dashboard with trend charts and an injury and news wire, plus a dense, sortable rankings table.
- **Compare and player pages.** Side-by-side comparisons, game logs, shot data, form windows and a generated player story, all exportable as copy, CSV or image.
- **Sleeper lock-in.** For Sleeper lock-in leagues, an optimal-stopping model computes each starter's lock-in threshold and edge, then makes a Lock or Wait call after every game.
- **Durability & rookies.** Missed-game rates, back-to-back rest rates and risk levels, plus the durability "haircut" the rankings apply. Rookies get a benchmark rate based on rotation players.
- **News & injuries.** The official NBA injury report and ESPN statuses, plus reporter news labelled Official, Reported, Rumor or Box-score signal, each linked to its source.
- **All-time.** Historical seasons for comparison, grouped by era.
- **Connected leagues.** Enter a public Sleeper username or ESPN league ID to see standings, matchups, rosters and league activity. Data is read server-side from public endpoints; no logins.
- **Mock draft and Draft hindsight.** Practise a snake draft against bots and get a rating with the reasons behind it. Once a draft is over, mock or your connected league's real one, Draft hindsight shows the rounds where a clearly better player was still available.
- **Polished UI.** Dark and light themes, keyboard shortcuts and quick search, and reduced-motion support. Layouts are checked from 320 px phones to 2560 px screens and at 75–200% zoom.

## System architecture

```mermaid
flowchart LR
  subgraph CLIENT["Visitor's browser"]
    UI["SPA · app/board/ui.mjs<br/>Board · Rankings · Compare<br/>My team · News & injuries<br/>Sleeper lock-in · Durability<br/>All-time"]
    ENGINE["Shared fantasy engine · lib/<br/>scoring.mjs · ranking.mjs<br/>lockin.mjs · benchmarks.mjs<br/>history.mjs<br/>news.mjs + news-items.mjs"]
    LS[("localStorage<br/>scoring · stars<br/>leagues · theme")]
    UI --> ENGINE
    UI <--> LS
  end

  subgraph VERCEL["Vercel · Next.js"]
    subgraph PUBLICAPI["Public read API · cached · rate-limited"]
      BAPI["Board API<br/>/api/board"]
      PAPI["Player API<br/>/api/player/[id]"]
      LAPI["League API<br/>/api/league"]
    end
    SVC["Data service<br/>lib/server/board.mjs"]
    LSVC["League data<br/>lib/server/league.mjs"]
    subgraph ADMINSG["Admin console · 🔒 2FA Admin Session"]
      REFRESH["Refresh trigger<br/>/api/admin/refresh"]
      NEWS["News inbox<br/>/api/admin/news/*"]
    end
    BACKUP["Backup trigger<br/>/api/jobs/backup<br/>🔒 CRON_SECRET"]
    SYNC["Vault sync<br/>/api/sync<br/>🔒 SYNC_TOKEN"]
    BAPI --> SVC
    PAPI --> SVC
    LAPI --> LSVC
  end

  VSCHED(["Vercel schedule<br/>every 15 min"])
  LAPTOP["Owner's laptop<br/>vault-sync.mjs"]
  LEAGUES["Sleeper / ESPN<br/>league APIs"]

  subgraph GHA["GitHub Actions · jobs.yml"]
    CRON(["Cron<br/>live 15–30 min<br/>nightly 4 AM ET"])
    SCHED["ingest/scheduled.mjs"]
    RUN["Data ingestion<br/>run.mjs"]
    INJ["Injury ingestion<br/>injuries.mjs"]
    BIOS["Player bios<br/>bios.mjs"]
    RANK["Re-rank<br/>rank.mjs"]
    MORE["news-feed · signals<br/>photos · sleeper-ids"]
    CRON --> SCHED
    SCHED --> RUN & INJ & BIOS & RANK & MORE
  end

  subgraph SOURCES["Public sports data"]
    NBA["NBA.com CDN<br/>box scores"]
    OFFI["Official NBA<br/>injury report"]
    ESPN["ESPN<br/>injuries · bios"]
  end

  subgraph SUPA["Supabase Postgres"]
    VIEWS["public views<br/>SELECT-only · anon"]
    CORE[("core tables<br/>RLS on · no public access")]
    VIEWS --> CORE
  end

  UI -- "GET · every page" --> BAPI
  UI -- "GET · drawer, Compare" --> PAPI
  UI -- "GET · My team, Lock-in" --> LAPI
  VSCHED --> BACKUP
  LAPTOP -- "SYNC_TOKEN" --> SYNC
  REFRESH -- "workflow_dispatch" --> SCHED
  BACKUP -- "workflow_dispatch" --> SCHED
  LSVC -- "public league data" --> LEAGUES
  NBA --> RUN
  OFFI --> INJ
  ESPN --> INJ
  ESPN --> BIOS

  SVC -- "reads via public views<br/>(RLS enforced)" --> VIEWS
  LSVC -- "player id map" --> VIEWS
  NEWS -- "writes" --> CORE
  SYNC -- "writes" --> CORE
  RUN -- "upserts" --> CORE
  INJ -- "upserts" --> CORE
  BIOS -- "upserts" --> CORE
  RANK -- "upserts" --> CORE
  MORE -- "upserts" --> CORE
```

How it fits together:
- The browser runs the fantasy math and reads cached data from three public API routes, which query the database only through SELECT-only views.
- GitHub Actions jobs pull NBA and ESPN data and write the private `core` tables.
- The only other writers are the 2FA admin console and two token-protected endpoints.

The full walkthrough is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Stack

| Layer | What it uses |
| --- | --- |
| Front end | Next.js 16 (App Router), React 19, hand-written CSS (no UI framework), Inter + JetBrains Mono |
| Data | Supabase Postgres: a private `core` schema with row-level security, exposed only through read-only `public` views |
| Jobs | GitHub Actions runs live ingest every 15–30 minutes through the day plus a nightly full re-rank. A Vercel schedule acts as a backup trigger |
| Ranking engine | Plain JavaScript modules (`lib/scoring.mjs`, `lib/ranking.mjs`, `lib/lockin.mjs`) shared by the server and the browser |
| Backfill | A one-time Python script (`backfill/`) that loads career game logs back to 2003-04 |
| Hosting | Vercel (Hobby), with cookieless Vercel Web Analytics |

### Repository layout

| Path | Contents |
| --- | --- |
| `app/` | Next.js routes, pages, API routes and the client UI |
| `lib/` | Scoring, ranking, lock-in, news parsing, history and benchmark logic |
| `ingest/` | Data jobs: box scores, injuries, bios, photos, rankings |
| `supabase/migrations/` | Database schema, views and permissions |
| `test/` | Unit tests, plus an end-to-end smoke test against a temporary Postgres |
| `scripts/` | Local database, ESPN accuracy check, security and layout audits |
| `docs/` | Developer notes, project history and security audit |

## Quality and security

- **Tests:** `npm test` runs the unit tests and an end-to-end smoke test. The smoke test applies the real migrations, runs the ingest and checks the database permissions, all on a temporary Postgres.
- **Accuracy:** fantasy points were checked line by line against ESPN for 10 games: 212 of 212 lines matched ([VERIFY-ESPN.md](VERIFY-ESPN.md)).
- **Security:**
  - Visitors can only read data. Every route that changes anything needs either the admin's sign-in with 2FA or a server-side secret.
  - Strict security headers and a content security policy.
  - Input validation and rate limits, with the results of an internal penetration test in [docs/SECURITY-AUDIT.md](docs/SECURITY-AUDIT.md).
- **Privacy:** no visitor accounts or cookies. See the site's [Privacy Policy](https://sportsdata-live.vercel.app/privacy) and [Terms of Use](https://sportsdata-live.vercel.app/terms).

## More

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system diagram and data flows
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): how every part works and how to run it locally
- [docs/PROJECT-HISTORY.md](docs/PROJECT-HISTORY.md): how the project was planned and built
- [CHANGELOG.md](CHANGELOG.md): every release

SportsData Live is an independent fan project. It is not affiliated with or endorsed by the NBA, Sleeper or ESPN. Player photos are the NBA's, loaded directly from NBA.com. Questions: use the [Contact page](https://sportsdata-live.vercel.app/#contact).

---

> **© 2026 Aarnav Puli. All Rights Reserved.**
> This repository is publicly visible for portfolio and recruiter review only. No permission is granted to copy, modify, distribute, or use this code without explicit written permission.
