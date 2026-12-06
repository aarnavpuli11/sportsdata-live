import { SHELL } from './shell.mjs';
import Board from './board/Board.jsx';
import { THEME_EARLY } from '../lib/brand.mjs';

// Saved theme ('sl-theme', lib/brand.mjs) and collapsed navigation ('sl-nav',
// app/board/ui.mjs) applied while the HTML parses, before anything paints. Part of the static HTML, so React never
// renders it as a component.
const NAV_EARLY = "<script>try{if(localStorage.getItem('sl-nav')==='\"c\"')document.documentElement.classList.add('navc')}catch(e){}</script>";

// Static shell (header, sidebar, drawer); the browser fills it with live data.
export default function Home() {
  return (
    <>
      <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: THEME_EARLY + NAV_EARLY + SHELL }} />
      <Board />
    </>
  );
}
