import { test } from 'node:test';
import { mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertFails, assertPasses, modFile, repo, tree } from './check-fixture.mts';

const claims = 'docs/spec/voice-fixture/04-claims.md';
const citation = (id: string | number) => `voice-fixture C${id}`;
const nextStep = /NEXT:[^\n]*docs\/spec\/voice-fixture\/04-claims\.md[^\n]*(?:drop|remove)/i;

test('a defined claim passes, and deleting it breaks its tracked citation', () => {
  const dir = tree();
  const definitions = modFile(dir, claims, '**C7.** A behaviour somebody relies on.\r\n');
  modFile(dir, 'note.md', `First line.\r\nSee ${citation(7)}.\r\n`);
  repo(dir);
  assertPasses(dir);

  writeFileSync(definitions, '**C70.** A different claim.\n');
  assertFails(dir, new RegExp(`note\\.md:2 cites voice-fixture C7\\b[^\\n]*\\n${nextStep.source}`, 'i'));
});

test('an undefined id fails even if it is mentioned in the claims document or defined in another part', () => {
  const dir = tree();
  modFile(dir, claims, '**C7.** See the heading below.\nText before **C8.**\n');
  modFile(dir, 'docs/spec/other-fixture/04-claims.md', '**C8.** A claim in another part.\n');
  modFile(dir, 'note', `See ${citation(7)} and ${citation(8)}.\n`);
  repo(dir);
  assertFails(dir, new RegExp(`note:1 cites voice-fixture C8\\b[^\\n]*\\n${nextStep.source}`, 'i'));
});

test('a part without a tracked claims document has no valid citations, even if its directory is removed or a scratch file exists', () => {
  const dir = tree();
  modFile(dir, 'docs/spec/README.md', '# Specs\n\n## Parts\n\n- `voice-fixture/` — not yet written.\n- `scratch-claims/` — not yet written.\n');
  const definitions = modFile(dir, claims, '**C7.** A claim.\n');
  const note = modFile(dir, 'note.md', `See ${citation(7)}.\n`);
  repo(dir);
  unlinkSync(definitions);
  rmSync(join(dir, 'docs/spec/voice-fixture'), { recursive: true });
  assertFails(dir, new RegExp(`note\\.md:1 cites voice-fixture C7\\b[^\\n]*\\n${nextStep.source}`, 'i'));

  writeFileSync(note, 'See scratch-claims C9.\n');
  modFile(dir, 'docs/spec/scratch-claims/04-claims.md', '**C9.** A scratch claim.\n');
  assertFails(dir, /note\.md:1 cites scratch-claims C9\b[^\n]*\nNEXT:[^\n]*docs\/spec\/scratch-claims\/04-claims\.md[^\n]*(?:drop|remove)/i);
});

test('prose and code-only edits without citations pass, and history, binary and untracked files are skipped', () => {
  const dir = tree();
  modFile(dir, claims, 'There are no claims yet.\n');
  const source = modFile(dir, 'src/feature.mjs', 'export const ready = true;\n');
  modFile(dir, 'note.md', 'Voice-fixture and C7 are separate words.\nvoice-fixture is a part.\nC7 is an id.\nSee incantation C23.\nSee scratch-part C1.\n');
  modFile(dir, 'docs/logs/history.md', `See ${citation(7)}.\n`);
  modFile(dir, 'notes/history.changelog.md', `See ${citation(7)}.\n`);
  modFile(dir, 'binary.fixture', `\0See ${citation(7)}.\n`);
  repo(dir);
  writeFileSync(source, 'export const ready = false;\n');
  mkdirSync(join(dir, 'docs/spec/scratch-part'), { recursive: true });
  modFile(dir, 'scratch.md', `See ${citation(7)}.\n`);
  assertPasses(dir);
});

test('a claim number defined twice in one part fails and names each line; the same number in two parts, and a number only mentioned, pass', () => {
  const dir = tree();
  const definitions = modFile(dir, claims, '**C7.** The first claim.\r\n\r\n**C8.** Another, kept apart from **C7.**\r\n');
  modFile(dir, 'docs/spec/other-fixture/04-claims.md', '**C7.** A claim in another part.\n');
  repo(dir);
  assertPasses(dir);

  writeFileSync(definitions, '**C7.** The first claim.\r\n\r\n**C8.** Another.\r\n\r\n**C7.** A second claim.\r\n\r\n**C7.** A third.\r\n');
  assertFails(dir, /voice-fixture\/04-claims\.md defines C7 more than once, on lines 1, 5 and 7\.\nNEXT: [^\n]*highest number is C8\b/);
});

test('a spec link to a line of a file fails, and the same link without the line passes', () => {
  const dir = tree();
  const text = (link: string) => `# Claims\r\n\r\n**C7.** A claim. Test: [\`a.test.mjs\`](../../../${link}), "it holds".\r\n`;
  modFile(dir, claims, text('a.test.mjs'));
  const patterns = modFile(dir, 'docs/spec/voice-fixture/02-design-patterns.md', text('a.test.mjs').replace('**C7.** ', ''));
  modFile(dir, 'a.test.mjs', 'export const ready = true;\n');
  modFile(dir, 'note.md', 'Outside the specs, [a line](a.test.mjs#L1) is no concern of this rule.\n');
  repo(dir);
  assertPasses(dir);

  writeFileSync(patterns, text('a.test.mjs#L12').replace('**C7.** ', ''));
  assertFails(dir, /voice-fixture\/02-design-patterns\.md:3 links to a line of a file\.\nNEXT: Drop the #L/);
});
