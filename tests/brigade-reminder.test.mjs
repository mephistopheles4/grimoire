// The roster reminder (issue 532), tested at its own seam: brigade/reminder.ts
// holds the rules with no engine import. The turn-level cases (a decision, a
// send, an idle subscription, a subagent) run in brigade/set-roster.test.ts,
// driven through the engine. These are what that file does not pin.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { REMINDER_LINE, endTurn, sendsMessage, tally } = await import('../brigade/reminder.ts');

test('a send after the last set_roster gets the reminder, so the order counts', () => {
  const t = { owed: false };
  tally(t, 'roster');
  tally(t, 'send');
  assert.equal(endTurn(t), REMINDER_LINE);
});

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
const text = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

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

// The hook's text, as brigade/register.tsx holds it: the note is added after the late-offer work and
// before the turn goes on, and its append is awaited, so the row is stored before the turn's first request.
test('610 C6: the turn.start hook awaits the note after the late-offer work and before next(e)', () => {
  const mod = text('brigade/register.tsx');
  const hook = mod.slice(mod.indexOf("on('turn.start'"));
  const body = hook.slice(0, hook.indexOf('\n  })'));
  const late = body.indexOf('await lateTurn($)');
  const note = body.indexOf('await levelNoteTurn($)');
  const next = body.indexOf('return next(e)');
  assert.ok(late >= 0 && late < note && note < next, 'late-offer work, then the note, then next(e)');
  assert.match(body.slice(0, note), /e\.agentId === undefined/);
  assert.match(body.slice(note, next), /catch \{/);
});

test('610 C3, C5, 625: the note function reads nothing from an event, reads the stored goal once and only in the lock, and awaits each append before it clears its memory', () => {
  const mod = text('brigade/register.tsx');
  const fn = mod.slice(mod.indexOf('async function levelNoteTurn'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  assert.doesNotMatch(body, /\be\.|\.text\b/, 'nothing from an event');
  assert.equal(body.match(/\.goal/g)?.length, 1, 'the stored goal is read once');
  assert.doesNotMatch(body, /void \$\.session\.append|session\.append\([^\n]*\)\s*\.(then|catch)\(/, 'every append is awaited and its failure is not swallowed');
  const ended = body.indexOf('await $.session.append(row(LEVEL3_ENDED_NOTE))');
  const command = body.indexOf('await $.session.append(row(held.command !== undefined ? commandNote(held.command) : LEVEL3_PRESSED_NOTE))');
  assert.ok(ended >= 0 && command >= 0, 'both appends are awaited');
  assert.ok(ended < body.indexOf('levelNoted = false'), 'the memory clears only after the ended form landed');
  assert.ok(command < body.indexOf('levelNoted = true'), 'the memory is set only after a note landed');
  // The verdict is read as read_autonomy reads it; only the level read runs inside the lock, and the append runs after it returns.
  assert.ok(body.includes('rulesAllowTool(await $.tool.check({ tool: AUTONOMY_NAME, input: {} }))'));
  const lock = body.indexOf('levelTurn(');
  assert.ok(lock >= 0 && lock < command, 'the level is read in the lock before the append');
  assert.ok(body.indexOf('.goal') > lock && body.indexOf('.goal') < command, 'the goal is read in the lock, before the append');
  assert.doesNotMatch(body.slice(lock, command), /session\.append/);
});

// --- the waiting-member note (GRIM-76) -------------------------------------------

test('GRIM-76: one prefixed line per waiting title, the title last, and nothing for none', async () => {
  const m = await import('../brigade/reminder.ts');
  assert.equal(m.onLeadNote([]), undefined);
  const two = m.onLeadMembers([{ title: 'plan-a', waitsOnLead: true }, { title: 'x' }, { title: 'plan\nb', waitsOnLead: true }]);
  assert.equal(m.onLeadNote(two), `${m.ON_LEAD_LINE}plan-a\n${m.ON_LEAD_LINE}plan b`);
  assert.ok(m.ON_LEAD_LINE.startsWith(m.NOTE_PREFIX));
});

test('GRIM-298: a waiting member the service runs is named by its title and member id, and a send to that id clears it', async () => {
  const m = await import('../brigade/reminder.ts');
  const id = 'ab'.repeat(16);
  const ids = new Map([['plan-a', id], ['plan-c', 'not an id']]);
  const cards = [{ title: 'plan-a', waitsOnLead: true }, { title: 'plan-c', waitsOnLead: true }];
  const waiting = m.onLeadMembers(cards, c => ids.get(c.title));
  assert.equal(m.onLeadNote(waiting), `${m.ON_LEAD_LINE}plan-a (member ${id})\n${m.ON_LEAD_LINE}plan-c`);
  assert.deepEqual(m.stillOnLead(waiting, { member: id }).map(w => w.title), ['plan-c']);
  assert.equal(m.memberNamed('plan-a', id), `plan-a (member ${id})`);
  for (const bad of [undefined, '', 'AB'.repeat(16), 'ab'.repeat(17), 'a b']) assert.equal(m.memberNamed('plan-a', bad), 'plan-a');
});
