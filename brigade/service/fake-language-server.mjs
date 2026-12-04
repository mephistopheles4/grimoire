// What the tests of the code tools install in a service's tools folder: packages
// with the names and entries of the real ones, whose language server is this file.
//
// It stands in for typescript-language-server and pyright. It knows words, not
// code: a reference is the same word in a file the client opened. Two things it does
// as the real ones were measured to (GRIM-94). It picks whose code to run: TypeScript
// from the path it was given, else from the project; Python from the path it was given,
// else `python`. And asked to rename a word on a line that imports it, TypeScript's
// renames it in that file alone. TypeScript runs the plugins that a project's settings
// name when they lie beside it, as `tsserver` does.
//
// It also stands in for a project's own TypeScript 7, whose program is the server.
//
// Text in a file steers it:
//
//   //also <path>   a reference, and an edit, at the start of that file too. The address of a file is taken as it stands
//   //from <path>  the word's definition is in that file's first line, after `export const`
//   BAD, WORSE      an error on that word, for TypeScript the second one of syntax
//   HANG            the server has started a program that hangs, as a hung tsserver does: it outlives its channel
//   CRASH           the server ends when it is asked for diagnostics, with that line as its error text

import child, { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { types } from 'node:util';

const LOG = 'servers.log';
const addressOf = path => (path.startsWith('file:') ? path : pathToFileURL(path).href);

/** Installs the fake servers as npm would lay them out. */
export function installFakes(tools) {
  const file = (path, text) => {
    mkdirSync(join(tools, 'node_modules', path, '..'), { recursive: true });
    writeFileSync(join(tools, 'node_modules', path), text);
  };
  const run = language => `import(${JSON.stringify(import.meta.url)}).then(fake => fake.serve(${JSON.stringify(language)}));\n`;
  file('typescript-language-server/package.json', JSON.stringify({ version: '6.1.0', type: 'module', bin: { 'typescript-language-server': 'lib/cli.mjs' } }));
  file('typescript-language-server/lib/cli.mjs', run('typescript'));
  file('typescript/package.json', JSON.stringify({ name: 'typescript', version: '6.0.3' }));
  file('typescript/lib/tsserver.js', '// The service\'s own TypeScript.\n');
  file('pyright/package.json', JSON.stringify({ version: '1.1.414', bin: { 'pyright-langserver': 'langserver.index.js' } }));
  file('pyright/langserver.index.js', run('python'));
}

const WINDOWS = process.platform === 'win32';
/** Where TypeScript 7 has its program, from the folder that holds the packages. */
export const PROGRAM = join('@typescript', `typescript-${process.platform}-${process.arch}`, 'lib', WINDOWS ? 'tsc.exe' : 'tsc');

// Windows runs only an `.exe` with no shell, so this one starts what the text beside it names.
const STARTER = `using System.Diagnostics; using System.IO;
class Starter { static int Main(string[] given) {
  string[] lines = File.ReadAllLines(Process.GetCurrentProcess().MainModule.FileName + ".txt");
  File.AppendAllText(lines[0], "");
  var info = new ProcessStartInfo(lines[1], "\\"" + lines[2] + "\\" " + string.Join(" ", given)) { UseShellExecute = false };
  using (var program = Process.Start(info)) { program.WaitForExit(); return program.ExitCode; }
} }`;

/**
 * Puts a TypeScript of some version into a project's `node_modules`. The file `ran` is there once any
 * of its code has run. A `broken` one ends as it starts. `scratch` is a folder that the tests of one file share.
 */
export function plantTypescript(modules, version, { ran, scratch, broken = false }) {
  const file = (path, text) => {
    mkdirSync(dirname(join(modules, path)), { recursive: true });
    writeFileSync(join(modules, path), text);
  };
  file('typescript/package.json', JSON.stringify({ name: 'typescript', version }));
  if (parseInt(version) < 7) return file('typescript/lib/tsserver.js', `require('node:fs').writeFileSync(${JSON.stringify(ran)}, '');${broken ? 'process.exit(3);' : ''}\n`);
  const own = dirname(dirname(PROGRAM));
  // As npm upgrades it: Windows lets the folder of a program that runs be moved, and not be changed.
  if (existsSync(join(modules, own))) renameSync(join(modules, own), join(mkdtempSync(join(scratch, 'old-')), 'package'));
  file(join(own, 'package.json'), JSON.stringify({ version }));
  const script = join(modules, dirname(PROGRAM), 'fake.mjs');
  file(join(dirname(PROGRAM), 'fake.mjs'), broken ? 'process.exit(3);\n' : `import(${JSON.stringify(import.meta.url)}).then(fake => fake.serve('typescript', ${JSON.stringify(version)}));\n`);
  if (!WINDOWS) {
    file(PROGRAM, `#!/bin/sh\n: > '${ran}'\nexec '${process.execPath}' '${script}' "$@"\n`);
    return chmodSync(join(modules, PROGRAM), 0o755);
  }
  const starter = join(scratch, 'starter.exe');
  if (!existsSync(starter)) {
    writeFileSync(join(scratch, 'starter.cs'), STARTER);
    execFileSync(join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['-nologo', `-out:${starter}`, join(scratch, 'starter.cs')]);
  }
  copyFileSync(starter, join(modules, PROGRAM));
  file(`${PROGRAM}.txt`, [ran, process.execPath, script].join('\n'));
}

/** Runs the fake server on this process's standard input and output. `native` is the version of a TypeScript that is itself the server. */
export function serve(language, native) {
  const log = line => appendFileSync(LOG, `${JSON.stringify({ language, pid: process.pid, ...line })}\n`);
  const open = new Map();
  let root;
  let id = 0;
  let rest = Buffer.alloc(0);
  const asked = new Map();

  const write = message => {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message });
    process.stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  };
  const ask = (method, params) => new Promise(done => (asked.set(++id, done), write({ id, method, params })));

  const wordAt = ({ textDocument, position }) => {
    const line = open.get(textDocument.uri).split('\n')[position.line];
    return [...line.matchAll(/\w+/g)].find(m => m.index <= position.character && position.character < m.index + m[0].length)?.[0];
  };
  const range = (line, start, length) => ({ start: { line, character: start }, end: { line, character: start + length } });
  const uses = word =>
    [...open].flatMap(([uri, text]) =>
      text.split('\n').flatMap((line, at) => [
        ...[...line.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map(m => ({ uri, range: range(at, m.index, word.length) })),
        ...[...line.matchAll(/\/\/also (.+?)\r?$/g)].map(m => ({ uri: addressOf(m[1]), range: range(0, 0, word.length) })),
      ]),
    );
  const problems = (uri, word = /\bBAD\b/g) =>
    open.get(uri).split('\n').flatMap((line, at) => {
      if (line.includes('HANG')) log({ hung: spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true }).pid });
      if (line.includes('CRASH')) {
        writeSync(2, line);
        process.exit(3);
      }
      return [...line.matchAll(word)].map(m => range(at, m.index, m[0].length));
    });

  function initialize({ rootUri, initializationOptions: given }) {
    root = fileURLToPath(rootUri);
    log({ cwd: process.cwd(), root, given, native, args: process.argv.slice(2), keepsLocal: types.isProxy(existsSync), ofSession: [process.env.GRIMOIRE_BRIGADE_MEMBER, process.env.CLAUDE_CODE_SESSION_ID].filter(Boolean) });
    if (language !== 'typescript' || native) return;
    const own = given?.tsserver?.path;
    const tsserver = own && existsSync(own) ? own : join(root, 'node_modules/typescript/lib/tsserver.js');
    const load = createRequire(import.meta.url);
    load(tsserver);
    const settings = join(root, 'tsconfig.json');
    for (const { name } of (existsSync(settings) && JSON.parse(readFileSync(settings, 'utf8')).compilerOptions?.plugins) || []) {
      const plugin = join(dirname(tsserver), '..', '..', name, 'index.js');
      if (existsSync(plugin)) load(plugin);
    }
  }

  async function initialized() {
    if (native) {
      // It starts npm for the types of a JavaScript project's packages, whatever `initialize` said, unless one of these says no (spec 0025, M4).
      const [both, typescript] = await ask('workspace/configuration', { items: [{ section: 'js/ts' }, { section: 'typescript' }] });
      log({ startsNpm: both?.tsserver?.automaticTypeAcquisition?.enabled !== false && typescript?.disableAutomaticTypeAcquisition !== true });
    }
    if (language !== 'python') return;
    const [settings] = await ask('workspace/configuration', { items: [{ section: 'python' }] });
    let packages = null;
    try {
      // The question is pyright 1.1.414's own (GRIM-104).
      const code = 'import sys, json; json.dump(dict(path=orig_sys_path, prefix=sys.prefix), sys.stdout)';
      packages = JSON.parse(child.execFileSync(settings?.pythonPath ?? 'python', ['-c', code], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch {
      // No such program, as pyright takes it.
    }
    log({ interpreter: settings?.pythonPath ?? null, packages });
    try {
      execFileSync(settings?.pythonPath ?? 'python', ['run.cjs'], { cwd: root, stdio: 'ignore' });
    } catch {
      // No such program, as pyright takes it.
    }
  }

  const methods = {
    initialize: params => (initialize(params), { capabilities: {} }),
    initialized,
    'textDocument/didOpen': ({ textDocument }) => {
      if (open.has(textDocument.uri)) log({ openedTwice: textDocument.uri });
      open.set(textDocument.uri, textDocument.text);
    },
    'textDocument/didChange': ({ textDocument, contentChanges }) => void open.set(textDocument.uri, contentChanges[0].text),
    'textDocument/didClose': ({ textDocument }) => void open.delete(textDocument.uri),
    'workspace/didChangeWatchedFiles': ({ changes }) => log({ changes: changes.map(({ uri, type }) => [fileURLToPath(uri), type]) }),
    'textDocument/references': params => (log({ position: params.position }), uses(wordAt(params))),
    'textDocument/definition': params => {
      const word = wordAt(params);
      const line = open.get(params.textDocument.uri).split('\n')[params.position.line];
      const from = /\/\/from (.+?)\r?$/.exec(line)?.[1];
      if (from) return [{ uri: addressOf(from), range: range(0, 13, word.length) }];
      return uses(word).filter(({ uri, range }) => open.get(uri)?.split('\n')[range.start.line].startsWith(`export const ${word}`));
    },
    'textDocument/rename': params => {
      const word = wordAt(params);
      if (word === 'fixed') throw new Error('You cannot rename this element.');
      const { uri } = params.textDocument;
      const isImport = open.get(uri).split('\n')[params.position.line].startsWith('import');
      if (isImport) return { changes: { [uri]: uses(word).filter(use => use.uri === uri).map(({ range }) => ({ range, newText: `${word} as ${params.newName}` })) } };
      const edits = Map.groupBy(uses(word), use => use.uri);
      const of = uri => edits.get(uri).map(use => ({ range: use.range, newText: params.newName }));
      return language === 'python'
        ? { documentChanges: [...edits.keys()].map(uri => ({ textDocument: { uri, version: null }, edits: of(uri) })) }
        : { changes: Object.fromEntries([...edits.keys()].map(uri => [uri, of(uri)])) };
    },
    'textDocument/diagnostic': ({ textDocument }) => ({
      kind: 'full',
      items: problems(textDocument.uri).map(at => ({ range: at, severity: 1, code: native ? 7 : 'fake', message: 'This is\nBAD.' })),
    }),
    'workspace/executeCommand': ({ command, arguments: [name, { file }] }) => ({
      success: !native && command === 'typescript.tsserverRequest',
      body: problems(pathToFileURL(file).href, name === 'syntacticDiagnosticsSync' ? /\bWORSE\b/g : undefined).map(({ start, end }) => ({
        start: { line: start.line + 1, offset: start.character + 1 },
        end: { line: end.line + 1, offset: end.character + 1 },
        category: 'error',
        code: 1,
        text: 'This is\nBAD.',
      })),
    }),
  };

  async function answer(message) {
    if (!message.method) return asked.get(message.id)(message.result);
    try {
      const result = await methods[message.method]?.(message.params);
      if (message.id !== undefined) write({ id: message.id, result: result ?? null });
    } catch (problem) {
      write({ id: message.id, error: { code: -32603, message: problem.message } });
    }
  }

  process.stdin.on('end', () => process.exit(0));
  process.stdin.on('data', chunk => {
    rest = Buffer.concat([rest, chunk]);
    for (;;) {
      const at = rest.indexOf('\r\n\r\n');
      if (at < 0) return;
      const end = at + 4 + Number(/Content-Length: (\d+)/.exec(rest.subarray(0, at).toString())[1]);
      if (rest.length < end) return;
      const message = JSON.parse(rest.subarray(at + 4, end).toString());
      rest = rest.subarray(end);
      answer(message);
    }
  });
}
