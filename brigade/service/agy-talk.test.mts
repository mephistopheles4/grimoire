// What a page is shown of an Antigravity lead's own chat (./agy-talk.ts). The rows have the shapes of a test chat in the desktop
// app on 1 January 2027, with made-up words. No test runs Antigravity.

import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { openAgyTalk } from './agy-talk.ts';
import type { Ask, Talk } from './lead-talk.ts';
import { deliveryText } from './room.ts';
import type { Turn } from './room.ts';
import { shortTmp } from './wait.mts';
import { FIRST_LINES, guestPressed, INBOX_SAYS } from './words.ts';

const LEAD = '0a1b2c3d-0000-4000-8000-00000000000a';
const OTHER_CHAT = '0a1b2c3d-0000-4000-8000-00000000000b';
const SECRET = 'hunter2-made-up';
const MAYA = '"Maya" on "Pixel 8" (phone b553)';
const DAY = 24 * 60 * 60_000;
const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gat-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

let step = 0;
let count = 0;
const row = (fields: object) => ({ step_index: step++, source: 'MODEL', status: 'DONE', created_at: '2027-01-01T05:24:22Z', ...fields });
const user = (words: string, more: object = {}) => row({ source: 'USER_EXPLICIT', type: 'USER_INPUT', content: `<USER_REQUEST>\n${words}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\n${SECRET}\n</ADDITIONAL_METADATA>`, ...more });
const says = (words: string, more: object = {}) => row({ type: 'PLANNER_RESPONSE', content: words, thinking: SECRET, tool_calls: [{ name: 'run_command', args: SECRET }], ...more });
const lines = (rows: object[]) => rows.map(one => `${JSON.stringify(one)}\n`).join('');

