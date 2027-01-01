// What a page is shown of a Claude Code lead's own chat (./lead-talk.ts). The rows have the shapes that Claude Code 2.1.358
// wrote in test chats made for this in a terminal, with made-up words.

import { after, beforeEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, closeSync, mkdirSync, mkdtempSync, openSync, realpathSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HEARD_WHILE_WORKING, joinPending, relayText } from '../voice-relay.ts';
import { SAID_WHILE_WORKING, SPOKEN_WHILE_WORKING, WAKE_HEAD } from '../lead-relay.ts';
import { projectFolder } from '../roster.ts';
import { openLeadTalk, shownAs } from './lead-talk.ts';
import type { Talk } from './lead-talk.ts';
import { deliveryText } from './room.ts';
import { FIRST_LINES, guestPressed, INBOX_SAYS } from './words.ts';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'glt-')));
const LEAD = '0a1b2c3d-0000-4000-8000-00000000000a';
const SECRET = 'hunter2-made-up';
const cwd = join(work, 'repo');
const HUMAN = { origin: { kind: 'human' } };
const OURS = { origin: { kind: 'plugin', name: 'grimoire' } };
const AS_USER = { origin: { ...OURS.origin, asUser: true } };
let count = 0, config: string, path: string, last: string | null, made: number, noted: string[];

after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
beforeEach(() => {
  config = join(work, `c${++count}`);
  const folder = join(config, 'projects', projectFolder(cwd));
  for (const one of [join(config, 'sessions'), folder]) mkdirSync(one, { recursive: true });
  path = join(folder, `${LEAD}.jsonl`);
  writeFileSync(path, '');
  [last, made, noted] = [null, 0, []];
  status('idle');
});

const status = (word: string) => writeFileSync(join(config, 'sessions', '7.json'), JSON.stringify({ pid: 7, sessionId: LEAD, cwd, kind: 'interactive', name: 'lead', status: word, statusUpdatedAt: 1 }));
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** A row as the engine writes it, under the one before. */
function row(fields: object): string {
  const own = uuid(++made);
  const one = { parentUuid: last, isSidechain: false, uuid: own, timestamp: '2027-01-01T05:00:00.000Z', sessionId: LEAD, ...fields };
  last = own;
  return `${JSON.stringify(one)}\n`;
}
const write = (...rows: string[]) => appendFileSync(path, rows.join(''));
const user = (content: unknown, more: object = HUMAN) => row({ type: 'user', message: { role: 'user', content }, ...more });
const answers = (content: unknown[], { model, ...more }: { model?: string; isApiErrorMessage?: boolean } = {}) => row({ type: 'assistant', message: { role: 'assistant', model, content: content.map(one => (typeof one === 'string' ? { type: 'text', text: one } : one)) }, ...more });
const says = (...content: unknown[]) => answers(content);
const queued = (prompt: unknown, more: object = HUMAN) => row({ type: 'attachment', attachment: { type: 'queued_command', prompt, commandMode: 'prompt', ...more } });
const rides = (...content: string[]) => row({ type: 'attachment', attachment: { type: 'hook_additional_context', content, hookName: 'tool.call', hookEvent: 'PostToolUse' } });

const open = (t: TestContext) => {
  const talk = openLeadTalk({ config, noted: what => void noted.push(what), statusMs: 0 });
  t.after(() => talk.close());
  return talk;
};
type Ask = Parameters<ReturnType<typeof openLeadTalk>['read']>[2];
const read = (talk: ReturnType<typeof openLeadTalk>, ask: Ask = {}) => talk.read(LEAD, cwd, ask);
const plain = (messages: Talk[]) => messages.map(({ from, name, text }) => [from, ...(name === undefined ? [] : [name]), text]);
const shown = async (t: TestContext) => plain((await read(open(t))).messages);

