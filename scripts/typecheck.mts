#!/usr/bin/env node
// The type check (GRIM-277): runs TypeScript over the root tsconfig.json and
// fails on any complaint outside the files that scripts/unchecked-types.txt lists:
// tests that were renamed to TypeScript before their types were written (GRIM-652).
// That list only shrinks: a listed file with no complaint left fails too. An
// import that leads to no file is a complaint in a listed file as well, since no
// type explains it.
//
//   node scripts/typecheck.mts --tsc <TypeScript's tsc> --types <folder> --deps <folder>
//
// `--tsc` is TypeScript's compiler, the native one from
// @typescript/typescript-<platform>-<arch> or bin/tsc of the typescript
// package. `--types` is a folder holding Node's types as node/ (and, beside
// it in a node_modules above, the undici-types they import). `--deps` is the
// folder Brigade's pinned runtime packages are installed in, the one
// GRIMOIRE_DEPS_DIR names: its node_modules/ holds each package that
// brigade/deps/deps-package.json declares, with the types the package ships,
// and a type-only import of one is read from there. All three are given, never
// found, because the tree installs none of them: CI fetches them into the
// runner's temporary folder, and CONTRIBUTING.md says how to do the same by
// hand. That is also why this is not a rule of scripts/check.mjs, which runs on
// a tree with nothing beside it.
//
// **The engine's types.** A file that imports `claude-code` needs the
// declarations at .claude-plugin/types/claude-code/index.d.ts, which git
// ignores. CI has its pinned Claude Code write them (GRIM-278), and
// CONTRIBUTING.md says how to do the same by hand. Without them this refuses to
// run, so no file is ever left out.
//
// Exits 0 with no complaint, 1 on any complaint or on output it cannot read.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Options = { tsc: string; types: string; deps: string };
type Complaint = { file: string; code: string; line: string };
/** What spawnSync gives, as far as it is read here. */
type Ran = { error?: Error; signal?: string | null; status: number | null; stdout?: string | null; stderr?: string | null };
type Run = {
  args: string[];
  compile: (opts: Options) => Ran;
  exists: (path: string) => boolean;
  engineTypes: boolean;
  unchecked: string;
};
type DepsManifest = { dependencies?: Record<string, string> };

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const ENGINE_TYPES = '.claude-plugin/types/claude-code/index.d.ts';
const COMPLAINT = /^(.+?)\(\d+,\d+\): error (TS\d+): /;
const USAGE = 'node scripts/typecheck.mts --tsc <TypeScript\'s tsc> --types <folder holding node/> --deps <folder holding node_modules/>';
/** The manifest of the packages a type-only import may name. */
const DEPS_MANIFEST = 'brigade/deps/deps-package.json';
/** The files whose complaints are dropped, one path a line; # starts a comment. */
const UNCHECKED = 'scripts/unchecked-types.txt';
/** "Cannot find module", and the same for an import with no names. TypeScript reads an old .mjs name as the .mts beside it: tests/old-scripts.test.mts finds those. */
const NO_FILE = ['TS2307', 'TS2882'];

/** What tsc complained about, or why its output cannot be trusted. */
export function readResult({ error, signal, status, stdout, stderr }: Ran): { found: Complaint[]; broken?: undefined } | { broken: string[]; found?: undefined } {
  const found = [];
  const unread = [];
  for (const line of (stdout ?? '').split(/\r?\n/)) {
    const m = COMPLAINT.exec(line);
    if (m) found.push({ file: m[1], code: m[2], line });
    // An indented line explains the complaint above it.
    else if (line && !/^\s/.test(line)) unread.push(line);
  }
  // tsc exits 0 with no complaint, and 1 or 2 with some.
  const ended = status === 0 ? !found.length : (status === 1 || status === 2) && found.length > 0;
  if (!error && !signal && !unread.length && ended) return { found };
  const why = error?.message ?? signal ?? `exit ${status}`;
  return { broken: [`tsc did not finish a check (${why}).`, ...unread, ...(stderr?.trim() ? [stderr.trim()] : [])] };
}

/** The option values, or the words that say what is wrong with them. */
export function parseArgs(args: string[]): { opts: Options; wrong?: undefined } | { wrong: string; opts?: undefined } {
  const opts: Partial<Options> = {};
  for (let i = 0; i < args.length; i++) {
    const [name, inline] = args[i].split(/=(.*)/s);
    if (name !== '--tsc' && name !== '--types' && name !== '--deps') return { wrong: `Unknown argument: ${args[i]}.` };
    const value = inline ?? args[++i];
    if (!value) return { wrong: `${name} needs a value.` };
    opts[name.slice(2) as keyof Options] = value;
  }
  if (!opts.tsc || !opts.types || !opts.deps) return { wrong: '--tsc, --types and --deps are all needed.' };
  return { opts: opts as Options };
}

