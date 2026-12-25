// Rule 6 of scripts/check.mjs. Locked dependencies only — the claim that script opens with.
//
// The repository once took no dependency at all, and this rule held that. The
// owner lifted the stance (GRIM-519, the lead's decisions 144 and 145): a
// package may now come in, but only pinned, locked and installed with npm ci,
// with nothing that runs at install.
//
// Two ways in, so two rules. A manifest is a package.json, and passes only with
// its package-lock.json beside it, with no install or lifecycle script in the
// manifest and no package in the lock that has one. At a plugin root it may
// declare no dependency at all: the engine installs a plugin root that holds a
// manifest and a lockfile, so packages there would install into every session
// (decision 145). Those go in a locked folder of their own, as brigade/deps/
// does with its deps-package.json and deps-package-lock.json. Every other
// manifest or lockfile name fails. A bare specifier — an import path that is
// neither relative nor a node builtin — passes only when it names a package
// that such a manifest, or a deps-package.json with its lock beside it,
// declares.
//
// Say the width, twice over. The rule reads every suffix the Claude Code
// engine loads a mod's module from — .ts, .tsx, .jsx, .js, .mjs, .cjs, .mts
// and .cts — which covers Node's own as well. It does not read HTML, so the
// inline script in lib/template.html is not scanned — a dynamic import there
// would pass. That file loads in a browser from a file: URL and has nowhere to
// resolve a bare specifier from, so the gap is stated rather than closed. A
// TypeScript `/// <reference types="..." />` line is a comment to this rule
// and is not read either.
//
// Within a file it reads string literals: a from-clause, a side-effect import,
// a dynamic import and a require. A computed path cannot be read here and is
// not flagged, which is how build-pages.mjs and render.mjs both reach the
// shared module. Neither rule can skip, so neither has a note to print.

import { lstatSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { caseTwin } from './case.mts';
import { shown } from './printable.mts';
import { CODE, foldsTo, isContainerConfig, pathsIn, underMod } from './shipped.mts';
import { walk } from './tree.mts';

/** What is wrong with a file, and the words that say how to put it right. */
type Problem = { problem: string; fix: string };
/** A JSON object as it is on disk: no field is known to hold what it should until a rule has read it. */
type Manifest = Record<string, unknown>;

const MANIFESTS = new Set([
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'bun.lock',
  'bun.lockb',
]);
// In any case, too: the engine installs packages when the plugin root holds a
// manifest and a lockfile, and an install that folds case finds Package.json.
const isManifest = (name: string) => MANIFESTS.has(name) || [...MANIFESTS].some(m => caseTwin(name, m));
//
// Only the exact lowercase root `package.json` is exempted, and only when it is
// it has no lock beside it and is scripts-only: private, with no dependencies
// and no lifecycle scripts that an install step could run (GRIM-535). A case
// twin is refused.
const ROOT_PKG_KEYS = new Set(['name', 'private', 'description', 'scripts']);
const LIFECYCLE_SCRIPTS = new Set([
  'preinstall', 'install', 'postinstall',
  'prepare', 'preprepare', 'postprepare',
  'prepublish', 'prepublishOnly', 'publish', 'postpublish',
  'prepack', 'pack', 'postpack',
  'preuninstall', 'uninstall', 'postuninstall',
  'dependencies',
]);

function rootPackageProblem(f: string): Problem | null {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return { problem: 'does not parse as JSON', fix: 'make it valid JSON, an object' };
  }
  if (!isObject(parsed)) return { problem: 'is not a JSON object', fix: 'make it an object' };
  const extra = Object.keys(parsed).filter(k => !ROOT_PKG_KEYS.has(k));
  if (extra.length) {
    return {
      problem: `holds disallowed key(s) (${extra.map(k => `"${shown(k)}"`).join(', ')})`,
      fix: 'keep only "name", "private", "description", and "scripts"',
    };
  }
  if (parsed.private !== true) {
    return { problem: 'must set "private": true', fix: 'set "private": true' };
  }
  if (Object.hasOwn(parsed, 'name') && typeof parsed.name !== 'string') {
    return { problem: 'has a non-string "name"', fix: 'set "name" to a string' };
  }
  if (Object.hasOwn(parsed, 'description') && typeof parsed.description !== 'string') {
    return { problem: 'has a non-string "description"', fix: 'set "description" to a string' };
  }
  if (Object.hasOwn(parsed, 'scripts')) {
    if (!isObject(parsed.scripts)) {
      return { problem: 'has a non-object "scripts"', fix: 'set "scripts" to an object of command strings' };
    }
    for (const [k, v] of Object.entries(parsed.scripts)) {
      if (LIFECYCLE_SCRIPTS.has(k)) {
        return { problem: `defines lifecycle script "${shown(k)}"`, fix: 'remove lifecycle scripts from "scripts"' };
      }
      if (typeof v !== 'string') {
        return { problem: `has a non-string script "${shown(k)}"`, fix: 'set each script value to a string' };
      }
    }
  }
  return null;
}

