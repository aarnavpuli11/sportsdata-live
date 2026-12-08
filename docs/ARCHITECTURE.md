# System architecture

> **© 2026 Aarnav Puli. All Rights Reserved.** See the [README](../README.md).

SportsData Live has four parts:
- a browser app that does the fantasy math on the visitor's own device;
- a Next.js server on Vercel that serves cached, read-only data;
- a Supabase Postgres database whose tables are private;
- GitHub Actions jobs that pull NBA data in and re-rank.

The only things that can write to the database are the ingest jobs and three kinds of protected server routes.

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

## How to read it

- **Read path.** The browser loads the board once from `/api/board`, then player details (`/api/player/[id]`) and connected leagues (`/api/league`) on demand. Before every query, the public routes switch to the Postgres `anon` role (`asPublic()` in `lib/server/db.mjs`). That role can only SELECT from the `public` views; it can't reach the `core` tables, which have row-level security on and no policies. Answers are cached at Vercel's CDN.
- **Fantasy math runs in the browser.** Scoring, ranking, lock-in thresholds, durability benchmarks and history are plain modules in `lib/`, shared by the browser and the ingest jobs. Changing scoring re-ranks the whole site on the visitor's device, and their settings stay in `localStorage`.
- **Ingestion loop.**
  - GitHub Actions runs `ingest/scheduled.mjs`: box scores (`run.mjs`), the official injury report and ESPN statuses (`injuries.mjs`), bios (`bios.mjs`, nightly), a re-rank (`rank.mjs`), and news-feed, box-score signals, photo checks and Sleeper ID mapping.
  - Each job upserts into `core`.
  - Runs start from the GitHub cron, the admin's Refresh button, or Vercel's backup schedule, which starts a run only when GitHub's cron didn't.
  - The NBA blocks cloud servers from stats.nba.com, so career history was loaded once from a laptop (`backfill/`).
- **Security boundaries.**
  - The admin console and its API routes need a Supabase session that passed 2FA for the admin's email, and a same-origin request.
  - `/api/jobs/backup` needs `CRON_SECRET`.
  - `/api/sync` needs `SYNC_TOKEN`, compared in constant time.
  - Nothing else can write.
- **League data.** Connected leagues are read server-side from Sleeper's public API and ESPN's public league endpoint. No passwords or cookies are ever used, and nothing about a league is stored.
