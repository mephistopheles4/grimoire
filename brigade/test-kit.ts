import { test as engineTest } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

// The one time limit of the mod's tests. Every brigade/*.test.ts and *.test.tsx takes `test` from here, not from the
// engine's kit, whose own limit of 5 s a busy runner passes (GRIM-459).
//
// It guards against a test that hangs. A test that fires an event first waits for the engine to load the mod afresh,
// which is processor work: a median of 0.24 to 0.42 s a test over 15 runs of the Windows job. The slowest pass there
// was 5.7 s, and the limit is about ten times that. One start alone stalled for 7.3 s. The test that waits out a hook's
// budget took 10.8 s; that budget is 10 s on Claude Code 2.1.332, which CI runs, and 40 s on 2.1.345.
export const LIMIT_MS = 60_000

export const test = (name: string, body: ($: Engine, on: On) => unknown): void => {
  engineTest(name, { timeoutMs: LIMIT_MS }, body)
}
