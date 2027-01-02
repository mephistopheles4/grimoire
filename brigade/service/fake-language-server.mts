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
// It runs as a program of its own (`serve`), or in the test's own process (`serversHere`), through the interface that
// `startClient` of ./lsp.ts takes. Only the program can do these: it runs a Python and a program that hangs,
// loads ./local-files-first.ts, and can be one that the system can't start.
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
//   HANG            only as a program: the server has started a program that hangs, as a hung tsserver does: it outlives its channel
//   CRASH           the server ends when it is asked for diagnostics, with that line as its error text
//   GARBLE          asked for diagnostics, the server writes a message with no length first, and goes on
//   ASKS            once the file is open, the server asks its client to make an edit, and logs the answer whole

import child, { execFileSync, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { types } from 'node:util';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import type { Readable } from 'node:stream';
import { PROCESSES } from './processes.ts';
import type { Processes } from './processes.ts';
import { until, untilEnded } from './wait.mts';

const LOG = 'servers.log';
const addressOf = (path: string) => (path.startsWith('file:') ? path : pathToFileURL(path).href);

/** Installs the fake servers as npm would lay them out. */
export function installFakes(tools: string) {
  const file = (path: string, text: string) => {
    mkdirSync(join(tools, 'node_modules', path, '..'), { recursive: true });
    writeFileSync(join(tools, 'node_modules', path), text);
  };
  const run = (language: string) => `import(${JSON.stringify(import.meta.url)}).then(fake => fake.serve(${JSON.stringify(language)}));\n`;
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
 * Waits until each server started from this tools folder has ended. A test calls it once its service is closed. On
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
 * of its code has run. A `broken` one ends as it starts, so it is for a server that is a program. `scratch` is a folder that the tests of one file share.
 * Version 7 is a program that the system can run only when it `isProgram`. Else `serversHere` alone can, and `ran` shows no other start of it.
 */
export function plantTypescript(modules: string, version: string, { ran, scratch, broken = false, isProgram = false }: { ran: string; scratch: string; broken?: boolean; isProgram?: boolean }) {
  const file = (path: string, text: string) => {
    mkdirSync(dirname(join(modules, path)), { recursive: true });
    writeFileSync(join(modules, path), text);
  };
  file('typescript/package.json', JSON.stringify({ name: 'typescript', version }));
  if (parseInt(version) < 7) return file('typescript/lib/tsserver.js', `require('node:fs').writeFileSync(${JSON.stringify(ran)}, '');${broken ? 'process.exit(3);' : ''}\n`);
  const own = dirname(dirname(PROGRAM));
  // As npm upgrades it: Windows lets the folder of a program that runs be moved, and not be changed.
  if (existsSync(join(modules, own))) renameSync(join(modules, own), join(mkdtempSync(join(scratch, 'old-')), 'package'));
  file(join(own, 'package.json'), JSON.stringify({ version }));
  if (!isProgram) return file(PROGRAM, JSON.stringify({ ran, version }));
  const script = join(modules, dirname(PROGRAM), 'fake.mjs');
  file(join(dirname(PROGRAM), 'fake.mjs'), broken ? 'process.exit(3);\n' : `import(${JSON.stringify(import.meta.url)}).then(fake => fake.serve('typescript', ${JSON.stringify(version)}));\n`);
  if (!WINDOWS) {
    file(PROGRAM, `#!/bin/sh\n: > '${ran}'\nexec '${process.execPath}' '${script}' "$@"\n`);
    return chmodSync(join(modules, PROGRAM), 0o755);
  }
  const starter = join(scratch, 'starter.exe');
  if (!existsSync(starter)) {
    writeFileSync(join(scratch, 'starter.cs'), STARTER);
    execFileSync(join(process.env.SystemRoot!, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['-nologo', `-out:${starter}`, join(scratch, 'starter.cs')], { timeout: 60_000 });
  }
  copyFileSync(starter, join(modules, PROGRAM));
  file(`${PROGRAM}.txt`, [ran, process.execPath, script].join('\n'));
}

type Position = { line: number; character: number };
type Span = { start: Position; end: Position };
type Spot = { uri: string; range: Span };
type Kind = 'const' | 'function' | 'class' | 'interface' | 'def';
/** A declaration in an open file, as `declared` finds it. */
type Declared = Spot & { name: string; kind: Kind; whole: Span };
/** What each question about a word hands over. */
type Asked = { textDocument: { uri: string }; position: Position };
/** One action of a `//fix` or an `//all`: `actionsOf` says what each field does. */
type Fix = { title: string; put?: string; top?: string[]; at?: Record<string, string>; later?: boolean | 'no'; makes?: string; only?: string; command?: boolean | 'empty' };

/** What a server has of its process, or of the one it stands in for. */
type Io = {
  pid: number;
  cwd: string;
  args: readonly string[];
  input: Readable;
  write: (text: string) => void;
  error: (text: string) => void;
  exit: (code: number) => void;
  /** Whether it has ended. Code of one in the test's process can still run then, and does nothing more. */
  isOver: () => boolean;
  /** What only a program of its own has: see the top of this file. */
  program?: { keepsLocal: boolean; python: (program: string, args: string[], cwd: string) => string; hangs: () => number };
};

/** Runs the fake server on this process's standard input and output. `native` is the version of a TypeScript that is itself the server. */
export const serve = (language: string, native?: string) =>
  server(language, native, {
    pid: process.pid, cwd: process.cwd(), args: process.argv.slice(2), input: process.stdin,
    write: text => void process.stdout.write(text), error: text => void writeSync(2, text), exit: code => process.exit(code), isOver: () => false,
    program: {
      keepsLocal: types.isProxy(existsSync),
      // Looked up at each call: ./python-answer.ts puts its own in its place.
      python: (program, args, cwd) => child.execFileSync(program, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 }),
      hangs: () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true }).pid!,
    },
  });

