'use client';
import { useEffect, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';

// Admin sign-in: email + password, then a 6-digit code from an authenticator
// app (set up on the first sign-in). Supabase keeps the session in a cookie
// for /admin only; public pages never load this.
// Forgotten password: "Forgot password?" emails a reset link back to this page.
// A link the site sent (?code=…) is exchanged by Supabase's client, which then
// fires PASSWORD_RECOVERY; a link sent from the Supabase dashboard arrives as
// #access_token=…&type=recovery and is read here. Either way the next step is
// a "choose a new password" form. Errors in the link (#error=…) are explained.
const MIN_PW = 12;
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export default function AdminLogin() {
  const [step, setStep] = useState('password'); // password | enroll | code | forgot | sent | newpw
  const [msg, setMsg] = useState('');
  const [note, setNote] = useState('');   // success message (not an error)
  const [busy, setBusy] = useState(false);
  const [factor, setFactor] = useState(null);   // { id, qr, secret }
  const sb = URL_ && KEY ? createBrowserClient(URL_, KEY) : null;

  useEffect(() => {
    if (!sb) return;
    const { data: sub } = sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') setStep('newpw'); });
    const h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search);
    const clean = () => history.replaceState(null, '', location.pathname);
    if (h.get('error') || h.get('error_code') || q.get('error_code')) {
      const code = h.get('error_code') || q.get('error_code');
      setMsg(code === 'otp_expired'
        ? 'That reset link has expired or was already used (each link works once, for an hour). Send yourself a new one.'
        : 'That link didn’t work. Send yourself a new one.');
      setStep('forgot'); clean();
    } else if (h.get('type') === 'recovery' && h.get('access_token') && h.get('refresh_token')) {
      sb.auth.setSession({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token') })
        .then(({ error }) => { if (error) { setMsg('That reset link didn’t work. Send yourself a new one.'); setStep('forgot'); } else setStep('newpw'); clean(); });
    } else if (q.get('code')) {
      // Supabase's client exchanges the code itself; if nothing happens, the link
      // was opened in a different browser from the one that asked for it.
      const t = setTimeout(() => sb.auth.getSession().then(({ data }) => {
        if (!data.session) { setMsg('That reset link has to be opened in the same browser you asked for it from, within an hour. Send yourself a new one.'); setStep('forgot'); }
        clean();
      }), 2500);
      return () => { clearTimeout(t); sub.subscription.unsubscribe(); };
    }
    return () => sub.subscription.unsubscribe();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sb) {
    return <Shell><p>Admin login isn’t set up yet. Add the Supabase URL, anon key and <code>ADMIN_EMAIL</code> to the environment.</p></Shell>;
  }

  async function onForgot(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    const email = new FormData(e.currentTarget).get('email');
    // Same answer whether or not the address has an account.
    await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/admin/login` }).catch(() => {});
    setStep('sent'); setBusy(false);
  }

  async function onNewPassword(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    const f = new FormData(e.currentTarget), pw = f.get('password');
    if (pw.length < MIN_PW) { setMsg(`Use at least ${MIN_PW} characters.`); setBusy(false); return; }
    if (pw !== f.get('confirm')) { setMsg('The two passwords don’t match.'); setBusy(false); return; }
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) { setMsg(error.message || 'Couldn’t change the password. Send yourself a new reset link.'); setBusy(false); return; }
    await sb.auth.signOut();
    setStep('password'); setNote('Password changed. Sign in with your new password.'); setBusy(false);
  }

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
    e.preventDefault(); setBusy(true); setMsg(''); setNote('');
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
          <button type="button" className="btn" onClick={() => { setMsg(''); setStep('forgot'); }}>Forgot password?</button>
        </form>
      )}
      {step === 'forgot' && (
        <form onSubmit={onForgot} className="af">
          <p>Enter the admin email and we’ll send a link to choose a new password. Open it in this browser within an hour.</p>
          <label>Email<input name="email" type="email" autoComplete="username" required /></label>
          <button className="btn pri" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
          <button type="button" className="btn" onClick={() => { setMsg(''); setStep('password'); }}>Back to sign-in</button>
        </form>
      )}
      {step === 'sent' && (
        <div className="af">
          <p>If that’s the admin email, a reset link is on its way. Open it in this browser within an hour; it works once.</p>
          <button type="button" className="btn" onClick={() => setStep('password')}>Back to sign-in</button>
        </div>
      )}
      {step === 'newpw' && (
        <form onSubmit={onNewPassword} className="af">
          <p>Choose a new password (at least {MIN_PW} characters). You’ll sign in with it, then with your authenticator app.</p>
          <label>New password<input name="password" type="password" autoComplete="new-password" minLength={MIN_PW} required autoFocus /></label>
          <label>Type it again<input name="confirm" type="password" autoComplete="new-password" minLength={MIN_PW} required /></label>
          <button className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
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
      {note && !msg && <p className="mute" role="status">{note}</p>}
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
