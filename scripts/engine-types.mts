#!/usr/bin/env node
// Writes the engine's types, which the type check needs (GRIM-278, GRIM-740).
//
//   node scripts/engine-types.mts
//
// The files that import `claude-code` need its declarations. They are Anthropic's, so git ignores them. Claude
// Code's own plugin-authoring skill carries them, and Claude Code unpacks that skill into its temporary folder
// before it finds that nobody is signed in. So this starts the `claude` on PATH with an empty config folder and
// no key: it ends with "Not logged in", and no model is called. Its exit code says nothing; the file is the gate.
//
// Exits 0 once the types are written, 1 when Claude Code left no such file or more than one.

import { spawnSync } from 'node:child_process';
import { copyFileSync, globSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ENGINE_TYPES = '.claude-plugin/types/claude-code/index.d.ts';
const ROOT = join(import.meta.dirname, '..');
const KEYS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'];

/** Starts Claude Code with `config` as its config folder and `tmp` as its temporary one. Returns why it did not start, if so. */
function startClaude(config: string, tmp: string): string | undefined {
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_TMPDIR: tmp };
  for (const key of KEYS) delete env[key];
  return spawnSync('claude', ['-p', '/plugin-authoring'], { env, input: '', timeout: 60_000, windowsHide: true }).error?.message;
}

/** Has `start` unpack the skill, and copies the types it holds to their place under `root`. */
export function writeEngineTypes(root = ROOT, start: typeof startClaude = startClaude): { ok: boolean; lines: string[] } {
  const folder = mkdtempSync(join(tmpdir(), 'grimoire-engine-types-'));
  const tmp = join(folder, 'tmp');
  try {
    mkdirSync(tmp);
    const error = start(join(folder, 'config'), tmp);
    const found = globSync('**/plugin-authoring/types/claude-code.d.ts', { cwd: tmp });
    if (found.length !== 1) {
      return { ok: false, lines: [
        `Claude Code left ${found.length || 'no'} claude-code.d.ts, where one was expected${error ? ` (${error})` : ''}.`,
        'NEXT: Check that `claude --version` runs, then run `claude -p "/plugin-authoring"` by hand with CLAUDE_CODE_TMPDIR set to an empty folder, and find where it now unpacks the skill.',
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
