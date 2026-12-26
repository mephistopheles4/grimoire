// The held calls for a lead's view (./holds.ts): what is answered at once, what waits, and what ends a
// wait (docs/spec/brigade-service/04-claims.md, C61). Nothing here starts a service.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_MS, LOOK_MS, openHolds } from './holds.ts';
import type { HeldFor } from './holds.ts';

const UNCHANGED = { unchanged: true };

/** Holds over a made-up view. `ask` answers what came of it once it has, under `came`. */
function opened(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  const holds = openHolds<any>(({ refused, ...mark }) => (refused ? undefined : mark), UNCHANGED);
  const state: { now: any; looks: number } = { now: { epoch: 'e1', version: 1 }, looks: 0 };
  const look = () => {
    state.looks++;
    if (state.now instanceof Error) throw state.now;
    return state.now;
  };
  const ask = (args: { page?: unknown; epoch?: unknown; version?: unknown } = {}, { kind = 'app', owner = holds, signal = new AbortController().signal }: { kind?: HeldFor; owner?: object; signal?: AbortSignal } = {}) => {
    const call = {} as { done: Promise<unknown>; came?: unknown; problem?: Error };
    call.done = holds.ask(kind, owner, { page: 'p1', epoch: 'e1', version: 1, ...args } as Parameters<typeof holds.ask>[2], signal, look).then(came => Object.assign(call, { came }), problem => Object.assign(call, { problem }));
    return call;
  };
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 100) {
      t.mock.timers.tick(Math.min(left, 100));
      await settled();
    }
  };
  return { holds, state, ask, pass };
}
const settled = () => new Promise(done => setImmediate(done));

// Holds brigade-service C61.
test('C61: a question is answered at once unless it names what there is now, for a page that names itself', async t => {
  const { holds, state, ask } = opened(t);
  for (const args of [{ epoch: 'e0' }, { version: 2 }, { epoch: undefined, version: undefined }, { page: undefined }, { page: '' }, { page: 1 }]) {
    const call = ask(args);
    await settled();
    assert.deepEqual(call.came, state.now, JSON.stringify(args));
  }
  state.now = { refused: 'no' };
  const refused = ask();
  await settled();
  assert.deepEqual([refused.came, holds.count('app')], [{ refused: 'no' }, 0]);
});

// Holds brigade-service C61.
test('C61: a held one is answered within a second of a change, and after 20 seconds with none', async t => {
  const { holds, state, ask, pass } = opened(t);
  const first = ask();
  await pass(5_050);
  assert.deepEqual([first.came, holds.count('app')], [undefined, 1]);
  state.now = { epoch: 'e1', version: 2 };
  await pass(LOOK_MS);
  assert.ok(LOOK_MS < 1000);
  assert.deepEqual([first.came, holds.count('app')], [{ epoch: 'e1', version: 2 }, 0]);

  const second = ask({ version: 2 });
  await pass(HOLD_MS - LOOK_MS);
  assert.equal(second.came, undefined);
  await pass(LOOK_MS);
  assert.equal(HOLD_MS, 20_000);
  assert.deepEqual([second.came, holds.count('app')], [UNCHANGED, 0]);
  const { looks } = state;
  await pass(5_000);
  assert.equal(state.looks, looks, 'nobody looks once nobody waits');
});

// Holds brigade-service C61.
test('C61: a page has one held at a time, and another page or connection has its own', async t => {
  const { holds, ask } = opened(t);
  const [first, other, elsewhere] = [ask(), ask({ page: 'p2' }), ask({}, { kind: 'browser', owner: {} })];
  const next = ask();
  await settled();
  assert.deepEqual([first.came, next.came, other.came, elsewhere.came], [UNCHANGED, undefined, undefined, undefined]);
  assert.deepEqual([holds.count('app'), holds.count('browser')], [2, 1]);
  ask({ epoch: undefined });
  await settled();
  assert.deepEqual([next.came, holds.count('app')], [UNCHANGED, 1], 'one that is answered at once ends it too');
});

// Holds brigade-service C61.
test('C61: what ends a wait leaves nothing behind: its caller going, all being let go, and a look that fails', async t => {
  const { holds, state, ask, pass } = opened(t);
  const gone = new AbortController();
  const [left, kept] = [ask({}, { signal: gone.signal }), ask({ page: 'p2' })];
  gone.abort();
  await settled();
  assert.deepEqual([left.came, kept.came, holds.count('app')], [UNCHANGED, undefined, 1]);
  holds.letGo();
  await settled();
  assert.deepEqual([kept.came, holds.count('app')], [UNCHANGED, 0]);
  const failing = ask();
  state.now = new Error('damaged');
  await pass(LOOK_MS);
  assert.deepEqual([failing.problem?.message, holds.count('app')], ['damaged', 0]);
});
