// Security regression tests from the Dec 7, 2026 audit. The live attacks (REST
// probes with the public key, API fuzzing, poisoned-data XSS in a browser)
// are recorded in docs/SECURITY-AUDIT.md; these lock the rules they rely on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { espnLeagueId, SLEEPER_USER, SLEEPER_LEAGUE } from '../lib/league.mjs';
import { COMMON, PUBLIC_CSP, PUBLIC_FRAME, ADMIN_FRAME, adminCsp } from '../lib/security.mjs';
import { safeUrl } from '../lib/links.mjs';
import { syncAuthorized } from '../lib/server/sync.mjs';

test('ESPN league input: only digits reach the ESPN URL', () => {
  assert.equal(espnLeagueId('775889108'), '775889108');
  assert.equal(espnLeagueId(' https://fantasy.espn.com/basketball/league?leagueId=775889108&seasonId=2027 '), '775889108');
  for (const bad of ['http://127.0.0.1/', '169.254.169.254', 'localhost:3000', '775889108@evil.com', '775889108/../../',
    '%2e%2e%2f1', '775889108\r\nHost: evil', '7758891080000000', '-5', 'NaN', '1e9', '', null, undefined, '__proto__', { toString: () => 'x' }]) {
    assert.equal(espnLeagueId(bad), null, `rejects ${JSON.stringify(String(bad))}`);
  }
  // Only the leagueId value is kept, never anything else from a pasted URL.
  assert.equal(espnLeagueId('https://evil.example/?leagueId=12345&next=http://127.0.0.1'), '12345');
});

test('Sleeper inputs: usernames and league ids are strict', () => {
  for (const ok of ['aarnavpuli', 'A_b9']) assert.ok(SLEEPER_USER.test(ok), ok);
  for (const bad of ['../admin', 'a', 'a'.repeat(41), '<script>', 'ab\0cd', 'аarnav', 'a b', 'a/b', 'a%2Fb']) assert.ok(!SLEEPER_USER.test(bad), bad);
  assert.ok(SLEEPER_LEAGUE.test('1435461084663250944'));
  for (const bad of ['12345', '123456/../x', '1'.repeat(26), '-123456', '123456 ', '0x123456']) assert.ok(!SLEEPER_LEAGUE.test(bad), bad);
});

test('links from data: only http(s) on the allowlist survive', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>', 'vbscript:x', '//evil.example/x', 'https://evil.example/x']) {
    assert.equal(safeUrl(bad), null, bad);
  }
  assert.ok(safeUrl('https://x.com/ShamsCharania/status/1'));
});

test('security headers on every page', () => {
  const h = Object.fromEntries(COMMON);
  // Framing: public pages only by this site (admin preview), admin never.
  assert.equal(h['X-Frame-Options'], undefined);
  assert.deepEqual(PUBLIC_FRAME, ['X-Frame-Options', 'SAMEORIGIN']);
  assert.deepEqual(ADMIN_FRAME, ['X-Frame-Options', 'DENY']);
  assert.equal(h['X-Content-Type-Options'], 'nosniff');
  assert.equal(h['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.match(h['Permissions-Policy'], /camera=\(\).*microphone=\(\).*geolocation=\(\)/);
  assert.match(h['Strict-Transport-Security'], /max-age=\d{8}/);
  for (const d of ["default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'self'", "form-action 'self'", "img-src 'self' https://cdn.nba.com data:"]) {
    assert.ok(PUBLIC_CSP.includes(d), `public CSP has ${d}`);
  }
  // Public pages never talk to Supabase or any other origin from the browser.
  assert.match(PUBLIC_CSP, /connect-src 'self'(;|$| ws:)/);
});

test('admin CSP: nonce scripts only, Supabase the only extra origin', () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://abcdefghijklmnopqrst.supabase.co';
  const c = adminCsp('abc123');
  assert.match(c, /script-src 'self' 'nonce-abc123' 'strict-dynamic'/);
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(c), 'no unsafe-inline scripts on admin pages');
  assert.ok(c.includes("frame-ancestors 'none'"), 'admin pages are never framed');
  assert.ok(c.includes("frame-src 'self'"), 'admin may frame only this site');
  assert.match(c, /connect-src 'self' https:\/\/abcdefghijklmnopqrst\.supabase\.co/);
});

test('vault sync token: exact match only, short tokens refused', () => {
  const req = (auth) => ({ headers: new Headers(auth ? { authorization: auth } : {}) });
  const good = 'k'.repeat(43);
  process.env.SYNC_TOKEN = good;
  assert.equal(syncAuthorized(req(`Bearer ${good}`)), true);
  for (const bad of [null, '', `Bearer ${good}x`, `Bearer ${good.slice(1)}`, `bearer${good}`, `Basic ${good}`, `Bearer ${good} extra`]) {
    assert.equal(syncAuthorized(req(bad)), false, String(bad));
  }
  process.env.SYNC_TOKEN = 'short';
  assert.equal(syncAuthorized(req('Bearer short')), false, 'tokens under 32 characters never work');
  delete process.env.SYNC_TOKEN;
  assert.equal(syncAuthorized(req('Bearer ')), false, 'no token configured = closed');
});
