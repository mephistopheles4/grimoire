// The presses on Make lead, and the bell that chats hear them by (./lead-asks.ts; GRIM-859).

import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BELL_FILE, openLeadAsks } from './lead-asks.ts';
import type { Caller } from './members.ts';
import { openOpenChats } from './open-chats.ts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '4e5f6a7b-0000-4000-8000-00000000000b';
const work = mkdtempSync(join(tmpdir(), 'gla-'));
after(() => rmSync(work, { recursive: true, force: true }));

let count = 0;
/** Chats A and B are open, each in a window of its own, and lead nothing. */
function asked(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const folder = join(work, String(count++));
  mkdirSync(folder);
  const bell = join(folder, BELL_FILE);
  // Left by a service that crashed.
  writeFileSync(bell, `${A}\n`);
  const chats = openOpenChats();
  const window = (connection: string) => ({ connection }) as Caller;
  const [one, two] = [window('1'), window('2')];
  chats.note(one, A, { canLead: true });
  chats.note(two, B, { canLead: true });
  const leading = new Set<string>();
  const errors: unknown[] = [];
  const asks = openLeadAsks({ folder, chats, isLeading: chat => leading.has(chat), failed: (...given) => errors.push(given) });
  const rung = () => {
    try {
      return readFileSync(bell, 'utf8').split('\n').filter(Boolean);
    } catch {
      return undefined;
    }
  };
  return { asks, chats, leading, errors, rung, bell, folder, one, two, window, pass: (ms: number) => t.mock.timers.tick(ms) };
}
const ASKS = { session: A, canLead: true, asks: true } as const;
const says = (state?: 'pending' | 'done' | 'failed') => ({ session: A, canLead: true, ...(state && { asked: state }) }) as const;

// Holds brigade-panel C203, brigade-panel C205.
test('GRIM-859: a press rings for one chat, whose mod is told once, and a second press gets the state there is', t => {
  const { asks, rung, one, two, bell } = asked(t);
  assert.equal(rung(), undefined, 'one left from before names nobody');
  assert.deepEqual(asks.here(one, A, ASKS), {}, 'and starts nothing');
  assert.equal(asks.press(A), 'asking');
  assert.deepEqual(rung(), [A]);
  if (process.platform !== 'win32') assert.equal(statSync(bell).mode & 0o777, 0o600);
  assert.equal(asks.press(A), 'asking');
  assert.deepEqual(asks.here(two, B, { ...ASKS, session: B }), {}, 'no other chat is told');
  assert.deepEqual(asks.here(one, A, says()), {}, 'nor one that did not hear the bell');
  assert.deepEqual(asks.here(one, A, ASKS), { lead: true });
  assert.equal(rung(), undefined);
  assert.deepEqual([asks.press(A), asks.stateOf(A)], ['taken', 'taken']);
  assert.deepEqual(asks.here(one, A, ASKS), {}, 'once');
  // The page's words of a guest go to that chat.
  asks.press(B, { args: 'as the guest pressed' });
  assert.deepEqual(asks.here(two, B, { ...ASKS, session: B }), { lead: true, args: 'as the guest pressed' });
});

// Holds brigade-panel C204.
test('GRIM-859: a chat that does not answer in 10 seconds is told no when it asks later, and can be asked again', t => {
  const { asks, rung, one, pass } = asked(t);
  asks.press(A);
  pass(9_999);
  assert.equal(asks.stateOf(A), 'asking');
  pass(1);
  assert.deepEqual([asks.stateOf(A), rung()], ['silent', undefined]);
  assert.deepEqual(asks.here(one, A, ASKS), {});
  assert.equal(asks.press(A), 'asking');
  assert.deepEqual(asks.here(one, A, ASKS), { lead: true });
  pass(60_000);
  assert.equal(asks.stateOf(A), 'taken', 'a chat at work takes as long as it needs');
});

// Holds brigade-panel C204, brigade-panel C206.
test('GRIM-859: the command ends as failed, as lost with its mod, or as done, and done with no report in 30 seconds is unseen', t => {
  const { asks, one, leading, pass, chats, window } = asked(t);
  const take = () => (asks.press(A), asks.here(one, A, ASKS));
  take();
  asks.here(one, A, says('pending'));
  assert.equal(asks.stateOf(A), 'taken');
  asks.here(one, A, says('failed'));
  assert.equal(asks.stateOf(A), 'failed');
  take();
  asks.here(one, A, says());
  assert.equal(asks.stateOf(A), 'failed', 'the mod was loaded again, and knows of no command');
  take();
  // The same chat in a second window knows nothing of the command, and has no say in it.
  const twin = window('3');
  chats.note(twin, A, { canLead: true });
  asks.here(twin, A, says());
  assert.equal(asks.stateOf(A), 'taken');
  asks.here(one, A, says('done'));
  asks.here(one, A, says());
  pass(29_999);
  assert.equal(asks.stateOf(A), 'taken');
  pass(1);
  assert.equal(asks.stateOf(A), 'unseen');
  take();
  asks.here(one, A, says('done'));
  leading.add(A);
  pass(30_000);
  assert.equal(asks.stateOf(A), undefined, 'its report came');
  // It led before its mod heard the bell.
  leading.clear();
  asks.press(A);
  leading.add(A);
  assert.deepEqual([asks.here(one, A, ASKS), asks.stateOf(A)], [{}, undefined]);
});

// Holds brigade-panel C207.
test('GRIM-859: an ask ends with its chat, and with the phone that pressed while no mod has taken it', t => {
  const { asks, rung, one, two, chats, window } = asked(t);
  const phone = new AbortController();
  asks.press(A, { signal: phone.signal });
  asks.press(B, { signal: phone.signal });
  assert.deepEqual(asks.here(one, A, ASKS), { lead: true });
  phone.abort();
  assert.deepEqual([asks.stateOf(A), asks.stateOf(B), rung()], ['taken', undefined, undefined]);
  assert.equal(asks.press(B, { signal: phone.signal }), undefined, 'a phone that is gone asks nothing');
  const second = new AbortController();
  asks.press(B, { signal: second.signal });
  asks.press(B);
  second.abort();
  assert.equal(asks.stateOf(B), 'asking', 'the computer pressed it too');
  // A clear: the window holds another chat now.
  chats.note(two, '9c8d7e6f-0000-4000-8000-00000000000c');
  assert.deepEqual([asks.stateOf(B), rung()], [undefined, undefined]);
  // The same chat stays open in a second window, which did not take the press.
  chats.note(window('3'), A, { canLead: true });
  chats.left(one.connection);
  assert.equal(asks.stateOf(A), undefined);
  chats.note(one, A, { canLead: true });
  asks.press(A);
  asks.close();
  assert.equal(rung(), undefined);
});

// Holds brigade-panel C205, brigade-panel C208.
test('GRIM-859: with a bell that can\'t be written the press is not taken, and the log gets no path', t => {
  const { asks, errors, bell } = asked(t);
  mkdirSync(`${bell}.tmp`);
  assert.equal(asks.press(A), undefined);
  assert.equal(asks.stateOf(A), undefined);
  const [[what, problem]] = errors as [string, Error & { code: string }][];
  assert.equal(what, 'lead asks');
  assert.match(problem.code, /^E[A-Z]+$/);
  assert.ok(!`${problem.message}${problem.code}`.includes(work));
});
