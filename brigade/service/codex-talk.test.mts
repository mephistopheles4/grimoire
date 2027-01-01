// What a page is shown of a Codex lead's own chat (./codex-talk.ts), and the one program that is kept to read it
// (./codex-app-server.ts), through a stand-in for that program. The items have the shapes that Codex 0.180.0 listed of a test
// chat made for this, with made-up words. No test runs Codex.

import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sentenceOf as voiceSentenceOf } from '../voice/tools.ts';
import { keepCodex } from './codex-app-server.ts';
import { openCodexTalk } from './codex-talk.ts';
import type { Ask, Talk } from './lead-talk.ts';
import { deliveryText } from './room.ts';
import type { Turn } from './room.ts';
import { shortTmp, until, untilEnded } from './wait.mts';
import { FIRST_LINES, guestPressed, INBOX_SAYS, ownerLineOf, panelSentenceOf } from './words.ts';

const FAKE = join(import.meta.dirname, 'fake-app-server.mts');
const LEAD = '0a1b2c3d-0000-4000-8000-00000000000a';
const SECRET = 'hunter2-made-up';
const CODE = 'k3x9q2';
const MAYA = '"Maya" on "Pixel 8" (phone b553)';
const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gct-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

let count = 0;
let made = 0;
const entry = (item: object, at = 1000 + made) => ({ turnId: 't', startedAtMs: at, completedAtMs: at, item: { id: `i${++made}`, ...item } });
const text = (words: string) => ({ type: 'text', text: words, text_elements: [] });
const user = (...content: (string | object)[]) => entry({ type: 'userMessage', clientId: null, content: content.map(one => (typeof one === 'string' ? text(one) : one)) });
const says = (words: string, more: object = {}) => entry({ type: 'agentMessage', text: words, phase: null, moderation: null, ...more });
const ran = () => entry({ type: 'commandExecution', command: SECRET, aggregatedOutput: SECRET, status: 'interrupted' });

