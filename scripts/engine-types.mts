#!/usr/bin/env node
// Writes the engine's types, which the type check needs (GRIM-278, GRIM-740).
//
//   node scripts/engine-types.mts
//
// The files that import `claude-code` need its declarations. They are Anthropic's, so git ignores them. Claude
// Code's own plugin-authoring skill carries them, and Claude Code unpacks that skill into its temporary folder
// before it finds that nobody is signed in. So this starts the `claude` on PATH in an empty folder, with empty
// config folders (the Console sign-in has one of its own) and none of your Claude or Anthropic variables, which
// name keys, settings and cloud providers. It ends with "Not logged in", and no model is called. Settings an
// organisation manages on the computer still load, and so do a repository's own when your temporary folder is
// inside it. Its exit code says nothing; the file is the gate.
//
// Exits 0 once the types are written, 1 when Claude Code left no such file or more than one.

import { spawnSync } from 'node:child_process';
import { copyFileSync, globSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ENGINE_TYPES = '.claude-plugin/types/claude-code/index.d.ts';
const ROOT = join(import.meta.dirname, '..');
/** What could sign Claude Code in, or hand it settings: as scripts/claude-page-check.mts leaves out. */
const YOURS = /^(ANTHROPIC_|CLAUDE|NODE_OPTIONS$)/i;

type Start = { cwd: string; env: NodeJS.ProcessEnv };

/** Starts Claude Code. Returns why it did not start, if so. */
const startClaude = (start: Start): string | undefined =>
  spawnSync('claude', ['-p', '/plugin-authoring'], { ...start, input: '', timeout: 60_000, windowsHide: true }).error?.message;

/** Has `start` unpack the skill, and copies the types it holds to their place under `root`. */
export function writeEngineTypes(root = ROOT, start: typeof startClaude = startClaude): { ok: boolean; lines: string[] } {
  const folder = mkdtempSync(join(tmpdir(), 'grimoire-engine-types-'));
  const [cwd, config, tmp] = ['work', 'config', 'tmp'].map(name => join(folder, name));
  try {
    for (const one of [cwd, config, tmp]) mkdirSync(one);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !YOURS.test(name)));
    const error = start({ cwd, env: { ...env, CLAUDE_CONFIG_DIR: config, ANTHROPIC_CONFIG_DIR: config, CLAUDE_CODE_TMPDIR: tmp, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } });
    const found = globSync('**/plugin-authoring/types/claude-code.d.ts', { cwd: tmp });
    if (found.length !== 1) {
      return { ok: false, lines: [
        `Claude Code left ${found.length || 'no'} claude-code.d.ts, where one was expected${error ? ` (${error})` : ''}.`,
        'NEXT: Check that `claude --version` runs; on Windows this needs the native claude.exe, as it cannot start the claude.cmd that npm installs. When it does run, this version unpacks its plugin-authoring skill elsewhere: find where in CLAUDE_CODE_TMPDIR, and change the pattern in scripts/engine-types.mts. Do not start the skill by hand, as that uses your own sign-in.',
      ] };
    }
    const target = join(root, ENGINE_TYPES);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(tmp, found[0]), target);
    return { ok: true, lines: [`Wrote ${ENGINE_TYPES}.`] };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { ok, lines } = writeEngineTypes();
  console.log(lines.join('\n'));
  process.exitCode = ok ? 0 : 1;
}
