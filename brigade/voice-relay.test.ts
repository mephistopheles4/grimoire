import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { typedFile } from './mic-view.ts'
import { ENDED_AT_RELOAD, statusFile } from './voice-relay.ts'

// Incantation's relay and permission nudge, driven the way the session meets them: the model
// starts the listener, the listener's waits answer, and turns, tool calls and
// permission prompts go by. Runs under `claude plugin test .`. The relay's state is the module's own,
// so every test ends with its session's end and a turn's end, and the next one starts bare.

const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
const HOME = ON_WINDOWS ? 'C:\\Work\\owner' : '/work/owner'
const STATUS = statusFile(HOME)
const SAFE_PATH = ON_WINDOWS ? 'C:\\Windows\\System32' : '/usr/bin:/bin'

type World = ReturnType<typeof world>

// What the engine does beneath the plugin: just enough, with the waits, the submits and the runs
// scripted by the test and recorded.
function world(on: On) {
  const w = {
    clock: undefined as unknown as ReturnType<typeof mock.clock>,
    waits: [] as string[], // what the next waits print, in order
    wake: undefined as undefined | (() => void),
    spawns: [] as string[][],
    runs: [] as string[][],
    stdins: [] as unknown[], // what each run was given to read, beside `runs`
    gate: undefined as undefined | Promise<void>, // a tool call beneath the plugin waits for this
    submits: [] as { text: string; asUser?: boolean }[],
    refuse: 0, // refuse this many submits
    writes: [] as string[],
    statusAge: undefined as number | undefined, // the status file's age in ms; undefined = none
    result: { result: { stdout: 'ok' } } as object, // what the engine answers a tool call beneath the plugin
    permission: {} as object, // what the engine answers a permission request beneath the plugin
    sid: 'a1b2c3d4-0000-4000-8000-000000000000',
    load: 0, // a reload ends the waits of the loads before it
  }
  w.clock = mock.clock(on)
  on('session.id', () => ({ value: w.sid }) as any)
  on('session.start', (_$, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_$, e: any) => ({
    value: e.name === 'USERPROFILE' || e.name === 'HOME' ? HOME : e.name === 'PATH' ? SAFE_PATH : e.name === 'OS' && ON_WINDOWS ? 'Windows_NT' : undefined,
  }))
  on('fs.stat', (_$, e: any) => {
    if (e.path !== STATUS || w.statusAge === undefined) return { deny: 'ENOENT: no such file or directory' }
    return { value: { kind: 'file', size: 9, mtimeMs: w.clock.now() - w.statusAge, isLink: false } } as any
  })
  on('fs.write', (_$, e: any) => {
    w.writes.push(String(e.path))
    return { value: undefined }
  })
  on('process.spawn', async function* (_$, e: any) {
    w.spawns.push([...e.argv])
    const load = w.load
    while (w.waits.length === 0 && load === w.load) await new Promise<void>(res => (w.wake = res))
    if (load !== w.load) return { value: { code: 1, signal: null } } as any
    yield { stream: 'stdout', text: w.waits.shift() as string }
    return { value: { code: 0, signal: null } } as any
  })
  on('process.run', (_$, e: any) => {
    w.runs.push([...e.argv])
    w.stdins.push(e.init?.stdin)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false } } as any
  })
  on('prompt.submit', (_$, e: any) => {
    w.submits.push({ text: e.text, asUser: e.origin?.asUser })
    if (w.refuse > 0) {
      w.refuse--
      return { drop: 'busy' } as any
    }
    return { text: e.text }
  })
  on('tool.call', async () => {
    const result = w.result as any
    await w.gate
    if (result instanceof Error) throw result
    return result
  })
  on('classic.PermissionRequest', () => w.permission as any)
  on('session.end', () => ({ sessionId: 'a1b2c3d4-0000-4000-8000-000000000000' }))
  on('turn.start', (_$, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('turn.abort', () => undefined as any)
  return w
}

// The mod's folder, which is the plugin's root to its hooks: this file's own folder's parent.
const ROOT = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '').replace(/\/$/, '')
const root = (_$: any): string => ROOT
const startCommand = ($: any) => (ON_WINDOWS ? `node "${root($)}\\skills\\incantation\\scripts\\listen.mjs" start` : `node ${root($)}/skills/incantation/scripts/listen.mjs start`)
const stopCommand = ($: any) => startCommand($).replace(/ start$/, ' stop')
const turnStart = ($: any, extra: object = {}) => $.turn.start({ text: '', turnId: 't1', ...extra } as any)
const turnEnd = ($: any, extra: object = {}) => $.turn.complete({ turnId: 't1', reason: 'answer', answer: '', durationMs: 1, isAborted: false, ...extra } as any)
const shell = ($: any, command: string, extra: object = {}) => $.tool.call({ tool: 'Bash', command, ...extra } as any)
// A call a hook refused: the errored result a session's hooks see, or the deny itself.
// A short real-time wait for the relay's own async steps to settle (the mocked clock is for timers).
const tick = () => new Promise<void>(res => setTimeout(res, 40))
const refused = (r: any): boolean => r?.isError === true || typeof r?.deny === 'string'
const wait = (w: World, out: string) => {
  w.waits.push(out)
  w.wake?.()
}
// A turn, the listener's start in it, and the turn's end: the session is bound.
async function bind($: any, w: World, tool = 'Bash') {
  await turnStart($)
  const started = await shell($, startCommand($), { tool })
  expect(refused(started)).toBe(false)
  await turnEnd($)
  await tick()
  return started
}
// What a reload is to the module: the wait it held is killed, and session.start is raised again, where
// the module starts bare. The session's plugin state stays, as the engine keeps it.
async function reload($: any, w: World) {
  w.load++
  w.wake?.()
  await $.session.start({ cwd: HOME, surface: null, isInteractive: false })
  await tick()
}
async function finish($: any, w: World) {
  await $.session.end({ reason: 'other' } as any)
  await turnEnd($)
  await tick()
  w.waits.length = 0
}