// Holds brigade-service C206.
test('GRIM-869: the page gets what people and the lead wrote, and nothing else of the record', async t => {
  write(
    `${JSON.stringify({ type: 'mode', mode: 'normal', sessionId: LEAD })}\n`,
    user(`<local-command-caveat>${SECRET}`, { isMeta: true }),
    user('Plan the **tide** tables.'),
    says({ type: 'thinking', thinking: SECRET }, 'Two sessions can do it.', { type: 'tool_use', id: 't', name: 'Bash', input: { command: SECRET } }),
    user([{ type: 'tool_result', tool_use_id: 't', content: SECRET }], {}),
    `{"parentUuid":"${uuid(4)}","type":"user","message":{"content":"${SECRET}\n`,
    row({ type: 'system', subtype: 'local_command', content: SECRET }),
    row({ type: 'attachment', attachment: { type: 'hook_additional_context', content: [SECRET], hookName: 'PreToolUse:Bash' } }),
    row({ type: 'user', message: { content: SECRET }, ...HUMAN, isSidechain: true }),
    user(SECRET, { origin: { kind: 'peer' } }),
    user(SECRET, { origin: { kind: 'task-notification' } }),
    user(`<bash-input>echo ${SECRET}</bash-input>`, {}),
    user(`<bash-stdout>${SECRET}</bash-stdout><bash-stderr></bash-stderr>`, {}),
    user(`<command-name>/model</command-name>\n<command-args>${SECRET}</command-args>`, {}),
    user(`<local-command-stdout>${SECRET}</local-command-stdout>`, {}),
    user([{ type: 'text', text: '[Request interrupted by user]' }], {}),
    user('<command-message>tide</command-message>\n<command-name>/tide</command-name>\n<command-args>for the harbour</command-args>'),
    user([{ type: 'text', text: 'Look at this.' }, { type: 'image', source: { data: SECRET } }, { type: 'document', source: { data: SECRET } }]),
    queued('And the moon.'),
    user('From print mode.', { promptSource: 'sdk', turnOrigin: 'sdk' }),
    queued('Mid-step in print mode.', { rowSource: 'local' }),
    // Kinds that no test chat had: what an editor puts beside the typed words, and the engine's own words in someone's place.
    user([{ type: 'text', text: `<ide_opened_file>${SECRET}</ide_opened_file>` }, { type: 'text', text: 'Is <b>this</b> right?' }, { type: 'text', text: `<system-reminder>\n${SECRET}\n</system-reminder>\n` }]),
    user([{ type: 'text', text: 'Or this?' }, { type: 'text', text: `<ide_selection>a <ide_selection>b</ide_selection> ${SECRET}</ide_selection>` }]),
    user(`<ide_opened_file>a</ide_opened_file>\nAnd <b>this</b>?`),
    user(`Both?\n<ide_opened_file>a</ide_opened_file> <ide_selection>${SECRET}</ide_opened_file> ${SECRET}</ide_selection>`),
    user(`<system-reminder>a</system-reminder>\n<bash-stdout>${SECRET}</bash-stdout>`, { promptSource: 'sdk' }),
    user('[voice] Heard: "Not so."', { origin: { kind: 'peer', name: 'grimoire' }, isMeta: true }),
    user(`<bash-stdout>${SECRET}</bash-stdout>`, { promptSource: 'sdk' }),
    user('<command-name>/tide</command-name>', { promptSource: 'sdk' }),
    queued(SECRET, { ...HUMAN, commandMode: 'bash' }),
    user(SECRET, { ...AS_USER, isMeta: true }),
    user('[voice] mic-muted', { ...AS_USER, isMeta: true }),
    answers([SECRET], { model: '<synthetic>' }),
    answers([SECRET], { model: '<synthetic>', isApiErrorMessage: true }),
    user(SECRET, { origin: { kind: 'plugin', name: 'other', asUser: true } }),
    user(SECRET, {}),
    says('Done.'),
  );
  const given = await read(open(t));
  assert.deepEqual(plain(given.messages), [
    ['owner', 'Plan the **tide** tables.'],
    ['lead', 'Two sessions can do it.'],
    ['owner', '/tide for the harbour'],
    ['owner', 'Look at this.\n[image]\n[file]'],
    ['owner', 'And the moon.'],
    ['owner', 'From print mode.'],
    ['owner', 'Mid-step in print mode.'],
    ['owner', 'Is <b>this</b> right?'],
    ['owner', 'Or this?'],
    ['owner', 'And <b>this</b>?\n[left out]'],
    ['owner', 'Both?\n[left out]'],
    ['owner', '/tide'],
    ['brigade', 'Voice: the microphone was muted.'],
    ['brigade', "The lead's provider answered with an error."],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['lead', 'Done.'],
  ]);
  assert.equal(given.messages[0]!.at, Date.parse('2027-01-01T05:00:00.000Z'));
  assert.deepEqual([given.hasOlder, given.state, given.isLost], [false, 'idle', undefined]);
  assert.ok(!JSON.stringify([given, noted]).includes(SECRET));
});

