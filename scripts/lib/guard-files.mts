// Rule 6d of scripts/check.mjs. The settings file holds the guard's entry and nothing else.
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

import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { caseTwin } from './case.mts';
import { shown } from './printable.mts';
import { GUARD_FILES, pathsIn } from './shipped.mts';
import { walk } from './tree.mts';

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

// Codex and Antigravity run a repository's hooks too (GRIM-410): Codex from
// .codex/hooks.json in a project its user trusts, once the user approves each
// new or changed hook, and Antigravity from .agents/hooks.json. Each is held,
// as the settings file is, to the one entry that registers the guard, written
// here, compared parsed and as its one line. The command finds the guard from
// the session's folder upward, so a session opened in a subfolder is covered.
const findGuard = (harness: string) => `node -e "const f=require('node:fs'),p=require('node:path'),u=require('node:url');let d=process.cwd();for(;;){const s=p.join(d,'scripts','agent-check-guard.mjs');if(f.existsSync(s)){import(u.pathToFileURL(s).href).then(m=>m.main(['--harness=${harness}'])).catch(()=>{});break}const up=p.dirname(d);if(f.existsSync(p.join(d,'.git'))||up===d)break;d=up}"`;
const HARNESS_HOOKS: [file: string, entry: object][] = [
  ['.codex/hooks.json', { hooks: { PreToolUse: [{ matcher: '^Bash$', hooks: [{ type: 'command', command: findGuard('codex'), timeout: 15 }] }] } }],
  ['.agents/hooks.json', { 'agent-check-guard': { PreToolUse: [{ matcher: 'run_command|manage_task|send_command_input', hooks: [{ type: 'command', command: findGuard('antigravity'), timeout: 15 }] }] } }],
];
const NESTED_HOOKS = /(?:^|\/)\.(?:codex|agents)\/hooks\.json$/i;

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
const NESTED_SETTINGS = /(?:^|\/)\.claude\/settings(?:\.local)?\.json$/i;

export function guardFileProblems(root: string, files = walk(root).files) {
  const problems: string[] = [];
  const fail = (m: string) => problems.push(m);
  const { rel, relRaw } = pathsIn(root);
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
      fail('.claude/settings.json holds more or less than the one guard entry, in the one line scripts/lib/guard-files.mts writes — Claude Code runs what it registers when a session opens on the branch, hooks, permissions, environment variables and status line commands included, and no rule here reads those. Remove the rest, and keep your own settings in .claude/settings.local.json, which git ignores. Or change GUARD_ENTRY there and say in the pull request what Claude Code does with it.');
    }
  }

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
      fail(`${file} holds more or less than the one guard entry, in the one line scripts/lib/guard-files.mts writes — its harness runs what it registers when a session opens on the branch, and no rule here reads anything else. Remove the rest, or change HARNESS_HOOKS there and say in the pull request what the harness does with it.`);
    }
  }
  for (const f of files.filter(f => NESTED_HOOKS.test(relRaw(f)) && !HARNESS_HOOKS.some(([h]) => h === relRaw(f).toLowerCase()))) {
    fail(`${rel(f)} is a hooks file below the root — Codex or Antigravity may run what it registers for a session in that folder, and no rule here reads it. Remove it; the hooks files this repository keeps are .codex/hooks.json and .agents/hooks.json at the root, held to rule 6d.`);
  }

  for (const f of files.filter(f => basename(f).toLowerCase() === '.claude')) {
    fail(`${rel(f)} is a file or a link named .claude — the check cannot look through it for a settings file, and Claude Code would. Remove it.`);
  }
  for (const f of files.filter(f => NESTED_SETTINGS.test(relRaw(f)) && relRaw(f).toLowerCase() !== '.claude/settings.json')) {
    fail(`${rel(f)} is a settings file below the root — Claude Code loads it when a session starts in its folder, and it can run code through hooks, a status line, helper commands and environment variables, none of which a rule here reads. Remove it; the one settings file this repository keeps is .claude/settings.json at the root, held to rule 6d. Keep your own settings in .claude/settings.local.json.`);
  }
  return problems;
}
