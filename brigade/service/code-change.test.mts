// The code tools that write files but for the rename
// (brigade-service C41 and C42), and the fixes that code_diagnostics lists, through the service's pipe against the fake
// language servers. The claim numbers are spec 0025's, which Git keeps (docs/spec/README.md).

import { after, test as nodeTest } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs, { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, lstatSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fakeGithub } from './fake-github.mts';
import { installFakes, plantTypescript, serversHere, type ServersHere } from './fake-language-server.mts';
import { DEFAULTS, type Place } from './names.ts';
import { startService } from './service.ts';
import { checkoutFiles, connect, GIT_BY_FILES, ofChat, standIn } from './stand-in.mts';
import { CODE_REFUSALS } from './words.ts';

const WINDOWS = process.platform === 'win32';
/** The language servers of one test. */
let fakes: ServersHere;
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbw-')));
let at: Place, home: string, repo: string, lead: Awaited<ReturnType<typeof connect>>, count = 0;

after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

/** A test with a service and a lead of its own. Its home folder holds the lists of trusted folders, so no real one is read. */
const test = (name: string, run: (t: TestContext) => Promise<void>) =>
  nodeTest(name, async t => {
    const before = Object.fromEntries(['CLAUDE_CONFIG_DIR', 'CODEX_HOME'].map(one => [one, process.env[one]]));
    for (const one of Object.keys(before)) delete process.env[one];
    const data = join(work, `data-${count++}`);
    at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-change-${process.pid}-${count}` : join(data, 's') };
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
      for (const [one, value] of Object.entries(before)) if (value !== undefined) process.env[one] = value;
      await fakes.ended();
    }
  });

function write(files: Record<string, string | Buffer>, folder = repo) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}
const read = (path: string) => readFileSync(join(repo, path), 'utf8');
/** Every file and folder of the checkout but git's, with the text of each file. */
const all = () => Object.fromEntries((readdirSync(repo, { recursive: true }) as string[]).filter(path => !/^(?:\.git|node_modules)(?:$|[\\/])/.test(path)).sort().map(path => [path, lstatSync(join(repo, path)).isFile() ? read(path) : null]));
const log = () => readFileSync(join(at.folder, 'tools', 'servers.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));

/** From here on the project's own TypeScript 7 answers. */
function useSeven() {
  plantTypescript(join(repo, 'node_modules'), '7.0.2', { ran: join(work, `ran-${count}`), scratch: work });
  trust(repo);
}
const trust = (folder: string) => write({ '.claude.json': JSON.stringify({ projects: { [folder.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }) }, home);

const list = (file: string) => lead.call('code_diagnostics', { file, fixes: true });
const fix = (title: string, place: { line?: number; column?: number; new_path?: string } = {}, file = 'a.ts') => lead.call('code_fix', { file, title, ...place });
const move = (file: string, new_path: string|number) => lead.call('code_move', { file, new_path });
const refused = (why: keyof typeof CODE_REFUSALS, more?: string) => `Refused: ${CODE_REFUSALS[why]}.${more ? ` ${more}` : ''}`;
const json = (value: any) => JSON.stringify(value);

/** Nothing of the checkout is changed by a call, whose answer is this one. */
async function changesNothing(call: () => unknown, answer: string, message?: string) {
  const before = all();
  assert.equal(await call(), answer, message);
  assert.deepEqual(all(), before, message);
}

for (const version of ['6', '7']) {
  test(`claims 24 and 25: code_diagnostics lists the fixes that code_fix then applies, with TypeScript ${version}`, async () => {
    const IMPORT = { title: 'Add import\n from "./b"', top: ["import { foo } from './b'\n", '\n'] };
    const problem = [IMPORT, { title: 'Repair', put: 'GOOD' }, { title: 'Add all', put: 'ALL', later: true }];
    const whole = [{ title: 'Organize Imports', top: ['// organized\n'] }, { title: 'Nothing to do' }];
    write({ 'tsconfig.json': '{}', 'a.ts': `ok\nBAD BAD //fix ${json(problem)}\nBAD\n//all ${json(whole)}\n`, 'b.ts': 'BAD', 'c.ts': 'ok' });
    if (version === '7') useSeven();
    const code = version === '7' ? 7 : 1;
    const titles = ['  fix: Add import from "./b"', '  fix: Repair', '  fix: Add all'];
    assert.equal(
      await list('a.ts'),
      ['a.ts has 3 problems.', `a.ts:2:1 error: This is BAD. (${code})`, ...titles, `a.ts:2:5 error: This is BAD. (${code})`, ...titles, `a.ts:3:1 error: This is BAD. (${code})`, 'For the whole file, with no line and column:', '  fix: Organize Imports'].join('\n'),
    );
    assert.equal(await list('b.ts'), `b.ts has 1 problem.\nb.ts:1:1 error: This is BAD. (${code})\nThe language server for TypeScript offers no fix here.`);
    assert.equal(await list('c.ts'), 'c.ts has no problems.\nThe language server for TypeScript offers no fix here.');
    assert.equal(await lead.call('code_diagnostics', { file: 'b.ts', fixes: false }), `b.ts has 1 problem.\nb.ts:1:1 error: This is BAD. (${code})`);

    assert.equal(await fix('Repair', { line: 2, column: 5 }), 'Applied Repair: 1 edit in 1 file.\na.ts: 1');
    assert.match(read('a.ts'), /^ok\nBAD GOOD \/\/fix /);
    assert.equal(await fix('Add all', { line: 2, column: 1 }), 'Applied Add all: 1 edit in 1 file.\na.ts: 1');
    assert.match(read('a.ts'), /^ok\nALL GOOD \/\/fix /);
    write({ 'a.ts': `ok\nBAD //fix ${json(problem)}\n//all ${json(whole)}\n` });
    assert.equal(await fix('Add import from "./b"', { line: 2, column: 1 }), 'Applied Add import from "./b": 2 edits in 1 file.\na.ts: 2');
    assert.match(read('a.ts'), /^import \{ foo \} from '\.\/b'\n\nok\nBAD /);
    assert.equal(await fix('Organize Imports'), 'Applied Organize Imports: 1 edit in 1 file.\na.ts: 1');
    assert.match(read('a.ts'), /^\/\/ organized\nimport /);
    // The server knows the file as it is now.
    assert.match(await list('a.ts'), /^a\.ts has 1 problem\.\na\.ts:5:1 /);
  });
}

