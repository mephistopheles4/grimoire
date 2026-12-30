#!/usr/bin/env node
// Checks what Make lead on the Brigade page rests on, against the Claude Code on this machine.
//
//   node scripts/make-lead-check.mts
//
// Make lead has a chat's own mod run /head-chef from its timer (GRIM-859). Anthropic's types say that such a command is
// queued until the chat is idle, and nothing about whether a plugin hears its own command, or whether a command in its arguments runs. This
// script starts a real `claude` with this checkout and a throwaway probe plugin, whose timer plays the mod's part, and holds
// each fact below. Run it after an update of Claude Code, and after a change to how the mod runs the command.
//
// It costs nothing, needs no sign-in and touches no running service: lib/real-claude.mts says how. Grimoire's own beat starts
// with its band, which a session with no screen never draws, so that beat is not covered. Neither are Remote Control and a
// session in a terminal window.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { until } from '../brigade/service/wait.mts';
import { askFor, CONTROL, CONTROL_FILE, seenOf, writeLeadProbe, type Seen } from './lib/lead-probe.mts';
import { callsOf, PROBE_PREFIX, release } from './lib/page-probe.mts';
import { checkFacts, type Bench, type Fact } from './lib/real-claude.mts';

const HEAD_CHEF = 'grimoire:head-chef';
/** What grimoire's own hook adds to the skill's text once this session leads (brigade/mod/seat.ts). */
const LEADS = '`set_roster` is ready';
const LINE = 'Get the open pull requests ready';

/** Has the probe's timer run a command, and gives what its mod saw of it once the call has settled. */
async function ran({ probe }: Bench, command: string, args: string): Promise<Seen[]> {
  const from = seenOf(probe).length;
  askFor(probe, { command, args });
  const isOver = () => seenOf(probe).slice(from).some(one => one.at === 'settled' || one.at === 'rejected');
  await until(isOver, `the engine settles /${command}`);
  const seen = seenOf(probe).slice(from);
  assert.equal(seen.find(one => one.at === 'rejected')?.text, undefined, `/${command} was rejected`);
  return seen;
}

const facts: Fact[] = [
  {
    fact: "in a session with no turn yet, a plugin's timer runs head-chef with arguments, the plugin's own skill.prompt hook hears it, and the session leads",
    async run(bench) {
      assert.equal(bench.model.requests.length, 0, 'the session had no turn yet');
      const seen = await ran(bench, HEAD_CHEF, LINE);
      assert.ok(seen.some(one => one.at === 'skill' && one.name === HEAD_CHEF && one.text?.includes(LINE)), "the plugin's own skill.prompt hook hears it, with its arguments");
      await until(() => bench.model.requests.length > 0, 'the chat takes its turn');
      const request = bench.model.requests[0]!;
      const sent = JSON.stringify(request.messages);
      assert.ok(sent.includes(LINE), 'the model gets the line');
      assert.ok(sent.includes(LEADS), "grimoire's own hook made the session a lead");
      assert.ok(request.tools!.some(tool => tool.name === 'mcp__grimoire__set_roster'), "the model is offered the lead's tools");
    },
  },
  {
    // So where a managed default skips the skill's hook, the mod itself has to look whether its own call made the chat a lead (brigade/mod/lead-ask.ts).
    fact: "a plugin's own command.run hook does not hear its own call, and hears the same command typed",
    async run({ session, probe }) {
      const heard = () => seenOf(probe).filter(one => one.at === 'command' && one.name === HEAD_CHEF);
      assert.deepEqual(heard(), [], "nothing of the call before, the plugin's own");
      await session.say(`/${HEAD_CHEF} typed`);
      await until(() => heard().length > 0, 'the hook hears the typed command');
      assert.deepEqual(heard().map(({ args }) => args), ['typed']);
    },
  },
  {
    // The answer to a plugin's own call has no `ref`, as a typed command's has. Its empty text is what the mod goes by instead.
    fact: "Claude Code answers a plugin's own call with no text, and another plugin's hook that answers in its place gives its text",
    async run(bench) {
      const answerTo = async (command: string, args: string) => JSON.parse((await ran(bench, command, args)).find(one => one.at === 'settled')!.text!);
      assert.deepEqual(await answerTo(HEAD_CHEF, 'once more'), {});
      // Grimoire's own hook answers this one, and starts nothing.
      const { text } = await answerTo('brigade', 'no such words');
      assert.ok(typeof text === 'string' && text !== '', 'the hook gives its words');
    },
  },
  {
    fact: 'pressed in the middle of a turn, the command runs once that turn has ended, and not before',
    async run(bench) {
      const { session, model, probe } = bench;
      await session.setMode('bypassPermissions');
      const holds = callsOf(probe).length;
      model.replies.push({ tool: `${PROBE_PREFIX}hold`, input: { by: 'model' } }, { text: 'the held turn is over' });
      const turn = session.say('Hold.');
      // Awaited below. Without this, a program that ends meanwhile would end this script before it cleans up.
      turn.catch(() => {});
      await until(() => callsOf(probe).length > holds, 'the turn holds');
      const from = seenOf(probe).length;
      askFor(probe, { command: HEAD_CHEF, args: 'in the middle' });
      const heard = () => seenOf(probe).slice(from).filter(one => one.at !== 'asked');
      try {
        await until(() => seenOf(probe).slice(from).some(one => one.at === 'asked'), "the plugin's timer has asked");
        // A page's calls pass through the same engine while the turn holds: a command that did not wait would be heard among them.
        for (let i = 0; i < 20; i++) await session.callAsPage(`${PROBE_PREFIX}press`, { by: 'page' });
        assert.deepEqual(heard(), [], 'nothing of the command ran during the turn');
      } finally {
        release(probe);
        await turn;
      }
      await until(() => heard().some(one => one.at === 'settled' || one.at === 'rejected'), 'the engine settles the command');
      assert.ok(heard().some(one => one.at === 'skill'), 'the skill ran');
      const words = (n: number) => JSON.stringify(model.requests[n]!.messages);
      const first = model.requests.findIndex((_, n) => words(n).includes('in the middle'));
      assert.ok(first > 0 && words(first).includes('the held turn is over'), 'its turn came after the held one');
    },
  },
  {
    fact: "a shell command in the arguments does not run, and the same command in a skill's own text does",
    async run(bench) {
      const { session, work } = bench;
      await session.setMode('bypassPermissions');
      const seen = await ran(bench, HEAD_CHEF, 'Look at !`echo ran > argument-ran` first');
      assert.ok(seen.some(one => one.text?.includes('echo ran > argument-ran')), "the command reached the skill's text as words");
      // The control ends after it, so a file from the arguments would be there by now.
      await ran(bench, CONTROL, '');
      assert.ok(existsSync(join(work, CONTROL_FILE)), "the control's command left its file, so this fact can fail");
      assert.ok(!existsSync(join(work, 'argument-ran')), "the arguments' command left no file");
    },
  },
];

await checkFacts({ name: 'make-lead-check', facts, writeProbe: writeLeadProbe });
