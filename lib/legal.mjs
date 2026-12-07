// Terms of Use and Privacy Policy (build step 8). Templates written for this
// site; not legal advice. CONTACT is the Contact page email (lib/contact.mjs),
// Aarnav's choice on Dec 7, 2026.
import { CONTACT_EMAIL } from './contact.mjs';
export const CONTACT = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;
export const EFFECTIVE = 'December 7, 2026';

export const TERMS = `
<p class="mute">Effective ${EFFECTIVE}. Plain-language template, not legal advice.</p>
<h2>What this site is</h2>
<p>SportsData Live is a free, non-commercial fan project that ranks NBA players for points-based fantasy basketball. It is not affiliated with, endorsed or sponsored by the NBA, its teams or players, ESPN, X, the reporters whose posts it links to, or any fantasy platform (Sleeper, Yahoo, CBS, Fantrax, DraftKings, FanDuel, NBA Fantasy). All names, trademarks and logos belong to their owners.</p>
<h2>Where the information comes from</h2>
<ul>
<li>Box scores, schedules and the official injury report: NBA.com.</li>
<li>Injury statuses: ESPN's public injury list.</li>
<li>News: short summaries (a status, a return date, a role change) of public posts by NBA reporters, always with the reporter's name and a link to the original post. We don't copy the posts themselves.</li>
<li>Player photos: the NBA's, shown directly from NBA.com and never copied.</li>
<li>Connected leagues: rosters, standings, matchups and recent adds, drops and trades read from Sleeper's public API or from ESPN's league data for leagues set to public. ESPN's league data is not an official public API and may change or stop working without notice.</li>
</ul>
<h2>No guarantees</h2>
<p>Stats, injury news, league data, projections (including projected league finishes and win chances) and rankings are estimates provided as-is. They may be late, incomplete or wrong. Check official sources before you rely on anything here. Nothing on this site is betting, gambling or financial advice.</p>
<h2>Fair use of the site</h2>
<p>Use the site for your own fantasy research. Do not scrape it in bulk, overload it, probe or attack it, or try to reach its admin areas.</p>
<h2>Removal requests</h2>
<p>If you own something shown here (for example a photo or a post) and want it removed, contact us and we will take it down.</p>
<h2>Changes</h2>
<p>The site, its features and these terms may change or end at any time. The date above shows the latest version.</p>
<h2>Contact</h2>
<p>${CONTACT}</p>`;

export const PRIVACY = `
<p class="mute">Effective ${EFFECTIVE}. Plain-language template, not legal advice.</p>
<h2>The short version</h2>
<p>We collect almost nothing about visitors. No accounts, no ads, no cross-site tracking, no visitor cookies. We count page views with Vercel Web Analytics, which is cookieless and anonymous (details below). If you connect a fantasy league, the username or league ID you enter is used only to fetch that league's public data and is not stored on our server.</p>
<h2>What stays in your browser</h2>
<p>Your scoring settings, starred players (My Team), connected leagues (the app, league ID, league and team names you picked), filters and comparison picks are saved in your own browser's storage. They never reach our servers. Clearing your browser's site data removes them.</p>
<h2>Cookies</h2>
<p>None for visitors. The site's single administrator signs in on the admin pages, which use sign-in cookies for that person only.</p>
<h2>Other services your browser contacts</h2>
<ul>
<li>Player photos load directly from NBA.com (cdn.nba.com). Like any image on the web, NBA.com receives your IP address and browser details when your browser fetches them.</li>
<li>Links to posts on X (x.com) only contact X if you click them.</li>
<li>Connected leagues: when you connect a Sleeper or ESPN league, your browser sends the Sleeper username or league ID to this site, and this site's server asks Sleeper (api.sleeper.app) or ESPN (fantasy.espn.com) for that league's public data. Sleeper and ESPN see the request coming from our server, not from you. The answer is cached for up to 10 minutes so the same league isn't fetched repeatedly, and it holds only what that league already shows publicly. We never ask for a password or ESPN sign-in cookies.</li>
<li>Fonts are served from this site, not from Google.</li>
</ul>
<h2>Page-view counts</h2>
<p>We use Vercel Web Analytics to see which pages are visited and how often. It sets no cookies and stores nothing in your browser. When a page opens, your browser sends this site the page's address (for a player profile, which player), the address of the site that linked you here, and your browser, operating system, device type and country (worked out from your IP address). To tell one visit from another without identifying you, Vercel combines your IP address and browser details into a code that is reset every 24 hours; the IP address itself is not stored. We only see totals. Blocking the request (for example with an ad blocker) changes nothing on the site.</p>
<h2>Hosting</h2>
<p>The site runs on Vercel, and its data lives in a Supabase database. Vercel keeps short-lived request logs, including IP addresses and the web address requested (for a connected league, that includes the Sleeper username or league ID), to run and protect the service. The database holds NBA data and news summaries, nothing about visitors.</p>
<h2>Children</h2>
<p>The site is not directed at children under 13 and collects no personal information from anyone.</p>
<h2>Changes and contact</h2>
<p>If this policy changes, the date above changes. Questions: ${CONTACT}</p>`;