test('claim 25: a title that is not offered at that place changes nothing and is answered with those that are', async () => {
  write({ 'tsconfig.json': '{}', 'a.ts': `BAD //fix ${json([{ title: 'One', put: 'x' }, { title: 'Two', put: 'y' }])}\nBAD\n//all ${json([{ title: 'Whole', top: ['x'] }])}`, 'pyproject.toml': '', 'a.py': 'BAD' });
  const here = { line: 1, column: 1 };
  for (const title of ['one', 'Whole', '']) await changesNothing(() => fix(title, here), refused('notOffered', 'It offers:\nOne\nTwo'), title);
  await changesNothing(() => fix('One'), refused('notOffered', 'It offers:\nWhole'));
  await changesNothing(() => fix('One', { line: 2, column: 1 }), refused('notOffered', 'The language server for TypeScript offers no fix here.'));
  await changesNothing(() => fix('One', { line: 1, column: 2 }), refused('noProblem'));
  await changesNothing(() => fix('One', here, 'a.py'), refused('notOffered', 'The language server for Python offers no fix here.'));
  assert.match(await list('a.py'), /^a\.py has 1 problem\.\na\.py:1:1 error: This is BAD\. \(fake\)\nThe language server for Python offers no fix here\./);
  for (const args of [{ title: 1 }, { title: 'One', line: 1 }, { title: 'One', column: 1 }, { title: 'One', line: 0, column: 1 }, {}]) assert.equal(await lead.call('code_fix', { file: 'a.ts', ...args }), refused('input'), json(args));
  assert.equal(await lead.call('code_diagnostics', { file: 'a.ts', fixes: 'yes' }), refused('input'));
});

