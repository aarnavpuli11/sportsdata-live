---
type: verification
project: statline-live
date: 2026-12-06
---
# Fantasy points vs ESPN (10 games)

- Our lines come from NBA.com box scores; ESPN's from ESPN's own box scores (site.api.espn.com).
- Both scored with ESPN's standard points rules: PTS +1, 3PM +1, FGM +2, FGA −1, FTM +1, FTA −1, REB +1, AST +2, STL +4, BLK +4, TOV −2.
- Player lines compared: 212; every stat identical: 212; same fantasy points: 212.
- Result: no differences.

| Date | Game | Players | Identical lines | ESPN total FP | Our total FP |
|---|---|---|---|---|---|
| 2026-12-05 | MEM @ POR (102–88) | 25 | 25 | 381 | 381 |
| 2026-12-05 | BOS @ DET (117–103) | 24 | 24 | 483 | 483 |
| 2026-12-04 | SAS @ DAL (129–122) | 19 | 19 | 522 | 522 |
| 2026-12-04 | PHI @ ATL (98–107) | 19 | 19 | 445 | 445 |
| 2026-12-03 | UTA @ POR (109–118) | 19 | 19 | 463 | 463 |
| 2026-12-03 | CLE @ CHI (116–104) | 25 | 25 | 454 | 454 |
| 2026-12-03 | WAS @ MIA (121–125) | 21 | 21 | 534 | 534 |
| 2026-12-02 | TOR @ SAS (109–120) | 21 | 21 | 458 | 458 |
| 2026-12-02 | IND @ ATL (127–119) | 20 | 20 | 504 | 504 |
| 2026-12-02 | MIN @ LAC (124–122) | 19 | 19 | 503 | 503 |

## Differences
- none

## Worked example (check by hand)
- Daniel Gafford, 2026-12-04 SAS @ DAL: 32 PTS, 12-17 FG, 3 3PM, 5-8 FT, 11 REB, 5 AST, 3 STL, 1 BLK, 1 TOV
- Points scored 32 × 1 = 32 · 3-pointers made 3 × 1 = 3 · Field goals made 12 × 2 = 24 · Field goal attempts 17 × -1 = -17 · Free throws made 5 × 1 = 5 · Free throw attempts 8 × -1 = -8 · Rebounds 11 × 1 = 11 · Assists 5 × 2 = 10 · Steals 3 × 4 = 12 · Blocks 1 × 4 = 4 · Turnovers 1 × -2 = -2
- Total: 74 FP on ESPN's numbers and on ours

## Site default check
- The site default adds double-double +3 and triple-double +5 to ESPN points; those come from the same counted stats, so matching lines give matching site-default points too.
