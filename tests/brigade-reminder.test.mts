// The roster reminder (issue 532), tested at its own seam: brigade/reminder.ts
// holds the rules with no engine import. The turn-level cases (a decision, a
// send, an idle subscription, a subagent) run in brigade/pane-panel.test.ts,
// driven through the engine. These are what that file does not pin.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Card } from '../brigade/types/index.d.ts';

const { REMINDER_LINE, endTurn, sendsMessage, tally } = await import('../brigade/reminder.ts');

// Holds brigade-panel C16.
test('a send after the last set_roster gets the reminder, so the order counts', () => {
  const t = { owed: false };
  tally(t, 'roster');
  tally(t, 'send');
  assert.equal(endTurn(t), REMINDER_LINE);
});

// Holds brigade-panel C16.
test('a background start after the last set_roster gets the reminder too, and set_roster clears it', () => {
  const t = { owed: false };
  tally(t, 'start');
  assert.equal(endTurn(t), REMINDER_LINE);
  tally(t, 'start');
  tally(t, 'roster');
  assert.equal(endTurn(t), undefined);
});

test('only a send that carries a message owes an update', () => {
  assert.equal(sendsMessage({ to: 'x' }), false);
  assert.equal(sendsMessage({ to: 'x', message: '' }), false);
  assert.equal(sendsMessage({ to: 'x', message: '   ' }), false);
  assert.equal(sendsMessage({ to: 'x', message: 'go on' }), true);
  assert.equal(sendsMessage({ to: 'x', message: { type: 'shutdown_request' } }), true);
  assert.equal(sendsMessage(undefined), false);
});

// --- the turn end (issue 532) ----------------------------------------------------

// Holds brigade-panel C16.
test('a turn end gives the roster note alone, and clears the tally', () => {
  const t = { owed: true };
  assert.equal(endTurn(t), REMINDER_LINE);
  assert.equal(t.owed, false);
  assert.equal(endTurn({ owed: false }), undefined);
});

// --- the level-3 note (issue 610) ---------------------------------------------------

