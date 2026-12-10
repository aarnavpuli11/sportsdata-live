import { COMMON, PUBLIC_CSP, PUBLIC_FRAME } from './lib/security.mjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Hide the floating Next.js DevTools badge in `next dev` (dev only; errors still show).
  devIndicators: false,
  // Server-only Postgres client; keep it out of the bundler.
  serverExternalPackages: ['postgres'],
  // The Contact page lives in the app shell (#contact) so the sidebar stays.
  async redirects() {
    return [
      { source: '/contact', destination: '/#contact', permanent: false },
      { source: '/all-time', destination: '/#legends', permanent: false },
    ];
  },
  async headers() {
    const h = (list) => list.map(([key, value]) => ({ key, value }));
    // Three.js loads model buffers and initializes its WebAssembly decoders.
    const boardCsp = PUBLIC_CSP.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")
      .replace("connect-src 'self'", "connect-src 'self' blob:")
      .replace("img-src 'self'", "img-src 'self' blob:");
    return [
      { source: '/:path*', headers: h(COMMON) },
      // Admin pages get a per-request nonce policy from proxy.js instead.
      { source: '/((?!admin).*)', headers: h([['Content-Security-Policy', PUBLIC_CSP], PUBLIC_FRAME]) },
      { source: '/', headers: h([['Content-Security-Policy', boardCsp]]) },
    ];
  },
};
export default nextConfig;