describe('voice relay', () => {
  test('an unbound session spawns nothing and holds no wait: turns, tool calls and a stop go by', async ($, on) => {
    const w = world(on)
    await turnStart($)
    expect(refused(await shell($, 'ls'))).toBe(false)
    expect(refused(await shell($, stopCommand($)))).toBe(false)
    await turnEnd($)
    await w.clock.advance(5000)
    expect(w.spawns).toEqual([])
    expect(w.submits).toEqual([])
    await finish($, w)
  })

  test('a main-thread start with no typed command before it is not refused, and the relay holds one wait through node by name', async ($, on) => {
    const w = world(on)
    for (const tool of ['Bash', 'PowerShell']) {
      w.spawns.length = 0
      await bind($, w, tool)
      expect(w.spawns.length).toBe(1)
      expect(w.spawns[0][0]).toBe('node')
      expect(w.spawns[0][2]).toBe('wait')
      expect(w.spawns[0][1].replace(/\\/g, '/')).toMatch(/\/skills\/incantation\/scripts\/listen\.mjs$/)
      await finish($, w)
    }
  })

  test('a command that only prints the start, and a start that comes back refused or failed, bind nothing', async ($, on) => {
    const w = world(on)
    await turnStart($)
    await shell($, `echo ${startCommand($)}`)
    await tick()
    expect(w.spawns).toEqual([])
    for (const result of [{ result: 'declined', text: 'declined', isError: true }, { deny: 'no' }]) {
      w.result = result
      expect(refused(await shell($, startCommand($)))).toBe(true)
      await tick()
      expect(w.spawns).toEqual([])
    }
    await turnEnd($)
    await finish($, w)
  })

  test('in a bound session the person\'s own message marks run/typed, and a plugin\'s, another session\'s, a task\'s and a hidden one do not', async ($, on) => {
    const w = world(on)
    const send = (origin: object, more: object = {}) => $.prompt.submit({ text: 'hello', wait: false, origin, ...more } as any)
    await send({ kind: 'composer' })
    expect(w.writes).toEqual([])
    await bind($, w)
    for (const origin of [{ kind: 'plugin', name: 'grimoire', asUser: true }, { kind: 'peer' }, { kind: 'peer-send-message' }, { kind: 'task-notification' }]) await send(origin)
    await send({ kind: 'composer' }, { isMeta: true })
    expect(w.writes).toEqual([])
    for (const kind of ['composer', 'bridge', 'sdk']) await send({ kind })
    expect(w.writes).toEqual([typedFile(HOME), typedFile(HOME), typedFile(HOME)])
    await finish($, w)
  })

  test('a subagent never binds, and its tool results carry no heard text', async ($, on) => {
    const w = world(on)
    await turnStart($)
    expect(refused(await shell($, startCommand($), { agentId: 'a1' }))).toBe(false)
    await tick()
    expect(w.spawns).toEqual([])
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "hello"\nplays 0\n')
    await tick()
    const sub: any = await shell($, 'ls', { agentId: 'a1' })
    expect(sub.context).toBeUndefined()
    await turnEnd($, { agentId: 'a1' })
    await turnEnd($)
    await finish($, w)
  })

  test('another listener alive (a status file touched in the last 10 s) means no binding', async ($, on) => {
    const w = world(on)
    w.statusAge = 3000
    await turnStart($)
    expect(refused(await shell($, startCommand($)))).toBe(false)
    await turnEnd($)
    await tick()
    expect(w.spawns).toEqual([])
    await finish($, w)
  })

  test('between turns a heard turn goes as a prompt in the person\'s role, labelled, timing left out, plays kept', async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'Heard (after reply): "go ahead"\ntiming: wait 2500 stt 300\nplays 1\n')
    await tick()
    expect(w.submits).toEqual([{ text: '[voice] Heard (after reply): "go ahead" · plays 1', asUser: true }])
    await finish($, w)
  })

  test('deliveries that pile up while a submit waits go together, in order, joined by | then:', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "a"\nplays 0\n')
    await tick()
    wait(w, 'Heard: "b"\nplays 0\n')
    await tick()
    expect(w.submits).toEqual([])
    await turnEnd($)
    await tick()
    expect(w.submits).toEqual([{ text: '[voice] Heard: "a" · plays 0 | then: Heard: "b" · plays 0', asUser: true }])
    await finish($, w)
  })

  test('while a turn runs a heard turn rides the next tool result as context, ending (heard while you worked); the rest goes at the turn\'s end', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "wait"\nplays 0\n')
    await tick()
    expect(w.submits).toEqual([])
    const r: any = await shell($, 'ls')
    expect(r.context).toEqual(['[voice] Heard: "wait" · plays 0 (heard while you worked)'])
    // Heard after that tool step: it waits for the turn's end, and goes as a prompt.
    wait(w, 'Heard: "and then"\nplays 0\n')
    await tick()
    expect(w.submits).toEqual([])
    await turnEnd($)
    await tick()
    expect(w.submits).toEqual([{ text: '[voice] Heard: "and then" · plays 0', asUser: true }])
    await finish($, w)
  })

  // A Windows tail: median 1.87 s, slowest pass 4.49 s on Windows CI against the engine's 5 s default (PACT-228, the 30 days to
  // 2026-12-07). 45 s keeps about 10x that, so this bounds a hang and not the test's speed (GRIM-301).
  test('a refused submit is tried again every second, in order; after 20 tries the batch is dropped and the next delivery says how many', { timeoutMs: 45_000 }, async ($, on) => {
    const w = world(on)
    await bind($, w)
    w.refuse = 100
    wait(w, 'Heard: "one"\nplays 0\n')
    await tick()
    await w.clock.advance(25_000)
    expect(w.submits.length).toBe(20)
    expect(w.submits.every(s => s.text === '[voice] Heard: "one" · plays 0')).toBe(true)
    w.refuse = 0
    wait(w, 'Heard: "two"\nplays 0\n')
    await tick()
    expect(w.submits.at(-1)?.text).toBe('[voice] dropped 1 | then: Heard: "two" · plays 0')
    await finish($, w)
  })

  test('the relay writes no file: no heard text is kept anywhere', async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'Heard: "a private thing"\nplays 0\n')
    await tick()
    await turnStart($)
    wait(w, 'Heard: "another"\nplays 0\n')
    await tick()
    await shell($, 'ls')
    await turnEnd($)
    await tick()
    expect(w.writes).toEqual([])
    await finish($, w)
  })

  test('stopped, and a listener error other than waiting or ended, end the binding after the notice goes out', async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'stopped\n')
    await tick()
    expect(w.submits).toEqual([{ text: '[voice] stopped', asUser: true }])
    const before = w.spawns.length
    await w.clock.advance(5000)
    expect(w.spawns.length).toBe(before)
    await finish($, w)
  })

  // Its work is fixed, not a tail (median 3.51 s): slowest pass 3.98 s on Windows CI against the engine's 5 s default (PACT-228, the 30 days to
  // 2026-12-07). 40 s keeps about 10x that, so this bounds a hang and not the test's speed (GRIM-301).
  test('a listener that is not up yet (listener error ended) is waited for; waiting three times in a row ends the binding', { timeoutMs: 40_000 }, async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'listener error ended\n')
    await w.clock.advance(2100)
    expect(w.submits).toEqual([])
    expect(w.spawns.length).toBeGreaterThan(1)
    for (let i = 0; i < 3; i++) {
      wait(w, 'listener error waiting\n')
      await w.clock.advance(31_000)
    }
    const before = w.spawns.length
    await w.clock.advance(60_000)
    expect(w.spawns.length).toBe(before)
    await finish($, w)
  })
})

