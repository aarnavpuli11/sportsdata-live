// Obsidian vault sync, run hourly by Windows Task Scheduler on the laptop
// (scripts/install-vault-sync.ps1 sets it up). Writes only inside
// 01-Projects/Fantasy-Basketball/ and never touches .obsidian/.
//   * Tracked-Sources.md, Scoring-and-Rules.md: two-way with the site.
//     Whichever side changed since the last sync wins; if both did, the
//     newer one wins and the other version is logged in Build-Log.md.
//   * Snapshots/YYYY-MM-DD.md (top 50) and Digests/YYYY-MM-DD.md (movers,
//     status changes): once a day, after the 4 AM ET re-rank.
//   * Players/<Name>.md: for every note you create there, the script keeps
//     the part between <!-- fbb:start --> and <!-- fbb:end --> current.
// Settings (Windows user environment variables):
//   STATLINE_URL         the site, e.g. https://sportsdata-live.vercel.app
//   STATLINE_SYNC_TOKEN  same value as SYNC_TOKEN on Vercel (two-way notes)
//   STATLINE_VAULT       your Obsidian vault folder (required, or pass --vault)
//   node scripts/vault-sync.mjs [--dry-run] [--vault <dir>] [--now-notes]
import { readFile, writeFile, readdir, stat, mkdir, appendFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { SYNCED_DOCS, decide, hash, norm, logConflict, replaceBlock, rankBoard, snapshotNote, digestNote, playerBlock } from '../lib/vault.mjs';
import { etDate, normName } from '../lib/news.mjs';
import { etHour } from '../ingest/scheduled.mjs';
import { localStamp } from '../lib/et.mjs';   // this laptop's time zone

const { values: o } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, vault: { type: 'string' }, 'now-notes': { type: 'boolean' }, state: { type: 'string' } } });
const SITE = (process.env.STATLINE_URL || 'http://localhost:3000').replace(/\/$/, '');
const TOKEN = process.env.STATLINE_SYNC_TOKEN;
if (!o.vault && !process.env.STATLINE_VAULT) { console.error('Set STATLINE_VAULT to your Obsidian vault folder, or pass --vault <dir>.'); process.exit(1); }
const VAULT = resolve(o.vault || process.env.STATLINE_VAULT);
const DIR = join(VAULT, '01-Projects', 'Fantasy-Basketball');
const DATA = fileURLToPath(new URL('../data/', import.meta.url));
const STATE = o.state || join(DATA, 'vault-sync-state.json');
const DRY = !!o['dry-run'];
const log = [];
const say = (m) => { log.push(m); console.log(m); };

// Every write goes through here: inside the project folder, never .obsidian.
async function put(path, text) {
  const p = resolve(path);
  if (!p.startsWith(DIR + sep) || /[\\/]\.obsidian([\\/]|$)/.test(p)) throw new Error(`refusing to write ${p}`);
  if (DRY) { say(`  (dry run) would write ${p.slice(VAULT.length + 1)}`); return; }
  await mkdir(resolve(p, '..'), { recursive: true });
  await writeFile(p, text, 'utf8');
  say(`  wrote ${p.slice(VAULT.length + 1)}`);
}
const read = (p) => readFile(p, 'utf8').then(norm, () => null);
async function api(path, init = {}) {
  const r = await fetch(SITE + path, { ...init, headers: { ...(init.headers ?? {}), ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${r.status} ${path}: ${(await r.text()).slice(0, 120)}`);
  return r.json();
}

async function syncDocs(state) {
  if (!TOKEN) { say('two-way notes: skipped (STATLINE_SYNC_TOKEN not set)'); return; }
  const { docs } = await api('/api/sync');
  for (const name of SYNCED_DOCS) {
    const path = join(DIR, name);
    const vault = await read(path);
    const vaultTime = vault == null ? 0 : (await stat(path)).mtime;
    const site = docs[name]?.body != null ? norm(docs[name].body) : null;
    const d = decide({ vault, site, last: state.docs[name] ?? null, vaultTime, siteTime: docs[name]?.updated_at ?? 0 });
    if (d.action === 'same') { if (vault != null) state.docs[name] = hash(vault); continue; }
    if (d.conflict) {
      const when = localStamp(Date.now());
      const bl = join(DIR, 'Build-Log.md');
      await put(bl, logConflict((await read(bl)) ?? '', { when, name, winner: d.action === 'push' ? 'vault' : 'site', loserBody: d.action === 'push' ? site : vault }));
      say(`${name}: changed in both places; ${d.action === 'push' ? 'vault' : 'site'} version kept, other logged in Build-Log.md`);
    }
    if (d.action === 'push') {
      if (!DRY) { const r = await api('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, body: vault }) }); say(`${name}: vault → site${r.sources ? ` (${r.sources} sources)` : ''}`); }
      else say(`${name}: (dry run) would send vault → site`);
      state.docs[name] = hash(vault);
    } else {
      await put(path, site);
      say(`${name}: site → vault`);
      state.docs[name] = hash(site);
    }
  }
}

async function dailyNotes(R, B) {
  const date = etDate();
  // After the 4 AM ET nightly re-rank, so the day's notes use it.
  if (!o['now-notes'] && etHour() < 5) return;
  const runAt = B.runs?.now ? localStamp(B.runs.now) : 'unknown';
  for (const [sub, make] of [['Snapshots', () => snapshotNote(R, date, runAt)], ['Digests', () => digestNote(R, date)]]) {
    const p = join(DIR, sub, `${date}.md`);
    if ((await read(p)) == null) await put(p, make());
  }
}

async function playerNotes(R, B) {
  const dir = join(DIR, 'Players');
  const files = await readdir(dir).catch(() => []);
  const byName = new Map([...R.players.values()].map((p) => [normName(p.name), p]));
  for (const f of files.filter((f) => f.endsWith('.md'))) {
    const p = byName.get(normName(f.slice(0, -3)));
    const path = join(dir, f), text = (await read(path)) ?? '';
    if (!p) { say(`Players/${f}: no active player with that name`); continue; }
    const next = replaceBlock(text, playerBlock(R, p.id, B, B.src?.[p.id]));
    if (next !== text) await put(path, next);
  }
}

const state = JSON.parse(await readFile(STATE, 'utf8').catch(() => '{"docs":{}}'));
let ok = true;
try {
  const st = await stat(DIR).catch(() => null);
  if (!st?.isDirectory()) throw new Error(`project folder not found: ${DIR}`);
  say(`vault sync ${new Date().toISOString()} · site ${SITE}${DRY ? ' · dry run' : ''}`);
  await syncDocs(state);
  const B = await api('/api/board');
  const R = rankBoard(B);
  await dailyNotes(R, B);
  await playerNotes(R, B);
  if (!DRY) { await mkdir(DATA, { recursive: true }); await writeFile(STATE, JSON.stringify(state, null, 1)); }
} catch (e) {
  ok = false;
  say(`FAILED: ${e.message}`);
}
// Short log beside the state file (Task Scheduler shows no console).
if (!DRY) await mkdir(DATA, { recursive: true }).then(() => appendFile(join(DATA, 'vault-sync.log'), log.join('\n') + '\n')).catch(() => {});
process.exit(ok ? 0 : 1);
