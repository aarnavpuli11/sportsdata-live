// Outbound links the site will show, in one place for the browser app, the
// ingest jobs and the admin inbox. Anything else is dropped (shown as plain
// text). Every link opens with rel="noopener noreferrer".
//   x.com posts (twitter.com rewritten)       NBA injury report PDFs + index page
//   ESPN (any section)                        nba.com (game pages, news)
//   The Athletic (theathletic.com, nytimes.com/athletic)   HoopsHype
const RULES = [
  /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/\d+$/,
  /^https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/[\w-]+\.pdf$/,
  /^https:\/\/official\.nba\.com\/nba-injury-report-[\w-]+\/?$/,
  /^https:\/\/www\.espn\.com\/[\w\/.,%=?&+-]*$/,
  /^https:\/\/www\.nba\.com\/[\w\/.,%=?&+-]*$/,
  /^https:\/\/(www\.)?theathletic\.com\/[\w\/.,%=?&+-]*$/,
  /^https:\/\/www\.nytimes\.com\/athletic\/[\w\/.,%=?&+-]*$/,
  /^https:\/\/(www\.)?hoopshype\.com\/[\w\/.,%=?&+-]*$/,
];

// Tidy the forms these sources hand out: twitter.com -> x.com, http -> https,
// espn.com / nba.com without www, ESPN's mobile host.
export function normUrl(u) {
  return String(u ?? '').trim()
    .replace(/^https?:\/\/(www\.|mobile\.)?twitter\.com\//, 'https://x.com/')
    .replace(/^https?:\/\/(www\.|mobile\.)?x\.com\//, 'https://x.com/')
    .replace(/^https?:\/\/(www\.|m\.)?espn\.com\//, 'https://www.espn.com/')
    .replace(/^https?:\/\/(www\.)?nba\.com\//, 'https://www.nba.com/')
    .replace(/^http:\/\//, 'https://');
}

// A link we can show, or null.
export function safeUrl(u) {
  const s = normUrl(u);
  return s.length <= 500 && RULES.some((r) => r.test(s)) ? s : null;
}

// NBA game page for a game id (box score, play-by-play).
export const gameUrl = (gameId) => (/^\d{10}$/.test(String(gameId)) ? `https://www.nba.com/game/${gameId}` : null);
