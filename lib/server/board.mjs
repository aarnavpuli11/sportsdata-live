// Data the public site loads: one compact "board" for lists and rankings, and
// a per-player detail for the drawer. Stat sums are sent as arrays in COLS
// order (lib/board-format.mjs unpacks them in the browser).
import { asPublic } from './db.mjs';
import { COLS, FLAG_COLS, LINE_COLS } from '../board-format.mjs';
import { etDay, addDays, weekOf } from '../et.mjs';

const num = (v) => (v == null ? 0 : Number(v));
const pack = (o) => COLS.map((c) => num(o?.[c]));
const win = (t, o) => (t != null && o != null && Number(t) > Number(o) ? 1 : 0);
const flags = (l, tw) => FLAG_COLS.map((c) => (c === 'gs' ? (l.starter ? 1 : 0) : c === 'tw' ? tw : c === 'dq' ? num(l.dq ?? (l.pf >= 6 ? 1 : 0)) : num(l[c])));

export function buildBoard() {
  return asPublic(async (sql) => {
    const snaps = await sql`select slot, run_at, input from public.ranking_snapshots`;
    const teams = await sql`select team_id, tricode, city, name from public.teams order by tricode`;
    const players = await sql`select player_id, full_name, team_id, position, jersey, photo from public.players where is_active`;
    const extra = await sql`select * from public.player_windows where win in ('L3', 'L7')`;
    const [{ season }] = await sql`select max(season) as season from public.games where season_type = 'regular'`;
    // Last regular-season game day: connected leagues spread each player's
    // games left over the weeks until then.
    const [{ season_end: end }] = await sql`select max(game_date)::text as season_end from public.games where season = ${season} and season_type = 'regular'`;
    // Schedule around today (Eastern): last week for back-to-backs and the
    // Sleeper lock-in week, the next ten days for matchups. Times are UTC
    // instants; the browser shows them in Eastern time. The window always
    // covers last, this and next Monday–Sunday week whole, for the lock-in
    // page's week arrows.
    const today = etDay(), wk = weekOf(today);
    const from = [addDays(today, -8), addDays(wk.start, -7)].sort()[0], to = [addDays(today, 10), addDays(wk.end, 7)].sort()[1];
    const sched = await sql`
      select game_date::text as d, start_time, home_team_id, away_team_id, status
      from public.games
      where season_type = 'regular'   -- the NBA Cup final does not count in stats
        and game_date between ${from}::date and ${to}::date
      order by game_date, start_time nulls last`;
    const recent = await sql`
      select * from (
        select l.*, case when g.home_team_id = l.team_id then g.home_score else g.away_score end as ts,
               case when g.home_team_id = l.team_id then g.away_score else g.home_score end as os,
               row_number() over (partition by l.player_id order by l.game_date desc) as rn
        from public.player_games l join public.games g using (game_id)
        where l.season = ${season} and l.season_type = 'regular' and l.played
      ) x where rn <= 14
      order by player_id, game_date`;

    // Where each status came from, and confirmed news posts (no pasted text).
    const src = await sql`select player_id, source, tier, url, reported_at from public.player_status`;
    const news = await sql`
      select player_id, source, tier, status, return_date::text as return_date, cap, tags, url, reported_at, return_confirmed
      from public.news order by reported_at desc limit 40`;
    // News items (trade talk, early signals, stories): display only. A database
    // without the 20261214 migration yet just shows none (42P01: no such view).
    // A savepoint keeps that error from aborting the rest of this transaction.
    const items = await sql.savepoint((sp) => sp`
      select id, player_id, team_id, kind, confidence, source, tier, headline, url, reported_at
      from public.news_items order by reported_at desc, id desc limit 150`).catch((e) => { if (e.code === '42P01') return []; throw e; });
    // Freshness: newest game in the stats and newest status change.
    const [fresh] = await sql`
      select (select max(game_date)::text from public.player_games where season = ${season} and played) as games,
             (select max(updated_at) from public.player_status) as statuses,
             now() as built`;

    // Availability this season: box-score rows (one per team game he was on
    // the roster for, played or not), games played, and the second nights of
    // his team's back-to-backs (rest 0) with how many of those he played.
    const availRows = await sql`
      with tg as (
        select game_id, game_date, home_team_id as team_id from public.games where season = ${season} and season_type = 'regular' and status = 3
        union all
        select game_id, game_date, away_team_id from public.games where season = ${season} and season_type = 'regular' and status = 3
      ),
      rest as (
        select game_id, team_id, game_date - lag(game_date) over (partition by team_id order by game_date) - 1 as rest from tg
      )
      select l.player_id, count(*)::int as tg, count(*) filter (where l.played)::int as gp,
             count(*) filter (where r.rest = 0)::int as b2b,
             count(*) filter (where r.rest = 0 and l.played)::int as b2b_played
      from public.player_games l
      join rest r on r.game_id = l.game_id and r.team_id = l.team_id
      where l.season = ${season} and l.season_type = 'regular'
      group by l.player_id`;

    const runs = {}, inputs = {};
    // Runs stored before a stat was added (v1.8.2) lack its sums. The 24 h and
    // 7 d runs borrow his per-game rate from the newest run, so scoring a new
    // stat does not show up as everyone moving.
    const nowW = new Map(snaps.filter((r) => r.slot === 'now').map((r) => [r.input.player_id, r.input.w]));
    const filled = (id, k, w) => {
      const n = nowW.get(id)?.[k];
      if (!n?.gp || !w.gp || COLS.every((c) => w[c] != null)) return w;
      return { ...Object.fromEntries(COLS.map((c) => [c, (num(n[c]) / n.gp) * w.gp])), ...w };
    };
    // Starts, flagrants and ejections are on file from 2026-27 only: past
    // seasons borrow this season's per-game rate, so scoring one of them does
    // not drag the past-season part of the projection down.
    const noPast = ['gs', 'ff', 'ej'];
    const pastRates = (k, v, S) => (k !== 'P1' && k !== 'P2' ? v : { ...v, ...Object.fromEntries(noPast.map((c) => [c, S?.gp ? (num(S[c]) / S.gp) * num(v.gp) : 0])) });
    // Older snapshots ranked before L3/L7 rode along: fill those from the
    // current windows. Past slots only need what the ranking reads.
    const RANK_WINS = new Set(['Season', 'L14', 'L5', 'P1', 'P2']);
    let needExtra = false;
    for (const r of snaps) {
      runs[r.slot] = r.run_at;
      const i = r.input;
      if (r.slot === 'now' && !i.w.L3) needExtra = true;
      (inputs[r.slot] ??= []).push([
        i.player_id, i.team_id, i.gp, +i.mpg.toFixed(2), +i.l14_mpg.toFixed(2), i.g_rem,
        i.status, i.tags, +i.r.toFixed(4),
        Object.fromEntries(Object.entries(i.w).filter(([k]) => r.slot === 'now' || RANK_WINS.has(k)).map(([k, v]) => [k, pack(pastRates(k, r.slot === 'now' ? v : filled(i.player_id, k, v), nowW.get(i.player_id)?.Season))])),
        i.r_default ? 1 : 0,
      ]);
    }
    const ex = {};
    if (needExtra) for (const w of extra) (ex[w.player_id] ??= {})[w.win] = pack(w);
    const rec = {};
    for (const l of recent) {
      (rec[l.player_id] ??= []).push([l.game_date.toISOString().slice(0, 10), ...LINE_COLS.map((c) => num(l[c])), ...flags(l, win(l.ts, l.os))]);
    }
    return {
      v: 1,
      season,
      end,
      runs,
      fresh: { games: fresh?.games ?? null, statuses: fresh?.statuses ?? null, built: fresh?.built ?? null },
      // [id, tricode, full name, city, nickname]
      teams: teams.map((t) => [t.team_id, t.tricode, `${t.city} ${t.name}`.trim(), t.city, t.name]),
      // [Eastern date, tip-off (ISO, or null if not set), home, away, status 1/2/3]
      games: sched.map((g) => [g.d, g.start_time ? new Date(g.start_time).toISOString() : null, g.home_team_id, g.away_team_id, g.status]),
      players: players.map((p) => [p.player_id, p.full_name, p.team_id, p.position, p.jersey, p.photo === false ? 0 : 1]),
      inputs,
      extra: ex,
      recent: rec,
      src: Object.fromEntries(src.map((r) => [r.player_id, [r.source, r.tier, r.url, r.reported_at]])),
      news: news.map((n) => [n.player_id, n.source, n.tier, n.status, n.return_date, n.cap, n.tags, n.url, n.reported_at, n.return_confirmed ? 1 : 0]),
      // [id, player_id, team_id, kind, confidence, source, tier, headline, url, reported_at]
      items: items.map((i) => [Number(i.id), i.player_id, i.team_id, i.kind, i.confidence, i.source, i.tier, i.headline, i.url, i.reported_at]),
      // player id -> [team games on roster, played, B2B second nights, played of those]
      avail: Object.fromEntries(availRows.map((a) => [a.player_id, [a.tg, a.gp, a.b2b, a.b2b_played]])),
    };
  });
}

