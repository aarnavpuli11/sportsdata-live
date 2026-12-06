// Admin pages render per request so the proxy's CSP nonce reaches Next's scripts.
export const dynamic = 'force-dynamic';

export default function AdminLayout({ children }) {
  return children;
}
