// Admin check, re-run by every admin page and admin API call (never trust the
// proxy alone): a Supabase session that passed 2FA (aal2) for ADMIN_EMAIL.
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';

export const adminConfigured = () =>
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.ADMIN_EMAIL);

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch { /* read-only in server components */ }
      },
    },
  });
}

// Returns { email } for the admin, or null.
export async function getAdmin() {
  if (!adminConfigured()) return null;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser(); // verified with Supabase, not just the cookie
  if (!user?.email || user.email.toLowerCase() !== process.env.ADMIN_EMAIL.toLowerCase()) return null;
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== 'aal2') return null;
  return { email: user.email };
}

// Same-origin check for admin POSTs (blocks cross-site form posts).
export function sameOrigin(req) {
  const origin = req.headers.get('origin');
  return Boolean(origin) && origin === new URL(req.url).origin;
}