test('two fixes at one place with one title are one when their edits are the same, and none when they differ', async () => {
  const fixes = [{ title: 'Same', top: ['x'] }, { title: 'Same', top: ['x'] }, { title: 'Differs', put: 'x' }, { title: 'Differs', put: 'y' }];
  // Two problems that start at one place, each with a fix of its own.
  const both = [{ title: 'Shared', top: ['z'] }, { title: 'First', put: 'v', only: 'This is\nBAD.' }, { title: 'Second', put: 'w', only: 'Also bad.' }];
  write({ 'tsconfig.json': '{}', 'a.ts': `BAD //fix ${json(fixes)}\nBAD //also-bad //fix ${json(both)}` });
  assert.equal(await list('a.ts'), ['a.ts has 3 problems.', 'a.ts:1:1 error: This is BAD. (1)', '  fix: Same', 'a.ts:2:1 error: This is BAD. (1)', 'a.ts:2:1 error: Also bad. (1)', '  fix: Shared', '  fix: First', '  fix: Second'].join('\n'));
  assert.equal(await fix('Differs', { line: 1, column: 1 }), refused('notOffered', 'It offers:\nSame'));
  assert.match(await fix('Second', { line: 2, column: 1 }), /^Applied Second/);
  assert.match(read('a.ts'), /\nw \/\/also-bad/);
});

test('claims 24 and 25: the fixes of the whole file are there right after it changed, and those of a problem only at its place', async () => {
  const text = `BAD //fix ${json([{ title: 'Repair', put: 'x' }])}\n//all ${json([{ title: 'Whole', top: ['!'] }])}`;
  write({ 'tsconfig.json': '{}', 'a.ts': text });
  assert.match(await list('a.ts'), /\n {2}fix: Repair\n/);
  write({ 'a.ts': `\n${text}` });
  assert.equal(await fix('Repair'), refused('notOffered', 'It offers:\nWhole'));
  write({ 'a.ts': `\n\n${text}` });
  assert.match(await fix('Whole'), /^Applied Whole/);
});

test('code_diagnostics with fixes stops at 200 lines and counts the problems that it leaves out', async () => {
  write({ 'tsconfig.json': '{}', 'a.ts': `BAD //fix ${json([{ title: 'Do', put: 'x' }])}\n`.repeat(130) });
  const lines = (await list('a.ts')).split('\n');
  assert.deepEqual([lines.length, lines[0], lines.at(-1)], [202, 'a.ts has 130 problems.', '30 more are left out.']);
});

test('claim 26: a fix that is a command is neither listed nor run, nor one that would make a file', async () => {
  const made = join(repo, 'made.ts');
  const fixes = [
    { title: 'Install all missing types packages', command: 'empty' },
    { title: 'Run it', command: 'alone' },
    { title: 'Never comes', top: ['x'], later: 'no' },
    { title: 'Move to a new file', top: ['x'], makes: made },
    { title: 'Repair', put: 'GOOD' },
  ];
  write({ 'tsconfig.json': '{}', 'a.ts': `BAD //fix ${json(fixes)}\n//all ${json(fixes.slice(0, 4))}` });
  const here = { line: 1, column: 1 };
  assert.equal(await list('a.ts'), 'a.ts has 1 problem.\na.ts:1:1 error: This is BAD. (1)\n  fix: Repair');
  for (const { title } of fixes.slice(0, 4)) await changesNothing(() => fix(title, here), refused('notOffered', 'It offers:\nRepair'), title);
  // This one comes with a command beside its edit.
  assert.match(await fix('Repair', here), /^Applied Repair/);
  assert.deepEqual(log().filter(line => line.command), []);
  assert.ok(!existsSync(made));
});

