"""One-time career backfill from stats.nba.com (run on the laptop: stats.nba.com
blocks cloud IPs).

Downloads LeagueGameLog for every season back to 2003-04 (regular season +
playoffs, ~46 calls), keeps the game lines of players on a current roster, and
writes JSON files to data/backfill/. Load them with:

    node ingest/load-backfill.mjs

Usage:
    .venv\\Scripts\\python backfill\\backfill.py                  # all seasons
    .venv\\Scripts\\python backfill\\backfill.py --seasons 2024-25 2025-26

Finished seasons are cached (data/backfill/*.json); re-running skips them.
"""
import argparse
import json
import sys
import time
from collections import defaultdict
from pathlib import Path

from nba_api.stats.endpoints import leaguegamelog, playerindex

CURRENT = "2026-27"
FIRST = 2003  # 2003-04: LeBron James' rookie season, the oldest active career
OUT = Path(__file__).resolve().parent.parent / "data" / "backfill"
TYPES = {"Regular Season": "regular", "Playoffs": "playoffs"}
PAUSE = 1.5  # seconds between calls; stats.nba.com throttles bursts


def season_str(y):
    return f"{y}-{str(y + 1)[-2:]}"


def call(fn, tries=4):
    for i in range(1, tries + 1):
        try:
            return fn()
        except Exception as e:  # timeouts / connection resets are common
            if i == tries:
                raise
            wait = 10 * i
            print(f"  retry in {wait}s ({e.__class__.__name__})", file=sys.stderr)
            time.sleep(wait)


def active_players():
    """Players on a current roster, from the NBA player index (also gives
    position and jersey, which box scores only list for starters)."""
    d = call(lambda: playerindex.PlayerIndex(
        season=CURRENT, league_id="00", timeout=60
    ).get_normalized_dict())["PlayerIndex"]
    out = []
    for p in d:
        if not p.get("ROSTER_STATUS"):
            continue
        first, last = p["PLAYER_FIRST_NAME"] or "", p["PLAYER_LAST_NAME"] or ""
        out.append({
            "player_id": p["PERSON_ID"],
            "full_name": f"{first} {last}".strip(),
            "first_name": first,
            "last_name": last,
            "first_season": season_str(int(p["FROM_YEAR"])) if p.get("FROM_YEAR") else None,
            "team_id": p.get("TEAM_ID") or None,
            "position": p.get("POSITION") or None,   # G, F, C, G-F, F-C ...
            "jersey": p.get("JERSEY_NUMBER") or None,
        })
    return out


def season_file(season, stype, active_ids):
    rows = call(lambda: leaguegamelog.LeagueGameLog(
        season=season, season_type_all_star=stype,
        player_or_team_abbreviation="P", league_id="00", timeout=60,
    ).get_normalized_dict())["LeagueGameLog"]

    kind = TYPES[stype]
    # Games and team totals come from every player's line, before filtering.
    teams = {}
    game_teams = defaultdict(dict)  # game_id -> team_id -> {home, pts}
    for r in rows:
        teams[r["TEAM_ID"]] = {"team_id": r["TEAM_ID"], "tricode": r["TEAM_ABBREVIATION"], "name": r["TEAM_NAME"]}
        t = game_teams[r["GAME_ID"]].setdefault(r["TEAM_ID"], {"home": " vs. " in r["MATCHUP"], "pts": 0, "date": r["GAME_DATE"]})
        t["pts"] += r["PTS"] or 0

    games = []
    team_games = defaultdict(int)
    for gid, ts in game_teams.items():
        for tid in ts:
            team_games[tid] += 1
        home = [tid for tid, t in ts.items() if t["home"]]
        away = [tid for tid, t in ts.items() if not t["home"]]
        if len(ts) != 2:
            print(f"  skip game {gid}: {len(ts)} teams in log", file=sys.stderr)
            continue
        if len(home) != 1:
            # Neutral site (NBA Cup semis, Mexico City/Europe games): both logs
            # say "@". History-only, so pick a side deterministically.
            a_id, h_id = sorted(ts)
            away, home = [a_id], [h_id]
        h, a = ts[home[0]], ts[away[0]]
        games.append({
            "game_id": gid, "season": season, "season_type": kind, "game_date": h["date"][:10],
            "home_team_id": home[0], "away_team_id": away[0],
            "home_score": h["pts"], "away_score": a["pts"], "status": 3,
        })

    def num(v):
        return None if v is None else int(v)

    lines = []
    for r in rows:
        if r["PLAYER_ID"] not in active_ids:
            continue
        lines.append({
            "game_id": r["GAME_ID"], "player_id": r["PLAYER_ID"], "team_id": r["TEAM_ID"],
            "season": season, "season_type": kind, "game_date": r["GAME_DATE"][:10],
            "played": True, "minutes": r["MIN"],
            "pts": num(r["PTS"]), "fgm": num(r["FGM"]), "fga": num(r["FGA"]),
            "tpm": num(r["FG3M"]), "tpa": num(r["FG3A"]), "ftm": num(r["FTM"]), "fta": num(r["FTA"]),
            "oreb": num(r["OREB"]), "dreb": num(r["DREB"]), "reb": num(r["REB"]),
            "ast": num(r["AST"]), "stl": num(r["STL"]), "blk": num(r["BLK"]),
            "tov": num(r["TOV"]), "pf": num(r["PF"]),
        })
    return {
        "season": season, "season_type": kind,
        "teams": list(teams.values()),
        "games": games,
        "team_games": [{"season": season, "season_type": kind, "team_id": t, "games": n} for t, n in team_games.items()],
        "lines": lines,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seasons", nargs="*", help="e.g. 2024-25 (default: 2003-04 through last season)")
    ap.add_argument("--refresh-active", action="store_true", help="re-download the active player list")
    args = ap.parse_args()

    OUT.mkdir(parents=True, exist_ok=True)
    active_path = OUT / "active_players.json"
    if args.refresh_active or not active_path.exists():
        active = call(active_players)
        active_path.write_text(json.dumps(active))
        time.sleep(PAUSE)
    active = json.loads(active_path.read_text())
    active_ids = {p["player_id"] for p in active}
    print(f"{len(active_ids)} active players")

    last = int(CURRENT[:4]) - 1
    seasons = args.seasons or [season_str(y) for y in range(FIRST, last + 1)]
    total = 0
    for season in seasons:
        for stype, kind in TYPES.items():
            path = OUT / f"{season}_{kind}.json"
            if path.exists():
                n = len(json.loads(path.read_text())["lines"])
                print(f"{season} {kind}: cached, {n} lines")
                total += n
                continue
            data = season_file(season, stype, active_ids)
            path.write_text(json.dumps(data))
            print(f"{season} {kind}: {len(data['games'])} games, {len(data['lines'])} active-player lines")
            total += len(data["lines"])
            time.sleep(PAUSE)
    print(f"done: {total} lines in {OUT}")


if __name__ == "__main__":
    main()
