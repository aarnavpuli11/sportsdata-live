// Site name and theme bootstrap, in one place. The name is sport-neutral so
// other leagues can be added later; SPORT names the one the site covers now.
export const BRAND = 'SportsData Live';
export const SPORT = 'nba';
// The site's public address (canonical, OpenGraph, robots).
export const SITE_URL = 'https://sportsdata-live.vercel.app';
export const TAGLINE = 'Rest-of-season fantasy basketball rankings under your own points scoring.';
// Logo: three rising bars + "SportsData Live" (Live in the secondary tone).
export const BRAND_HTML = '<span class="bars"><b style="height:6px"></b><b style="height:10px"></b><b style="height:16px"></b></span>SportsData <i>Live</i>';

// Theme: 'dark' (default) or 'light', saved per browser under 'sl-theme'
// (same JSON encoding as the app's other settings). Runs inline in <head>,
// before first paint, so a light-mode visitor never sees a dark flash.
export const THEME_KEY = 'sl-theme';
export const THEME_EARLY = `<script>try{var t=JSON.parse(localStorage.getItem('${THEME_KEY}'));document.documentElement.dataset.theme=t==='light'?'light':'dark'}catch(e){document.documentElement.dataset.theme='dark'}</script>`;
