'use client';
import { useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';

// Admin sign-in: email + password, then a 6-digit code from an authenticator
// app (set up on the first sign-in). Supabase keeps the session in a cookie
// for /admin only; public pages never load this.
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export default function AdminLogin() {
  const [step, setStep] = useState('password'); // password | enroll | code
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [factor, setFactor] = useState(null);   // { id, qr, secret }
  if (!URL_ || !KEY) {
    return <Shell><p>Admin login isn’t set up yet. Add the Supabase URL, anon key and <code>ADMIN_EMAIL</code> to the environment.</p></Shell>;
  }
  const sb = createBrowserClient(URL_, KEY);

  async function afterPassword() {
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === 'aal2') return (window.location.href = '/admin');
    const { data } = await sb.auth.mfa.listFactors();
    const verified = data?.totp?.find((f) => f.status === 'verified');
    if (verified) { setFactor({ id: verified.id }); setStep('code'); return; }
    // First sign-in: set up an authenticator app.
    for (const f of data?.all ?? []) if (f.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data: en, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'SportsData Live admin' });
    if (error) throw error;
    setFactor({ id: en.id, qr: en.totp.qr_code, secret: en.totp.secret });
    setStep('enroll');
  }

  async function onPassword(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    const f = new FormData(e.currentTarget);
    try {
      const { error } = await sb.auth.signInWithPassword({ email: f.get('email'), password: f.get('password') });
      if (error) throw new Error('Email or password is wrong.');
      await afterPassword();
    } catch (err) { setMsg(err.message || 'Sign-in failed.'); }
    setBusy(false);
  }

  async function onCode(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    const code = new FormData(e.currentTarget).get('code').replace(/\s/g, '');
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (error) { setMsg('That code didn’t work. Use the newest 6-digit code from your app.'); setBusy(false); return; }
    window.location.href = '/admin';
  }

  return (
    <Shell>
      {step === 'password' && (
        <form onSubmit={onPassword} className="af">
          <label>Email<input name="email" type="email" autoComplete="username" required /></label>
          <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="btn pri" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
      )}
      {step === 'enroll' && (
        <form onSubmit={onCode} className="af">
          <p>Scan this with an authenticator app (Google Authenticator, 1Password, Authy…), then enter the 6-digit code it shows. You’ll need the app every time you sign in.</p>
          {/* Supabase returns the QR code as an SVG data URI. */}
          <img src={factor.qr} alt="QR code for your authenticator app" width="200" height="200" style={{ background: '#fff', borderRadius: 12, padding: 8 }} />
          <p className="mute">Can’t scan? Enter this key: <code>{factor.secret}</code></p>
          <label>6-digit code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required /></label>
          <button className="btn pri" disabled={busy}>Turn on 2FA and continue</button>
        </form>
      )}
      {step === 'code' && (
        <form onSubmit={onCode} className="af">
          <label>6-digit code from your authenticator app<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus /></label>
          <button className="btn pri" disabled={busy}>Verify</button>
        </form>
      )}
      {msg && <p className="err" role="alert">{msg}</p>}
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <main className="admin">
      <a className="logo" href="/"><span className="bars"><b style={{ height: 6 }} /><b style={{ height: 10 }} /><b style={{ height: 16 }} /></span>SportsData <i>Live</i></a>
      <div className="card"><h1>Admin sign-in</h1>{children}</div>
    </main>
  );
}
