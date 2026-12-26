import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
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

// The fixture copies the service, whose comments cite its claims. So it gets the real claims document and a test
// that names each claim there, and each case adds claims with numbers of its own.
const brigade = 'docs/spec/brigade-service/04-claims.md';
const own = readFileSync(join(import.meta.dirname, '..', brigade), 'utf8');
const held = (line: string) => `import test from 'node:test';\n${line}\ntest('it holds', () => {});\n`;
const ours = (id: number) => `brigade-service C${id}`;
const brigadeTree = () => {
  const dir = tree();
  modFile(dir, 'own.test.mjs', held(Array.from(own.matchAll(/^\*\*C(\d+)\./gm), ([, id]) => `// Holds ${ours(Number(id))}.`).join('\n')));
  return dir;
};

test('a Brigade service claim needs a test that names it, in a Holds line or a title, unless it says that no test holds it', () => {
  const dir = brigadeTree();
  const definitions = modFile(dir, brigade, own + '\r\n**C9005.** A promise.\r\n\r\n**C9006.** Another.\r\n\r\n**C9007.** A third. No test holds it.\r\n');
  const five = modFile(dir, 'five.test.mjs', held(`// Holds ${ours(9006)}, ${ours(9005)}.`));
  repo(dir);
  assertPasses(dir);

  writeFileSync(five, held(`// Holds ${ours(9005)}.`).replace('it holds', `${ours(9006)}: it holds`));
  assertPasses(dir);

  writeFileSync(five, held(`// Holds ${ours(9005)}.\n// As ${ours(9006)} says.`));
  assertFails(dir, /brigade-service\/04-claims\.md: no test names C9006\.\nNEXT: Put "\/\/ Holds brigade-service [C]9006\."/);

  writeFileSync(definitions, own + '\n**C9005.** A promise.\n\n**C9006.** Another. No test holds it.\n');
  assertPasses(dir);
});

test('a Holds line counts only right above a test, so a claim fails once its test is gone', () => {
  const dir = brigadeTree();
  modFile(dir, brigade, own + '\n**C9005.** A promise.\n');
  const file = modFile(dir, 'five.test.ts', `import { test as nodeTest } from 'node:test';\n  // Holds ${ours(9005)}.\n  // A word on it.\n  nodeTest('it holds', () => {});\n`);
  repo(dir);
  assertPasses(dir);

  for (const left of [`// Holds ${ours(9005)}.\n`, `// Holds ${ours(9005)}.\nconst one = 1;\ntest('another', () => {});\n`, `// test('${ours(9005)}: it holds', () => {});\n`]) {
    writeFileSync(file, left);
    assertFails(dir, /no test names C9005\./);
  }
});

test('a claim over several lines ends where the next begins, and says at its end that no test holds it', () => {
  const dir = brigadeTree();
  modFile(dir, brigade, own + '\r\n**C9005.** A promise\r\nover two lines. No test holds it.\r\n**C9006.** Another. No test holds it. More of it.\r\n');
  repo(dir);
  const { stderr } = assertFails(dir, /04-claims\.md: no test names C9006\./);
  assert.doesNotMatch(stderr, /no test names C9005/);
});

test('only a test file names a claim, and another part keeps its links to tests', () => {
  const dir = brigadeTree();
  modFile(dir, brigade, own + '\n**C9005.** A promise.\n');
  modFile(dir, claims, `**C7.** ${'A long claim. '.repeat(90)}Test: [\`a.test.mjs\`](../../../a.test.mjs), "it holds".\n`);
  const note = modFile(dir, 'note.mjs', `// Holds ${ours(9005)}.\n`);
  modFile(dir, 'a.test.mjs', held(''));
  repo(dir);
  assertFails(dir, /no test names C9005\./);

  writeFileSync(note, '');
  writeFileSync(join(dir, 'a.test.mjs'), held(`// Holds ${ours(9005)}.`));
  assertPasses(dir);
});

test('a Brigade service claim of 800 characters passes and one of 801 fails, also over several lines', () => {
  const dir = brigadeTree();
  const claim = (length: number) => '\n' + `**C9005.** ${'word '.repeat(200)}`.slice(0, length - 1).replace(/ $/, 'x').replace(/^(.{300}\S*) /, '$1\n') + '.\n\nMore words that are no claim.\n';
  const definitions = modFile(dir, brigade, own + claim(800));
  modFile(dir, 'a.test.mjs', held(`// Holds ${ours(9005)}.`));
  repo(dir);
  assertPasses(dir);

  writeFileSync(definitions, own + claim(801));
  assertFails(dir, /brigade-service\/04-claims\.md: C9005 has 801 characters, over the 800 [^\n]*\nNEXT: Say only what someone relies on\./);
});

test('a link to a test in the Brigade service claims fails, and the line is named', () => {
  const dir = brigadeTree();
  modFile(dir, brigade, own + '\n**C9005.** A promise. Test: [`a.test.mjs`](../../../a.test.mjs).\n');
  modFile(dir, 'a.test.mjs', held(`// Holds ${ours(9005)}.`));
  repo(dir);
  assertFails(dir, new RegExp(`brigade-service/04-claims\\.md:${own.split('\n').length + 1} links to a test\\.\\nNEXT: Drop the link`));
});
