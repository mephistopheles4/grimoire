import { test } from 'node:test';
import { unlinkSync, writeFileSync } from 'node:fs';
import { assertFails, assertPasses, modFile, repo, tree } from './check-fixture.mjs';

const claims = 'docs/spec/voice-fixture/04-claims.md';
const citation = id => `voice-fixture C${id}`;

test('a defined claim passes, and deleting it breaks its tracked citation', () => {
  const dir = tree();
  const definitions = modFile(dir, claims, '**C7.** A behaviour somebody relies on.\r\n');
  modFile(dir, 'note.md', `First line.\r\nSee ${citation(7)}.\r\n`);
  repo(dir);
  assertPasses(dir);

  writeFileSync(definitions, '**C70.** A different claim.\n');
  assertFails(dir, /note\.md:2 cites voice-fixture C7\b[^\n]*\nNEXT: Cite a claim that exists in docs\/spec\/voice-fixture\/04-claims\.md, or drop the citation\./);
});

test('an undefined id fails even if it is mentioned in the claims document', () => {
  const dir = tree();
  modFile(dir, claims, '**C7.** See the heading below.\nText before **C8.**\n');
  modFile(dir, 'note', `See ${citation(7)} and ${citation(8)}.\n`);
  repo(dir);
  assertFails(dir, /note:1 cites voice-fixture C8\b[^\n]*\nNEXT: Cite a claim that exists in docs\/spec\/voice-fixture\/04-claims\.md, or drop the citation\./);
});

test('a part folder without a claims document has no valid citations', () => {
  const dir = tree();
  const definitions = modFile(dir, claims, '**C7.** A claim.\n');
  modFile(dir, 'docs/spec/voice-fixture/01-philosophy.md', '# Philosophy\n');
  modFile(dir, 'note.md', `See ${citation(7)}.\n`);
  repo(dir);
  unlinkSync(definitions);
  assertFails(dir, /note\.md:1 cites voice-fixture C7\b/);
});

test('prose without citations passes, and history, binary and untracked files are skipped', () => {
  const dir = tree();
  modFile(dir, claims, 'There are no claims yet.\n');
  modFile(dir, 'note.md', 'Voice-fixture and C7 are separate words.\nvoice-fixture is a part.\nC7 is an id.\nSee spec 0012.\n');
  modFile(dir, 'docs/logs/history.md', `See ${citation(7)}.\n`);
  modFile(dir, 'notes/history.changelog.md', `See ${citation(7)}.\n`);
  modFile(dir, 'binary.fixture', `\0See ${citation(7)}.\n`);
  repo(dir);
  modFile(dir, 'scratch.md', `See ${citation(7)}.\n`);
  assertPasses(dir);
});
