// What keeps a language server's file calls on this machine
// (brigade-service C40), in a process of its own. The claim numbers are spec 0025's, which Git keeps (docs/spec/README.md). A module loaded before the service's own notes each
// path that is not local and still gets through, and stops it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isLocal, isNetwork, onLocalFiles } from './local-files.ts';

declare global {
  /** The calls that were given a path which is not local. */
  var reached: string[];
}

const WINDOWS = process.platform === 'win32';

/** Node's own file calls, each with a note of the paths it is given that are not local. */
function record(fs: any, sync: () => void) {
  globalThis.reached = [];
  const note = (name: string, args: any[]) => {
    const texts = args.slice(0, /(?:rename|link|symlink|copyFile|cp)(?:Sync)?$/.test(name) ? 2 : 1).map((value: any) => (value instanceof URL ? value.href : Buffer.isBuffer(value) ? value.toString() : value));
    if (!texts.some((value: any) => typeof value === 'string' && value.includes('other-machine'))) return;
    globalThis.reached.push(name);
    throw new Error('It got through.');
  };
  const wrap = (name: string, call: Function) =>
    new Proxy(call, {
      apply: (target, self, args) => (note(name, args), Reflect.apply(target, self, args)),
      construct: (target, args, as) => (note(name, args), Reflect.construct(target, args, as)),
    });
  for (const [where, object] of [['promises.', fs.promises], ['', fs]] as [string, Record<string, any>][]) {
    for (const [name, call] of Object.entries<any>(object)) {
      if (typeof call !== 'function' || name === 'Utf8Stream') continue;
      if (call.native) call.native = wrap(`${where}${name}.native`, call.native);
      object[name] = wrap(where + name, call);
    }
  }
  sync();
}

/** Makes each file call there is, with the path in each of its forms, and says what got through and what local files still give. */
async function makeCalls(fs: any, named: any, { execFileSync, Worker, join }: any, folder: string, forms: unknown[]) {
  const own = join(folder, 'own.txt');
  const [path] = forms;
  const settled: any[] = [];
  const tried = new Set();
  const make = (name: string, call: Function, args: any[]) => {
    tried.add(name);
    try {
      const given = name.endsWith('Stream') && /^[A-Z]/.test(name) ? Reflect.construct(call, name === 'Utf8Stream' ? [{ dest: args[0] }] : args.slice(0, 1)) : Reflect.apply(call, fs, args);
      if (typeof given?.then === 'function') settled.push(given.catch(() => {}));
      given?.on?.('error', () => {});
    } catch {
      // It failed, as it should.
    }
  };
  const done = () => {};
  for (const form of forms) {
    for (const [where, object] of [['promises.', fs.promises], ['', fs]] as [string, Record<string, any>][]) {
      for (const [name, call] of Object.entries<any>(object)) {
        if (typeof call !== 'function') continue;
        // With a callback for its options, a promise of one never settles.
        if (!where) make(name, call, [form, done, done]);
        make(where + name, call, [form, 'r', ...(where ? [] : [done])]);
        if (call.native) make(`${where}${name}.native`, call.native, [form, done]);
        if (/^(?:rename|link|symlink|copyFile|cp)(?:Sync)?$/.test(name)) make(where + name, call, [own, form, ...(where ? [] : [done])]);
      }
    }
  }
  await Promise.all(settled);

  // As for a file that is not there.
  const nothing = [named.existsSync(path), named.statSync(path, { throwIfNoEntry: false }) ?? null];
  try {
    named.readFileSync(path);
  } catch (problem) {
    nothing.push((problem as NodeJS.ErrnoException).code);
  }
  // The text that is written looks like a path that is not local.
  fs.writeFileSync(own, path);
  const local = [named.readFileSync(own, 'utf8') === path, fs.readFileSync(Buffer.from(own), 'utf8') === path, fs.realpathSync.native(own) === fs.realpathSync(own), (await fs.promises.readFile(own, 'utf8')) === path, named.existsSync(process.platform === 'win32' ? `\\\\?\\${own}` : own)];
  const ask = `JSON.stringify([require("node:fs").existsSync(${JSON.stringify(path)}), globalThis.reached])`;
  const child = JSON.parse(execFileSync(process.execPath, ['-p', ask], { encoding: 'utf8', timeout: 60_000 }));
  const thread = JSON.parse(await new Promise((answered, failed) => new Worker(`require("node:worker_threads").parentPort.postMessage(${ask})`, { eval: true }).on('message', answered).on('error', failed)));
  process.stdout.write(JSON.stringify({ reached: [...new Set(globalThis.reached)], tried: tried.size, nothing, local, child, thread }), () => process.exit(0));
}

