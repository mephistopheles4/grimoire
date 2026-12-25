// The test-hygiene lint (GRIM-554): Oxlint (GRIM-686), with lint/oxlint.config.mts, over every file the tests are made
// of. It never fixes a file.
//
//   node lint/check.mts     exits 0 when clean, 1 on anything else; takes no argument
//
// Oxlint and the package that holds ESLint's own rules for it are the pinned ones in tests/container/lint/, installed with
// npm ci --ignore-scripts into the folder GRIMOIRE_LINT_DIR names: athanor's image and CI's linux and node24 jobs set it
// (CONTRIBUTING.md, "The test-hygiene lint", says how to install them by hand). They are found by path there, as Brigade
// loads its packages, so nothing here imports a package by name.
//
// Oxlint is run by its command line, as it has no library. Each run writes its config into a temporary folder, reads the
// findings from Oxlint's JSON, and reads what the recorder in lint/hygiene.mts noted from a file beside the config. Every
// file must have such a record, since Oxlint says nothing of a file it passes over. Oxlint obeys a suppressions file in the
// folder it runs in, and has no setting against it, so the check refuses one.
//
// It first lints the canary (lint/canary.mts), each case in a file of its own under a second temporary folder, and refuses
// unless each case reports what it should: each way to wait by the clock caught in its family, each clean case let by,
// each read of shipped code found, and each comment that tries to lift a rule refused. Then it lints the tests, and
// refuses on any message, a warning included, on a read of shipped code that lint/reads-source.mts does not pair with its
// test, and on a pair there that no test reads any more.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configFor, isTestFile, MUST_READ } from './oxlint.config.mts';
import { recordsIn, say, type FileRecord, type Piece } from './hygiene.mts';
import { CAST, CAUGHT, DISABLED, FILES_THERE, NOT_READ, PASSED, READ, READ_THROUGH, TYPED } from './canary.mts';
import { isShippedCode, READS_SOURCE, SEEN_FILE, shippedCode } from './reads-source.mts';

/** What the lint reads of Oxlint's JSON. */
type Diagnostic = { filename?: string; message: string; code?: string; labels: { span: { line: number } }[] };
/** The two parts of the locked lint, by path. */
type Lint = { oxlint: string; eslintRules: string; why?: undefined };
/** A read of our own file as text, by a test. */
type Read = { line: number; file: string };
type Finding = Read & { family: string; text: string };
/** What one run found, and what the recorder noted, by file. */
type Ran = { found: Finding[]; records: Map<string, FileRecord> };

/** Oxlint's own list of findings to keep quiet about. */
const SUPPRESSIONS = 'oxlint-suppressions.json';
const REPO = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

export const NEXT = {
  argument: 'NEXT: Run node lint/check.mts with no argument; it never fixes, so fix each finding by hand.',
  missing: 'NEXT: Run the check with athanor (athanor run check), whose image has the lint; or install tests/container/lint/ as CONTRIBUTING.md ("The test-hygiene lint") says and set GRIMOIRE_LINT_DIR to that folder.',
  canary: 'NEXT: A rule no longer reports what lint/canary.mts expects, as a package bump or a config edit can do. Read the lines above, and change the rule or the config, not the canary, unless the guard is meant to change.',
  findings: 'NEXT: Fix each finding above as its own NEXT says; no comment lifts a rule. If nothing else can show the claim, stop and bring the test to the owner.',
  source: "NEXT: Run the code and check what comes of it (CONTRIBUTING.md, \"Test what the code does\"); if only the text can show the rule, ask the owner for a yes to this pair by name before you add it to lint/reads-source.mts.",
  stale: 'NEXT: Take the pair out of READS_SOURCE in lint/reads-source.mts.',
  unread: 'NEXT: Put the file back under FILES in lint/oxlint.config.mts, or find why Oxlint passed over it; where it was moved or removed, name another of its kind in MUST_READ there.',
  suppressions: `NEXT: Delete ${SUPPRESSIONS} and fix each finding it held; no file lifts a rule.`,
  broken: 'NEXT: Read the lines above. Install tests/container/lint/ again if a package is damaged; after a bump, fit lint/check.mts to what Oxlint prints now.',
};

/** Oxlint and ESLint's own rules for it, in the folder GRIMOIRE_LINT_DIR names, or why they cannot be found. */
export function findLint(dir = process.env.GRIMOIRE_LINT_DIR?.trim()): Lint | { why: string } {
  if (!dir) return { why: 'GRIMOIRE_LINT_DIR is not set, so the locked lint cannot be found' };
  const from = createRequire(join(dir, 'package.json'));
  try {
    return { oxlint: join(dirname(from.resolve('oxlint/package.json')), 'bin', 'oxlint'), eslintRules: from.resolve('oxlint-plugin-eslint') };
  } catch {
    return { why: 'GRIMOIRE_LINT_DIR does not hold the locked oxlint and oxlint-plugin-eslint' };
  }
}