test("a fix keeps a file's byte-order mark and its line ends, and counts lines as its server does", async () => {
  const fixes = json([{ title: 'Add', top: ['one\ntwo\r\n', 'three\n'] }]);
  write({ 'tsconfig.json': '{}', 'a.ts': `\uFEFFok\r\nBAD //fix ${fixes}\r\n` });
  await fix('Add', { line: 2, column: 1 });
  assert.equal(read('a.ts'), `\uFEFFone\r\ntwo\r\nthree\r\nok\r\nBAD //fix ${fixes}\r\n`);
  // TypeScript 6 takes U+2028 for a line end, and the protocol does not.
  write({ 'b.ts': `'\u2028'\nBAD //fix ${json([{ title: 'Put', put: 'GOOD' }])}` });
  const before = read('b.ts');
  assert.match(await fix('Put', { line: 3, column: 1 }, 'b.ts'), /^Applied Put/);
  assert.equal(read('b.ts'), before.replace('BAD', 'GOOD'));
  write({ 'b.ts': before });
  useSeven();
  assert.match(await fix('Put', { line: 2, column: 1 }, 'b.ts'), /^Applied Put/);
  assert.equal(read('b.ts'), before.replace('BAD', 'GOOD'));
});

for (const version of ['6', '7']) {
  test(`claim 27: code_move moves a file and changes the imports that name it and its own, with TypeScript ${version}`, async () => {
    const files = { 'tsconfig.json': '{}', 'a.ts': "import { b } from './lib/b'\nimport { c } from './lib/c'\n", 'lib/b.ts': "import { c } from './c'\nexport const b = 1\n", 'lib/c.ts': 'export const c = 1\n' };
    write(files);
    if (version === '7') useSeven();
    assert.equal(await move('lib/b.ts', 'new/deep/d.ts'), 'Moved lib/b.ts to new/deep/d.ts. Imports changed: 2 edits in 2 files, in the project at the top of the worktree.\na.ts: 1\nnew/deep/d.ts: 1');
    const moved = files['lib/b.ts'].replace('./', ['..', '..', 'lib', ''].join('/'));
    assert.deepEqual([read('a.ts'), read('new/deep/d.ts'), read('lib/c.ts')], ["import { b } from './new/deep/d'\nimport { c } from './lib/c'\n", moved, files['lib/c.ts']]);
    assert.ok(!existsSync(join(repo, 'lib/b.ts')));
    // The server knows where it is now.
    assert.match(await lead.call('code_find', { file: 'a.ts', name: 'b' }), /\nnew\/deep\/d\.ts:2:14 [^\n]*$/);
    assert.equal(await move(join(repo, 'new', 'deep', 'd.ts'), join(repo, 'new', 'e.mts')), `Moved new/deep/d.ts to new/e.mts. Imports changed: 2 edits in 2 files, in the project at the top of the worktree.\na.ts: 1\nnew/e.mts: 1`);
    write({ 'alone.ts': 'export {}' });
    assert.equal(await move('alone.ts', 'lib/alone.ts'), 'Moved alone.ts to lib/alone.ts. No import had to change, in the project at the top of the worktree.');
    // A change of capital letters alone, on a disk that takes the two for one file too. The server of before would keep the old ones.
    // Each server writes one line with its `cwd` as it starts, before it answers. Count those, not pids: Windows hands an ended
    // server's pid to the next one, so distinct pids came out one short there (GRIM-282).
    const servers = () => log().filter(line => 'cwd' in line).length;
    const before = servers();
    assert.match(await move('lib/c.ts', 'lib/C.ts'), /^Moved lib\/c\.ts to lib\/C\.ts\./);
    assert.deepEqual(readdirSync(join(repo, 'lib')).sort(), ['C.ts', 'alone.ts']);
    assert.match(read('a.ts'), /from '\.\/lib\/C'/);
    // A move has a server of its own, and the next call another one.
    const soFar = servers();
    assert.equal(soFar, before + 1);
    assert.match(await lead.call('code_find', { file: 'a.ts', name: 'c' }), /\nlib\/C\.ts:1:14 [^\n]*$/);
    assert.equal(servers(), soFar + 1);
  });
}