describe('GRIM-181: a reload', () => {
  test('claims 1 and 2: the same chat holds the wait again with nothing typed, and gets what was said meanwhile', async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'ready 42 voice everly\n')
    await tick()
    for (const said of ['after one', 'after two']) {
      w.submits.length = w.spawns.length = 0
      await reload($, w)
      expect(w.spawns.map(argv => argv[2])).toEqual(['wait'])
      expect(w.submits).toEqual([]) // no greeting
      wait(w, `Heard: "${said}"\nplays 0\n`)
      await tick()
      expect(w.submits).toEqual([{ text: `[voice] Heard: "${said}" · plays 0`, asUser: true }])
    }
    await finish($, w)
  })

  test('claim 4: voice that was never on, was stopped, or ended with its session stays off', async ($, on) => {
    const w = world(on)
    await reload($, w)
    expect(w.spawns).toEqual([])
    await bind($, w)
    wait(w, 'stopped\n')
    await tick()
    w.spawns.length = 0
    await reload($, w)
    expect(w.spawns).toEqual([])
    await bind($, w)
    await finish($, w)
    w.spawns.length = 0
    await reload($, w)
    expect([w.spawns, w.runs]).toEqual([[], []])
    await finish($, w)
  })

  test('claim 5: a chat with another id never takes the listener', async ($, on) => {
    const w = world(on)
    await bind($, w)
    w.sid = 'a1b2c3d4-0000-4000-8000-111111111111'
    w.spawns.length = 0
    await reload($, w)
    expect(w.spawns).toEqual([])
    await finish($, w)
  })

  test('claim 6: a listener that ended meanwhile is told of once, and one that is still starting is waited for', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await reload($, w)
    wait(w, 'listener error ended\n')
    await tick()
    expect(w.submits).toEqual([]) // within the start's grace
    await w.clock.advance(100_000)
    await reload($, w)
    wait(w, 'listener error ended\n')
    await tick()
    expect(w.submits).toEqual([{ text: ENDED_AT_RELOAD, asUser: true }])
    w.spawns.length = 0
    await w.clock.advance(60_000)
    await reload($, w)
    expect(w.spawns).toEqual([])
    expect(w.submits.length).toBe(1)
    await finish($, w)
  })

  test('claim 7: the permission nudge and the progress line work again', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await reload($, w)
    await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as any)
    await tick()
    expect(w.runs.length).toBe(1)
    await turnStart($)
    await shell($, 'npm test', { description: 'Run the tests' })
    wait(w, 'progress-due\n')
    await tick()
    await w.clock.advance(10_500)
    await tick()
    expect(w.runs[1].slice(2)).toEqual(['progress', 'last'])
    expect(w.stdins[1]).toBe('run the tests')
    await turnEnd($)
    await finish($, w)
  })
})