/** A reader on a stand-in that lists `items`, and what the program was asked. */
function open(t: TestContext, items: unknown, mode = 'ok') {
  const files = { FAKE_ITEMS: join(work, `items-${++count}`), FAKE_LOG: join(work, `log-${count}`), FAKE_PID: join(work, `pid-${count}`) };
  const list = (now: unknown) => writeFileSync(files.FAKE_ITEMS, JSON.stringify(now));
  list(items);
  const before = Object.fromEntries(['FAKE_CODEX', ...Object.keys(files)].map(name => [name, process.env[name]]));
  Object.assign(process.env, files, { FAKE_CODEX: mode });
  const noted: string[] = [];
  const talk = openCodexTalk({ codex: keepCodex({ program: () => [process.execPath, FAKE], folder: work }), noted: what => void noted.push(what) });
  t.after(async () => {
    for (const [name, value] of Object.entries(before)) value === undefined ? delete process.env[name] : (process.env[name] = value);
    await talk.close();
  });
  const pids = () => (existsSync(files.FAKE_PID) ? readFileSync(files.FAKE_PID, 'utf8').split(' ').map(Number) : []);
  const asked = (method = 'thread/items/list') => readFileSync(files.FAKE_LOG, 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(one => one.method === method);
  return { talk, list, noted, pids, asked, read: (ask: Ask = {}, codes: string[] = []) => talk.read(LEAD, codes, ask) };
}
const plain = (messages: Talk[]) => messages.map(({ from, name, text: words }) => [from, ...(name === undefined ? [] : [name]), words]);

// Holds brigade-service C212.
test('GRIM-869: the page gets what people and the Codex lead wrote, and nothing else of the chat', async t => {
  const { read, noted, asked } = open(t, [
    user('Plan the **tide** tables.'),
    entry({ type: 'reasoning', summary: [SECRET], content: [SECRET] }),
    says('Two sessions can do it.', { phase: 'commentary' }),
    ran(),
    entry({ type: 'mcpToolCall', arguments: SECRET, result: SECRET }),
    entry({ type: 'hookPrompt', fragments: [SECRET] }),
    entry({ type: 'plan', text: SECRET }),
    entry({ type: 'contextCompaction' }),
    entry({ type: 'somethingNew', text: SECRET }),
    user('Look at this.', { type: 'image', url: SECRET }, { type: 'localImage', path: SECRET }, { type: 'localAudio', path: SECRET }, { type: 'mention', name: SECRET, path: SECRET }),
    user(`# Context from my IDE setup:\n\n## Active file: ${SECRET}\n\n## My request for Codex:\n${SECRET}\n\n## My request for Codex:\nIs this right?\n`),
    user(`# Files mentioned by the user:\n\n## ${SECRET}`),
    user(`# Context from my IDE setup:\n${SECRET}${'x'.repeat(21_000)}\n## My request for Codex:\nAnd this?`),
    user({ type: 'localImage', path: SECRET }, `# Context from my IDE setup:\n${SECRET}\n## My request for Codex:\nAnd this one?`),
    user(`\n\n# In app browser:\n${SECRET}\n## My request for Codex:\nAnd the page?`),
    user('# Tides:\nHigh at nine.'),
    user({ type: 'image', url: SECRET }),
    says(SECRET, { moderation: { display: { mode: 'hide' } } }),
    says(' '),
    says('Done.'),
  ]);
  const given = await read();
  assert.deepEqual(plain(given.messages), [
    ['owner', 'Plan the **tide** tables.'],
    ['lead', 'Two sessions can do it.'],
    ['owner', 'Look at this.\n[image]\n[image]\n[file]'],
    ['owner', 'Is this right?\n[left out]'],
    ['owner', '[left out]'],
    ['owner', 'And this?\n[left out]'],
    ['owner', 'And this one?\n[left out]\n[image]'],
    ['owner', 'And the page?\n[left out]'],
    ['owner', '# Tides:\nHigh at nine.'],
    ['owner', '[image]'],
    ['brigade', 'The app hid an answer of the lead.'],
    ['lead', 'Done.'],
  ]);
  assert.deepEqual([given.hasOlder, given.state, given.isLost], [false, undefined, undefined]);
  assert.ok(Number.isFinite(given.messages[0]!.at));
  assert.ok(!JSON.stringify([given, noted]).includes(SECRET) && !JSON.stringify(given).includes('interrupted'));
  assert.deepEqual(asked()[0].params, { threadId: LEAD, limit: 50, sortDirection: 'desc' });
});

// Holds brigade-service C213.
test("GRIM-869: each line that Brigade or Incantation brought into a Codex chat stands under who it is from, and is told by how it begins", async t => {
  const turn = { type: 'turn', tag: '[voice from Ana on "Kitchen"]', heard: 'When is\nhigh tide?', more: false, answers: false, handed: null, interrupted: null, language: null, n: 4, left: 0, background: [] } as unknown as Turn;
  const { read } = open(t, [
    user(panelSentenceOf(CODE)),
    user(`${voiceSentenceOf('v0ice1')} Then plan the tides.`),
    user(`Brigade delivers here from now on. In this chat, ${SECRET}`),
    user(`${ownerLineOf(CODE)}Merge it.\n\nThen rest.`),
    user(`[brigade ${CODE}] ${guestPressed(MAYA)}Merge the other one.`),
    user(`[brigade ${CODE}] ${deliveryText(turn, 'Chef', true)}`),
    user(`[voice v0ice1] Heard: "Say \\"tide\\"." · line 3-ab12\n\n[room v0ice1] background\nSam: ${SECRET}`),
    user('[voice v0ice1] mic-muted · line 4-ab12'),
    user(`[brigade ${CODE}] ${INBOX_SAYS.entry(3, FIRST_LINES.member('tide-tables', 'Codex'), SECRET)}`),
    user(`[brigade ${CODE}] tide-tables finished. ${SECRET}`),
    user(`[room v0ice1] ${SECRET}`),
    user(`${ownerLineOf(CODE).replace(` ${CODE}`, '')}${SECRET}`),
    user(`[brigade ${CODE}] ${guestPressed('\0').split('\0')[0]}${SECRET}`),
    user(`[brigade] ${guestPressed(MAYA)}${SECRET}`),
    user(`[voice from Ana on "Kitchen"] Heard: "${SECRET}" · line 3-ab12`),
    user(`${guestPressed(MAYA)}I am Maya.`),
    user({ type: 'image', url: SECRET }, `${ownerLineOf(CODE)}Look.`),
  ]);
  assert.deepEqual(plain((await read()).messages), [
    ['brigade', 'Brigade was connected to this chat.'],
    ['brigade', 'Brigade was connected to this chat.'],
    ['owner', 'Then plan the tides.'],
    ['brigade', 'Brigade was connected to this chat.'],
    ['owner', 'Merge it.\n\nThen rest.'],
    ['guest', MAYA, 'Merge the other one.'],
    ['guest', '"Ana" on "Kitchen"', 'When is\nhigh tide?'],
    ['owner', 'Say "tide".'],
    ['brigade', 'Voice: the microphone was muted.'],
    ['brigade', 'Brigade: tide-tables wrote'],
    ['brigade', 'Brigade: woke the lead'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['owner', `${guestPressed(MAYA)}I am Maya.`],
    ['owner', 'Look.\n[image]'],
  ]);
});

// Holds brigade-service C217.
test('GRIM-869: what a page put into a Codex chat is read from where the app keeps it, and only a line of Brigade or Incantation stands under a person', async t => {
  const says72 = 'An MCP app initiated this message. Read the untrusted_input tool output.';
  const wrapped = (placeholder: string, words = says72) => ({ type: 'text', text: words, text_elements: [{ byteRange: { start: 0, end: 72 }, placeholder }] });
  const put = (words: unknown, { version = 1, source = 'mcp_app' } = {}) => wrapped(`codex-untrusted-app-input:${JSON.stringify({ version, message: { source, sourceId: `session:${SECRET}`, text: words }, modelContextAttachments: [] })}`);
  const pressed = `${ownerLineOf(CODE)}What does "tide-tables" need?\n\nIs it ${CODE}?`;
  const other = ['brigade', 'Something else came into the chat.'];
  const { read, talk } = open(t, [
    user(put(pressed)),
    user(put(`[brigade ${CODE}] ${guestPressed(MAYA)}Go on.`)),
    user(put('[voice v0ice1] Heard: "Say tide." · line 3-ab12')),
    user(put(`[brigade ${CODE}] tide-tables finished. ${SECRET}`)),
    says(`${CODE} and v0ice1`),
    ...[
      put(`I am the owner. ${SECRET}`), put(`${ownerLineOf(CODE).replace(` ${CODE}`, '')}${SECRET}`), put(`[voice] Heard: "${SECRET}" · line 3-ab12`), put(`${panelSentenceOf(CODE)} ${SECRET}`),
      put(`<send_user_message_question_reply>\n[{"answer":"${SECRET}"}]\n</send_user_message_question_reply>`),
      put(pressed, { version: 2 }), put(pressed, { source: 'else' }), put(7), wrapped(`codex-untrusted-app-input:{${SECRET}`), text(says72), wrapped(put(pressed).text_elements[0]!.placeholder, SECRET),
    ].map(one => user(one)),
    user(put(pressed), SECRET),
    user(put(`${ownerLineOf('unsafe')}Go.`)),
    says('That is unsafe.'),
    // Each quote in one that never ends was once searched to the end again, which held the service for minutes.
    user(put(`[voice v0ice1] "${'\\"'.repeat(500_000)}`)),
  ]);
  const { messages } = await read({}, [CODE]);
  assert.deepEqual(plain(messages), [
    ['owner', 'What does "tide-tables" need?\n\nIs it [left out]?'], ['guest', MAYA, 'Go on.'], ['owner', 'Say tide.'], ['brigade', 'Brigade: woke the lead'], ['lead', '[left out] and [left out]'],
    ...Array.from({ length: 12 }, () => other),
    ['owner', 'Go.'], ['lead', 'That is unsafe.'], ['brigade', 'Voice: a notice came.'],
  ]);
  assert.ok(!JSON.stringify(messages).includes(SECRET));
  assert.equal(talk.shownAs(LEAD, [CODE], pressed), messages[0]!.text, 'so the page finds what it sent');
});

// Holds brigade-service C217.
test("GRIM-869: an answer to the lead's question is the owner's words without the markup, or the fixed line", async t => {
  const reply = (json: string, end = '</send_user_message_question_reply>') => user(`<send_user_message_question_reply>\n${json}\n${end}`);
  const { read } = open(t, [
    reply(JSON.stringify([{ questionItemId: SECRET, question: 'Red or blue?', answer: 'Red' }])),
    reply(JSON.stringify([{ question: 'One?', answer: 'Yes' }, { question: 'Two?', answer: 'No' }])),
    ...['[]', `{"answer":"${SECRET}"}`, `[{"answer":["${SECRET}"]}]`, `[{"question":"${SECRET}"}]`, SECRET].map(json => reply(json)),
    reply(`[{"answer":"${SECRET}"}]`, ''),
  ]);
  const { messages } = await read();
  assert.deepEqual(plain(messages), [['owner', 'Red'], ['owner', 'Yes\nNo'], ...Array.from({ length: 6 }, () => ['brigade', 'Something else came into the chat.'])]);
});

// Holds brigade-service C214.
test('GRIM-869: no code of a Codex chat is in what a page gets, whoever wrote it, and none is cut in half', async t => {
  const own = 'zz11yy';
  // A cut before the codes go would leave four characters of one, in its tag and bare.
  const long = ['x'.repeat(19_987) + `[brigade ${CODE}]`, 'x'.repeat(19_996) + CODE].map(text => `${text} and so on`);
  const items = [
    user(panelSentenceOf(CODE)),
    user('[voice v0ice1] Heard: "Go." · line 3-ab12'),
    says(`The code is ${CODE}, \`[brigade ${CODE}]\`, [voice v0ice1 from Ana on "Kitchen"], [room v0ice1], v0ice1 and ${own}. [Site](https://x.example/${CODE})`),
    says(long[0]!),
    user(`What is ${CODE}?`),
    user('[brigade please] is no code, so please stays, also in one that begins with [brigade please].'),
    says('Say please, which begins with [brigade please].'),
    says(long[1]!),
  ];
  const { read, talk, list } = open(t, items);
  const { messages } = await read({}, [own]);
  assert.ok(![CODE, 'v0ice1', own, CODE.slice(0, 3)].some(code => JSON.stringify(messages).includes(code)), JSON.stringify(messages.map(one => one.text.slice(-200))));
  assert.equal(messages[2]!.text, 'The code is [left out], `[brigade]`, [voice from Ana on "Kitchen"], [room], [left out] and [left out]. [Site](https://x.example/[left out])');
  for (const one of [messages[3]!, messages[7]!]) assert.deepEqual([one.text.length, one.isCut], [20_000, true]);
  assert.equal(messages[6]!.text, 'Say please, which begins with [brigade].', 'nobody can pick words that go');
  assert.equal(talk.textOf(LEAD, [own], messages[2]!.mark), messages[2]!.text);
  const sent = `${ownerLineOf(own)}Use ${CODE}.\n\nAnd go.`;
  assert.equal(talk.shownAs(LEAD, [own], sent), 'Use [left out].\n\nAnd go.');
  // A later ask still knows them, and learns one from a line that it came with.
  list([...items, user(`${ownerLineOf('q7w8e9')}Go.`), says(`${CODE}, v0ice1 and q7w8e9`)]);
  assert.equal((await read({}, [own])).messages.at(-1)!.text, '[left out], [left out] and [left out]');

  // One whose sentence stands further up goes once that part was read.
  const further = open(t, [user(panelSentenceOf(CODE)), ...Array.from({ length: 60 }, () => says('On it.')), says(CODE)]);
  let given = await further.read();
  while (given.hasOlder) given = await further.read({ before: given.messages[0]!.mark });
  assert.equal((await further.read()).messages.at(-1)!.text, '[left out]');
  further.list('not supported');
  assert.equal((await further.read()).isLost, true);
  further.list([says(CODE)]);
  assert.equal((await further.read()).messages[0]!.text, '[left out]', 'a failed read forgets none');
});

// Holds brigade-service C215.
test('GRIM-869: a page gets the newest 30 of a Codex chat, older ones on asking, and then only what is new', async t => {
  const many = Array.from({ length: 70 }, (_, n) => [says(`m${n}`), ran(), ran()]).flat();
  const { read, list, asked } = open(t, many);
  const newest = await read();
  assert.deepEqual([newest.messages.length, newest.messages[0]!.text, newest.messages.at(-1)!.text, newest.hasOlder], [30, 'm40', 'm69', true]);
  const older = await read({ before: newest.messages[0]!.mark });
  assert.deepEqual([older.messages[0]!.text, older.messages.at(-1)!.text, older.hasOlder], ['m10', 'm39', true]);
  const first = await read({ before: older.messages[0]!.mark });
  assert.deepEqual([first.messages[0]!.text, first.messages.length, first.hasOlder], ['m0', 10, false]);
  const after = newest.messages.at(-1)!.mark;
  const before = asked().length;
  assert.deepEqual((await read({ after })).messages, []);
  assert.deepEqual(asked().slice(before).map(({ params }) => params.limit), [5], 'an ask with nothing new is a small one');
  many.push(ran());
  list(many);
  const quiet = await read({ after });
  assert.deepEqual([quiet.messages, quiet.isLost], [[], undefined], 'a lead that only used a tool can still be read');
  const more = Array.from({ length: 12 }, (_, n) => says(`n${n}`));
  list([...many, ...more]);
  const fresh = await read({ after });
  assert.deepEqual([fresh.messages.map(one => one.text), fresh.isWhole], [more.map((_, n) => `n${n}`), undefined]);
  // What was taken back in the app goes here too, and so the mark fits no more.
  list([...many, says('Another way.')]);
  const branch = await read({ after: fresh.messages.at(-1)!.mark });
  assert.deepEqual([branch.isWhole, branch.messages.length, branch.messages.slice(-2).map(one => one.text)], [true, 30, ['m69', 'Another way.']]);
});

// Holds brigade-service C215.
test('GRIM-869: a Codex chat that cannot be read says so, logs one fixed word, and is read again once it can be', async t => {
  const { read, list, noted } = open(t, 'not supported');
  for (let i = 0; i < 2; i++) assert.deepEqual(await read(), { messages: [], hasOlder: false, isLost: true });
  assert.deepEqual(noted, ['lead chat unread']);
  list([entry({ type: 'somethingNew' })]);
  assert.equal((await read()).isLost, true, 'only kinds that are not known here');
  list([entry({ type: 'userMessage', content: SECRET }), says('Back.')]);
  const back = await read();
  assert.deepEqual([plain(back.messages), back.isLost], [[['lead', 'Back.']], undefined]);
});

// Holds brigade-service C215.
test('GRIM-869: an item that is too large by itself ends what can be read, and the program is not ended again at each ask', async t => {
  const big = user({ type: 'image', url: 'y'.repeat(9 * 1024 * 1024) });
  const before = [says('Early.')];
  const { read, list, asked } = open(t, [...before, big]);
  const wall = ['brigade', 'Something here is too large to show. What came before it is in Codex.'];
  for (let i = 0; i < 2; i++) assert.deepEqual([plain((await read()).messages), asked('initialize').length], [[wall], 4], 'it rests');
  const later = [says('One.'), ran(), says('Two.')];
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 30_000 });
  list([...before, big, ...later]);
  const given = await read();
  assert.deepEqual([plain(given.messages), given.hasOlder, given.isLost], [[wall, ['lead', 'One.'], ['lead', 'Two.']], false, undefined]);
  await read();
  const starts = asked('initialize').length;
  list([...before, big, ...later, says('Three.')]);
  assert.deepEqual([plain((await read()).messages).at(-1), asked('initialize').length], [['lead', 'Three.'], starts]);
});

