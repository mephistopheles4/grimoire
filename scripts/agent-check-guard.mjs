#!/usr/bin/env node
// The hook behind .claude/settings.json, .codex/hooks.json and
// .agents/hooks.json (GRIM-353, GRIM-410). Each harness runs it before a shell
// call, with the call as JSON on standard input.
//
// It refuses `gh pr merge`: pull requests here merge as GitHub's stacked pull
// requests, a stack with `gh stack merge` and a single pull request with the
// asynchronous merge, as docs/agents/issue-tracker.md says. The rule reads the
// command's words only; it asks nothing of GitHub and reads no REST path, so a
// merge some other way passes.
//
// It does no more. It reads the command as data, never runs it, and never
// changes it. It starts no program, writes nothing and sends nothing.
//
// Everything that is not a refusal is silence: exit 0, nothing on standard
// output, nothing on standard error. That is deliberate. A hook that answers
// with an explicit allow skips the owner's permission prompt for the call, and
// silence leaves their rules in force. A bug in this file fails the same way,
// because a guard that fails closed would block all work in the repository.
// This is a nudge: `main`'s ruleset is what holds a merge. The threat model's
// R10, which is the owner's decision, covers what a tracked hook exposes.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The refusal: what failed, then the step (AGENTS.md, "Refusals"). Fixed text:
// nothing from the command is echoed into it, so a token in the command cannot
// come back out through it.
export const MERGE_REFUSAL = [
  'Refused: `gh pr merge` does not merge here; GitHub refuses it on a stacked pull request.',
  'NEXT: merge a stack with `gh stack merge <top-pr> --yes --squash`, and a single pull request with the asynchronous merge, `gh api -X PUT repos/<owner>/<repo>/pulls/<n>/merge-async -f merge_method=squash -f sha=<full sha>`, as docs/agents/issue-tracker.md ("Merge it") says.',
].join(' ');

