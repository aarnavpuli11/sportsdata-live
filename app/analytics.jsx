'use client';
// Vercel Web Analytics: cookieless, aggregate page views only (see Privacy).
// The script is served from this site (/_vercel/insights), so the CSP needs
// no new hosts. Pages here are hash routes (#rankings, #player-123), which the
// script's pushState tracking never sees, so each one is reported as its own
// path, and every player profile is grouped under one route. Nothing is sent
// in development (the debug script lives on another host the CSP blocks).
import { useEffect } from 'react';
import { inject, pageview } from '@vercel/analytics';

const page = () => {
  if (location.pathname !== '/') return { path: location.pathname, route: location.pathname };   // /terms, /privacy
  const h = location.hash.slice(1).split(/[?&]/)[0] || 'dashboard';
  const path = '/' + encodeURIComponent(h).replace(/%2F/g, '/');
  return { path, route: /^player-/.test(h) ? '/player-[id]' : path };
};

export default function Analytics() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || location.pathname.startsWith('/admin') || window.top !== window) return;   // not inside the admin preview
    inject({ framework: 'next', disableAutoTrack: true });
    let last = '';
    const send = () => { const p = page(); if (p.path !== last) { last = p.path; pageview(p); } };
    send();
    window.addEventListener('hashchange', send);
    return () => window.removeEventListener('hashchange', send);
  }, []);
  return null;
}
