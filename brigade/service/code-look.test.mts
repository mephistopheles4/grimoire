// The code tools that look around in a project (docs/spec/brigade-service/03-modules.md,
// Code tools), through the service's pipe against the fake language
// servers. The claim numbers are spec 0025's, which Git keeps (docs/spec/README.md).

import { after, test as nodeTest } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadBrigadeDeps } from './deps.ts';
import { fakeGithub } from './fake-github.mts';
import { installFakes, plantTypescript, serversHere, type ServersHere } from './fake-language-server.mts';
import { openLanguageServers } from './language-servers.ts';
import { DEFAULTS, type Place } from './names.ts';
import { problemsOf } from './problems.ts';
import { startService } from './service.ts';
import { checkoutFiles, connect, GIT_BY_FILES, standIn } from './stand-in.mts';
import { typescriptOf, type Typescript } from './typescript.ts';
import type { Language } from './language-servers.ts';

const WINDOWS = process.platform === 'win32';
/** The language servers of one test. */
let fakes: ServersHere;
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbl-')));
let at: Place, home: string, repo: string, lead: Awaited<ReturnType<typeof connect>>, count = 0;

after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

/** A test with a service and a lead of its own. Its home folder holds the list of trusted folders, so the real one is not read. */
const test = (name: string, run: (t: TestContext) => Promise<void>) =>
  nodeTest(name, async t => {
    const before = process.env.CLAUDE_CONFIG_DIR;
    delete process.env.CLAUDE_CONFIG_DIR;
    const data = join(work, `data-${count++}`);
    at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-look-${process.pid}-${count}` : join(data, 's') };
    home = join(work, `home-${count}`);
    installFakes(join(data, 'tools'));
    repo = checkoutFiles(join(work, `repo-${count}`));
    fakes = serversHere();
    const service = await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', standIn()]]), home, processes: fakes.processes, worktrees: GIT_BY_FILES, runs: fakeGithub({}).runs });
    try {
      lead = await connect(at, { folder: repo });
      await lead.ask('initialize', { capabilities: {}, clientInfo: { name: 'claude-code' } });
      await run(t);
    } finally {
      await service!.close();
      if (before !== undefined) process.env.CLAUDE_CONFIG_DIR = before;
      await fakes.ended();
    }
  });

function write(files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
}

/** From here on the project's own TypeScript 7 answers. */
function useSeven() {
  plantTypescript(join(repo, 'node_modules'), '7.0.2', { ran: join(work, `ran-${count}`), scratch: work });
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [repo.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }));
}

const TS = {
  'tsconfig.json': '{}',
  'a.ts': ['export function total() { add(); add(); gone() } //doc Adds up.', 'function add() {}', 'export interface Shape {}', 'function lonely() {}', 'const value = 1', 'interface Nobody {}'].join('\n'),
  'lib/b.ts': ["import { total } from '../a'", 'function use() { total(); total() }', 'total()', 'class Square implements Shape {}'].join('\n'),
};
const PY = { 'pyproject.toml': '', 'a.py': 'def total(): add() //doc Adds up.\ndef add(): pass\ndef lonely(): pass', 'lib/b.py': 'from a import total\ndef use(): total()\ntotal()' };
const IN = 'in the project at the top of the worktree';
const NO_PYTHON = '\nNo Python interpreter is set in the settings, so packages outside the project may be unknown.';

const look = (kind: 'definition' | 'implementations' | 'callers' | 'calls' | 'about', file: string, line: number, symbol: string) => lead.call('code_symbol', { file, line, symbol, kind });

for (const version of ['6', '7']) {
  test(`claim 20: code_symbol answers each of its kinds for TypeScript ${version}`, async () => {
    write(TS);
    if (version === '7') useSeven();
    const ABOUT = `\`\`\`typescript\nfunction total\n\`\`\`\nAdds up.`;
    assert.equal(await look('definition', 'lib/b.ts', 3, 'total'), 'total has 1 definition in the worktree.\na.ts:1:17 export function total() { add(); add(); gone() } //doc Adds up.');
    assert.equal(await lead.call('code_symbol', { file: 'lib/b.ts', symbol: 'total', kind: 'definition' }), 'Found total on line 1.\ntotal has 1 definition in the worktree.\na.ts:1:17 export function total() { add(); add(); gone() } //doc Adds up.');
    assert.equal(await lead.call('code_symbol', { file: 'lib/b.ts', line: 4, symbol: 'total', kind: 'definition' }), 'total was not on line 4; used line 3.\ntotal has 1 definition in the worktree.\na.ts:1:17 export function total() { add(); add(); gone() } //doc Adds up.');
    assert.equal(await look('about', 'lib/b.ts', 3, 'total'), ABOUT);
    assert.equal(await look('implementations', 'a.ts', 3, 'Shape'), `Shape has 1 implementation ${IN}.\nlib/b.ts:4:7 class Square implements Shape {}`);
    const callers = `total has callers at 3 places ${IN}.\nlib/b.ts:2:18 in use: function use() { total(); total() }\nlib/b.ts:2:27 in use: function use() { total(); total() }\nlib/b.ts:3:1 in no function: total()`;
    assert.equal(await look('callers', 'a.ts', 1, 'total'), callers);
    // Asked at an import, TypeScript knows no function there.
    assert.equal(await look('callers', 'lib/b.ts', 1, 'total'), callers);
    assert.equal(await look('calls', 'a.ts', 1, 'total'), 'total calls 1 symbol in the worktree.\na.ts:2:10 function add() {}');
  });
}

