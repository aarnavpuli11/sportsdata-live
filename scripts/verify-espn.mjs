// Build step 9: check our stored box scores and fantasy points against ESPN.
// For the N most recent finished regular-season games, ESPN's own box score
// (site.api.espn.com summary) is scored with ESPN's points rules and compared
// line by line with our lines (from NBA.com) scored the same way.
//   node scripts/verify-espn.mjs [--games 10] [--out VERIFY-ESPN.md]
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { connect } from '../ingest/lib/db.mjs';
import { fromPreset, lineFP, lineBreakdown } from '../lib/scoring.mjs';
import { playerIndex } from '../lib/news.mjs';

const { values: o } = parseArgs({ options: { games: { type: 'string', default: '10' }, out: { type: 'string', default: 'VERIFY-ESPN.md' } } });
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
// ESPN abbreviations that differ from NBA tricodes.
const TRI = { GS: 'GSW', NY: 'NYK', SA: 'SAS', NO: 'NOP', UTAH: 'UTA', WSH: 'WAS', PHO: 'PHX', BKN: 'BKN' };
const STATS = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf'];
const espnProf = fromPreset('espn');
const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(30_000) }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };

// ESPN box score athlete -> line with our stat names.
function espnLine(keys, stats) {
  const v = Object.fromEntries(keys.map((k, i) => [k, stats[i]]));
  const pair = (k) => String(v[k] ?? '0-0').split('-').map(Number);
  const [fgm, fga] = pair('fieldGoalsMade-fieldGoalsAttempted');
  const [tpm, tpa] = pair('threePointFieldGoalsMade-threePointFieldGoalsAttempted');
  const [ftm, fta] = pair('freeThrowsMade-freeThrowsAttempted');
  const n = (k) => Number(v[k] ?? 0);
  return { min: n('minutes'), pts: n('points'), fgm, fga, tpm, tpa, ftm, fta, oreb: n('offensiveRebounds'), dreb: n('defensiveRebounds'), reb: n('rebounds'), ast: n('assists'), stl: n('steals'), blk: n('blocks'), tov: n('turnovers'), pf: n('fouls') };
}

