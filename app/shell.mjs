// Static page shell (one nav: the sidebar HUD); filled by app/board/ui.mjs.
// Sidebar: two labelled groups (Core, Scouting & edge) on top, a utility rail
// pinned to the bottom (Scoring with the active preset, Contact, theme, keys).
// Only the groups scroll (.nvs), so the rail is always fully visible.
import { BRAND_HTML } from '../lib/brand.mjs';

const icon = (d) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  board: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  rankings: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  compare: '<path d="M8 3 4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4"/>',
  team: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  news: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  heart: '<path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  keys: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
};
const link = (r, ic, label, extra = '') => `<a href="#${r}" data-r="${r}">${icon(I[ic])}<span class="lbl">${label}</span>${extra}</a>`;

export const SHELL = `<header class="top">
  <button type="button" class="burger" id="burger" aria-label="Hide navigation" aria-controls="side" aria-expanded="true">${icon('<path class="bpn" d="M5 4h4v16H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="currentColor" stroke="none"/><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>').replace('width="16" height="16"', 'width="18" height="18"')}</button>
  <a class="logo" href="#dashboard">${BRAND_HTML}</a>
  <label class="srch">${icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>')}<input type="search" id="gsearch" placeholder="Filter players or teams" aria-label="Filter players or teams"><button type="button" class="qsk" id="qsk" aria-label="Quick search (slash or Ctrl K)"><kbd>/</kbd></button></label>
  <span class="sync" id="sync" tabindex="0" role="status"></span>
</header>
<div class="shell">
<aside class="side" id="side" aria-label="Main">
  <div class="nvs">
  <nav class="nvg" aria-labelledby="nvh-core"><p class="nvh" id="nvh-core">Core</p>
  ${link('dashboard', 'board', 'Board')}
  ${link('rankings', 'rankings', 'Rankings')}
  ${link('compare', 'compare', 'Compare')}
  ${link('favorites', 'team', 'My team', '<span class="cnt num" id="starCount"></span>')}
  </nav>
  <nav class="nvg" aria-labelledby="nvh-edge"><p class="nvh" id="nvh-edge">Scouting &amp; edge</p>
  ${link('news', 'news', 'News &amp; injuries')}
  ${link('lockin', 'lock', 'Sleeper lock-in')}
  ${link('durability', 'heart', 'Durability &amp; rookies')}
  ${link('legends', 'clock', 'All-time')}
  ${link('mock-draft', 'layers', 'Mock draft')}
  </nav>
  </div>
  <div class="rail" role="group" aria-label="Settings and contact">
  ${link('scoring', 'sliders', 'Scoring', '<span class="pbadge num" id="sideScore" aria-label="Active scoring preset"></span>')}
  ${link('contact', 'mail', 'Contact')}
  <button type="button" class="rbtn" id="themeb" aria-pressed="false"><span class="ti-dark">${icon(I.moon)}</span><span class="ti-light">${icon(I.sun)}</span><span class="lbl" id="themel">Light mode</span></button>
  <button type="button" class="rbtn" id="keyh">${icon(I.keys)}<span class="lbl">Keyboard shortcuts</span><kbd>?</kbd></button>
  </div>
</aside>
<main>
<div id="view"></div>
<footer><span>Unofficial fan project. Not affiliated with the NBA or any fantasy platform.</span><a href="/terms">Terms of Use</a><a href="/privacy">Privacy Policy</a><a href="#contact">Contact</a><span>Stats from NBA.com. Player photos © NBA, shown from NBA.com.</span></footer>
</main>
</div>

<div class="nscrim" id="nscrim"></div>
<div class="scrim" id="scrim"></div>
<aside class="drawer" id="drawer" aria-label="Player details" aria-hidden="true" inert></aside>
<aside class="drawer lgp" id="lgpanel" aria-label="Leagues" aria-hidden="true" inert></aside>`;
