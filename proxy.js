// Runs only on /admin pages: keeps the admin's Supabase session cookie fresh
// and sends signed-out visitors to the login page. Public pages never touch
// Supabase Auth, so visitors get no cookies. Admin pages and API routes still
// re-check the session themselves (lib/server/admin.mjs).
import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { adminCsp, ADMIN_FRAME } from './lib/security.mjs';

export async function proxy(request) {
  // Strict per-request script policy for admin pages; Next adds the nonce to
  // its own scripts when it sees it in the request's CSP header.
  const nonce = btoa(crypto.randomUUID());
  const csp = adminCsp(nonce);
  request.headers.set('Content-Security-Policy', csp);
  const next = () => {
    const r = NextResponse.next({ request: { headers: request.headers } });
    r.headers.set('Content-Security-Policy', csp);
    r.headers.set(...ADMIN_FRAME);
    r.headers.set('Cache-Control', 'no-store');
    return r;
  };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isLogin = request.nextUrl.pathname.startsWith('/admin/login');
  if (!url || !key) return isLogin ? next() : NextResponse.redirect(new URL('/admin/login', request.url));

  let response = next();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = next();
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && !isLogin) return NextResponse.redirect(new URL('/admin/login', request.url));
  return response;
}

export const config = { matcher: ['/admin/:path*'] };