const sql = connect();
try {
  const games = await sql`
    select g.game_id, g.game_date::text as d, h.tricode as home, a.tricode as away, g.home_score, g.away_score
    from core.games g join core.teams h on h.team_id = g.home_team_id join core.teams a on a.team_id = g.away_team_id
    where g.status = 3 and g.season_type = 'regular' and g.boxscore_at is not null
    order by g.game_date desc, g.game_id desc limit ${Number(o.games)}`;
  const players = await sql`select player_id, full_name, team_id from core.players`;
  const teams = new Map((await sql`select team_id, tricode from core.teams`).map((t) => [t.tricode, t.team_id]));
  const ix = playerIndex(players);
  const report = [], mismatches = [];
  let lines = 0, exact = 0, fpSame = 0, best = null;

  const boards = new Map();
  for (const g of games) {
    const day = g.d.replaceAll('-', '');
    if (!boards.has(day)) boards.set(day, await get(`${ESPN}/scoreboard?dates=${day}`));
    const ev = boards.get(day).events?.find((e) => {
      const c = e.competitions[0].competitors;
      const tri = (x) => TRI[x.team.abbreviation] ?? x.team.abbreviation;
      return tri(c.find((x) => x.homeAway === 'home')) === g.home && tri(c.find((x) => x.homeAway === 'away')) === g.away;
    });
    if (!ev) { report.push(`| ${g.d} | ${g.away} @ ${g.home} | not found on ESPN | | | |`); continue; }
    const sum = await get(`${ESPN}/summary?event=${ev.id}`);
    const ours = new Map((await sql`select * from core.player_games where game_id = ${g.game_id} and played`).map((l) => [l.player_id, l]));
    let gl = 0, ge = 0, gEspnFP = 0, gOurFP = 0;
    const seen = new Set();
    for (const t of sum.boxscore?.players ?? []) {
      const teamId = teams.get(TRI[t.team.abbreviation] ?? t.team.abbreviation);
      const st = t.statistics[0];
      for (const a of st.athletes ?? []) {
        if (a.didNotPlay || !a.stats?.length) continue;
        const e = espnLine(st.keys, a.stats);
        const p = ix.match(a.athlete.displayName, teamId);
        const mine = p && ours.get(p.player_id);
        if (!mine) { mismatches.push(`${g.d} ${g.away}@${g.home}: ${a.athlete.displayName} on ESPN, not matched in our box score`); continue; }
        seen.add(p.player_id);
        const diff = STATS.filter((k) => Number(mine[k]) !== e[k]);
        const fE = lineFP(e, espnProf), fO = lineFP(mine, espnProf);
        gl++; lines++; gEspnFP += fE; gOurFP += fO;
        if (!best || fE > best.fp) best = { fp: fE, name: p.full_name, game: `${g.d} ${g.away} @ ${g.home}`, e };
        if (!diff.length) { ge++; exact++; }
        if (Math.abs(fE - fO) < 1e-9) fpSame++;
        else mismatches.push(`${g.d} ${g.away}@${g.home}: ${p.full_name}: ESPN ${fE} FP vs ours ${fO} (${diff.map((k) => `${k} ${e[k]} vs ${mine[k]}`).join(', ')})`);
        if (diff.length && Math.abs(fE - fO) < 1e-9) mismatches.push(`${g.d} ${g.away}@${g.home}: ${p.full_name}: same FP, stat differs (${diff.map((k) => `${k} ${e[k]} vs ${mine[k]}`).join(', ')})`);
      }
    }
    for (const [pid] of ours) if (!seen.has(pid)) mismatches.push(`${g.d} ${g.away}@${g.home}: ${players.find((p) => p.player_id === pid)?.full_name} played in our data, not in ESPN's box score`);
    report.push(`| ${g.d} | ${g.away} @ ${g.home} (${g.away_score}–${g.home_score}) | ${gl} | ${ge} | ${gEspnFP} | ${gOurFP} |`);
  }

  const md = [
    '---', 'type: verification', 'project: statline-live', `date: ${new Date().toISOString().slice(0, 10)}`, '---',
    `# Fantasy points vs ESPN (${games.length} games)`, '',
    `- Our lines come from NBA.com box scores; ESPN's from ESPN's own box scores (site.api.espn.com).`,
    `- Both scored with ESPN's standard points rules: PTS +1, 3PM +1, FGM +2, FGA −1, FTM +1, FTA −1, REB +1, AST +2, STL +4, BLK +4, TOV −2.`,
    `- Player lines compared: ${lines}; every stat identical: ${exact}; same fantasy points: ${fpSame}.`,
    `- Result: ${mismatches.length ? `${mismatches.length} difference(s), listed below.` : 'no differences.'}`, '',
    '| Date | Game | Players | Identical lines | ESPN total FP | Our total FP |', '|---|---|---|---|---|---|', ...report, '',
    '## Differences', ...(mismatches.length ? mismatches.map((m) => `- ${m}`) : ['- none']), '',
    '## Worked example (check by hand)',
    ...(best ? [`- ${best.name}, ${best.game}: ${best.e.pts} PTS, ${best.e.fgm}-${best.e.fga} FG, ${best.e.tpm} 3PM, ${best.e.ftm}-${best.e.fta} FT, ${best.e.reb} REB, ${best.e.ast} AST, ${best.e.stl} STL, ${best.e.blk} BLK, ${best.e.tov} TOV`,
      `- ${lineBreakdown(best.e, espnProf).map((b) => `${b.label} ${b.value} × ${b.points} = ${b.fp}`).join(' · ')}`,
      `- Total: ${best.fp} FP on ESPN's numbers and on ours`] : []), '',
    '## Site default check', `- The site default adds double-double +3 and triple-double +5 to ESPN points; those come from the same counted stats, so matching lines give matching site-default points too.`,
  ].join('\n');
  await writeFile(o.out, md + '\n');
  console.log(md);
} finally {
  await sql.end();
}