test('claim 20: code_symbol answers for Python, and says that its server has no implementations', async () => {
  write(PY);
  assert.equal(await look('definition', 'lib/b.py', 3, 'total'), `total has 1 definition in the worktree.\na.py:1:5 def total(): add() //doc Adds up.${NO_PYTHON}`);
  assert.equal(await look('about', 'lib/b.py', 3, 'total'), `def total\n\nAdds up.${NO_PYTHON}`);
  assert.equal(await look('callers', 'lib/b.py', 1, 'total'), `total has callers at 2 places ${IN}.\nlib/b.py:2:12 in use: def use(): total()\nlib/b.py:3:1 in no function: total()${NO_PYTHON}`);
  assert.equal(await look('calls', 'a.py', 1, 'total'), `total calls 1 symbol in the worktree.\na.py:2:5 def add(): pass${NO_PYTHON}`);
  assert.equal(await look('implementations', 'a.py', 1, 'total'), 'The language server for Python has no answer for implementations.');
});

test('no result is an answer of its own, and so is a symbol that nothing can call', async () => {
  write(TS);
  for (const version of ['6', '7']) {
    if (version === '7') useSeven();
    assert.equal(await look('callers', 'a.ts', 4, 'lonely'), `lonely has no callers ${IN}.`);
    assert.equal(await look('calls', 'a.ts', 4, 'lonely'), 'lonely calls nothing in the worktree.');
    assert.equal(await look('definition', 'a.ts', 1, 'gone'), 'gone has no definitions in the worktree.');
    assert.equal(await look('implementations', 'a.ts', 6, 'Nobody'), `Nobody has no implementations ${IN}.`);
    assert.equal(await look('about', 'a.ts', 1, 'gone'), 'The language server says nothing about gone.');
    for (const kind of ['callers', 'calls'] as const) assert.equal(await look(kind, 'a.ts', 5, 'value'), 'The language server finds no function, class or method at this value. Where it is imported from a package, ask at a call of it.');
  }
});

test('a call is listed once, also when the function has a definition for each of its forms', async () => {
  write({ ...TS, 'over.ts': 'export function over(a: string): void\nexport function over(a: number): void\nexport function over(a: any) {}', 'lib/c.ts': "import { over } from '../over'\nover(1)" });
  assert.equal(await look('callers', 'lib/c.ts', 1, 'over'), `over has callers at 1 place ${IN}.\nlib/c.ts:2:1 in no function: over(1)`);
});

test('at most 200 places are listed, and the answer says what was not searched', async () => {
  write({ 'sub/tsconfig.json': '{}', 'sub/a.ts': ['function busy() {}', ...Array(300).fill('busy()')].join('\n') });
  const NOT = 'Files of the worktree outside that project were not searched.';
  const lines = (await look('callers', 'sub/a.ts', 1, 'busy')).split('\n');
  assert.deepEqual([lines[0], lines.length, ...lines.slice(-2)], ['busy has callers at 300 places in the project sub.', 203, '100 more are left out.', NOT]);
  assert.equal(await lead.call('code_find', { file: 'sub/a.ts', name: 'busy' }), `1 symbol matches busy in the project sub.\nsub/a.ts:1:10 function: function busy() {}\n${NOT}`);
});

test('a type and its documentation are cut at 4,000 characters', async () => {
  write({ ...TS, 'long.ts': `function long() {} //doc ${'x'.repeat(5000)}` });
  const answer = await look('about', 'long.ts', 1, 'long');
  const [, text, left] = /^([^]*)\n(\d+) more characters are left out\.$/.exec(answer)!;
  assert.deepEqual([text.length, Number(left)], [4000, '```typescript\nfunction long\n```\n'.length + 1000]);
});

test('a place outside the checkout is counted and not shown', async () => {
  const outside = join(work, `outside-${count}`);
  mkdirSync(outside);
  writeFileSync(join(outside, 'x.ts'), 'secret');
  const file = join(outside, 'x.ts');
  write({ 'tsconfig.json': '{}', 'a.ts': `export interface Shape {} //also ${file}\nfunction far() { away() } //from ${file}` });
  const LEFT = '\n1 is outside the worktree.';
  assert.equal(await look('definition', 'a.ts', 2, 'away'), `away has no definitions in the worktree.${LEFT}`);
  assert.equal(await look('implementations', 'a.ts', 1, 'Shape'), `Shape has no implementations ${IN}.${LEFT}`);
  assert.equal(await look('calls', 'a.ts', 2, 'far'), `far calls nothing in the worktree.${LEFT}`);
  assert.equal(await lead.call('code_find', { file: 'a.ts', name: 'Shape' }), `1 symbol matches Shape ${IN}.\na.ts:1:18 interface: export interface Shape {} //also ${file}\n1 more is outside the worktree.`);
});

