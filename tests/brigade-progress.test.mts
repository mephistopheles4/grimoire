// Tests of brigade/progress.ts, what a progress line says while the session works (GRIM-317): the filter, the words
// for descriptions and tools, S2's five cases, the shapes, and the rule against saying the same thing twice.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_TOOLS, NOTHING_SAID, OWN_TOOLS, SHAPES, VERBS,
  doingWords, forgetStep, longWords, nextLine, openingOf, stepOf, stepWords, toolWords,
} from '../brigade/progress.ts';
import type { Step } from '../brigade/progress.ts';

const S = 1000;
const MIN = 60 * S;
/** The first line said of some calls. */
const lineOf = (calls: Parameters<typeof stepOf>[0], now = 0, mayAsk = false) => nextLine(NOTHING_SAID, stepOf(calls, now, mayAsk), now)!.line;
const call = (tool: string | undefined, more: { description?: unknown; startedAt?: number; endedAt?: number; } = {}) => ({ tool, description: undefined, startedAt: 0, ...more });

test('the filter passes plain words only', () => {
  const w = (n: number) => 'a'.repeat(n);
  for (const [said, words] of [
    ['Run the whole test suite', 'run the whole test suite'],
    ['  Run the CI checks.  ', 'run the CI checks'],
    ['CI, then the docs', 'CI, then the docs'],
    ["Check the owner's follow-up, again", "check the owner's follow-up, again"],
    ['Fix', 'fix'],
    ['E-Mail the weekly report', 'E-Mail the weekly report'],
    [w(20), w(20)],
    [`${`${w(19)} `.repeat(3)}${w(20)}`, `${`${w(19)} `.repeat(3)}${w(20)}`], // 80 characters
    ['Find the mail from Maria', undefined],
    ['Find the mail,Maria', undefined],
    ['GitHub search', undefined],
    ['Check the SECRET', undefined],
    ['Read src/app', undefined],
    ['Read src\\app', undefined],
    ['Open issue 12', undefined],
    ['Run with --force', undefined],
    ['Run it --all', undefined],
    ['Run a | b', undefined],
    ['Run $HOME', undefined],
    ['Run `ls`', undefined],
    ['Run it; stop', undefined],
    ['Run it\nnow', undefined],
    ['Run it..', undefined],
    ['Lire le résumé', undefined],
    ['a-b-c word', undefined],
    ['-a word', undefined],
    ['List it -a', undefined],
    ['Go', undefined],
    [w(21), undefined],
    [`${`${w(19)} `.repeat(4)}a`, undefined], // 81 characters
    ['', undefined],
    [undefined, undefined],
    [{ toString: () => 'Run it' }, undefined],
  ]) assert.equal(stepWords(said), words, String(said));
});

test('claim 4: every verb of the list begins a line with its "-ing" form, given either way, and no other word does', () => {
  const doubled = ['commit', 'drop', 'get', 'rerun', 'run', 'scan', 'set', 'stop', 'trim'];
  assert.equal(VERBS.size, 75);
  for (const [verb, doing] of VERBS) {
    // English's own rule, worked out apart from the list.
    const expected = doubled.includes(verb) ? `${verb}${verb.at(-1)}ing` : /[^e]e$/.test(verb) ? `${verb.slice(0, -1)}ing` : `${verb}ing`;
    assert.equal(doing, expected);
    assert.equal(doingWords(`${verb[0].toUpperCase()}${verb.slice(1)} the docs`), `${doing} the docs`);
    assert.equal(doingWords(`${doing} the docs`), `${doing} the docs`);
  }
  for (const said of ['Deploy the site', 'The tests', 'Constructor of it', 'Read src/app', 'Read issue 12', undefined]) assert.equal(doingWords(said), undefined, String(said));
});

test('a second act in a description is left out, so its verb is never said wrong', () => {
  for (const [said, words] of [
    ['Fetch main and locate the code', 'fetching main'],
    ['Read the guide, then run the tests', 'reading the guide'],
    ['Read the guide, run the tests', 'reading the guide'],
    ['Read the guide and the rules', 'reading the guide and the rules'],
    ['Commit and push', undefined],
    ['Find and fix the bug', undefined],
    ['Compare build, test and lint results', undefined],
    ['Read the read and write rules', undefined],
  ]) assert.equal(doingWords(said), words);
});