// athanor reads its configuration from a root athanor.json, which is not a
// manifest, and the hold on the image build below reads that file. A file named
// exactly `athanor.json`, in that case, at the root, whose top level is an
// object, is the configuration. What is inside is athanor's to validate, and it
// exits 125 on a key it does not know, with one exception: the folder the image
// build receives. The build has network
// access and takes the tracked files under the folder the `context` key names,
// as they are in the working tree, uncommitted edits included, and a branch
// sets the key. So the two keys that choose that folder must be present and
// hold today's values, and `inputs`, which adds files from outside it, is
// refused (issue 362, the owner's decision on the data review). Both keys are
// required, not only checked when present: athanor takes a missing `context`
// from wherever a linked Dockerfile really is. For the same reason a symbolic
// link at the folder or the Dockerfile is refused below; athanor follows links
// before it uses either path, so the strings alone prove nothing. A duplicate
// key only hides an earlier copy of the same name, and JSON.parse decodes
// escapes before the key is tested, as athanor's own parser does. The pin runs
// inside the check, after athanor has built the image from the branch, so on a
// branch nobody has read it holds what merges and not that run.
const BUILD_FOLDER: Record<'dockerfile' | 'context', string> = { dockerfile: 'tests/container/Dockerfile', context: 'tests/container' };
const isObject = (v: unknown): v is Manifest => typeof v === 'object' && v !== null && !Array.isArray(v);
// Why a root athanor.json is not the accepted one and what to do about it, or
// null when it is accepted. "Delete it" is the wrong fix for the configuration,
// so each problem names its own.
function athanorConfigProblem(f: string): Problem | null {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    // No parser text: Node's message quotes a window of the file, and a window
    // that starts after a home root has no root for the mask to find.
    return { problem: 'does not parse as JSON', fix: 'make it valid JSON, an object' };
  }
  if (!isObject(parsed)) return { problem: 'is not a JSON object', fix: 'make it an object' };
  const wrong = [
    ...(Object.keys(BUILD_FOLDER) as (keyof typeof BUILD_FOLDER)[]).filter(k => !Object.hasOwn(parsed, k) || parsed[k] !== BUILD_FOLDER[k]),
    ...(Object.hasOwn(parsed, 'inputs') ? ['inputs'] : []),
  ];
  if (wrong.length) {
    return {
      problem: `does not keep the image build to ${BUILD_FOLDER.context}/ (${wrong.map(k => `"${k}"`).join(', ')}), and the build, which has network access, receives the tracked files under the folder it names, uncommitted edits included`,
      fix: `set "dockerfile" to ${BUILD_FOLDER.dockerfile} and "context" to ${BUILD_FOLDER.context}, and remove "inputs"`,
    };
  }
  return null;
}

// Package-manager settings files, anywhere and in any case (issue 366). npm
// reads a .npmrc in the folder it runs from, so a branch's file could point a
// fetch at another registry; CI's fetches run outside the checkout, and this
// keeps the file off main. Nothing here runs Yarn: .yarnrc.yml is refused on
// the issue's ask. .yarnrc, .pnpmfile.cjs and bunfig.toml are not refused;
// they are an open issue of the threat model. .gitignore lists both names, so
// the walk skips a contributor's own copy and rule 2b fails a force-added one;
// this rule fires when a branch drops those ignore lines. The walk's ignore
// reader is case-sensitive, so on a checkout that folds case a contributor's
// .NPMRC is ignored by git and still fails here, which fails closed.
const SETTINGS_FILES = new Set(['.npmrc', '.yarnrc.yml']);
const isSettingsFile = (name: string) => SETTINGS_FILES.has(name) || [...SETTINGS_FILES].some(m => caseTwin(name, m));

// A symbolic link at the build folder, above it, or inside it. athanor follows
// links before it uses the configured paths, so a link at tests/container, or a
// Dockerfile that is a link, moves the build to wherever it points while the
// strings in the root athanor.json still read as the pinned values. The walk
// lists a link as a file and never enters it, which is why it is found here.
const isBuildFolderPath = (p: string) => {
  const [first, second, ...below] = p.split('/');
  return isContainerConfig(p) || (below.length === 0 && foldsTo(first, 'tests') && (second === undefined || foldsTo(second, 'container')));
};

