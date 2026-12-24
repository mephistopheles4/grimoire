// Rule 6b of scripts/check.mjs. The engine runs only code the mod's folders hold.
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

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { caseTwin } from './case.mts';
import { specifiersOn } from './dependencies.mts';
import { readManifests } from './manifests.mts';
import { shown } from './printable.mts';
import { ANTIGRAVITY_DIR, CODE, CODEX_DIR, MOD_DIRS, PLUGINS_DIR, pathsIn, underMod } from './shipped.mts';
import { walk } from './tree.mts';

const HOOKS_FILE = 'hooks/hooks.json';
const HOOKS_TEXT = [
  '{ "modules": ["../brigade/register.tsx"], "hooks": {',
  '  "PreToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "mcp_tool", "server": "plugin:grimoire:brigade", "tool": "errors_since_edit", "timeout": 1, "input": { "step": "before", "session": "${session_id}", "agent": "${agent_id}", "file": "${tool_input.file_path}" } }] }],',
  '  "PostToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "mcp_tool", "server": "plugin:grimoire:brigade", "tool": "errors_since_edit", "timeout": 3, "input": { "step": "after", "session": "${session_id}", "agent": "${agent_id}", "file": "${tool_input.file_path}" } }] }] } }',
].join('\n');
const MOD_OUTSIDE = "outside the mod's folders (" + MOD_DIRS.map(d => `${d}/`).join(', ') + ') — the engine would run code no rule here reads';
// The path a pointer lands on, from the repository root, or why it has none.
function landing(fromDir: string, spec: string): { why: 'an absolute path' | 'a path out of the repository'; p?: undefined } | { p: string; why?: undefined } {
  const s = spec.replace(/\\/g, '/');
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s)) return { why: 'an absolute path' };
  const p = posix.normalize(posix.join(fromDir, s));
  if (p === '..' || p.startsWith('../')) return { why: 'a path out of the repository' };
  return { p };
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

export function modCodeProblems(root: string, files = walk(root).files, { plugin } = readManifests(root)) {
  const problems: string[] = [];
  const fail = (m: string) => problems.push(m);
  const { rel } = pathsIn(root);
  const isFile = (p: string) => {
    try {
      return statSync(join(root, ...p.split('/'))).isFile();
    } catch {
      return false;
    }
  };
  // One pointer: where it lands, that it lands inside the mod, and that the file
  // is there. Returns the landing path when all three hold.
  function pointer(what: string, fromDir: string, spec: string) {
    const at = landing(fromDir, spec);
    const said = shown(spec);
    if (at.why) return void fail(`${what} "${said}", ${at.why} — no install route puts the plugin there`);
    if (!underMod(at.p)) return void fail(`${what} "${said}", which is ${shown(at.p)} — ${MOD_OUTSIDE}`);
    if (!isFile(at.p)) return void fail(`${what} "${said}", and ${shown(at.p)} is not there — the engine would fail to load it`);
    return at.p;
  }
  function hooksFile(src: string) {
    let parsed;
    const text = readFileSync(join(root, ...src.split('/')), 'utf8');
    const isHeld = src === HOOKS_FILE && text.trim().replaceAll('\r\n', '\n') === HOOKS_TEXT;
    if (src === HOOKS_FILE && !isHeld) fail(`${src} is not the text that names the mod's module and the two hooks around an edit — Claude Code runs what it names in every session. To change it, change HOOKS_TEXT in scripts/lib/mod-code.mts.`);
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return fail(`${src} is not JSON (${shown((e as Error).message)}) — the engine cannot read which modules it names, and neither can this check`);
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fail(`${src} is not a JSON object with a "modules" list`);
    }
    for (const key of Object.keys(parsed).filter(k => k !== 'modules' && !(isHeld && k === 'hooks'))) {
      fail(`${src} holds "${shown(key)}" — the check reads only "modules", so anything else is engine-run code it cannot follow`);
    }
    const mods = parsed.modules ?? [];
    if (!Array.isArray(mods) || mods.some((m: unknown) => typeof m !== 'string')) {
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
      .filter(Boolean) as string[];
    // The engine reads hooks/hooks.json at the plugin's root as well, whatever
    // the manifest says, so a file there is read like one the manifest names.
    if (isFile('hooks/hooks.json') && !named.includes('hooks/hooks.json')) named.push('hooks/hooks.json');
    for (const src of named) hooksFile(src);
  }
  if (plugin.types !== undefined) {
    if (typeof plugin.types !== 'string') fail(`.claude-plugin/plugin.json "types" is not a path`);
    else pointer('.claude-plugin/plugin.json "types" names', '', plugin.types);
  }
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
        for (const spec of specifiersOn(line).filter(s => /^(?:[\\/]|[A-Za-z]:)/.test(s))) {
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
  return problems;
}