test('claim 27: TypeScript 7 changes an import at its place also after its file has changed, and in a second move', async () => {
  write({ 'tsconfig.json': '{}', 'a.ts': 'export const a = 1\n', 'use.ts': "import { a } from './a'\n" });
  useSeven();
  await lead.call('code_find', { file: 'a.ts', name: 'a' });
  write({ 'use.ts': `// a new line\n${read('use.ts')}` });
  assert.match(await move('a.ts', 'lib/b.ts'), /^Moved/);
  assert.equal(read('use.ts'), "// a new line\nimport { a } from './lib/b'\n");
  assert.match(await move('lib/b.ts', 'c.ts'), /^Moved/);
  assert.equal(read('use.ts'), "// a new line\nimport { a } from './c'\n");
});

test('claim 27: in Python nothing is moved, and the answer says why', async () => {
  write({ 'pyproject.toml': '', 'a.py': 'foo = 1', 'b.py': 'from a import foo' });
  await changesNothing(() => move('a.py', 'lib/a.py'), refused('noMove'));
});

test('claim 28: a move goes to no place that is taken, of another language or project, outside the checkout, or where the code tools do not look', async () => {
  const outside = join(work, `outside-${count}`);
  mkdirSync(outside);
  write({
    'tsconfig.json': '{}', 'a.ts': 'x', 'b.ts': 'y', 'folder.ts/x': '', 'sub/package.json': '{}', 'sub/x.ts': '', 'other/.git': 'gitdir: elsewhere', 'other/x.ts': '', 'venv/pyvenv.cfg': '', 'node_modules/p/x.ts': '', 'file': '',
  });
  symlinkSync(outside, join(repo, 'out'), 'junction');
  symlinkSync(join(work, 'nowhere'), join(repo, 'dangling'), 'junction');
  const taken = ['b.ts', 'a.ts', 'folder.ts'];
  for (const path of taken) await changesNothing(() => move('a.ts', path), refused('taken'), path);
  const bad = ['a.py', 'a.txt', 'a', 'lib', '', '..', '../a.ts', join(outside, 'a.ts'), 'out/a.ts', 'out/new/a.ts', 'dangling/a.ts', 'other/a.ts', 'other/new/a.ts', 'sub/a.ts', 'sub/new/a.ts', 'venv/a.ts', 'node_modules/a.ts', 'node_modules/p/a.ts', 'lib/node_modules/a.ts', '.hidden/a.ts', 'lib/.x/y/a.ts', '__pycache__/a.ts', '//host/share/a.ts', 'a\0.ts'];
  if (WINDOWS) bad.push('b.ts:c.ts', 'lib./a.ts', 'lib /a.ts', 'node_modules./a.ts', '\\\\host\\share\\a.ts', '\\\\?\\UNC\\host\\share\\a.ts', '\\\\.\\pipe\\a.ts');
  for (const path of bad) await changesNothing(() => move('a.ts', path), refused('newPath'), path);
  assert.deepEqual(readdirSync(outside), []);
  await changesNothing(() => move('a.ts', 1), refused('input'));
  // A folder that an app can keep from its chat, with a project of its own in it.
  write({ '.codex/package.json': '{}', '.codex/hook.ts': `BAD //fix ${json([{ title: 'Do', put: 'x' }])}`, 'node_modules/p/package.json': '{}' });
  for (const file of ['.codex/hook.ts', 'node_modules/p/x.ts']) {
    await changesNothing(() => move(file, 'sub/hook.ts'), refused('leftOut'), file);
    await changesNothing(() => move(file, join(dirname(file), 'y.ts')), refused('leftOut'), file);
    await changesNothing(() => fix('Do', { line: 1, column: 1 }, file), refused('leftOut'), file);
  }
  assert.match(await list('.codex/hook.ts'), /\n {2}fix: Do/);
  // One that is in another project and goes to this one.
  await changesNothing(() => move('sub/x.ts', 'x.ts'), refused('newPath'));
});

/** Each way to have the language server ask for an edit of other files, with what the call answers. */
const BY: Record<string, (target: string, meanwhile: object) => Promise<() => Promise<string>>> = {
  fix: async (target, meanwhile) => {
    write({ 'a.ts': `BAD //fix ${json([{ title: 'Do', put: 'x', at: { [target]: '!' } }])}\n//meanwhile ${json(meanwhile)}` });
    return () => fix('Do', { line: 1, column: 1 });
  },
  move: async (target, meanwhile) => {
    write({ 'a.ts': `x\n//edit ${target}\n//meanwhile ${json(meanwhile)}`, 'use.ts': "import { x } from './a'\n" });
    return () => move('a.ts', 'new/a.ts');
  },
};

