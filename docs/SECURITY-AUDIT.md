---
date: 2026-12-07
scope: security penetration test + responsive/zoom audit
result: no exploitable vulnerability; 2 hardening fixes, 4 layout/accessibility fixes
---

# Security and responsive audit, Dec 7, 2026

Tested against the production build (`npm run build && npx next start -p 3100`) on the
local dev database, and against the live Supabase project with only the public
(publishable) key. Re-run with `scripts/audit/` (see the header of each script) and
`npm test` (`test/security.test.mjs`, `test/smoke.mjs`).

## Phase 1: security

| Area | What was tried | Result |
|---|---|---|
| Client bundles | Grepped all `.next/static` JS for database URLs, pooler host, `service_role`, `sb_secret_`, `SYNC_TOKEN`, `DATABASE_URL`, OIDC tokens, GitHub tokens, JWTs, `process.env` | Clean. Only `NEXT_PUBLIC_SUPABASE_URL` and the publishable key reach the browser (by design); "ADMIN_EMAIL" appears only as words in a setup message |
| Git history | `git log --all -p` for database passwords, Supabase secret/JWT keys, GitHub tokens, sync tokens, API keys; list of every `.env*` file ever committed | Clean. Only `.env.example` (placeholder values) was ever committed; `.env`, `.env.*`, `.vercel/` are ignored |
| Grants (live Supabase) | `information_schema.role_table_grants`, schema usage, updatable views, functions executable by `anon` | `anon`/`authenticated`: SELECT only, on the 12 published views; no usage on `core`; no executable functions |
| REST writes with the public key | INSERT `teams`, `ranking_runs`; UPDATE `players`, `news`; DELETE `teams`, `player_ext_ids` | All refused (`permission denied` / not updatable) |
| REST reads of private data | `Accept-Profile: core` on `players`, `vault_docs`, `status_reports` (pasted text); `public.schema_migrations` | Refused (schema not exposed / permission denied) |
| RPC | `refresh_derived`, `prune_ranking_runs` via `/rpc` | Not reachable |
| GraphQL, sign-up | Introspection; `auth/v1/signup` | GraphQL disabled; sign-ups disabled |
| Bulk read | `limit=100000` on `player_games` | Capped at 1,000 rows by the API |
| Security-definer views | Supabase advisor flags all 12 | Intended: the views run as owner so visitors never need rights on `core`; each exposes only public columns |
| SSRF (`/api/league`) | `http://127.0.0.1`, `169.254.169.254`, `localhost:3000`, `id@evil.com`, path traversal (plain and double-encoded), CRLF, 16 digits, `-5`, `NaN`, `1e9`, ESPN URL with extra URL params | All rejected (400) except a real `leagueId=` value, which only ever becomes digits in a fixed ESPN host URL. Hosts are constants in `lib/server/league.mjs` |
| Sleeper inputs | `../admin`, 41 chars, `<script>`, null byte, Unicode homoglyph, league id traversal, 5 digits | All rejected (400) |
| Odd input | `src=__proto__`, `constructor`, array params, duplicate params, 100 KB query, POST to GET route | 400 / 431 / 405 |
| Player route | `..%2Fboard`, `-1`, 11 digits, `1e5`, unknown id | 404 (cached, so random ids can't hammer the database) |
| Admin routes | refresh and news parse/save/withdraw: no Origin, forged Origin, same Origin without session, forged Supabase cookie; GET on POST routes; `/admin` signed out | 403 / 401 / 405 / redirect to login. Every admin call re-checks a 2FA (aal2) Supabase session for `ADMIN_EMAIL` on the server |
| Vault sync | no token, wrong token, 5 MB body, prototype-pollution body | 401 before the body is used; token compared as SHA-256 hashes with `timingSafeEqual`, minimum 32 chars |
| Rate limit | 35 league requests from one IP | 30 × 400 then 5 × 429 |
| XSS (browser) | Real league and board data with `<img onerror>`, `<svg onload>`, quote breakouts in every team, owner, player, league, activity, scoring-label, news and source string, and `javascript:` in every link; rendered on every page, the Leagues panel (standings, Sleeper lookup), My Team league roster and the player drawer | 0 executions, 0 injected elements, 0 `javascript:` links, no dialogs. `esc()` in `app/board/ui.mjs` escapes all five HTML characters; `safeUrl()` allowlists links. `dangerouslySetInnerHTML` is used only for fixed site HTML (shell, legal pages) |
| Headers | All pages; admin pages | HSTS, nosniff, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, COOP, CSP (`default-src 'self'`, images only from self + `cdn.nba.com`, `connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`). Admin pages: per-request nonce CSP with `strict-dynamic`, Supabase as the only extra origin, `no-store` |

### Fixes

- **Migration `20261216000000_function_search_path.sql`**: pinned the search path of `core.refresh_derived` and `core.prune_ranking_runs` (Supabase advisor warning).
- **Migration `20261217000000_default_privileges.sql`**: Supabase's default privileges gave `anon`/`authenticated` TRUNCATE, REFERENCES and TRIGGER on every new table in `public`. Every migration so far revoked them by hand; the defaults are now removed at the source, so a future migration that forgets its `revoke` exposes nothing. Verified on the live project (a probe table in a rolled-back transaction got no visitor rights).
- **Tests**: `test/security.test.mjs` (input validators against the attack strings above, link allowlist, header and CSP rules, sync-token checks); `test/smoke.mjs` now asserts that the public roles have no non-SELECT grant anywhere, can run no function, and get nothing on a newly created table.

### Accepted, not changed

- Public pages allow inline scripts (`script-src 'self' 'unsafe-inline'`): they are static and CDN-cached, so they can't carry a per-request nonce, and Next.js needs its inline bootstrap. Mitigated by escaping every data string (tested above). Admin pages use a strict nonce policy.
- Leaked-password protection (HaveIBeenPwned) is a paid Supabase feature; the single admin uses a strong password plus TOTP.
- The rate limiter counts per server instance (in memory); the CDN caches league and player answers, so repeated requests rarely reach the server.

## Phase 2: responsive and zoom

`scripts/audit/layout.mjs`: 10 pages + My Team (Starred and League), Leagues panel (standings and connect form), league switcher, player drawer, sidebar menu, Terms, Privacy and admin login, at 360×800, 390×844, 768×1024, 1280×720 (125%), 1366×768 (150%), 1920×1080, 2560×1440, and browser zoom 75/125/150/200% on 1366×768 plus 150/200% on 1920×1080 (247 checks). Each check measures page-level horizontal scroll, elements past the viewport outside scroll containers, clipped text without an ellipsis, overlapping cards, drawers and menus that don't fit, and touch targets under 44×44 px on touch devices (inline text links and checkboxes inside a ≥44 px label excepted, as WCAG allows).

| Found | Where | Fix |
|---|---|---|
| Closed off-canvas sidebar still in the tab order and accessibility tree (18 invisible links) | All widths ≤ 1000 px | `.side` is `visibility:hidden` when closed (after its slide-out), visible when open |
| Closed player drawer kept its close button, star and links focusable off-screen | All sizes, after opening and closing a player | Drawer starts `inert` + `aria-hidden`, toggled on open/close like the Leagues panel |
| Leagues panel standings ran 1 px past a 360 px screen; the Pts column touched the edge | 360 px | Team names shrink first (`clamp(9ch, 40vw, 24ch)`), tighter cell padding under 420 px |
| Header search squeezed to ~40 px (placeholder invisible) | 360–420 px | Logo shows only its bars icon under 420 px (name kept for screen readers), "/" keyboard hint hidden on touch screens: search field 162 px at 360, 192 px at 390 |
| ~40 kinds of controls under 44 px on touch screens (segmented buttons, dropdowns, buttons, sidebar links, search, stars, close buttons, dropdown options, scoring inputs, footer and card-header links, Most viewed, contact links) | Phones and tablets | One `@media (pointer:coarse)` block sets 44 px minimums; mouse and trackpad layouts are unchanged |

After the fixes: 247 checks, 0 issues, 0 touch targets under 44 px. No page scrolls sideways at any size or zoom; wide tables scroll inside their own wrappers.

## Public-repo readiness check, Dec 8, 2026

Before switching the GitHub repo from private to public.

| Check | Result |
|---|---|
| Tracked files | No keys, tokens or passwords. The only `postgres://` strings are the passwordless local dev/test databases on 127.0.0.1 (`scripts/dev-db.mjs`, `test/smoke.mjs`). Server secrets come from `process.env`; the workflow uses `${{ secrets.DATABASE_URL }}`; only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are public |
| Git history (all refs, every commit) | Only `.env*` file ever committed is `.env.example` (placeholders). No `.pem`/`.key`/`.vercel`/database files ever committed. Pattern scan for Postgres URLs with passwords, `sb_secret_`, `sb_publishable_`, JWTs, GitHub/OpenAI/AWS keys and private keys: nothing but the placeholder `DATABASE_URL` and a fake test cookie (`{"access_token":"x"}`). Nothing to rotate |
| `.gitignore` | `.env`, `.env.*` (except `.env.example`), `.vercel/`, `*.log`, `data/`, keys |
| Live database | All 18 `core` tables have RLS on with no policies (deny all); visitors have no usage on `core`; `public` holds only views with SELECT for `anon`/`authenticated`; no INSERT/UPDATE/DELETE grant on `public`/`core`; no executable functions. Storage has RLS, no buckets and no policies |
| Write routes | Admin refresh and news: same-origin + 2FA admin session. `/api/jobs/backup`: `CRON_SECRET` bearer (16+ chars). `/api/sync`: sync token (32+ chars, constant-time compare) + rate limit. All other routes are read-only GETs |
| License | No license file; `package.json` says `UNLICENSED`; README carries the All Rights Reserved notice |
