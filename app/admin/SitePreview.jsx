'use client';
import { useEffect, useRef, useState } from 'react';

// The public site in a frame, as a laptop (1280x800, scaled to fit the card)
// or a phone (390x844, actual size). The frame is a real browser window of
// that width, so the site's own phone layout kicks in. Public pages allow
// framing by this site only (lib/security.mjs); analytics skip framed pages.
const VIEWS = {
  desktop: { label: 'Desktop', w: 1280, h: 800 },
  mobile: { label: 'Mobile', w: 390, h: 844 },
};
const PAGES = [
  ['dashboard', 'Board'], ['rankings', 'Rankings'], ['compare', 'Compare'], ['favorites', 'My team'],
  ['news', 'News & injuries'], ['lockin', 'Sleeper lock-in'], ['durability', 'Durability & rookies'],
  ['legends', 'All-time'], ['scoring', 'Scoring'], ['contact', 'Contact'],
];

export default function SitePreview() {
  const [view, setView] = useState('desktop');
  const [page, setPage] = useState('dashboard');
  const [key, setKey] = useState(0);
  const [width, setWidth] = useState(0);
  const box = useRef(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const v = VIEWS[view];
  const scale = width ? Math.min(1, width / v.w) : 1;
  const src = `/#${page}`;
  return (
    <div className="spv">
      <div className="row spv-bar">
        <div className="seg" role="group" aria-label="Device">
          {Object.entries(VIEWS).map(([k, x]) => (
            <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => setView(k)}>
              {x.label} <span className="mute">{x.w}×{x.h}</span>
            </button>
          ))}
        </div>
        <label className="spv-page">Page{' '}
          <select value={page} onChange={(e) => setPage(e.target.value)}>
            {PAGES.map(([h, n]) => <option key={h} value={h}>{n}</option>)}
          </select>
        </label>
        <button type="button" className="btn" onClick={() => setKey((n) => n + 1)}>Reload</button>
        <a className="btn" href={src} target="_blank" rel="noopener">Open in a new tab</a>
      </div>
      <div ref={box} className="spv-stage">
        <div className={`spv-dev spv-${view}`} style={{ width: v.w * scale, height: v.h * scale }}>
          <iframe
            key={`${view}-${page}-${key}`}
            src={src}
            title={`Site preview, ${v.label.toLowerCase()}`}
            width={v.w}
            height={v.h}
            style={{ transform: `scale(${scale})` }}
          />
        </div>
      </div>
    </div>
  );
}
