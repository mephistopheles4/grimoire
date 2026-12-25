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
// Once it is told in one notice that a source file went and another came, as after a move by hand,
// TypeScript 6's rename leaves out the files whose nearest `tsconfig.json` is not the one at its root (spec 0025, S2, which Git keeps).
//
// A line that starts with `const`, `function`, `class`, `interface` or `def`, after an `export` or not,
// declares the word after it, and is all of it. `foo(` is a call. Each kind of server differs from the
// others as the real ones were measured to (spec 0025, S2, which Git keeps).
//
// Text in a file steers it:
//
//   //also <path>   a reference, an implementation, a found name, and an edit, at the start of that file too. The address of a file is taken as it stands
//   //from <path>  the word's definition, and that of what the line calls, is in that file's first line, after `export const`
//   //doc <text>    what the line declares has this documentation
//   BAD, WORSE      an error on that word, for TypeScript the second one of syntax
//   LONG, HINT      a warning from that word to the start of the next line, and a hint
//   //needs <word>  an error on that word while no open file declares it
//   //says <text>   what the problems of that line say
//   //code <n>      the number of that line's problems, for TypeScript 6
//   //fix <json>    the fixes of that line's problems, and //all <json> those of the whole file, in a list (`actionsOf` has their fields)
//   //edit <path>   an edit at the start of that file when this one moves. The address of a file is taken as it stands
//   //also-bad      the line's problems are there twice, the second time with another message
//   //meanwhile <json>  files with their texts, by full path, that another program writes while the server looks for fixes or for what a move changes
//   SLOW            the problems of that text are answered once a file `go` lies in the tools folder
//   HANG            the server has started a program that hangs, as a hung tsserver does: it outlives its channel
//   CRASH           the server ends when it is asked for diagnostics, with that line as its error text
//   GARBLE          asked for diagnostics, the server writes a message with no length first, and goes on
//   ASKS            once the file is open, the server asks its client to make an edit, and logs the answer whole

import child, { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { types } from 'node:util';
import { until, untilEnded } from './wait.mts';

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
  file('@types/node/package.json', JSON.stringify({ name: '@types/node', version: '26.6.11' }));
  file('@types/node/index.d.ts', 'declare const process: unknown\n');
  file('pyright/package.json', JSON.stringify({ version: '1.1.414', bin: { 'pyright-langserver': 'langserver.index.js' } }));
  file('pyright/langserver.index.js', run('python'));
}

/**
 * Waits until each server started from this tools folder has ended. A test file calls it before it removes the folder. On
 * Windows, TypeScript 7's program runs under a starter, and closing the service ends the starter alone. The program ends
 * once its input closes, which needs this process's event loop, and `rmSync` blocks that loop through all its tries (GRIM-672).
 */