test('610 C4: each form starts with the note prefix and holds no time, no placeholder and no line break', async () => {
  const m = await import('../brigade/reminder.ts');
  for (const form of [m.LEVEL3_COMMAND_NOTE, m.LEVEL3_PRESSED_NOTE, m.LEVEL3_ENDED_NOTE]) {
    assert.ok(form.startsWith(m.NOTE_PREFIX));
    assert.doesNotMatch(form, /\d{1,2}:\d{2}|\d{4}-\d{2}-\d{2}|UTC|\$\{/);
    assert.equal(form.includes('\n'), false);
  }
});

// Issue 625: a command 3's note is the fixed text, a line break, a fixed fence and the stored goal.
test('625 C1, C4: the command note is the fixed text, a line break, the fence and exactly the goal, with nothing after it', async () => {
  const m = await import('../brigade/reminder.ts');
  const goal = 'acme/app issue 70';
  assert.equal(m.commandNote(goal), `${m.LEVEL3_COMMAND_NOTE}\n${m.LEVEL3_GOAL_FENCE}${goal}`);
  assert.ok(m.commandNote(goal).endsWith(goal));
  assert.equal(m.LEVEL3_GOAL_FENCE.includes('\n'), false);
  assert.ok(m.LEVEL3_COMMAND_NOTE.length <= 900, 'the fixed text holds the 900 cap');
  assert.ok(m.LEVEL3_GOAL_FENCE.length <= 120, 'the fence holds its 120 cap');
});

const { readFileSync } = await import('node:fs');
const text = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('610 C4: the section and entry the notes point at are in the head-chef skill', async () => {
  const m = await import('../brigade/reminder.ts');
  const skill = text('skills/head-chef/SKILL.md');
  const notes = m.LEVEL3_COMMAND_NOTE + m.LEVEL3_PRESSED_NOTE;
  const sections = [...notes.matchAll(/"([^"]+)" section/g)].map(x => x[1]);
  const entries = [...notes.matchAll(/"([^"]+)" entry/g)].map(x => x[1]);
  assert.ok(sections.length > 0 && entries.length > 0, 'the notes name a section and an entry');
  for (const s of sections) assert.match(skill, new RegExp(`^## ${s}$`, 'm'), s);
  for (const e of entries) assert.ok(skill.includes(`**${e}.**`), e);
});

// The order of the turn's start, the cheap check and the verdict run in brigade/pane-panel.test.ts. No answer there
// makes an append fail, so this is held here.
test('610 C5: the memory of a note changes only once its row has landed, so one that did not land is tried again', async () => {
  const m = await import('../brigade/reminder.ts');
  const FORMS = [
    [{ level: 3, goal: 'acme/app issue 70' }, m.commandNote('acme/app issue 70'), true],
    [{ level: 3, goal: undefined }, m.LEVEL3_PRESSED_NOTE, true],
    [{ level: 2, goal: 'acme/app issue 70' }, m.LEVEL3_ENDED_NOTE, false],
    [{ level: 1, goal: undefined }, m.LEVEL3_ENDED_NOTE, false],
  ] satisfies [{ level: number; goal: string; } | { level: number; goal: undefined; }, string, boolean][];
  for (const [held, form, isOwed] of FORMS) {
    const did: (string | boolean)[] = [];
    let memory: boolean = !isOwed;
    const owed = { get: () => memory, set: (next: boolean) => (did.push(next), (memory = next)) };
    await assert.rejects(m.addLevelNote(held, owed, async () => { await null; throw new Error('no row'); }), /no row/);
    assert.deepEqual([did, memory], [[], !isOwed], 'the memory stays');
    await m.addLevelNote(held, owed, async text => (did.push(text), await null, did.push('landed')));
    assert.deepEqual([did, memory], [[form, 'landed', isOwed], isOwed]);
  }
  // At 1 or 2 with no ended form owed, nothing is added.
  await m.addLevelNote({ level: 2, goal: undefined }, { get: () => false, set: () => assert.fail('set') }, () => assert.fail('added'));
});

test('610 C3, 625: the note reads the level and the goal in one turn of the lock, so no press comes between them', async () => {
  const m = await import('../brigade/reminder.ts');
  const order: string[] = [];
  const read = (name: string, answer: any) => async () => (order.push(name), await null, answer);
  const locked = async <T,>(work: () => Promise<T>) => {
    order.push('lock');
    const held = await work();
    order.push('unlock');
    return held;
  };
  assert.deepEqual(await m.readLevelHeld(locked, read('level', 3), read('goal', 'acme/app issue 70')), { level: 3, goal: 'acme/app issue 70' });
  assert.deepEqual(order, ['lock', 'level', 'goal', 'unlock']);
});

// --- the waiting-member note (GRIM-76) -------------------------------------------

test('GRIM-76: one prefixed line per waiting title, the title last, and nothing for none', async () => {
  const m = await import('../brigade/reminder.ts');
  assert.equal(m.onLeadNote([]), undefined);
  const two = m.onLeadMembers([{ title: 'plan-a', waitsOnLead: true }, { title: 'x' }, { title: 'plan\nb', waitsOnLead: true }] as Card[]);
  assert.equal(m.onLeadNote(two), `${m.ON_LEAD_LINE}plan-a\n${m.ON_LEAD_LINE}plan b`);
  assert.ok(m.ON_LEAD_LINE.startsWith(m.NOTE_PREFIX));
});

test('GRIM-298: a waiting member the service runs is named by its title and member id, and a send to that id clears it', async () => {
  const m = await import('../brigade/reminder.ts');
  const id = 'ab'.repeat(16);
  const ids = new Map([['plan-a', id], ['plan-c', 'not an id']]);
  const cards = [{ title: 'plan-a', waitsOnLead: true }, { title: 'plan-c', waitsOnLead: true }] as Card[];
  const waiting = m.onLeadMembers(cards, c => ids.get(c.title));
  assert.equal(m.onLeadNote(waiting), `${m.ON_LEAD_LINE}plan-a (member ${id})\n${m.ON_LEAD_LINE}plan-c`);
  assert.deepEqual(m.stillOnLead(waiting, { member: id }).map(w => w.title), ['plan-c']);
  assert.equal(m.memberNamed('plan-a', id), `plan-a (member ${id})`);
  for (const bad of [undefined, '', 'AB'.repeat(16), 'ab'.repeat(17), 'a b']) assert.equal(m.memberNamed('plan-a', bad), 'plan-a');
});
