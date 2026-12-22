# SportsData Live: Specification

Master copy (kept up to date): https://claude.ai/artifact/D1TK5ydi9wiCVbsuPLMBHH. This file is a snapshot from Dec 6, 2026.

## Overview
A free, public, dark-mode web app that ranks NBA players by rest-of-season fantasy value under each visitor's own points scoring, re-ranks on a schedule, and mirrors rules and daily snapshots into the Obsidian vault. Cost: $0/month.

| Area | Decision |
| --- | --- |
| Scoring | Every visitor edits points for every stat (any number), from a preset; saved in their browser. Site default: ESPN + double-double +3 / triple-double +5, stacked |
| Rank meaning | Rest-of-season (ROS) value |
| Form blend | 50% season / 30% L14 / 20% L5 FP/G, plus a past-season prior that fades out by game 25 |
| Health | Expected-games-missed + career durability; Out indefinitely = out for the season |
| News / X | Manual paste inbox (no paid X API); sets status + role tags |
| Eligibility | 5+ games and 15+ MPG (toggle shows everyone) |
| Stats data | ESPN public endpoints + NBA CDN box scores; one-time nba_api career backfill from the laptop |
| Refresh | 10 AM–3 AM ET, every 15 min 7 PM–1 AM and every 30 min otherwise: injuries, plus finished games' box scores from noon; nightly 4 AM ET full re-rank, manual refresh |
| Rank delta | vs 24 hours ago (toggle 7 days) |
| Badges | Hot/Cold: L5 vs season ±15% FP/G; Role-shift: ±4 MPG |
| Matchup context | Display only (home/away, rest, back-to-backs) |
| Hosting | Vercel Hobby (non-commercial) at https://sportsdata-live.vercel.app + Supabase free + GitHub Actions |
| Access | Public read-only; one admin login with 2FA |
| Headshots | NBA CDN "latest" headshots (auto-current), drawn fallback |
| Vault | Windows Task Scheduler sync script, hourly |

## Scoring
FP per game = Σ (weight × stat) + bonuses, recomputed from raw box scores so any change re-scores all history.

Editable stats: points, 3PM, 3PA, FGM, FGA, FG missed, FTM, FTA, FT missed, 3P missed, rebounds, offensive rebounds, defensive rebounds, assists, steals, blocks, turnovers, personal fouls, technical fouls, flagrant fouls, ejections, fouled out, games played, games started, minutes, team wins, double-double, triple-double, quadruple-double, 40+ point game, 50+ point game, 15+ assist game, 20+ rebound game, and a stacking toggle (triple-double also earns the double-double bonus). Any finite number is allowed. Every stat has an on/off switch.

| Preset | Values | Source |
| --- | --- | --- |
| ESPN + bonuses (site default) | ESPN default + DD +3, TD +5 | Site choice |
| ESPN default | PTS 1, 3PM 1, FGA −1, FGM 2, FTA −1, FTM 1, REB 1, AST 2, STL 4, BLK 4, TOV −2 | ESPN Fantasy |
| ESPN classic (pre-2020) | PTS 1, FGM 1, FGA −1, FTM 1, FTA −1, REB 1, AST 1, STL 1, BLK 1, TOV −1 | ESPN Fantasy |
| Sleeper | PTS 0.5, 3PM 0.5, REB 1, AST 1, STL 2, BLK 2, TOV −1, DD 1, TD 2, 40+ pts 2, 50+ pts 2 | Fantasy guides; Sleeper does not publish values |
| Yahoo points | PTS 1, REB 1.2, AST 1.5, STL 3, BLK 3, TOV −1 | Yahoo help |
| Yahoo High Score | PTS 1, REB 1, AST 2, STL 3, BLK 3 | NBA.com |
| NBA official | PTS 1, REB 1.2, AST 1.5, STL 3, BLK 3, TOV −1 | NBA |
| FanDuel | Same as NBA official (3PT 3, 2PT 2, FT 1 = 1 per point) | FanDuel rules |
| DraftKings | PTS 1, 3PM 0.5, REB 1.25, AST 1.5, STL 2, BLK 2, TOV −0.5, DD 1.5, TD 3 | DraftKings |
| CBS, Fantrax | Blank: no published default found | — |

Because FP is linear, the server stores per-window stat sums plus double/triple-double and 40/50-point counts; each visitor's browser recomputes FP/G and rankings for their scoring instantly. Profiles can be shared as a copy-paste code.

