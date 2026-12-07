// Run against a local production build: npm run build && npx next start -p 3100
// (with npm run dev:db). Needs playwright-core, which is not a project
// dependency: npm i --no-save playwright-core. Uses your installed Chrome
// (set CHROME to another path). See docs/SECURITY-AUDIT.md.
// Responsive / zoom audit. Browser zoom Z on a W×H window = CSS viewport
// (W/Z)×(H/Z) at device scale Z, which is what this emulates.
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';

const BASE = process.env.BASE ?? 'http://localhost:3100';
const OUT = process.argv[2] ?? 'audit-shots';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
mkdirSync(OUT, { recursive: true });
// A real public league, fetched through the site itself (ESPN_ID to change it).
const espn = await (await fetch(`${BASE}/api/league?src=espn&id=${process.env.ESPN_ID ?? '775889108'}`)).json();
if (!espn.teams) throw new Error('League fetch failed: ' + JSON.stringify(espn));
const sl = { ...structuredClone(espn), src: 'sleeper', id: '1435461084663250944', name: 'Office Hoops Sleeper League With A Long Name' };

const VIEWS = [
  ['mobile-360', 360, 800, 1, true], ['iphone-390', 390, 844, 3, true], ['ipad-768', 768, 1024, 2, true],
  ['laptop-1280', 1280, 720, 1.25, false], ['laptop-1366', 1366, 768, 1.5, false], ['desktop-1920', 1920, 1080, 1, false], ['desktop-2560', 2560, 1440, 1, false],
  ...[0.75, 1.25, 1.5, 2].map((z) => [`1366@${z * 100}%`, Math.round(1366 / z), Math.round(768 / z), z, false]),
  ...[1.5, 2].map((z) => [`1920@${z * 100}%`, Math.round(1920 / z), Math.round(1080 / z), z, false]),
];
const PAGES = ['dashboard', 'rankings', 'favorites', 'news', 'compare', 'scoring', 'legends', 'durability', 'lockin', 'contact'];

