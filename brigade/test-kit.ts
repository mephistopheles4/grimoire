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
// The change that moves CI to 2.1.345 raises this limit too.
export const LIMIT_MS = 60_000

export const test = (name: string, body: ($: Engine, on: On) => unknown): void => {
  engineTest(name, { timeoutMs: LIMIT_MS }, body)
}

/** Lets what is set going take its next steps. The mod's tests have no `setImmediate`. */
const turn = async () => {
  for (let step = 0; step < 50; step++) await null
}

/** The turns in a row with nothing new after which all that was set going is worked through. The mod runs in this same process. */
const QUIET_TURNS = 20

/**
 * A clock the test moves by hand, for a world that holds an engine call open. The engine's own `mock.clock` waits a real
 * second for such a call at every `settle` and `advance`. `settle` here waits until the module asks for nothing more:
 * `seen` counts what the world was asked, and the clock counts what it was asked itself.
 */
export function handClock(on: On, seen: () => number) {
  const START = 1_700_000_000_000
  let now = START
  let asks = 0
  let waits: { at: number; done: () => void }[] = []
  on('clock.now', () => {
    asks++
    return { value: now }
  })
  for (const event of ['clock.sleep', 'clock.after', 'clock.every'] as const) {
    on(event, (_$: any, e: any, next: any) =>
      new Promise<any>((resolve, reject) => {
        asks++
        const wait = { at: now + e.ms, done: () => resolve({ value: undefined }) }
        const cancel = () => {
          waits = waits.filter(one => one !== wait)
          reject(next.signal.reason)
        }
        if (next.signal.aborted) return cancel()
        waits.push(wait)
        next.signal.addEventListener('abort', cancel, { once: true })
      }))
  }
  const settle = async () => {
    let last = -1
    for (let quiet = 0; quiet < QUIET_TURNS; quiet++) {
      await turn()
      const count = asks + seen()
      if (count !== last) quiet = 0
      last = count
    }
  }
  const advance = async (ms: number) => {
    await settle()
    const to = now + ms
    for (;;) {
      const [first] = waits.filter(({ at }) => at <= to).sort((a, b) => a.at - b.at)
      if (!first) break
      now = Math.max(now, first.at)
      waits = waits.filter(one => one !== first)
      first.done()
      await settle()
    }
    now = to
    await settle()
  }
  return { now: () => now, settle, advance }
}
