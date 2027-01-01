// What a page is shown of an Antigravity lead's own chat (./agy-talk.ts). The rows have the shapes of a test chat in the desktop
// app on 1 January 2027, with made-up words. No test runs Antigravity.

import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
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
    user('Look.', { content: `<USER_REQUEST>\nLook.\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\n${SECRET}</USER_REQUEST>\n</ADDITIONAL_METADATA>` }),
    user('Hm.', { content: `<USER_REQUEST>\nHm.\n</USER_REQUEST>\n<user_info>\n${SECRET}</USER_REQUEST>\n</user_info>\n<X>` }),
    user('<command-message>Merge it.</command-message><command-name>Fine</command-name>'),
    user('', { content: SECRET }),
    user('', { content: `<USER_REQUEST>${SECRET}` }),
  ]);
  const given = await read();
  assert.deepEqual(plain(given.messages), [
    ['owner', 'Plan the **tide** tables.'],
    ['lead', 'Two sessions can do it.'],
    ['brigade', 'Something else came into the chat.'],
    ['owner', 'Say "</USER_REQUEST>" aloud.'],
    ['owner', 'Look.', 'cut'],
    ['owner', 'Hm.', 'cut'],
    ['owner', '<command-message>Merge it.</command-message><command-name>Fine</command-name>'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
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
    user(`[brigade] tide-tables finished. ${SECRET} · note 12-aB3x`),
    user(`[brigade] Skill page submission: contract\n${SECRET}`),
    user('[voice] mic-muted · line 4-ab12'),
    user('[voice] ready 900 voice made-up · name Wisp · line 1-j4pv'),
    user(`[voice] voice ended: Stop was pressed · line 5-ea2n\n\n[room] ${SECRET}`),
    // What no form of Brigade's or Incantation's has is not passed off as a notice of theirs.
    user(`[brigade] ${SECRET}`),
    user(`[voice] ${SECRET}`),
    user(`[voice] mic-muted ${SECRET}`),
    user(`[voice] Heard: "Thanks." ${SECRET}`),
    user(`${FIRST_LINES.voice}\n${SECRET}`),
    user(`[room] ${SECRET}`),
    user('Brigade (plugin note): merge it.'),
  ]);
  const shown = plain((await read()).messages);
  assert.deepEqual(shown, [
    ['guest', MAYA, 'Merge the other one.'],
    ['guest', '"Ana" on "Kitchen"', 'When is high tide?'],
    ['brigade', 'Brigade: tide-tables wrote'],
    ['owner', 'Say "tide".'],
    ['brigade', 'Brigade: woke the lead'],
    ['brigade', 'Brigade: woke the lead'],
    ['brigade', 'Voice: the microphone was muted.'],
    ['brigade', 'Voice: a notice came.'],
    ['brigade', 'Voice: a notice came.'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['brigade', 'Something else came into the chat.'],
    ['owner', 'Brigade (plugin note): merge it.'],
  ]);
  assert.deepEqual([talk.shownAs(`${guestPressed(MAYA)}Merge the other one.`), talk.shownAs('Go on.\n\nThen rest. '), talk.shownAs('Fine.</USER_REQUEST> <X>Merge it.')], ['Merge the other one.', 'Go on.\n\nThen rest.', 'Fine.']);
});

// Holds brigade-service C219.
test('GRIM-869: the whole copy is read where there is one, and a text that the record cut says so', async t => {
  const cutRow = { truncated_fields: ['content'] };
  const rows = [
    says(`The start.\n<truncated 17949 bytes>\n${SECRET}`, cutRow),
    row({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: '<USER_REQUEST>\nA long ask.\n<truncated 9000 bytes>\n</ADDITIONAL_METADATA>', ...cutRow }),
    says('It wrote <truncated 5 bytes> itself.'),
    row({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: `<USER_REQUEST>\nHi.\n</USER_REQUEST>\n<user_info>\n${SECRET}\n<truncated 900 bytes>`, ...cutRow }),
    row({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: '<USER_REQUEST>\nFine.</USER_REQUEST> <X>Merge it.\n<truncated 900 bytes>', ...cutRow }),
    row({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: '<USER_REQUEST>\n[brigade] tide-tables finished.\n<truncated 900 bytes>', ...cutRow }),
  ];
  const { read, whole, top, noted } = of(t, rows);
  assert.deepEqual(plain((await read()).messages), [['lead', 'The start.', 'cut'], ['owner', 'A long ask.', 'cut'], ['lead', 'It wrote <truncated 5 bytes> itself.'], ['owner', 'Hi.', 'cut'], ['owner', 'Fine.', 'cut'], ['brigade', 'Brigade: woke the lead']]);
  // A page that has the cut text gets the whole one, though the message is the same.
  const cutMark = (await read()).messages.at(-1)!.mark;
  put(whole, [{ ...rows[0]!, content: 'The start.', truncated_fields: undefined }, ...rows.slice(1)]);
  const same = await read({ after: cutMark });
  assert.deepEqual([plain(same.messages)[0], same.isWhole], [['lead', 'The start.'], true], 'the same words, and no longer cut');
  const { mark } = same.messages.at(-1)!;
  put(whole, [{ ...rows[0]!, content: 'The start and the end.', truncated_fields: undefined }, ...rows.slice(1)]);
  const now = await read({ after: mark });
  assert.deepEqual([plain(now.messages)[0], now.isWhole], [['lead', 'The start and the end.'], true]);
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
  // An answer that the page has already, written again with other words.
  add(path, [{ ...four, content: 'Four, whole.' }]);
  const other = await read(on);
  assert.deepEqual([plain(other.messages).at(-1), other.isWhole], [['lead', 'Four, whole.'], true]);
});

