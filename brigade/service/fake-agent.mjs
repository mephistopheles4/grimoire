// An ACP agent for the tests: node fake-agent.mjs <folder>. It writes what it is
// and gets to <folder>/seen.jsonl. <folder>/plan.json, when there is one, may
// name an error for a method, text for its error output, and whether the agent
// stays when it should end. Its first turn says two paragraphs round a tool call.
// Later ones do what the message's last line says.

import { appendFileSync, existsSync, readFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const folder = process.argv[2];
const plan = existsSync(join(folder, 'plan.json')) ? JSON.parse(readFileSync(join(folder, 'plan.json'), 'utf8')) : {};
const note = value => appendFileSync(join(folder, 'seen.jsonl'), `${JSON.stringify(value)}\n`);
const write = message => writeSync(1, `${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const sessionId = 'session-1';
const update = fields => write({ method: 'session/update', params: { sessionId, update: fields } });
const say = text => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });

note({ pid: process.pid, cwd: process.cwd(), args: process.argv.slice(3), installed: existsSync('installed.txt') });
if (plan.stderr) console.error(plan.stderr);
if (plan.stays) setInterval(() => {}, 1000);

let turn;
const endTurn = () => write({ id: turn, result: { stopReason: 'end_turn' } });

const acts = {
  say: text => (say(text), endTurn()),
  hang: () => {},
  exit: code => process.exit(Number(code)),
  idleExit: () => (endTurn(), process.exit(0)),
  error: text => write({ id: turn, error: { code: -32603, message: text, data: text } }),
  ask() {
    const { call, options } = plan.ask;
    update({ sessionUpdate: 'tool_call', toolCallId: 'c1', status: 'pending', ...call });
    write({ id: 'p1', method: 'session/request_permission', params: { sessionId, toolCall: { toolCallId: 'c1' }, options } });
  },
};

createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line);
  note(message);
  const { id, method, params } = message;
  if (plan.errors?.[method]) return write({ id, error: plan.errors[method] });
  if (method === 'initialize') return write({ id, result: { protocolVersion: 1, agentCapabilities: {} } });
  if (method === 'session/new') return write({ id, result: { sessionId } });
  if (method === 'session/prompt') {
    const isFirst = turn === undefined;
    turn = id;
    if (!isFirst) {
      const [, act, rest] = /^(\w+) ?(.*)$/.exec(params.prompt[0].text.split('\n').at(-1));
      return acts[act](rest);
    }
    update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'a thought' } });
    say('Hel');
    say('lo.');
    update({ sessionUpdate: 'tool_call', toolCallId: 'c0', status: 'pending', title: 'a title', rawInput: 'an input' });
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'c0', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'an output' } }] });
    say('Ready.');
    return endTurn();
  }
  // The answer to the permission request.
  if (method === undefined && id === 'p1') acts.say(`chose ${message.result.outcome.optionId}`);
});
