// Obsidian vault sync: pure helpers shared by the laptop script
// (scripts/vault-sync.mjs), the /api/sync route and the tests.
import { createHash } from 'node:crypto';
import { rankAll, statusLabel, TAG_LABEL } from './ranking.mjs';
import { fromPreset, DEFAULT_PRESET, fpg } from './scoring.mjs';
import { unpack, unpackInput } from './board-format.mjs';

export const SYNCED_DOCS = ['Tracked-Sources.md', 'Scoring-and-Rules.md'];
export const START = '<!-- fbb:start -->', END = '<!-- fbb:end -->';

export const norm = (s) => String(s ?? '').replace(/\r\n/g, '\n');
export const hash = (s) => createHash('sha256').update(norm(s)).digest('hex').slice(0, 16);

// Tracked-Sources.md -> [{ handle, label, tier }]: "## Tier N ..." headings,
// "- @handle" bullets. Later duplicates are ignored.
export function parseSourcesDoc(md) {
  const out = [], seen = new Set();
  let tier = null;
  for (const line of norm(md).split('\n')) {
    const h = /^#{2,3}\s+Tier\s+([123])\b/i.exec(line);
    if (h) { tier = Number(h[1]); continue; }
    if (/^#{1,3}\s/.test(line)) { tier = null; continue; }
    const b = /^\s*[-*]\s+@([A-Za-z0-9_]{1,15})\b/.exec(line);
    if (b && tier && !seen.has(b[1].toLowerCase())) { seen.add(b[1].toLowerCase()); out.push({ handle: b[1].toLowerCase(), label: b[1], tier }); }
  }
  return out;
}

// Two-way sync decision for one note. last = hash both sides had after the
// previous sync (null the first time).
//   'same' | 'push' (vault -> site) | 'pull' (site -> vault) | conflict
export function decide({ vault, site, last, vaultTime, siteTime }) {
  if (vault == null && site == null) return { action: 'same' };
  if (site == null) return { action: 'push' };
  if (vault == null) return { action: 'pull' };
  const v = hash(vault), s = hash(site);
  if (v === s) return { action: 'same' };
  const vChanged = v !== last, sChanged = s !== last;
  if (vChanged && !sChanged) return { action: 'push' };
  if (sChanged && !vChanged) return { action: 'pull' };
  // Both changed since the last sync: newest wins, the other is logged.
  return +new Date(vaultTime) >= +new Date(siteTime) ? { action: 'push', conflict: true } : { action: 'pull', conflict: true };
}

// Put a conflict note under "## Sync conflicts" in Build-Log.md.
export function logConflict(buildLog, { when, name, winner, loserBody }) {
  const entry = `- ${when}: ${name} changed in both places; the ${winner === 'vault' ? 'vault' : 'site'} version (newer) won. The other version:\n\n\`\`\`\`markdown\n${norm(loserBody).trim()}\n\`\`\`\`\n`;
  let s = norm(buildLog);
  if (!/^## Sync conflicts\s*$/m.test(s)) s = s.trimEnd() + '\n\n## Sync conflicts\n';
  s = s.replace(/^(## Sync conflicts\s*\n)(- \(none yet\)\n?)?/m, `$1${entry}`);
  return s;
}

// Replace (or append) the script-owned block in a note.
export function replaceBlock(text, block) {
  const s = norm(text), body = `${START}\n${block.trim()}\n${END}`;
  const i = s.indexOf(START), j = s.indexOf(END);
  if (i >= 0 && j > i) return s.slice(0, i) + body + s.slice(j + END.length);
  return s.trimEnd() + (s.trim() ? '\n\n' : '') + body + '\n';
}

// ---------- board -> notes ----------
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–');

// Rank the latest run (and the 24 h one) under the site default scoring.
export function rankBoard(B) {
  const prof = fromPreset(DEFAULT_PRESET);
  const team = new Map(B.teams.map(([id, tri]) => [id, tri]));
  const players = new Map(B.players.map(([id, name, teamId, pos]) => [id, { id, name, team: team.get(teamId) ?? 'FA', pos }]));
  const now = rankAll((B.inputs.now ?? []).map(unpackInput), prof);
  const then = B.inputs.d1 ? rankAll(B.inputs.d1.map(unpackInput), prof) : new Map();
  const inputs = new Map((B.inputs.now ?? []).map((r) => [r[0], unpackInput(r)]));
  const thenIn = new Map((B.inputs.d1 ?? []).map((r) => [r[0], unpackInput(r)]));
  return { prof, players, now, then, inputs, thenIn };
}

const fm = (type, date) => `---\ntype: ${type}\nproject: fantasy-basketball\ndate: ${date}\nsource: statline-sync\n---\n`;

export function snapshotNote(R, date, runAt) {
  const top = [...R.now.values()].filter((e) => e.rank && e.rank <= 50).sort((a, b) => a.rank - b.rank);
  const rows = top.map((e) => {
    const p = R.players.get(e.player_id), t = R.then.get(e.player_id);
    const d = t?.rank ? t.rank - e.rank : null;
    return `| ${e.rank} | ${p?.name ?? e.player_id} | ${p?.team ?? ''} | ${f1(e.value)} | ${f1(e.proj)} | ${d == null ? (R.then.size ? 'new' : '') : d > 0 ? `+${d}` : d < 0 ? `${d}` : '–'} | ${e.status?.status && e.status.status !== 'Healthy' ? statusLabel(e.status) : ''} |`;
  });
  return `${fm('snapshot', date)}# Top 50 · ${date}\n\n- Site default scoring (ESPN + bonuses); ranking run ${runAt}\n- Δ = places moved in 24 h\n\n| # | Player | Team | Value | Proj FP/G | Δ | Status |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`;
}

export function digestNote(R, date) {
  const movers = [];
  for (const e of R.now.values()) {
    const t = R.then.get(e.player_id);
    if (e.rank && t?.rank && Math.abs(t.rank - e.rank) >= 5 && Math.min(e.rank, t.rank) <= 200) movers.push({ e, d: t.rank - e.rank });
  }
  movers.sort((a, b) => Math.abs(b.d) - Math.abs(a.d) || a.e.rank - b.e.rank);
  const name = (id) => { const p = R.players.get(id); return p ? `${p.name} (${p.team})` : String(id); };
  const st = (i) => i?.status ?? { status: 'Healthy' };
  const changes = [];
  for (const [id, i] of R.inputs) {
    const a = st(R.thenIn.get(id)), b = st(i);
    if (R.thenIn.size && (a.status !== b.status || (a.return_date ?? null) !== (b.return_date ?? null))) changes.push(`- ${name(id)}: ${statusLabel(a)} → ${statusLabel(b)}`);
  }
  const tags = [...R.inputs.values()].filter((i) => i.tags?.length).map((i) => `- ${name(i.player_id)}: ${i.tags.map((t) => TAG_LABEL[t] ?? t).join(', ')}`);
  const up = movers.filter((m) => m.d > 0).slice(0, 15), down = movers.filter((m) => m.d < 0).slice(0, 15);
  const line = (m) => `- ${name(m.e.player_id)}: ${m.d > 0 ? '+' : ''}${m.d} to #${m.e.rank}`;
  return `${fm('digest', date)}# Digest · ${date}\n\n- Compared with the ranking 24 h earlier, site default scoring\n- Movers: 5+ places, within the top 200\n\n## Risers\n${up.map(line).join('\n') || '- none'}\n\n## Fallers\n${down.map(line).join('\n') || '- none'}\n\n## Status changes\n${R.thenIn.size ? changes.join('\n') || '- none' : '- no 24 h-old ranking yet'}\n\n## Active role tags\n${tags.join('\n') || '- none'}\n`;
}

// Block for Players/<Name>.md.
export function playerBlock(R, id, B, srcInfo) {
  const e = R.now.get(id), i = R.inputs.get(id), p = R.players.get(id);
  if (!e || !i) return `- ${p?.name ?? id}: not in the current rankings (inactive or no games)`;
  const t = R.then.get(id);
  const w = { ...i.w, L3: unpack(B.extra?.[id]?.L3), L7: unpack(B.extra?.[id]?.L7) };
  const win = ['L3', 'L5', 'L7', 'L14', 'Season'].filter((k) => w[k]?.gp).map((k) => `${k} ${f1(fpg(w[k], R.prof))}`).join(' · ');
  const src = srcInfo ? ` (${srcInfo[0]})` : '';
  return [
    `- Updated by StatLine sync · ${p.team} · ${p.pos ?? ''}`,
    `- Rank: ${e.rank ? `#${e.rank}` : 'not ranked (under 5 games or 15 MPG)'}${t?.rank && e.rank ? ` (${t.rank - e.rank >= 0 ? '+' : ''}${t.rank - e.rank} in 24 h)` : ''} · value ${f1(e.value)} · projected ${f1(e.proj)} FP/G`,
    `- Status: ${statusLabel(e.status)}${e.status?.status && e.status.status !== 'Healthy' ? src : ''}`,
    `- FP/G: ${win || 'no games yet'}`,
    `- Tags: ${i.tags?.length ? i.tags.map((x) => TAG_LABEL[x] ?? x).join(', ') : 'none'}`,
    `- Availability ${(e.avail * 100).toFixed(0)}% (${e.E.toFixed(1)} of ${e.G} games expected missed)`,
  ].join('\n');
}