// The command as segments of tokens. Quotes are read first, so text inside
// them is one token of data; the body of a heredoc or a PowerShell here-string
// is skipped as data; and only then do `;`, `|`, `&&`, `||`, a lone `&`, a
// parenthesis, a brace and a line break end a segment. A backslash is a path
// character, not an escape, except before a double quote inside double quotes
// in Bash; PowerShell escapes with a backtick, so a path ending in a backslash
// inside double quotes closes there. A line continuation (a backslash in Bash,
// a backtick in PowerShell, then a line break) joins the two lines. An unclosed
// quote runs to the end of the command.
function segmentsOf(command, bash) {
  command = command.replace(bash ? /\\\r?\n/g : /`\r?\n/g, ' ');
  const segments = [];
  let tokens = [];
  let current = '';
  let started = false;
  let heredocs = [];
  const endToken = () => {
    if (started) tokens.push(current);
    current = '';
    started = false;
  };
  const endSegment = () => {
    endToken();
    if (tokens.length) segments.push(tokens);
    tokens = [];
  };
  const n = command.length;
  let i = 0;
  while (i < n) {
    const c = command[i];
    if (c === "'") {
      started = true;
      i++;
      while (i < n && command[i] !== "'") current += command[i++];
      i++;
    } else if (c === '"') {
      started = true;
      i++;
      while (i < n && command[i] !== '"') {
        if ((command[i] === (bash ? '\\' : '`') || (bash && command[i] === '`')) && command[i + 1] === '"') {
          current += '"';
          i += 2;
        } else current += command[i++];
      }
      i++;
    } else if ((c === '@' && (command[i + 1] === "'" || command[i + 1] === '"')) && /^[ \t]*\r?\n/.test(command.slice(i + 2))) {
      // A PowerShell here-string: its body runs to a line that opens with the
      // same quote and `@`.
      const close = command.indexOf(`\n${command[i + 1]}@`, i + 2);
      started = true;
      current += '@';
      i = close === -1 ? n : close + 3;
    } else if (c === '<' && command.startsWith('<<', i) && !command.startsWith('<<<', i)) {
      let j = i + 2;
      const strip = command[j] === '-';
      if (strip) j++;
      while (command[j] === ' ' || command[j] === '\t') j++;
      const quote = command[j] === "'" || command[j] === '"' ? command[j++] : '';
      let delimiter_ = '';
      while (j < n && !/[\s;|&()<>]/.test(command[j]) && command[j] !== quote) delimiter_ += command[j++];
      if (quote && command[j] === quote) j++;
      if (delimiter_) heredocs.push({ word: delimiter_, strip });
      endToken();
      tokens.push('<<');
      i = j;
    } else if (c === '\n') {
      endSegment();
      i++;
      // The bodies of the heredocs this line opened, in order.
      for (const { word, strip } of heredocs) {
        while (i < n) {
          const eol = command.indexOf('\n', i);
          const line = command.slice(i, eol === -1 ? n : eol).replace(/\r$/, '');
          i = eol === -1 ? n : eol + 1;
          if ((strip ? line.replace(/^\t+/, '') : line) === word) break;
        }
      }
      heredocs = [];
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endToken();
      i++;
    } else if (c === ';' || c === '|' || c === '(' || c === ')' || c === '{' || c === '}') {
      endSegment();
      i += command.startsWith('||', i) ? 2 : 1;
    } else if (c === '&') {
      if (current.endsWith('>') || command[i + 1] === '>') {
        // A redirect, `2>&1` or `&>`, is part of the word it sits in.
        started = true;
        current += c;
        i++;
      } else if (command.startsWith('&&', i)) {
        endSegment();
        i += 2;
      } else {
        endSegment();
        i++;
      }
    } else {
      started = true;
      current += c;
      i++;
    }
  }
  endSegment();
  return segments;
}

// True when the segment runs `gh pr merge`: a `gh` program, by any path, or a
// `gh-app.mjs` helper that runs gh, with `pr` then `merge` after it.
function isPrMerge(tokens) {
  const at = tokens.findIndex(t => {
    const name = t.replace(/\\/g, '/').split('/').pop().toLowerCase();
    return name === 'gh' || name === 'gh.exe' || name === 'gh-app.mjs';
  });
  if (at === -1) return false;
  for (let i = at + 1; i < tokens.length - 1; i++) if (tokens[i] === 'pr' && tokens[i + 1] === 'merge') return true;
  return false;
}

// The command a hook's input holds, and the shells to read it in (GRIM-410).
// Claude Code names its shell. Codex calls every shell `Bash`, PowerShell on
// Windows included, and Antigravity's run_command runs PowerShell on Windows,
// so their commands are read both ways, and a match either way counts.
function commandOf(input, harness) {
  if (harness === 'antigravity') {
    const call = input.toolCall;
    if (!call || typeof call !== 'object' || !call.args || typeof call.args !== 'object') return null;
    if (call.name === 'run_command' && typeof call.args.CommandLine === 'string') return [call.args.CommandLine, [true, false]];
    if ((call.name === 'send_command_input' || call.name === 'manage_task') && typeof call.args.Input === 'string') return [call.args.Input, [true, false]];
    return null;
  }
  if (input.tool_name !== 'Bash' && input.tool_name !== 'PowerShell') return null;
  const command = input.tool_input?.command;
  if (typeof command !== 'string') return null;
  return [command, harness === 'codex' ? [true, false] : [input.tool_name === 'Bash']];
}

// The seam. Returns { reason } to refuse the call, and null for everything
// else. `harness` is `claude` (the default), `codex` or `antigravity`.
export function decide(input, { harness = 'claude' } = {}) {
  try {
    if (!input || typeof input !== 'object') return null;
    const found = commandOf(input, harness);
    if (!found) return null;
    const [command, shells] = found;
    return shells.some(bash => segmentsOf(command, bash).some(isPrMerge)) ? { reason: MERGE_REFUSAL } : null;
  } catch {
    return null;
  }
}

// Each harness reads a refusal on standard output, with exit 0 (GRIM-410).
// Claude Code and Codex read the same `hookSpecificOutput`, and Codex only
// these three fields (exit 2 is reported to fail open in Codex on Windows);
// Antigravity reads `{ decision, reason }`.
export async function main(argv = process.argv.slice(2)) {
  const harness = argv.find(a => a.startsWith('--harness='))?.slice('--harness='.length) ?? 'claude';
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const refusal = decide(input, { harness });
    if (!refusal) return;
    if (harness === 'antigravity') {
      process.stdout.write(`${JSON.stringify({ decision: 'deny', reason: refusal.reason })}\n`);
    } else {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: refusal.reason },
      }));
    }
  } catch {
    // Silence, whatever went wrong.
  }
  process.exitCode = 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