// Prose is not code, and this repository writes long prose comments. Scanning
// every line for a quoted string after the word "from" flagged three sentences out
// of three tried, including one that said a refusal is different from "a
// warning" and one saying the tokens were copied from 'the rendered page'. So a
// comment line is skipped, and the two static forms have to begin their line,
// which is where a hoisted import lives. A dynamic import and a require are
// read anywhere but a comment, because those two can hide inside an
// expression. Two gaps stay open and are cheap to live with: a trailing
// comment on a line of code is still read as code, and a comment written
// between the keyword and the specifier — `import /* c */ 'pkg'` — is not
// seen. Closing the second needs a tokenizer, which is a dependency or a
// hand-rolled parser, and this rule exists to keep both out.
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
// A static form needs the word `from` before its quote, or it is a bare
// side-effect import. Without that, `export const renderer = join(root,
// 'skills', ...)` read as a re-export of the package "skills" — three
// false failures on tests/helpers.mts, which is how this line got written.
const FROM = /^\s*(?:import|export)\b[^'"]*\bfrom\s*(['"])([^'"]+)\1/;
const SIDE_EFFECT = /^\s*import\s*(['"])([^'"]+)\1/;
// The closing line of a wrapped import. `import {` ... `} from 'chalk';` is
// ordinary formatting for a long import list, and read a line at a time none
// of the patterns above see it — a bare dependency in the most common shape a
// formatter produces. A prose line does not begin with a brace, so this costs
// no false positive.
const WRAPPED = /^\s*[}]\s*from\s*(['"])([^'"]+)\1/;
const CALLED = [
  /\bimport\s*\(\s*(['"])([^'"]+)\1/g,
  /\brequire\s*\(\s*(['"])([^'"]+)\1/g,
];
// A relative path, an absolute path and a node: builtin all resolve with
// nothing installed. Everything else is a package. A leading `//` is not an
// absolute path: resolved against a file URL it names a host, which is a
// download, so it counts as a package.
const bare = (spec: string) =>
  spec.startsWith('//') || (!spec.startsWith('.') && !spec.startsWith('/') && !spec.startsWith('node:'));
// Inside the mod, the engine supplies one more: `claude-code` and the paths
// under it, such as `claude-code/testing`. The name is matched whole, because
// a prefix match would pass `claude-code-x`, which is somebody's package. Each
// segment under it starts with a letter or a digit, so `claude-code/../chalk`
// cannot step out of the engine's name into a package's. Outside the mod
// nothing supplies it — Node would look in node_modules — so there it is a
// dependency like any other.
const ENGINE = /^claude-code(\/[A-Za-z0-9][\w.-]*)*$/;
const engine = (spec: string) => ENGINE.test(spec);

// The specifiers that the import lines of a file name, on one line of it.
export function specifiersOn(line: string) {
  if (COMMENT.test(line)) return [];
  const found = [];
  for (const re of [FROM, SIDE_EFFECT, WRAPPED]) {
    const m = re.exec(line);
    if (m) found.push(m[2]);
  }
  for (const re of CALLED) for (const m of line.matchAll(re)) found.push(m[2]);
  return found;
}

// npm runs these scripts of a manifest at install, or around a pack.
const LIFECYCLE = new Set(['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare', 'prepack', 'postpack', 'dependencies']);
const DEPENDENCY_KEYS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies'];
// A plugin root is a folder that holds a plugin's own manifest, such as .claude-plugin/plugin.json.
const PLUGIN_MANIFEST = /(?:^|\/)\.[a-z]+-plugin\/plugin\.json$/;
const folderOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const readJson = (f: string): Manifest | undefined => {
  try {
    const value = JSON.parse(readFileSync(f, 'utf8'));
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
};
const declared = (manifest: Manifest): string[] => DEPENDENCY_KEYS.flatMap(k => (isObject(manifest[k]) ? Object.keys(manifest[k]) : Array.isArray(manifest[k]) ? manifest[k] : []));
// The package a bare specifier names: its scope and name, or its name.
const packageOf = (spec: string) => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');

/** npm's lockfiles here, under any prefix, such as brigade/deps/deps-package-lock.json. */
const LOCKFILE = /(?:^|-)package-lock\.json$/i;
const SHA512 = /(?:^|\s)sha512-[A-Za-z0-9+/]{86}==(?:\s|$)/;

/**
 * The packages a lockfile installs with no sha512 to hold them to (GRIM-753), or null when it lists no packages. A link
 * is a folder of the tree, and a bundled package comes inside another's tarball, so npm records a hash for neither.
 */
function unhashed(lock: Manifest | undefined): string[] | null {
  if (!isObject(lock?.packages)) return null;
  return Object.entries(lock.packages)
    .filter(([path, entry]) => path.includes('node_modules/') && !(isObject(entry) && (entry.link === true || entry.inBundle === true || SHA512.test(String(entry.integrity)))))
    .map(([path]) => path);
}

/**
 * Why a package.json with its lock beside it is not accepted, or null when it is. `atPluginRoot`: the engine would
 * install it into every session.
 */
function manifestProblem(manifest: Manifest | undefined, lock: Manifest | undefined, atPluginRoot: boolean): string | null {
  if (!manifest) return 'does not parse as a JSON object';
  if (!lock) return 'has a package-lock.json beside it that does not parse as a JSON object';
  const scripts = isObject(manifest.scripts) ? Object.keys(manifest.scripts).filter(k => LIFECYCLE.has(k)) : [];
  if (scripts.length) return `has an install or lifecycle script (${scripts.map(k => `"${shown(k)}"`).join(', ')}), which npm would run`;
  const running = Object.entries(isObject(lock.packages) ? lock.packages : {}).filter(([, entry]) => isObject(entry) && entry.hasInstallScript === true);
  if (running.length) return `locks a package with an install script (${running.map(([path]) => shown(path) || 'the root').join(', ')})`;
  if (atPluginRoot && declared(manifest).length) return 'declares a dependency at a plugin root, which the engine would install into every session — put the packages in a locked folder of their own, as brigade/deps/ does';
  return null;
}

export function dependencyProblems(root: string, files = walk(root).files) {
  const problems: string[] = [];
  const fail = (m: string) => problems.push(m);
  const { rel, relRaw } = pathsIn(root);
  const byPath = new Map(files.map(f => [relRaw(f), f]));
  const pluginRoots = new Set(files.map(relRaw).filter(p => PLUGIN_MANIFEST.test(p)).map(p => folderOf(folderOf(p))));
  // The packages a bare import may name: those an accepted manifest, or a locked deps-package.json, declares.
  const names = new Set();
  const accepted = new Set();
  for (const f of files.filter(f => basename(f) === 'package.json')) {
    const folder = folderOf(relRaw(f));
    const lockPath = `${folder ? `${folder}/` : ''}package-lock.json`;
    const lockFile = byPath.get(lockPath);
    if (!lockFile) continue;
    const manifest = readJson(f);
    const problem = manifestProblem(manifest, readJson(lockFile), pluginRoots.has(folder));
    if (problem) {
      fail(`${rel(f)}: a package.json that ${problem}. A manifest passes only with its package-lock.json beside it, installed with npm ci, and with nothing that runs at install. See CONTRIBUTING.md on dependencies.`);
      continue;
    }
    accepted.add(f).add(lockFile);
    for (const name of declared(manifest!)) names.add(name);
  }
  // A locked deps-package.json is installed with npm ci from a copy named package.json, so it is held to the same
  // test as a package.json pair (GRIM-554): nothing in it or its lock runs at install.
  for (const f of files.filter(f => basename(f) === 'deps-package.json')) {
    const lockFile = byPath.get(`${folderOf(relRaw(f)) ? `${folderOf(relRaw(f))}/` : ''}deps-package-lock.json`);
    if (!lockFile) continue;
    const manifest = readJson(f);
    const problem = manifestProblem(manifest, readJson(lockFile), false)?.replace('a package-lock.json', 'a deps-package-lock.json');
    if (problem) {
      fail(`${rel(f)}: a deps-package.json that ${problem}. A locked folder passes only with its deps-package-lock.json beside it, installed with npm ci --ignore-scripts, and with nothing that runs at install. See CONTRIBUTING.md on dependencies.`);
      continue;
    }
    for (const name of declared(manifest!)) names.add(name);
  }
  for (const f of files.filter(f => isManifest(basename(f)) && !accepted.has(f))) {
    // A root package.json with no lock beside it passes only scripts-only (GRIM-535).
    if (relRaw(f) === 'package.json') {
      const problem = rootPackageProblem(f);
      if (problem) fail(`${rel(f)}: root package.json ${problem.problem} — ${problem.fix}.`);
      continue;
    }
    fail(
      `${rel(f)}: a dependency manifest or lockfile that is not a package.json with its package-lock.json beside it — delete it, or make it that pair. A package comes in only pinned and locked, installed with npm ci. athanor's configuration lives in the root athanor.json, not in a package.json. See CONTRIBUTING.md on dependencies, and SECURITY.md for why it matters more than it looks.`,
    );
  }

  for (const f of files.filter(f => LOCKFILE.test(basename(f)))) {
    const found = unhashed(readJson(f));
    if (!found) fail(`${rel(f)}: a lockfile with no "packages" list, so no package in it is held to a hash.\nNEXT: Write it again with npm install --package-lock-only, from its package.json, with npm 7 or later.`);
    else if (found.length) fail(`${rel(f)}: locks a package with no sha512 (${found.map(shown).join(', ')}).\nNEXT: Take each one's entry out of the lockfile and run npm install --package-lock-only beside its package.json, so that npm writes the entry again with its hash. Then check that its version is the one you meant.`);
  }

  for (const f of files.filter(f => isSettingsFile(basename(f)))) {
    fail(
      `${rel(f)}: a package-manager settings file — remove it, or keep it outside the checkout, since it may hold a registry token. An install or a fetch run from a folder that holds the file would read it. See CONTRIBUTING.md on dependencies.`,
    );
  }

  // The root athanor.json is held to the image build's folder (issue 362). Its
  // spelling in another case is refused: a checkout that folds case reads it as
  // athanor.json, and Linux CI would not hold it.
  for (const f of files.filter(f => relRaw(f) !== 'athanor.json' && foldsTo(relRaw(f), 'athanor.json'))) {
    fail(`${rel(f)}: spelled like the root athanor.json and differing from it only in case — a checkout that folds case would read it as athanor's configuration, past the hold on the image build's folder. Rename or delete it.`);
  }
  const athanorConfig = files.find(f => relRaw(f) === 'athanor.json');
  if (athanorConfig) {
    const problem = athanorConfigProblem(athanorConfig);
    if (problem) fail(`${rel(athanorConfig)}: athanor's configuration ${problem.problem} — ${problem.fix}.`);
  }

  for (const f of files.filter(f => isBuildFolderPath(relRaw(f)))) {
    const [first, second] = relRaw(f).split('/');
    if (relRaw(f) !== 'athanor.json' && (first !== 'tests' || (second !== undefined && second !== 'container'))) {
      fail(`${rel(f)} is spelled like ${BUILD_FOLDER.context}/ and differs from it only in case — a checkout that folds case would find the pinned folder through it, and Linux CI would not. Rename it.`);
    }
    if (lstatSync(f).isSymbolicLink()) {
      fail(`${rel(f)} is a symbolic link where the image build folder is held to ${BUILD_FOLDER.context}/ — athanor follows links, so the build would receive whatever the link points at. Replace it with a real file or folder.`);
    }
  }

  // The pinned Dockerfile has to be there and be a plain file, or the removed
  // folder is replaced by a link under another spelling and nothing notices.
  if (athanorConfig && athanorConfigProblem(athanorConfig) === null) {
    const dockerfile = files.find(f => relRaw(f) === BUILD_FOLDER.dockerfile);
    if (!dockerfile || lstatSync(dockerfile).isSymbolicLink()) {
      fail(`${BUILD_FOLDER.dockerfile} is missing or is not a plain file, and the root athanor.json names it as the image build's Dockerfile.`);
    }
  }

  // With a root package.json in place, npm's git-package route runs a default
  // native build from a binding.gyp at the root, with no `scripts` key to see.
  // In any case, as the manifests are.
  for (const f of files.filter(f => relRaw(f).toLowerCase() === 'binding.gyp' || caseTwin(relRaw(f), 'binding.gyp'))) {
    fail(`${rel(f)}: a native build file at the root — npm builds it at install, beside any root package.json, with no "scripts" key to see. Delete it.`);
  }

  for (const f of files.filter(f => CODE.test(f))) {
    const inMod = underMod(rel(f));
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const spec of specifiersOn(line).filter(s => bare(s) && !(inMod && engine(s)) && (s.startsWith('//') || !names.has(packageOf(s))))) {
          fail(
            `${rel(f)}:${i + 1} imports "${shown(spec)}" — import a relative path, a node: builtin, or a package a locked manifest declares. A bare specifier no manifest declares is a dependency nothing installs, so the file does not load. See CONTRIBUTING.md on dependencies.`,
          );
        }
      });
  }
  return problems;
}
