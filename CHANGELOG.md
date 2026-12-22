# Changelog

All notable changes to SportsData Live. Dates are the tag dates (MST, UTC−7). Each version has a git tag and a GitHub release. The full plan and build record is in [docs/PROJECT-HISTORY.md](docs/PROJECT-HISTORY.md).

## v1.8.3 (2026-12-21)

### Fixed
- **Technical fouls and foul-outs now count the way ESPN fantasy counts them.** Technicals include flopping technicals, which the NBA box score leaves out; defensive 3-second violations still do not count. A sixth foul that is a charge or a flagrant is not a foul-out, as on ESPN, and two technicals in a game count as an ejection. All are read from the play-by-play (new migration `20261221000000_espn_fouls.sql`; apply it before deploying).

## v1.8.2 (2026-12-21)

### Added
- **The scoring categories other apps have.** The Scoring page now also takes points for 3-pointers missed, games played, games started, minutes, team wins, flagrant fouls, ejections, fouling out, quadruple-doubles, 15+ assist games and 20+ rebound games. All start at 0, so nobody's scoring changes until they set them.
- **Connected leagues use them.** Every counting stat an ESPN or Sleeper points league can score is now read, projected and copied by "Use this league's scoring", instead of being listed as not tracked. Only percentages, averages and ratios are still listed and left out.
- Flagrant fouls and ejections are counted from the NBA play-by-play (new migration `20261220000000_more_scoring_stats.sql`; apply it before deploying). They and games started are on file from 2026-27; past seasons borrow the player's current rate in projections.

## v1.8.1 (2026-12-21)

### Added
- **Draft hindsight.** Once a draft is complete, a card shows the rounds where a clearly better player was still available: who you took, who to take instead, why, and the difference in value. It is in Mock draft → Breakdown and, for a connected Sleeper or public ESPN league, at the bottom of My team → Weekly lineup. See docs/DEVELOPMENT.md "Draft hindsight".

