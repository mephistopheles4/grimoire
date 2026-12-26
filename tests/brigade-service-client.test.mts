// The mod's one client for the Brigade service (brigade/service-client.ts): what each answer of a `status` call tells
// the pane and the panel in a browser (docs/spec/brigade-panel/04-claims.md, C63).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ServiceAnswer } from '../brigade/service-client.ts';

const { askStatus } = await import('../brigade/service-client.ts');

/** The engine as the client takes it. */
type Engine = Parameters<typeof askStatus>[0];
/** An answer that is no data. */
type Failed = Extract<ServiceAnswer, { refused: string }>;
type How = { isConnected?: boolean; call: () => unknown };

/** The engine as a mod meets it: `call` is what becomes of the one call it makes. */
const engine = ({ isConnected = true, call }: How) => {
  const asked: any[] = [];
  return { asked, mcp: { connect: async () => (isConnected ? { isConnected, server: 'b' } : { isConnected }), call: async (...args: any[]) => (asked.push(args), call()) } };
};
const said = (text: string, isError = false) => () => ({ isError, content: [{ type: 'text', text }] });
const ask = (how: How) => askStatus(engine(how) as unknown as Engine, { copy: true });

// Holds brigade-panel C63.
test('C63: a service that is not there, a refusal and an answer that does not parse are three outcomes, and anything else is data', async () => {
  const given = engine({ call: said('{"said":"x"}') });
  assert.deepEqual(await askStatus(given as unknown as Engine, { copy: true }), { data: { said: 'x' }, text: '{"said":"x"}' });
  assert.deepEqual(given.asked, [['b', 'status', { engine: { copy: true } }]]);

  // No service: the call never ran.
  const gone = engine({ isConnected: false, call: said('{}') });
  const { next, ...none } = await askStatus(gone as unknown as Engine, {}) as Failed;
  assert.deepEqual([none, gone.asked], [{ failed: 'no service', refused: 'service: the brigade MCP server is not connected; the owner can look in /mcp' }, []]);
  assert.match(next!, /\/mcp/);
  assert.deepEqual(await ask({ call: said('The Brigade service did not start.', true) }), { failed: 'no service', refused: 'The Brigade service did not start' });
  const stopped = await ask({ call: () => { throw new Error('refused: not now'); } }) as Failed;
  assert.deepEqual([stopped.failed, stopped.refused], ['no service', 'Claude Code did not pass the call on to the Brigade service: refused: not now']);

  // A refusal, as a tool's error and inside an answer.
  assert.deepEqual(await ask({ call: said('Refused: no key.\nNEXT: Ask.', true) }), { failed: 'refused', refused: 'no key', next: 'Ask.' });
  assert.deepEqual(await ask({ call: said('{"refused":"no seat"}') }), { failed: 'refused', refused: 'no seat' });

  // No answer to read: the call may have run, or a service older than it answered as to any `status`.
  for (const call of [said('Connection closed', true), said('Refused: the service failed on this call, which may have run in part.', true), () => ({ content: [] })]) {
    assert.deepEqual(await ask({ call }), { failed: 'unparsed', isOlder: false });
  }
  for (const text of ['No members.', '3']) assert.deepEqual(await ask({ call: said(text) }), { failed: 'unparsed', isOlder: true });
});
