// What this repository ships, and the names and small helpers that the rules of scripts/check.mjs share.

import { existsSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { caseTwin } from './case.mts';
import { masked, printable, shown } from './printable.mts';

// A path as a rule tests it, and as a failure names it. Every path a failure names comes through `rel`, so a file name
// holding a line break prints on one line and a home in it prints masked.
export function pathsIn(root: string) {
  const relRaw = (p: string) => relative(root, p).split(sep).join('/');
  return { relRaw, rel: (p: string) => shown(relRaw(p)) };
}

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
export const MOD_DIRS = ['brigade', 'hooks'];
export const underMod = (src: string) => MOD_DIRS.some(d => src.startsWith(`${d}/`));
// A second plugin lives at plugins/<name>/, with its own manifest, skills and
// version, and is listed in the marketplace beside the root plugin. Everything
// in its folder ships to whoever installs it, so every rule that holds the root
// plugin's skills holds its folder too (docs/spec/incantation/03-modules.md). It has
// no mod: the engine's mod places are refused in it by rule 6c.
export const PLUGINS_DIR = 'plugins';
export const underPlugin = (src: string) => src.startsWith(`${PLUGINS_DIR}/`);

// The plugin folders on disk, by name. Read from the disk, as the root's load
// places are, so a folder no marketplace entry lists is still held.
export const pluginNamesIn = (root: string) => existsSync(join(root, PLUGINS_DIR))
  ? readdirSync(join(root, PLUGINS_DIR), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)
  : [];

export const manifestOf = (name: string) => `${PLUGINS_DIR}/${name}/.claude-plugin/plugin.json`;

// What Antigravity reads of the root plugin, which it installs from the same
// folder: its manifest, its MCP registration and its hooks. Rule 6c holds them.
export const ANTIGRAVITY_DIR = '.antigravity-plugin';
export const ANTIGRAVITY_MCP = 'mcp_config.json';
export const ANTIGRAVITY_HOOKS = 'hooks.json';
// What Codex reads of the same folder: its manifest and its MCP registration,
// both in this one. Rule 6c holds them.
export const CODEX_DIR = '.codex-plugin';
// Every other place the engine loads from is refused by rule 6c, so none of
// them is read here.
export const isShipped = (src: string) => src.startsWith('skills/') || underMod(src) || underPlugin(src);
// Code: every suffix Node or the engine loads a module from. The rules that
// read code read all of them, so a suffix is never a way round one. In any
// case, too: an install that folds case loads x.TS as it loads x.ts.
export const CODE = /\.(ts|tsx|jsx|js|mjs|cjs|mts|cts)$/i;

// A minified file is one long line, and a refusal nobody can read is a refusal
// nobody acts on. The CI log is public and outlives a rewritten commit, so the
// account name is masked before the line is cut; see scripts/lib/printable.mts.
export const excerpt = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}...` : s);
// A string from a file, for a failure line: masked before it is cut, as rule
// 2 does, so a cut cannot drop the home path that tells the masker the name.
export const quoted = (s: string) => printable(excerpt(masked(s)));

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
export const foldsTo = (name: string, wanted: string) => name === wanted || caseTwin(name, wanted);
export const isContainerConfig = (src: string) => {
  if (src === 'athanor.json') return true;
  const [first, second, ...below] = src.split('/');
  return below.length > 0 && foldsTo(first, 'tests') && foldsTo(second, 'container');
};

// The two files that run when an agent session opens on a branch (issue 377):
// the settings file that registers the guard, and the guard. Like the container
// config, a reader reads them before opening a session on a branch they did not
// write, so rule 2c holds them to the hidden-character rule too. The match
// ignores letter case, as the container config's does: a checkout that folds
// case keeps one of two twins.
export const GUARD_FILES = ['.claude/settings.json', 'scripts/agent-check-guard.mjs', '.codex/hooks.json', '.agents/hooks.json'];
export const isGuardFile = (src: string) => GUARD_FILES.includes(src.toLowerCase());