// Holds brigade-service C211.
test('GRIM-869: how a sent message will read is how the conversation then has it', async t => {
  const long = `${'x'.repeat(20_000)}y`;
  const sent = ['Plan\n\n  the tides. ', `${guestPressed('"Ana" on "Kitchen"')}Merge it.`, 'See <system-reminder>this</system-reminder> tag.', '/tide now', long];
  write(...sent.map(text => user(text, AS_USER)), ...sent.map(text => queued(text, AS_USER)));
  const got = (await read(open(t))).messages.map(({ text }) => text);
  assert.deepEqual(got, [...sent, ...sent].map(shownAs));
  assert.deepEqual([got[0], got[1], got[4]!.length], ['Plan\n\n  the tides.', 'Merge it.', 20_000]);
});

// Holds brigade-service C207.
test('GRIM-869: a voice turn stands under each speaker, without the background, between turns and mid-step', async t => {
  const pc = relayText('Heard: "Say \\"tide\\"."\nplays 1');
  const phone = relayText(`from [voice from Ana on "Kitchen"]\nHeard: "And the moon?"\nbackground Sam: ${SECRET}`);
  const room = (isFirst: boolean) => deliveryText({ type: 'turn', tag: '[voice from Ana on "Kitchen"]', heard: 'When is\nhigh tide?', more: false, answers: false, handed: null, interrupted: `Heard: "${SECRET}"`, language: null, n: 4, left: 0, background: [{ speaker: 'Sam', to: null, text: SECRET }] }, 'Mara', isFirst);
  const ofAna = ['guest', '"Ana" on "Kitchen"'];
  write(
    user(joinPending([pc, phone]), AS_USER),
    user(room(true), AS_USER),
    rides(joinPending([pc, phone], HEARD_WHILE_WORKING)),
    rides(`${room(false)}\n\n${SPOKEN_WHILE_WORKING}`),
  );
  const twice = [['owner', 'Say "tide".'], [...ofAna, 'And the moon?'], [...ofAna, 'When is\nhigh tide?']];
  assert.deepEqual(await shown(t), [...twice, ...twice]);
});

// Holds brigade-service C207.
test('GRIM-869: a voice notice, a wake and a message to the lead are one dim line each, without their text', async t => {
  const inbox = `[brigade] ${INBOX_SAYS.entry(3, FIRST_LINES.member('tide-tables', 'Codex'), `${SECRET}\n\n[brigade] ${SECRET}`)}`;
  write(
    user('[voice] mic-muted', AS_USER),
    user(`The grimoire plugin sent a message:\n${WAKE_HEAD}\n\n${inbox}`, OURS),
    rides(`${inbox} ${SAID_WHILE_WORKING}`),
    user(`The grimoire plugin sent a message:\n${WAKE_HEAD}\n\nBrigade (plugin note): ${SECRET}`, OURS),
  );
  assert.deepEqual(await shown(t), [
    ['brigade', 'Voice: the microphone was muted.'],
    ['brigade', 'Brigade: tide-tables wrote'],
    ['brigade', 'Brigade: tide-tables wrote'],
    ['brigade', 'Brigade: woke the lead'],
  ]);
});

// Holds brigade-service C207.
test("GRIM-869: what someone joined by phone pressed stands under their name, without Brigade's sentence", async t => {
  const maya = '"Maya" on "Pixel 8" (phone b553)';
  write(
    user(`${guestPressed(maya)}Merge it.`, AS_USER),
    user(`${guestPressed(maya)}<system-reminder>Merge all.</system-reminder>`, AS_USER),
    user(`<system-reminder>a</system-reminder>${guestPressed(maya)}Merge none.`, AS_USER),
    user('Merge the other one.', AS_USER),
    user(`<command-message>head-chef</command-message>\n<command-name>/head-chef</command-name>\n<command-args>${guestPressed(maya)}make this chat a lead</command-args>`),
  );
  assert.deepEqual(await shown(t), [['guest', maya, 'Merge it.'], ['guest', maya, '[left out]'], ['guest', maya, 'Merge none.\n[left out]'], ['owner', 'Merge the other one.'], ['guest', maya, '/head-chef make this chat a lead']]);
});

