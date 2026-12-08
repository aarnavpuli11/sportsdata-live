// Terms of Use and Privacy Policy (build step 8, rewritten Dec 8, 2026 to
// match every feature and data flow in v1.5.x). Templates written for this
// site; not legal advice. CONTACT is the Contact page email (lib/contact.mjs),
// Aarnav's choice on Dec 7, 2026. Keep these true to the code: the browser
// storage list mirrors the `sl-` keys in app/board/ui.mjs, the league flow
// mirrors lib/server/league.mjs, the Contact form only opens a mailto: link.
import { CONTACT_EMAIL } from './contact.mjs';
export const CONTACT = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;
export const UPDATED = 'December 2026';
export const OWNER = 'Aarnav Puli';

const head = `<p class="lgupd"><span class="lgbadge">Last updated: ${UPDATED}</span><span class="mute">Operated by ${OWNER} (SportsData Live).</span></p>`;

export const TERMS = `
${head}
<p>These terms cover your use of SportsData Live (the "site"). By using the site you agree to them. If you don't agree, please don't use it.</p>

<h2>1. What the site is</h2>
<ul>
<li>A free, non-commercial fan project that ranks NBA players for points-based fantasy basketball, with player comparisons, durability and rookie benchmarks, all-time seasons, news and injuries, Sleeper lock-in help and optional connected leagues.</li>
<li>No account is needed to use it. There are no ads and nothing for sale.</li>
</ul>

<h2>2. Intellectual property</h2>
<p><strong>© 2026 ${OWNER}. All Rights Reserved.</strong></p>
<ul>
<li>The SportsData Live software and source code, its interface and visual design, and its original work, including the composite scoring and ranking formulas, projection and durability (haircut) models, the Sleeper lock-in threshold and edge model, written explanations and original compilations, are owned by ${OWNER} and protected by copyright law.</li>
<li>The source code may be publicly visible for portfolio review. Being able to see it grants no license: you may not copy, modify, distribute or use it without written permission.</li>
<li>You may view and use the site for your own personal, non-commercial fantasy basketball research.</li>
<li>Without written permission you may not scrape or harvest the site's content or data by automated means, copy or republish it, or reuse it commercially.</li>
<li>Underlying facts such as box scores belong to no one; the NBA's and others' material shown here stays theirs (section 5).</li>
</ul>

<h2>3. Informational and entertainment use only</h2>
<ul>
<li>Everything the site calculates is an algorithmic estimate for information and fantasy sports entertainment. That includes rankings and projections; Sleeper lock-in thresholds, edges and Lock/Wait calls; Durability &amp; rookies risk levels (Low, Medium, High), back-to-back rest rates, 3-season miss rates and durability haircuts; All-time comparisons; projected league finishes and win chances; and News &amp; injuries labels (Official, Reported, Rumor, Box-score signal).</li>
<li>SportsData Live is <strong>not a sportsbook</strong>. It takes no bets, does not facilitate real-money wagering and gives no gambling, financial or medical advice.</li>
<li>Nothing here guarantees any fantasy result or any real player's health or availability. Check official sources before you rely on anything.</li>
</ul>

<h2>4. Where the data comes from</h2>
<ul>
<li>Box scores, schedules and the official injury report: NBA.com.</li>
<li>Injury statuses and player bios: ESPN's public data.</li>
<li>News: short summaries (a status, a return date, a role change) of public posts by NBA reporters, always credited and linked to the original. The posts themselves are not copied.</li>
<li>Player photos: the NBA's, shown directly from NBA.com and never copied.</li>
<li>Connected leagues: public league data from Sleeper's public API, or from ESPN for leagues set to public. ESPN's league data is not an official public API and may change or stop working without notice.</li>
</ul>

<h2>5. Trademarks and no affiliation</h2>
<ul>
<li>NBA, team names and logos, player names and likenesses, Sleeper, ESPN, X and the fantasy platforms named on the site (Yahoo, CBS, Fantrax, DraftKings, FanDuel, NBA Fantasy) belong to their respective owners. They are named only to identify them.</li>
<li>SportsData Live is an independent project. It is not affiliated with, endorsed or sponsored by the NBA, its teams or players, Sleeper, ESPN or any reporter or platform it mentions.</li>
</ul>

<h2>6. Provided "as is"</h2>
<ul>
<li>The site and its data are provided "AS IS" and "AS AVAILABLE", without warranties of any kind, including accuracy, completeness, availability or fitness for a purpose.</li>
<li>Third-party sources (Sleeper, ESPN, NBA.com and live box-score feeds) can be delayed, rate-limited, down or wrong, and that can make what you see here late, incomplete or wrong.</li>
<li>To the extent the law allows, ${OWNER} is not liable for any loss arising from your use of the site, including fantasy outcomes or decisions made from its estimates.</li>
</ul>

<h2>7. Acceptable use and sharing</h2>
<ul>
<li>You may share the CSV downloads, copied summaries and Compare or player images you export from the site for personal, non-commercial fantasy discussion, such as with your league.</li>
<li>Do not scrape the site in bulk or use bots to harvest it.</li>
<li>Do not overload, flood or attack the site or its API endpoints (including denial-of-service and rate-limit evasion).</li>
<li>Do not probe, reverse-engineer or try to access its backend endpoints, database or admin areas.</li>
<li>Do not use the site to break any law or anyone else's rights.</li>
</ul>

<h2>8. Removal requests</h2>
<p>If you own something shown here (for example a photo or a post) and want it removed, contact us and it will be taken down.</p>

<h2>9. Changes</h2>
<p>The site, its features and these terms may change or end at any time. The date above shows the latest version; continuing to use the site after a change means you accept it.</p>

<h2>10. Contact</h2>
<p>${CONTACT}</p>`;