/**
 * One run. `compile` returns spawnSync's result, `engineTypes` says whether
 * the engine's declarations are on disk, and `unchecked` is that list's text.
 */
export function check({ args, compile, exists, engineTypes, unchecked }: Run): { ok: boolean; lines: string[] } {
  const fail = (what: string[], next: string) => ({ ok: false, lines: [...what, `NEXT: ${next}`, 'typecheck: fail'] });
  const { opts, wrong } = parseArgs(args) as { opts: Options; wrong?: string };
  if (wrong) return fail([wrong, `Usage: ${USAGE}`], 'Run it with all three options, as CONTRIBUTING.md\'s "Type check" section shows.');
  if (!exists(opts.tsc)) return fail([`No tsc at the path --tsc names.`], 'Fetch TypeScript as CONTRIBUTING.md\'s "Type check" section says, and pass its tsc.');
  if (!exists(join(opts.types, 'node', 'index.d.ts'))) return fail([`No node/index.d.ts in the folder --types names.`], 'Fetch @types/node as CONTRIBUTING.md\'s "Type check" section says, and pass the folder that holds node/.');

  if (!exists(join(opts.deps, 'node_modules'))) return fail([`No node_modules/ in the folder --deps names.`], 'Install Brigade\'s pinned runtime packages as CONTRIBUTING.md\'s "Type check" section says, and pass the folder that holds node_modules/.');
  if (!engineTypes) return fail([`No ${ENGINE_TYPES}, the types the files that import claude-code need.`], 'Have Claude Code write it, as CONTRIBUTING.md\'s "Type check" section says.');

  const result = readResult(compile(opts));
  if (result.broken) return fail(result.broken, 'Run the same tsc by hand on tsconfig.json to see what stopped it, and fix that first.');

  const listed = unchecked.split(/\r?\n/).filter(line => line && !line.startsWith('#'));
  const found = result.found.filter(f => NO_FILE.includes(f.code) || !listed.includes(f.file));
  if (found.length) {
    return fail(
      [`${found.length} TypeScript complaint${found.length === 1 ? '' : 's'}; main has none outside ${UNCHECKED}:`, ...found.map(f => `  ${f.line}`)],
      `Fix each complaint above in the code; ${UNCHECKED} only shrinks, so do not add the file to it.`,
    );
  }
  const clean = listed.filter(path => !result.found.some(f => f.file === path));
  if (clean.length) return fail([`${UNCHECKED} lists ${clean.length} with no complaint left:`, ...clean.map(path => `  ${path}`)], `Take each line above out of ${UNCHECKED}.`);
  return { ok: true, lines: [`No TypeScript complaints${listed.length ? ` outside the ${listed.length} files ${UNCHECKED} lists` : ''}.`, 'typecheck: pass'] };
}

/**
 * The root tsconfig.json, with each package the deps manifest declares read from `deps`. A config of its own, in a
 * folder of its own, so the tree is not written to.
 */
export function configFor(deps: string, manifest: DepsManifest) {
  const names = Object.keys(manifest.dependencies ?? {});
  const paths = Object.fromEntries(names.flatMap(name => [
    [name, [join(deps, 'node_modules', name)]],
    [`${name}/*`, [join(deps, 'node_modules', name, '*')]],
  ]));
  return { extends: join(ROOT, 'tsconfig.json'), compilerOptions: { paths } };
}

/** One tsc run over the root tsconfig.json, with Node's types from `types` and the pinned packages' from `deps`. */
function compile({ tsc, types, deps }: Options): Ran {
  // The typescript package's bin/tsc is a Node script; the native one is not.
  const [cmd, pre] = /\.(c|m)?js$|[\\/]bin[\\/]tsc$/.test(tsc) ? [process.execPath, [tsc]] : [tsc, []];
  const folder = mkdtempSync(join(tmpdir(), 'grimoire-typecheck-'));
  try {
    const config = join(folder, 'tsconfig.json');
    writeFileSync(config, JSON.stringify(configFor(deps, JSON.parse(readFileSync(join(ROOT, DEPS_MANIFEST), 'utf8')))));
    return spawnSync(cmd, [...pre, '-p', config, '--pretty', 'false', '--types', 'node', '--typeRoots', types], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 1 << 26,
      windowsHide: true,
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function main() {
  const { ok, lines } = check({
    args: process.argv.slice(2),
    compile,
    exists: existsSync,
    engineTypes: existsSync(join(ROOT, ENGINE_TYPES)),
    unchecked: readFileSync(join(ROOT, UNCHECKED), 'utf8'),
  });
  console.log(lines.join('\n'));
  return ok ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
