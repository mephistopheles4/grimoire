#!/usr/bin/env node
// grimoire's whole contract. Zero dependencies, one command.
//
//   node scripts/check.mjs
//
// 1. Every artifact in the tree validates against the renderer its registry
//    row names, and every skill that ships artifacts has a row.
// 2. No file a skill or the mod ships carries a fixed path, nor does the root
//    athanor.json or a file under tests/container/. Both land in a
//    different directory under every install route, so a path naming one is
//    a defect.
//    2b. For every rule, not only 2: every file git tracks is one the walk
//    read, so no rule here skips a file that ships.
//    2c. A skill's frontmatter holds only the allow-listed keys, and no file
//    under skills/, nor the root athanor.json, nor a file under
//    tests/container/, nor .claude/settings.json or scripts/agent-check-guard.mjs,
//    holds a hidden control or line-separator character.
// 3. The single-pass tag strip does not come back, and no code fence in any
//    markdown file declares no language.
// 4. Every plugin in the marketplace manifest exists on disk with a manifest, and
//    the listing and the README's Antigravity command name the latest release.
// 5. A branch leaves the version in every manifest alone (checks-and-release C12).
// 6. Nothing in the tree takes a dependency: no manifest, no lockfile,
//    no package-manager settings file (.npmrc, .yarnrc.yml),
//    no root binding.gyp, and no import of a bare specifier. A root
//    athanor.json is athanor's configuration, not a manifest, and its image
//    build folder is held to tests/container/. The
//    mod's module may import the engine's own `claude-code`, which the engine
//    supplies.
//    6b. Every pointer the engine follows to the mod's code, and every
//    relative import in it, lands inside the mod's folders.
//    6c. Nothing else the engine loads: no default component folder or file at
//    the root, and no manifest or marketplace key outside an allow-list.
//    6d. .claude/settings.json holds the one entry that registers
//    scripts/agent-check-guard.mjs and nothing else, and so do Codex's
//    .codex/hooks.json and Antigravity's .agents/hooks.json; none of them nor
//    the script has a twin spelled in another case, and there is no settings
//    file or hooks file of theirs below the root.
//    6e. Every test a workflow runs has a route through an athanor command.
// 7. The SkillSpector baselines agree, so a rule reasoned away at the
//    repository root is reasoned away the same way inside a skill: the same
//    reason, and a skill entry no broader than the root's.
//    7a. No two paths under skills/ differ only in case.
//    7b. The SkillSpector allowance is well formed and names files that exist.
//    7c. A citation of a part's claim names a defined ID, and a part defines
//        each ID once.
// 8. The test suite passes. `node --test` ships with Node, so the tests cost no
//    dependency and this stays one command.

import { appendFileSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join, posix, relative, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { walk } from './lib/tree.mjs';
import { ARTIFACTS, rowFor } from './lib/registry.mjs';
import { ALLOWANCES, checkAgainstTree, diffAllowances, parseAllowances, readAllowances } from './lib/skillspector-allowances.mjs';
import { caseTwin, caseTwinPaths } from './lib/case.mjs';
import { masked, printable, shown } from './lib/printable.mjs';
import { routeProblems } from './lib/ci-routes.mjs';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const failures = [];
const fail = m => failures.push(m);
const relRaw = p => relative(root, p).split(sep).join('/');
// Every path a failure names comes through here, so a file name holding a
// line break prints on one line and a home in it prints masked. The rules
// below only test a path's prefix and suffix, which neither touches.
const rel = p => shown(relRaw(p));

// The walk reads .gitignore rather than a hardcoded skip set. scripts/lib/tree.mjs
// carries why, and it is shared with build-pages.mjs so the two cannot drift.
const { files, notes: walkNotes } = walk(root);
for (const n of walkNotes) console.log(`note: ${n}`);

// A host fallback named on the command line (issue 377). scripts/agent-check-guard.mjs
// refuses `node scripts/check.mjs` from an agent while athanor is on the
// machine, and tells the agent to add `--host-fallback=<reason>` when athanor
// produced no result. This is the only thing the flag does: the note puts the
// reason in the output, so the skip shows in the record. It changes no rule,
// no other line and no exit code. The reason is the agent's own text, so it
// prints through `shown`, which masks a home path and escapes a line break or
// a hidden character, and then it is cut at 200 characters (the other strings
// here are cut at 120 by `excerpt`; a reason is a sentence, not a name).
const fallbackArg = process.argv.slice(2).find(a => a.startsWith('--host-fallback='));
const fallbackReason = fallbackArg ? shown(fallbackArg.slice('--host-fallback='.length).trim()) : '';
if (fallbackReason) console.log(`note: host fallback named: ${fallbackReason.length > 200 ? `${fallbackReason.slice(0, 197)}...` : fallbackReason}`);

// What ships besides the skills: the Claude Code mod. The engine loads its
// hooks module and runs it in every session the plugin is installed in, so it
// is held to the rules a skill is held to — no fixed path, no dependency, and
// a version bump on any change. Two folders, because the engine reads
// hooks/hooks.json at the plugin's root, which is this repository's root, and
// that file may name a module kept in the mod's own folder beside skills/. A
// mod kept anywhere else is outside these rules until it is named here.
//
// The engine also writes its own type declarations into .claude-plugin/types/
// at every load from a folder the person owns. Those are the engine's files,
// not this repository's: .gitignore excludes them, so the walk never sees them.
const MOD_DIRS = ['brigade', 'hooks'];
const underMod = src => MOD_DIRS.some(d => src.startsWith(`${d}/`));
// A second plugin lives at plugins/<name>/, with its own manifest, skills and
// version, and is listed in the marketplace beside the root plugin. Everything
// in its folder ships to whoever installs it, so every rule that holds the root
// plugin's skills holds its folder too (docs/spec/incantation/03-modules.md). It has
// no mod: the engine's mod places are refused in it by rule 6c.
const PLUGINS_DIR = 'plugins';
const underPlugin = src => src.startsWith(`${PLUGINS_DIR}/`);
const isSkillPath = src => src.startsWith('skills/') || /^plugins\/[^/]+\/skills\//.test(src);
// The plugin folders on disk, by name. Read from the disk, as the root's load
// places are, so a folder no marketplace entry lists is still held.
const pluginNames = existsSync(join(root, PLUGINS_DIR))
  ? readdirSync(join(root, PLUGINS_DIR), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)
  : [];
// What Antigravity reads of the root plugin, which it installs from the same
// folder: its manifest, its MCP registration and its hooks. Rule 6c holds them.
const ANTIGRAVITY_DIR = '.antigravity-plugin';
const ANTIGRAVITY_MCP = 'mcp_config.json';
const ANTIGRAVITY_HOOKS = 'hooks.json';
// What Codex reads of the same folder: its manifest and its MCP registration,
// both in this one. Rule 6c holds them.
const CODEX_DIR = '.codex-plugin';
// Every other place the engine loads from is refused by rule 6c, so none of
// them is read here.
const isShipped = src => src.startsWith('skills/') || underMod(src) || underPlugin(src);
// Code: every suffix Node or the engine loads a module from. The rules that
// read code read all of them, so a suffix is never a way round one. In any
// case, too: an install that folds case loads x.TS as it loads x.ts.
const CODE = /\.(ts|tsx|jsx|js|mjs|cjs|mts|cts)$/i;

// 1. Artifacts validate, against the renderer their registry row names.
//
// Both root scripts used to hard-code one glob and one renderer path, so a
// second skill's artifact was checked by nothing and published by nothing, and
// neither script said so. scripts/lib/registry.mjs is now the one table.
const artifacts = files
  .map(f => {
    const src = rel(f);
    return { path: f, src, row: rowFor(src) };
  })
  .filter(a => a.row);

for (const a of artifacts) {
  const renderer = join(root, ...a.row.renderer.split('/'));
  try {
    execFileSync(process.execPath, [renderer, a.path, ...a.row.checkArgs], { stdio: 'pipe' });
    console.log(`ok    ${a.src}`);
  } catch (e) {
    fail(`${a.src} failed ${a.row.checkArgs.join(' ')}:\n${(e.stderr || e.stdout || '').toString().trim()}`);
  }
}

// Every row names a renderer that is there, and matches something. A gate that
// quietly does nothing reads as a gate that passed.
for (const row of ARTIFACTS) {
  try {
    statSync(join(root, ...row.renderer.split('/')));
  } catch {
    fail(`registry row "${row.type}" names ${row.renderer}, and there is no such file — nothing would validate a ${row.suffix}`);
  }
  if (!artifacts.some(a => a.row === row)) {
    fail(
      `no ${row.suffix} anywhere in the tree, so the "${row.type}" row checked nothing. Every row is here because a skill ships that artifact, and every such skill ships a worked example — so either the example is gone or the row is. A check with nothing to check reads as a check that passed.`,
    );
  }
}

// A skill whose artifacts no row claims is reported rather than skipped. This
// is the failure the registry exists to make impossible to reach quietly: the
// skill ships, the check walks past it, and the run is green.
//
// Scoped to a skill that ships an examples/ directory, which is this
// repository's own mark of a skill that produces something — both skills here
// carry one, and a worked example is a file a reader opens. A prose-only skill
// produces no artifact, so there is no renderer for a row to name and no rule
// for it to break. Asking every skill for a row would be an instruction a
// contributor could follow and still fail this check.
for (const e of readdirSync(join(root, 'skills'), { withFileTypes: true })) {
  if (!e.isDirectory()) continue;
  let ships = false;
  try {
    ships = statSync(join(root, 'skills', e.name, 'examples')).isDirectory();
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (!ships) continue;
  if (!ARTIFACTS.some(row => row.renderer.startsWith(`skills/${e.name}/`))) {
    fail(
      `skills/${e.name}/ ships examples/ and has no row in scripts/lib/registry.mjs — nothing validates what it produces and nothing publishes it. Add a row naming its artifact suffix and its renderer.`,
    );
  }
}

// 2. No fixed paths in anything a skill or the mod ships.
//
// This read files named SKILL.md, so the three patterns never ran against a
// skill's lib/, reference/, renderer or schema. A hardcoded home directory
// anywhere but the skill's own prose passed the gate that exists to catch it.
//
// Scoped to skills/ and the mod's folders, plus the two places isContainerConfig
// names below, and not to the whole tree, because
// the rule is about what lands on somebody else's computer under an install
// route nobody here chooses. A repository script is not that, and
// tests/check-paths.test.mjs
// carries all five of these patterns on purpose — as the strings that prove
// the rule works. Counted from the file rather than remembered: an earlier
// draft of this comment said two, and the third was added in the same change
// that wrote it.
//
// The five, in order: the config folder under a home; a Linux home; a
// Windows home after any drive letter, with any number of backslashes, a
// forward slash or VS Code's encoded colon, and the bare root a name is
// joined to; a Mac home, a file link to one, and the bare root; and the same
// Windows home as Git Bash, WSL and Cygwin write it. `/Users` is matched
// case-sensitively, because lowercase /users/42 is a REST route. It must not
// follow a word character, a dot or a dash, so a URL route such as
// api/Users/42 passes. A `$` after a root is a template or shell variable
// joined to it. `\r?$` because a CRLF checkout leaves `\r` on every
// line split here. The rule reads text as written; what it does not catch,
// and why, is the threat model's R3 and R9, the one list of those to keep in step.
const FIXED = [
  /~\/\.claude/,
  /\/home\/[a-z$]/i,
  /(?<![A-Za-z])[A-Za-z](?::|%3A)(?:\\+|\/)Users(?!\w)/i,
  /(?<![\w.-])\/Users(?:\/[A-Za-z]|\/?(?=['"`$]|\r?$))/,
  /(?<![\w.-])(?:\/mnt|\/cygdrive)?\/[A-Za-z]\/Users(?:\/[A-Za-z]|\/?(?=['"`$]|\r?$))/,
];
// A minified file is one long line, and a refusal nobody can read is a refusal
// nobody acts on. The CI log is public and outlives a rewritten commit, so the
// account name is masked before the line is cut; see scripts/lib/printable.mjs.
const excerpt = s => (s.length > 120 ? `${s.slice(0, 117)}...` : s);
// Two places are read beyond what ships under skills/ and the mod: the root
// athanor.json and the folder tests/container/. A whole-repository install
// carries them to every installer, and the athanor "commands" are where a
// pasted local path would land. Rule 5 does not take them: isShipped stays as
// it was, so a change to them asks for no version bump. Rule 2c reads the same
// two places, through the same predicate, for hidden characters: they are what
// CONTRIBUTING tells a reader to read before running a branch they did not write.
// In any case, as the manifests are: a checkout that folds case reads
// Tests/Container as tests/container, and Linux CI does not, so a spelling that
// differs only in case would skip these scans while athanor still found it.
const foldsTo = (name, wanted) => name === wanted || caseTwin(name, wanted);
const isContainerConfig = src => {
  if (src === 'athanor.json') return true;
  const [first, second, ...below] = src.split('/');
  return below.length > 0 && foldsTo(first, 'tests') && foldsTo(second, 'container');
};
const isReadForPaths = src => isShipped(src) || isContainerConfig(src);
// The two files that run when an agent session opens on a branch (issue 377):
// the settings file that registers the guard, and the guard. Like the container
// config, a reader reads them before opening a session on a branch they did not
// write, so rule 2c holds them to the hidden-character rule too. The match
// ignores letter case, as the container config's does: a checkout that folds
// case keeps one of two twins.
const GUARD_FILES = ['.claude/settings.json', 'scripts/agent-check-guard.mjs', '.codex/hooks.json', '.agents/hooks.json'];
const isGuardFile = src => GUARD_FILES.includes(src.toLowerCase());
for (const shipped of files.filter(f => isReadForPaths(rel(f)))) {
  // The block-quote exemption is markdown only. `>` opens a quotation in prose
  // and means nothing in JavaScript, JSON or HTML, so honouring it everywhere
  // would let a fixed path walk through the gate on any line that happened to
  // start with one. The exemption exists because a quoted example is not an
  // instruction, and only a markdown file can quote.
  const quotable = shipped.endsWith('.md');
  readFileSync(shipped, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (quotable && line.trimStart().startsWith('>')) return;
      // One failure a line: C:/Users/ matches two patterns, and one fix
      // clears both.
      if (FIXED.some(re => re.test(line))) {
        fail(`${rel(shipped)}:${i + 1} holds a fixed path: ${printable(excerpt(masked(line.trim())))}`);
      }
    });
}

// 2b. Every file git tracks is one the walk read.
//
// The walk skips what .gitignore matches, tracked or not. A file git tracks
// that also matches an ignore line ships in the plugin, and no rule here reads
// it. It gets there by `git add -f`, or by a pull request that adds an ignore
// line matching a file already shipped — a one-line housekeeping edit in
// review. `*.local.*` matches at any depth, and a local settings file is the
// one most likely to hold a person's own paths.
//
// The rule compares what git tracks with what the walk read, rather than
// asking git what it ignores. The walk reads .gitignore with its own reader,
// which trims both ends of a line where git trims only trailing spaces, so a
// line differing from a name by a trailing tab hides the file from the walk
// and not from git. Comparing with the walk's own list closes that whole
// class, whatever the cause. The whole tree, because rules 3 and 6 read the
// whole tree too.
//
// It needs this root to be the top of a git work tree. A tree copied for a
// test is not one, so locally the rule says so and skips. In CI it fails
// instead: a broken git step or a moved checkout must not turn the gate green.
const NOT_TOP = 'not the top of a git work tree, or git failed';
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const trackedFiles = new Set();
const trackedParts = new Set();
function isWorkTreeTop() {
  const top = git('rev-parse', '--show-toplevel');
  if (!top) return false;
  try {
    return samePath(realpathSync.native(resolve(top)), realpathSync.native(root));
  } catch {
    return false;
  }
}
if (!isWorkTreeTop()) {
  if (process.env.GITHUB_ACTIONS === 'true') {
    fail(`the tracked-file check cannot run: ${NOT_TOP}. In CI that is a broken checkout, not a pass.`);
  } else {
    console.log(`note: ${NOT_TOP} — tracked-file check skipped`);
  }
} else {
  // -z so a name comes back as written, not quoted; -s for the mode, which is
  // how a submodule shows. Not through git(), which trims the output. Read as
  // bytes, because a name that is not UTF-8 decodes to a different name, the
  // lookup on disk then misses it, and it would read as deleted.
  let listed = null;
  try {
    listed = execFileSync('git', ['ls-files', '-z', '-c', '-s'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    fail('the tracked-file check cannot run: git ls-files failed');
  }
  const walked = new Set(files.map(f => relRaw(f)).map(p => (process.platform === 'win32' ? p.toLowerCase() : p)));
  const entries = [];
  for (let at = 0; listed && at < listed.length; ) {
    const end = listed.indexOf(0, at);
    entries.push(listed.subarray(at, end === -1 ? listed.length : end));
    at = end === -1 ? listed.length : end + 1;
  }
  for (const bytes of entries.filter(b => b.length)) {
    const entry = bytes.toString('utf8');
    const tab = entry.indexOf('\t');
    const mode = entry.slice(0, entry.indexOf(' '));
    const path = entry.slice(tab + 1);
    if (!Buffer.from(entry, 'utf8').equals(bytes)) {
      fail(`${shown(path)} is tracked by git under a name that is not UTF-8, so the check cannot read it, and it ships. Rename it.`);
      continue;
    }
    if (mode === '160000') {
      fail(`${shown(path)} is a submodule — the check never reads its content, and it ships. Vendor the files or remove it.`);
      continue;
    }
    const specPart = /^docs\/spec\/([^/]+)\//.exec(path);
    if (specPart) trackedParts.add(specPart[1]);
    let st;
    try {
      st = lstatSync(join(root, ...path.split('/')));
    } catch (e) {
      // Deleted on disk and not yet committed: nothing here ships it. Any
      // other error is a file the check could not look at, which is a failure.
      if (e.code === 'ENOENT') continue;
      fail(`${shown(path)} is tracked by git and the check could not read it (${e.code}) — it ships unread.`);
      continue;
    }
    if (!st.isFile() && !st.isSymbolicLink()) continue;
    if (walked.has(process.platform === 'win32' ? path.toLowerCase() : path)) {
      if (st.isFile()) trackedFiles.add(path);
      continue;
    }
    fail(
      `${shown(path)} is tracked by git, and the check never read it, because .gitignore matches it — so it ships unread. Read it for home paths or secrets first. Then either untrack it (its content stays in history, so rotate any secret found), or remove the ignore line so the check reads it.`,
    );
  }
}

for (const skill of files.filter(f => f.endsWith('SKILL.md'))) {
  if (!/^---\r?\n[\s\S]*?^name:/m.test(readFileSync(skill, 'utf8'))) {
    fail(`${rel(skill)} has no frontmatter name — the invocation name would follow the directory`);
  }
}

// 2c. A skill's frontmatter holds only the keys below, and no file a skill
// ships holds a hidden character.
//
// Claude Code acts on some frontmatter keys: a `hooks` key registers hooks
// when the skill is invoked. `claude plugin validate --strict` checks that a
// frontmatter parses and reads no key's name, so a key like that could merge
// on review alone. This list is the keys the skills here use, decided at
// triage of issue 305. A key added here is a security change: say in the pull
// request what Claude Code does with it. `disable-model-invocation` (issue
// 208): Claude Code then starts the skill only from the person's typed slash
// command, never on the model's own call, so it narrows, never widens, reach.
// `argument-hint` (GRIM-172): Claude Code draws its text dim after the typed
// command's name, and does nothing else with it.
const SKILL_KEYS = new Set(['name', 'description', 'compatibility', 'license', 'allowed-tools', 'metadata', 'disable-model-invocation', 'argument-hint']);
//
// The frontmatter is read by hand, as the baseline reader in rule 7 is: a key
// at the left margin, bare or quoted, then a colon. Indented lines, list items
// at the margin, blank lines and comments are values or nothing, and only key
// names are read. An indented line before the first key at the margin is
// refused: YAML takes a mapping indented as a whole as the top level, so its
// keys are top-level keys this reader would skip as values. Any other line at
// the margin sets keys this reader cannot name — a flow map, a `?` key, a `<<`
// merge, a tab-indented line — so it is refused rather than skipped. A lone CR
// breaks a YAML line as a line feed does, so each line is split on it too.
// Both fences are exactly `---`; a fence with anything after it is refused, as
// a loader might not close there. Every SKILL.md under skills/ is read, in any
// case, not only skills/<name>/SKILL.md: an install that folds case loads
// skill.md, and a nested one costs nothing to hold to the same list.
//
// The characters: every C0 control but tab, line feed and carriage return; a
// CR not followed by a line feed; DEL; every C1 control; the two Unicode line
// separators; the noncharacters U+FFFE and U+FFFF; and every default
// ignorable code point and bidi control, which take in the tag characters a
// model reads as letters, the zero-width characters, the soft hyphen, the
// variation selectors and the marks that reorder text. A BOM is exempt only
// as a file's first character. Each can make the diff a reviewer reads differ
// from the text the model reads. Every file is text
// but a binary kind listed below, and a file of that kind must open with its
// format's signature, so a text file renamed .woff2 is read as text. A new
// binary kind fails here until it is listed with its signature.
const BINARY = new Map([['.woff2', Buffer.from('wOF2')]]);
const binaryKind = f => BINARY.get(posix.extname(f.toLowerCase()));
const HIDDEN = /[\x00-\x08\x0B-\x1F\x7F-\x9F\u{2028}\u{2029}\u{FFFE}\u{FFFF}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/gu;
const FRONTMATTER_KEY = /^(?:"([^"\\]*)"|'([^']*)'|([A-Za-z0-9_][^:#]*?))[ \t]*:(?:[ \t]|$)/;
const codePoint = c => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
// A string from a file, for a failure line: masked before it is cut, as rule
// 2 does, so a cut cannot drop the home path that tells the masker the name.
const quoted = s => printable(excerpt(masked(s)));

for (const f of files.filter(f => relRaw(f).startsWith('skills/') || underPlugin(relRaw(f)) || isContainerConfig(relRaw(f)) || isGuardFile(relRaw(f)))) {
  const bytes = readFileSync(f);
  const signature = binaryKind(relRaw(f));
  if (signature && bytes.subarray(0, signature.length).equals(signature)) continue;
  const text = bytes.toString('utf8').replace(/^\u{FEFF}/u, '');
  // Each character once a file, at its first line, with a count: one fix
  // clears every copy, and a file full of them should not bury the rest.
  const found = new Map();
  const split = text.split('\n');
  split.forEach((raw, i) => {
    // The CR of a CRLF ending is not a lone one; any other CR is, the last
    // one in a file with no line feed after it included.
    const line = i < split.length - 1 && raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    for (const [c] of line.matchAll(HIDDEN)) {
      const seen = found.get(c);
      if (seen) seen.count++;
      else found.set(c, { line: i + 1, count: 1 });
    }
  });
  for (const [c, { line, count }] of found) {
    const what = c === '\r' ? `a lone CR (${codePoint(c)})` : codePoint(c);
    const times = count > 1 ? `, ${count} times in the file` : '';
    fail(`${rel(f)}:${line} holds ${what}${times} — a hidden character can make the reviewed diff differ from what the model reads. Remove it.`);
  }
}

for (const f of files.filter(f => isSkillPath(relRaw(f)) && basename(f).toLowerCase() === 'skill.md')) {
  const lines = readFileSync(f, 'utf8')
    .replace(/^\u{FEFF}/u, '')
    .split('\n')
    .map(l => (l.endsWith('\r') ? l.slice(0, -1) : l));
  if (lines[0] !== '---') {
    fail(`${rel(f)} does not open with a line of exactly ---, so the check cannot find its frontmatter`);
    continue;
  }
  const close = lines.findIndex((l, i) => i > 0 && l === '---');
  if (close === -1) {
    fail(`${rel(f)} has no closing line of exactly ---, so the check cannot tell its frontmatter from its body`);
    continue;
  }
  let sawKey = false;
  for (let i = 1; i < close; i++) {
    for (const seg of lines[i].split('\r')) {
      if (!seg.trim() || seg.trimStart().startsWith('#')) continue;
      if (seg.startsWith(' ')) {
        if (sawKey) continue;
        fail(`${rel(f)}:${i + 1} is indented before any key at the margin, so YAML may read it as a top-level key: ${quoted(seg)}`);
        continue;
      }
      if (seg === '-' || seg.startsWith('- ')) continue;
      const m = FRONTMATTER_KEY.exec(seg);
      if (!m) {
        fail(`${rel(f)}:${i + 1} holds a frontmatter line the check cannot read as one key: ${quoted(seg)}`);
        continue;
      }
      sawKey = true;
      const key = m[1] ?? m[2] ?? m[3];
      if (!SKILL_KEYS.has(key)) {
        fail(
          `${rel(f)}:${i + 1} has the frontmatter key "${quoted(key)}", which is not one of ${[...SKILL_KEYS].join(', ')}. Claude Code acts on some keys, such as hooks; add one to SKILL_KEYS in scripts/check.mjs only with a reason.`,
        );
      }
    }
  }
}

// 3. The single-pass tag strip does not come back.
// CodeQL raised js/incomplete-multi-character-sanitization on this exact form,
// in two files, on the first scan. The output is not an HTML sink and the
// bypass is hard to build, so this guard holds a shape, not a hole.
// docs/security/scanners.md carries the triage.
const SINGLE_PASS = /=>\s*s\.replace\(\/<\[\^>\]\+>\/g/;
for (const f of files.filter(f => CODE.test(f) || f.endsWith('.html'))) {
  readFileSync(f, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (SINGLE_PASS.test(line)) {
        fail(`${rel(f)}:${i + 1} strips tags in one pass — repeat until the string stops changing`);
      }
    });
}

// 3b. No fenced code block declares no language.
//
// CodeRabbit raised one of these on #6, and there was no local gate to catch
// it. A bare fence renders without highlighting and tells a reader nothing
// about what they are looking at.
//
// This is a state machine and not a per-line regex, which is the same shape
// the rule started as. A naive regex matches the closing fence too, and every
// closing fence declares no language, so it reported sixteen lines of which
// thirteen were closing ones.
//
// The open fence is held whole, not as its first character. CommonMark closes
// a fence only on the same character, at the same length or longer, so ```` a
// four-backtick block holding a three-backtick example stays one block. Held
// as a character, the inner ``` closed the outer block and the example's own
// closing fence then read as a new bare one — a failure on correct markdown,
// in a repository whose files document fenced blocks. The same rule lets a
// ``` block hold a ~~~ line untouched.
//
// Only the bare fence is checked. markdownlint reports about forty long lines
// in this tree at its defaults, and that is a separate decision nobody has
// taken. See docs/security/scanners.md for why no linter is installed.
const FENCE = /^\s*(`{3,}|~{3,})\s*(\S*)/;
for (const md of files.filter(f => f.endsWith('.md'))) {
  let open = null;
  readFileSync(md, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const m = FENCE.exec(line);
      if (!m) return;
      const [, marker, lang] = m;
      if (open === null) {
        open = marker;
        if (!lang) fail(`${rel(md)}:${i + 1} opens a code fence with no language — say what the block holds`);
      } else if (marker[0] === open[0] && marker.length >= open.length && !lang) {
        open = null;
      }
    });
}

// 4. The two manifests agree, and each listed skill exists.
//
// The repo is one plugin. marketplace.json is the shelf; plugin.json is the book
// and sits at the same root. The shelf names this repository at the tag of the
// latest release, so an install gets that release and not what is on main
// (checks-and-release C21). It is a `url` source because Codex finds no plugin
// behind a `github` one. Antigravity reads no shelf, so the README's command
// names the tag itself.
//
// The version lives in the three plugin.json files, Claude Code's, Antigravity's
// and Codex's, which rule 6c holds equal. A version in a marketplace entry
// would be one more place to forget, so this check rejects it.
const mkt = JSON.parse(readFileSync(join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
const pluginManifestPath = join(root, '.claude-plugin', 'plugin.json');
const plugin = JSON.parse(readFileSync(pluginManifestPath, 'utf8'));

//
// A second plugin sits at plugins/<name>/ with a manifest of its own, and the
// entry that lists it names that folder exactly. The entry named like the root
// plugin names the release. Each plugin folder's manifest is read once, here,
// from the disk: a folder with no marketplace entry is read too.
const PLUGIN_NAME = /^[a-z0-9][a-z0-9-]*$/;
const manifestOf = name => `${PLUGINS_DIR}/${name}/.claude-plugin/plugin.json`;
const pluginManifests = new Map();
for (const name of pluginNames) {
  let parsed = null;
  try {
    parsed = JSON.parse(readFileSync(join(root, ...manifestOf(name).split('/')), 'utf8'));
  } catch {
    // No parser text, as rule 6 keeps none: a window of the file may start after
    // a home root.
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail(`${shown(manifestOf(name))} is missing or is not JSON — a plugin folder needs the manifest that names it, and no rule here could read what it loads`);
    parsed = null;
  }
  pluginManifests.set(name, parsed);
}
const REPOSITORY = 'https://github.com/mephistopheles4/grimoire';
const releaseSource = version => ({ source: 'url', url: `${REPOSITORY}.git`, ref: `v${version}` });
const sourceText = source => (typeof source === 'string' ? source : JSON.stringify(source) ?? 'missing');
for (const p of mkt.plugins) {
  const said = shown(String(p.name));
  const wanted = JSON.stringify(releaseSource(plugin.version));
  const rootEntry = p.source === './' || p.name === plugin.name || p.source?.url === `${REPOSITORY}.git`;
  if (rootEntry) {
    if (p.name !== plugin.name) {
      fail(`marketplace.json calls the plugin "${said}", plugin.json calls it "${shown(String(plugin.name))}"`);
    }
    if (sourceText(p.source) !== wanted) {
      fail(`marketplace.json "${said}": source is ${shown(sourceText(p.source))}, and installs follow the latest release (checks-and-release C21).\nNEXT: Set it to ${wanted}, and leave the version to the release pull request.`);
    }
  } else {
    if (typeof p.name !== 'string' || !PLUGIN_NAME.test(p.name)) {
      fail(`marketplace.json "${said}": a plugin's name holds lowercase letters, digits and hyphens only, since its folder is plugins/<name>`);
    } else if (p.source !== `./${PLUGINS_DIR}/${p.name}`) {
      fail(`marketplace.json "${said}": source is "${shown(sourceText(p.source))}"; a plugin other than the root one must be at "./${PLUGINS_DIR}/${said}"`);
    } else if (!pluginManifests.has(p.name)) {
      fail(`${shown(manifestOf(p.name))} is missing or is not JSON — marketplace.json "${said}" points at a folder with no manifest`);
    } else if (pluginManifests.get(p.name) && pluginManifests.get(p.name).name !== p.name) {
      fail(`marketplace.json "${said}" points at ${PLUGINS_DIR}/${said}, whose manifest calls the plugin "${shown(String(pluginManifests.get(p.name).name))}"`);
    }
  }
  if (p.version !== undefined) {
    fail(`marketplace.json "${said}": drop "version" — plugin.json is where it lives, and two copies drift`);
  }
}
const AGY_INSTALL = 'agy plugin install ';
const agyCommands = existsSync(join(root, 'README.md'))
  ? readFileSync(join(root, 'README.md'), 'utf8').split(/\r?\n/).filter(l => l.startsWith(AGY_INSTALL))
  : [];
const agyWanted = `${AGY_INSTALL}${REPOSITORY}/tree/v${plugin.version}`;
if (!agyCommands.length || agyCommands.some(l => l !== agyWanted)) {
  fail(`README.md: each \`agy plugin install\` command must name the latest release, as Antigravity reads no marketplace.json (checks-and-release C21).\nNEXT: Write it as \`${agyWanted}\` on a line of its own, between the two x-release-please marks.`);
}
if (mkt.name === plugin.name) {
  fail(`the marketplace and the plugin are both named "${shown(String(mkt.name))}" — give the shelf and the book different names`);
}

// Every skill directory holds a SKILL.md. The default scan reads skills/<name>/,
// one level deep. A nested layout (skills/<category>/<name>/) would need a
// "skills" key in plugin.json, which rule 6c refuses until a rule reads where
// it points, so each skill sits at skills/<name>/.
for (const base of ['skills', ...pluginNames.map(n => `${PLUGINS_DIR}/${n}/skills`)]) {
  if (!existsSync(join(root, ...base.split('/')))) continue;
  for (const e of readdirSync(join(root, ...base.split('/')), { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    try {
      statSync(join(root, ...base.split('/'), e.name, 'SKILL.md'));
    } catch {
      fail(
        `${shown(`${base}/${e.name}`)}/ has no SKILL.md — the default scan reads one level, so put each skill at ${base}/<name>/SKILL.md. A "skills" key in plugin.json that lists deeper folders is refused by rule 6c.`,
      );
    }
  }
}

// 5. A branch leaves the version alone, unless it is a release (checks-and-release C12 and C13).
//
// Claude Code delivers an update only when the version field moves: "If set,
// users only receive updates when you bump this field."
// (code.claude.com/docs/en/plugins) Once, each pull request moved it,
// and that put every open pull request in conflict on the same line the moment
// one merged. Now a branch never touches it, and the one release pull request,
// which release-please keeps open through .github/workflows/release.yml, moves it and
// nothing else. This rule holds both halves.
//
// The version at the merge base with the base branch is what a branch may
// carry, unless the branch, taken whole, changes nothing but manifest
// `version` values: that is a release. A branch that mixes a version move with
// any other change is no release, and fails, however its commits split it. On
// main itself the merge base is main's tip, so a release
// that landed after the branch forked moves nothing here.
//
// A local run compares against the origin/main on disk; `git fetch origin`
// first, or the merge base is as old as the last fetch.
function git(...args) {
  try {
    return execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

const baseRef = process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : 'origin/main';
const mergeBase = git('merge-base', baseRef, 'HEAD');

if (!mergeBase) {
  // Say so. A check that silently does nothing reads as a check that passed.
  console.log(`note: cannot resolve ${baseRef} — version check skipped`);
} else if (mergeBase === git('rev-parse', 'HEAD')) {
  console.log(`note: nothing ahead of ${baseRef} — version check skipped`);
} else {
  // The three root manifests, which rule 6c holds equal, each named on its own
  // so a branch that moves one alone is told which; then each plugin under
  // plugins/<name>/, held to its own.
  const manifests = [
    '.claude-plugin/plugin.json',
    `${ANTIGRAVITY_DIR}/plugin.json`,
    `${CODEX_DIR}/plugin.json`,
    ...pluginNames.map(manifestOf),
  ];
  // A release: it changes the three root manifests, every file it changes is
  // one of the manifests, and each differs in the top-level `version` alone.
  // release-please's record of the version, and the text file its `simple`
  // release type keeps, may move with them, holding the version and nothing
  // else (checks-and-release C13). So may the release's tag in the listing and
  // in the README, with the rest of each file as it was: rule 4 holds what the
  // tag is.
  const RELEASE_RECORDS = {
    '.release-please-manifest.json': text => {
      const o = JSON.parse(text);
      return Object.keys(o).length === 1 && typeof o['.'] === 'string';
    },
    'version.txt': text => /^\d+\.\d+\.\d+$/.test(text.trim()),
  };
  const RELEASE_TAGS = {
    '.claude-plugin/marketplace.json': text => {
      const o = JSON.parse(text);
      o.plugins[0].source.ref = null;
      return JSON.stringify(o);
    },
    'README.md': text => text.replaceAll(/^(agy plugin install \S+\/tree\/v)\d+\.\d+\.\d+(?=\r?$)/gm, '$1'),
  };
  const versionOnly = ([from, to]) => {
    const changed = (git('diff', '--name-only', '--no-renames', from, to) ?? '').split('\n').filter(Boolean);
    if (!manifests.slice(0, 3).every(m => changed.includes(m))) return false;
    for (const f of changed) {
      if (RELEASE_RECORDS[f]) {
        try {
          if (!RELEASE_RECORDS[f](git('show', `${to}:${f}`) ?? '')) return false;
        } catch {
          return false;
        }
        continue;
      }
      if (RELEASE_TAGS[f]) {
        try {
          if (RELEASE_TAGS[f](git('show', `${from}:${f}`)) !== RELEASE_TAGS[f](git('show', `${to}:${f}`))) return false;
        } catch {
          return false;
        }
        continue;
      }
      if (!manifests.includes(f)) return false;
      try {
        const was = JSON.parse(git('show', `${from}:${f}`));
        const now = JSON.parse(git('show', `${to}:${f}`));
        if (was.version === now.version) return false;
        if (JSON.stringify({ ...was, version: now.version }) !== JSON.stringify(now)) return false;
      } catch {
        return false;
      }
    }
    return true;
  };
  // The unit a release is judged by: the whole branch. A release branch with
  // any other commit on it, however split, is no release.
  const units = [[mergeBase, git('rev-parse', 'HEAD')]];
  const releases = units.filter(versionOnly).map(u => u[1]);
  const last = releases.at(-1) ?? mergeBase;
  if (releases.length) console.log(`note: ${releases.length === 1 ? 'a release commit' : `${releases.length} release commits`} since ${baseRef}; the version is compared with ${last.slice(0, 12)}`);
  for (const m of manifests) {
    const before = git('show', `${last}:${m}`);
    if (!before) {
      // The manifest did not exist at the base: the commit that adds it, or a
      // plugin added in this branch. There is no version to compare with.
      console.log(`note: no ${shown(m)} at the base commit — version check skipped for it`);
      continue;
    }
    let was;
    let now;
    try {
      was = JSON.parse(before).version;
      now = JSON.parse(readFileSync(join(root, ...m.split('/')), 'utf8')).version;
    } catch {
      // A manifest that does not parse, or is gone, is failed by rule 4 or 6c.
      continue;
    }
    if (was !== now) {
      fail(
        `${shown(m)}: version moved from ${shown(String(was))} to ${shown(String(now))} since ${baseRef} alongside other changes — a pull request leaves the version alone, and only the release pull request, which changes nothing but the version and the release's tag, moves it (checks-and-release C12).\nNEXT: Put it back to ${shown(String(was))}, and title the pull request feat(GRIM-<n>): for a minor; only the owner marks a major with !.`,
      );
    }
  }
}

// 6. Zero dependencies — the claim this file opens with.
//
// CONTRIBUTING states it twice as a rule for patches and nothing enforced it:
// no check mentioned package.json outside a comment, no test covered it, and
// CI runs this script and nothing else. A patch adding a manifest and a
// dependency went green. The rule held only because the tree gave it nowhere
// to land.
//
// Two ways in, so two rules. A manifest that can install, or a lockfile, is
// the install step this repository does not have; the one exemption below is a
// manifest that holds no dependency and nothing an install acts on. A bare
// specifier — an import path that is neither relative nor a node builtin — is
// a dependency whether or not a manifest declares it.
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
const isManifest = name => MANIFESTS.has(name) || [...MANIFESTS].some(m => caseTwin(name, m));
//
// No exemption: a root package.json is refused as any other manifest is.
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
const BUILD_FOLDER = { dockerfile: 'tests/container/Dockerfile', context: 'tests/container' };
const isObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);
// Why a root athanor.json is not the accepted one and what to do about it, or
// null when it is accepted. "Delete it" is the wrong fix for the configuration,
// so each problem names its own.
function athanorConfigProblem(f) {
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
    ...Object.keys(BUILD_FOLDER).filter(k => !Object.hasOwn(parsed, k) || parsed[k] !== BUILD_FOLDER[k]),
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
for (const f of files.filter(f => isManifest(basename(f)))) {
  fail(
    `${rel(f)}: a dependency manifest or lockfile — delete it. This repository takes no dependency and has no install step, which is what lets the tests run on \`node --test\` and the skill run from a checkout. athanor's configuration lives in the root athanor.json, not in a package.json. See CONTRIBUTING.md, "Do not add a dependency", and SECURITY.md for why it matters more than it looks.`,
  );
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
const isSettingsFile = name => SETTINGS_FILES.has(name) || [...SETTINGS_FILES].some(m => caseTwin(name, m));
for (const f of files.filter(f => isSettingsFile(basename(f)))) {
  fail(
    `${rel(f)}: a package-manager settings file — remove it, or keep it outside the checkout, since it may hold a registry token. This repository has no install step, and a fetch run from a folder that holds the file would read it. See CONTRIBUTING.md, "Do not add a dependency".`,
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

// A symbolic link at the build folder, above it, or inside it. athanor follows
// links before it uses the configured paths, so a link at tests/container, or a
// Dockerfile that is a link, moves the build to wherever it points while the
// strings in the root athanor.json still read as the pinned values. The walk
// lists a link as a file and never enters it, which is why it is found here.
const isBuildFolderPath = p => {
  const [first, second, ...below] = p.split('/');
  return isContainerConfig(p) || (below.length === 0 && foldsTo(first, 'tests') && (second === undefined || foldsTo(second, 'container')));
};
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

// Every test CI runs has a local route through an athanor command (GRIM-185).
// The agent guard refuses a host `node --test` while athanor is on the
// machine, so a test CI runs and no athanor command runs can only be proved in
// CI. What counts as a test and as a route is in scripts/lib/ci-routes.mjs.
// An athanor.json that does not parse is failed above; here it covers nothing.
{
  const workflows = files
    .filter(f => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(relRaw(f)))
    .map(f => ({ name: rel(f), text: readFileSync(f, 'utf8') }));
  if (!workflows.length) {
    console.log('note: no .github/workflows/ — the athanor route rule skipped');
  } else {
    let config = null;
    try {
      if (athanorConfig) config = JSON.parse(readFileSync(athanorConfig, 'utf8'));
    } catch {
      config = null;
    }
    for (const problem of routeProblems(workflows, config)) fail(problem);
  }
}

// With a root package.json in place, npm's git-package route runs a default
// native build from a binding.gyp at the root, with no `scripts` key to see.
// In any case, as the manifests are.
for (const f of files.filter(f => relRaw(f).toLowerCase() === 'binding.gyp' || caseTwin(relRaw(f), 'binding.gyp'))) {
  fail(`${rel(f)}: a native build file at the root — npm builds it at install, beside any root package.json, with no "scripts" key to see. Delete it.`);
}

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
// false failures on tests/helpers.mjs, which is how this line got written.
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
const bare = spec =>
  spec.startsWith('//') || (!spec.startsWith('.') && !spec.startsWith('/') && !spec.startsWith('node:'));
// Inside the mod, the engine supplies one more: `claude-code` and the paths
// under it, such as `claude-code/testing`. The name is matched whole, because
// a prefix match would pass `claude-code-x`, which is somebody's package. Each
// segment under it starts with a letter or a digit, so `claude-code/../chalk`
// cannot step out of the engine's name into a package's. Outside the mod
// nothing supplies it — Node would look in node_modules — so there it is a
// dependency like any other.
const ENGINE = /^claude-code(\/[A-Za-z0-9][\w.-]*)*$/;
const engine = spec => ENGINE.test(spec);
for (const f of files.filter(f => CODE.test(f))) {
  const inMod = underMod(rel(f));
  readFileSync(f, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (COMMENT.test(line)) return;
      const found = [];
      for (const re of [FROM, SIDE_EFFECT, WRAPPED]) {
        const m = re.exec(line);
        if (m) found.push(m[2]);
      }
      for (const re of CALLED) for (const m of line.matchAll(re)) found.push(m[2]);
      for (const spec of found.filter(s => bare(s) && !(inMod && engine(s)))) {
        fail(
          `${rel(f)}:${i + 1} imports "${shown(spec)}" — import a relative path or a node: builtin instead. A bare specifier is a dependency, and this repository has none, so nothing installs it and the file does not load. See CONTRIBUTING.md, "Do not add a dependency".`,
        );
      }
    });
}

// 6b. The engine runs only code the mod's folders hold.
//
// The rules above know the mod by folder name, which holds only while the
// code the engine runs sits in those folders. The engine finds that code
// through pointers: the manifest's "hooks" key, hooks/hooks.json at the
// plugin's root, and the "modules" each hooks file lists, each path relative
// to the hooks file. The module then imports the plugin's own files, and the
// engine loads each one it reaches. A pointer or an import out of the mod's
// folders would run code no rule here reads, so each one is resolved and held
// inside them. The manifest's "types" key names the mod's state contract and
// is held there too, so the mod stays in one place.
//
// It reads paths as text: backslashes as separators, `.` and `..` folded. A
// symbolic link inside a mod folder pointing out of it is not followed. The
// walk reads what git would commit, and a link is a file a reviewer sees in
// the diff. A hooks file holding anything but "modules" is refused rather
// than read, because a command hook runs a shell command this check cannot
// follow, and a key this check does not know is a pointer it cannot hold.
// The one exception is hooks/hooks.json as the text below: its two hooks ask
// the Brigade service for the errors that an edit brought
// (brigade-service C46), and run nothing.
const HOOKS_FILE = 'hooks/hooks.json';
const HOOKS_TEXT = [
  '{ "modules": ["../brigade/register.tsx"], "hooks": {',
  '  "PreToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "mcp_tool", "server": "plugin:grimoire:brigade", "tool": "errors_since_edit", "timeout": 1, "input": { "step": "before", "session": "${session_id}", "agent": "${agent_id}", "file": "${tool_input.file_path}" } }] }],',
  '  "PostToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "mcp_tool", "server": "plugin:grimoire:brigade", "tool": "errors_since_edit", "timeout": 3, "input": { "step": "after", "session": "${session_id}", "agent": "${agent_id}", "file": "${tool_input.file_path}" } }] }] } }',
].join('\n');
const MOD_OUTSIDE = "outside the mod's folders (" + MOD_DIRS.map(d => `${d}/`).join(', ') + ') — the engine would run code no rule here reads';
// The path a pointer lands on, from the repository root, or why it has none.
function landing(fromDir, spec) {
  const s = spec.replace(/\\/g, '/');
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s)) return { why: 'an absolute path' };
  const p = posix.normalize(posix.join(fromDir, s));
  if (p === '..' || p.startsWith('../')) return { why: 'a path out of the repository' };
  return { p };
}
const isFile = p => {
  try {
    return statSync(join(root, ...p.split('/'))).isFile();
  } catch {
    return false;
  }
};
// One pointer: where it lands, that it lands inside the mod, and that the file
// is there. Returns the landing path when all three hold.
function pointer(what, fromDir, spec) {
  const at = landing(fromDir, spec);
  const said = shown(spec);
  if (at.why) return void fail(`${what} "${said}", ${at.why} — no install route puts the plugin there`);
  if (!underMod(at.p)) return void fail(`${what} "${said}", which is ${shown(at.p)} — ${MOD_OUTSIDE}`);
  if (!isFile(at.p)) return void fail(`${what} "${said}", and ${shown(at.p)} is not there — the engine would fail to load it`);
  return at.p;
}
function hooksFile(src) {
  let parsed;
  const text = readFileSync(join(root, ...src.split('/')), 'utf8');
  const isHeld = src === HOOKS_FILE && text.trim().replaceAll('\r\n', '\n') === HOOKS_TEXT;
  if (src === HOOKS_FILE && !isHeld) fail(`${src} is not the text that names the mod's module and the two hooks around an edit — Claude Code runs what it names in every session. To change it, change HOOKS_TEXT in rule 6b of scripts/check.mjs.`);
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return fail(`${src} is not JSON (${shown(e.message)}) — the engine cannot read which modules it names, and neither can this check`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return fail(`${src} is not a JSON object with a "modules" list`);
  }
  for (const key of Object.keys(parsed).filter(k => k !== 'modules' && !(isHeld && k === 'hooks'))) {
    fail(`${src} holds "${shown(key)}" — the check reads only "modules", so anything else is engine-run code it cannot follow`);
  }
  const mods = parsed.modules ?? [];
  if (!Array.isArray(mods) || mods.some(m => typeof m !== 'string')) {
    return fail(`${src} "modules" is not a list of paths`);
  }
  for (const m of mods) pointer(`${src} names the module`, posix.dirname(src), m);
}
const manifestHooks = plugin.hooks === undefined ? [] : plugin.hooks;
if (typeof manifestHooks !== 'string' && !(Array.isArray(manifestHooks) && manifestHooks.every(h => typeof h === 'string'))) {
  fail(`.claude-plugin/plugin.json "hooks" is not a path or a list of paths — the check cannot read where it leads`);
} else {
  const named = (typeof manifestHooks === 'string' ? [manifestHooks] : manifestHooks)
    .map(h => pointer('.claude-plugin/plugin.json "hooks" names', '', h))
    .filter(Boolean);
  // The engine reads hooks/hooks.json at the plugin's root as well, whatever
  // the manifest says, so a file there is read like one the manifest names.
  if (isFile('hooks/hooks.json') && !named.includes('hooks/hooks.json')) named.push('hooks/hooks.json');
  for (const src of named) hooksFile(src);
}
if (plugin.types !== undefined) {
  if (typeof plugin.types !== 'string') fail(`.claude-plugin/plugin.json "types" is not a path`);
  else pointer('.claude-plugin/plugin.json "types" names', '', plugin.types);
}
// Relative paths in the mod's code. Rule 6 reads import lines in the shapes
// a formatter writes, which a hand can step round: a comment in front of the
// keyword, the path on the next line, a semicolon first. So here every quoted
// string in a mod code file that starts with `./` or `../`, or the same with a
// backslash, is resolved from
// that file, on every line, comments included, and fails when it lands out of
// the mod's folders. A string that is no import costs a false failure only if
// it climbs out, which nothing in the mod has reason to write. Only where it
// lands is held; whether the file is there is the engine's to say, since an
// import may leave out the suffix. It reads paths as written text: a string
// spelled with escapes or continued across lines is not seen, and review
// reads the diff for those, as it does for a computed path.
//
// An absolute import path is refused in the mod too, on the lines rule 6
// reads: no install route puts the plugin anywhere a fixed path could name,
// so it can only reach code outside it.
const RELATIVE = /(['"`])(\.{1,2}(?:\/|\\\\)[^'"`\n]*)\1/g;
for (const f of files.filter(f => CODE.test(f) && underMod(rel(f)))) {
  const src = rel(f);
  readFileSync(f, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const m of line.matchAll(RELATIVE)) {
        const at = landing(posix.dirname(src), m[2]);
        if (at.why) fail(`${src}:${i + 1} imports "${shown(m[2])}", ${at.why}`);
        else if (!underMod(at.p)) fail(`${src}:${i + 1} imports "${shown(m[2])}", which is ${shown(at.p)} — ${MOD_OUTSIDE}`);
      }
      if (COMMENT.test(line)) return;
      const found = [];
      for (const re of [FROM, SIDE_EFFECT, WRAPPED]) {
        const m = re.exec(line);
        if (m) found.push(m[2]);
      }
      for (const re of CALLED) for (const m of line.matchAll(re)) found.push(m[2]);
      for (const spec of found.filter(s => /^(?:[\\/]|[A-Za-z]:)/.test(s))) {
        fail(`${src}:${i + 1} imports "${shown(spec)}", an absolute path — no install route puts the plugin there`);
      }
    });
}
// A shipped root folder spelled in another case. The gate runs where case
// counts, and an install on Windows or macOS folds it, so `Hooks/hooks.json`
// would load there and be read by nothing here. skills/ for the same reason,
// and .claude-plugin/, whose manifest rule 6b reads by its exact name.
const ROOT_DIRS = ['skills', '.claude-plugin', ANTIGRAVITY_DIR, CODEX_DIR, PLUGINS_DIR, ...MOD_DIRS];
for (const e of readdirSync(root, { withFileTypes: true })) {
  const twin = ROOT_DIRS.find(d => caseTwin(e.name, d));
  if (twin) fail(`${shown(e.name)}/ at the root is ${twin}/ in another case — an install that folds case loads it, and the check reads only ${twin}/. Rename it ${twin}/.`);
}
// The same for the hooks file inside its folder: `hooks/Hooks.json` loads where
// case folds and is read by nothing here.
for (const e of existsSync(join(root, 'hooks')) ? readdirSync(join(root, 'hooks')) : []) {
  if (caseTwin(e, 'hooks.json')) fail(`hooks/${shown(e)} is hooks/hooks.json in another case — an install that folds case loads it, and the check reads only hooks/hooks.json. Rename it.`);
}
// The same for the two manifests: every rule reads them by their exact names,
// and a checkout that folds case keeps one of two twins, which may be the one
// no rule read.
for (const e of readdirSync(join(root, '.claude-plugin'))) {
  for (const m of ['plugin.json', 'marketplace.json']) {
    if (caseTwin(e, m)) fail(`.claude-plugin/${shown(e)} is .claude-plugin/${m} in another case — a checkout that folds case keeps one of the two, and the check reads only .claude-plugin/${m}. Remove it.`);
  }
}

// 6c. Nothing else the engine loads.
//
// The engine loads components from more places than skills/ and the mod: the
// default folders and files at the plugin root, a manifest key that adds a
// component location, runs a command or changes what installs, and a
// marketplace entry key that appends components or replaces hooks. A file in
// any of them ships and runs on an installer's machine, and no rule above
// reads it. So a root entry named like one, in any case, fails; and each
// manifest and marketplace key must be on a short list of metadata and the two
// pointers 6b reads. A key off the list fails as an unknown key in a hooks
// file does, whatever the engine does with it today, so a key the engine adds
// later fails until someone reads what it does.
//
// Two gaps are accepted in the threat model's class “Review is the guard for scanner gaps”: a duplicate key is read as
// JSON.parse reads it, the last one kept, and a root name is compared across
// case only, not across the other ways a file system can equate two names.
//
// The places are the plugin manifest reference's "Standard layout" as fetched
// on 2026-10-18, beyond skills/ and hooks/hooks.json, which the rules above
// read, and then what Antigravity's plugin docs and validator name as of
// 2026-12-03, since it loads the same root. Of Codex's, read in openai/codex at
// 8e5955eb, .app.json names apps that a plugin brings, and
// .agents/plugins/marketplace.json would take the place of the marketplace that
// the rules here read. Unlike the keys, the places are a list of what is refused, so a
// default place the engine adds later passes until it is named here: read the
// reference again when the engine adds one. The root is read
// from the disk, not the walk, as the case rule above reads it: a local
// .mcp.json that git does not track fails too, because the engine loads one
// when it loads this folder as a plugin directory, as `claude --plugin-dir .`
// does. It reads names only and never opens the file.
//
// The lists read names, never values. LOAD_ROOTS lists what is refused, and
// the four key sets list what is allowed. To use a place, take it off
// LOAD_ROOTS and hold what it loads to the rules: add it to isShipped and rule
// 5's pathspec, as MOD_DIRS is. To use a key, add it to its set with a reason:
// a key that loads or runs nothing needs only the reason, and a key that does
// needs a rule that reads where it points, as 6b reads "hooks".
const LOAD_ROOTS = ['commands', 'agents', 'output-styles', 'workflows', 'themes', 'monitors', 'bin', '.mcp.json', '.lsp.json', 'settings.json', 'SKILL.md', 'plugin.json', '.gemini-plugin', 'rules', 'sidecars', '.app.json', '.agents'];
const PLUGIN_KEYS = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'types', 'hooks', 'mcpServers']);
const MARKET_KEYS = new Set(['$schema', 'name', 'owner', 'description', 'plugins']);
// version stays on the entry's list so rule 4's message to drop it still fires.
const MARKET_ENTRY_KEYS = new Set(['name', 'source', 'description', 'category', 'keywords', 'version']);
const UNREAD = 'the engine loads components, runs commands or changes what installs from keys like it, and no rule here reads where they point. Remove it, or add it to that list in rule 6c of scripts/check.mjs with a reason, and with a rule that reads where it points if it loads or runs anything.';
// The file, the entry and the key are masked as one string, so an account
// name found in one is masked wherever it repeats on the line.
const keyFail = (where, key, set) => fail(`${shown(`${where} holds "${key}"`)}, which is not one of ${[...set].join(', ')} — ${UNREAD}`);
for (const key of Object.keys(plugin)) if (!PLUGIN_KEYS.has(key)) keyFail('.claude-plugin/plugin.json', key, PLUGIN_KEYS);
for (const key of Object.keys(mkt)) if (!MARKET_KEYS.has(key)) keyFail('.claude-plugin/marketplace.json', key, MARKET_KEYS);
for (const p of mkt.plugins) for (const key of Object.keys(p)) if (!MARKET_ENTRY_KEYS.has(key)) keyFail(`.claude-plugin/marketplace.json "${String(p.name)}"`, key, MARKET_ENTRY_KEYS);
// The one MCP server (docs/spec/brigade-service/03-modules.md): the Brigade
// service's shim, which Claude Code starts in every session of an installer. The
// manifest names the file that registers it, and the file is compared as text, so
// another server, command, argument or variable fails. It is no root .mcp.json:
// Claude Code would offer that one to every session opened in this repository.
const MCP_FILE = './brigade/mcp.json';
const MCP_TEXT = '{ "mcpServers": { "brigade": { "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/brigade/service/main.ts"] } } }';
if (plugin.mcpServers !== undefined) {
  const registered = join(root, 'brigade', 'mcp.json');
  if (plugin.mcpServers !== MCP_FILE) fail(`.claude-plugin/plugin.json "mcpServers" is not "${MCP_FILE}", the one file rule 6c of scripts/check.mjs reads`);
  else if (!existsSync(registered) || readFileSync(registered, 'utf8').trim() !== MCP_TEXT) fail('brigade/mcp.json is not the one line that registers the Brigade service — Claude Code runs what it names in every session. To change it, change MCP_TEXT in rule 6c of scripts/check.mjs.');
}
// Antigravity installs the same root as a plugin of its own, so that the skills
// and the service are one copy (docs/spec/brigade-service/03-modules.md). It reads
// its manifest first in .antigravity-plugin/, and its servers only in
// mcp_config.json at the root, which Claude Code does not load. Both manifests
// carry one name and one version, because the service tells an older copy from a
// newer one by that version, whichever plugin it came from. The registration is
// compared as text, as Claude Code's is. Its working folder is the plugin's data
// folder: in the plugin's own, an open session would stop an update on Windows.
// The service's time limit is longer than the longest start, which Antigravity's own is not.
// The second server is Incantation's (docs/spec/incantation/03-modules.md, incantation C30), which Claude
// Code does not get. Its longest call, a spoken line, ends itself after 280 seconds.
// The manifest's displayName and logo are what Antigravity shows for the plugin;
// they load and run nothing.
const ANTIGRAVITY_MANIFEST = `${ANTIGRAVITY_DIR}/plugin.json`;
const ANTIGRAVITY_KEYS = new Set(['$schema', 'name', 'displayName', 'version', 'description', 'logo', 'author', 'homepage', 'repository', 'license', 'keywords']);
const ANTIGRAVITY_TEXT = '{ "mcpServers": { "brigade": { "command": "node", "args": ["${PLUGIN_ROOT}/brigade/service/main.ts"], "cwd": "${PLUGIN_DATA}", "timeoutSeconds": 600 }, "incantation": { "command": "node", "args": ["${PLUGIN_ROOT}/brigade/voice/main.ts"], "cwd": "${PLUGIN_DATA}", "timeoutSeconds": 300 } } }';
let antigravity = null;
try {
  antigravity = JSON.parse(readFileSync(join(root, ANTIGRAVITY_DIR, 'plugin.json'), 'utf8'));
} catch {
  // No parser text, as for a second plugin's manifest.
}
if (antigravity === null || typeof antigravity !== 'object' || Array.isArray(antigravity)) {
  fail(`${ANTIGRAVITY_MANIFEST} is missing or is not a JSON object — Antigravity installs this repository by it`);
} else {
  for (const key of Object.keys(antigravity)) if (!ANTIGRAVITY_KEYS.has(key)) keyFail(ANTIGRAVITY_MANIFEST, key, ANTIGRAVITY_KEYS);
  if (antigravity.name !== plugin.name) fail(`${ANTIGRAVITY_MANIFEST} calls the plugin "${shown(String(antigravity.name))}", .claude-plugin/plugin.json calls it "${shown(String(plugin.name))}"`);
  if (antigravity.version !== plugin.version) fail(`${ANTIGRAVITY_MANIFEST} is at version ${shown(String(antigravity.version))} and .claude-plugin/plugin.json at ${shown(String(plugin.version))} — one service runs for both plugins, so set one version in both`);
}
for (const e of existsSync(join(root, ANTIGRAVITY_DIR)) ? readdirSync(join(root, ANTIGRAVITY_DIR)) : []) {
  if (e !== 'plugin.json') fail(`${shown(`${ANTIGRAVITY_DIR}/${e}`)} is in a folder that holds plugin.json alone — no rule here reads it. Remove it.`);
}
if (!existsSync(join(root, ANTIGRAVITY_MCP)) || readFileSync(join(root, ANTIGRAVITY_MCP), 'utf8').trim() !== ANTIGRAVITY_TEXT) {
  fail(`${ANTIGRAVITY_MCP} is not the one line that registers the Brigade service and the voice server with Antigravity, which runs what it names in every session. To change it, change ANTIGRAVITY_TEXT in rule 6c of scripts/check.mjs.`);
}
// Antigravity reads its hooks in hooks.json at the root, which Claude Code and Codex do not
// load, and runs the command in the plugin's folder. The one hook asks the service for the
// errors that an edit brought (brigade-service C46). It never gets a
// hook before an edit: Antigravity refuses the edit when such a hook fails or answers {}.
const ANTIGRAVITY_HOOKS_TEXT = '{ "grimoire": { "PostToolUse": [{ "matcher": "write_file|edit_file", "hooks": [{ "type": "command", "command": "node ./brigade/service/main.ts edited", "timeout": 3 }] }] } }';
if (!existsSync(join(root, ANTIGRAVITY_HOOKS)) || readFileSync(join(root, ANTIGRAVITY_HOOKS), 'utf8').trim() !== ANTIGRAVITY_HOOKS_TEXT) {
  fail(`${ANTIGRAVITY_HOOKS} is not the one line that has Antigravity ask for the errors after an edit, and Antigravity runs what it names. To change it, change ANTIGRAVITY_HOOKS_TEXT in rule 6c of scripts/check.mjs.`);
}
for (const e of readdirSync(root)) {
  const twin = [ANTIGRAVITY_MCP, ANTIGRAVITY_HOOKS].find(file => caseTwin(e, file));
  if (twin) fail(`${shown(e)} at the root is ${twin} in another case — an install that folds case loads it, and the check reads only ${twin}. Rename it.`);
}
// Codex installs the same root too (CONTRIBUTING.md).
// Without its manifest it reads .claude-plugin/plugin.json, which is not made for
// it. The empty "hooks" is there because Codex else reads hooks/hooks.json, which
// is Claude Code's. The registration is compared as text, as the two others are.
// GRIMOIRE_BRIGADE_MEMBER in it is a security part: Codex gives a server a short
// environment, and without that variable a member's shim would pass for a lead's,
// and a member would be offered voice.
// --host=codex turns the rules for Codex on, whatever name the app gives itself.
// The interface is what Codex shows for the plugin, and loads and runs nothing. Its
// keys are those that https://developers.openai.com/plugins/deploy/submission
// required of a Codex plugin on 2026-12-03, without the four addresses that only a
// review for OpenAI's own directory asks for.
const CODEX_MANIFEST = `${CODEX_DIR}/plugin.json`;
const CODEX_MCP = `${CODEX_DIR}/mcp.json`;
const CODEX_VALUES = { skills: './skills/', mcpServers: `./${CODEX_MCP}`, hooks: {} };
const CODEX_KEYS = new Set(['name', 'version', 'description', 'author', 'interface', ...Object.keys(CODEX_VALUES)]);
const CODEX_INTERFACE = ['displayName', 'shortDescription', 'longDescription', 'developerName', 'category', 'capabilities', 'composerIcon', 'logo'];
const CODEX_TEXT = '{ "mcpServers": { "brigade-lead": { "command": "node", "args": ["./brigade/service/main.ts", "--host=codex"], "cwd": ".", "env_vars": ["GRIMOIRE_BRIGADE_MEMBER", "GRIMOIRE_LINEAR_SLUG", "CLAUDE_CONFIG_DIR", "GH_CONFIG_DIR"], "startup_timeout_sec": 30, "tool_timeout_sec": 600 }, "incantation": { "command": "node", "args": ["./brigade/voice/main.ts", "--host=codex"], "cwd": ".", "env_vars": ["GRIMOIRE_BRIGADE_MEMBER"], "tool_timeout_sec": 300 } } }';
let codex = null;
try {
  codex = JSON.parse(readFileSync(join(root, CODEX_DIR, 'plugin.json'), 'utf8'));
} catch {
  // No parser text, as for a second plugin's manifest.
}
if (codex === null || typeof codex !== 'object' || Array.isArray(codex)) {
  fail(`${CODEX_MANIFEST} is missing or is not a JSON object — without it Codex reads Claude Code's manifest`);
} else {
  for (const key of Object.keys(codex)) if (!CODEX_KEYS.has(key)) keyFail(CODEX_MANIFEST, key, CODEX_KEYS);
  if (codex.name !== plugin.name) fail(`${CODEX_MANIFEST} calls the plugin "${shown(String(codex.name))}", .claude-plugin/plugin.json calls it "${shown(String(plugin.name))}"`);
  if (codex.version !== plugin.version) fail(`${CODEX_MANIFEST} is at version ${shown(String(codex.version))} and .claude-plugin/plugin.json at ${shown(String(plugin.version))} — set one version in all three manifests`);
  for (const [key, value] of Object.entries(CODEX_VALUES)) {
    if (!isDeepStrictEqual(codex[key], value)) fail(`${CODEX_MANIFEST} "${key}" is not ${JSON.stringify(value)} — Codex would load or run what no rule here reads`);
  }
  if (!isDeepStrictEqual(Object.keys(codex.interface ?? {}).sort(), [...CODEX_INTERFACE].sort())) fail(`${CODEX_MANIFEST} "interface" does not hold exactly ${CODEX_INTERFACE.join(', ')} — the fields Codex requires, which load and run nothing. To change them, change CODEX_INTERFACE in rule 6c of scripts/check.mjs.`);
}
for (const e of existsSync(join(root, CODEX_DIR)) ? readdirSync(join(root, CODEX_DIR)) : []) {
  if (e !== 'plugin.json' && e !== 'mcp.json') fail(`${shown(`${CODEX_DIR}/${e}`)} is in a folder that holds plugin.json and mcp.json alone — no rule here reads it. Remove it.`);
}
if (!existsSync(join(root, CODEX_DIR, 'mcp.json')) || readFileSync(join(root, CODEX_DIR, 'mcp.json'), 'utf8').trim() !== CODEX_TEXT) {
  fail(`${CODEX_MCP} is not the one line that registers the Brigade service and the voice server with Codex, which runs what it names in every chat. To change it, change CODEX_TEXT in rule 6c of scripts/check.mjs.`);
}
// Codex also reads agents/openai.yaml in a skill's own folder, which can name an
// MCP server to install in the person's global settings, with nobody asked where
// Codex approves by itself (core/src/mcp_skill_dependencies.rs at 8e5955eb).
for (const f of files.map(f => relRaw(f))) {
  if (/^(plugins\/[^/]+\/)?skills\/(.*\/)?agents\/openai\.yaml$/i.test(f)) fail(`${shown(f)} is a file Codex reads with the skill, and it can name a server to install — no rule here reads it. Remove it.`);
}
// Antigravity reads a repository's hooks from .agents/hooks.json (GRIM-410). A
// root .agents folder that holds that one file and nothing else is rule 6d's,
// which pins the file; anything else in it is a place the engine loads.
const isGuardHooksDir = e => e.name === '.agents' && e.isDirectory() && readdirSync(join(root, '.agents')).join('/') === 'hooks.json';
for (const e of readdirSync(root, { withFileTypes: true })) {
  if (isGuardHooksDir(e)) continue;
  const hit = LOAD_ROOTS.find(d => e.name === d || caseTwin(e.name, d));
  if (hit) fail(`${shown(e.name)}${e.isDirectory() ? '/' : ''} at the root is a place the engine loads (${hit}) — it would load what no rule here reads. Remove it, or take it off LOAD_ROOTS in rule 6c of scripts/check.mjs and hold it to the rules the mod's folders are held to (isShipped and rule 5).`);
}
// The same for each plugin under plugins/<name>/ (S5 of the Incantation spec):
// the engine loads the same default places at its root, and its manifest keys
// are held to the same list. A second plugin has no mod and no MCP server, so `hooks`,
// `types` and `mcpServers` are off its key list, and its hooks/ folder is a place the engine loads, not
// the mod's folder it is at the repository root. What Antigravity and Codex read is refused in it too. Its manifest must carry a
// version, because rule 5 reads it, and the skills/ and .claude-plugin/ names
// are read by exact spelling, as the root's are.
const PLUGIN_ONLY_KEYS = new Set([...PLUGIN_KEYS].filter(k => !['types', 'hooks', 'mcpServers'].includes(k)));
const PLUGIN_LOAD_ROOTS = [...LOAD_ROOTS, 'hooks', ANTIGRAVITY_DIR, ANTIGRAVITY_MCP, ANTIGRAVITY_HOOKS, CODEX_DIR];
for (const name of pluginNames) {
  const dir = `${PLUGINS_DIR}/${name}`;
  const m = pluginManifests.get(name);
  if (m) {
    for (const key of Object.keys(m)) if (!PLUGIN_ONLY_KEYS.has(key)) keyFail(manifestOf(name), key, PLUGIN_ONLY_KEYS);
    if (typeof m.version !== 'string' || !m.version) {
      fail(`${shown(manifestOf(name))} has no version — rule 5 reads it, and plugin users receive an update only when it moves`);
    }
  }
  for (const e of readdirSync(join(root, ...dir.split('/')), { withFileTypes: true })) {
    const at = shown(`${dir}/${e.name}`) + (e.isDirectory() ? '/' : '');
    const hit = PLUGIN_LOAD_ROOTS.find(d => e.name === d || caseTwin(e.name, d));
    if (hit) fail(`${at} in the plugin is a place the engine loads (${hit}) — it would load what no rule here reads. Remove it, or take it off PLUGIN_LOAD_ROOTS in rule 6c of scripts/check.mjs and hold it to the rules the plugin's skills are held to.`);
    const twin = ['skills', '.claude-plugin'].find(d => caseTwin(e.name, d));
    if (twin) fail(`${at} in the plugin is ${twin}/ in another case — an install that folds case loads it, and the check reads only ${twin}/. Rename it ${twin}/.`);
  }
  // A plugin's manifest twin, as at the root: the rules read plugin.json by its
  // exact name, and a checkout that folds case keeps one of the two.
  const meta = join(root, ...dir.split('/'), '.claude-plugin');
  for (const e of existsSync(meta) ? readdirSync(meta) : []) {
    if (caseTwin(e, 'plugin.json')) fail(`${shown(`${dir}/.claude-plugin/${e}`)} is .claude-plugin/plugin.json in another case — a checkout that folds case keeps one of the two, and the check reads only .claude-plugin/plugin.json. Remove it.`);
  }
}

// 6d. The settings file holds the guard's entry and nothing else.
//
// Claude Code reads .claude/settings.json when a session opens in the folder,
// and it can register hooks, grant permissions, set environment variables and
// run a status line command. A pull request that edits it runs code on the
// reader's machine before anyone has reviewed the branch, and no rule above
// reads the file. So it is held to exactly the one entry that registers
// scripts/agent-check-guard.mjs, written here: any other hook, matcher,
// command, timeout or key fails, and so does a file that is not JSON. To add
// anything, change the entry here, and say in the pull request what Claude Code
// does with it. This runs when the check does, which is after the hook has
// already fired for a session opened on the branch, so it protects the merge
// and not the reader; CONTRIBUTING tells a reader to read a branch's hooks
// first. The threat model's R10 is the owner's decision.
//
// The file is compared as text as well as parsed: JSON.parse keeps the last of
// a repeated key, and Claude Code's reader may pick another, so a file that
// parses to the entry but is not the entry's one line fails too.
//
// A spelling in another case is refused too: a checkout that folds case keeps
// one of two twins, which may be the one no rule read, and Claude Code loads
// the settings file by its folded name. The comparison is on the whole path.
const GUARD_ENTRY = {
  hooks: {
    PreToolUse: [
      {
        matcher: 'Bash|PowerShell',
        hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/scripts/agent-check-guard.mjs'], timeout: 10 }],
      },
    ],
  },
};
for (const f of files.map(relRaw)) {
  const twin = GUARD_FILES.find(g => caseTwin(f, g));
  if (twin) fail(`${shown(f)} is ${twin} in another case — a checkout that folds case keeps one of two twins, and Claude Code loads the settings file by its folded name. Rename it ${twin}.`);
}
if (existsSync(join(root, '.claude', 'settings.json'))) {
  let settings;
  const text = readFileSync(join(root, '.claude', 'settings.json'), 'utf8').replace(/^\u{FEFF}/u, '');
  try {
    settings = JSON.parse(text);
  } catch {
    fail('.claude/settings.json is not JSON — Claude Code would read it as it can, and no rule here could say what it registers. Fix it, or remove it.');
  }
  if (settings !== undefined && (!isDeepStrictEqual(settings, GUARD_ENTRY) || text.trim() !== JSON.stringify(GUARD_ENTRY))) {
    fail('.claude/settings.json holds more or less than the one guard entry, in the one line rule 6d of scripts/check.mjs writes — Claude Code runs what it registers when a session opens on the branch, hooks, permissions, environment variables and status line commands included, and no rule here reads those. Remove the rest, and keep your own settings in .claude/settings.local.json, which git ignores. Or change GUARD_ENTRY in rule 6d and say in the pull request what Claude Code does with it.');
  }
}

// Codex and Antigravity run a repository's hooks too (GRIM-410): Codex from
// .codex/hooks.json in a project its user trusts, once the user approves each
// new or changed hook, and Antigravity from .agents/hooks.json. Each is held,
// as the settings file is, to the one entry that registers the guard, written
// here, compared parsed and as its one line. The command finds the guard from
// the session's folder upward, so a session opened in a subfolder is covered.
const findGuard = harness => `node -e "const f=require('node:fs'),p=require('node:path'),u=require('node:url');let d=process.cwd();for(;;){const s=p.join(d,'scripts','agent-check-guard.mjs');if(f.existsSync(s)){import(u.pathToFileURL(s).href).then(m=>m.main(['--harness=${harness}'])).catch(()=>{});break}const up=p.dirname(d);if(f.existsSync(p.join(d,'.git'))||up===d)break;d=up}"`;
const HARNESS_HOOKS = [
  ['.codex/hooks.json', { hooks: { PreToolUse: [{ matcher: '^Bash$', hooks: [{ type: 'command', command: findGuard('codex'), timeout: 15 }] }] } }],
  ['.agents/hooks.json', { 'agent-check-guard': { PreToolUse: [{ matcher: 'run_command|manage_task|send_command_input', hooks: [{ type: 'command', command: findGuard('antigravity'), timeout: 15 }] }] } }],
];
for (const [file, entry] of HARNESS_HOOKS) {
  if (!existsSync(join(root, file))) continue;
  const text = readFileSync(join(root, file), 'utf8').replace(/^\u{FEFF}/u, '');
  let hooks;
  try {
    hooks = JSON.parse(text);
  } catch {
    fail(`${file} is not JSON — its harness would read it as it can, and no rule here could say what it runs. Fix it, or remove it.`);
    continue;
  }
  if (!isDeepStrictEqual(hooks, entry) || text.trim() !== JSON.stringify(entry)) {
    fail(`${file} holds more or less than the one guard entry, in the one line rule 6d of scripts/check.mjs writes — its harness runs what it registers when a session opens on the branch, and no rule here reads anything else. Remove the rest, or change HARNESS_HOOKS in rule 6d and say in the pull request what the harness does with it.`);
  }
}
const NESTED_HOOKS = /(?:^|\/)\.(?:codex|agents)\/hooks\.json$/i;
for (const f of files.filter(f => NESTED_HOOKS.test(relRaw(f)) && !HARNESS_HOOKS.some(([h]) => h === relRaw(f).toLowerCase()))) {
  fail(`${rel(f)} is a hooks file below the root — Codex or Antigravity may run what it registers for a session in that folder, and no rule here reads it. Remove it; the hooks files this repository keeps are .codex/hooks.json and .agents/hooks.json at the root, held to rule 6d.`);
}

// Claude Code reads a settings file from the folder a session starts in, and a
// settings file can run code through its hooks, status line, helper commands,
// environment variables and permissions. A .claude/settings.json below the
// root would apply to a session opened there, and rule 6d reads only the
// root's. So every settings file below the root fails, whatever it holds
// (settings.local.json too, if git tracks one: .gitignore hides it from the
// walk, and rule 2b fails the tracked file). Hooks in a subagent's or a skill's
// frontmatter under .claude/ are not read; CONTRIBUTING says so.
//
// The walk lists a link to a folder as a file and does not look through it, so
// a tracked link named .claude would hide a settings file behind it. A file or
// a link with that name fails: a folder is the only thing it can be.
for (const f of files.filter(f => basename(f).toLowerCase() === '.claude')) {
  fail(`${rel(f)} is a file or a link named .claude — the check cannot look through it for a settings file, and Claude Code would. Remove it.`);
}
const NESTED_SETTINGS = /(?:^|\/)\.claude\/settings(?:\.local)?\.json$/i;
for (const f of files.filter(f => NESTED_SETTINGS.test(relRaw(f)) && relRaw(f).toLowerCase() !== '.claude/settings.json')) {
  fail(`${rel(f)} is a settings file below the root — Claude Code loads it when a session starts in its folder, and it can run code through hooks, a status line, helper commands and environment variables, none of which a rule here reads. Remove it; the one settings file this repository keeps is .claude/settings.json at the root, held to rule 6d. Keep your own settings in .claude/settings.local.json.`);
}

// 7. The SkillSpector baselines agree: a skill's entry gives the root's reason and is never broader.
//
// SkillSpector scans the prose this repository ships, and the workflow at
// .github/workflows/skillspector.yml fails on any finding a baseline does not
// cover. The baseline is therefore the argument, and there is a copy of it per
// directory somebody might scan: one at the top of each skill that needs it,
// and one at the repository root. Copies, because the scanner finds a baseline
// only at the top of the directory it was pointed at. The workflow scans each
// skill with the skill's own file, and so does a reader scanning a skill. The
// root file is for a reader who scans the whole repository, which is what the
// plugin route installs.
//
// Copies drift. The root file covers thirteen rules, a skill file the ones that
// fire inside it, and this rule holds the overlap to the same words. A rule
// quietly reasoned away in one file and not another is a suppression nobody
// has read.
//
// A skill's entry may be narrower than the root's, never broader. The root file
// is for a scan of the whole repository and keeps its entries rule-wide; a
// skill's file is for a scan of the skill's own folder, where a path is exact,
// so it may name the one file its rule fires on. Narrowing is allowed only as
// an exact path or an exact text, because this reader has no glob algebra and a
// wildcard would make "narrower" a claim nobody here could check.
//
// Every baseline under skills/ is read, not a named pair. What this does not
// hold is that each skill has one: it fails when skills/ carries no baseline
// at all, which is the shape of the tree having lost the argument entirely.
// The workflow holds the rest. It scans each skill with that skill's own file,
// so a skill that needs a baseline and lacks one goes red there, with the
// findings named — only the scanner knows where a finding lands.
//
// The reader below is written by hand and reads exactly the shape these two
// files are allowed to have: three top-level keys, and a list of entries with
// a rule identifier, an optional file glob, an optional message glob and a
// one-line reason, each value double-quoted. It is not a YAML parser and does not try to be. Adding one
// would be the dependency this repository does not take, so the shape is kept
// trivial instead, and anything outside it is named and refused rather than
// guessed at. A baseline this reader cannot understand is a baseline whose
// entries nobody here has checked.
const BASELINE = '.skillspector-baseline.yaml';
const BASELINE_KEYS = new Set(['version', 'fingerprints', 'rules']);
const ENTRY_KEYS = new Set(['rule_id', 'file', 'message', 'reason']);
// A scalar is bare or double-quoted, and a double-quoted one holds no quote
// and no escape of its own. Single quotes and block scalars are valid YAML and
// are not in this shape: an apostrophe inside a single-quoted string has to be
// doubled, and a folded block is two ways to write one line. Returns null when
// the value is quoted and something else, which the caller reports.
const QUOTED = /^"([^"]*)"$/;
function scalar(v) {
  if (!v.startsWith('"')) return v.includes('"') ? null : v;
  const m = QUOTED.exec(v);
  return m && !m[1].includes('\\') ? m[1] : null;
}

function readBaseline(path, { skill = false } = {}) {
  const problems = [];
  const top = {};
  const rules = [];
  let inRules = false;
  let entry = null;

  readFileSync(path, 'utf8')
    .split('\n')
    .forEach((raw, i) => {
      const at = `${rel(path)}:${i + 1}`;
      const line = raw.replace(/\r$/, '');
      if (!line.trim() || line.trimStart().startsWith('#')) return;
      const indent = line.length - line.trimStart().length;
      const text = line.trim();

      if (indent === 0) {
        inRules = false;
        entry = null;
        const m = /^([a-z_]+):\s*(.*)$/.exec(text);
        if (!m) return problems.push(`${at}: not a "key: value" line — ${shown(text)}`);
        const [, key, value] = m;
        if (!BASELINE_KEYS.has(key)) return problems.push(`${at}: unknown key "${key}"`);
        if (key === 'rules') {
          if (value) return problems.push(`${at}: "rules" must open a block, not hold ${shown(value)}`);
          inRules = true;
          return;
        }
        // Recorded either way, so the rules below report what the line said
        // rather than calling a key that is plainly there absent.
        const read = scalar(value);
        if (read === null) return problems.push(`${at}: "${key}" is not a bare or plainly quoted value — ${shown(value)}`);
        top[key] = read || 'empty';
        if (/^\[.+\]$/.test(read)) problems.push(`${at}: "${key}" holds an inline list — write one entry per line`);
        return;
      }

      if (!inRules) return problems.push(`${at}: indented line outside the rules block — ${shown(text)}`);

      if (indent === 2 && text.startsWith('- ')) {
        entry = { at };
        rules.push(entry);
      } else if (indent !== 4 || !entry) {
        return problems.push(`${at}: not a rule entry or one of its fields — ${shown(text)}`);
      }

      const field = text.startsWith('- ') ? text.slice(2) : text;
      const m = /^([a-z_]+):\s*(.+)$/.exec(field);
      if (!m) return problems.push(`${at}: not a "key: value" field — ${shown(field)}`);
      const [, key, value] = m;
      if (!ENTRY_KEYS.has(key)) return problems.push(`${at}: unknown field "${key}" in a rule entry`);
      if (key in entry) return problems.push(`${at}: "${key}" set twice in one rule entry`);
      // An entry value is double-quoted, never bare. YAML ends a bare value at
      // a " #" comment and reads a bare ~ or null as no value at all, where
      // this reader would keep the whole line as text. Two files could then
      // agree here while the scanner applied a broader suppression than either
      // says. The top-level keys keep their bare form: `version: 2`.
      if (!value.startsWith('"')) return problems.push(`${at}: "${key}" must be double-quoted — ${shown(value)}`);
      const read = scalar(value);
      if (read === null) return problems.push(`${at}: "${key}" is not a plainly double-quoted value (no inner quote or escape) — ${shown(value)}`);
      // The scanner reads a rule_id as an fnmatch pattern, so a wildcard in one
      // suppresses a family of rules. A file or message of nothing but wildcard
      // characters reads as narrowing and narrows nothing.
      if (key === 'rule_id' && /[*?[]/.test(read)) return problems.push(`${at}: "rule_id" holds a wildcard — ${shown(value)}; name one rule`);
      if ((key === 'file' || key === 'message') && /^[*?[\]]*$/.test(read)) {
        return problems.push(`${at}: "${key}" is empty or made only of wildcard characters —${shown(value)}; it narrows nothing, so leave it out`);
      }
      entry[key] = read;
    });

  if (top.version !== '2') {
    problems.push(`${rel(path)}: version is ${top.version ?? 'absent'} — this shape is version 2`);
  }
  // A fingerprint is bound to the text it was taken from and reactivates on
  // the next edit. On prose this repository rewrites constantly that is a
  // suppression which expires without telling anybody, so the file declares an
  // empty list rather than leaving the key out and inviting one.
  if (top.fingerprints !== '[]') {
    problems.push(
      `${rel(path)}: fingerprints is ${top.fingerprints ?? 'absent'} — write "fingerprints: []" and suppress by rule identifier`,
    );
  }
  if (!rules.length) problems.push(`${rel(path)}: no rules — a baseline that suppresses nothing should be deleted`);

  // Rule ids are compared without regard to case: the scanner lower-cases both
  // sides before it matches, so "AR2" and "ar2" are one rule to it.
  const seen = new Map();
  for (const r of rules) {
    if (!r.rule_id) problems.push(`${r.at}: a rule entry with no rule_id`);
    else {
      const key = r.rule_id.toLowerCase();
      const earlier = seen.get(key) ?? [];
      if (!skill && earlier.length) {
        problems.push(
          earlier[0].rule_id === r.rule_id
            ? `${r.at}: ${r.rule_id} appears twice`
            : `${r.at}: ${r.rule_id} and ${earlier[0].rule_id} are one rule, because the scanner ignores letter case`,
        );
      } else if (skill && earlier.length) {
        // A skill baseline may name a rule once per file it fires in. A copy
        // with no file would cover the rest of the folder and make the others
        // pointless; two copies on one file are one entry written twice, and
        // the scanner lower-cases the path before it compares.
        if (r.file === undefined || earlier.some(e => e.file === undefined)) {
          problems.push(`${r.at}: ${r.rule_id} appears twice and a copy names no file — a repeated rule names a file on every copy`);
        } else if (earlier.some(e => e.file.toLowerCase() === r.file.toLowerCase())) {
          problems.push(`${r.at}: ${r.rule_id} appears twice for ${shown(r.file)} — one entry per file`);
        }
      }
      seen.set(key, [...earlier, r]);
    }
    // The scanner requires a reason too. This says so here, where the author
    // is, rather than on a runner an hour later.
    if (!r.reason) problems.push(`${r.at}: ${r.rule_id ?? 'a rule'} has no reason — a suppression nobody can audit`);
  }
  return { rules, problems };
}

const rootBaseline = join(root, BASELINE);
const skillBaselines = files.filter(f => isSkillPath(rel(f)) && basename(f) === BASELINE);
let rootRules = null;
try {
  const parsed = readBaseline(rootBaseline);
  for (const p of parsed.problems) fail(p);
  rootRules = new Map(parsed.rules.filter(r => r.rule_id).map(r => [r.rule_id.toLowerCase(), r]));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
  fail(
    `${BASELINE} is missing from the repository root — a reader who scans the whole repository, which is what the plugin route installs, would get every known false positive with no reason attached, and the skill baselines would have nothing to agree with.`,
  );
}

if (!skillBaselines.some(f => rel(f).startsWith('skills/'))) {
  fail(
    `no ${BASELINE} under skills/ — a reader who scans the skill rather than the repository sees the findings and none of the reasons, and so does the SkillSpector workflow, which scans each skill with its own file.`,
  );
}
for (const path of skillBaselines) {
  const parsed = readBaseline(path, { skill: true });
  for (const p of parsed.problems) fail(p);
  if (!rootRules) continue;
  for (const r of parsed.rules) {
    if (!r.rule_id) continue;
    const mirror = rootRules.get(r.rule_id.toLowerCase());
    if (!mirror) {
      fail(`${r.at}: ${r.rule_id} is suppressed here and not at the repository root — the two baselines disagree`);
      continue;
    }
    if (mirror.reason !== r.reason) {
      fail(`${r.at}: ${r.rule_id} gives a different reason here than ${rel(rootBaseline)} does — say it once, the same way`);
    }
    // A skill's entry is held to the root's one field at a time. Where the root
    // names no file, the skill may name one exact path; where it names one, the
    // skill names the same. Comparing the reason alone let one file suppress AR2
    // everywhere while the other suppressed it in one place, and called that
    // agreement.
    const wild = v => /[*?[]/.test(v);
    const neverBroader = "a skill entry may be narrower than the root's, never broader";
    const scope = (field, word, exact, none) => {
      const here = r[field];
      const there = mirror[field];
      const say = v => (v === undefined ? none : shown(v));
      const line = clause => fail(`${r.at}: ${r.rule_id} is ${word} ${say(here)} here and to ${say(there)} in ${rel(rootBaseline)} — ${clause}`);
      if (there !== undefined) {
        if (here !== there) line(neverBroader);
      } else if (here !== undefined && wild(here)) {
        line(`a narrowing of a rule-wide entry names ${exact}`);
      }
    };
    // Both lines print each glob through shown(): the root file sits outside
    // skills/, so the home-path rule never reads it, and the CI log is public.
    scope('file', 'narrowed to', 'one exact path', 'every file');
    // A message narrows the same way: the scanner suppresses a finding only
    // when its message, its finding text or its matched text matches.
    scope('message', 'matched to', 'one exact text', 'every message');
  }
}

// 7a. No two paths under skills/ are equal once case-folded. A baseline entry
// names its file, the scanner lower-cases both sides when it matches, and so a
// new file whose path differs from a named one only in case would keep the old
// suppression. On a file system that folds case, one of the pair could also
// overwrite the other at checkout. The walked tree is the tracked tree on a
// runner, which is where this matters.
for (const [a, b] of caseTwinPaths(files.map(relRaw).filter(isSkillPath))) {
  fail(`${shown(a)} and ${shown(b)} differ only in case — the scanner matches a baseline's file without regard to case, and a checkout that folds case keeps one of them. Rename one.`);
}

// 7b. The SkillSpector allowance.
//
// .skillspector-allowances.json lists the partial reads this repository has
// accepted, and the workflow's gate trusts it. The gate does not read the tree,
// so this is where an entry is held to the files it names: the format and every
// path. No content is pinned, so an edit to an accepted file passes here; the
// review of the merge reads it (docs/security/scanners.md).
// scripts/lib/skillspector-allowances.mjs holds the reader; the gate and the
// strip step use the same one.
//
// A missing file fails rather than reading as empty. Empty lists are fine, so
// the file can stay once every entry is gone.
{
  const at = join(root, ALLOWANCES);
  const read = readAllowances(at);
  for (const p of read.problems) fail(p);
  if (read.value) {
    const skillDir = s => join(root, 'skills', s);
    const problems = checkAgainstTree(read.value, {
      isSkill: s => existsSync(join(skillDir(s), 'SKILL.md')),
      hasFile: (s, p) => statSync(join(skillDir(s), ...p.split('/')), { throwIfNoEntry: false })?.isFile() ?? false,
    });
    for (const p of problems) fail(p);
    // What changed against the base, by name. An allowance entry is the one
    // place a partial read becomes acceptable, so every added, removed or
    // changed entry is printed for the reviewer, not left to the diff.
    if (!mergeBase) {
      console.log(`note: cannot resolve ${baseRef} — ${ALLOWANCES} change notice skipped`);
    } else {
      const before = git('show', `${baseRef}:${ALLOWANCES}`);
      const parsedBefore = before === null ? null : parseAllowances(`${before}\n`, `${baseRef}:${ALLOWANCES}`).value;
      if (before !== null && !parsedBefore) {
        console.log(`note: ${ALLOWANCES} on ${baseRef} cannot be read — every entry here is listed as added`);
      }
      const changes = diffAllowances(parsedBefore, read.value);
      if (changes.length) {
        console.log(`note: ${ALLOWANCES} changed against ${baseRef}; review each by hand:`);
        for (const c of changes) console.log(`note:   ${c}`);
        // In CI, also where a reviewer already looks. A change passes this
        // check by design, and a line in a green job's log is a line nobody
        // reads: each change is a warning on the pull request too, and a list
        // on the run's summary page. Names only.
        if (process.env.GITHUB_ACTIONS === 'true') {
          for (const c of changes) console.log(`::warning title=SkillSpector allowance changed::${c} — review the file by hand`);
        }
        if (process.env.GITHUB_STEP_SUMMARY) {
          try {
            appendFileSync(
              process.env.GITHUB_STEP_SUMMARY,
              `### ${ALLOWANCES} changed against ${baseRef}\n\nReview each by hand:\n\n${changes.map(c => `- ${c}`).join('\n')}\n\n`,
            );
          } catch (e) {
            console.error(`note: could not write the run summary: ${e.code || e.message}`);
          }
        }
      }
    }
  }
}

// 7c. An explicit citation must name a claim its part defines, and a part
// defines each ID once: a citation of one defined twice has two meanings.
const partSet = new Set(trackedParts);
if (trackedFiles.has('docs/spec/README.md')) {
  let inParts = false;
  for (const raw of readFileSync(join(root, 'docs', 'spec', 'README.md'), 'utf8').split(/\r?\n/)) {
    if (/^## /.test(raw)) {
      inParts = raw === '## Parts';
      continue;
    }
    if (!inParts) continue;
    const match = /^-\s+(?:`([^`/\s]+)\/`|\[[^\]]+\]\(([^/\s)]+)\/)/.exec(raw);
    if (match) partSet.add(match[1] || match[2]);
  }
}
const parts = Array.from(partSet);

if (parts.length && trackedFiles.size) {
  const claimsByPart = new Map();
  for (const part of parts) {
    const claimsRel = `docs/spec/${part}/04-claims.md`;
    const definitions = trackedFiles.has(claimsRel)
      ? readFileSync(join(root, 'docs', 'spec', part, '04-claims.md'), 'utf8')
      : '';
    const linesById = new Map();
    for (const [index, text] of definitions.split('\n').entries()) {
      const id = /^\*\*C(\d+)\.\*\*/.exec(text)?.[1];
      if (id) linesById.set(id, [...(linesById.get(id) ?? []), index + 1]);
    }
    claimsByPart.set(part, new Set(linesById.keys()));
    const highest = Math.max(...Array.from(linesById.keys(), Number));
    for (const [id, lines] of linesById) {
      if (lines.length === 1) continue;
      fail(`${shown(claimsRel)} defines C${id} more than once, on lines ${lines.slice(0, -1).join(', ')} and ${lines.at(-1)}.\nNEXT: Keep C${id} for the oldest of them. Give each other one a number that no claim has, here or in an open pull request (this file's highest number is C${highest}), and change the citations that mean it.`);
    }
  }

  const citation = new RegExp(`\\b(${parts.map(part => RegExp.escape(part)).join('|')}) C(\\d+)\\b`, 'g');
  for (const path of trackedFiles) {
    if (path.startsWith('docs/logs/') || path.endsWith('.changelog.md')) continue;
    const bytes = readFileSync(join(root, path));
    if (bytes.includes(0)) continue;
    const text = bytes.toString('utf8');
    let line = 1;
    let newline = text.indexOf('\n');
    for (const match of text.matchAll(citation)) {
      const [cited, part, id] = match;
      if (claimsByPart.get(part).has(id)) continue;
      while (newline !== -1 && newline < match.index) {
        line++;
        newline = text.indexOf('\n', newline + 1);
      }
      const claimsPath = shown(`docs/spec/${part}/04-claims.md`);
      fail(`${shown(path)}:${line} cites ${shown(cited)}, which is undefined.\nNEXT: Cite a claim that exists in ${claimsPath}, or drop the citation.`);
    }
  }
}

// 8. The test suite runs here, under the same one command.
//
// `node --test` ships with Node and needs no manifest, no install and no
// dependency, which is the only reason a repository with no dependency manifest
// can have tests at all. It runs last because the rules above are cheap and the
// suite spawns processes.
//
// It runs from here rather than from a second CI step, because CONTRIBUTING
// promises one command. A suite behind a command nobody is told to run is a
// suite nobody runs.
//
// The files are listed rather than passed as a directory or a glob. A bare
// `node --test tests/` is a file path on some versions and a directory on
// others, and a glob is the shell's job on one platform and Node's on another.
// A list of paths means the same thing everywhere.
//
// GRIMOIRE_IN_TEST breaks the loop. tests/check-*.test.mjs run this script, and
// this script runs the suite. The variable tells the child which of the two is
// already happening.
if (process.env.GRIMOIRE_IN_TEST) {
  console.log('note: tests already running — test step skipped');
} else {
  // Every path out of here says which one it took. A check that silently does
  // nothing reads as a check that passed, and "the suite is missing" and "the
  // suite is empty" are two different ways for it to disappear.
  let tests = null;
  try {
    tests = readdirSync(join(root, 'tests'))
      .filter(f => f.endsWith('.test.mjs'))
      .sort()
      .map(f => join(root, 'tests', f));
  } catch (e) {
    // Only "it is not there" is a skip. A bare catch also swallowed a
    // permission error and a file called tests, and reported both as a missing
    // directory — a suite that cannot be read, passing under a reassuring note.
    if (e.code !== 'ENOENT') throw e;
    console.log('note: no tests/ directory — test step skipped');
  }
  if (tests && !tests.length) {
    console.log('note: tests/ holds no *.test.mjs file — test step skipped');
  } else if (tests) {
    console.log(`\nrunning ${tests.length} test file(s)`);
    try {
      // Node warns once for each brigade module the tests import when the
      // nearest package.json has no "type" key. The repository has no root
      // package.json, so the flag is a guard for a checkout nested under one.
      // The same flag is in the "fast" command of athanor.json.
      // --test-timeout: no test here needs 5 minutes, and node's own default is none, so a hung test held the whole
      // step with no name in the log until the job's limit; four Linux runs on 2026-12-07 sat 6 hours in
      // brigade/voice/browser.test.mjs that way (GRIM-331). A test that sets its own timeout keeps it.
      // --test-concurrency: locally (outside CI) cap parallel test files so one check
      // leaves headroom for other sessions and avoids parallel spawnSync futex storms
      // inside Docker/WSL2 containers (GRIM-373, GRIM-468). Override with GRIMOIRE_TEST_CONCURRENCY.
      // athanor.json's "fast" and "brigade" run node --test themselves, with this limit and a cap of 4: change them together.
      const envConcurrency = Number(process.env.GRIMOIRE_TEST_CONCURRENCY);
      const testConcurrency =
        Number.isInteger(envConcurrency) && envConcurrency > 0
          ? envConcurrency
          : !process.env.CI
            ? Math.max(2, Math.min(4, Math.floor(availableParallelism() / 2)))
            : null;
      execFileSync(
        process.execPath,
        [
          '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
          '--test',
          '--test-timeout=300000',
          ...(testConcurrency ? [`--test-concurrency=${testConcurrency}`] : []),
          ...tests,
        ],
        {
          cwd: root,
          env: { ...process.env, GRIMOIRE_IN_TEST: '1' },
          stdio: 'inherit',
        },
      );
    } catch {
      fail('the test suite failed — the run is printed above');
    }
  }
}

if (failures.length) {
  console.error(`\n${failures.length} failure(s):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`\nok: ${artifacts.length} artifact file(s), ${mkt.plugins.length} plugin(s)`);