describe('permission nudge and progress', () => {
  test('a permission prompt in a bound session runs nudge.mjs, not awaited, and passes the event on unchanged', async ($, on) => {
    const w = world(on)
    w.permission = { hookSpecificOutput: { decision: { behavior: 'allow' } } }
    await bind($, w)
    const answer = await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as any)
    expect(answer).toEqual({ hookSpecificOutput: { decision: { behavior: 'allow' } } })
    await tick()
    expect(w.runs.length).toBe(1)
    expect(w.runs[0][0]).toBe('node')
    expect(w.runs[0][1].replace(/\\/g, '/')).toMatch(/\/skills\/incantation\/scripts\/nudge\.mjs$/)
    expect(w.runs[0].length).toBe(2)
    await finish($, w)
  })

  test('with no binding a permission prompt runs nothing', async ($, on) => {
    const w = world(on)
    await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as any)
    await tick()
    expect(w.runs).toEqual([])
    await finish($, w)
  })

  test('a progress-due held 10 s with no tool call runs nudge.mjs progress once and is dropped', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'progress-due\n')
    await tick()
    await w.clock.advance(10_500)
    expect(w.runs.length).toBe(1)
    expect(w.runs[0][2]).toBe('progress')
    // It is gone: the next tool call carries nothing.
    const r: any = await shell($, 'ls')
    expect(r.context).toBeUndefined()
    await turnEnd($)
    await tick()
    expect(w.submits).toEqual([])
    await finish($, w)
  })

  // One beat that no tool call carried: what the mod ran for it, after `progress`, and gave it to read.
  async function beat(w: World) {
    w.runs.length = w.stdins.length = 0
    wait(w, 'progress-due\n')
    await tick()
    await w.clock.advance(10_500)
    await tick()
    expect(w.runs.length).toBe(1)
    expect(w.runs[0][2]).toBe('progress')
    return [...w.runs[0].slice(3), w.stdins[0]]
  }
  const call = ($: any, tool: string, extra: object = {}) => $.tool.call({ tool, ...extra } as any)

  test('claims 1 and 2: the step is the running call\'s description, then the last one\'s, given as input and never as an argument', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    let open = () => {}
    w.gate = new Promise<void>(res => (open = res))
    const running = shell($, 'npm test', { description: 'Run the whole test suite.' })
    await tick()
    expect(await beat(w)).toEqual(['now', 'run the whole test suite'])
    // A call beside it takes the step, and the first one's end does not touch it while it still runs.
    let openRead = () => {}
    w.gate = new Promise<void>(res => (openRead = res))
    const reading = call($, 'Read', { file_path: '/x/secret.txt' })
    await tick()
    open()
    await running
    expect(await beat(w)).toEqual(['now', 'read some files'])
    openRead()
    await reading
    w.gate = undefined
    await call($, 'Agent', { description: 'Look for the cause', prompt: 'p' })
    expect(await beat(w)).toEqual(['last', 'look for the cause'])
    await turnEnd($)
    await finish($, w)
  })

  // Its work is fixed, not a tail (median about 3.6 s): slowest pass 3.85 s on Windows CI against the engine's 5 s default (PACT-228, the 30 days to
  // 2026-12-07). 40 s keeps about 10x that, so this bounds a hang and not the test's speed (GRIM-301).
  test('claims 3 and 4: the fixed line with no call and after a tool with no words; fixed words for a description the filter stops', { timeoutMs: 40_000 }, async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    expect(await beat(w)).toEqual([undefined])
    await shell($, 'x', { description: 'Read /etc/passwd for Maria' })
    expect(await beat(w)).toEqual(['last', 'run a command'])
    await call($, 'TaskList', { description: 'List the tasks' })
    expect(await beat(w)).toEqual([undefined])
    await turnEnd($)
    await finish($, w)
  })

  // Its work is fixed, not a tail (median about 3.6 s): slowest pass 3.85 s on Windows CI against the engine's 5 s default (PACT-228, the 30 days to
  // 2026-12-07). 40 s keeps about 10x that, so this bounds a hang and not the test's speed (GRIM-301).
  test('claim 3: the fixed line after a call that was denied, came back as an error or threw', { timeoutMs: 40_000 }, async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    for (const result of [{ deny: 'no' }, { result: 'declined', text: 'declined', isError: true }, new Error('broke')]) {
      w.result = result
      await shell($, 'rm x', { description: 'Remove the old build' }).catch(() => undefined)
      expect(await beat(w)).toEqual([undefined])
    }
    await turnEnd($)
    await finish($, w)
  })

  // Its work is fixed, not a tail (median about 3.6 s): slowest pass 3.85 s on Windows CI against the engine's 5 s default (PACT-228, the 30 days to
  // 2026-12-07). 40 s keeps about 10x that, so this bounds a hang and not the test's speed (GRIM-301).
  test('claim 5: Incantation\'s own calls and a subagent\'s never become the step, and no step outlives its turn or its binding', { timeoutMs: 40_000 }, async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    await call($, 'Write', { file_path: '/x/notes.md' })
    const script = startCommand($).replace(/ start$/, ' working')
    for (const tool of ['Bash', 'PowerShell']) await shell($, script, { tool, description: 'Say the status word' })
    await call($, 'Write', { file_path: `${HOME}${ON_WINDOWS ? '\\' : '/'}.grimoire/incantation/observe/say-0a1b2c3d.txt` })
    await shell($, 'ls', { agentId: 'a1', description: 'List the folder' })
    expect(await beat(w)).toEqual(['last', 'change a file'])
    await turnEnd($)
    await turnStart($)
    expect(await beat(w)).toEqual([undefined])
    await shell($, 'npm test', { description: 'Run the tests' })
    await $.session.end({ reason: 'other' } as any)
    w.waits.length = 0
    await shell($, startCommand($))
    await tick()
    expect(await beat(w)).toEqual([undefined])
    await turnEnd($)
    await finish($, w)
  })

  test('a progress-due that a tool call carries rides as context, and the mod speaks nothing', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'progress-due\n')
    await tick()
    const r: any = await shell($, 'ls')
    expect(r.context).toEqual(['[voice] progress-due (heard while you worked)'])
    await w.clock.advance(11_000)
    expect(w.runs).toEqual([])
    await turnEnd($)
    await finish($, w)
  })

  test('a progress-due with no turn running is dropped, not sent', async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'progress-due\n')
    await tick()
    await w.clock.advance(11_000)
    expect(w.submits).toEqual([])
    expect(w.runs).toEqual([])
    await finish($, w)
  })
})