for (const [what, by] of Object.entries(BY)) {
  // Holds brigade-service C42.
  test(`claim 28: a ${what} changes nothing when one file is outside, linked, changed meanwhile, or one that the server was never given`, async () => {
    const outside = join(work, `outside-${count}`);
    write({ 'x.ts': 'foo', 'hard.ts': 'foo' }, outside);
    write({ 'tsconfig.json': '{}', 'real/y.ts': 'foo', 'other/.git': 'gitdir: elsewhere', 'other/z.ts': 'foo', 'node_modules/p/i.ts': 'foo', 'big.ts': `foo${' '.repeat(1024 * 1024)}`, 'ok.ts': 'foo', 'latin.ts': Buffer.from([0x66, 0xe9]) });
    symlinkSync(outside, join(repo, 'out'), 'junction');
    symlinkSync(join(repo, 'real'), join(repo, 'in'), 'junction');
    linkSync(join(outside, 'hard.ts'), join(repo, 'hard.ts'));
    const path = (name: string) => join(repo, name);
    for (const target of [join(outside, 'x.ts'), ...['out/x.ts', 'in/y.ts', 'hard.ts', 'other/z.ts', 'missing.ts'].map(path), 'file://host/share/x.ts']) await changesNothing(await by(target, {}), refused('outside'), target);
    for (const name of ['node_modules/p/i.ts', 'big.ts', 'tsconfig.json']) await changesNothing(await by(path(name), {}), refused('notGiven', `It is ${name}.`), name);
    await changesNothing(await by(path('latin.ts'), {}), refused('unfit'));

    // Another program writes a file while the server answers. The next call knows its new text.
    let call = await by(path('ok.ts'), { [path('ok.ts')]: 'bar' });
    const asked = read('a.ts');
    assert.equal(await call(), refused('stale'));
    assert.deepEqual([read('a.ts'), read('ok.ts'), existsSync(path('new'))], [asked, 'bar', false]);
    // Here the caller's own file.
    call = await by(path('ok.ts'), { [path('a.ts')]: 'mine' });
    assert.equal(await call(), refused('stale'));
    assert.deepEqual([read('a.ts'), read('ok.ts'), existsSync(path('new'))], ['mine', 'bar', false]);

    call = await by(path('ok.ts'), {});
    assert.match(await call(), what === 'fix' ? /^Applied Do: 2 edits in 2 files\.\na\.ts: 1\nok\.ts: 1\n/ : /^Moved a\.ts to new\/a\.ts\. Imports changed: 2 edits in 2 files/);
    assert.equal(read('ok.ts'), '!bar');
    for (const name of ['x.ts', 'hard.ts']) assert.equal(readFileSync(join(outside, name), 'utf8'), 'foo');
    assert.equal(read('real/y.ts'), 'foo');
  });

  // Holds brigade-service C42.
  test(`claim 28: when a step of a ${what} fails, every file is as it was`, async () => {
    write({ 'tsconfig.json': '{}', 'ok.ts': 'foo' });
    const call = await by(join(repo, 'ok.ts'), {});
    const steps = { writeSync: 2, ftruncateSync: 2, ...(what === 'move' ? { openSync: 1, unlinkSync: 1 } : {}) };
    for (const [name, steady] of Object.entries(steps)) await failing(name as Parameters<typeof failing>[0], steady, () => changesNothing(call, refused('unwritten'), name));
    assert.doesNotMatch(await call(), /^Refused/);
  });
}