## Past games and recent form
- Full 2026-27 game log per player; windows L3, L5, L7, L14, Season for FP/G, minutes and each stat. DNPs shown, excluded from averages.
- Career history of every active player (regular season + playoffs) stored game by game; playoffs shown but never used in projections.
- Visuals: sparklines, game-by-game FP bars with season-average line and minutes line, tap-to-expand FP breakdown per game.

## Health, news and X
- Statuses: Healthy, Probable, Questionable/GTD, Doubtful, Out (return date / indefinite / season), Minutes restriction (cap), Rest.
- Automatic: ESPN injuries, NBA official injury report, ESPN player news.
- Paste inbox (admin): paste tweet text/URL → parser finds handle, player, status words and role phrases → confirm card → saved.
- Precedence: newest wins among Tier 1, Tier 2 and the official report; Tier 3 fills gaps. A pasted status lasts until the next official report or game.
- Tiers: see the vault's `Tracked-Sources.md` (Tier 1 national insiders, Tier 2 beat writers, Tier 3 aggregators).

## Ranking engine
- Value = FPG_proj × (1 + adj_news) × (G_rem − E_missed) / G_rem.
- FPG_blend = 0.5 Season + 0.3 L14 + 0.2 L5. FPG_proj = w_p × FPG_prior + (1 − w_p) × FPG_blend, w_p = max(0, 1 − GP/25).
- FPG_prior = 65% last season + 35% season before (re-scored under the active profile; seasons under 20 games count in proportion). Rookies: blend only.
- Minutes restriction: × min(1, cap ÷ L14 MPG); unknown cap × 0.8.
- E_missed: Out with date = team games before return; Out indefinite or season = all remaining; Doubtful 0.85, Questionable 0.5, Probable 0.1 (next game); Rest 1. Durability adds 0.5 × r × remaining unmissed games, capped at 15% of G_rem (r = last-3-season miss rate; rookies use the median of players averaging 25+ MPG, about 21%).
- News tags: starting +5%, minutes up +5%, bench −5%, minutes down −5%; capped ±10%; expire after 5 games.
- "Why it moved": compare components vs 24 h ago: Form, Health, News, Scoring, Field.

## Data, refresh, hosting
- Sources: ESPN public endpoints (primary), NBA CDN box scores, NBA injury report, nba_api for one-time backfill (about 48 LeagueGameLog calls back to 2003-04, run from laptop).
- Jobs (GitHub Actions): live job 10 AM–3 AM ET, every 15 min 7 PM–1 AM, every 30 min otherwise (injury poll; finished games' box scores from noon); nightly 4 AM full recompute + vault snapshot; manual refresh (admin, once per 5 min).
- Storage: under 200,000 game rows, inside Supabase's free 500 MB.

## Frontend
- "Obsidian glass" look since v1.1.0 (it replaced the navy broadcast style of the first mockups): top bar with search, left sidebar, KPI cards, head-to-head comparison panel, FP trend chart, player card grid with list toggle, player drawer + full page, Scoring page with preset tiles.
- Player drawer: why it moved, window strip, FP bars, game log with breakdowns, splits, past seasons, news notes.

## Public access, privacy, safety
- Visitors: read-only; their settings live only in browser storage. No ads, third-party trackers or visitor cookies. Page views are counted with cookieless Vercel Web Analytics (added Dec 7, v1.3.7, at Aarnav's request; see the Privacy Policy).
- Admin: Supabase email + password + 2FA, one allowed email; server re-checks every write.
- Database: Row Level Security everywhere; public key reads published views only; service key only in GitHub/Vercel secrets.
- Pasted raw text stays admin-only. Public sees status, tags, handle, link.
- Security headers: HTTPS, HSTS, CSP, X-Frame-Options DENY, strict Referrer-Policy, Permissions-Policy. Public pages cached; per-IP rate limits.
- Headshots: hot-linked from NBA CDN, never copied; switch off if the NBA objects. Team logos since v1.8.0, served from the site (`public/team-marks`).
- Your identity: no real name/email on the site; contact via an alias; public repo (since Dec 8) with secret scanning.
- Terms of Use and Privacy Policy pages (templates; not legal advice).

## Obsidian vault
- Script writes only to `01-Projects/Fantasy-Basketball/`: Scoring-and-Rules.md and Tracked-Sources.md (two-way, newest wins, losing version logged in Build-Log.md), Snapshots/YYYY-MM-DD.md (top 50), Digests/YYYY-MM-DD.md (±5 movers, status changes), Players/<Name>.md for starred players (script owns text between `<!-- fbb:start -->` and `<!-- fbb:end -->`).
- Never touches `.obsidian/`. Auth with a sync token in a Windows user environment variable.
