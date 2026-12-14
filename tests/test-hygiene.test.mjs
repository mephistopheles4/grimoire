// Structural guard for test hygiene (GRIM-301, GRIM-468, PACT-214/228).
// Keeps new tests from copying fixed sleeps, duplicate wait/socket helpers, or
// untimed spawnSync calls. See CONTRIBUTING.md ("Wait for the event, not for a time").
//
// Rules enforced across every tests/**/*.test.mjs and brigade/**/*.test.{mjs,ts,tsx}:
//   1. No untimed spawnSync() — pass `timeout:` or use tests/helpers.mjs:run().
//   2. No local copies of `until`, `shortTmp`, or setTimeout-based `sleep`/`tick`/`settle`/`settled`.
//      Import `until`, `untilEnded`, `shortTmp` from brigade/service/wait.mjs instead.
//   3. No bare real-clock `setTimeout(`, `setInterval(`, or `sleep(` unless:
//      - the file enables fake timers (`beforeEach(() => mock.timers.enable(`), OR
//      - the line (or immediately preceding line) carries `// wall-clock: <non-empty reason>`.
//   4. No upper limit on elapsed real time: a difference of two clock reads, taken in place or kept in a
//      name or a field, each read in place or kept in a name, that must be under something. A slow machine fails it with nothing wrong.
//      A lower limit ("it waited at least this long") passes on a slow machine and is not caught.
//   5. No short deadline: `until(check, what, ms)` with a written `ms` of SHORT_MS or less.
//      Rules 4 and 5 take the same `// wall-clock: <reason>` comment, and fake timers do not lift them.
//   6. No test reads a shipped code file or a prompt as text, but for the pairs in READS_SOURCE. No comment lifts this one.
//
// The scan for rules 1 to 5 reads one line at a time, as text. It does not see a deadline passed to until() through a variable, a time
// that went through a list or a date's text, a comparison split over lines, or a race such as the `within` of
// tests/incantation-listen-fixture.mjs, which also proves that nothing came. Give such a limit its reason all the same.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = 'tests/test-hygiene.test.mjs';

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
    // Regular expression: a slash where a value may start. Its quotes and backticks open nothing.
    if (ch === '/' && /(?:^|[(,=:[!&|?{};+~<>%*-]|\b(?:return|typeof|case|in|of|await))\s*$/.test(out.slice(-40))) {
      let end = i + 1;
      for (let isClass = false; end < n && src[end] !== '\n' && (isClass || src[end] !== '/'); end++) {
        if (src[end] === '\\') end++;
        else if (src[end] === '[') isClass = true;
        else if (src[end] === ']') isClass = false;
      }
      if (src[end] === '/') {
        out += `/${' '.repeat(end - i - 1)}/`;
        i = end + 1;
        continue;
      }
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

const SHORT_MS = 1000;
const NOW = String.raw`\b(?:Date|performance)\.now\(\)`;
/** A name that keeps one clock read, such as `const started = Date.now();`. */
const READ_RE = new RegExp(String.raw`\b([A-Za-z_$][\w$]*)\s*=\s*${NOW}\s*[;,\n]`, 'g');
const anyOf = names => `(?:${names.map(name => String.raw`(?<![\w$.])${name.replaceAll('$', String.raw`\$`)}(?![\w$.(])`).join('|')})`;
/** An elapsed time: this moment less any name or field, or one of `reads` less another. Less a constant, such as `Date.now() - HOUR`, it is a moment. */
const elapsedOf = reads => String.raw`(?:${NOW}\s*-\s*(?![A-Z][A-Z\d_]*\b)[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?![\w$.(])${reads.length > 1 ? String.raw`|${anyOf(reads)}\s*-\s*${anyOf(reads)}` : ''})`;
/** A name or a field that keeps an elapsed time, such as `const took = Date.now() - begun` or `ms: performance.now() - started`. */
const keptRe = elapsed => new RegExp(String.raw`\b([A-Za-z_$][\w$]*)\s*[:=]\s*(?:Math\.\w+\(\s*)?${elapsed}`, 'g');

/** Finds an upper limit on elapsed time in one line: on the difference itself, or on one of `kept`. */
function limitsElapsed(line, elapsed, kept) {
  const given = [elapsed, ...kept.map(name => String.raw`(?<![\w$])${name.replaceAll('$', String.raw`\$`)}(?![\w$(])`)].join('|');
  const under = new RegExp(String.raw`(?:${given})\s*\)*\s*<(?!<)|(?<![=<>])>=?\s*(?:${given})|\bexpect\((?:.*[^\w$])?(?:${given})\s*\)*\.toBeLessThan(?:OrEqual)?\(`);
  return under.test(line);
}

/** The offsets of each `until(` whose written deadline is SHORT_MS or less. */
function shortDeadlines(code) {
  const found = [];
  for (const { index, 0: call } of code.matchAll(/(?<![\w$.])until\s*\(/g)) {
    const given = [''];
    let depth = 0;
    let i = index + call.length;
    for (; i < code.length && (depth > 0 || code[i] !== ')'); i++) {
      if ('([{'.includes(code[i])) depth++;
      if (')]}'.includes(code[i])) depth--;
      if (code[i] === ',' && depth === 0) given.push('');
      else given[given.length - 1] += code[i];
    }
    const ms = given[2]?.trim() ?? '';
    if (/^[\d_]+$/.test(ms) && Number(ms.replaceAll('_', '')) <= SHORT_MS) found.push({ from: index, to: i });
  }
  return found;
}

function hasWallClockTag(rawLines, idx) {
  if (WALL_CLOCK_TAG.test(rawLines[idx] ?? '')) return true;
  if (idx > 0 && WALL_CLOCK_TAG.test(rawLines[idx - 1] ?? '')) return true;
  return false;
}

function scan(rel, raw) {
  const rawLines = raw.split(/\r?\n/);
  const code = stripStringsAndComments(raw);
  const codeLines = code.split(/\r?\n/);
  const usesMockTimers = /\bbeforeEach\s*\([^;\n]*mock\.timers\.enable\s*\(/.test(code);
  const issues = [];
  const elapsed = elapsedOf([...new Set([...code.matchAll(READ_RE)].map(([, name]) => name))]);
  const kept = [...new Set([...code.matchAll(keptRe(elapsed))].map(([, name]) => name))];
  const lineAt = offset => code.slice(0, offset).split('\n').length - 1;

  for (const { from, to } of shortDeadlines(code)) {
    if (!hasWallClockTag(rawLines, lineAt(from)) && !hasWallClockTag(rawLines, lineAt(to))) issues.push(`${rel}:${lineAt(from) + 1} until() with a deadline of ${SHORT_MS} ms or less`);
  }

  for (let i = 0; i < codeLines.length; i++) {
    const line = codeLines[i];
    const lineNo = i + 1;

    if (limitsElapsed(line, elapsed, kept) && !hasWallClockTag(rawLines, i)) {
      issues.push(`${rel}:${lineNo} upper limit on elapsed time (${line.trim()})`);
    }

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

  for (const { rel, full } of files) {
    const issues = scan(rel, readFileSync(full, 'utf8'));
    if (issues.length > 0) {
      failures.push(`${rel}: found ${issues.length} violation(s):\n  - ${issues.join('\n  - ')}`);
    }
  }

  if (failures.length > 0) {
    assert.fail(
      `Test hygiene violations found:\n\n${failures.join('\n\n')}\n\n` +
        `NEXT: Import until / untilEnded / shortTmp from brigade/service/wait.mjs, use mock.timers / mock.clock for in-process timing, ` +
        `check the order of events in place of elapsed time (hold the slow part back, and check that the answer comes first), leave until() its own deadline, ` +
        `pass timeout: to spawnSync() (or use tests/helpers.mjs:run()), or add a justified "// wall-clock: <reason>" comment when wall time is the claim.`,
    );
  }
});

test('the guard catches an upper limit on elapsed time and a short deadline, and lets the rest by (GRIM-488)', () => {
  const caught = {
    'the difference in place': 'assert.ok(Date.now() - started < 1000);',
    'the other way round': 'assert.ok(1000 > performance.now() - started);',
    'a kept name': 'const took = performance.now() - started;\nassert.ok(took < 15000);',
    'a rounded one': 'const took = Math.round(performance.now() - started);\nassert.ok(took <= 500);',
    'a field': 'done({ code, ms: performance.now() - started });\nassert.ok(ran.ms > 2000 && ran.ms < 3000);',
    'two kept reads': 'const started = Date.now();\nconst end = Date.now();\nassert.ok(end - started < 500);',
    'a start kept in a field': 'assert.ok(Date.now() - call.at < 1000);',
    "the mod's tests": 'expect(performance.now() - begun).toBeLessThan(9000)',
    'a short deadline': "await until(() => list.length === 1, 'one, and no more', 70);",
    'a short deadline over several lines': "await until(\n  () => f(1, 2),\n  `turn ${i}`,\n  1_000,\n);",
    'an empty reason': 'assert.ok(Date.now() - started < 1000); // wall-clock:',
  };
  for (const [what, code] of Object.entries(caught)) assert.equal(scan('a.test.mjs', code).length, 1, what);

  const passed = {
    'a lower limit': 'const took = Date.now() - started;\nassert.ok(took >= 4500);\nassert.ok(Date.now() - started >= 4500);',
    'a reason on the line': 'assert.ok(Date.now() - started < 1000); // wall-clock: the parse itself is timed.',
    'a reason above': "// wall-clock: the time is the claim.\nawait until(() => done, 'it', 100);",
    'a deadline that bounds a hang': "await until(() => done, 'it');\nawait until(() => done, 'it', 20_000);",
    'two other numbers': 'const from = Date.now();\nassert.ok(list.end - list.start < 500);',
    'a date': 'assert.ok(Date.now() - Date.parse(when) < HOUR);',
    'a moment in the past': 'const left = { stateAt: Date.now() - HOUR };\nassert.ok(heartbeat >= stateAt);',
    'another number': 'assert.ok(count < 1000);',
    'text': "const line = 'assert.ok(Date.now() - started < 1000)'; // Date.now() - started < 1000",
  };
  for (const [what, code] of Object.entries(passed)) assert.deepEqual(scan('a.test.mjs', code), [], what);
});

// --- rule 6: a test runs the code, it does not read it (GRIM-492) ---
//
// The scan finds a read, through `readFile`, `readFileSync`, `createReadStream` or a helper around one, in the file or in
// the tests/ helpers it imports, whose path names a shipped code file or a prompt: in its own text, or in a constant, a loop or a list's
// callback that leads to it. It does not see a path that came from a list of a folder, as a function's
// argument or from a function, a path in a `${...}`, a read through `openSync`, a computed name or a copy of the file, a
// function turned into text with `String`, a helper whose read stands far below its start, a read by another program, a search over a page built from our source, nor a match on prompt text that a
// module exports. A pair names a test file and the file it reads, not what it checks there: a new check of a phrase, in a
// test file already on the list for that file, gets by. CONTRIBUTING.md's rule holds for those all the same.

const TEXT_ALONE = 'only the text shows the rule';
const TWO_COPIES = 'two copies of one thing agree';
const NAMES = 'a name it uses exists there';
const RUN = 'it loads the code and runs it, or runs a copy of it';
const DOCUMENT = 'the document is the input: its commands, its example or its markers are read out and checked';
const PAGE = 'a check of a finished page, which a run in Chrome is to replace (GRIM-492, the second pull request)';
/**
 * Each test file that may read shipped code, with the files it reads and why. The owner said yes to these on 2026-12-14
 * (GRIM-492). A new pair needs the owner's yes to it by name first.
 */
const READS_SOURCE = {
  'brigade/service/panel.test.mjs': { 'brigade/register.tsx': TWO_COPIES },
  'brigade/voice/browser.test.mjs': { 'brigade/voice/page-mic.js': RUN },
  'brigade/voice/popover-fit.test.mjs': { 'brigade/voice/wisp-settings.js': RUN },
  'brigade/voice/qr.test.mjs': { 'brigade/voice/qr.js': RUN },
  'brigade/voice/wizard.test.mjs': {
    'brigade/panel/draw.js': RUN,
    'brigade/voice/wizard.js': RUN,
    'skills/incantation/scripts/runtime/pins.mjs': RUN,
    'skills/incantation/scripts/wizard.mjs': RUN,
  },
  'tests/agent-check-guard.test.mjs': { 'scripts/agent-check-guard.mjs': NAMES },
  // The script names two web hosts and no third, over https: a run shows only the hosts that one path calls.
  'tests/audit.test.mjs': { 'skills/eagle-eye/audit.mjs': TEXT_ALONE },
  'tests/brigade-panel.test.mjs': { 'brigade/panel/panel.css': PAGE },
  'tests/brigade-reminder.test.mjs': { 'skills/head-chef/SKILL.md': NAMES },
  'tests/brigade-roster-rules.test.mjs': { 'skills/head-chef/references/roster.md': DOCUMENT },
  'tests/brigade-test-kit.test.mjs': { 'brigade/test-kit.ts': TEXT_ALONE },
  'tests/brigade-warning.test.mjs': { 'skills/head-chef/SKILL.md': TWO_COPIES, 'skills/head-chef/references/CONTRACT.md': TWO_COPIES },
  'tests/check-format.test.mjs': { 'skills/eagle-eye/render.mjs': RUN },
  'tests/contract-interview.test.mjs': { 'scripts/practice.mjs': TWO_COPIES, 'skills/contract/references/template.md': DOCUMENT },
  'tests/contract-page.test.mjs': {
    'skills/contract/assets/template.html': TEXT_ALONE,
    'skills/contract/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/contract/assets/vellum.bundle.css': TWO_COPIES,
  },
  'tests/contract-render.test.mjs': { 'skills/contract/references/hiring.md': DOCUMENT },
  'tests/contract-schedules.test.mjs': { 'skills/head-chef/references/CONTRACT.md': DOCUMENT },
  'tests/groundtrack-render.test.mjs': {
    'skills/groundtrack/assets/template.html': TEXT_ALONE,
    'skills/groundtrack/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/groundtrack/assets/vellum.bundle.css': TWO_COPIES,
    'skills/groundtrack/scripts/groundtrack.js': TEXT_ALONE,
  },
  'tests/head-chef-evals.test.mjs': {
    'skills/head-chef/SKILL.md': TWO_COPIES,
    'skills/head-chef/references/cleanup.md': DOCUMENT,
    'skills/head-chef/references/desktop.md': DOCUMENT,
    'skills/head-chef/references/posting.md': DOCUMENT,
    'skills/head-chef/references/roster.md': DOCUMENT,
    'skills/head-chef/references/starting.md': DOCUMENT,
  },
  'tests/incantation-page.test.mjs': { 'brigade/voice/qr.js': RUN },
  'tests/incantation-skill.test.mjs': {
    'skills/incantation/SKILL.md': DOCUMENT,
    'skills/incantation/references/apps.md': NAMES,
    'skills/incantation/references/codex.md': TWO_COPIES,
  },
  'tests/practice.test.mjs': { 'scripts/practice.mjs': RUN },
  'tests/refusal-next.test.mjs': { 'brigade/register.tsx': TEXT_ALONE, 'brigade/warning.tsx': TEXT_ALONE },
  'tests/registry.test.mjs': { 'skills/groundtrack/scripts/groundtrack.js': RUN },
  'tests/render.test.mjs': {
    'skills/eagle-eye/SKILL.md': NAMES,
    'skills/eagle-eye/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/eagle-eye/assets/vellum.bundle.css': TWO_COPIES,
  },
  'tests/skillspector-scan.test.mjs': { 'skills/eagle-eye/audit.mjs': RUN },
};

/** What a model reads as its prompt: a skill's SKILL.md, its contract and its references, and an agent's instructions. Not a README, a changelog or docs/. */
const PROMPT_FILE = /^skills\/[^/]+\/(?:(?:SKILL|CONTRACT)\.md$|references?\/.*(?<!changelog)\.md$)|(?:^|\/)(?:AGENTS|CLAUDE)\.md$/;
const CODE_FILE = /\.(?:ts|tsx|mjs|cjs|js|css|html|py|ps1|sh)$/;
const SEEN_FILE = new RegExp(`${CODE_FILE.source}|\\.md$`);
const NOT_SHIPPED = /^(?:tests|video)\/|(?:^|\/)node_modules\/|\.test\.|(?:^|\/)(?:fake-[^/]*|stand-in\.mjs)$/;

/** Every shipped code file and prompt, by its path in the repository. */
function shippedCode(dir = ROOT, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    if (entry.isDirectory()) shippedCode(full, out);
    else if ((CODE_FILE.test(rel) || PROMPT_FILE.test(rel)) && !NOT_SHIPPED.test(rel)) out.push(rel);
  }
  return out;
}

/** The end of the bracket that opens at `from`. */
function closeOf(code, from) {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    if ('([{'.includes(code[i])) depth++;
    if (')]}'.includes(code[i]) && --depth === 0) return i;
  }
  return code.length;
}

/** The start of the bracket that `to` closes. */
function openOf(code, to) {
  let depth = 0;
  for (let i = to; i >= 0; i--) {
    if (')]}'.includes(code[i])) depth++;
    if ('([{'.includes(code[i]) && --depth === 0) return i;
  }
  return 0;
}

/** Each name a file gives a value, with where it is given and the text of that value: a `const` or a `let`, a loop over a list, a list's callback. */
function valuesIn(code) {
  const values = [];
  const give = (pattern, at, span) => {
    for (const [name] of pattern.matchAll(/[A-Za-z_$][\w$]*/g)) values.push({ name, at, span });
  };
  for (const found of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*|[[{][^=;]*?[\]}])\s*(?:=(?![=>])|\bof\b)\s*/g)) {
    const from = found.index + found[0].length;
    let to = from;
    for (; to < code.length && !';\n)'.includes(code[to]); to++) if ('([{'.includes(code[to])) to = closeOf(code, to);
    give(found[1], found.index, [from, to]);
  }
  for (const found of code.matchAll(/(?<=[;{}\n]\s*)([A-Za-z_$][\w$]*)\s*=(?![=>])\s*/g)) {
    const from = found.index + found[0].length;
    let to = from;
    for (; to < code.length && !';\n)'.includes(code[to]); to++) if ('([{'.includes(code[to])) to = closeOf(code, to);
    give(found[1], found.index, [from, to]);
  }
  for (const found of code.matchAll(/([\]\w$])\s*\.(?:map|flatMap|forEach|filter|some|every|find)\(\s*(?:async\s*)?(?:([A-Za-z_$][\w$]*)|\(([^()]*)\))\s*=>/g)) {
    const from = found[1] === ']' ? openOf(code, found.index) : found.index - code.slice(0, found.index).match(/[\w$]*$/)[0].length;
    give(found[2] ?? found[3], found.index, [from, found.index + 1]);
  }
  return values;
}

const NO_PATH = /\b(?:require|import|run|spawn\w*)\s*\(|^(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>|^[\w$]+\([^]*=>/;
const OWN_FOLDER = /\b(?:mkdtemp|mkdtempSync|shortTmp|tmpdir)\b/;

/** The test helpers that a test file imports, as text. */
function helpersOf(rel, raw) {
  const from = [...raw.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+'(\.[^']+)'/gm)].map(([, path]) => posix.join(posix.dirname(rel), path));
  return from.filter(path => path.startsWith('tests/') && existsSync(join(ROOT, path))).map(path => readFileSync(join(ROOT, path), 'utf8')).join('\n');
}

/** The shipped files that a test file's text reads, in order of their names. `beside` is the text of the helpers it imports. */
function sourceReads(rel, raw, shipped, beside = '') {
  const given = `${beside.replace(/\r\n/g, '\n')}\n`;
  const text = given + raw.replace(/\r\n/g, '\n');
  const code = stripStringsAndComments(text);
  const plain = name => name.replaceAll('$', '\\$');
  const reads = ['readFile', 'readFileSync', 'createReadStream', ...[...code.matchAll(/\b(?:readFile|readFileSync|createReadStream)\s*(?:as|:)\s*([A-Za-z_$][\w$]*)/g)].map(([, name]) => plain(name)), ...[...code.matchAll(/\b([A-Za-z_$][\w$]*)\s*=\s*(?:[\w$]+\.)?(?:readFile|readFileSync|createReadStream)\s*[;,\n]/g)].map(([, name]) => plain(name))];
  // A helper around a read is a read: `const read = path => readFileSync(join(root, path), 'utf8')`.
  const helpers = [...code.matchAll(new RegExp(String.raw`\b(?:const|let|function)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*(?:async\s*)?(?:\([^()\n]*\)|[\w$]+)\s*=>|\([^()\n]*\)\s*\{)[^\n]*(?:\n[^\n}]*)?\b(?:${reads.join('|')})\s*\(`, 'g'))].map(([, name]) => plain(name));
  const values = valuesIn(code);
  // The value a name has at a place is the last one given before it.
  const valueOf = (name, at) => values.filter(one => one.name === name && one.at < at).sort((a, b) => b.at - a.at)[0];
  const namesIn = ([from, to], seen = new Set()) => [
    ...[...text.slice(from, to).matchAll(/(['"`])([^'"`\n]*)\1/g)].filter(found => "'\"`".includes(code[from + found.index])).map(([, , name]) => name),
    ...[...code.slice(from, to).matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)].flatMap(({ 0: name, index }) => {
      const value = valueOf(name, from + index);
      // A function is no path, nor is what a module, a run or a call given a function gives.
      if (value === undefined || seen.has(value) || NO_PATH.test(code.slice(...value.span))) return [];
      // A path in a folder the test made names no shipped file.
      if (OWN_FOLDER.test(code.slice(...value.span))) return [null];
      const names = namesIn(value.span, new Set([...seen, value]));
      // A path that only starts at a file, such as `join(dirname(script), 'a.css')`, reads another one.
      const isStart = /\bdirname\(\s*$/.test(code.slice(0, from + index)) || /^\s*,\s*'\.\.'/.test(text.slice(from + index + name.length));
      return isStart ? names.filter(one => one === null || !SEEN_FILE.test(one)) : names;
    }),
  ];
  const found = new Set();
  for (const call of code.matchAll(new RegExp(`(?<![\\w$])(?:${[...reads, ...helpers].join('|')})\\s*\\(`, 'g'))) {
    const open = call.index + call[0].length - 1;
    // What a function handed to the call says is no part of the path.
    const end = closeOf(code, open);
    const arrow = code.slice(open, end).search(/(?:\([^()]*\)|[\w$]+)\s*=>/);
    const names = namesIn([open + 1, arrow < 0 ? end : open + arrow]);
    if (names.includes(null)) continue;
    for (const name of names.filter(one => SEEN_FILE.test(one))) {
      // The folders named beside the file tell which of two files with one name it is.
      const folders = names.flatMap(one => one.split('/')).filter(part => /^[\w-]+$/.test(part) && part !== 'utf8');
      const tail = name.replace(/^(?:\.{0,2}\/)+/, '');
      const same = shipped.filter(file => file === tail || file.endsWith(`/${tail}`));
      const named = file => folders.filter(part => file.split('/').includes(part)).length;
      const best = Math.max(0, ...same.map(named));
      const near = same.filter(file => file === `${rel.slice(0, rel.lastIndexOf('/'))}/${tail}`);
      const read = best > 0 ? same.filter(one => named(one) === best) : near.length > 0 ? near : same;
      // Each skill has a SKILL.md: where the folders name no one of them, it is a copy the test made or a list of them all.
      if (read.length > 1 && tail.endsWith('.md')) continue;
      for (const file of read) found.add(file);
    }
  }
  return [...found].sort();
}

test('no test reads shipped code or a prompt as text, but for the pairs the owner named (GRIM-492)', () => {
  const shipped = shippedCode();
  const files = [...collectTestFiles(join(ROOT, 'tests')), ...collectTestFiles(join(ROOT, 'brigade'))];
  const found = new Map(files.map(({ rel, full }) => [rel, sourceReads(rel, readFileSync(full, 'utf8'), shipped, helpersOf(rel, readFileSync(full, 'utf8')))]));
  const isNamed = (rel, file) => Object.hasOwn(READS_SOURCE[rel] ?? {}, file);
  const fresh = [...found].flatMap(([rel, read]) => read.filter(file => !isNamed(rel, file)).map(file => `${rel} reads ${file}`));
  const stale = Object.entries(READS_SOURCE).flatMap(([rel, reads]) => Object.keys(reads).filter(file => !found.get(rel)?.includes(file)).map(file => `${rel}: ${file}`));
  // Both at once, so neither hides the other.
  const problems = [
    fresh.length > 0 && `A test reads our own code, or a prompt, as text:\n  - ${fresh.join('\n  - ')}\n\nNEXT: Run the code and check what comes of it; where the engine's kit can't reach it, move the choice into a function that takes the calls as arguments (CONTRIBUTING.md, "Test what the code does"). If only the text can show the rule, ask the owner for a yes to this pair by name before you add it to READS_SOURCE.`,
    stale.length > 0 && `READS_SOURCE names a pair that no test reads now:\n  - ${stale.join('\n  - ')}\n\nNEXT: Take the pair out of READS_SOURCE.`,
  ].filter(Boolean);
  assert.equal(problems.length, 0, problems.join('\n\n'));
});

test('the guard finds a read of shipped code however its path is written, and lets a made-up file and a name in text by (GRIM-492)', () => {
  const shipped = ['brigade/register.tsx', 'brigade/panel/panel.js', 'skills/one/assets/template.html', 'skills/two/assets/template.html', 'skills/one/scripts/stt.py', 'skills/one/SKILL.md', 'skills/two/SKILL.md'];
  const caught = {
    'a path in one piece': ["readFileSync('brigade/register.tsx', 'utf8')", 'brigade/register.tsx'],
    'a URL': ["const text = readFileSync(new URL('../brigade/register.tsx', import.meta.url), 'utf8');", 'brigade/register.tsx'],
    'folders apart': ["readFileSync(join(root, 'skills', 'two', 'assets', 'template.html'))", 'skills/two/assets/template.html'],
    'a constant': ["const FILE = join(root, 'brigade', 'panel', 'panel.js');\nconst text = readFileSync(FILE, 'utf8');", 'brigade/panel/panel.js'],
    'a helper of its own': ["const read = name => readFileSync(new URL(`../brigade/panel/${name}`, import.meta.url), 'utf8');\nassert.match(read('panel.js'), /x/);", 'brigade/panel/panel.js'],
    'a promise': ["await readFile('../brigade/panel/panel.js')", 'brigade/panel/panel.js'],
    'a loop over a list': ["for (const file of ['brigade/register.tsx']) readFileSync(join(root, file), 'utf8');", 'brigade/register.tsx'],
    "a list's callback": ["['brigade/register.tsx'].map(file => readFileSync(join(root, file), 'utf8'));", 'brigade/register.tsx'],
    'a list kept in a name': ["const FILES = ['brigade/register.tsx'];\nFILES.forEach((file, n) => readFileSync(file));", 'brigade/register.tsx'],
    'a let': ["let file = 'brigade/register.tsx';\nreadFileSync(file);", 'brigade/register.tsx'],
    'a let given its value later': ["let file;\nfile = 'brigade/register.tsx';\nreadFileSync(file);", 'brigade/register.tsx'],
    'a read kept in a name': ["const load = readFileSync;\nload('brigade/register.tsx');", 'brigade/register.tsx'],
    'a read below a pattern that holds a backtick': ["const tick = /`/;\nreadFileSync('brigade/register.tsx');", 'brigade/register.tsx'],
    'constants three deep': ["const a = join(root, 'skills', 'two');\nconst b = join(a, 'assets');\nconst c = join(b, 'template.html');\nreadFileSync(c);", 'skills/two/assets/template.html'],
    'a read under another name': ["import { readFileSync as load } from 'node:fs';\nload('brigade/register.tsx');", 'brigade/register.tsx'],
    'a stream': ["createReadStream('brigade/register.tsx')", 'brigade/register.tsx'],
    'a sentence of a prompt': ["assert.match(readFileSync(join(root, 'skills', 'one', 'SKILL.md'), 'utf8'), /Ask the owner first\\./);", 'skills/one/SKILL.md'],
    'a Python file': ["readFileSync('skills/one/scripts/stt.py')", 'skills/one/scripts/stt.py'],
    'a reason beside it': ["// wall-clock: allowed\nreadFileSync('brigade/register.tsx') // the owner said yes", 'brigade/register.tsx'],
  };
  for (const [what, [code, file]] of Object.entries(caught)) assert.deepEqual(sourceReads('tests/a.test.mjs', code, shipped), [file], what);
  assert.deepEqual(sourceReads('tests/a.test.mjs', "read('brigade/register.tsx');", shipped, "export const read = file => readFileSync(join(root, file), 'utf8');"), ['brigade/register.tsx'], 'a helper it imports');
  assert.deepEqual(sourceReads('tests/a.test.mjs', 'assert.match(SOURCE, /x/);', shipped, "export const SOURCE = readFileSync('brigade/register.tsx', 'utf8');"), ['brigade/register.tsx'], "a helper's own read");
  const passed = {
    'a file of its own': "readFileSync(join(work, 'a.ts'), 'utf8')",
    'a page in a folder it made': "const work = mkdtempSync(join(tmpdir(), 'x-'));\nconst out = join(work, 'panel.js');\nreadFileSync(out, 'utf8');",
    'a name given to another file later': "const file = 'a.json';\nreadFileSync(file);\nconst other = 'brigade/register.tsx';",
    'a script whose folder starts the path': "const script = 'brigade/register.tsx';\nreadFileSync(join(dirname(script), 'notes.md'));\nreadFileSync(join(script, '..', 'notes.md'));",
    "a SKILL.md of the test's own": "readFileSync(join(copy, 'SKILL.md'), 'utf8')",
    'a document': "readFileSync('CONTRIBUTING.md', 'utf8')",
    'an import': "const m = await import('../brigade/register.tsx');",
    'a comment': "// readFileSync('brigade/register.tsx')",
    'text': `const line = "readFileSync('brigade/register.tsx')";`,
  };
  for (const [what, code] of Object.entries(passed)) assert.deepEqual(sourceReads('tests/a.test.mjs', code, shipped), [], what);
});

test('the guard sees to the end of each test file: a quote or a pattern above hides no read (GRIM-492)', () => {
  const shipped = shippedCode();
  const PLANTED = 'brigade/quick.ts';
  for (const { rel, full } of [...collectTestFiles(join(ROOT, 'tests')), ...collectTestFiles(join(ROOT, 'brigade'))]) {
    const text = `${readFileSync(full, 'utf8')}\nreadFileSync('${PLANTED}');\n`;
    assert.ok(sourceReads(rel, text, shipped).includes(PLANTED), rel);
  }
});