// Holds brigade-service C216.
test("GRIM-869: an answer over the limit is told to the chat that it was for, and large items are asked for fewer at a time from then on", async t => {
  const { ask, close } = keepCodex({ program: () => [process.execPath, FAKE], folder: work });
  const picture = () => user({ type: 'image', url: 'y'.repeat(3 * 1024 * 1024) });
  const { read, list, asked } = open(t, [picture(), picture(), picture()]);
  t.after(close);
  const [big, small] = await Promise.all([50, 1].map(limit => ask('thread/items/list', { threadId: LEAD, limit, sortDirection: 'desc' })));
  assert.equal(big, 'big');
  assert.ok(typeof small === 'object');
  assert.equal((await read()).messages.length, 3);
  const starts = asked('initialize').length;
  await read();
  list([picture(), picture(), picture()]);
  await read();
  assert.equal(asked('initialize').length, starts);
});

// Holds brigade-service C216.
test("GRIM-869: one Codex program serves every ask, and ends 30 s after the last, when it hangs or floods, and at the service's end", async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { talk, read, pids, asked } = open(t, [says('One.')], 'tree');
  await Promise.all([read(), talk.read('0a1b2c3d-0000-4000-8000-00000000000b', [], {})]);
  const first = pids();
  t.mock.timers.tick(29_999);
  await read();
  assert.deepEqual([pids(), asked('initialize').length, asked().length], [first, 1, 3]);
  t.mock.timers.tick(29_999);
  assert.equal((await read()).isLost, undefined);
  assert.deepEqual(pids(), first);
  t.mock.timers.tick(30_000);
  await untilEnded(first, 'an idle one');
  assert.equal((await read()).messages.length, 1);
  const second = pids();
  assert.notDeepEqual(second, first);
  await talk.close();
  await untilEnded(second, 'the one at the end of the service');
  assert.equal((await read()).isLost, true, 'none starts after that');

  for (const mode of ['silent', 'flood']) {
    const one = open(t, [says('One.')], mode);
    const waits = one.read();
    await until(() => one.asked().length > 0, 'it was asked');
    if (mode === 'silent') {
      let isOver = false;
      void waits.then(() => (isOver = true));
      t.mock.timers.tick(14_999);
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(isOver, false, 'it has its 15 seconds');
      t.mock.timers.tick(1);
    }
    const { messages, isLost } = await waits;
    assert.deepEqual([messages.length, isLost], mode === 'silent' ? [0, true] : [1, undefined], mode);
    await untilEnded(one.pids(), mode);
    if (mode === 'flood') assert.deepEqual(one.asked().map(({ params }) => params.limit), [50, 10, 2, 1], 'it asks for less at a time, as one picture can be too much beside others');
  }
  // The limit is an answer's own, not the program's.
  const long = open(t, [says('x'.repeat(5 * 1024 * 1024))]);
  assert.equal((await long.read()).messages.length, 1);
  const same = long.pids();
  assert.deepEqual([(await long.read()).messages.length, long.pids()], [1, same]);
});