/** Over every id a system gives a program, so that no check or kill by id can meet a real one. */
const FIRST_PID = 2 ** 30;

export type ServersHere = {
  /** What the service takes as its `processes`. */
  processes: Processes;
  /** Whether the server with this id still runs. */
  runs: (pid: number) => boolean;
  /** Waits until every server has ended. A test calls it once its service is closed. */
  ended: () => Promise<unknown>;
};

/**
 * The fake servers in the test's own process, one for each program the service would start. It knows a server that
 * `installFakes` or `plantTypescript` wrote by its file. Any other file that Node is given ends at once. Ending a group ends nothing
 * here, as on Windows, so a server that is not killed itself is left and `ended` fails.
 */
export function serversHere(): ServersHere {
  const running = new Set<number>();
  let last = FIRST_PID;

  /** The server that a command names, and the arguments that it sees. */
  function serverOf(program: string, args: readonly string[]): { language?: string; native?: string; args: readonly string[] } {
    if (program !== process.execPath) {
      const { ran, version } = JSON.parse(readFileSync(program, 'utf8'));
      writeFileSync(ran, '');
      return { language: 'typescript', native: version, args };
    }
    const [entry, ...own] = args[0] === '--import' ? args.slice(2) : args;
    return { language: /\bfake\.serve\("(\w+)"\)/.exec(readFileSync(entry, 'utf8'))?.[1], args: own };
  }

  function open(program: string, given: readonly string[], { cwd }: { cwd: string }) {
    const pid = ++last;
    const [stdin, stdout, stderr] = [new PassThrough(), new PassThrough(), new PassThrough()];
    const end = (code: number | null, by: NodeJS.Signals | null) => {
      if (!running.delete(pid)) return false;
      stdout.end();
      stderr.end();
      stdin.destroy();
      setImmediate(() => one.emit('close', code, by));
      return true;
    };
    const one = Object.assign(new EventEmitter(), { pid, stdin, stdout, stderr, kill: (by: NodeJS.Signals) => end(null, by) });
    running.add(pid);
    const isOver = () => !running.has(pid);
    // A program does nothing in the turn of the loop that starts it.
    setImmediate(() => {
      if (isOver()) return;
      const { language, native, args } = serverOf(program, given);
      if (!language) return end(1, null);
      server(language, native, { pid, cwd, args, input: stdin, isOver, write: text => isOver() || stdout.write(text), error: text => isOver() || stderr.write(text), exit: code => end(code, null) });
    });
    return one as unknown as ChildProcessWithoutNullStreams;
  }

  return {
    processes: { ...PROCESSES, open, endGroup: () => {} },
    runs: pid => running.has(pid),
    ended: () => until(() => running.size === 0, 'the language servers have ended'),
  };
}