const familyOf = (m: Diagnostic) => /test-hygiene\/(\w+):/.exec(m.message)?.[1] ?? m.code ?? 'parse';

/** One run of Oxlint in `root` over `files`, whatever an ignore file or a config beside them says; its findings unique by file, line and family; or why its output cannot be trusted. */
function run({ oxlint, eslintRules }: Lint, root: string, files: string[]): Ran | { broken: string } {
  const folder = mkdtempSync(join(tmpdir(), 'grimoire-lint-'));
  try {
    const config = join(folder, 'oxlint.json');
    const records = join(folder, 'records.jsonl');
    writeFileSync(config, JSON.stringify(configFor({ root, eslintRules, records })));
    writeFileSync(records, '');
    const r = spawnSync(process.execPath, [oxlint, '--config', config, '--disable-nested-config', '--format', 'json', '--no-ignore', ...files], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 300_000, windowsHide: true });
    const said = `${r.error?.message ?? r.signal ?? `exit ${r.status}`}\n${r.stderr}${r.stdout}`.trim().slice(0, 4000);
    if (r.status !== 0 && r.status !== 1) return { broken: said };
    try {
      const { diagnostics } = JSON.parse(r.stdout) as { diagnostics: Diagnostic[] };
      const noted = recordsIn(readFileSync(records, 'utf8'));
      const seen = new Map<string, Finding>();
      const add = (one: Finding) => {
        const key = `${one.file}:${one.line} ${one.family}`;
        if (!seen.has(key)) seen.set(key, one);
      };
      for (const m of diagnostics) {
        const file = (m.filename ?? '').split(/[\\/]/).join('/');
        const line = m.labels[0]?.span.line ?? 1;
        add({ file, line, family: familyOf(m), text: `${file}:${line} ${m.message}` });
      }
      for (const [file, { directives }] of noted) for (const { line, text } of directives) add({ file, line, family: 'comment', text: `${file}:${line} ${say('comment', `a comment that sets a rule: ${text}`)}` });
      // An exit that says "failed" with nothing found is no result to trust.
      if (r.status === 1 && seen.size === 0) return { broken: said };
      return { found: [...seen.values()], records: noted };
    } catch (error) {
      return { broken: `${(error as Error).message}\n${said}` };
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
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

/** The canary's problems: each case that does not report what it should. Each case is a file, linted in one run. */
function canaryProblems(lint: Lint): string[] | { broken: string } {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'grimoire-canary-')));
  try {
    const files: string[] = [];
    const checks: ((ran: Ran) => string | undefined)[] = [];
    const write = (rel: string, code: string) => {
      mkdirSync(join(root, dirname(rel)), { recursive: true });
      writeFileSync(join(root, rel), code);
      if (isTestFile(rel)) files.push(rel);
    };
    // A config and an ignore file beside the tests that would let every case by: neither may count.
    write('tests/.oxlintrc.json', JSON.stringify({ ignorePatterns: ['**'], rules: {} }));
    for (const name of ['.gitignore', '.eslintignore']) write(name, '*\n');
    let count = 0;
    /** Writes one case, and keeps its check for after the run. A case with no record was not linted, so it shows nothing. */
    const plant = (end: string, what: string, code: string, check: (found: Finding[], reads: string) => string | undefined, { helper, at }: { helper?: string; at?: string } = {}) => {
      const folder = `tests/c${count++}`;
      const rel = at ?? `${folder}/a.test.${end}`;
      if (helper) write(`${folder}/h.${end}`, helper);
      write(rel, code.replace('./h.mjs', `./h.${end}`));
      checks.push(({ found, records }) => {
        const wrong = records.has(rel) ? check(found.filter(f => f.file === rel), [...new Set((readsOf(records, shipped).get(rel) ?? []).map(r => r.file))].sort().join()) : 'it was not linted';
        return wrong && `canary .${end} ${what}: ${wrong}`;
      });
    };
    const shipped = FILES_THERE.filter(isShippedCode);
    const families = (found: Finding[]) => [...new Set(found.map(f => f.family))].sort().join(', ');
    // Every case as each ending a test may have, so a file set or a pattern that knows one alone fails here.
    for (const end of ['mjs', 'mts']) {
      // One finding, on one line, of its family: a rule that reports twice or on another line fails too.
      const one = (family: string) => (found: Finding[]) => (found.length === 1 && found[0].family === family ? undefined : `expected one [${family}], got [${found.map(f => `${f.line} ${f.family}`).join(', ')}]`);
      for (const [what, family, code] of CAUGHT) plant(end, what, code, one(family));
      if (end === 'mts') for (const [what, family, code] of CAST) plant(end, what, code, one(family));
      for (const [what, code] of [...PASSED, ...(end === 'mts' ? TYPED : [])]) plant(end, what, code, found => (found.length ? `expected nothing, got [${families(found)}]` : undefined));
      const read = (file: string) => (_: Finding[], got: string) => (got === file ? undefined : `expected a read of ${file}, got [${got}]`);
      for (const [what, code, file] of READ) plant(end, what, code, read(file));
      for (const [what, code, helper, file] of READ_THROUGH) plant(end, what, code, read(file), { helper });
      for (const [what, code] of NOT_READ) plant(end, what, code, (_, got) => (got ? `expected no read, got [${got}]` : undefined));
      // One case in each other place whose files the config names, so a file set there that lost an ending fails too.
      for (const at of [`brigade/service/a.test.${end}`, `brigade/service/a.${end}`]) plant(end, at, CAUGHT[0][2], one(CAUGHT[0][1]), { at });
      for (const [what, expected, code] of DISABLED) plant(end, what, code, found => (families(found) === expected ? undefined : `expected [${expected}], got [${families(found)}]`));
    }
    const ran = run(lint, root, files);
    if ('broken' in ran) return ran;
    return checks.map(check => check(ran)).filter(one => one !== undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const fail = (out: string[], why: keyof typeof NEXT) => ({ ok: false, out: [...out, NEXT[why]] });

/** The whole check; returns what to print and whether it passed. */
export async function check(args: string[] = [], env: NodeJS.ProcessEnv = process.env): Promise<{ ok: boolean; out: string[] }> {
  if (args.length) return fail([`REFUSED lint/argument: this check takes no argument (got ${args.join(' ')})`], 'argument');
  const lint = findLint(env.GRIMOIRE_LINT_DIR?.trim());
  if (lint.why !== undefined) return fail([`REFUSED lint/missing: ${lint.why}`], 'missing');
  if (existsSync(join(REPO, SUPPRESSIONS))) return fail([`REFUSED lint/suppressions: ${SUPPRESSIONS} hides findings from this check`], 'suppressions');
  const broken = (why: string) => fail([why, 'REFUSED lint/broken: Oxlint gave no result that can be read'], 'broken');
  const canary = canaryProblems(lint);
  if ('broken' in canary) return broken(canary.broken);
  if (canary.length) return fail([...canary, 'REFUSED lint/canary: the canary did not report what it should'], 'canary');

  const files = ['tests', 'brigade'].flatMap(folder => readdirSync(join(REPO, folder), { recursive: true, encoding: 'utf8' }).map(rel => `${folder}/${rel.split(/[\\/]/).join('/')}`)).filter(isTestFile);
  const ran = run(lint, REPO, files);
  if ('broken' in ran) return broken(ran.broken);
  const { found, records } = ran;
  // Findings first: a file that does not parse has a finding and no record.
  if (found.length) return fail([...found.map(f => f.text), `REFUSED lint/findings: ${found.length} finding(s)`], 'findings');
  const unread = [...new Set([...files, ...MUST_READ])].filter(rel => !records.has(rel));
  if (unread.length) return fail([`REFUSED lint/unread: not linted: ${unread.join(', ')}`], 'unread');

  const reads = readsOf(records, shippedCode());
  const isNamed = (rel: string, file: string) => Object.hasOwn(READS_SOURCE[rel] ?? {}, file);
  const fresh = [...reads].flatMap(([rel, list]) => list.filter(r => !isNamed(rel, r.file)).map(r => `${rel}:${r.line} test-hygiene/source: reads ${r.file} as text`));
  const stale = Object.entries(READS_SOURCE).flatMap(([rel, pairs]) => Object.keys(pairs).filter(file => !reads.get(rel)?.some(r => r.file === file)).map(file => `${rel}: ${file}`));
  // Both at once, so neither hides the other.
  const out = [];
  if (fresh.length) out.push(...[...new Set(fresh)], `REFUSED lint/source: ${new Set(fresh).size} read(s) of our own code or a prompt as text`, NEXT.source);
  if (stale.length) out.push(...stale, `REFUSED lint/stale: READS_SOURCE names ${stale.length} pair(s) that no test reads now`, NEXT.stale);
  if (out.length) return { ok: false, out };
  return { ok: true, out: [`lint: pass (${records.size} files)`] };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { ok, out } = await check(process.argv.slice(2));
  process.stdout.write(`${out.join('\n')}\n`);
  process.exitCode = ok ? 0 : 1;
}
