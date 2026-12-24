// Every test CI runs has a local route through an athanor command (GRIM-185).
//
// The guard in scripts/agent-check-guard.mjs refuses a host `node --test`
// while athanor is on the machine, so a test file CI runs and no athanor
// command runs can be proved only in CI. Brigade's tests were in that state.
// scripts/check.mjs runs routeProblems() over the workflows and athanor.json.
//
// What counts as a test CI runs, read from each workflow line that is not a
// comment, with backslash continuations joined:
// - each path after `--test` on a line that runs `node` or `node.exe`, up to
//   the first shell operator or trailing comment, an option's value left out;
// - the target of `claude plugin test`, `.` when none is given.
// Inline `node -e` scripts and other programs are not read: they are steps,
// not test files.
//
// What counts as a route: an athanor command whose text names the path, or
// holds a glob whose `*` stays inside one folder and matches it; for a plugin
// target, a command whose text holds `claude plugin test <target>`.
//
// A path the rule cannot read, one holding `$`, `{`, `*` or a backtick, is a
// problem, not a skip: a rule that passes what it cannot read passes anything.

/** The part of athanor.json the rule reads: each command, an argv list or an object with one. */
type AthanorConfig = { commands?: Record<string, string[] | { argv?: string[] }> } | null | undefined;

const STOP = new Set(['|', '||', '&&', ';', '&', '>', '<', '2>&1', ')']);
// Options of `node --test` whose value is the next word, not a test path.
const TAKES_VALUE = new Set(['--test-reporter', '--test-reporter-destination', '--test-name-pattern', '--test-skip-pattern', '--test-concurrency', '--test-timeout', '--import', '--require', '-r']);
// `node`, or `node.exe`, bare or at the end of a path.
const isNode = (t: string) => /(?:^|[\\/])node(?:\.exe)?$/i.test(t);
const UNREADABLE = /[$`{}*?[\]]/;

const unquote = (t: string) => t.replace(/^["']+|["';)]+$/g, '');

// Words of a line, a quoted string kept as one word, as the shell reads it.
const tokensOf = (line: string) => line.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];

// The lines of a workflow, comments dropped and continuations joined. A run
// step's text can start after `run:` or `- run:` on the same line.
function linesOf(text: string) {
  return text
    .replace(/\\\r?\n/g, ' ')
    .split(/\r?\n/)
    .filter((line: string) => !/^\s*#/.test(line))
    .map((line: string) => line.replace(/^\s*(?:-\s*)?run:\s*/, ''));
}

// What one workflow runs: { tests: [{ path, line }], targets: [{ target, line }], unreadable: [{ token, line }] }.
export function testsRunBy(text: string) {
  const tests: { path: string; line: string }[] = [];
  const targets: { target: string; line: string }[] = [];
  const unreadable: { token: string; line: string }[] = [];
  linesOf(text).forEach((line: string) => {
    const tokens = tokensOf(line).map(unquote);
    const at = tokens.indexOf('--test');
    if (at > 0 && tokens.slice(0, at).some(isNode)) {
      let value = false;
      for (const token of tokens.slice(at + 1)) {
        if (STOP.has(token) || token.startsWith('#')) break;
        if (value) {
          value = false;
          continue;
        }
        if (TAKES_VALUE.has(token)) {
          value = true;
          continue;
        }
        if (!token || token.startsWith('-')) continue;
        if (UNREADABLE.test(token)) unreadable.push({ token, line: line.trim() });
        else tests.push({ path: token.replace(/^\.\//, ''), line: line.trim() });
      }
    }
    for (let i = 0; i + 2 < tokens.length; i++) {
      if (tokens[i] === 'claude' && tokens[i + 1] === 'plugin' && tokens[i + 2] === 'test') {
        const next = tokens[i + 3];
        const target = next === undefined || STOP.has(next) || next.startsWith('-') ? '.' : next;
        if (UNREADABLE.test(target)) unreadable.push({ token: target, line: line.trim() });
        else targets.push({ target, line: line.trim() });
      }
    }
  });
  return { tests, targets, unreadable };
}

// The text of each athanor command: an argv list, or an object with one.
function commandTexts(config: AthanorConfig) {
  return Object.values(config?.commands ?? {}).map(c => {
    const argv = Array.isArray(c) ? c : c?.argv;
    return Array.isArray(argv) ? argv.join(' ') : '';
  });
}

// A glob whose `*` matches within one folder, as the shell expands it.
const globMatches = (glob: string, path: string) =>
  new RegExp(`^${glob.split('*').map((s: string) => s.replace(/[.+^${}()|[\]\\?]/g, '\\$&')).join('[^/]*')}$`).test(path);

export function covers(config: AthanorConfig, path: string) {
  return commandTexts(config).some(text =>
    tokensOf(text).map(unquote).some((t: string) => t === path || (t.includes('*') && globMatches(t, path))),
  );
}

// The words `claude plugin test <target>` in a command, the target whole.
export function coversTarget(config: AthanorConfig, target: string) {
  return commandTexts(config).some(text => {
    const t = tokensOf(text).map(unquote);
    return t.some((w, i) => w === 'claude' && t[i + 1] === 'plugin' && t[i + 2] === 'test' && t[i + 3] === target);
  });
}

// workflows: [{ name, text }]. Returns one message per test with no route.
export function routeProblems(workflows: { name: string; text: string }[], config: AthanorConfig) {
  const problems = [];
  for (const { name, text } of workflows) {
    const { tests, targets, unreadable } = testsRunBy(text);
    for (const { token } of unreadable) {
      problems.push(`${name}: runs a test as \`${token}\`, which this rule cannot read as a path — name the file, so the rule can check it has an athanor route`);
    }
    for (const { path } of tests) {
      if (!covers(config, path)) problems.push(`${name}: runs ${path}, and no command in athanor.json runs it — add it to a command, or a glob there that matches it, so it can run in the container`);
    }
    for (const { target } of targets) {
      if (!coversTarget(config, target)) problems.push(`${name}: runs \`claude plugin test ${target}\`, and no command in athanor.json runs it — add one, so it can run in the container`);
    }
  }
  return [...new Set(problems)];
}