### Changed
- Code cleanup with no visible change: unused functions, exports and styles removed, copied logic (month names, position slots, a player's points for a day) kept in one place, and outdated docs corrected.

## v1.8.0 (2026-12-11)

### Added
- **Interactive 3D jersey on the player page.** The player's team jersey, with his number, spins when dragged (`components/Player3DShowcase.tsx`, Three.js). The page keeps one WebGL view while switching tabs. The board page's security policy allows what Three.js needs for this (WebAssembly decoders, `blob:` model buffers) and nothing more; every other page keeps the old policy.
- **Shot map you can turn.** The Overview and Shooting tabs draw the season's shots on a court you can orbit (`app/board/court.mjs`, a `<shot-map>` element).
- **Team logos** for all 30 teams, served from the site itself (`public/team-marks`), in team pickers, cards and the player page.
- **Open boards update themselves.** A light check (`/api/board/version`) notices a new ranking run, injury report or news item and redraws the open board without a reload. It pauses while the tab is hidden, offline or while something is being dragged.
- **`npm run preview`** starts the local database and the site together for a quick local look (see docs/DEVELOPMENT.md).
- `/all-time` now redirects to the All-time page.

### Changed
- Layout polish: dashboard widgets adjust to the space they have, including with the sidebar collapsed; season comparisons and score breakdowns stay inside their tables; narrow panels scroll on their own; values and buttons stay in place during animations.
- Vercel Web Analytics loads only on Vercel, not in local runs.
- **The browser app is split into modules (no visible change).** `app/board/ui.mjs` was one 3,700-line file. Shared pure helpers now live in `ui-kit.mjs` and the app's changeable state in one object in `ui-state.mjs`. The player page, Compare, All-time and Mock draft (with roster & draft intelligence) each have their own file (`ui-player.mjs`, `ui-compare.mjs`, `ui-legends.mjs`, `ui-draft.mjs`). `ui.mjs` (about 2,600 lines) keeps routing, the board, rankings, leagues and the rest. To turn off NBA photos, set `HEADSHOTS = false` in `app/board/ui-kit.mjs`.

## v1.7.6 (2026-12-08)

### Fixed
- **Week at a glance: the "Counted" row is one row again.** In v1.7.5 the day totals reused a class name already taken by the day tiles, so each total became its own box and they stacked in a column under Monday. The totals now sit in one line, each under its own day, with the week total on the right.

## v1.7.5 (2026-12-08)

### Fixed
- **Week at a glance: each day's points sit with their game.** The points were right-aligned, so in wide columns they floated in the bottom-right corner, far from the matchup and up against the next day. They now sit directly under the slot and opponent (e.g. "PG vs BOS" over "46.2"), bright for starters who play and dimmer otherwise. The "Counted" totals row lines up with them, and days with nothing counted are faded. Same on My team (connected league) and the mock draft breakdown.

## v1.7.4 (2026-12-08)

### Changed
- **Roster and draft ratings are precise.** The rating is now an exact score to one decimal (0.0–100.0, e.g. 65.7) instead of a rounded whole number, and every part of it moves continuously: team strength and durability no longer hit a floor or ceiling (the old 85% / 115% strength and 25%-games-missed caps flattened big gaps into the same score), and pick value moves smoothly too.
- **The letter follows the score.** Letters (A+ … D−, F) are now 13 even steps of about 7.7 points across the whole 0–100 range, so far-apart scores never share a letter (49 is C+, 15 is D−; before, everything under 45 was F). The ring and letter colour slide smoothly from red through amber to green with the exact score instead of four fixed colours. Shown on My team (Roster strength), the mock draft rating chip and breakdown, and the saved-drafts comparison; hover the tile for each part's figure.

## v1.7.3 (2026-12-08)

### Fixed
- **Pages fill the screen at any zoom.** The main column stopped at 1600px (1840px with the sidebar collapsed), so on wide screens or when zoomed out (e.g. 67%) a blank strip showed on the right. The column now always fills the space beside the sidebar. Checked on My team, Board, Rankings, Mock draft, All-time, Durability, Trends and News at widths up to 3840px, with no sideways scrolling.

## v1.7.2 (2026-12-08)

### Fixed
- **My team lineup tables: no more "…" after the status.** The injury risk pill (Low / Moderate / High) was squeezed into the Status column and got cut off whenever a status was long (Questionable) or the risk was Moderate. It now has its own **Risk** column, so every pill shows in full.
- The score inside the Roster strength / Draft rating ring was drawn at the summary figures' 28 px and crowded the ring; it is back to its intended size.

## v1.7.1 (2026-12-08)

### Changed
- **Rating shows only the score and grade, as a tile in the summary row.** On My team (Weekly lineup) it sits beside Active starters, Projected points and Benched with a game as **Roster strength**: a ring filled to the 0–100 score with the score inside, and the letter grade beside it (green for A, white for B, amber for C, red for D/F). The mock draft Breakdown shows the same **Draft rating** tile as the first of its five summary tiles, and the status-bar chip is just the score and grade. The sub-score bars, tier label, team risk block and takeaways that used to surround it are gone; hovering the tile still explains the score. Per-player risk pills and dots, the Roster health table and the Saved drafts Rating and Injury risk columns are unchanged.

## v1.7.0 (2026-12-08)

### Added
- **Roster & Draft Intelligence** (`lib/roster-insights.mjs`), one engine for connected league rosters and mock drafts. Per player: an **injury risk** tier (Low / Moderate / High, the Durability page's rules) with the reason (current status, 3-season miss rate, back-to-back rest, this season's games played, rookie default, or a durable record) and **estimated games missed** over the rest of the season (the rankings' own estimate: current injury plus durability). Per roster: **team injury risk** (starters and better players weigh more, bench half, IR little) and total games missed; a **0–100 rating** with a letter grade from value against the rest of the league, durability, positional balance and (drafts only) pick value; and short takeaways: best value pick and biggest reach, injured starters to bench or move to IR, the most injury-prone player and the durability anchor, thin or crowded positions, bench games that won't count, and players with no return date (waiver watch).
- **My team** (Weekly lineup): a Roster Health & Insights card (roster strength 0–100, team injury risk, est. games missed, takeaways), and a risk pill or dot on every rostered player.
- **Mock draft:** the draft rating and team risk in the status bar (click for the breakdown); the rating card and a Roster health table (risk, reason, est. games missed) in Breakdown; a risk dot on each player in your roster; Rating and Injury risk columns in Saved drafts to compare drafts.

## v1.6.0 (2026-12-08)

### Added
- **Practice mock draft** (Scouting & edge → Mock draft). A snake draft against bots: 8, 10, 12 or 14 teams, 10–15 rounds, any draft slot or Random, scored with your active preset or any other preset for that draft only. Bots take the best available player weighted by what their roster still needs, so every bot fills its starting lineup. Players drop into PG, SG, G, SF, PF, F, C, UTIL and bench slots automatically (the NBA lists G/F/C, so a guard covers PG, SG and G).
- **Draft room:** round and pick status with a YOUR TURN badge, a ticker of the picks around the current one, the available players (search, position pills, sortable Rank / Player / Team / Pos / Proj. FPPG, Draft buttons; click a player for his profile), your roster by slot and the latest picks.
- **Breakdown:** your drafted team the way a connected league's weekly lineup shows it: projected points this week or any day (each day your best players with a game start; bench does not count), active starters playing, benched with a game, roster and starter FP/G, a week-at-a-glance grid, positional balance, top projected, best-value picks and reaches against the board, injury flags, and one button to star the roster into My team.
- **Full board** (every pick, rounds × teams) and **Saved drafts:** save, name, rename, load and delete up to 30 drafts and compare roster FP/G, starter FP/G and this week's projected points side by side. Drafts are saved only in your browser (Privacy Policy updated); nothing is written to our database.

## v1.5.4 (2026-12-08)

### Changed
- **Privacy Policy and Terms of Use rewritten** to match every feature and data flow: numbered sections, scannable bullets and a "Last updated: December 2026" badge (dark and light). Privacy lists what the browser saves (stars, scoring, connected leagues, preferences, Most viewed) and how to clear it, how connected leagues are read (public data only, never passwords), page-view counts, the Contact form (opens your email app; nothing reaches the server) and hosting logs; general audience 13+. Terms add the All Rights Reserved copyright and ownership of the code, design and models; informational and entertainment use only (not a sportsbook, no gambling, financial or medical advice); trademark and no-affiliation notice; "as is" data from Sleeper, ESPN and NBA feeds; acceptable use, including sharing your exports for non-commercial fantasy talk.
- **Ready for a public repo.** README carries the All Rights Reserved notice, `package.json` is marked `UNLICENSED`, and `docs/SECURITY-AUDIT.md` records the Dec 8 secrets, git history, database permission and route check (nothing to rotate or change).

## v1.5.3 (2026-12-07)

### Changed
- **Durability & rookies redesign.** Header with Season and Scoring pickers; four summary cards; an **Availability overview** (Low / Medium / High risk with counts, shares and bars) and a **Rookie spotlight** (the two rookies with 5+ games and the most adjusted FP/G × availability, with portrait, position, team, GP and availability; click for his profile); one control bar (team, position, Everyone / Rookies / Medium + high risk with counts, Include unranked, Download CSV). The table gains a sortable ★ column, team logos, status pills (Active, Questionable, Out…), an availability bar, risk pills, a sortable Haircut column and "—" for rookies' 3-yr miss (they use the 21% rookie default). Formulas are unchanged.
- **Choose who the summary counts.** A **Count** picker: everyone shown in the table, Top 50 / 100 / 150 ranked, ★ My team, your connected league roster, or **Hand-picked** (a Count checkbox column, Add all shown, Clear picks; saved in this browser). It drives the summary cards and the risk overview.
- **More useful summary cards.** Players tracked and Rookies are replaced by **Games missed so far** (with per-player average) and **Expected to miss** (games the rankings expect the counted players to miss the rest of the season, out of the games left). Medium & high risk also shows the share and how many are out now; the availability ring follows the Count choice.

### Fixed
- Rookie spotlight portraits are fitted to the card's height and centred, so faces are never cut off; text and photos stay in place at every screen size and zoom (checked 320–2560 px wide), and the cards stack when there is no room for two.
- The Durability table fits a 1440 px window without scrolling sideways; on phones the cohort pills scroll within their row.

## v1.5.2 (2026-12-07)

### Added
- **League activity page.** The Board's Recent Activity card (click anywhere on it, or View All) opens a full page of every add, drop and trade in your connected league this season, instead of the Leagues panel's standings. Moves are grouped by day in your own time zone, a waiver claim shows as one Add / drop and a trade shows both teams; filter by All / Adds / Drops / Trades (with counts), by team, or by player name. The whole season loads when the page opens (Sleeper: every week; ESPN: every scoring day), with the latest moves shown meanwhile.
- **Team Performance hover.** Pointing at the chart (or ← → with it focused) shows that week's score for your team, the league average and the difference.

### Fixed
- **Board League Standings at any zoom:** fixed columns sized to the text, so Record and Pts always stay inside the card and long team names end in "…".
- **League News:** a long player name no longer pushes the Official / Reported chip outside the card.

## v1.5.1 (2026-12-07)

### Added
- **See every team in your league.** My Team › League roster has a team picker listing every team in standings order (yours marked "you"), and every team name in the standings (Board card and Leagues panel) opens that team's players. "Back to my team" returns to yours.
- **Star a whole roster at once.** Connecting a league has **Star every player on my team** (on by default): your roster is added to My team as you connect, and the panel says how many. Any roster in League roster view has **★ Star all** / **Unstar all**.

### Fixed
- **Leagues panel:** the header is solid, so the league card no longer shows through it while scrolling; the standings table fits the panel (team and owner each on their own line, cut with "…"), so Record and Pts are always visible and the panel no longer scrolls sideways.

## v1.5.0 (2026-12-07)

### Added
- **News & injuries redesign.** Filter pills with counts (All, Official, Reported, Rumor, Signals); three spotlight cards (portrait, team, headline, label, source and time) for the most valuable players with news in the last 48 hours; a 7 / 5 layout with **Latest updates** (team picker, search over every update, View report ↗ to the newest official NBA injury report, Show more) beside an **Injury report** table (status pill and details, a "New" tag on status changes, View all) and **Early signals** (direction tag and a minutes sparkline, e.g. "31 → 18 MIN", over his last 6 games). "Changed since" and "Role news" are folded into these.
- **★ Favorites only** on News & injuries: narrows the spotlight, feed, injury report, signals and label counts to your starred players (the same stars as My team), with its own count and clear empty states. Starring a player anywhere, even in another tab, updates the page.
- **Durability & rookies: Download (CSV)** of the table as shown, like All-time.
- **Compare: all-time portraits.** A historical season (Wilt Chamberlain 1961-62, Michael Jordan 1987-88, Kareem Abdul-Jabbar …) shows the player's NBA headshot in the hero, from the same NBA ids the All-time table uses; no id keeps the initials.

### Fixed
- **Finished games load even when the NBA's schedule file lags.** The box-score load used to wait for the season schedule file to mark a game final, which can trail the final buzzer by an hour or more. A game that tipped off 2+ hours ago is now read straight from its box score, which says itself whether the game is over; a game with a final box score is never shown as live again. Late West Coast games past midnight UTC are found by start time.
- **Fresher data on the site.** The board is cached for 2 minutes with at most 5 more of a stale copy (was 5 minutes plus up to an hour); player pages 5 + 10 minutes (was 10 + 60).
- **Nightly sweep gets three tries.** The Vercel backup trigger, which in practice starts every job because GitHub's own cron has never fired for this repo, now starts the nightly re-check (3 days of box scores, full re-rank) from 4:15 AM ET instead of 4:30.
- Board: the League Standings card no longer turns into a circle (a class clash with the lock-in status pills).
- Rankings: the Lock-in column sorts before anyone has played this week (by edge, then by the "Lock ≥ x" threshold it shows).
- Sleeper lock-in: last week shows its finished players instead of an empty table; "Show finished players" is greyed out there.
- News & injuries: the injury table no longer scrolls sideways on phones; the Early signals button hides when there are none.

### Removed
- Unused CSS from the old Compare head-to-head and earlier pages (27 rules), the unused `@vercel/schedules` package (the schedule lives in `vercel.json`) and `open-in-chrome.bat`.
- Three copies of the large-portrait markup are one helper now.

## v1.4.6 (2026-12-07)

### Changed
- **Sleeper lock-in redesign.** A new header with a week selector (‹ Dec 7 – 13 ›, last / this / next week; a past week's calls come out final, next week's are "Lock ≥ x" targets) beside the scoring picker.
- **Four summary cards:** Players tracked (with how many can still play and how many are out), Lock now (players whose newest game already beats their threshold, with the biggest edge), Top score this week (best single game, your scoring) and Live games (games the NBA marks in progress; no guessing from tip-off times).
- **Weekly schedule:** seven day tiles with the number of games, today highlighted; click a day to show only players whose team plays then, click again to clear.
- **Featured watchlist:** three cards with the NBA headshot, matchup, games remaining, the lock-in call and a faint team-logo watermark: starred players first, then the biggest lock edges, then the most valuable players still to play. Starring a player updates it at once.
- **One filter bar:** team, G / F / C, and separate **Show finished players** and **Show idle players** checkboxes (the old single checkbox turns both on), with the player count and week on the right.
- **The table:** #, a star column, player, team, Availability (coloured dot: Active / Questionable / Out …), Latest fantasy score, Games remaining, Next matchup, a Weekly status pill (Live, Upcoming, Questionable, Doubtful, Out, Final, Idle), Threshold, Edge and Call. Every column but Call sorts; edge stays the default. The lock-in math is unchanged.
- The board now loads last, this and next Monday–Sunday week of the schedule in full, for the week selector.

## v1.4.5 (2026-12-07)

### Changed
- **Player page tab bar, lighter still.** No box behind the bar any more: it sits straight on the page, and gets a soft backdrop only while it is pinned over content as you scroll.
- **One Export button** (round, on the right) replaces the three icons: it opens a small menu with Copy summary, Download CSV and Download image (arrow keys, Home / End and Esc work; a click outside closes it). The bar is now one row everywhere, phones included, instead of the icons dropping to a second line.
- The tab track's edge fade now updates when the window is resized.

## v1.4.4 (2026-12-07)

### Changed
- **Player page tab bar, cleaner.** The section tabs (Overview, Game Log, Advanced, Shooting, Splits) sit in the same glass pill track as every other segmented control, the chosen tab a bright pill; the full-width underline is gone. Copy summary, CSV and Snapshot image are round icon buttons with tooltips on the same row, so the bar is one line on the player page and in the drawer; "CSV downloaded." and the like show as a small note under them. When the bar sticks, it fades into the content instead of ending in a hard line.
- On phones the tabs take the full width and scroll sideways, with a soft fade on whichever edge has more tabs, the chosen tab kept in view; the export icons sit under them.

## v1.4.3 (2026-12-07)

### Changed
- **All-time seasons redesign.** The top three seasons among the rows shown sit in three cards above the table: a large outline place number, the NBA headshot, the name on two lines, season | team and FP/G (a NOW pill for 2026-27 seasons). Click a current player to open his profile, a historical season for its stat breakdown. The cards follow the scoring, filters and checkbox like the table.
- One control bar: position pills, a new **Era** filter (1960s–70s, 1980s–90s, 2000s–10s, 2020s), **Include current season** (now on by default; a saved choice is kept) and **Download (CSV)** of the table exactly as shown.
- The table: round NBA headshots for every row, historical players included (NBA person ids in `lib/history.mjs`, each checked to be a real photo), initials when a photo fails; every column sorts (# and Team added); the comparison column is a green / red pill. The "era" and "Now" tags in the rows are gone (tap an older season to see which stats were not tracked yet).

### Added
- **Hover tooltips** on everything new since v1.4.0 that needed one: every stat abbreviation on the player page (hero figures, Season Summary, Shooting Profile, Recent Games and Splits columns), shot-chart areas and shot-mix bars, percentile bars, the rank pill; on Compare, each head-to-head row, the "leads N of 7" pill, the radar labels and the Diff. column; on All-time, the top-3 cards, NOW pill, filters, season count, Download button, every stat column and each comparison pill (with both numbers). Radar labels, shot dots and zone rows now use the site's own tooltip instead of the browser's.

## v1.4.2 (2026-12-07)

### Changed
- **Compare page redesign.** One header row (title, L3–Season pills, Copy summary / CSV / Snapshot with icons). A single hero banner replaces the two player cards: large headshots at the outer edges, jersey number and rank, the name on two lines, position and full team name, the player picker, and the team logo in full colour beside each player, mirrored so the VS badge sits centred with equal space on both sides. In the middle, a round VS badge over a "leads N of 7" pill the same size as the pickers (green when someone leads).
- **Head-to-head (window)** card: the same seven rows, a "higher (winner) / lower" legend, and each row's gap from Player 1 in green (ahead) or red (behind).
- Below it, a three-card grid (two, then one, on narrower screens):
  - **Rolling fantasy point performance**: the chart now has a pill with each line's latest average at its end (on the Board too) and a legend with each player's window average.
  - **Player profile** radar: six axes, each a percentile among this season's ranked players over the chosen window: Scoring (PPG), Rebounding (RPG), Playmaking (APG), Efficiency (TS%), Shooting (3PM per game) and Versatility (the average of his PTS, REB, AST, STL, BLK and 3PM percentiles). Hover a label for both numbers.
  - **Efficiency breakdown**: eFG% and TS% over the window; USG%, AST% and REB% for the season (they need team totals), with green / red difference badges.
- An all-time season on either side keeps working: whole seasons, the radar and efficiency cards side by side (no USG%, AST% or REB% for old seasons), then the points breakdown table.
- Holds together at every window width and browser zoom: names scale to fit instead of being cut off, the team logo shrinks rather than covering text (hidden only on phones), photos never crop a face, and the two pickers stay level when one team name wraps.

### Added
- **REB% (rebound rate)** in the player detail data, from team and opponent box-score totals, next to USG% and AST%.

### Checked (Dec 7)
- Box scores are complete through Dec 6 (every finished game); the last ranking run was 5:23 PM MST.
- USG%, AST% and REB% for Wembanyama and Jokić (36.9 / 27.8, 19.8 / 40.4, 20.9 / 17.2) match an independent query over the box scores; eFG% and TS% over L5, L14 and Season match the last-N-games box scores; all twelve L5 radar percentiles match an independent query; the chart pills, legend and head-to-head fantasy points agree in every window.

## v1.4.1 (2026-12-07)

### Added
- **Rulers on every shot chart.** Down the left side, feet from the rim (0′ to 40′, a tick each foot, a label each 5 ft); across the top, feet out from the middle of the court (0′ to the 25′ sidelines). Hovering a shot shows made or missed, 2 or 3, and its distance in feet and inches (e.g. "23′ 9″ from the rim").

### Fixed
- **Most viewed no longer overlaps.** Each player chip keeps its full width (the rank number was hidden under the next chip's photo); the strip scrolls sideways with a fade at the edge, and the "Most viewed" label no longer gets cut.
- **Board hero players hover and click where you see them.** Each headshot's see-through corners used to catch the pointer, so the front player (#1) took hovers and clicks meant for #2 and #3. Now only each player's head and shoulders respond.

## v1.4.0 (2026-12-07)

### Changed
- **Player page redesign.** The full player page is now a dashboard: a hero banner (headshot over a faint team logo, name with a blue rank pill, team, number · position · age · height, a season picker, a My team button and six per-game figures), section tabs (Overview, Game Log, Advanced, Shooting, Splits) and two-column cards in place of the long stack. The older sections (why it moved, FP windows, benchmarks, availability, profile, story, nuggets, news, past seasons) are folded into cards. Navigation and colours are unchanged.

### Added
- **Shot chart** from the NBA play-by-play (made and missed on a half court, last 10 games or the season) with FG% by area: restricted area, in the paint, mid-range, above the break 3, corner 3.
- **Performance trend** (PTS, REB, AST, FP or MIN per game, with the season average), **percentile rankings** (all ranked players or the same position), **season summary**, **recent games** with result and TS%, **advanced metrics** (TS%, eFG%, USG%, AST%, AST/TOV, TOV%, 3PA rate, FT rate, FP per minute, each with a percentile) and **season splits** by situation, month and home / away.
- **Earlier seasons** on the player page: pick any regular season he has on file.
- **The player drawer** (click a player in any table) shows the same new view in one column, with its own season picker and tabs, in light and dark, on phones and desktops; "Open full page" and the full page's "← Dashboard" are buttons. The headshot keeps its shape at every width (cropped at the sides in narrow cards, never squeezed). The drawer is narrower (560px) with a compact hero: small photo beside the name, season picker in the corner, the six figures in one row.
- The rank shows once, as a blue "Rank #N" pill beside the name; the jersey number moved into the info line ("No. 1"). The favourite star is now a labelled "Add to My team" / "On My team" button beside the season picker, on the page and in the drawer. The faint team logo stays inside the top of the hero and no longer shows under the stats.
- The performance trend fills its card, and at mid widths the shot chart keeps its court and area table side by side (FG% only; made-attempted on hover), so the two cards line up without an empty band under the chart.
- Shot locations are stored per field-goal attempt (`core.player_shots`, migration `20261219000000`), read once per finished game by every scheduled run (live, nightly, backup trigger); a failed feed is retried on the next run. Production was filled with the season so far on release (336 games, 58,934 shots).

### Checked (Dec 7)
- Per-game averages match NBA.com (Gilgeous-Alexander, Wembanyama, Jokić, Dončić, James, Edwards); 2024-25 Gilgeous-Alexander 32.7 / 5.0 / 6.4, 51.9% FG.
- Shot zones use NBA.com's own zone edges (paint up to 13.8 ft from the baseline line, corner 3 below 8.8 ft) and agree with stats.nba.com on 2,611 of 2,612 shots tested. Made / attempted shots match every box score.
- AST% matches the box-score formula on NBA.com's totals; USG% is the same box-score estimate (Basketball-Reference method), about 1 point above NBA.com's tracking-based figure, as the card's note says.

## v1.3.14 (2026-12-07)

### Fixed
- **Board summary tiles no longer cut text off.** "Connect a league" and the line under each number (e.g. "Starred players, season") wrap inside the tile instead of ending in "…", at any window width or browser zoom. When a tile gets narrower than 200px, its round icon hides so the text gets the full width.

## v1.3.13 (2026-12-07)

### Added
- **Backup trigger for live updates.** GitHub's own schedule has never fired, so a Vercel schedule (`jobs-backup`, every 15 minutes) now checks whether the GitHub `live` job ran recently and starts it when it didn't: within about 15 minutes from 7 PM to 1 AM ET and about 30 minutes the rest of 10 AM – 3 AM, plus the 4 AM nightly re-rank. When GitHub's schedule works, the backup skips, so nothing runs twice. Each start shows under Recent jobs as `backup_trigger`. Needs `GITHUB_DISPATCH_TOKEN` in Vercel (the same token as "Refresh now"); only Vercel's scheduler can call it (`CRON_SECRET`).

### Changed
- The GitHub job start code is shared by "Refresh now" and the backup (`lib/server/github.mjs`).

## v1.3.12 (2026-12-07)

### Added
- **Site preview in the admin panel.** A new "Site preview" card shows the public site as visitors see it, as a laptop (1280×800, scaled to fit) or a phone (390×844, actual size, with the site's phone layout), with a page picker, Reload and "Open in a new tab". Framed views send no analytics.

### Changed
- **Security headers:** public pages can now be framed by this site only (`X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`) so the preview works; other sites still can't frame them. Admin pages are never framed (`DENY`, `frame-ancestors 'none'`) and may frame only this site (`frame-src 'self'`).

## v1.3.11 (2026-12-07)

### Changed
- **No glow above the players in the hero.** The blue and violet spotlight behind the trio, the side glows and the lens glow over the top are gone (dark and light themes, all widths); the faint specks and the players' own rim light stay.

## v1.3.10 (2026-12-07)

### Fixed
- **Admin "Refresh now" works again.** cdn.nba.com refuses Vercel's servers (403), so the button no longer fetches anything itself: it starts the GitHub Actions `live` job (box scores, injuries, re-rank), which finishes in about a minute and shows up under Recent jobs. Needs a `GITHUB_DISPATCH_TOKEN` in Vercel (fine-grained token, only this repo, Actions read and write); without it the button says so. Still once per 5 minutes; a failed press no longer blocks the next one.

## v1.3.9 (2026-12-07)

### Added
- **Admin password reset.** "Forgot password?" on the admin sign-in page emails a reset link back to `/admin/login`, which then asks for a new password (12+ characters, typed twice) and signs you out to sign in with it and your authenticator app. Reset links sent from the Supabase dashboard work too. Expired or already-used links (each works once, for an hour) show a plain explanation and a form to send a new one, instead of landing on the home page.

### Changed
- Jobs workflow: re-registered the GitHub Actions schedule (no scheduled run had ever fired).

## v1.3.8 (2026-12-07)

### Changed
- **No light beams in the hero.** The diagonal beams behind the players, the card's diagonal sweep, the light arc and the faint curved lines inside the hero card are gone; only the soft spotlight glow behind the players remains (dark and light themes, all widths). The rest of the site keeps its background curves.
- **Deploys:** the GitHub repo is now connected to Vercel, so every push to `main` deploys to production. This is the first release deployed that way.

## v1.3.7 (2026-12-07)

### Added
- **Page-view counts with Vercel Web Analytics.** Cookieless and anonymous: aggregate views per page (hash pages such as `#rankings` counted as their own pages, player profiles grouped as one route), never on the admin pages, nothing sent in development. The script is served from the site itself, so the security headers are unchanged. The Privacy Policy has a new "Page-view counts" section (effective December 7, 2026).

### Changed
- **Softer hero light beams:** about half as bright, with wider, gentler edges, in dark and light themes.

### Removed
- Leftover code from the old numbered podium hero (about 190 lines of unused CSS and the portrait tilt script).

## v1.3.6 (2026-12-07)

### Changed
- **New Board hero art: a clean three-player cut-out.** The top three ranked players' NBA headshot cut-outs, chest-up, with #1 centred, larger and in front and #2 / #3 overlapping behind his shoulders, over a dark backdrop with soft diagonal light beams and a lens glow. No rank numerals, name pills, photo frames or credits over the artwork; each player is still a button that opens their profile.
- **Tablets and small laptops (768–1100 px):** a smaller trio so faces never overlap in the narrower art column.
- **Phones:** the backdrop fades out on every edge so it blends into the card instead of ending in a hard line under the buttons.

## v1.3.5 (2026-12-07)

### Fixed
- **Hero rank numerals no longer overlap.** The "1" moved from the left of Wembanyama's head (where it ran into the "2") to the gap on his right, toward Dončić, so 2 · 1 · 3 each have their own space at every width from 375 px to 1920 px. On wide screens the "1" also sits lower so its top is no longer cut off by the card's edge.

## v1.3.4 (2026-12-07)

### Changed
- **Hero rebalance: the top-3 podium is the star of the Board card.** On desktop and tablets the podium takes ~56% of the card and the portraits reach near its top; the copy column is tighter. Big outlined rank numerals sit behind each player.
- **Phones (under 768 px):** compact headline and copy, My Team and Player Rankings side by side, then a full-width podium showcase with two-line name pills (name, then rank and score).
- One full-height fade at every width, pills stay crisp in dark and light mode, and no horizontal overflow at 375 px.

## v1.3.3 (2026-12-07)

### Fixed
- **Hero portraits on phones and tablets** (820 px and narrower): the side players stand on the card's edge instead of 14 px below it and the fade runs to the bottom, so Jokić's and Dončić's faces are no longer faded out or covered by their name pills (a v1.3.1 regression at small sizes). Wider screens are unchanged.

## v1.3.2 (2026-12-07)

### Changed
- **New icon:** the browser tab icon, home-screen icon and Apple touch icon are now the header logo's three rising bars, light on the site's dark card colour (replacing the old basketball-and-chart icon). Each size is drawn on whole pixels so it stays sharp: `favicon.ico` (16, 32, 48), `icon.svg`, `icon.png` (512), `apple-icon.png` (180).
- **Address back to https://sportsdata-live.vercel.app** (free; no custom domain). `SITE_URL` in `lib/brand.mjs` and the docs point there; livesportsdata.app was never registered.

## v1.3.1 (2026-12-07): Official Release

### Changed
- **Address: https://livesportsdata.app.** One `SITE_URL` in `lib/brand.mjs` sets the canonical URL, OpenGraph URL and robots host; docs and the vault-sync setup point at it. No `*.vercel.app` addresses remain in the code.

### Fixed
- **Hero portraits in light mode** fade cleanly into the card: a transparency mask in both themes, no dark shadow or floor tint under the fade, and the side players finish fading before the card's edge cuts them. Their name pills sit fully inside the card at every width.
- **ESPN news feed fails gracefully.** A rate limit, outage, HTML page or changed response gives one clear "ESPN news feed: …" message in the job log and the rest of the scheduled job carries on; one malformed article is skipped instead of the whole batch, and a story listed twice no longer fails the database write. New `test/news-feed.test.mjs`.

## v1.3.0 (2026-12-07)

### Added
- **Fuller player profiles.** `npm run nba-index` (laptop only; stats.nba.com refuses cloud servers) reads the NBA's player index for official height and weight, country, and the team a player came from when he had no college ("Before the NBA" on the profile and in the Player story). Migration `20261218000000_player_profile_fill.sql`, applied to Supabase.
- **Roster moves follow ESPN rosters.** The nightly bios job records when a player joined his current team (a trade is not undone by his last box score for the old team) and when he left every roster (waived players stay inactive until they play again). It now runs before the nightly re-rank. Position and jersey come from rosters, not box scores.
- No-league tiles on the Board are buttons that open the Leagues panel.
- Hero portraits lean toward the mouse (mouse only, off under reduced motion).

### Changed
- On narrow screens the open sidebar is an overlay with its own backdrop: a click outside, Escape or any link closes it; off-screen links leave the tab order.
- Tooltips open on keyboard focus only, so a tap on a phone no longer leaves one stuck open. Shorter search hint on phones.
- Custom dropdowns position themselves before highlighting an option, so opening one no longer scrolls the page and closes it.

### Security
- **Audit (Dec 7):** penetration test of the database, API, admin and browser code; no exploitable issue found. Full record in [docs/SECURITY-AUDIT.md](docs/SECURITY-AUDIT.md).
- New public tables no longer get visitor rights by default (migration `20261217000000_default_privileges.sql`); the two maintenance functions have a fixed search path (`20261216000000_function_search_path.sql`). Both applied to Supabase.
- `test/security.test.mjs` and new smoke checks lock the input rules, headers, sync token and database grants in place; `scripts/audit/` re-runs the live attacks.

### Fixed
- The closed sidebar (phones and tablets) and the closed player drawer can no longer be reached with Tab or by screen readers while off-screen.
- Leagues panel standings fit a 360 px phone.
- The header search field is usable on narrow phones (about 160 px wide at 360 px instead of 40).
- On touch screens every button, link, field and menu option is at least 44 × 44 px; mouse layouts are unchanged.
- Terms and Privacy show the contact email.

## v1.2.0 (2026-12-07)

### Added
- **Connected leagues (Sleeper and public ESPN), no accounts.** A Leagues side panel (same glass sheet and motion as the player drawer) connects a Sleeper league by username or a public ESPN league by ID or web address; you pick your team and can switch or remove leagues. Saved only in your browser. The Board's League Rank, Win %, Projected Finish, Team Performance, This Week's Matchup, Standings and Recent Activity now fill in from the league; without one they keep their empty states. My Team gets a Starred | League roster toggle.
- **Projected finish** for points leagues: this site's rest-of-season projections under the league's own scoring, best starting-lineup players each week, a win chance per remaining matchup, added to the current record.
- **"Use this league's scoring"** copies a league's points rules into your scoring settings (only when you press it); stats the site does not track are listed.
- Nightly job maps Sleeper player ids to NBA players by name (`core.player_ext_ids`, new migration).
- `npm run migrate` applies the database migrations to Supabase in order and remembers which ran. `npm run injuries`, `photos` and `jobs` now read `.env` too.
- Terms and Privacy explain what is sent to Sleeper and ESPN and what is not stored.

### Fixed (checked against a real ESPN league and a real Sleeper account)
- ESPN leagues that started mid-season no longer show 0 points for the weeks before they began.
- This Week's Matchup shows your own opponent, not the last pairing of the week.
- League Rank reads "No games yet" at 0–0 instead of a rank.
- Sleeper points leagues are recognised as points leagues; before the draft, Projected Finish reads "After the draft".
- ESPN Recent Activity comes from the league's transactions (ESPN's activity feed refuses even public leagues).

## v1.1.3 (2026-12-06)

### Added
- **Next update time in the header badge.** The badge in the top right now reads "Updated 4:43 PM · Next 5:22 PM MST" (in the visitor's own time zone; narrower screens show only the next time). Hovering explains what the next run does and the full schedule. The times come from `lib/schedule.mjs`, which the scheduled jobs also use, and a test checks every time the badge can show against the workflow's cron lines.

## v1.1.2 (2026-12-06)

### Changed
- **Game data every 15–30 minutes.** The injury poll and the game-night job are now one `live` job from 10 AM to 3 AM Eastern: every 15 min from 7 PM to 1 AM, when most games end, and every 30 min otherwise. From noon it also loads the box score of every game that has finished, so afternoon weekend and holiday games show within half an hour (before, nothing loaded until 7 PM, and only hourly). One re-rank per run, only if a status changed or a game finished. This is the most the 2,000 free GitHub Actions minutes a month allow (about 1,750 used); a test fails if the schedule would go over 1,800.

## v1.1.1 (2026-12-06)

### Fixed
- **Contact page form.** The "Write a message" card had collapsed into an 18 px strip with overlapping fields. Cause: v1.0.2 added a `.cf` class for the news label chips, and the Contact form already used `.cf`, so the chip rules (`display:inline-flex; height:18px`) won. The form now uses its own `.cform` class. Checked in dark and light: layout, contrast (all text at least 6.2:1 in light), the empty-message error, the character counter, Copy, and the Topic picker.

### Added
- **Sidebar open/close animation (wide screens).** The sidebar column narrows to 0 while the sidebar slides out by its own width, so the two stay in step (200 ms); once closed it is hidden from keyboard focus. Previously it disappeared at once.
- **Sidebar toggle state.** The toggle icon's left panel fills when the sidebar is open and empties when it is closed; the button also has a press state and a visible focus ring.
- **Page change transition.** The old page fades out for 110 ms before the new one rises in. If you click again during the fade, the newest page wins.

### Changed
- Player drawer slide shortened from 260 ms to 220 ms.
- `docs/PROJECT-HISTORY.md` added (after v1.1.0): the plan and build record from the first prototype on.

Tables and sorting stay instant. All motion is off under `prefers-reduced-motion`. No pages, routes, data or ranking rules changed.

**Full Changelog**: https://github.com/aarnavpuli11/sportsdata-live/compare/v1.1.0...v1.1.1

## v1.1.0 (2026-12-06)

- Obsidian glass redesign: smoked-glass cards, monochrome accents, matching light theme, motion on 160–200 ms with reduced-motion support.
- "Build. Manage. Win." Board overview: hero line-up, KPI strip, Top Performers, League News; league-only widgets show "No league connected".
- Sharper NBA headshots (small photo first, 1040 px swapped in) and a rebuilt Compare head-to-head with leader bars.
- Header search results panel with keyboard support.
- Dropdown menus open on top of nearby cards, anchored to their button, with roomier options and a selected check.

**Full Changelog**: https://github.com/aarnavpuli11/sportsdata-live/compare/v1.0.2...v1.1.0

## v1.0.2 (2026-12-06)

- News items: trade talk, early injury signals and box-score signals (coach's-decision DNPs, minutes drops, lineup moves), display only.
- Every claim labelled Official, Reported, Rumor or Box-score signal, with source links from one allowlist.
- Light-mode section outlines; motion pass (staggered entrances, hover/focus lift, toggle glide).

**Full Changelog**: https://github.com/aarnavpuli11/sportsdata-live/compare/v1.0.1...v1.0.2

## v1.0.1 (2026-12-06)

- Site icons from the basketball logo (tab, PNG and Apple home-screen).
- Next.js dev indicator badge hidden in local dev.

**Full Changelog**: https://github.com/aarnavpuli11/sportsdata-live/compare/v1.0.0...v1.0.1

## v1.0.0 (2026-12-06)

First release: Next.js app on real NBA data with the Supabase schema, ingest jobs, ranking engine, news inbox, vault sync and tests (build steps 1–9 and batches 3–5). See README and docs/PROJECT-HISTORY.md.