for (const version of ['6', '7']) {
  test(`claim 21: code_find finds a symbol by a part of its name in the whole project, with TypeScript ${version}`, async () => {
    // The server's own search goes by the settings of the file that was opened last.
    write({ 'tsconfig.json': '{}', 'a.ts': 'const x = 1\n@on export class TotalBox {}', 'lib/tsconfig.json': '{}', 'lib/b.ts': 'function TotalSum() {}', 'many.ts': Array.from({ length: 300 }, (_, n) => `function lots${n}() {}`).join('\n') });
    if (version === '7') useSeven();
    const find = (name: string) => lead.call('code_find', { file: 'a.ts', name });
    assert.equal(await find('Total'), `2 symbols match Total ${IN}.\na.ts:2:18 class: @on export class TotalBox {}\nlib/b.ts:1:10 function: function TotalSum() {}`);
    assert.equal(await find('none'), `No symbol matches none ${IN}.`);
    const lines = (await find('lots')).split('\n');
    // Version 7 stops at 256, and does not say so.
    assert.deepEqual([lines[0], lines.length, lines.at(-1)], version === '7' ? [`256 or more symbols match lots ${IN}.`, 202, '56 or more are left out.'] : [`300 symbols match lots ${IN}.`, 202, '100 more are left out.']);
  });
}

test('claim 21: code_find finds a symbol in Python', async () => {
  write(PY);
  assert.equal(await lead.call('code_find', { file: 'lib/b.py', name: 'tot' }), `1 symbol matches tot ${IN}.\na.py:1:5 function: def total(): add() //doc Adds up.${NO_PYTHON}`);
});

test('a kind or a name that is none is refused', async () => {
  write(TS);
  const symbol = { file: 'a.ts', line: 1, symbol: 'total' };
  for (const args of [symbol, { ...symbol, kind: 'uses' }, { ...symbol, kind: 'toString' }, { file: 'a.ts', kind: 'callers' }, { ...symbol, kind: 'callers', name: 'x' }]) assert.match(await lead.call('code_symbol', args), /^Refused: input: /, JSON.stringify(args));
  for (const args of [{ file: 'a.ts' }, { file: 'a.ts', name: '' }, { file: 'a.ts', name: 1 }, { file: 'a.ts', name: 'x', line: 1 }]) assert.match(await lead.call('code_find', args), /^Refused: input: /, JSON.stringify(args));
});

test("claim 23: a file's problems are there as data, with their first and last places, and code_diagnostics prints the same ones", async () => {
  write({ ...PY, 'tsconfig.json': '{}', 'bad.ts': 'ok\nBAD WORSE BAD LONG HINT\nok', 'bad.py': 'ok\nBAD ok BAD LONG HINT\nok' });
  // The service has installed its runtime packages there already.
  const { jsonrpc } = await loadBrigadeDeps({ folder: at.folder });
  const servers = openLanguageServers({ tools: join(at.folder, 'tools'), settings: DEFAULTS, failed: () => {}, rpc: jsonrpc, processes: fakes.processes });
  try {
    const find = async (file: string, language: Language, own?: Typescript|undefined) => (await servers.use({ worktree: repo, root: repo, language, own }, join(repo, file), server => problemsOf(join(repo, file), language, server)) as { value: unknown }).value;
    const one = (from: number, length: number, code: string | number) => ({ start: { line: 2, column: from }, end: { line: 2, column: from + length }, severity: 'error', code, text: 'This is\nBAD.' });
    const long = (from: number, code: string | number) => ({ ...one(from, 0, code), end: { line: 3, column: 1 }, severity: 'warning' });
    const expected: Record<string, [unknown, ReturnType<typeof one>[]]> = {
      'bad.ts': [await find('bad.ts', 'typescript'), [one(1, 3, 1), one(5, 5, 1), one(11, 3, 1), long(15, 1)]],
      'bad.py': [await find('bad.py', 'python'), [one(1, 3, 'fake'), one(8, 3, 'fake'), long(12, 'fake')]],
    };
    const printed = async (file: string, problems: ReturnType<typeof one>[]) => assert.ok((await lead.call('code_diagnostics', { file })).startsWith([`${file} has ${problems.length} problems.`, ...problems.map(({ start, severity, code }) => `${file}:${start.line}:${start.column} ${severity}: This is BAD. (${code})`)].join('\n')), file);
    for (const [file, [found, problems]] of Object.entries(expected)) {
      assert.deepEqual(found, problems);
      await printed(file, problems);
    }
    useSeven();
    const seven = [one(1, 3, 7), one(11, 3, 7), long(15, 7)];
    assert.deepEqual(await find('bad.ts', 'typescript', typescriptOf(repo, repo)), seven);
    await printed('bad.ts', seven);
  } finally {
    servers.close();
  }
});