/** Where the app keeps the records of `id` in a home of the test's own. */
function home(id = LEAD, top = join(work, `h${++count}`)) {
  const logs = join(top, 'brain', id, '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  return { top, path: join(logs, 'transcript.jsonl'), whole: join(logs, 'transcript_full.jsonl') };
}
let written = 0;
/** Writes the record, and gives it a time of its own: two writes can fall into one tick of the disk's clock. */
function put(path: string, rows: object[], write: typeof writeFileSync | typeof appendFileSync = writeFileSync) {
  write(path, lines(rows));
  const at = new Date(Date.parse('2027-01-01T06:00:00Z') + ++written * 1000);
  utimesSync(path, at, at);
}
const add = (path: string, rows: object[]) => put(path, rows, appendFileSync);

function open(t: TestContext, { live = [], worktrees = [] }: { live?: string[]; worktrees?: string[] } = {}) {
  const noted: string[] = [];
  const talk = openAgyTalk({ noted: what => void noted.push(what), isLive: id => live.includes(id), worktrees: () => worktrees });
  t.after(() => talk.close());
  return { talk, noted, seen: (transcript: unknown, conversation: unknown = LEAD) => talk.seen({ conversation, transcript }), read: (ask: Ask = {}, id = LEAD) => talk.read(id, ask) };
}
const plain = (messages: Talk[]) => messages.map(({ from, name, text, isCut }) => [from, ...(name === undefined ? [] : [name]), text, ...(isCut ? ['cut'] : [])]);
/** A reader of one record with these rows. */
function of(t: TestContext, rows: object[]) {
  const at = home();
  put(at.path, rows);
  const opened = open(t);
  opened.seen(at.path);
  return { ...at, ...opened };
}

// Holds brigade-service C218.
test('GRIM-869: the page gets what people and the Antigravity lead wrote, and nothing else of the record', async t => {
  const { read, noted } = of(t, [
    user('Plan the **tide** tables.'),
    row({ type: 'PLANNER_RESPONSE', thinking: SECRET, tool_calls: [{ name: 'ask_question', args: SECRET }] }),
    row({ type: 'GENERIC', content: `A1: ${SECRET}` }),
    row({ type: 'GENERIC', status: 'RUNNING', content: SECRET }),
    row({ type: 'SYSTEM_MESSAGE', source: 'SYSTEM', content: SECRET }),
    row({ type: 'SOMETHING_NEW', content: SECRET }),
    says(SECRET, { status: 'RUNNING' }),
    says(' '),
    says('Two sessions can do it.'),
    row({ type: 'SOMETHING_NEW', source: 'USER_IMPLICIT', content: SECRET }),
    user(`Say "</USER_REQUEST>" aloud.`),
  ]);
  const given = await read();
  assert.deepEqual(plain(given.messages), [
    ['owner', 'Plan the **tide** tables.'],
    ['lead', 'Two sessions can do it.'],
    ['brigade', 'Something else came into the chat.'],
    ['owner', 'Say "</USER_REQUEST>" aloud.'],
  ]);
  assert.deepEqual([given.hasOlder, given.isLost, given.messages[0]!.at], [false, undefined, Date.parse('2027-01-01T05:24:22Z')]);
  assert.ok(!JSON.stringify([given, noted]).includes(SECRET));
});

// Holds brigade-service C218.
test("GRIM-869: each line that Brigade or Incantation brought into an Antigravity chat stands under who it is from", async t => {
  const turn = { type: 'turn', tag: '[voice from Ana on "Kitchen"]', heard: 'When is high tide?', more: false, answers: false, handed: null, interrupted: null, language: null, n: 4, left: 0, background: [] } as unknown as Turn;
  const { read, talk } = of(t, [
    user(`${guestPressed(MAYA)}Merge the other one.`),
    user(deliveryText(turn, 'Chef', true)),
    user(`[brigade] ${INBOX_SAYS.entry(3, FIRST_LINES.member('tide-tables', 'Codex'), SECRET)}`),
    user('[voice] Heard: "Say \\"tide\\"." · line 3-ab12'),
    user(`[brigade] tide-tables finished. ${SECRET}`),
  ]);
  const shown = plain((await read()).messages);
  assert.deepEqual(shown, [
    ['guest', MAYA, 'Merge the other one.'],
    ['guest', '"Ana" on "Kitchen"', 'When is high tide?'],
    ['brigade', 'Brigade: tide-tables wrote'],
    ['owner', 'Say "tide".'],
    ['brigade', 'Brigade: woke the lead'],
  ]);
  assert.deepEqual([talk.shownAs(`${guestPressed(MAYA)}Merge the other one.`), talk.shownAs('Go on.\n\nThen rest. ')], ['Merge the other one.', 'Go on.\n\nThen rest.']);
});

// Holds brigade-service C219.
test('GRIM-869: the whole copy is read where there is one, and a text that the record cut says so', async t => {
  const cutRow = { truncated_fields: ['content'] };
  const rows = [
    says(`The start.\n<truncated 17949 bytes>\n${SECRET}`, cutRow),
    row({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: '<USER_REQUEST>\nA long ask.\n<truncated 9000 bytes>\n</ADDITIONAL_METADATA>', ...cutRow }),
    says('It wrote <truncated 5 bytes> itself.'),
  ];
  const { read, whole, top, noted } = of(t, rows);
  assert.deepEqual(plain((await read()).messages), [['lead', 'The start.', 'cut'], ['owner', 'A long ask.', 'cut'], ['lead', 'It wrote <truncated 5 bytes> itself.']]);
  put(whole, [says('The start and the end.')]);
  assert.deepEqual(plain((await read()).messages), [['lead', 'The start and the end.']]);
  // One that is no file is refused, and the cut one does not stand in for it.
  renameSync(whole, join(top, 'away.jsonl'));
  mkdirSync(whole);
  assert.deepEqual(await read(), { messages: [], hasOlder: false, isLost: true });
  assert.deepEqual(noted, ['lead chat unread']);
});

// Holds brigade-service C220.
test('GRIM-869: what is new comes alone, and where a row that stands there changed the newest come anew', async t => {
  step = 50;
  const [first, open52, later] = [user('One.'), says('half', { status: 'RUNNING' }), user('Three.')];
  const { read, path, talk } = of(t, [first, open52, later]);
  const start = await read();
  assert.deepEqual(plain(start.messages), [['owner', 'One.'], ['owner', 'Three.']]);
  const ask = { after: start.messages.at(-1)!.mark };
  assert.deepEqual((await read(ask)).messages, []);
  add(path, [says('Four.')]);
  const next = await read(ask);
  assert.deepEqual([plain(next.messages), next.isWhole], [[['lead', 'Four.']], undefined]);

  // The answer that was under way is written in its place, above what came after it.
  const four = { ...says('Four.'), step_index: 53 };
  put(path, [first, { ...open52, status: 'DONE', content: 'Two.' }, later, four]);
  const again = await read({ after: next.messages[0]!.mark });
  assert.deepEqual([plain(again.messages), again.isWhole], [[['owner', 'One.'], ['lead', 'Two.'], ['owner', 'Three.'], ['lead', 'Four.']], true]);
  assert.equal(talk.textOf(LEAD, again.messages[1]!.mark), 'Two.');
  assert.equal(talk.textOf(LEAD, next.messages[0]!.mark), undefined, 'a mark from before the change names nothing');
  const on = { after: again.messages.at(-1)!.mark };
  assert.deepEqual([(await read(on)).messages, (await read(on)).isWhole], [[], undefined], 'the change is told once');
});

// Holds brigade-service C220.
test('GRIM-869: a step written again stands once, and a new message at an older step takes back what stood from it on', async t => {
  step = 0;
  const [one, two, three] = [user('One.'), says('Two.'), user('Three.')];
  const { read, path } = of(t, [one, two, three, { ...two, content: 'Two, whole.' }]);
  assert.deepEqual(plain((await read()).messages), [['owner', 'One.'], ['lead', 'Two, whole.'], ['owner', 'Three.']]);
  add(path, [says('Four.'), { ...three, created_at: '2027-01-01T06:00:00Z', content: '<USER_REQUEST>Instead.</USER_REQUEST>' }, { ...says('Five.'), step_index: 3 }]);
  assert.deepEqual(plain((await read()).messages), [['owner', 'One.'], ['lead', 'Two, whole.'], ['owner', 'Instead.'], ['lead', 'Five.']]);
});

// Holds brigade-service C221.
test('GRIM-869: a path that is not the record of that chat is not taken, and the first good one stays', async t => {
  const own = home();
  const second = home();
  const others = home(OTHER_CHAT);
  for (const { path } of [own, second, others]) put(path, [says(path === own.path ? 'Mine.' : SECRET)]);
  const { talk, seen, read, noted } = open(t);
  const tail = `/brain/${LEAD}/.system_generated/logs/transcript.jsonl`;
  for (const bad of [
    `\\\\host.example\\share${tail.replaceAll('/', '\\')}`, `//host.example/share${tail}`, `\\\\?\\UNC\\host.example\\share${tail}`, tail.slice(1),
    others.path, own.whole, join(dirname(own.path), 'other.jsonl'), `${own.path}\0`, `${own.path.slice(0, 3)}${'a/'.repeat(2100)}${tail}`, 7, undefined, '',
  ]) seen(bad);
  for (const conversation of ['not-an-id', undefined, 7]) talk.seen({ conversation, transcript: own.path });
  assert.deepEqual(await read(), { messages: [], hasOlder: false, isUnplaced: true });
  seen(own.path, LEAD.toUpperCase());
  seen(second.path);
  assert.deepEqual(plain((await read({}, LEAD.toUpperCase())).messages), [['lead', 'Mine.']]);
  assert.deepEqual(noted, []);
});

// Holds brigade-service C221.
test("GRIM-869: a record in a member's worktree, a link that leads elsewhere and a folder are refused at each read", async t => {
  const own = home();
  put(own.path, [says('Mine.')]);
  const worktrees: string[] = [];
  const { seen, read, noted } = open(t, { worktrees });
  seen(own.path);
  assert.equal((await read()).messages.length, 1);
  worktrees.push(own.top);
  const refused = { messages: [], hasOlder: false, isLost: true };
  assert.deepEqual(await read(), refused);
  worktrees.length = 0;
  assert.equal((await read()).messages.length, 1);
  // A junction needs no right on Windows, where a link to a file does.
  const logs = dirname(own.path);
  const away = join(own.top, 'away');
  renameSync(logs, away);
  symlinkSync(away, logs, 'junction');
  assert.deepEqual(await read(), refused);
  assert.deepEqual(noted, ['lead chat unread', 'lead chat unread'], 'noted once each time, and with no path');
});

// Holds brigade-service C221.
test('GRIM-869: of more than 500 paths the oldest goes, and one of a live lead stays however long it was idle', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2027-01-01T06:00:00Z') });
  const own = home();
  const idle = home(OTHER_CHAT);
  for (const { path } of [own, idle]) put(path, [says('Here.')]);
  const { seen, read } = open(t, { live: [LEAD] });
  seen(own.path);
  seen(idle.path, OTHER_CHAT);
  assert.equal((await read()).messages.length, 1);
  t.mock.timers.tick(DAY + 60 * 60_000);
  for (let n = 1; n <= 499; n++) {
    const id = `0a1b2c3d-0000-4000-9000-${String(n).padStart(12, '0')}`;
    seen(own.path.replace(LEAD, id), id);
  }
  assert.equal((await read({}, OTHER_CHAT)).isUnplaced, true);
  assert.deepEqual(plain((await read()).messages), [['lead', 'Here.']]);
});

// Holds brigade-service C218.
test('GRIM-869: an Antigravity record whose rows are of no kind known here says that it cannot be read', async t => {
  const { read, path } = of(t, [{ kind: 'said', words: SECRET }, row({ type: 7, source: 'NEW', content: SECRET })]);
  assert.equal((await read()).isLost, true);
  put(path, [row({ type: 'GENERIC', content: SECRET })]);
  assert.equal((await read()).isLost, true, 'a lead has said something');
  put(path, [says('Back.')]);
  const now = await read();
  assert.deepEqual([plain(now.messages), now.isLost], [[['lead', 'Back.']], undefined]);
});

test('GRIM-869: a closed reader takes no path and holds none', async t => {
  const { talk, seen, path, read } = of(t, [says('Here.')]);
  const { mark } = (await read()).messages[0]!;
  talk.close();
  seen(path);
  assert.deepEqual([(await read()).isUnplaced, talk.textOf(LEAD, mark)], [true, undefined]);
});