test('claim 4: every tool of the two fixed lists has its line, the same for a guest', () => {
  const [app, own] = [
    { 'running a command': 'Bash PowerShell', 'handing work to a helper': 'Agent', 'changing a file': 'Edit Write NotebookEdit', 'reading some files': 'Read Grep Glob', 'looking something up': 'WebFetch WebSearch', 'reading my instructions': 'Skill', 'finding the right tool': 'ToolSearch' },
    { 'messaging another session': 'send', 'checking on the other sessions': 'read status read_context', 'waiting for another session': 'wait', 'starting another session': 'start start_background_session', 'stopping another session': 'stop stop_background_session', 'updating the board': 'set_roster', 'noting a decision': 'log_decision', 'checking what I may decide': 'read_autonomy', 'checking the code for errors': 'code_diagnostics', 'looking through the code': 'code_references code_find code_symbol', 'changing the code': 'code_fix code_move code_rename' },
  ];
  const seen = { app: 0, own: 0 };
  for (const [words, names] of Object.entries(app)) for (const name of names.split(' ')) {
    seen.app++;
    assert.deepEqual(lineOf([call(name)]), { text: `I'm ${words}.`, plain: `I'm ${words}.` }, name);
  }
  for (const [words, names] of Object.entries(own)) for (const name of names.split(' ')) for (const server of ['brigade', 'grimoire', 'plugin_grimoire_brigade']) {
    seen.own++;
    assert.deepEqual(lineOf([call(`mcp__${server}__${name}`)]), { text: `I'm ${words}.`, plain: `I'm ${words}.` }, name);
  }
  assert.deepEqual(seen, { app: APP_TOOLS.size, own: OWN_TOOLS.size * 3 });
});

test('claims 5 and 8: another server\'s tool is said by its name to the room, and never to a guest; a name of another form has no words', () => {
  const plain = "I'm still working on it.";
  for (const [tool, words] of [
    ['mcp__claude_ai_Linear__save_comment', 'updating the comment'],
    ['mcp__x__save_comment', 'updating the comment'],
    ['mcp__x__get_issue', 'reading the issue'],
    ['mcp__x__view_page', 'reading the page'],
    ['mcp__x__search_open_invoices', 'looking through the open invoices'],
    ['mcp__x__query_one_two_three', 'looking through the one two three'],
    ['mcp__x__create_draft', 'adding the draft'],
    ['mcp__x__remove_label', 'removing the label'],
  ]) {
    assert.deepEqual(lineOf([call(tool)]), { text: `I'm ${words}.`, plain }, tool);
    assert.equal(toolWords(tool).plain, undefined);
  }
  for (const tool of ['mcp__x__Do_Thing9', 'mcp__x__SearchIssues', 'mcp__x__get', 'mcp__x__get_a_b_c_d', 'mcp__x__get_item9', 'mcp__x__update_my_profile', 'mcp__x__create_or_update_file', 'mcp__x__get_me', 'mcp__x__browser_click', `mcp__x__get_${'a'.repeat(21)}`, 'mcp__x__send', 'mcp__brigade__get_secret', 'send', 'toString', 'mcp__brigade__toString', undefined]) {
    assert.deepEqual(toolWords(tool), {}, String(tool));
    assert.deepEqual(lineOf([call(tool)]), { text: plain, plain }, String(tool));
  }
});

test('claim 4: a description that the filter or the list stops gives the tool\'s words, and no line has a digit, a path or another field of the call', () => {
  for (const description of ['Read /etc/passwd', 'Open issue 12', 'Deploy the site', 'Mail Maria', { toString: () => 'Read it' }, undefined]) {
    const given = { ...call('Bash', { description }), command: 'cat /home/x/secret9', file_path: '/x/secret9' };
    assert.equal(lineOf([given]).text, "I'm running a command.", String(description));
  }
  assert.equal(lineOf([call('Read', { description: 'Look at the secret' })]).text, "I'm reading some files.", 'only a tool that has a description of its own is read for one');
  let memory = NOTHING_SAID;
  for (let now = 0; now < 3 * 60 * MIN; now += 12 * S) {
    const next = nextLine(memory, stepOf([call('Bash', { description: 'Run the tests' })], now, false), now);
    if (next) (memory = next.memory), assert.doesNotMatch(next.line.text + next.line.plain, /[\d/\\{}]/);
  }
});

// Holds incantation C20.
test('claim 3: the five cases, in their order, and a raised prompt before them all', () => {
  const now = 100 * S;
  const docs = call('Bash', { description: 'Read the publishing steps', startedAt: 10 * S });
  const file = call('Edit', { startedAt: 50 * S });
  const ended = (one: any, ago: number) => ({ ...one, endedAt: now - ago });
  const text = (...calls: Parameters<typeof stepOf>[0][number][]) => lineOf(calls, now).text;
  assert.equal(text(docs, file), "I'm reading the publishing steps.", '1: a described call before a newer one with none');
  assert.equal(text(docs, call('Bash', { description: 'Run the tests', startedAt: 20 * S })), "I'm running the tests.", 'the newest of two');
  assert.equal(text(ended(docs, 20 * S), file), 'I just finished reading the publishing steps.', '2');
  assert.equal(text(ended(docs, 20 * S + 1), file), "I'm changing a file.", '3');
  assert.equal(text(call('mcp__x__Do_Thing9')), "I'm still working on it.", '3, with no words for the tool');
  assert.equal(text(ended(call('mcp__x__save_issue'), 5 * S)), 'I just finished updating the issue.', '4');
  assert.equal(text(ended(file, 20 * S + 1)), "I'm working out the next step.", '5');
  assert.equal(text(), "I'm working out the next step.", '5');
  // The last to end is the newest, whichever began first.
  assert.equal(text(ended(call('Edit', { startedAt: 1 }), 1 * S), ended(call('Read', { startedAt: 2 }), 9 * S)), 'I just finished changing a file.');
  assert.deepEqual(lineOf([docs], now, true), { text: 'There may be a question on your screen.', plain: 'There may be a question on your screen.' });
  assert.equal(lineOf([docs], now).plain, "I'm still working on it.", 'claim 8: a description is never a guest\'s');
});

