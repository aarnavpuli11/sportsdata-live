import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseSourcesDoc, decide, hash, logConflict, replaceBlock, START, END } from '../lib/vault.mjs';

const SOURCES = `---\ntype: sources\n---\n# Tracked Sources\n\n## Precedence\n- Tier 3 fills gaps only\n\n## Tier 1 — National insiders\n- @ShamsCharania\n- @mcten\n\n## Tier 2 — Beat writers\n- @rodboone\n- @ShamsCharania\n\n## Tier 3 — Aggregators\n- @Underdog__NBA\n\n## Automatic feeds\n- ESPN public injuries + news\n- @NotASource in a feeds list\n`;

test('Tracked-Sources note -> source tiers', () => {
  assert.deepEqual(parseSourcesDoc(SOURCES), [
    { handle: 'shamscharania', label: 'ShamsCharania', tier: 1 },
    { handle: 'mcten', label: 'mcten', tier: 1 },
    { handle: 'rodboone', label: 'rodboone', tier: 2 },
    { handle: 'underdog__nba', label: 'Underdog__NBA', tier: 3 },
  ]);
});

test('the migration seed matches the vault note today', async () => {
  const mig = await readFile(new URL('../supabase/migrations/20261209000000_news.sql', import.meta.url), 'utf8');
  const seeded = [...mig.matchAll(/\('(\w+)', ([123])\)/g)].map(([, h, t]) => `${h}:${t}`).sort();
  const dir = process.env.STATLINE_VAULT;
  const vault = dir ? await readFile(`${dir}/01-Projects/Fantasy-Basketball/Tracked-Sources.md`, 'utf8').catch(() => null) : null;
  if (vault == null) return; // vault not on this machine (set STATLINE_VAULT to check it)
  assert.deepEqual(parseSourcesDoc(vault).map((s) => `${s.label}:${s.tier}`).sort(), seeded);
});

test('two-way decisions', () => {
  const a = 'A', b = 'B', t1 = '2026-12-06T10:00:00Z', t2 = '2026-12-06T11:00:00Z';
  assert.equal(decide({ vault: a, site: null }).action, 'push');
  assert.equal(decide({ vault: null, site: a }).action, 'pull');
  assert.equal(decide({ vault: a, site: 'A' }).action, 'same');
  assert.equal(decide({ vault: 'A\r\n', site: 'A\n' }).action, 'same');             // line endings don't count
  assert.deepEqual(decide({ vault: b, site: a, last: hash(a) }), { action: 'push' }); // only vault changed
  assert.deepEqual(decide({ vault: a, site: b, last: hash(a) }), { action: 'pull' }); // only site changed
  assert.deepEqual(decide({ vault: b, site: 'C', last: hash(a), vaultTime: t2, siteTime: t1 }), { action: 'push', conflict: true });
  assert.deepEqual(decide({ vault: b, site: 'C', last: hash(a), vaultTime: t1, siteTime: t2 }), { action: 'pull', conflict: true });
  assert.deepEqual(decide({ vault: b, site: 'C', last: null, vaultTime: t1, siteTime: t2 }), { action: 'pull', conflict: true });
});

test('conflicts are logged under Sync conflicts', () => {
  const log = '# Build Log\n\n## 2026-12-06\n- x\n\n## Sync conflicts\n- (none yet)\n';
  const out = logConflict(log, { when: 'Dec 6, 2026, 3:00 PM ET', name: 'Tracked-Sources.md', winner: 'vault', loserBody: '- @old' });
  assert.match(out, /## Sync conflicts\n- Dec 6, 2026, 3:00 PM ET: Tracked-Sources\.md changed in both places; the vault version \(newer\) won/);
  assert.ok(!out.includes('(none yet)') && out.includes('- @old'));
  const again = logConflict(out, { when: 'later', name: 'Scoring-and-Rules.md', winner: 'site', loserBody: 'y' });
  assert.ok(again.indexOf('- later:') < again.indexOf('- Dec 6'), 'newest first');
  assert.match(logConflict('# Log\n', { when: 'w', name: 'n', winner: 'site', loserBody: 'z' }), /## Sync conflicts\n- w:/);
});

test('player note blocks keep your own text', () => {
  const mine = '---\ntype: player\n---\n# Notes\nMy thoughts.\n';
  const one = replaceBlock(mine, '- Rank #3');
  assert.ok(one.startsWith(mine.trimEnd()) && one.includes(`${START}\n- Rank #3\n${END}`));
  const two = replaceBlock(one + '\nMore of my text.\n', '- Rank #1');
  assert.ok(two.includes('- Rank #1') && !two.includes('Rank #3') && two.includes('More of my text.') && two.includes('My thoughts.'));
});
