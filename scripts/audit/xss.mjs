// Run against a local production build: npm run build && npx next start -p 3100
// (with npm run dev:db). Needs playwright-core, which is not a project
// dependency: npm i --no-save playwright-core. Uses your installed Chrome
// (set CHROME to another path). See docs/SECURITY-AUDIT.md.
// Poisoned-data XSS test: real /api/league and /api/board responses with
// HTML/JS payloads injected into every display string, rendered by the real
// production build. Counts payload executions and unescaped payload elements.
import { chromium } from 'playwright-core';

const BASE = process.env.BASE ?? 'http://localhost:3100';
const P = `<img src=x data-xss onerror="window.__xss=(window.__xss||0)+1"><svg data-xss onload="window.__xss=(window.__xss||0)+1"></svg>"'><b data-xss>`;
const PURL = 'javascript:window.__xss=(window.__xss||0)+1';

// A real public league, fetched through the site itself (ESPN_ID to change it).
const espn = await (await fetch(`${BASE}/api/league?src=espn&id=${process.env.ESPN_ID ?? '775889108'}`)).json();
if (!espn.teams) throw new Error('League fetch failed: ' + JSON.stringify(espn));
const lg = structuredClone(espn);
lg.name = 'L' + P;
for (const t of lg.teams) { t.name = 'T' + P; t.owner = 'O' + P; t.players.slice(0, 3).forEach((p) => (p.name += P)); t.players.push({ ext: '999' + t.id, pid: null, name: 'Unmatched' + P }); }
lg.activity = [
  { at: '2026-12-06T20:00:00Z', kind: 'add', team: lg.teams[0].id, pid: null, name: 'Act' + P },
  { at: '2026-12-06T19:00:00Z', kind: 'trade', team: lg.teams[1].id, pid: lg.teams[1].players[0].pid, name: 'Trade' + P },
  { at: '2026-12-06T18:00:00Z', kind: 'drop', team: P, pid: null, name: P },
];
lg.scoring.unsupported = [{ key: 'k' + P, label: 'Lab' + P, points: 3 }];
const me = lg.teams.find((t) => t.id === 3) ?? lg.teams[0];
const sleeperUser = { user: { id: '1', name: 'U' + P }, season: '2026', leagues: [{ id: '123456789', name: 'SL' + P, teams: 10, status: 'in_season' }] };

// Board: append the payload to every human-readable string (keep short codes
// such as team abbreviations and positions so the page still works), and turn
// every link into a javascript: URL to test the link allowlist.
const poison = (o) => {
  if (Array.isArray(o)) return o.map(poison);
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, poison(v)]));
  if (typeof o !== 'string') return o;
  if (/^https?:/i.test(o)) return PURL;
  if (o.length <= 3 || /^[\d\-:.TZ +]+$/.test(o) || /^[a-z_]+$/.test(o)) return o;
  return o + P;
};

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const dialogs = [];
const page = await ctx.newPage();
page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route('**/api/league?**', (r) => {
  const u = new URL(r.request().url());
  return r.fulfill({ json: u.searchParams.has('user') ? sleeperUser : lg });
});
await page.route('**/api/board', async (r) => {
  const res = await r.fetch();
  return r.fulfill({ response: res, json: poison(await res.json()) });
});
await page.route('**/api/player/**', async (r) => {
  const res = await r.fetch();
  return r.fulfill({ response: res, json: poison(await res.json()) });
});
await page.addInitScript(([id, team, name, tname]) => {
  localStorage.setItem('sl-leagues', JSON.stringify([{ src: 'espn', id, team, name, teamName: tname }]));
  localStorage.setItem('sl-league', JSON.stringify(`espn:${id}`));
  localStorage.setItem('sl-myteam', JSON.stringify('league'));
}, [lg.id, me.id, lg.name, me.name]);

const report = [];
const check = async (label) => {
  await page.waitForTimeout(600);
  const r = await page.evaluate(() => ({ xss: window.__xss || 0, els: document.querySelectorAll('[data-xss]').length, jsLinks: [...document.querySelectorAll('a[href]')].filter((a) => /^\s*javascript:/i.test(a.getAttribute('href'))).length, text: document.body.innerText.includes('data-xss') }));
  report.push({ label, ...r });
};
await page.goto(`${BASE}/#dashboard`, { waitUntil: 'networkidle' });
await check('Board (league widgets, news wire)'); console.log('league on board:', await page.evaluate(() => document.body.innerText.includes('T<img')), '| standings rows:', await page.locator('.stt tr').count());
for (const h of ['rankings', 'favorites', 'news', 'compare', 'scoring', 'legends', 'durability', 'lockin', 'contact']) {
  await page.goto(`${BASE}/#${h}`); await page.waitForLoadState('networkidle');
  await check(`#${h}`);
}
// Leagues panel: connected list, standings, and the Sleeper connect flow.
await page.goto(`${BASE}/#dashboard`); await page.waitForLoadState('networkidle');
await page.locator('[data-lgfull]').first().click(); await check('Leagues panel (connected + full standings)');
const sl = page.locator('#lgsrcseg button[data-v="sleeper"]'); if (await sl.count()) { await sl.click(); await page.fill('#lgin', 'someone'); await page.keyboard.press('Enter'); await check('Leagues panel: Sleeper user lookup'); }
await page.keyboard.press('Escape');
// Player drawer from the rankings table.
await page.goto(`${BASE}/#rankings`); await page.waitForLoadState('networkidle');
const row = page.locator('[data-pid]').first(); if (await row.count()) { await row.click(); await check('Player drawer'); }
// League switcher dropdown on the board.
await page.goto(`${BASE}/#dashboard`); await page.waitForLoadState('networkidle');
const lsw = page.locator('#lgsel').first(); if (await lsw.count()) { await lsw.locator('button').first().click(); await check('League switcher open'); } else report.push({ label: 'League switcher: not found' });

console.table(report);
console.log('alert dialogs:', dialogs.length, '| page errors:', [...new Set(errors)].slice(0, 5));
await browser.close();
if (report.some((r) => r.xss || r.els || r.jsLinks) || dialogs.length) { console.error('XSS: a payload ran or was inserted as HTML'); process.exitCode = 1; }