function server(language: string, native: string | undefined, io: Io) {
  const log = (line: object) => io.isOver() || appendFileSync(join(io.cwd, LOG), `${JSON.stringify({ language, pid: io.pid, ...line })}\n`);
  const open = new Map<string, string>();
  let root: string;
  let id = 0;
  let rest = Buffer.alloc(0);
  const asked = new Map<number, (answer: any) => void>();
  let client: any;
  let ofWorkspace: any;
  const later = new Map<number, unknown>();
  const first = new Map<string, string>();
  const checked = new Map();
  let last: string;
  /** Whether it was told that a source file moved. */
  let hasMoved = false;

  const write = (message: object) => {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message });
    io.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  };
  /** The answer's result, or with `whole` the answer itself, error and all. */
  const ask = (method: string, params: any, whole = false) => new Promise<any>(done => (asked.set(++id, (answer: any) => done(whole ? answer : answer.result)), write({ id, method, params })));

  const wordAt = ({ textDocument, position }: Asked) => {
    const line = open.get(textDocument.uri)!.split('\n')[position.line];
    return [...line.matchAll(/\w+/g)].find(m => m.index <= position.character && position.character < m.index + m[0].length)?.[0] as string;
  };
  /** TypeScript 6 and older take two more characters for line ends. */
  const linesOf = (text: string) => text.split(language === 'typescript' && !native ? /[\n\u2028\u2029]/ : '\n');
  const range = (line: number, start: number, length: number) => ({ start: { line, character: start }, end: { line, character: start + length } });
  const uses = (word: string) =>
    [...open].flatMap(([uri, text]) =>
      text.split('\n').flatMap((line: string, at: number) => [
        ...[...line.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map(m => ({ uri, range: range(at, m.index, word.length) })),
        ...[...line.matchAll(/\/\/also (.+?)\r?$/g)].map(m => ({ uri: addressOf(m[1]), range: range(0, 0, word.length) })),
      ]),
    );
  const DECLARES = /^((?:@\w+ )?(?:export )?(const|function|class|interface|def) )(\w+)/;
  /** Each declaration in the open files, with the place of its name and, as `whole`, its line. */
  const declared = () =>
    [...open].flatMap(([uri, text]) =>
      text.split('\n').flatMap((line: string, at: number) => {
        const [, before, kind, name] = DECLARES.exec(line) ?? [];
        return name ? [{ uri, name, kind: kind as Kind, line, range: range(at, before.length, name.length), whole: range(at, 0, line.length) }] : [];
      }),
    );
  const named = (word: string) => declared().filter(({ name }) => name === word);
  const lineAt = ({ uri, range }: Spot) => open.get(uri)?.split('\n')[range.start.line] ?? '';
  /** What a `//also` adds to an answer about a word on its line. */
  const also = (word: string) => [...open.values()].flatMap(text => text.split('\n').filter((line: string) => line.includes(word)).flatMap((line: string) => [...line.matchAll(/\/\/also (.+?)\r?$/g)].map(m => ({ uri: addressOf(m[1]), range: range(0, 0, word.length) }))));
  const from = (line: string, word: string) => [.../\/\/from (.+?)\r?$/.exec(line)?.slice(1) ?? []].map(path => ({ uri: addressOf(path), range: range(0, 13, word.length) }));
  const KINDS = { const: 13, function: 12, def: 12, class: 5, interface: 11 };
  const isCalled = ({ kind }: { kind: Kind }) => kind !== 'const' && kind !== 'interface';
  const item = ({ uri, name, kind, range, whole }: Declared) => ({ uri, name, kind: KINDS[kind], range: whole, selectionRange: range });
  /** The file itself calls what stands in no function. Version 7 names it by its path. */
  const fileItem = (uri: string) => ({ uri, name: native ? fileURLToPath(uri) : basename(fileURLToPath(uri)), kind: 2, range: range(0, 0, 0), selectionRange: range(0, 0, 0) });
  const callsIn = (line: string, at: number) => [...line.matchAll(/\b(\w+)\(/g)].filter(m => !/(?:function|def) $/.test(line.slice(0, m.index))).map(m => ({ name: m[1], range: range(at, m.index, m[1].length) }));
  const orNothing = <T,>(found: T[]) => ((native || language === 'python') && found.length === 0 ? null : found);

  const SEVERITY = { BAD: 1, WORSE: 1, LONG: 2, HINT: 4 };
  const problems = (uri: string, word = /\b(?:BAD|LONG|HINT)\b/g) =>
    linesOf(open.get(uri)!).flatMap((line: string, at) => {
      if (line.includes('HANG')) log({ hung: io.program!.hangs(), at: Date.now() });
      if (line.includes('GARBLE')) io.write('Garbled: yes\r\n\r\n');
      if (line.includes('CRASH')) {
        io.error(line);
        io.exit(3);
      }
      const needed = word.source.includes('BAD') ? [...line.matchAll(/(?<=\/\/needs )\w+/g)].filter(([name]) => named(name).length === 0) : [];
      const message = /\/\/says (.+?)\r?$/.exec(line)?.[1] ?? 'This is\nBAD.';
      return [...line.matchAll(word), ...needed].flatMap(({ 0: found, index }) => {
        const on = range(at, index, found.length);
        const code = /\/\/code (\d+)/.exec(line)?.[1];
        const one = { message, ...(code && { code: Number(code) }), range: found === 'LONG' ? { start: on.start, end: { line: at + 1, character: 0 } } : on, severity: SEVERITY[found as keyof typeof SEVERITY] ?? 1 };
        return line.includes('//also-bad') ? [one, { ...one, message: 'Also bad.' }] : [one];
      });
    });
  const released = async (uri: string) => {
    const isHeld = () => !io.isOver() && open.get(uri)?.includes('SLOW') && !existsSync(join(io.cwd, 'go'));
    if (!isHeld()) return;
    log({ held: uri });
    await until(() => !isHeld(), 'the test lets the answer go');
  };

  function initialize({ rootUri, initializationOptions: given, capabilities }: any) {
    root = fileURLToPath(rootUri);
    client = capabilities.textDocument;
    ofWorkspace = capabilities.workspace;
    log({ cwd: io.cwd, root, given, native, args: io.args, keepsLocal: io.program?.keepsLocal });
    if (language !== 'typescript' || native) return;
    const own = given?.tsserver?.path;
    const tsserver = own && existsSync(own) ? own : join(root, 'node_modules/typescript/lib/tsserver.js');
    const require = createRequire(import.meta.url);
    // Node runs a required file once in a process, and each server must run it.
    const load = (file: string) => {
      delete require.cache[require.resolve(file)];
      require(file);
    };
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
    if (!io.program) return;
    const python = (...args: string[]) => io.program!.python(settings?.pythonPath ?? 'python', args, root);
    let packages = null;
    try {
      // The question is pyright 1.1.414's own (GRIM-104).
      packages = JSON.parse(python('-c', 'import sys, json; json.dump(dict(path=orig_sys_path, prefix=sys.prefix), sys.stdout)'));
    } catch {
      // No such program, as pyright takes it.
    }
    log({ interpreter: settings?.pythonPath ?? null, packages });
    try {
      python('run.cjs');
    } catch {
      // No such program, as pyright takes it.
    }
  }

  /** TypeScript 6's own search, which takes each project there is when it is given no file. */
  const navto = (query: string) => [
    ...declared().filter(({ name }) => name.includes(query)).map(({ uri, name, kind, whole }) => ({ name, kind, file: fileURLToPath(uri), start: { line: whole.start.line + 1, offset: 1 }, end: { line: whole.end.line + 1, offset: whole.end.character + 1 } })),
    ...also(query).map(({ uri }) => ({ name: query, kind: 'function', file: fileURLToPath(uri), start: { line: 1, offset: 1 }, end: { line: 1, offset: 1 } })),
  ];

  const meanwhile = () => {
    for (const line of [...open.values()].flatMap(text => text.split('\n')))
      for (const [path, text] of Object.entries<string>(JSON.parse(/\/\/meanwhile (\{.+\})\r?$/.exec(line)?.[1] ?? '{}'))) writeFileSync(path, text);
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
  const actionsOf = (uri: string, text: string, kind: string, problem?: any) =>
    JSON.parse(text).filter(({ only }: Fix) => !only || only === problem?.message).map(({ title, put, top = [], at = {}, later: isLater, makes, command }: Fix) => {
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
  const commandsOnly = (actions: any[]) => (client.codeAction?.codeActionLiteralSupport ? actions : actions.map(({ title, command }) => ({ title, command })));

  const methods = {
    initialize: (params: any) => {
      initialize(params);
      const can = language === 'python' ? { workDoneProgress: true } : true;
      const all = { definitionProvider: can, hoverProvider: can, callHierarchyProvider: client.callHierarchy !== undefined, workspaceSymbolProvider: can };
            if (language === 'python') return { capabilities: { ...all, codeActionProvider: { codeActionKinds: ['quickfix'] } } };
      // Version 7 has what a move changes only for a client that says this.
      const moves = !native || ofWorkspace?.fileOperations?.willRename ? { fileOperations: { willRename: {} } } : {};
      return { capabilities: { ...all, implementationProvider: true, codeActionProvider: { resolveProvider: true }, workspace: moves } };
    },
    initialized,
    'textDocument/didOpen': ({ textDocument }: any) => {
      if (open.has(textDocument.uri)) log({ openedTwice: textDocument.uri });
      open.set(textDocument.uri, textDocument.text);
      first.set(textDocument.uri, textDocument.text);
      last = textDocument.uri;
      if (textDocument.text.includes('ASKS')) void ask('workspace/applyEdit', { edit: { changes: {} } }, true).then(({ result = 'none', error = null }) => log({ applyEdit: result, error }));
    },
    'textDocument/didChange': ({ textDocument, contentChanges }: any) => void open.set(textDocument.uri, contentChanges[0].text),
    'textDocument/didClose': ({ textDocument }: any) => void open.delete(textDocument.uri),
    'workspace/didChangeWatchedFiles': ({ changes }: { changes: { uri: string; type: number }[] }) => {
      const was = (kind: number) => changes.some(({ uri, type }) => type === kind && /\.[cm]?[jt]sx?$/i.test(uri));
      if (was(3) && was(1)) hasMoved = true;
      log({ changes: changes.map(({ uri, type }) => [fileURLToPath(uri), type]) });
    },
    'textDocument/references': (params: Asked) => (log({ position: params.position }), uses(wordAt(params))),
    'textDocument/definition': (params: Asked) => {
      const word = wordAt(params);
      const elsewhere = from(open.get(params.textDocument.uri)!.split('\n')[params.position.line], word);
      return elsewhere.length > 0 ? elsewhere : named(word).map(({ uri, range }) => ({ uri, range }));
    },
    'textDocument/hover': (params: Asked) => {
      const [one] = named(wordAt(params));
      if (!one) return null;
      const [type, doc] = [`${one.kind} ${one.name}`, /\/\/doc (.+?)\r?$/.exec(one.line)?.[1] ?? ''];
      const kind = language === 'typescript' && !native ? 'markdown' : (client.hover?.contentFormat?.[0] ?? 'plaintext');
      // In plain text version 7 puts nothing between the two.
      const value = kind === 'markdown' ? `\n\`\`\`${language}\n${type}\n\`\`\`\n${doc}` : [type, doc].join(native ? '' : '\n\n');
      return { contents: { kind, value } };
    },
    'textDocument/implementation': (params: Asked) => {
      const word = wordAt(params);
      // What is no interface implements itself.
      const itself = named(word).filter(({ kind }) => kind !== 'interface');
      return [...itself, ...declared().filter(({ line }) => new RegExp(`\\bimplements ${word}\\b`).test(line)), ...also(word)].map(({ uri, range }) => ({ uri, range }));
    },
    'textDocument/prepareCallHierarchy': (params: Asked) => {
      const { textDocument: { uri }, position: { line } } = params;
      const isImport = language === 'typescript' && open.get(uri)?.split('\n')[line].startsWith('import');
      const found = isImport ? [] : named(wordAt(params)).filter(isCalled);
      const one = found.find(one => one.uri === uri && one.range.start.line === line) ?? found[0];
      return one ? [item(one)] : null;
    },
    'callHierarchy/incomingCalls': ({ item: { name } }: { item: { name: string } }) =>
      orNothing([...open].flatMap(([uri, text]) => {
        const lines = text.split('\n').map((line: string, at: number) => [declared().find(one => one.uri === uri && one.whole.start.line === at && isCalled(one)), callsIn(line, at).filter(call => call.name === name).map(({ range }) => range)] as [Declared | undefined, Span[]]);
        const inFile = lines.filter(([by]) => !by).flatMap(([, ranges]) => ranges);
        return [
          ...lines.filter(([by, ranges]) => by && ranges.length > 0).map(([by, ranges]) => ({ from: item(by!), fromRanges: ranges })),
          ...(inFile.length > 0 ? [{ from: fileItem(uri), fromRanges: inFile }] : []),
        ];
      })),
    'callHierarchy/outgoingCalls': ({ item: { uri, range } }: { item: Spot }) => {
      const line = lineAt({ uri, range });
      return orNothing([...Map.groupBy(callsIn(line, range.start.line), call => call.name)].flatMap(([name, calls]) => {
        const elsewhere = from(line, name).map(({ uri, range }) => ({ uri, name, kind: 12, range, selectionRange: range }));
        return [...named(name).filter(isCalled).map(item), ...elsewhere].map(to => ({ to, fromRanges: calls.map(({ range }) => range) }));
      }));
    },
    'workspace/symbol': ({ query }: { query: string }) => {
      // Version 6 looks in the settings of one open file alone, and has the place of the whole declaration.
      const isSix = language === 'typescript' && !native;
      const found = declared().filter(({ uri, name }) => name.includes(query) && (!isSix || dirname(uri) === dirname(last)));
      return [
        ...found.map(({ uri, name, kind, range, whole }) => ({ name, kind: KINDS[kind], location: { uri, range: isSix ? whole : range } })),
        ...also(query).map(({ uri, range }) => ({ name: query, kind: 12, location: { uri, range } })),
      ].slice(0, native ? 256 : undefined);
    },
    'textDocument/rename': (params: Asked & { newName: string }) => {
      const word = wordAt(params);
      if (word === 'fixed') throw new Error('You cannot rename this element.');
      const { uri } = params.textDocument;
      const isImport = open.get(uri)!.split('\n')[params.position.line].startsWith('import');
      if (isImport) return { changes: { [uri]: uses(word).filter(use => use.uri === uri).map(({ range }) => ({ range, newText: `${word} as ${params.newName}` })) } };
      const ofRoot = (use: Spot) => {
        for (let at = dirname(fileURLToPath(use.uri)); ; at = dirname(at)) {
          if (existsSync(join(at, 'tsconfig.json'))) return at === root;
          if (at === dirname(at)) return false;
        }
      };
      const edits = Map.groupBy(uses(word).filter(use => language === 'python' || native || !hasMoved || ofRoot(use)), use => use.uri);
      const of = (uri: string) => edits.get(uri)!.map(use => ({ range: use.range, newText: params.newName }));
      return language === 'python'
        ? { documentChanges: [...edits.keys()].map(uri => ({ textDocument: { uri, version: null }, edits: of(uri) })) }
        : { changes: Object.fromEntries([...edits.keys()].map(uri => [uri, of(uri)])) };
    },
    'textDocument/codeAction': ({ textDocument: { uri }, context: { diagnostics, only } }: any) => {
      if (language === 'python') return [];
      meanwhile();
      const lines = linesOf(open.get(uri)!);
      const listed = (line: string, name: string) => new RegExp(`//${name} (\\[.+\\])\\r?$`).exec(line)?.[1] ?? '[]';
      // Until version 6 has checked a file that has changed, it goes by the problems it knew before, whatever it is asked.
      const old = native || checked.get(uri) === open.get(uri) ? undefined : linesOf(checked.get(uri) ?? '').flatMap((line: string) => actionsOf(uri, listed(line, 'fix'), 'quickfix', { range: FIRST }));
      checked.set(uri, open.get(uri));
      if (only.some((kind: string) => kind.startsWith('source'))) {
        const whole = lines.flatMap((line: string) => actionsOf(uri, listed(line, 'all'), 'source.organizeImports.fake'));
        const fromOld = !native && only.includes('source') ? actionsOf(uri, '[{"title":"From old problems","top":["?"]}]', 'source.fixAll.ts') : [];
        return commandsOnly([...(old ?? []), ...whole, ...fromOld]);
      }
      if (old) return commandsOnly(old);
      // It knows a problem by its place, code and message.
      const same = (one: any, { range, code, message }: any) => JSON.stringify([range, native ? 7 : 1, one.message]) === JSON.stringify([one.range, code, message]);
      const known = [...problems(uri), ...problems(uri, /\bWORSE\b/g)];
      return commandsOnly(diagnostics.flatMap((asked: any) => {
        const problem = known.find(one => same(one, asked));
        return problem ? actionsOf(uri, listed(lines[asked.range.start.line], 'fix'), 'quickfix', problem) : [];
      }));
    },
    'codeAction/resolve': (action: any) => {
      const edit = later.get(action.data);
      if (!edit) throw new Error('No Project.');
      return { ...action, edit };
    },
    'workspace/willRenameFiles': ({ files: [{ oldUri, newUri }] }: any) => {
      if (language === 'python') throw new Error('Unhandled method workspace/willRenameFiles');
      meanwhile();
      const [from, to] = [oldUri, newUri].map(uri => fileURLToPath(uri));
      const changes: Record<string, { range: Span; newText: string }[]> = {};
      const add = (uri: string, range: Span, newText: string) => (changes[uri] ??= []).push({ range, newText });
      for (const [uri, now] of open) {
        // Version 7 knows a file of another project by its first text.
        const text = native && uri !== oldUri ? first.get(uri) : now;
        const path = fileURLToPath(uri);
        text!.split('\n').forEach((line: string, at: number) => {
          const found = /from '(\.[^']*)'/.exec(line);
          if (!found) return;
          const target = `${resolve(dirname(path), found[1])}.ts`;
          const [by, named] = [path === from ? to : path, target === from ? to : target];
          if (by === path && named === target) return;
          const way = relative(dirname(by), named).replaceAll('\\', '/').replace(/\.ts$/, '');
          add(uri, range(at, found.index + 6, found[1].length), way.startsWith('.') ? way : `./${way}`);
        });
      }
      for (const [, path] of open.get(oldUri)!.matchAll(/\/\/edit (.+?)\r?$/gm)) add(addressOf(path), FIRST, '!');
      if (!native) return { changes };
      return Object.keys(changes).length > 0 ? { documentChanges: Object.entries(changes).map(([uri, edits]) => ({ textDocument: { uri, version: null }, edits })) } : null;
    },
    'textDocument/diagnostic': async ({ textDocument }: any) => {
      const items = problems(textDocument.uri).map((one: any) => ({ ...one, code: native ? 7 : 'fake' }));
      await released(textDocument.uri);
      return { kind: 'full', items };
    },
    'workspace/executeCommand': async ({ command, arguments: [name, { file, searchValue } = {}] }: any) => {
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

  async function answer(message: any) {
    if (!message.method) return asked.get(message.id)!(message);
    try {
      const result = await (methods as Record<string, ((params: any) => unknown) | undefined>)[message.method]?.(message.params);
      if (message.id !== undefined) write({ id: message.id, result: result ?? null });
    } catch (problem) {
      write({ id: message.id, error: { code: -32603, message: (problem as NodeJS.ErrnoException).message } });
    }
  }

  io.input.on('end', () => io.exit(0));
  io.input.on('data', chunk => {
    rest = Buffer.concat([rest, chunk]);
    for (;;) {
      const at = rest.indexOf('\r\n\r\n');
      if (at < 0) return;
      const end = at + 4 + Number(/Content-Length: (\d+)/.exec(rest.subarray(0, at).toString())![1]);
      if (rest.length < end) return;
      const message = JSON.parse(rest.subarray(at + 4, end).toString());
      rest = rest.subarray(end);
      answer(message);
    }
  });
}
