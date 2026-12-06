// Shared layout for the static Terms and Privacy pages. Follows the visitor's
// saved theme (lib/brand.mjs) before first paint.
import { THEME_EARLY } from '../lib/brand.mjs';

export default function LegalPage({ title, html }) {
  return (
    <main className="admin wide legalpage">
      <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: THEME_EARLY }} />
      <a className="logo" href="/"><span className="bars"><b style={{ height: 6 }} /><b style={{ height: 10 }} /><b style={{ height: 16 }} /></span>SportsData <i>Live</i></a>
      <div className="card legal"><h1>{title}</h1><div dangerouslySetInnerHTML={{ __html: html }} /></div>
      <p className="mute"><a href="/">← Back to rankings</a> · <a href="/#contact">Contact</a> · <a href="/terms">Terms of Use</a> · <a href="/privacy">Privacy Policy</a></p>
    </main>
  );
}
