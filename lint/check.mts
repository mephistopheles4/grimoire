// The test-hygiene lint (GRIM-554): ESLint, with lint/eslint.config.mts, over every file the tests are made of. It never
// fixes a file.
//
//   node lint/check.mts     exits 0 when clean, 1 on anything else; takes no argument
//
// ESLint and its TypeScript parser are the pinned ones in tests/container/lint/, installed with npm ci --ignore-scripts
// into the folder GRIMOIRE_LINT_DIR names: athanor's image and CI's linux and node24 jobs set it (CONTRIBUTING.md, "The
// test-hygiene lint", says how to install them by hand). They are loaded by path from there, as Brigade loads its
// packages, so nothing here imports a package by name.
//
// It first lints the canary (lint/canary.mts) and refuses unless each case reports what it should: each way to wait by
// the clock caught in its family, each clean case let by, each read of shipped code found, and a disable comment reported
// while its rule still holds. Then it lints the tests, and refuses on any message, a warning included, on a read of shipped
// code that lint/reads-source.mts does not pair with its test, and on a pair there that no test reads any more.
import { createRequire } from 'node:module';
import { join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { configFor, FILES } from './eslint.config.mts';
import { makeRecorder, type FileRecord, type Piece } from './hygiene.mts';
import { CAUGHT, DISABLED, FILES_THERE, NOT_READ, PASSED, READ, READ_THROUGH } from './canary.mts';
import { isShippedCode, READS_SOURCE, SEEN_FILE, shippedCode } from './reads-source.mts';

/** What the lint reads of ESLint. Its own types are not in this tree: the lint is locked in tests/container/lint/. */
type Message = { line: number; message: string; fatal?: boolean; ruleId?: string | null };
type LintResult = { filePath: string; messages: Message[] };
type Linter = { lintText: (code: string, options: { filePath: string }) => Promise<LintResult[]>; lintFiles: (patterns: string[]) => Promise<LintResult[]> };
type Loaded = { ESLint: new (options: Record<string, unknown>) => Linter; tsParser: unknown; why?: undefined };
/** A read of our own file as text, by a test. */
type Read = { line: number; file: string };

const REPO = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

export const NEXT = {
  argument: 'NEXT: Run node lint/check.mts with no argument; it never fixes, so fix each finding by hand.',
  missing: 'NEXT: Run the check with athanor (athanor run check), whose image has the lint; or install tests/container/lint/ as CONTRIBUTING.md ("The test-hygiene lint") says and set GRIMOIRE_LINT_DIR to that folder.',
  canary: 'NEXT: A rule no longer reports what lint/canary.mts expects, as a package bump or a config edit can do. Read the lines above, and change the rule or the config, not the canary, unless the guard is meant to change.',
  findings: 'NEXT: Fix each finding above as its own NEXT says; no comment lifts a rule. If nothing else can show the claim, stop and bring the test to the owner.',
  source: "NEXT: Run the code and check what comes of it (CONTRIBUTING.md, \"Test what the code does\"); if only the text can show the rule, ask the owner for a yes to this pair by name before you add it to lint/reads-source.mts.",
  stale: 'NEXT: Take the pair out of READS_SOURCE in lint/reads-source.mts.',
  unread: 'NEXT: Put the file back under FILES in lint/eslint.config.mts; the lint must cover it.',
};

/** ESLint and the TypeScript parser, from the folder GRIMOIRE_LINT_DIR names, or why they cannot be loaded. */
export async function loadLint(dir = process.env.GRIMOIRE_LINT_DIR?.trim()): Promise<Loaded | { ESLint?: undefined; tsParser?: undefined; why: string }> {
  if (!dir) return { why: 'GRIMOIRE_LINT_DIR is not set, so the locked lint cannot be found' };
  const from = createRequire(join(dir, 'package.json'));
  try {
    const { ESLint } = await import(pathToFileURL(from.resolve('eslint')).href);
    const tsParser = await import(pathToFileURL(from.resolve('@typescript-eslint/parser')).href);
    return { ESLint, tsParser };
  } catch {
    return { why: 'GRIMOIRE_LINT_DIR does not hold the locked eslint and @typescript-eslint/parser' };
  }
}

/** The shipped files one read's path names. */
export function filesOf(rel: string, pieces: Piece[], shipped: string[]) {
  if (pieces.includes(null)) return [];
  // A path that only starts at a file, such as `dirname(script)`, names folders, not that file.
  const names = (pieces as Exclude<Piece, null>[]).flatMap(one => (typeof one === 'string' ? [one] : SEEN_FILE.test(one.start!) ? [] : [one.start!]));
  const found = new Set<string>();
  for (const name of names.filter((one: string) => SEEN_FILE.test(one))) {
    // The folders named beside the file tell which of two files with one name it is.
    const folders = names.flatMap((one: string) => one.split('/')).filter((part: string) => /^[\w-]+$/.test(part) && part !== 'utf8');
    const tail = name.replace(/^(?:\.{0,2}\/)+/, '');
    const same = shipped.filter((file: string) => file === tail || file.endsWith(`/${tail}`));
    const named = (file: string) => folders.filter((part: string) => file.split('/').includes(part)).length;
    const best = Math.max(0, ...same.map(named));
    const near = same.filter((file: string) => file === `${posix.dirname(rel)}/${tail}`);
    const read = best > 0 ? same.filter((one: string) => named(one) === best) : near.length > 0 ? near : same;
    // Each skill has a SKILL.md: where the folders name no one of them, it is a copy the test made or a list of them all.
    if (read.length > 1 && tail.endsWith('.md')) continue;
    for (const file of read) found.add(file);
  }
  return [...found];
}

/** The names a module's imported names stand for, from the record of the tests/ module that gives each, three deep at most. */
export function expand(rel: string, pieces: Piece[], records: Map<string, FileRecord>, depth = 0): Piece[] {
  return pieces.flatMap(one => {
    if (one === null || typeof one === 'string') return [one];
    if (one.start !== undefined) return expand(rel, [one.start], records, depth).map(p => (p === null ? null : typeof p === 'string' ? { start: p } : p));
    const path = posix.join(posix.dirname(rel), one.from);
    const value = depth < 3 && path.startsWith('tests/') ? records.get(path)?.values.get(one.name) : undefined;
    return value ? expand(path, value, records, depth + 1) : [];
  });
}

/** Each test file's reads of shipped files, with their lines: its own, its tests/ helpers' own, and its calls of their read helpers. */
export function readsOf(records: Map<string, FileRecord>, shipped: string[]) {
  const out = new Map<string, Read[]>();
  for (const [rel, record] of records) {
    if (!/^(?:tests|brigade)\/.*\.test\.(?:mjs|mts|ts|tsx)$/.test(rel)) continue;
    const reads: Read[] = [];
    const resolve = (at: string, names: Piece[]) => filesOf(at, expand(at, names, records), shipped);
    for (const { line, names } of record.reads) for (const file of resolve(rel, names)) reads.push({ line, file });
    for (const [local, { from, imported }] of record.imports) {
      const path = posix.join(posix.dirname(rel), from);
      const helper = path.startsWith('tests/') ? records.get(path) : undefined;
      if (!helper) continue;
      const line = record.calls.find(c => c.name === local)?.line ?? 1;
      // The helper's own reads count for each test that imports it, once.
      if (![...record.imports.values()].slice(0, [...record.imports.keys()].indexOf(local)).some(o => o.from === from)) {
        for (const read of helper.reads) for (const file of resolve(path, read.names)) reads.push({ line, file });
      }
      if (helper.helpers.has(imported)) for (const call of record.calls.filter(c => c.name === local)) for (const file of resolve(rel, call.names)) reads.push({ line: call.line, file });
    }
    out.set(rel, reads);
  }
  return out;
}

const familyOf = (m: Message) => /test-hygiene\/(\w+):/.exec(m.message)?.[1] ?? (m.fatal ? 'parse' : m.ruleId ?? 'inline-config');

/** The lint's messages as unique `file:line family` findings, with their text. */
function findingsIn(results: LintResult[]) {
  const seen = new Map<string, Read & { family: string; text: string }>();
  for (const r of results) {
    const file = r.filePath.slice(REPO.length + 1).split(/[\\/]/).join('/');
    for (const m of r.messages) {
      const family = familyOf(m);
      const key = `${file}:${m.line} ${family}`;
      if (!seen.has(key)) seen.set(key, { file, line: m.line, family, text: `${file}:${m.line} ${m.message}` });
    }
  }
  return [...seen.values()];
}

/** The canary's problems: each case that does not report what it should. */
async function canaryProblems(ESLint: Loaded['ESLint'], tsParser: unknown) {
  const records = new Map<string, FileRecord>();
  const lint = new ESLint({ cwd: REPO, overrideConfigFile: true, overrideConfig: configFor({ tsParser, recorder: makeRecorder(records) }), fix: false });
  const problems: string[] = [];
  const shipped = FILES_THERE.filter(isShippedCode);
  // Every case as each ending a test may have, so a file set, a parser or a pattern that knows one alone fails here.
  for (const end of ['mjs', 'mts']) {
    const at = join(REPO, 'tests', `a.test.${end}`);
    const say = (text: string) => problems.push(`canary .${end} ${text}`);
    const found = async (code: string) => findingsIn(await lint.lintText(code, { filePath: at }));
    const families = async (code: string) => [...new Set((await found(code)).map(f => f.family))];
    for (const [what, family, code] of CAUGHT) {
      // One finding, on one line, of its family: a rule that reports twice or on another line fails too.
      const got = (await found(code)).map(f => `${f.line} ${f.family}`);
      if (got.length !== 1 || !got[0].endsWith(` ${family}`)) say(`${what}: expected one [${family}], got [${got.join(', ')}]`);
    }
    for (const [what, code] of PASSED) {
      const got = await families(code);
      if (got.length) say(`${what}: expected nothing, got [${got.join(', ')}]`);
    }
    const reads = async (code: string, helper?: string) => {
      records.clear();
      if (helper) await lint.lintText(helper, { filePath: join(REPO, 'tests', `h.${end}`) });
      await lint.lintText(code.replace('./h.mjs', `./h.${end}`), { filePath: at });
      return [...new Set((readsOf(records, shipped).get(`tests/a.test.${end}`) ?? []).map(r => r.file))].sort();
    };
    for (const [what, code, file] of READ) {
      const got = await reads(code);
      if (got.join() !== file) say(`${what}: expected a read of ${file}, got [${got.join(', ')}]`);
    }
    for (const [what, code, helper, file] of READ_THROUGH) {
      const got = await reads(code, helper);
      if (got.join() !== file) say(`${what}: expected a read of ${file}, got [${got.join(', ')}]`);
    }
    for (const [what, code] of NOT_READ) {
      const got = await reads(code);
      if (got.length) say(`${what}: expected no read, got [${got.join(', ')}]`);
    }
    // One case in each other place whose files the config names, so a file set there that lost an ending fails too.
    for (const path of [`brigade/service/a.test.${end}`, `brigade/service/a.${end}`]) {
      const got = findingsIn(await lint.lintText(CAUGHT[0][2], { filePath: join(REPO, path) })).map(f => f.family);
      if (got.join() !== CAUGHT[0][1]) say(`${path}: expected [${CAUGHT[0][1]}], got [${got.join(', ')}]`);
    }
    const disabled = await families(DISABLED);
    if (disabled.sort().join() !== 'inline-config,timer') say(`a disable comment: expected [inline-config, timer], got [${disabled.sort().join(', ')}]`);
  }
  return problems;
}

const fail = (out: string[], why: keyof typeof NEXT) => ({ ok: false, out: [...out, NEXT[why]] });

/** The whole check; returns what to print and whether it passed. */
export async function check(args: string[] = [], env: NodeJS.ProcessEnv = process.env): Promise<{ ok: boolean; out: string[] }> {
  if (args.length) return fail([`REFUSED lint/argument: this check takes no argument (got ${args.join(' ')})`], 'argument');
  const { ESLint, tsParser, why } = await loadLint(env.GRIMOIRE_LINT_DIR?.trim()) as Omit<Loaded, 'why'> & { why?: string };
  if (why) return fail([`REFUSED lint/missing: ${why}`], 'missing');
  const canary = await canaryProblems(ESLint, tsParser);
  if (canary.length) return fail([...canary, 'REFUSED lint/canary: the canary did not report what it should'], 'canary');

  const records = new Map<string, FileRecord>();
  const lint = new ESLint({ cwd: REPO, overrideConfigFile: true, overrideConfig: configFor({ tsParser, recorder: makeRecorder(records) }), fix: false });
  const results = await lint.lintFiles(FILES);
  const linted = new Set(results.map(r => r.filePath.slice(REPO.length + 1).split(/[\\/]/).join('/')));
  const unread = ['tests/old-scripts.test.mts', 'tests/incantation-listen-fixture.mts', 'brigade/service/fake-agent.mts', 'brigade/set-roster.test.ts'].filter(rel => !linted.has(rel));
  if (unread.length) return fail([`REFUSED lint/unread: not linted: ${unread.join(', ')}`], 'unread');
  const found = findingsIn(results);
  if (found.length) return fail([...found.map(f => f.text), `REFUSED lint/findings: ${found.length} finding(s)`], 'findings');

  const reads = readsOf(records, shippedCode());
  const isNamed = (rel: string, file: string) => Object.hasOwn(READS_SOURCE[rel] ?? {}, file);
  const fresh = [...reads].flatMap(([rel, list]) => list.filter(r => !isNamed(rel, r.file)).map(r => `${rel}:${r.line} test-hygiene/source: reads ${r.file} as text`));
  const stale = Object.entries(READS_SOURCE).flatMap(([rel, pairs]) => Object.keys(pairs).filter(file => !reads.get(rel)?.some(r => r.file === file)).map(file => `${rel}: ${file}`));
  // Both at once, so neither hides the other.
  const out = [];
  if (fresh.length) out.push(...[...new Set(fresh)], `REFUSED lint/source: ${new Set(fresh).size} read(s) of our own code or a prompt as text`, NEXT.source);
  if (stale.length) out.push(...stale, `REFUSED lint/stale: READS_SOURCE names ${stale.length} pair(s) that no test reads now`, NEXT.stale);
  if (out.length) return { ok: false, out };
  return { ok: true, out: [`lint: pass (${linted.size} files)`] };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { ok, out } = await check(process.argv.slice(2));
  process.stdout.write(`${out.join('\n')}\n`);
  process.exitCode = ok ? 0 : 1;
}