/** Makes the service's own call of a file function fail once, after `steady` of them on files that a tool writes. */
async function failing(name: 'openSync' | 'unlinkSync' | 'linkSync' | 'renameSync' | 'writeSync' | 'ftruncateSync', steady: number, run: () => Promise<void>) {
  const own: any = fs[name];
  let left = steady;
  let hasFailed = false;
  (fs as any)[name] = (...args: any[]) => {
    const isWrite = name === 'openSync' ? args[1] === 'wx' && String(args[0]).startsWith(repo) : name === 'unlinkSync' ? String(args[0]).startsWith(repo) : /edits\.ts/.test(new Error().stack!);
    if (isWrite && !hasFailed && --left <= 0) {
      hasFailed = true;
      throw Object.assign(new Error('No space.'), { code: 'ENOSPC' });
    }
    return own(...args);
  };
  syncBuiltinESMExports();
  try {
    await run();
  } finally {
    (fs as any)[name] = own;
    syncBuiltinESMExports();
  }
  assert.ok(hasFailed, name);
}

test('claim 28: a file that appears at the new path meanwhile is not replaced', async () => {
  const there = join(repo, 'b.ts');
  write({ 'tsconfig.json': '{}', 'a.ts': `x //meanwhile ${json({ [there]: 'theirs' })}`, 'use.ts': "import { x } from './a'\n" });
  const before = all();
  assert.equal(await move('a.ts', 'b.ts'), refused('taken'));
  assert.deepEqual(all(), { ...before, 'b.ts': 'theirs' });
});

test('claim 28: a file that is another one once it is open changes nothing, a new one included', async () => {
  const outside = join(work, `outside-${count}`);
  write({ 'ok.ts': 'theirs' }, outside);
  // Between the look at a path and its opening, the folder becomes a link to one outside.
  const swapBack = () => {
    rmSync(join(repo, 'lib'));
    fs.renameSync(join(repo, 'was'), join(repo, 'lib'));
  };
  const swapped = async (flag: string, isBack: boolean, call: () => unknown) => {
    const own = fs.openSync;
    let isSwapped = false;
    fs.openSync = (...args) => {
      if (args[1] === flag && dirname(String(args[0])) === join(repo, 'lib') && !isSwapped) {
        isSwapped = true;
        fs.renameSync(join(repo, 'lib'), join(repo, 'was'));
        symlinkSync(outside, join(repo, 'lib'), 'junction');
        const file = own(...args);
        // Then the path is right again, and what is open is the file outside.
        if (isBack) swapBack();
        return file;
      }
      return own(...args);
    };
    syncBuiltinESMExports();
    try {
      assert.equal(await call(), refused('outside'));
    } finally {
      fs.openSync = own;
      syncBuiltinESMExports();
    }
    assert.ok(isSwapped);
    if (!isBack) swapBack();
    assert.deepEqual(readdirSync(outside), ['ok.ts']);
    assert.equal(readFileSync(join(outside, 'ok.ts'), 'utf8'), 'theirs');
  };
  write({ 'tsconfig.json': '{}', 'lib/ok.ts': 'theirs', 'a.ts': `BAD //fix ${json([{ title: 'Do', put: 'x', at: { [join(repo, 'lib', 'ok.ts')]: '!' } }])}` });
  const before = all();
  for (const isBack of [true, false]) {
    await swapped('r+', isBack, () => fix('Do', { line: 1, column: 1 }));
    assert.deepEqual(all(), before);
  }
  await swapped('wx', false, () => move('a.ts', 'lib/new.ts'));
  assert.deepEqual(all(), before);
});

test('after a write the server gets the new text, also when the size and the time of the file are as before', async () => {
  const path = join(repo, 'a.ts');
  write({ 'tsconfig.json': '{}', 'a.ts': `BAD //fix ${json([{ title: 'Do', put: 'YES' }])}` });
  const time = new Date(Date.now() - 60_000);
  utimesSync(path, time, time);
  assert.match(await fix('Do', { line: 1, column: 1 }), /^Applied/);
  utimesSync(path, time, time);
  assert.equal(await lead.call('code_diagnostics', { file: 'a.ts' }), 'a.ts has no problems.');
});