const FORMS = WINDOWS ? ['\\\\other-machine\\share\\x', '//other-machine/share/x', '\\\\?\\UNC\\other-machine\\share\\x', '\\\\.\\UNC\\other-machine\\share\\x'] : ['//other-machine/share/x'];

// Holds brigade-service C40.
test('claim 6: with the module, the file calls of a process, of one it starts and of a thread of it take local paths alone', t => {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbl-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, 'record.cjs'), `(${record})(require('node:fs'), require('node:module').syncBuiltinESMExports)`);
  writeFileSync(
    join(folder, 'calls.mjs'),
    `import fs, * as named from 'node:fs'\nimport { execFileSync } from 'node:child_process'\nimport { Worker } from 'node:worker_threads'\nimport { join } from 'node:path'\nconst forms = ${JSON.stringify(FORMS)}
await (${makeCalls})(fs, named, { execFileSync, Worker, join }, process.argv[2], [...forms, Buffer.from(forms[0]), new URL('file:${WINDOWS ? '' : '//'}//other-machine/share/x')])\n`,
  );
  const recorder = `--require=${JSON.stringify(join(folder, 'record.cjs'))}`;
  const run = (NODE_OPTIONS: string) => JSON.parse(execFileSync(process.execPath, [join(folder, 'calls.mjs'), folder], { cwd: folder, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 90_000 }));

  const seen = run(onLocalFiles({ NODE_OPTIONS: recorder }).NODE_OPTIONS);
  assert.deepEqual(seen.reached, []);
  assert.ok(seen.tried > 100);
  assert.deepEqual(seen.nothing.slice(0, 2), [false, null]);
  assert.match(seen.nothing[2], /^ENO(?:ENT|TDIR)$/);
  assert.deepEqual(seen.local, Array(5).fill(true));
  assert.deepEqual([seen.child, seen.thread], [[false, []], [false, []]]);
});

test("claim 5: with the module, a real path on a network drive keeps the drive's letter", t => {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbl-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const share = WINDOWS ? '\\\\other-machine\\share\\' : '//other-machine/share/';
  // As the system answers for a drive that is another machine's.
  const drive = join(folder, 'drive.cjs');
  writeFileSync(
    drive,
    `const fs = require('node:fs'), { root } = require('node:path').parse(__filename), to = real => real.replace(root, () => ${JSON.stringify(share)})
const { native } = fs.realpathSync, late = fs.realpath.native, soon = fs.promises.realpath
fs.realpathSync.native = path => to(native(path))
fs.realpath.native = (path, ...rest) => late(path, (problem, real) => rest.at(-1)(problem, real && to(real)))
fs.promises.realpath = async path => to(await soon(path))
require('node:module').syncBuiltinESMExports()`,
  );
  const ask = `const fs = require('node:fs'), path = process.argv[1]
fs.realpath.native(path, (_, late) => fs.promises.realpath(path).then(soon => console.log(JSON.stringify([fs.realpathSync.native(path), late, soon]))))`;
  const run = (NODE_OPTIONS: string) => JSON.parse(execFileSync(process.execPath, ['-e', ask, drive], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, NODE_OPTIONS } }));
  const onDrive = `--require=${JSON.stringify(drive)}`;
  assert.deepEqual(run(onLocalFiles({ NODE_OPTIONS: onDrive }).NODE_OPTIONS), Array(3).fill(drive));
});

test('a local path is told by its spelling', () => {
  const local = WINDOWS ? ['C:\\a', 'c:/a', 'C:\\'] : ['/a', '/'];
  const neither = WINDOWS ? ['a', 'C:', 'C:a', '\\a', '/a', '\\\\?\\C:\\a', 'C:\\a\0'] : ['a', 'C:\\a', '\\\\server\\a', '/a\0'];
  const network = WINDOWS ? ['\\\\server\\a', '//server/a', '\\/server\\a', '\\\\?\\UNC\\server\\a', '\\\\?\\GLOBALROOT\\Device\\Mup\\a', '\\\\.\\UNC\\server\\a', '\\??\\UNC\\server\\a'] : ['//server/a', '///a'];
  for (const path of local) assert.deepEqual([isLocal(path), isNetwork(path)], [true, false], path);
  for (const path of neither) assert.deepEqual([isLocal(path), isNetwork(path)], [false, false], path);
  for (const path of network) assert.deepEqual([isLocal(path), isNetwork(path)], [false, true], path);
});
