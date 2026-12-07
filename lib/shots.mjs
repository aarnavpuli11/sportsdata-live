// Shot zones from the NBA play-by-play's legacy coordinates (tenths of a foot
// from the rim: x across the court, y toward half court; the baseline is at
// y = -47.5). The feed has no zone field any more, so zones use the
// boundaries of stats.nba.com's own SHOT_ZONE_BASIC (fitted Dec 7, 2026 on
// 2,612 shots of 8 players: every shot but one bad line-call agrees):
//   restricted area   2-pointer within 4 ft of the rim
//   in the paint      other 2-pointers inside the 16 ft lane, up to y = 138
//                     (NBA's zone stops short of the free-throw line)
//   mid-range         every other 2-pointer
//   corner 3          3-pointer with y <= 88 (NBA counts 90+ as above the
//                     break)
//   above the break 3 every other 3-pointer (heaves included)
export const ZONES = [
  ['ra', 'Restricted area'],
  ['paint', 'In the paint'],
  ['mid', 'Mid-range'],
  ['ab3', 'Above the break 3'],
  ['c3', 'Corner 3'],
];

export function zoneOf(x, y, three) {
  if (three) return y <= 88 ? 'c3' : 'ab3';
  if (Math.hypot(x, y) <= 40) return 'ra';
  if (Math.abs(x) <= 80 && y <= 138) return 'paint';
  return 'mid';
}

// Field-goal attempts from a play-by-play payload, as core.player_shots rows.
// game: the core.games row (game_id, season, season_type, game_date).
export function parseShots(json, game) {
  const out = [];
  for (const a of json?.game?.actions ?? []) {
    if (a.isFieldGoal !== 1 || !a.personId || !a.teamId) continue;
    if (a.shotResult !== 'Made' && a.shotResult !== 'Missed') continue;
    const x = Number(a.xLegacy), y = Number(a.yLegacy);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push({
      game_id: game.game_id,
      action_no: a.actionNumber,
      player_id: a.personId,
      team_id: a.teamId,
      season: game.season,
      season_type: game.season_type,
      game_date: game.game_date,
      period: a.period ?? null,
      x: Math.round(x),
      y: Math.round(y),
      made: a.shotResult === 'Made',
      three: a.actionType === '3pt',
    });
  }
  return out;
}