// NBA index height "6-9" -> the 6' 9" form ESPN uses.
export const nbaHeightText = (h) => { const m = /^(\d)-(\d{1,2})$/.exec(String(h ?? '')); return m ? `${m[1]}' ${m[2]}"` : null; };

// want: a season ('2025-26') to show instead of the current one; only seasons
// he has regular-season games in are served (anything else = current).
export function buildPlayer(id, want = null) {
  return asPublic(async (sql) => {
    const [p] = await sql`
      select p.player_id, p.full_name, p.team_id, p.position, p.jersey, t.tricode
      from public.players p left join public.teams t using (team_id) where p.player_id = ${id}`;
    if (!p) return null;
    // Bio columns arrive with the player_bios migration; older databases
    // without it just send no bio.
    // (A savepoint, so a missing column does not abort the transaction.)
    const [bio] = await sql.savepoint((sp) => sp`
      select birth_date::text as birth_date, height, weight, college, birthplace, first_season,
             draft_year, draft_round, draft_pick, draft_team, draft_checked
      from public.players where player_id = ${id}`).catch(() => [null]);
    // NBA player index columns (player_profile_fill migration); older databases skip them.
    const [nba] = await sql.savepoint((sp) => sp`
      select pre_nba, country, nba_height, nba_weight from public.players where player_id = ${id}`).catch(() => [null]);
    const [{ season: cur }] = await sql`select max(season) as season from public.games where season_type = 'regular'`;
    const seasons = (await sql`
      select distinct season from public.player_games
      where player_id = ${id} and season_type = 'regular' order by season desc`).map((r) => r.season);
    if (!seasons.includes(cur)) seasons.unshift(cur);
    const season = want && seasons.includes(want) ? want : cur;
    // Game log for that season with opponent, home/away, days of rest and the score.
    const log = await sql`
      with tg as (
        select game_id, game_date, home_team_id as team_id from public.games where season = ${season}
        union all
        select game_id, game_date, away_team_id from public.games where season = ${season}
      ),
      rest as (
        select game_id, team_id,
               game_date - lag(game_date) over (partition by team_id order by game_date) - 1 as rest
        from tg
      )
      select l.*, g.home_team_id = l.team_id as home,
             ot.tricode as opp, ot.team_id as opp_id, r.rest,
             case when g.home_team_id = l.team_id then g.home_score else g.away_score end as team_score,
             case when g.home_team_id = l.team_id then g.away_score else g.home_score end as opp_score
      from public.player_games l
      join public.games g using (game_id)
      join public.teams ot on ot.team_id = case when g.home_team_id = l.team_id then g.away_team_id else g.home_team_id end
      left join rest r on r.game_id = l.game_id and r.team_id = l.team_id
      where l.player_id = ${id} and l.season = ${season} and l.season_type in ('regular', 'playoffs', 'playin')
      order by l.game_date`;
    // Past regular seasons as stat sums (same bonus rules as player_windows).
    // Starts, flagrants and ejections are not on file for them.
    const past = await sql`
      select l.season, count(*)::int as gp, sum(minutes) as min,
             sum(pts) pts, sum(fgm) fgm, sum(fga) fga, sum(tpm) tpm, sum(tpa) tpa, sum(ftm) ftm, sum(fta) fta,
             sum(oreb) oreb, sum(dreb) dreb, sum(reb) reb, sum(ast) ast, sum(stl) stl, sum(blk) blk,
             sum(tov) tov, sum(pf) pf, coalesce(sum(tf), 0) as tech,
             count(*) filter (where (pts>=10)::int+(reb>=10)::int+(ast>=10)::int+(stl>=10)::int+(blk>=10)::int >= 2)::int as dd,
             count(*) filter (where (pts>=10)::int+(reb>=10)::int+(ast>=10)::int+(stl>=10)::int+(blk>=10)::int >= 3)::int as td,
             count(*) filter (where pts >= 40)::int as p40,
             count(*) filter (where pts >= 50)::int as p50,
             count(*) filter (where (pts>=10)::int+(reb>=10)::int+(ast>=10)::int+(stl>=10)::int+(blk>=10)::int >= 4)::int as qd,
             count(*) filter (where ast >= 15)::int as a15, count(*) filter (where reb >= 20)::int as r20,
             count(*) filter (where pf >= 6)::int as dq,
             count(*) filter (where case when g.home_team_id = l.team_id then g.home_score > g.away_score else g.away_score > g.home_score end)::int as tw
      from public.player_games l join public.games g using (game_id)
      where l.player_id = ${id} and l.season < ${cur} and l.season_type = 'regular' and l.played
      group by l.season order by l.season desc`;
    // Shot locations (lib/shots.mjs), regular season, grouped by game day:
    // { 'YYYY-MM-DD': [[x, y, made 1/0, three 1/0], ...] }. On file from the
    // 2026-27 season on; a database without the player_shots migration sends none.
    const shotRows = await sql.savepoint((sp) => sp`
      select game_date::text as d, x, y, made, three from public.player_shots
      where player_id = ${id} and season = ${season} and season_type = 'regular'
      order by game_date`).catch(() => null);
    const shots = shotRows ? {} : null;
    for (const r of shotRows ?? []) (shots[r.d] ??= []).push([r.x, r.y, r.made ? 1 : 0, r.three ? 1 : 0]);
    // Usage, assist and rebound rate need team totals for each game he played, so they
    // are for the current season only (past seasons hold only players still
    // active, so their team totals are incomplete). Percentiles are against
    // the players the rankings count (5+ games, 15+ MPG).
    let adv = null;
    if (season === cur) {
      const rows = await sql`
        with tm as (
          select game_id, team_id, sum(minutes) as mp, sum(fga) as fga, sum(fta) as fta, sum(tov) as tov, sum(fgm) as fgm, sum(reb) as reb
          from public.player_games where season = ${cur} and season_type = 'regular' and played
          group by game_id, team_id
        ), pl as (
          select l.player_id, count(*) as gp, sum(l.minutes) as mp, sum(l.fga) as fga, sum(l.fta) as fta, sum(l.tov) as tov,
                 sum(l.fgm) as fgm, sum(l.ast) as ast,
                 sum(t.mp) as tmp, sum(t.fga) as tfga, sum(t.fta) as tfta, sum(t.tov) as ttov, sum(t.fgm) as tfgm,
                 sum(o.reb) as oppreb, sum(t.mp) filter (where o.reb is not null) as rtmp,
                 sum(l.minutes) filter (where o.reb is not null) as rmp, sum(l.reb) filter (where o.reb is not null) as rreb,
                 sum(t.reb) filter (where o.reb is not null) as rtreb
          from public.player_games l join tm t using (game_id, team_id)
          left join tm o on o.game_id = l.game_id and o.team_id <> l.team_id
          where l.season = ${cur} and l.season_type = 'regular' and l.played
          group by l.player_id
        )
        select player_id, gp::int, mp::float8 as mp,
               100 * (fga + 0.44 * fta + tov) * (tmp / 5) / nullif(mp * (tfga + 0.44 * tfta + ttov), 0) as usg,
               100 * ast / nullif((mp / nullif(tmp / 5, 0)) * tfgm - fgm, 0) as astp,
               100 * rreb * (rtmp / 5) / nullif(rmp * (rtreb + oppreb), 0) as rebp
        from pl`;
      const me = rows.find((r) => r.player_id === id);
      const pool = rows.filter((r) => r.gp >= 5 && r.mp / r.gp >= 15);
      const rank = (k, v) => (v == null || !pool.length ? null : Math.round((100 * pool.filter((r) => r[k] != null && Number(r[k]) < v).length) / pool.length));
      if (me) {
        const usg = me.usg == null ? null : Number(me.usg), astp = me.astp == null ? null : Number(me.astp), rebp = me.rebp == null ? null : Number(me.rebp);
        adv = { usg, astp, rebp, usgP: rank('usg', usg), astpP: rank('astp', astp), rebpP: rank('rebp', rebp), pool: pool.length };
      }
    }
    return {
      v: 1,
      player: [p.player_id, p.full_name, p.team_id, p.position, p.jersey],
      season,
      cur,
      seasons,
      // [date, opp, home, rest, played, dnp reason, type, ...LINE_COLS,
      //  team score, opp score (null if not on file), opp team id, starter 1/0, ...FLAG_COLS]
      log: log.map((l) => [
        l.game_date.toISOString().slice(0, 10), l.opp, l.home, l.rest == null ? 3 : Number(l.rest),
        l.played ? 1 : 0, l.dnp_reason, l.season_type,
        ...LINE_COLS.map((c) => num(l[c])),
        l.team_score == null ? null : Number(l.team_score), l.opp_score == null ? null : Number(l.opp_score), l.opp_id, l.starter ? 1 : 0,
        ...flags(l, win(l.team_score, l.opp_score)),
      ]),
      shots,
      adv,
      past: past.map((s) => [s.season, pack(s)]),
      // Profile: born, size, college, birthplace, first season, draft
      // ({ y, r, p, t } or null; undrafted = checked with no draft).
      // Height and weight: the NBA's official listing, else ESPN's. Where
      // from: the birthplace, else the country. pre: the team he came from
      // when there is no college (e.g. "Mega Basket", "Overtime Elite").
      bio: bio || nba ? {
        born: bio?.birth_date ?? null,
        height: nbaHeightText(nba?.nba_height) ?? bio?.height ?? null,
        weight: nba?.nba_weight ? `${nba.nba_weight} lbs` : bio?.weight ?? null,
        college: bio?.college ?? null, pre: bio?.college ? null : nba?.pre_nba ?? null,
        from: bio?.birthplace ?? nba?.country ?? null, since: bio?.first_season ?? null,
        draft: bio?.draft_year ? { y: bio.draft_year, r: bio.draft_round, p: bio.draft_pick, t: bio.draft_team } : null,
        undrafted: !!bio?.draft_checked && !bio?.draft_year,
      } : null,
    };
  });
}
