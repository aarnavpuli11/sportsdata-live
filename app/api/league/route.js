import { sleeperUser, sleeperLeague, espnLeague, sleeperHistory, espnHistory, espnLineups, sleeperDraft, espnDraft, LeagueError } from '../../../lib/server/league.mjs';
import { SLEEPER_USER, SLEEPER_LEAGUE, espnLeagueId } from '../../../lib/league.mjs';
import { allow, tooMany } from '../../../lib/server/ratelimit.mjs';

// Connected leagues (public data only, no login):
//   ?src=sleeper&user=NAME   a Sleeper user's NBA leagues this season
//   ?src=sleeper&id=LEAGUE   one Sleeper league, normalised
//   ?src=espn&id=LEAGUE      one public ESPN league, normalised
//   &history=1               (with src + id) that league's adds, drops and trades all season
//   &draft=1                 (with src + id) the league's draft, every pick in order
//   &lineup=1                (ESPN + id) every team's lineup slot for each day of this week
//                            (Sleeper's one lineup already comes with the league)
// Nothing is stored. Answers are cached at the CDN for 5 minutes (the same
// league is then one fetch for everyone), so Sleeper and ESPN see few calls.
const CACHE = { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' };
const NO_STORE = { 'Cache-Control': 'no-store' };
const bad = (msg, status = 400) => Response.json({ error: msg }, { status, headers: NO_STORE });

export async function GET(req) {
  if (!allow(req, 'league', { limit: 30 })) return tooMany();
  const q = new URL(req.url).searchParams, src = q.get('src');
  try {
    if (src === 'sleeper' && q.has('user')) {
      const u = q.get('user').trim();
      if (!SLEEPER_USER.test(u)) return bad('That does not look like a Sleeper username.');
      return Response.json(await sleeperUser(u), { headers: CACHE });
    }
    if (src === 'sleeper' && q.has('id')) {
      const id = q.get('id').trim();
      if (!SLEEPER_LEAGUE.test(id)) return bad('That does not look like a Sleeper league id.');
      return Response.json(await (q.has('draft') ? sleeperDraft(id) : q.has('history') ? sleeperHistory(id) : sleeperLeague(id)), { headers: CACHE });
    }
    if (src === 'espn' && q.has('id')) {
      const id = espnLeagueId(q.get('id'));
      if (!id) return bad('Enter the number after leagueId= in your ESPN league’s web address.');
      return Response.json(await (q.has('draft') ? espnDraft(id) : q.has('lineup') ? espnLineups(id) : q.has('history') ? espnHistory(id) : espnLeague(id)), { headers: CACHE });
    }
    return bad('Unknown request.');
  } catch (e) {
    if (e instanceof LeagueError) return bad(e.message === 'private' ? 'This league is private.' : e.message, e.status === 403 ? 403 : e.status === 404 ? 404 : 502);
    console.error('league', e);
    return bad('League data is temporarily unavailable.', 503);
  }
}