export async function serversEnded(tools: string) {
  if (!existsSync(join(tools, LOG))) return;
  const lines = readFileSync(join(tools, LOG), 'utf8').split('\n').filter(Boolean);
  await untilEnded(lines.map(line => JSON.parse(line).pid), 'the language servers have ended');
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
    execFileSync(join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['-nologo', `-out:${starter}`, join(scratch, 'starter.cs')], { timeout: 60_000 });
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
  let client;
  let ofWorkspace;
  const later = new Map();
  const first = new Map();
  const checked = new Map();
  let last;
  /** Whether it was told that a source file moved. */
  let hasMoved = false;

  const write = message => {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message });
    process.stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  };
  /** The answer's result, or with `whole` the answer itself, error and all. */
  const ask = (method, params, whole = false) => new Promise(done => (asked.set(++id, answer => done(whole ? answer : answer.result)), write({ id, method, params })));

  const wordAt = ({ textDocument, position }) => {
    const line = open.get(textDocument.uri).split('\n')[position.line];
    return [...line.matchAll(/\w+/g)].find(m => m.index <= position.character && position.character < m.index + m[0].length)?.[0];
  };
  /** TypeScript 6 and older take two more characters for line ends. */
  const linesOf = text => text.split(language === 'typescript' && !native ? /[\n\u2028\u2029]/ : '\n');
  const range = (line, start, length) => ({ start: { line, character: start }, end: { line, character: start + length } });
  const uses = word =>
    [...open].flatMap(([uri, text]) =>
      text.split('\n').flatMap((line, at) => [
        ...[...line.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map(m => ({ uri, range: range(at, m.index, word.length) })),
        ...[...line.matchAll(/\/\/also (.+?)\r?$/g)].map(m => ({ uri: addressOf(m[1]), range: range(0, 0, word.length) })),
      ]),
    );
  const DECLARES = /^((?:@\w+ )?(?:export )?(const|function|class|interface|def) )(\w+)/;
  /** Each declaration in the open files, with the place of its name and, as `whole`, its line. */
  const declared = () =>
    [...open].flatMap(([uri, text]) =>
      text.split('\n').flatMap((line, at) => {
        const [, before, kind, name] = DECLARES.exec(line) ?? [];
        return name ? [{ uri, name, kind, line, range: range(at, before.length, name.length), whole: range(at, 0, line.length) }] : [];
      }),
    );
  const named = word => declared().filter(({ name }) => name === word);
  const lineAt = ({ uri, range }) => open.get(uri)?.split('\n')[range.start.line] ?? '';
  /** What a `//also` adds to an answer about a word on its line. */
  const also = word => [...open.values()].flatMap(text => text.split('\n').filter(line => line.includes(word)).flatMap(line => [...line.matchAll(/\/\/also (.+?)\r?$/g)].map(m => ({ uri: addressOf(m[1]), range: range(0, 0, word.length) }))));
  const from = (line, word) => [.../\/\/from (.+?)\r?$/.exec(line)?.slice(1) ?? []].map(path => ({ uri: addressOf(path), range: range(0, 13, word.length) }));
  const KINDS = { const: 13, function: 12, def: 12, class: 5, interface: 11 };
  const isCalled = ({ kind }) => kind !== 'const' && kind !== 'interface';
  const item = ({ uri, name, kind, range, whole }) => ({ uri, name, kind: KINDS[kind], range: whole, selectionRange: range });
  /** The file itself calls what stands in no function. Version 7 names it by its path. */
  const fileItem = uri => ({ uri, name: native ? fileURLToPath(uri) : basename(fileURLToPath(uri)), kind: 2, range: range(0, 0, 0), selectionRange: range(0, 0, 0) });
  const callsIn = (line, at) => [...line.matchAll(/\b(\w+)\(/g)].filter(m => !/(?:function|def) $/.test(line.slice(0, m.index))).map(m => ({ name: m[1], range: range(at, m.index, m[1].length) }));
  const orNothing = found => ((native || language === 'python') && found.length === 0 ? null : found);

  const SEVERITY = { BAD: 1, WORSE: 1, LONG: 2, HINT: 4 };
  const problems = (uri, word = /\b(?:BAD|LONG|HINT)\b/g) =>
    linesOf(open.get(uri)).flatMap((line, at) => {
      if (line.includes('HANG')) log({ hung: spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true }).pid });
      if (line.includes('GARBLE')) process.stdout.write('Garbled: yes\r\n\r\n');
      if (line.includes('CRASH')) {
        writeSync(2, line);
        process.exit(3);
      }
      const needed = word.source.includes('BAD') ? [...line.matchAll(/(?<=\/\/needs )\w+/g)].filter(([name]) => named(name).length === 0) : [];
      const message = /\/\/says (.+?)\r?$/.exec(line)?.[1] ?? 'This is\nBAD.';
      return [...line.matchAll(word), ...needed].flatMap(({ 0: found, index }) => {
        const on = range(at, index, found.length);
        const code = /\/\/code (\d+)/.exec(line)?.[1];
        const one = { message, ...(code && { code: Number(code) }), range: found === 'LONG' ? { start: on.start, end: { line: at + 1, character: 0 } } : on, severity: SEVERITY[found] ?? 1 };
        return line.includes('//also-bad') ? [one, { ...one, message: 'Also bad.' }] : [one];
      });
    });
  const released = async uri => {
    const isHeld = () => open.get(uri)?.includes('SLOW') && !existsSync('go');
    if (!isHeld()) return;
    log({ held: uri });
    await until(() => !isHeld(), 'the test lets the answer go');
  };

  function initialize({ rootUri, initializationOptions: given, capabilities }) {
    root = fileURLToPath(rootUri);
    client = capabilities.textDocument;
    ofWorkspace = capabilities.workspace;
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
      // It starts npm for the types of a JavaScript project's packages, whatever `initialize` said, unless one of these says no.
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
      execFileSync(settings?.pythonPath ?? 'python', ['run.cjs'], { cwd: root, stdio: 'ignore', timeout: 60_000 });
    } catch {
      // No such program, as pyright takes it.
    }
  }

  /** TypeScript 6's own search, which takes each project there is when it is given no file. */
  const navto = query => [
    ...declared().filter(({ name }) => name.includes(query)).map(({ uri, name, kind, whole }) => ({ name, kind, file: fileURLToPath(uri), start: { line: whole.start.line + 1, offset: 1 }, end: { line: whole.end.line + 1, offset: whole.end.character + 1 } })),
    ...also(query).map(({ uri }) => ({ name: query, kind: 'function', file: fileURLToPath(uri), start: { line: 1, offset: 1 }, end: { line: 1, offset: 1 } })),
  ];

  const meanwhile = () => {
    for (const line of [...open.values()].flatMap(text => text.split('\n')))
      for (const [path, text] of Object.entries(JSON.parse(/\/\/meanwhile (\{.+\})\r?$/.exec(line)?.[1] ?? '{}'))) writeFileSync(path, text);
  };
  const FIRST = range(0, 0, 0);
  /**
   * The actions that a `//fix` or an `//all` lists. Each has a `title` and one or more of these:
   *   put     a text in place of the problem
   *   top     texts that go in at the start of the file, one edit each
   *   at      a text at the start of other files: { path: text }
   *   later   the edit comes when the fix is asked for by itself, with "no" never
   *   makes   it would also make that file
   *   only    just for the problem with this message
   * Beside each edit, the server of TypeScript 6 has a command that would do the same.
   */
  const actionsOf = (uri, text, kind, problem) =>
    JSON.parse(text).filter(({ only }) => !only || only === problem?.message).map(({ title, put, top = [], at = {}, later: isLater, makes, command }) => {
      const own = [...(put === undefined ? [] : [{ range: problem.range, newText: put }]), ...top.map(newText => ({ range: FIRST, newText }))];
      const all = [[uri, own], ...Object.entries(at).map(([path, newText]) => [addressOf(path), [{ range: FIRST, newText }]])].filter(([, edits]) => edits.length > 0);
      const documentChanges = all.map(([uri, edits]) => ({ textDocument: { uri, version: 1 }, edits }));
      const edit = makes ? { documentChanges: [...documentChanges, { kind: 'create', uri: addressOf(makes) }] } : native ? { changes: Object.fromEntries(all) } : { documentChanges };
      const beside = native ? {} : { command: { title, command: 'fake.run', arguments: [title] } };
      if (command) return { title, kind, ...beside, ...(command === 'empty' ? { edit: { documentChanges: [] } } : {}) };
      if (!isLater) return { title, kind, edit, ...beside };
      later.set(later.size, isLater === 'no' ? undefined : edit);
      return { title, kind, data: later.size - 1, ...beside };
    });

  /** TypeScript's server has edits only for a client that says this. */
  const commandsOnly = actions => (client.codeAction?.codeActionLiteralSupport ? actions : actions.map(({ title, command }) => ({ title, command })));

  const methods = {
    initialize: params => {
      initialize(params);
      const can = language === 'python' ? { workDoneProgress: true } : true;
      const all = { definitionProvider: can, hoverProvider: can, callHierarchyProvider: client.callHierarchy !== undefined, workspaceSymbolProvider: can };
            if (language === 'python') return { capabilities: { ...all, codeActionProvider: { codeActionKinds: ['quickfix'] } } };
      // Version 7 has what a move changes only for a client that says this.
      const moves = !native || ofWorkspace?.fileOperations?.willRename ? { fileOperations: { willRename: {} } } : {};
      return { capabilities: { ...all, implementationProvider: true, codeActionProvider: { resolveProvider: true }, workspace: moves } };
    },
    initialized,
    'textDocument/didOpen': ({ textDocument }) => {
      if (open.has(textDocument.uri)) log({ openedTwice: textDocument.uri });
      open.set(textDocument.uri, textDocument.text);
      first.set(textDocument.uri, textDocument.text);
      last = textDocument.uri;
      if (textDocument.text.includes('ASKS')) void ask('workspace/applyEdit', { edit: { changes: {} } }, true).then(({ result = 'none', error = null }) => log({ applyEdit: result, error }));
    },
    'textDocument/didChange': ({ textDocument, contentChanges }) => void open.set(textDocument.uri, contentChanges[0].text),
    'textDocument/didClose': ({ textDocument }) => void open.delete(textDocument.uri),
    'workspace/didChangeWatchedFiles': ({ changes }) => {
      const was = kind => changes.some(({ uri, type }) => type === kind && /\.[cm]?[jt]sx?$/i.test(uri));
      if (was(3) && was(1)) hasMoved = true;
      log({ changes: changes.map(({ uri, type }) => [fileURLToPath(uri), type]) });
    },
    'textDocument/references': params => (log({ position: params.position }), uses(wordAt(params))),
    'textDocument/definition': params => {
      const word = wordAt(params);
      const elsewhere = from(open.get(params.textDocument.uri).split('\n')[params.position.line], word);
      return elsewhere.length > 0 ? elsewhere : named(word).map(({ uri, range }) => ({ uri, range }));
    },
    'textDocument/hover': params => {
      const [one] = named(wordAt(params));
      if (!one) return null;
      const [type, doc] = [`${one.kind} ${one.name}`, /\/\/doc (.+?)\r?$/.exec(one.line)?.[1] ?? ''];
      const kind = language === 'typescript' && !native ? 'markdown' : (client.hover?.contentFormat?.[0] ?? 'plaintext');
      // In plain text version 7 puts nothing between the two.
      const value = kind === 'markdown' ? `\n\`\`\`${language}\n${type}\n\`\`\`\n${doc}` : [type, doc].join(native ? '' : '\n\n');
      return { contents: { kind, value } };
    },
    'textDocument/implementation': params => {
      const word = wordAt(params);
      // What is no interface implements itself.
      const itself = named(word).filter(({ kind }) => kind !== 'interface');
      return [...itself, ...declared().filter(({ line }) => new RegExp(`\\bimplements ${word}\\b`).test(line)), ...also(word)].map(({ uri, range }) => ({ uri, range }));
    },
    'textDocument/prepareCallHierarchy': params => {
      const { textDocument: { uri }, position: { line } } = params;
      const isImport = language === 'typescript' && open.get(uri)?.split('\n')[line].startsWith('import');
      const found = isImport ? [] : named(wordAt(params)).filter(isCalled);
      const one = found.find(one => one.uri === uri && one.range.start.line === line) ?? found[0];
      return one ? [item(one)] : null;
    },
    'callHierarchy/incomingCalls': ({ item: { name } }) =>
      orNothing([...open].flatMap(([uri, text]) => {
        const lines = text.split('\n').map((line, at) => [declared().find(one => one.uri === uri && one.whole.start.line === at && isCalled(one)), callsIn(line, at).filter(call => call.name === name).map(({ range }) => range)]);
        const inFile = lines.filter(([by]) => !by).flatMap(([, ranges]) => ranges);
        return [
          ...lines.filter(([by, ranges]) => by && ranges.length > 0).map(([by, ranges]) => ({ from: item(by), fromRanges: ranges })),
          ...(inFile.length > 0 ? [{ from: fileItem(uri), fromRanges: inFile }] : []),
        ];
      })),
    'callHierarchy/outgoingCalls': ({ item: { uri, range } }) => {
      const line = lineAt({ uri, range });
      return orNothing([...Map.groupBy(callsIn(line, range.start.line), call => call.name)].flatMap(([name, calls]) => {
        const elsewhere = from(line, name).map(({ uri, range }) => ({ uri, name, kind: 12, range, selectionRange: range }));
        return [...named(name).filter(isCalled).map(item), ...elsewhere].map(to => ({ to, fromRanges: calls.map(({ range }) => range) }));
      }));
    },
    'workspace/symbol': ({ query }) => {
      // Version 6 looks in the settings of one open file alone, and has the place of the whole declaration.
      const isSix = language === 'typescript' && !native;
      const found = declared().filter(({ uri, name }) => name.includes(query) && (!isSix || dirname(uri) === dirname(last)));
      return [
        ...found.map(({ uri, name, kind, range, whole }) => ({ name, kind: KINDS[kind], location: { uri, range: isSix ? whole : range } })),
        ...also(query).map(({ uri, range }) => ({ name: query, kind: 12, location: { uri, range } })),
      ].slice(0, native ? 256 : undefined);
    },
    'textDocument/rename': params => {
      const word = wordAt(params);
      if (word === 'fixed') throw new Error('You cannot rename this element.');
      const { uri } = params.textDocument;
      const isImport = open.get(uri).split('\n')[params.position.line].startsWith('import');
      if (isImport) return { changes: { [uri]: uses(word).filter(use => use.uri === uri).map(({ range }) => ({ range, newText: `${word} as ${params.newName}` })) } };
      const ofRoot = use => {
        for (let at = dirname(fileURLToPath(use.uri)); ; at = dirname(at)) {
          if (existsSync(join(at, 'tsconfig.json'))) return at === root;
          if (at === dirname(at)) return false;
        }
      };
      const edits = Map.groupBy(uses(word).filter(use => language === 'python' || native || !hasMoved || ofRoot(use)), use => use.uri);
      const of = uri => edits.get(uri).map(use => ({ range: use.range, newText: params.newName }));
      return language === 'python'
        ? { documentChanges: [...edits.keys()].map(uri => ({ textDocument: { uri, version: null }, edits: of(uri) })) }
        : { changes: Object.fromEntries([...edits.keys()].map(uri => [uri, of(uri)])) };
    },
    'textDocument/codeAction': ({ textDocument: { uri }, context: { diagnostics, only } }) => {
      if (language === 'python') return [];
      meanwhile();
      const lines = linesOf(open.get(uri));
      const listed = (line, name) => new RegExp(`//${name} (\\[.+\\])\\r?$`).exec(line)?.[1] ?? '[]';
      // Until version 6 has checked a file that has changed, it goes by the problems it knew before, whatever it is asked.
      const old = native || checked.get(uri) === open.get(uri) ? undefined : linesOf(checked.get(uri) ?? '').flatMap(line => actionsOf(uri, listed(line, 'fix'), 'quickfix', { range: FIRST }));
      checked.set(uri, open.get(uri));
      if (only.some(kind => kind.startsWith('source'))) {
        const whole = lines.flatMap(line => actionsOf(uri, listed(line, 'all'), 'source.organizeImports.fake'));
        const fromOld = !native && only.includes('source') ? actionsOf(uri, '[{"title":"From old problems","top":["?"]}]', 'source.fixAll.ts') : [];
        return commandsOnly([...(old ?? []), ...whole, ...fromOld]);
      }
      if (old) return commandsOnly(old);
      // It knows a problem by its place, code and message.
      const same = (one, { range, code, message }) => JSON.stringify([range, native ? 7 : 1, one.message]) === JSON.stringify([one.range, code, message]);
      const known = [...problems(uri), ...problems(uri, /\bWORSE\b/g)];
      return commandsOnly(diagnostics.flatMap(asked => {
        const problem = known.find(one => same(one, asked));
        return problem ? actionsOf(uri, listed(lines[asked.range.start.line], 'fix'), 'quickfix', problem) : [];
      }));
    },
    'codeAction/resolve': action => {
      const edit = later.get(action.data);
      if (!edit) throw new Error('No Project.');
      return { ...action, edit };
    },
    'workspace/willRenameFiles': ({ files: [{ oldUri, newUri }] }) => {
      if (language === 'python') throw new Error('Unhandled method workspace/willRenameFiles');
      meanwhile();
      const [from, to] = [oldUri, newUri].map(uri => fileURLToPath(uri));
      const changes = {};
      const add = (uri, range, newText) => (changes[uri] ??= []).push({ range, newText });
      for (const [uri, now] of open) {
        // Version 7 knows a file of another project by its first text.
        const text = native && uri !== oldUri ? first.get(uri) : now;
        const path = fileURLToPath(uri);
        text.split('\n').forEach((line, at) => {
          const found = /from '(\.[^']*)'/.exec(line);
          if (!found) return;
          const target = `${resolve(dirname(path), found[1])}.ts`;
          const [by, named] = [path === from ? to : path, target === from ? to : target];
          if (by === path && named === target) return;
          const way = relative(dirname(by), named).replaceAll('\\', '/').replace(/\.ts$/, '');
          add(uri, range(at, found.index + 6, found[1].length), way.startsWith('.') ? way : `./${way}`);
        });
      }
      for (const [, path] of open.get(oldUri).matchAll(/\/\/edit (.+?)\r?$/gm)) add(addressOf(path), FIRST, '!');
      if (!native) return { changes };
      return Object.keys(changes).length > 0 ? { documentChanges: Object.entries(changes).map(([uri, edits]) => ({ textDocument: { uri, version: null }, edits })) } : null;
    },
    'textDocument/diagnostic': async ({ textDocument }) => {
      const items = problems(textDocument.uri).map(one => ({ ...one, code: native ? 7 : 'fake' }));
      await released(textDocument.uri);
      return { kind: 'full', items };
    },
    'workspace/executeCommand': async ({ command, arguments: [name, { file, searchValue } = {}] }) => {
      if (command === 'fake.run') return log({ command: name });
      const success = !native && command === 'typescript.tsserverRequest';
      if (name === 'navto') return { success, body: navto(searchValue) };
      const { href } = pathToFileURL(file);
      const body = problems(href, name === 'syntacticDiagnosticsSync' ? /\bWORSE\b/g : undefined).filter(({ severity }) => severity < 4).map(({ range: { start, end }, severity, message, code }) => ({
        start: { line: start.line + 1, offset: start.character + 1 },
        end: { line: end.line + 1, offset: end.character + 1 },
        category: severity === 1 ? 'error' : 'warning',
        code: code ?? 1,
        text: message,
      }));
      await released(href);
      return { success, body };
    },
  };

  async function answer(message) {
    if (!message.method) return asked.get(message.id)(message);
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
