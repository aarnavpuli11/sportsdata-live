// Run against a local production build: npm run build && npx next start -p 3100
// (with npm run dev:db). Needs playwright-core, which is not a project
// dependency: npm i --no-save playwright-core. Uses your installed Chrome
// (set CHROME to another path). See docs/SECURITY-AUDIT.md.
// API fuzzing against the local production build. Each request uses its own
// fake client IP (x-real-ip) so the rate limiter is tested separately at the end.
const B = process.env.BASE ?? 'http://localhost:3100';
// Supabase names its auth cookie after the project ref (sb-<ref>-auth-token).
const REF = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://abcdefghijklmnopqrst.supabase.co').hostname.split('.')[0];
let ip = 1;
const rows = [];
async function t(label, path, { method = 'GET', headers = {}, body, expect } = {}) {
  const h = { 'x-real-ip': `10.9.0.${ip++ % 250}`, ...headers };
  let status, text;
  try {
    const r = await fetch(B + path, { method, headers: h, body, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    status = r.status; text = (await r.text()).replace(/\s+/g, ' ').slice(0, 90);
  } catch (e) { status = 'ERR'; text = e.message; }
  const ok = expect ? expect.includes(status) : true;
  rows.push({ test: label, status, ok: ok ? 'ok' : 'UNEXPECTED', reply: text });
}
const L = (q) => `/api/league?${q}`;
// SSRF / host escape via the league inputs (hosts are fixed in code; only ids reach the URL).
for (const [label, q] of [
  ['espn id = http://127.0.0.1', 'src=espn&id=' + encodeURIComponent('http://127.0.0.1/')],
  ['espn id = 169.254.169.254', 'src=espn&id=169.254.169.254'],
  ['espn id = localhost:3000', 'src=espn&id=localhost:3000'],
  ['espn id = 775889108@evil.com', 'src=espn&id=' + encodeURIComponent('775889108@evil.com')],
  ['espn id = path traversal', 'src=espn&id=' + encodeURIComponent('775889108/../../../')],
  ['espn id = encoded traversal', 'src=espn&id=%252e%252e%252f775889108'],
  ['espn id = CRLF injection', 'src=espn&id=775889108%0d%0aHost:%20evil.com'],
  ['espn id = 16 digits', 'src=espn&id=7758891080000000'],
  ['espn id = -5', 'src=espn&id=-5'],
  ['espn id = NaN', 'src=espn&id=NaN'],
  ['espn id = 1e9', 'src=espn&id=1e9'],
  ['espn url, leagueId + extra url param', 'src=espn&id=' + encodeURIComponent('https://fantasy.espn.com/basketball/league?leagueId=999999999&next=http://127.0.0.1')],
  ['sleeper user = ../admin', 'src=sleeper&user=' + encodeURIComponent('../admin')],
  ['sleeper user = 41 chars', 'src=sleeper&user=' + 'a'.repeat(41)],
  ['sleeper user = <script>', 'src=sleeper&user=' + encodeURIComponent('<script>alert(1)</script>')],
  ['sleeper user = null byte', 'src=sleeper&user=ab%00cd'],
  ['sleeper user = unicode homoglyph', 'src=sleeper&user=' + encodeURIComponent('аarnav')],
  ['sleeper id = traversal', 'src=sleeper&id=' + encodeURIComponent('123456/../../user/x')],
  ['sleeper id = 5 digits', 'src=sleeper&id=12345'],
  ['src = __proto__', 'src=__proto__&id=1'],
  ['src = constructor', 'src=constructor&id=1'],
  ['src as array', 'src[]=espn&id[]=1'],
  ['duplicate params', 'src=espn&id=1&id=http://127.0.0.1'],
  ['100 KB query string', 'src=espn&id=' + '9'.repeat(100_000)],
  ['no params', ''],
]) await t(label, L(q), { expect: [400, 404, 414, 431] });
await t('POST to /api/league', '/api/league?src=espn&id=1', { method: 'POST', body: '{}', expect: [405] });
await t('player id = ../board', '/api/player/..%2Fboard', { expect: [404] });
await t('player id = -1', '/api/player/-1', { expect: [404] });
await t('player id = 99999999999 (11 digits)', '/api/player/99999999999', { expect: [404] });
await t('player id = 1e5', '/api/player/1e5', { expect: [404] });
await t('player id = unknown 999999', '/api/player/999999', { expect: [404] });
// Admin: server-side checks, not UI hiding.
await t('GET /admin signed out', '/admin', { expect: [307, 308, 302, 303, 200] });
await t('POST refresh, no Origin', '/api/admin/refresh', { method: 'POST', expect: [403] });
await t('POST refresh, forged Origin', '/api/admin/refresh', { method: 'POST', headers: { origin: 'https://evil.example' }, expect: [403] });
await t('POST refresh, same Origin, no session', '/api/admin/refresh', { method: 'POST', headers: { origin: B }, expect: [401] });
await t('POST refresh, fake Supabase cookie', '/api/admin/refresh', { method: 'POST', headers: { origin: B, cookie: `sb-${REF}-auth-token=base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0` }, expect: [401] });
for (const r of ['news/parse', 'news/save', 'news/withdraw']) {
  await t(`POST ${r}, same Origin, no session`, `/api/admin/${r}`, { method: 'POST', headers: { origin: B, 'content-type': 'application/json' }, body: '{"cards":[{}],"text":"x"}', expect: [401] });
}
await t('GET news/save (wrong method)', '/api/admin/news/save', { expect: [405] });
await t('POST /admin/logout, forged Origin', '/admin/logout', { method: 'POST', headers: { origin: 'https://evil.example' }, expect: [403] });
// Vault sync: token only.
await t('GET /api/sync, no token', '/api/sync', { expect: [401] });
await t('GET /api/sync, wrong token', '/api/sync', { headers: { authorization: 'Bearer ' + 'x'.repeat(43) }, expect: [401] });
await t('POST /api/sync, no token, 5 MB body', '/api/sync', { method: 'POST', body: 'x'.repeat(5_000_000), expect: [401] });
await t('POST /api/sync, proto pollution, no token', '/api/sync', { method: 'POST', body: '{"__proto__":{"admin":true},"name":"Tracked-Sources.md","body":"x"}', expect: [401] });
// Rate limiting (one IP, 35 quick requests to the league route).
const st = [];
for (let i = 0; i < 35; i++) st.push((await fetch(B + L('src=espn&id=abc'), { headers: { 'x-real-ip': '10.77.0.1' } })).status);
rows.push({ test: '35 league requests from one IP', status: `${st.filter((s) => s === 400).length}×400, ${st.filter((s) => s === 429).length}×429`, ok: st.includes(429) ? 'ok' : 'UNEXPECTED', reply: '' });
console.table(rows);
// The signed-out logout POST is redirected to the login page by proxy.js before
// the route runs (nothing to sign out of), so 307 is fine there too.
const bad = rows.filter((r) => r.ok !== 'ok' && !(r.test.startsWith('POST /admin/logout') && r.status === 307));
if (bad.length) process.exitCode = 1;