const measure = (mobile) => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const vis = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const name = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; else if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.'); const p = el.parentElement; return (p ? (p.id ? '#' + p.id : p.classList[0] ? '.' + p.classList[0] : p.tagName.toLowerCase()) + ' > ' : '') + s; };
  const inScroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) return true; } return false; };
  const inHiddenLayer = (el) => !!el.closest('[aria-hidden="true"], [inert], [hidden]');
  const all = [...document.querySelectorAll('body *')].filter((el) => !inHiddenLayer(el) && vis(el));
  const off = [], clip = [], small = [];
  for (const el of all) {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    if ((r.right > vw + 1 || r.left < -1) && s.position !== 'fixed' && !inScroller(el)) off.push(name(el) + ` [${Math.round(r.left)}→${Math.round(r.right)}]`);
    if (el.children.length === 0 && el.textContent.trim() && el.scrollWidth > el.clientWidth + 2 && /(hidden|clip)/.test(s.overflowX) && s.textOverflow !== 'ellipsis') clip.push(name(el) + ` "${el.textContent.trim().slice(0, 24)}"`);
    if (mobile && el.matches('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=option], summary') && (r.width < 43.5 || r.height < 43.5) && !inScroller(el) && !(el.tagName === 'A' && s.display === 'inline') && !(el.closest('label') && el.closest('label').getBoundingClientRect().height >= 44)) small.push(name(el) + ` ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  // Overlap between sibling cards in the same grid/flex container.
  const overlap = [];
  for (const c of document.querySelectorAll('.card, .tile, .kpi, .wg, .glass')) {
    if (inHiddenLayer(c) || !vis(c)) continue;
    const a = c.getBoundingClientRect();
    for (const d of c.parentElement?.children ?? []) {
      if (d === c || !vis(d) || d.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) continue;
      const b = d.getBoundingClientRect();
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 2 && iy > 2 && getComputedStyle(c).position !== 'absolute' && getComputedStyle(d).position !== 'absolute') overlap.push(name(c) + ' ∩ ' + name(d));
    }
  }
  // Open drawers / panels must fit the viewport.
  const panels = [...document.querySelectorAll('.drawer.on, #lgpanel.on, .dd.open .ddm, .ddm.on, [role=dialog]:not([hidden]), [role=listbox]:not([hidden])')].filter(vis).map((p) => { const r = p.getBoundingClientRect(); return (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) ? name(p) + ` ${Math.round(r.left)},${Math.round(r.top)}→${Math.round(r.right)},${Math.round(r.bottom)} in ${vw}×${vh}` : null; }).filter(Boolean);
  return { overflowX: document.documentElement.scrollWidth - vw, off: [...new Set(off)], clip: [...new Set(clip)], overlap: [...new Set(overlap)], panels, small: [...new Set(small)] };
};

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const results = [];
for (const [vname, w, h, dpr, mobile] of VIEWS) {
  if (ONLY && !ONLY.test(vname)) continue;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: mobile && w < 768, hasTouch: mobile });
  await ctx.route('**/api/league?**', (r) => r.fulfill({ json: new URL(r.request().url()).searchParams.get('src') === 'sleeper' ? sl : espn }));
  await ctx.addInitScript(([e, s]) => {
    localStorage.setItem('sl-leagues', JSON.stringify([{ src: 'espn', id: e.id, team: 3, name: e.name, teamName: e.teams.find((t) => t.id === 3).name }, { src: 'sleeper', id: s.id, team: 3, name: s.name, teamName: 'Team' }]));
    localStorage.setItem('sl-league', JSON.stringify(`espn:${e.id}`));
    localStorage.setItem('sl-myteam', JSON.stringify('league'));
  }, [espn, sl]);
  const page = await ctx.newPage();
  const run = async (label, prep) => {
    try { await prep(); await page.waitForTimeout(450); } catch (e) { results.push({ view: vname, state: label, error: e.message.split('\n')[0] }); return; }
    const m = await page.evaluate(measure, mobile);
    results.push({ view: vname, w, h, state: label, ...m });
    if (process.env.SHOTS && (m.overflowX > 0 || m.off.length || m.panels.length || m.overlap.length || process.env.SHOTS === 'all')) await page.screenshot({ path: `${OUT}/${vname.replace(/[@%]/g, '_')}-${label.replace(/\W+/g, '_')}.png` });
  };
  for (const pg of PAGES) await run(`#${pg}`, async () => { await page.goto(`${BASE}/#${pg}`, { waitUntil: 'networkidle' }); });
  await run('My Team: Starred', async () => { await page.goto(`${BASE}/#favorites`, { waitUntil: 'networkidle' }); await page.locator('#myv button[data-v="stars"]').click(); });
  await run('Leagues panel', async () => { await page.goto(`${BASE}/#dashboard`, { waitUntil: 'networkidle' }); await page.locator('[data-lgfull]').first().click(); });
  await run('Leagues panel: connect form', async () => { await page.locator('#lgsrcseg button').first().click({ timeout: 3000 }).catch(() => {}); });
  await run('League switcher open', async () => { await page.keyboard.press('Escape'); await page.goto(`${BASE}/#dashboard`, { waitUntil: 'networkidle' }); await page.locator('#lgsel button').first().click({ timeout: 4000 }); });
  await run('Player drawer', async () => { await page.goto(`${BASE}/#rankings`, { waitUntil: 'networkidle' }); await page.locator('[data-pid]').first().click(); });
  await run('Sidebar / menu open', async () => { await page.goto(`${BASE}/#dashboard`, { waitUntil: 'networkidle' }); await page.locator('#burger').click({ timeout: 3000 }); });
  for (const p of ['terms', 'privacy', 'admin/login']) await run(`/${p}`, async () => { await page.goto(`${BASE}/${p}`, { waitUntil: 'networkidle' }); });
  await ctx.close();
}
await browser.close();
writeFileSync(`${OUT}/layout.json`, JSON.stringify(results, null, 1));
const bad = results.filter((r) => r.error || r.overflowX > 0 || r.off?.length || r.panels?.length || r.overlap?.length || r.clip?.length);
console.log(`${results.length} page/state × viewport checks, ${bad.length} with issues`);
for (const r of bad) console.log(`${r.view} | ${r.state} | ${r.error ? 'ERROR ' + r.error : `overflowX=${r.overflowX} off=${r.off.length} clip=${r.clip.length} overlap=${r.overlap.length} panels=${r.panels.length}`}\n   ${[...(r.off ?? []).slice(0, 3), ...(r.clip ?? []).slice(0, 3), ...(r.overlap ?? []).slice(0, 2), ...(r.panels ?? [])].join('\n   ')}`);
const smallAll = results.filter((r) => r.small?.length);
const counts = {}; for (const r of smallAll) for (const s of r.small) { const k = s.replace(/ \d+×\d+$/, ''); counts[k] = (counts[k] ?? 0) + 1; }
console.log('\nTouch targets under 44px on phones/tablet (element: occurrences):');
console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `  ${v}× ${k}`).join('\n'));
if (bad.length || smallAll.length) process.exitCode = 1;