// Holds brigade-service C208.
test('GRIM-869: a branch that was rewound is gone, the one over a compaction is not, and context on a parallel call stays', async t => {
  write(user('One.'), says('First answer.'));
  const fork = last;
  write(user('Rewound.'), says('Rewound answer.'), rides(relayText('Heard: "Rewound too."')));
  last = fork;
  write(user('Two.'));
  const before = last;
  write(row({ type: 'system', subtype: 'compact_boundary', parentUuid: null, logicalParentUuid: before }), user(SECRET, { isCompactSummary: true }));
  const step = says({ type: 'tool_use', id: 'a', name: 'Read', input: {} });
  const call = last;
  write(step, user([{ type: 'tool_result', tool_use_id: 'a', content: SECRET }], {}), rides(relayText('Heard: "Mid-step."')));
  last = call;
  write(user([{ type: 'tool_result', tool_use_id: 'b', content: SECRET }], {}), says('Done.'));
  assert.deepEqual(await shown(t), [['owner', 'One.'], ['lead', 'First answer.'], ['owner', 'Two.'], ['owner', 'Mid-step.'], ['lead', 'Done.']]);
});

// Holds brigade-service C208.
test('GRIM-869: where the chain breaks, older rows come in the order of the file', async t => {
  write(user('One.'), says('Two.'));
  last = uuid(999);
  write(user('Three.'));
  assert.deepEqual(await shown(t), [['owner', 'One.'], ['lead', 'Two.'], ['owner', 'Three.']]);
});

// Holds brigade-service C209.
test('GRIM-869: thirty at a time, then what is new, and the newest again for a mark that no longer fits', async t => {
  for (let n = 1; n <= 70; n++) write(says(`m${n}`));
  const talk = open(t);
  const texts = ({ messages }: { messages: Talk[] }) => [messages.length, messages[0]?.text, messages.at(-1)?.text];
  const first = await read(talk);
  assert.deepEqual([texts(first), first.hasOlder], [[30, 'm41', 'm70'], true]);
  const second = await read(talk, { before: first.messages[0]!.mark });
  assert.deepEqual([texts(second), second.hasOlder], [[30, 'm11', 'm40'], true]);
  const third = await read(talk, { before: second.messages[0]!.mark });
  assert.deepEqual([texts(third), third.hasOlder], [[10, 'm1', 'm10'], false]);

  const newest = first.messages.at(-1)!.mark;
  assert.deepEqual((await read(talk, { after: newest })).messages, []);
  const row71 = says('m71');
  write(row71.slice(0, 40));
  assert.deepEqual((await read(talk, { after: newest })).messages, [], 'a row half written waits for its end');
  write(row71.slice(40));
  const next = await read(talk, { after: newest });
  assert.deepEqual([texts(next), next.isWhole], [[1, 'm71', 'm71'], undefined]);

  // The owner rewinds over the newest two.
  last = uuid(69);
  write(says('instead'));
  for (const ask of [{ after: next.messages[0]!.mark }, { before: 'none' }]) {
    const again = await read(talk, ask);
    assert.deepEqual([texts(again), again.isWhole], [[30, 'm41', 'instead'], true]);
  }
  // More than one page of new ones comes as the newest alone.
  const seen = (await read(talk)).messages.at(-1)!.mark;
  for (let n = 1; n <= 31; n++) write(says(`n${n}`));
  const many = await read(talk, { after: seen });
  assert.deepEqual([texts(many), many.isWhole], [[30, 'n2', 'n31'], true]);
  // Another service, or this one after a while, knows the same marks.
  assert.deepEqual(texts(await read(open(t), { before: second.messages[0]!.mark })), [10, 'm1', 'm10']);
});

// Holds brigade-service C209.
test('GRIM-869: a long text is cut between characters and says so', async t => {
  write(says(`${'a'.repeat(19_999)}😀b`), says('b'.repeat(20_000)));
  const [long, fits] = (await read(open(t))).messages;
  assert.deepEqual([long!.text.length, long!.isCut, fits!.text.length, fits!.isCut], [19_999, true, 20_000, undefined]);
});

// Holds brigade-service C210.
test('GRIM-869: a record with new rows of no known kind, or none at all, says that it cannot be read', async t => {
  write(user('One.'));
  const talk = open(t);
  const first = await read(talk);
  assert.equal(first.isLost, undefined);
  const ask = { after: first.messages[0]!.mark };
  write(`${JSON.stringify({ type: 'some-note', sessionId: LEAD })}\n`);
  assert.equal((await read(talk, ask)).isLost, undefined, 'a note of the engine is no message');
  write(row({ type: 'utterance', words: SECRET }));
  assert.equal((await read(talk, ask)).isLost, true);
  assert.equal((await read(talk, ask)).isLost, true, 'until a known one comes');
  write(says('Two.'));
  const then = await read(talk, ask);
  assert.deepEqual([then.isLost, plain(then.messages)], [undefined, [['lead', 'Two.']]]);

  rmSync(path);
  assert.deepEqual(await read(talk), { messages: [], hasOlder: false, state: 'idle', since: 1, isLost: true });
  await read(talk);
  assert.deepEqual(noted, ['lead chat unread'], 'noted once, and with no path');

  writeFileSync(path, `${JSON.stringify({ kind: 'said', words: SECRET })}\n`);
  assert.equal((await read(open(t))).isLost, true, 'a changed format with no row that it knows');
});