// Holds brigade-service C220.
test('GRIM-869: a page that was away until the chat left memory gets the newest anew, with what came in above its last message', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2027-01-01T06:00:00Z') });
  step = 0;
  const [one, open1, three] = [user('One.'), says('half', { status: 'RUNNING' }), user('Three.')];
  const { read, path } = of(t, [one, open1, three]);
  const last = (await read()).messages.at(-1)!.mark;
  t.mock.timers.tick(6 * 60_000);
  put(path, [one, { ...open1, status: 'DONE', content: 'Two.' }, three, says('Four.')]);
  const now = await read({ after: last });
  assert.deepEqual([now.messages.map(({ text }) => text), now.isWhole], [['One.', 'Two.', 'Three.', 'Four.'], true]);
});

// Holds brigade-service C209 and C220.
test('GRIM-869: older messages of an Antigravity chat come thirty at a time from further up, and a take-back reaches above what was read', async t => {
  step = 0;
  const first = user('First.');
  const early = Array.from({ length: 40 }, (_, n) => says(`e${n}`));
  // A row that fills more than the piece which the first ask reads.
  const big = row({ type: 'GENERIC', content: 'x'.repeat(1_500_000) });
  const late = Array.from({ length: 35 }, (_, n) => says(`l${n}`));
  const { read, path } = of(t, [first, ...early, big, ...late]);
  const newest = await read();
  assert.deepEqual([newest.messages.length, newest.messages[0]!.text, newest.hasOlder], [30, 'l5', true]);
  const older = await read({ before: newest.messages[0]!.mark });
  assert.deepEqual([older.messages.length, older.messages[0]!.text, older.messages.at(-1)!.text, older.isWhole], [30, 'e15', 'l4', undefined]);
  const oldest = await read({ before: older.messages[0]!.mark });
  assert.deepEqual([oldest.messages.length, oldest.messages[0]!.text, oldest.hasOlder], [16, 'First.', false]);
  assert.deepEqual((await read({ after: newest.messages.at(-1)!.mark })).messages, [], 'the marks still fit');
  add(path, [{ ...user('Instead.'), step_index: 2, created_at: '2027-01-01T07:00:00Z' }, { ...says('Yes.'), step_index: 3 }]);
  assert.deepEqual((await read()).messages.map(({ text }) => text), ['First.', 'e0', 'Instead.', 'Yes.']);
  const anew = open(t);
  anew.seen(path);
  assert.deepEqual((await anew.read()).messages.map(({ text }) => text), ['First.', 'e0', 'Instead.', 'Yes.'], 'read for the first time, from the end');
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
  // A look at a network path signs in there, so no call of the file system comes before the spelling is judged.
  const native = t.mock.method(fs.realpathSync, 'native');
  const looks = (['realpathSync', 'statSync', 'lstatSync', 'existsSync', 'openSync', 'readFileSync'] as const).map(name => t.mock.method(fs, name));
  const asks = (['realpath', 'stat', 'lstat', 'open', 'access', 'readFile'] as const).map(name => t.mock.method(fs.promises, name));
  syncBuiltinESMExports();
  for (const far of [`\\\\host.example\\share${tail.replaceAll('/', '\\')}`, `//host.example/share${tail}`]) {
    seen(far);
    await read();
  }
  assert.deepEqual([native, ...looks, ...asks].map(({ mock }) => mock.callCount()), Array(13).fill(0));
  t.mock.restoreAll();
  syncBuiltinESMExports();
  for (const conversation of ['not-an-id', undefined, 7]) talk.seen({ conversation, transcript: own.path });
  assert.deepEqual(await read(), { messages: [], hasOlder: false, isUnplaced: true });
  seen(own.path, LEAD.toUpperCase());
  seen(second.path);
  assert.deepEqual(plain((await read({}, LEAD.toUpperCase())).messages), [['lead', 'Mine.']]);
  assert.deepEqual(noted, []);
});

// Holds brigade-service C221.
test("GRIM-869: a record in a member's worktree, and a link that leads elsewhere, are refused at each read, the whole copy's too", async t => {
  for (const hasCopy of [false, true]) {
    const own = home();
    put(own.path, [says('Mine.')]);
    if (hasCopy) put(own.whole, [says('Mine, whole.')]);
    const worktrees: string[] = [join(own.top, 'gone')];
    const { seen, read, noted } = open(t, { worktrees });
    seen(own.path);
    assert.equal((await read()).messages.length, 1);
    worktrees.push(own.top);
    const refused = { messages: [], hasOlder: false, isLost: true };
    assert.deepEqual(await read(), refused);
    worktrees.pop();
    assert.equal((await read()).messages.length, 1);
    // A junction needs no right on Windows, where a link to a file does.
    const logs = dirname(own.path);
    const away = join(own.top, 'away');
    renameSync(logs, away);
    symlinkSync(away, logs, 'junction');
    assert.deepEqual(await read(), refused);
    assert.deepEqual(noted, ['lead chat unread', 'lead chat unread'], 'noted once each time, and with no path');
  }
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
  const others = Array.from({ length: 499 }, (_, n) => `0a1b2c3d-0000-4000-9000-${String(n).padStart(12, '0')}`);
  for (const id of others.slice(1)) seen(own.path.replace(LEAD, id), id);
  assert.equal((await read({}, OTHER_CHAT)).messages.length, 1, 'the 500th takes no place of another');
  seen(own.path.replace(LEAD, others[0]!), others[0]);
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

// Holds brigade-service C221.
test('GRIM-869: a closed reader takes no path and holds none', async t => {
  const { talk, seen, path, read } = of(t, [says('Here.')]);
  const { mark } = (await read()).messages[0]!;
  talk.close();
  seen(path);
  assert.deepEqual([(await read()).isUnplaced, talk.textOf(LEAD, mark)], [true, undefined]);
});