export const PRIVACY = `
${head}
<h2>1. The short version</h2>
<ul>
<li>You can use everything on the site (rankings, Compare, Durability &amp; rookies, All-time, News &amp; injuries, Sleeper lock-in, My Team) without an account, password, payment details or any sensitive personal information.</li>
<li>No ads, no visitor cookies, no cross-site tracking, and we never sell or rent information about you.</li>
<li>Your settings live in your own browser. Page views are counted anonymously (section 6).</li>
</ul>

<h2>2. What we don't collect</h2>
<ul>
<li>No accounts or sign-ups for visitors, and no passwords.</li>
<li>No payment or financial details.</li>
<li>No sensitive personal data, and no Sleeper or ESPN passwords or sign-in cookies, ever.</li>
</ul>

<h2>3. What stays in your browser</h2>
<p>The site saves these in your browser's local storage (<code>localStorage</code>) on your own device. They are never uploaded to our servers:</p>
<ul>
<li>Starred players, used by My Team, Board, Rankings, Sleeper lock-in and the "★ Favorites only" filter in News &amp; injuries.</li>
<li>Your scoring settings: the points per stat you set in Edit points and the preset you picked.</li>
<li>Connected leagues: the Sleeper username or ESPN league ID you entered, plus the league and team names you picked.</li>
<li>Preferences: dark or light theme, sidebar open or closed, table sorts and filters, the My Team view, Compare and Durability picks.</li>
<li>Most viewed: which players you opened, counted only in this browser.</li>
<li>Mock drafts: the draft in progress on the Mock draft page and any drafts you save there (settings, picks, names and when each pick was made).</li>
</ul>
<p>To remove them, unstar players, remove a league in the Leagues panel, reset your scoring, delete saved mock drafts, or clear this site's data in your browser settings.</p>

<h2>4. Connected leagues (Sleeper and ESPN)</h2>
<ul>
<li>Connecting is optional. If you enter a public Sleeper username or ESPN league ID, your browser sends it to this site, and our server makes read-only requests to Sleeper (api.sleeper.app) or ESPN (fantasy.espn.com).</li>
<li>It reads only that league's public data, to show your roster, league settings, standings, matchups, recent activity and lock-in help.</li>
<li>Sleeper and ESPN see the request come from our server, not from you. The answer is cached for up to 10 minutes so the same league isn't fetched repeatedly. Nothing about your league is stored in our database.</li>
<li>We never ask for, receive or store a Sleeper or ESPN password or sign-in, and private ESPN leagues are never read.</li>
</ul>

<h2>5. Sports data and other services your browser contacts</h2>
<ul>
<li>Game logs, player stats, injury reports and news are gathered from public sources (NBA.com, ESPN, and credited reporters' public posts). They contain no information about you.</li>
<li>Player photos load directly from NBA.com (cdn.nba.com). Like any image on the web, NBA.com receives your IP address and browser details when your browser fetches them.</li>
<li>Links to posts on X or news sites only contact those sites if you click them.</li>
<li>Fonts are served from this site, not from Google.</li>
</ul>

<h2>6. Page-view counts</h2>
<ul>
<li>We use Vercel Web Analytics to see which pages are visited and how often. It sets no cookies and stores nothing in your browser.</li>
<li>When a page opens, your browser sends the page's address (for a player profile, which player), the site that linked you here, and your browser, operating system, device type and country (worked out from your IP address).</li>
<li>To tell visits apart without identifying you, Vercel combines your IP address and browser details into a code that resets every 24 hours; the IP address itself is not stored. We only see totals.</li>
<li>Blocking it (for example with an ad blocker) changes nothing on the site.</li>
</ul>

<h2>7. Contact form</h2>
<ul>
<li>The Contact form does not send anything to our servers. When you press send, it opens your own email app with your name, email and message filled in; nothing goes anywhere until you send that email yourself.</li>
<li>If you email us, we use your name, email address and message only to reply to you. We never sell, rent or share them.</li>
</ul>

<h2>8. Hosting, logs and security</h2>
<ul>
<li>The site runs on Vercel, and its data lives in a Supabase database that visitors can only read.</li>
<li>Vercel keeps short-lived request logs, including IP addresses and the address requested (for a connected league, that includes the Sleeper username or league ID). They are used only to run the site, cache pages, measure performance and prevent abuse such as rate-limit violations.</li>
<li>The database holds NBA data and news summaries, nothing about visitors.</li>
</ul>

<h2>9. Cookies</h2>
<p>None for visitors. The site's single administrator signs in on the admin pages, which use sign-in cookies for that person only.</p>

<h2>10. Children</h2>
<p>The site is meant for a general audience aged 13 and over. It is not directed at children under 13 and collects no personal information from anyone.</p>

<h2>11. Changes and contact</h2>
<p>If this policy changes, the date above changes. Questions or requests: ${CONTACT}</p>`;