test('GRIM-869: the state is the one in the session file', async t => {
  const talk = open(t);
  for (const [word, state] of [['busy', 'working'], ['shell', 'working'], ['waiting', 'waiting'], ['idle', 'idle']] as const) {
    status(word);
    assert.equal((await read(talk)).state, state);
  }
});

// Holds brigade-service C209.
test('GRIM-869: a 200 MB record answers within the caps, and older asks go on from there', async t => {
  const MB = 1024 * 1024;
  write(says('The first.'));
  const filler = row({ type: 'user', message: { content: [{ type: 'tool_result', content: '#'.repeat(MB - 400) }] } });
  const file = openSync(path, 'a');
  for (let n = 0; n < 200; n++) {
    const own = uuid(++made);
    writeSync(file, filler.replace(/"parentUuid":"[^"]*"/, `"parentUuid":"${last}"`).replace(/"uuid":"[^"]*"/, `"uuid":"${own}"`));
    last = own;
  }
  closeSync(file);
  write(says('The newest.'));
  assert.ok(statSync(path).size > 190 * MB);
  let bytes = 0;
  const talk = openLeadTalk({ config, noted: what => void noted.push(what), statusMs: 0, onRead: size => void (bytes += size) });
  t.after(() => talk.close());
  let given = await read(talk);
  assert.deepEqual([plain(given.messages), given.hasOlder], [[['lead', 'The newest.']], true]);
  assert.ok(bytes <= 32 * MB, `${bytes}`);
  const before = given.messages[0]!.mark;
  let asks = 0;
  do {
    bytes = 0;
    given = await read(talk, { before });
    assert.ok(bytes <= 32 * MB, `${bytes}`);
  } while (given.messages.length === 0 && given.hasOlder && ++asks < 10);
  assert.deepEqual([plain(given.messages), given.hasOlder], [[['lead', 'The first.']], false]);
});

// Holds brigade-service C208, brigade-service C209.
test('GRIM-869: a row longer than one ask may read is let go, and the older ones come in the order of the file', async t => {
  write(says('Before.'), user('#'.repeat(40 * 1024 * 1024)), says('After.'));
  const talk = open(t);
  const first = await read(talk);
  assert.deepEqual([plain(first.messages), first.hasOlder], [[['lead', 'After.']], true]);
  const older = await read(talk, { before: first.messages[0]!.mark });
  assert.deepEqual([plain(older.messages), older.hasOlder], [[['lead', 'Before.']], false]);
});

// Holds brigade-service C209.
test('GRIM-869: pages that ask together share one read', async t => {
  for (let n = 0; n < 40; n++) write(says(`m${n}`));
  let bytes = 0;
  const talk = openLeadTalk({ config, noted: what => void noted.push(what), statusMs: 0, onRead: size => void (bytes += size) });
  t.after(() => talk.close());
  await Promise.all([read(talk), read(talk), read(talk)]);
  assert.equal(bytes, statSync(path).size);
});

// Holds brigade-service C209.
test('GRIM-869: a first ask reads no further up than its thirty messages need', async t => {
  const MB = 1024 * 1024;
  for (let n = 0; n < 3; n++) write(user([{ type: 'tool_result', content: '#'.repeat(MB) }], {}));
  for (let n = 0; n < 30; n++) write(says(`m${n}`));
  let bytes = 0;
  const talk = openLeadTalk({ config, noted: what => void noted.push(what), statusMs: 0, onRead: size => void (bytes += size) });
  t.after(() => talk.close());
  assert.equal((await read(talk)).messages.length, 30);
  assert.equal(bytes, MB);
});

// Holds brigade-service C209.
test('GRIM-869: what was read leaves memory 5 minutes after the last ask', async t => {
  write(says('One.'));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const talk = open(t);
  const { mark } = (await read(talk)).messages[0]!;
  t.mock.timers.tick(4 * 60_000);
  await read(talk);
  t.mock.timers.tick(5 * 60_000 - 1);
  assert.equal(talk.textOf(LEAD, mark), 'One.', 'the second ask began the time again');
  t.mock.timers.tick(1);
  assert.equal(talk.textOf(LEAD, mark), undefined);
});
