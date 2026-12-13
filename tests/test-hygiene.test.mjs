// Structural guard for test hygiene (GRIM-301, GRIM-468, PACT-214/228).
// Keeps new tests from copying fixed sleeps, duplicate wait/socket helpers, or
// untimed spawnSync calls. See CONTRIBUTING.md ("Wait for the event, not for a time").
//
// Rules enforced across every tests/**/*.test.mjs and brigade/**/*.test.{mjs,ts,tsx}:
//   1. No untimed spawnSync() — pass `timeout:` or use tests/helpers.mjs:run().
//   2. No local copies of `until`, `shortTmp`, or setTimeout-based `sleep`/`tick`/`settle`/`settled`.
//      Import `until`, `untilEnded`, `shortTmp` from brigade/service/wait.mjs instead.
//   3. No bare real-clock `setTimeout(`, `setInterval(`, or `sleep(` unless:
//      - the file enables fake timers (`mock.timers.enable(`), OR
//      - the line (or immediately preceding line) carries `// wall-clock: <non-empty reason>`, OR
//      - the file is in LEGACY_RATCHET (strictly shrinking until removed in GRIM-301 T2-T4).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = 'tests/test-hygiene.test.mjs';

// Temporary shrinking ratchet for GRIM-301 T2-T4 (GRIM-312, GRIM-311, GRIM-310).
// Every unlisted file must have 0 violations. Every listed file must match its exact
// count so new violations fail immediately and fixes must shrink the list.
const LEGACY_RATCHET = {
  // PR 2 (GRIM-312): mod tests
  'brigade/lead-relay.test.ts': 1,
  'brigade/phone-band.test.tsx': 1,
  'brigade/set-roster.test.ts': 3,
  'brigade/voice-page.test.ts': 1,
  'brigade/voice-relay.test.ts': 1,
  // PR 3 (GRIM-311): Brigade service and voice tests
  'brigade/service/acp.test.mjs': 3,
  'brigade/service/code-typescript.test.mjs': 2,
  'brigade/service/code.test.mjs': 3,
  'brigade/service/codex.test.mjs': 1,
  'brigade/service/edits-check.test.mjs': 2,
  'brigade/service/leads.test.mjs': 2,
  'brigade/service/members.test.mjs': 4,
  'brigade/service/panel.test.mjs': 8,
  'brigade/service/phone.test.mjs': 15,
  'brigade/service/policy.test.mjs': 4,
  'brigade/service/pulls.test.mjs': 2,
  'brigade/service/service.test.mjs': 12,
  'brigade/service/wakes.test.mjs': 1,
  'brigade/service/web.test.mjs': 9,
  'brigade/voice/browser.test.mjs': 17,
  'brigade/voice/room.test.mjs': 1,
  'brigade/voice/server.test.mjs': 5,
  'brigade/voice/setup.test.mjs': 3,
  'brigade/voice/wizard.test.mjs': 1,
  // PR 4 (GRIM-310): Incantation and remaining tests
  'tests/agent-check-guard.test.mjs': 1,
  'tests/brigade-view.test.mjs': 1,
  'tests/incantation-creature.test.mjs': 1,
  'tests/incantation-listen-live.test.mjs': 3,
  'tests/incantation-page.test.mjs': 2,
  'tests/incantation-phone.test.mjs': 1,
  'tests/incantation-sherpa.test.mjs': 1,
  'tests/incantation-wiring.test.mjs': 2,
  'tests/incantation-wizard.test.mjs': 3,
  'tests/skill-pages-browser.test.mjs': 2,
};

function collectTestFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'container') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTestFiles(full, out);
    } else if (/\.test\.(mjs|ts|tsx)$/.test(entry.name)) {
      const rel = relative(ROOT, full).replace(/\\/g, '/');
      if (rel !== SELF) out.push({ rel, full });
    }
  }
  return out;
}

/**
 * Strips comments and string/template contents while preserving line breaks,
 * so pattern checks never false-positive on test string fixtures or comments.
 */
function stripStringsAndComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    // Line comment
    if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < n) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    // Single or double quoted string (cannot span an unescaped newline in JS/TS)
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += quote;
      i++;
      while (i < n && src[i] !== quote && src[i] !== '\n') {
        if (src[i] === '\\' && i + 1 < n) {
          out += src[i + 1] === '\n' ? ' \n' : '  ';
          i += 2;
        } else {
          out += ' ';
          i++;
        }
      }
      if (i < n && src[i] === quote) {
        out += quote;
        i++;
      }
      continue;
    }
    // Template literal (preserve ${...} expressions only by blanking raw text segments)
    if (ch === '`') {
      out += '`';
      i++;
      let depth = 0;
      while (i < n) {
        if (depth === 0) {
          if (src[i] === '\\' && i + 1 < n) {
            out += src[i + 1] === '\n' ? ' \n' : '  ';
            i += 2;
            continue;
          }
          if (src[i] === '`') {
            out += '`';
            i++;
            break;
          }
          if (src[i] === '$' && src[i + 1] === '{') {
            out += '${';
            i += 2;
            depth = 1;
            continue;
          }
          out += src[i] === '\n' ? '\n' : ' ';
          i++;
        } else {
          if (src[i] === '{') depth++;
          else if (src[i] === '}') depth--;
          out += src[i];
          i++;
        }
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

const WALL_CLOCK_TAG = /\/\/\s*wall-clock:\s+\S/;
const DUP_HELPER_RE = /\b(?:async\s+)?function\s+(?:until|shortTmp)\s*\(|\b(?:const|let)\s+(?:until|shortTmp)\s*=/;
const SLEEP_HELPER_RE = /\b(?:const|let)\s+(?:sleep|tick|settle|settled)\s*=.*\bsetTimeout\s*\(/;
const TIMER_CALL_RE = /(?<!\.)\b(?:setTimeout|setInterval|sleep)\s*\(/;
const SPAWN_SYNC_RE = /\bspawnSync\s*\(/;

function hasWallClockTag(rawLines, idx) {
  if (WALL_CLOCK_TAG.test(rawLines[idx] ?? '')) return true;
  if (idx > 0 && WALL_CLOCK_TAG.test(rawLines[idx - 1] ?? '')) return true;
  return false;
}

function scanFile(rel, full) {
  const raw = readFileSync(full, 'utf8');
  const rawLines = raw.split(/\r?\n/);
  const code = stripStringsAndComments(raw);
  const codeLines = code.split(/\r?\n/);
  const usesMockTimers = /\bbeforeEach\s*\([^)]*mock\.timers\.enable\s*\(/.test(code);
  const issues = [];

  for (let i = 0; i < codeLines.length; i++) {
    const line = codeLines[i];
    const lineNo = i + 1;

    if (SPAWN_SYNC_RE.test(line)) {
      const window = codeLines.slice(i, i + 10).join(' ');
      if (!/\btimeout\s*:/.test(window)) {
        issues.push(`${rel}:${lineNo} untimed spawnSync()`);
      }
    }

    if (DUP_HELPER_RE.test(line)) {
      issues.push(`${rel}:${lineNo} local until/shortTmp definition`);
      continue;
    }

    if (SLEEP_HELPER_RE.test(line)) {
      if (!hasWallClockTag(rawLines, i)) {
        issues.push(`${rel}:${lineNo} setTimeout-based sleep/tick/settle helper`);
      }
      continue;
    }

    if (!usesMockTimers && TIMER_CALL_RE.test(line)) {
      if (!hasWallClockTag(rawLines, i)) {
        issues.push(`${rel}:${lineNo} unapproved wall-clock timer (${line.trim()})`);
      }
    }
  }

  return issues;
}

test('test files avoid untimed spawnSync, duplicate wait helpers, and unapproved wall-clock sleeps (GRIM-301)', () => {
  const files = [
    ...collectTestFiles(join(ROOT, 'tests')),
    ...collectTestFiles(join(ROOT, 'brigade')),
  ].sort((a, b) => a.rel.localeCompare(b.rel));

  assert.ok(files.length > 0, 'found test files to scan');

  const failures = [];
  const counts = {};

  for (const { rel, full } of files) {
    const issues = scanFile(rel, full);
    const allowed = LEGACY_RATCHET[rel] ?? 0;
    if (issues.length > 0) counts[rel] = issues.length;

    if (issues.length > allowed) {
      failures.push(
        `${rel}: found ${issues.length} violation(s) (allowed ${allowed}):\n  - ${issues.join('\n  - ')}`,
      );
    } else if (issues.length < allowed) {
      failures.push(
        `${rel}: violation count dropped to ${issues.length} (ratchet is ${allowed}) — shrink or remove its entry in LEGACY_RATCHET.`,
      );
    }
  }

  for (const rel of Object.keys(LEGACY_RATCHET)) {
    if (!files.some(f => f.rel === rel)) {
      failures.push(`${rel}: listed in LEGACY_RATCHET but file no longer exists — remove it.`);
    }
  }

  if (failures.length > 0) {
    assert.fail(
      `Test hygiene violations found:\n\n${failures.join('\n\n')}\n\n` +
        `NEXT: Import until / untilEnded / shortTmp from brigade/service/wait.mjs, use mock.timers / mock.clock for in-process timing, ` +
        `pass timeout: to spawnSync() (or use tests/helpers.mjs:run()), or add a justified "// wall-clock: <reason>" comment when wall time is the claim.`,
    );
  }
});