test('one answer may name one file twice, in two spellings of its address', async () => {
  const href = pathToFileURL(join(repo, 'a.ts')).href;
  const other = WINDOWS ? href.replace(/^file:\/\/\/(\w):/, (_, letter) => `file:///${letter.toLowerCase()}%3A`) : href.replace('a.ts', '%61.ts');
  write({ 'tsconfig.json': '{}', 'a.ts': `ok BAD //fix ${json([{ title: 'Do', put: 'x', at: { [other]: '!' } }])}` });
  assert.equal(await fix('Do', { line: 1, column: 4 }), 'Applied Do: 2 edits in 1 file.\na.ts: 2');
  assert.match(read('a.ts'), /^!ok x /);
});

// Holds brigade-service C41.
test("claims 2, 3 and 8 for a fix and a move: outside the caller's own worktree they need an entry of the caller's own app", async () => {
  const other = checkoutFiles(join(work, `other-${count}`));
  const FILES = { 'tsconfig.json': '{}', 'a.ts': `BAD //fix ${json([{ title: 'Do', put: 'x' }])}` };
  write(FILES, other);
  const codex = await connect(at, { folder: repo });
  await codex.ask('initialize', { capabilities: {}, clientInfo: { name: 'codex-mcp-client' } });
  const chat = ofChat('0a1b2c3d-0000-4000-8000-00000000000a');
  const file = join(other, 'a.ts');
  const calls = { code_fix: { file, title: 'Do', line: 1, column: 1 }, code_move: { file, new_path: join(other, 'b.ts') } };
  const untrusted = refused('untrusted', `The checkout's top is ${other}.`);
  for (const [tool, args] of Object.entries(calls)) for (const [who, params] of [[lead, {}], [codex, chat]] satisfies [typeof lead, object][]) assert.equal(await who.call(tool, args, params), untrusted, tool);
  // Looking needs no entry, and the list of another app does not count.
  assert.match(await codex.call('code_diagnostics', { file, fixes: true }, chat), /\n {2}fix: Do$/);
  trust(other);
  for (const [tool, args] of Object.entries(calls)) assert.equal(await codex.call(tool, args, chat), untrusted, tool);
  assert.equal(readFileSync(file, 'utf8'), FILES['a.ts']);
  for (const [tool, args] of Object.entries(calls)) assert.match(await lead.call(tool, args), /^Paths are from the top of the worktree [^\n]+\n(?:Applied Do: 1 edit|Moved a\.ts to b\.ts\. )/, tool);
  assert.equal(await codex.call('code_move', { file: join(other, 'b.ts'), new_path: 'c.ts' }, chat), untrusted);
  write({ '.codex/config.toml': `[projects.'${other}']\ntrust_level = "trusted"\n` }, home);
  assert.equal(await codex.call('code_move', { file: join(other, 'b.ts'), new_path: 'c.ts' }, chat), refused('newPath'));
  assert.match(await codex.call('code_move', { file: join(other, 'b.ts'), new_path: join(other, 'c.ts') }, chat), /Moved b\.ts to c\.ts\. /);
});

// Holds brigade-service C39.
test('claim 34: a chat whose client names its folders moves a file by short paths, the new one from the folder that holds the file', async () => {
  const other = checkoutFiles(join(work, `other-${count}`));
  write({ 'tsconfig.json': '{}', 'a.ts': 'export const a = 1\n' }, other);
  write({ '.gemini/antigravity-cli/settings.json': json({ trustedWorkspaces: [other] }) }, home);
  const agy = await connect(at, { folder: work }, { roots: [pathToFileURL(work).href, pathToFileURL(other).href] });
  await agy.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} }, roots: {} }, clientInfo: { name: 'antigravity' } });
  assert.equal(await agy.call('code_move', { file: 'a.ts', new_path: join('..', 'b.ts') }), refused('newPath'));
  assert.match(await agy.call('code_move', { file: 'a.ts', new_path: 'lib/b.ts' }), /Moved a\.ts to lib\/b\.ts\. /);
  assert.ok(existsSync(join(other, 'lib', 'b.ts')));
  // A full file of that folder takes a short new path from it too.
  assert.match(await agy.call('code_move', { file: join(other, 'lib', 'b.ts'), new_path: 'c.ts' }), /Moved lib\/b\.ts to c\.ts\. /);
});