/** What is said of `callsAt(now)` with a check every 12 seconds, as [second, text, plain]. */
function saidOver(ms: number, callsAt: (now: number) => any[]) {
  const said = [];
  let memory = NOTHING_SAID;
  for (let now = 12 * S; now <= ms; now += 12 * S) {
    const next = nextLine(memory, stepOf(callsAt(now), now, false), now);
    if (!next) continue;
    memory = next.memory;
    said.push([now / S, next.line.text, next.line.plain]);
  }
  return said;
}

// Holds incantation C20, incantation C131.
test('claim 6: one long step is said at 12 seconds, a minute later and every two minutes after, with how long it has run', () => {
  const said = saidOver(6 * MIN, () => [call('Bash', { description: 'Run the tests' })]);
  assert.deepEqual(said.map(([at, text]) => [at, text]), [
    [12, "I'm running the tests."],
    [72, "It's been about a minute of running the tests."],
    [192, "I'm still running the tests, about three minutes now."],
    [312, 'Still running the tests, about five minutes now.'],
  ]);
  assert.deepEqual(said.slice(0, 2).map(([, , plain]) => plain), ["I'm still working on it.", 'Still working on it, about a minute now.']);
});

test('claim 6: ten short edits in a minute are one step, with one line, and later no duration', () => {
  const edits = (now: number) => Array.from({ length: 40 }, (_, i) => call('Edit', { startedAt: i * 6 * S, endedAt: i * 6 * S + 2 * S })).filter(one => one.endedAt! <= now);
  assert.deepEqual(saidOver(MIN, edits).map(([, text]) => text), ['I just finished changing a file.']);
  assert.deepEqual(saidOver(2 * MIN, edits).map(([at, text]) => [at, text]), [[12, 'I just finished changing a file.'], [72, "I'm still changing a file."]]);
});

test('claim 6 (decision 1064): each list has three openings or more, and no line begins as the one before it did, for a guest too', () => {
  for (const [name, shapes] of Object.entries(SHAPES)) assert.ok(new Set(shapes.map(openingOf)).size >= 3, name);
  const steps: Step[] = [
    { kind: 'running', words: 'reading the issue' }, { kind: 'running', words: 'changing a file', plain: 'changing a file' },
    { kind: 'done', words: 'reading the docs' }, { kind: 'done', words: 'reading some files', plain: 'reading some files' }, { kind: 'running' }, { kind: 'question' }, { kind: 'running', words: 'running the tests', since: 0 },
  ];
  let memory = NOTHING_SAID;
  let before: string|string[] = [];
  let now = 0;
  // Every step after every other, and each one repeated.
  for (const a of steps) for (const b of steps) for (const step of [a, b]) {
    now += 5 * MIN;
    const next = nextLine(memory, step, now);
    const openings = [next!.line.text, next!.line.plain].map(line => openingOf(line));
    for (const opening of openings) assert.ok(!before.includes(opening), `${opening} after ${before}`);
    before = openings;
    memory = next!.memory;
  }
});

test('a finished step that is said again is never said to be unfinished', () => {
  const step: Step = { kind: 'done', words: 'updating the issue' };
  let memory = NOTHING_SAID;
  for (let now = 0; now < 30 * MIN; now += 12 * S) {
    const next = nextLine(memory, step, now);
    if (next) (memory = next.memory), assert.doesNotMatch(next.line.text, /^Not /);
  }
  assert.ok(memory.lines > 8);
});

test('a new step is said at once, the old one after it is new again, and new work forgets the last step but not its shape', () => {
  const [a, b]: Step[] = [{ kind: 'running', words: 'reading the issue' }, { kind: 'running', words: 'running the tests' }];
  const one = nextLine(NOTHING_SAID, a, 0);
  const two = nextLine(one!.memory, b, 12 * S);
  assert.equal(two!.line.text, 'Running the tests now.');
  assert.equal(nextLine(two!.memory, a, 24 * S)!.line.text, 'Just reading the issue.');
  assert.equal(nextLine(one!.memory, { ...a, kind: 'done' }, 12 * S), undefined, 'just finished is the same step');
  assert.equal(nextLine(forgetStep(one!.memory), a, 12 * S)!.line.text, 'Reading the issue now.');
});

test('a length of time is said in words, to the nearest that sounds natural', () => {
  for (const [ms, words] of [[72 * S, 'about a minute'], [3.2 * MIN, 'about three minutes'], [13 * MIN, 'about fifteen minutes'], [31 * MIN, 'about half an hour'], [62 * MIN, 'about an hour'], [80 * MIN, 'more than an hour']] satisfies [number, string][]) assert.equal(longWords(ms), words);
});
