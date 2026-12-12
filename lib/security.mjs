// Security headers (build step 8). Public pages are static and CDN-cached, so
// their Content-Security-Policy can't carry a per-request nonce; Next's
// inline bootstrap scripts need 'unsafe-inline' there. Everything the page
// itself writes is escaped (app/board/ui-kit.mjs esc, lib/links.mjs safeUrl). Admin pages are
// rendered per request and get a nonce-based policy instead (proxy.js).
// Framing: public pages may be framed by this site only (the admin page's
// desktop/mobile preview, v1.3.12); admin pages may never be framed.
const dev = process.env.NODE_ENV !== 'production';

export const COMMON = [
  ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains'],
  ['X-Content-Type-Options', 'nosniff'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=(), interest-cohort=()'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
];

const base = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  ...(dev ? [] : ['upgrade-insecure-requests']),
];

export const PUBLIC_FRAME = ['X-Frame-Options', 'SAMEORIGIN'];
export const ADMIN_FRAME = ['X-Frame-Options', 'DENY'];

export const PUBLIC_CSP = [
  ...base,
  "frame-ancestors 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "img-src 'self' https://cdn.nba.com data:",
  `connect-src 'self'${dev ? ' ws:' : ''}`,
].join('; ');

export function adminCsp(nonce) {
  const sb = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : '';
  return [
    ...base,
    "frame-ancestors 'none'",
    "frame-src 'self'",                          // the site preview
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "img-src 'self' data:",                      // the 2FA QR code is an SVG data URI
    ['connect-src', "'self'", sb, dev && 'ws:'].filter(Boolean).join(' '),
  ].join('; ');
}
