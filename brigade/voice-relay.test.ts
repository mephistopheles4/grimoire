import { describe, expect } from 'claude-code/testing'
import type { On } from 'claude-code'

import { test } from './test-kit.ts'
import { handClock } from './test-kit.ts'
import { typedFile } from './mic-view.ts'
import { ENDED_AT_RELOAD, PASS_HELD, PASS_LOST, SAY_HELD, statusFile } from './voice-relay.ts'

// Incantation's relay and permission nudge, driven the way the session meets them: the model
// starts the listener, the listener's waits answer, and turns, tool calls and
// permission prompts go by. Runs under `claude plugin test .`. The relay's state is the module's own,
// so every test ends with its session's end and a turn's end, and the next one starts bare.

const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
const HOME = ON_WINDOWS ? 'C:\\Work\\owner' : '/work/owner'
const STATUS = statusFile(HOME)
// GRIM-631: off Windows, an ordinary PATH with a relative entry and a trailing colon. Voice works with it.
const OWN_PATH = ON_WINDOWS ? 'C:\\Windows\\System32' : '/usr/bin:./node_modules/.bin:'

type World = ReturnType<typeof world>

// What the engine does beneath the plugin: just enough, with the waits, the submits and the runs
// scripted by the test and recorded.
function world(on: On) {
  const w = {
    clock: undefined as unknown as ReturnType<typeof handClock>,
    waits: [] as string[], // what the next waits print, in order
    wake: undefined as undefined | (() => void),
    spawns: [] as string[][],
    runs: [] as string[][],
    stdins: [] as unknown[], // what each run was given to read, beside `runs`
    spoken: 'speaking\n', // what the listener answers a progress line
    works: 'working\n', // what it answers `work-on`
    gate: undefined as undefined | Promise<void>, // a tool call beneath the plugin waits for this
    submits: [] as { text: string; asUser?: boolean }[],
    refuse: 0, // refuse this many submits
    writes: [] as string[],
    statusAge: undefined as number | undefined, // the status file's age in ms; undefined = none
    result: { result: { stdout: 'ok' } } as object, // what the engine answers a tool call beneath the plugin
    permission: {} as object, // what the engine answers a permission request beneath the plugin
    sid: 'a1b2c3d4-0000-4000-8000-000000000000',
    load: 0, // a reload ends the waits of the loads before it
    calls: 0, // tool calls that ran beneath the plugin
  }
  // The listener's wait is held open in most of these tests.
  w.clock = handClock(on, () => w.spawns.length + w.runs.length + w.submits.length + w.writes.length - w.waits.length)
  on('session.id', () => ({ value: w.sid }) as any)
  on('session.start', (_$, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_$, e: any) => ({
    value: e.name === 'USERPROFILE' || e.name === 'HOME' ? HOME : e.name === 'PATH' ? OWN_PATH : e.name === 'OS' && ON_WINDOWS ? 'Windows_NT' : undefined,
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
    return { value: { exitCode: 0, stdout: e.argv[2] === 'progress' ? w.spoken : e.argv[2] === 'work-on' ? w.works : '', stderr: '', isStdoutTruncated: false } } as any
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
    w.calls++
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
  // The model's side of a step: one stop, as the engine streams it.
  on('turn.step', async function* (_$: any, e: any) {
    yield { kind: 'stop', stopReason: 'tool_use', usage: null } as any
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'tool_use', usage: null } as any
  })
  w.calls = 0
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
  await w.clock.settle()
  return started
}
// What a reload is to the module: the wait it held is killed, and session.start is raised again, where
// the module starts bare. The session's plugin state stays, as the engine keeps it.
async function reload($: any, w: World) {
  w.load++
  w.wake?.()
  await $.session.start({ cwd: HOME, surface: null, isInteractive: false })
  await w.clock.settle()
}
// A turn that began with heard words.
async function heardTurn($: any, w: World, words = 'go on') {
  wait(w, `Heard: "${words}"\nplays 0\n`)
  await w.clock.settle()
  await turnStart($)
}
const PLAIN = "I'm still working on it."
const line = (text: string, plain = PLAIN) => ({ text, plain })
// One progress check: the lines the mod gave the listener for it.
async function due(w: World) {
  w.runs.length = w.stdins.length = 0
  wait(w, 'progress-due\n')
  await w.clock.settle()
  return w.stdins.filter((_, i) => w.runs[i][2] === 'progress').map(given => JSON.parse(String(given)))
}
const workOns = (w: World) => w.runs.filter(argv => argv[2] === 'work-on').length
async function finish($: any, w: World) {
  await $.session.end({ reason: 'other' } as any)
  await turnEnd($)
  await w.clock.settle()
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

  // Holds incantation C47.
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
    await w.clock.settle()
    expect(w.spawns).toEqual([])
    for (const result of [{ result: 'declined', text: 'declined', isError: true }, { deny: 'no' }]) {
      w.result = result
      expect(refused(await shell($, startCommand($)))).toBe(true)
      await w.clock.settle()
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

  // Holds incantation C11.
  test('a subagent never binds, and its tool results carry no heard text', async ($, on) => {
    const w = world(on)
    await turnStart($)
    expect(refused(await shell($, startCommand($), { agentId: 'a1' }))).toBe(false)
    await w.clock.settle()
    expect(w.spawns).toEqual([])
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "hello"\nplays 0\n')
    await w.clock.settle()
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
    await w.clock.settle()
    expect(w.spawns).toEqual([])
    await finish($, w)
  })

  // Holds incantation C11.
  test('between turns a heard turn goes as a prompt in the person\'s role, labelled, timing left out, plays kept', async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'Heard (after reply): "go ahead"\ntiming: wait 2500 stt 300\nplays 1\n')
    await w.clock.settle()
    expect(w.submits).toEqual([{ text: '[voice] Heard (after reply): "go ahead" · plays 1', asUser: true }])
    await finish($, w)
  })

  test('deliveries that pile up while a submit waits go together, in order, joined by | then:', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "a"\nplays 0\n')
    await w.clock.settle()
    wait(w, 'Heard: "b"\nplays 0\n')
    await w.clock.settle()
    expect(w.submits).toEqual([])
    await turnEnd($)
    await w.clock.settle()
    expect(w.submits).toEqual([{ text: '[voice] Heard: "a" · plays 0 | then: Heard: "b" · plays 0', asUser: true }])
    await finish($, w)
  })

  // Holds incantation C11.
  test('while a turn runs a heard turn rides the next tool result as context, ending (heard while you worked); the rest goes at the turn\'s end', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "wait"\nplays 0\n')
    await w.clock.settle()
    expect(w.submits).toEqual([])
    const r: any = await shell($, 'ls')
    expect(r.context).toEqual(['[voice] Heard: "wait" · plays 0 (heard while you worked)'])
    // Heard after that tool step: it waits for the turn's end, and goes as a prompt.
    wait(w, 'Heard: "and then"\nplays 0\n')
    await w.clock.settle()
    expect(w.submits).toEqual([])
    await turnEnd($)
    await w.clock.settle()
    expect(w.submits).toEqual([{ text: '[voice] Heard: "and then" · plays 0', asUser: true }])
    await finish($, w)
  })

  // Holds incantation C11.
  test("GRIM-723: a page's own call, and the mod's to the service, take no heard words: the session's next call does, and with none the turn's end", async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "wait"\nplays 0\n')
    await w.clock.settle()
    const page = () => $.tool.call({ tool: 'mcp__any_plugin__read_page', tool_use_id: 'toolu_mcp_call_1' } as any) as any
    expect((await page()).context).toBeUndefined()
    const own: any = await $.tool.call({ tool: 'mcp__plugin_grimoire_brigade__status', engine: { copy: true } } as any)
    expect(own.context).toBeUndefined()
    const r: any = await shell($, 'ls', { tool_use_id: 'toolu_01' })
    expect(r.context).toEqual(['[voice] Heard: "wait" · plays 0 (heard while you worked)'])
    wait(w, 'Heard: "and then"\nplays 0\n')
    await w.clock.settle()
    expect((await page()).context).toBeUndefined()
    await turnEnd($)
    await w.clock.settle()
    expect(w.submits).toEqual([{ text: '[voice] Heard: "and then" · plays 0', asUser: true }])
    await finish($, w)
  })

  test('a refused submit is tried again every second, in order; after 20 tries the batch is dropped and the next delivery says how many', async ($, on) => {
    const w = world(on)
    await bind($, w)
    w.refuse = 100
    wait(w, 'Heard: "one"\nplays 0\n')
    await w.clock.settle()
    await w.clock.advance(25_000)
    expect(w.submits.length).toBe(20)
    expect(w.submits.every(s => s.text === '[voice] Heard: "one" · plays 0')).toBe(true)
    w.refuse = 0
    wait(w, 'Heard: "two"\nplays 0\n')
    await w.clock.settle()
    expect(w.submits.at(-1)?.text).toBe('[voice] dropped 1 | then: Heard: "two" · plays 0')
    await finish($, w)
  })

  test('GRIM-624: after a heard turn never reached the session, a hand-over is refused until a newer one does; after a reload too', async ($, on) => {
    const w = world(on)
    await bind($, w)
    const pass = `node "${/"?([^"\s]*listen\.mjs)/.exec(startCommand($))![1]}" pass`
    const denied = async () => ((await shell($, pass)) as any)?.deny
    w.refuse = 100
    wait(w, 'Heard: "one"\nplays 0\n')
    await w.clock.settle()
    await w.clock.advance(25_000)
    await turnStart($)
    expect(await denied()).toBe(PASS_LOST)
    expect(await denied()).toBe(PASS_LOST) // a second try too
    expect(PASS_LOST).toMatch(/^pass-lost: .+ NEXT: .+/)
    w.refuse = 0
    await turnEnd($)
    wait(w, 'Heard: "two"\nplays 0\n')
    await w.clock.settle()
    await turnStart($)
    expect(await denied()).toBe(undefined)
    await turnEnd($)
    await reload($, w)
    await turnStart($)
    expect(await denied()).toBe(PASS_LOST)
    await finish($, w)
  })

  test('the relay writes no file: no heard text is kept anywhere', async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'Heard: "a private thing"\nplays 0\n')
    await w.clock.settle()
    await turnStart($)
    wait(w, 'Heard: "another"\nplays 0\n')
    await w.clock.settle()
    await shell($, 'ls')
    await turnEnd($)
    await w.clock.settle()
    expect(w.writes).toEqual([])
    await finish($, w)
  })

  test('stopped, and a listener error other than waiting or ended, end the binding after the notice goes out', async ($, on) => {
    const w = world(on)
    await bind($, w)
    wait(w, 'stopped\n')
    await w.clock.settle()
    expect(w.submits).toEqual([{ text: '[voice] stopped', asUser: true }])
    const before = w.spawns.length
    await w.clock.advance(5000)
    expect(w.spawns.length).toBe(before)
    await finish($, w)
  })

  test('a listener that is not up yet (listener error ended) is waited for; waiting three times in a row ends the binding', async ($, on) => {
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
    await w.clock.settle()
    for (const said of ['after one', 'after two']) {
      w.submits.length = w.spawns.length = 0
      await reload($, w)
      expect(w.spawns.map(argv => argv[2])).toEqual(['wait'])
      expect(w.submits).toEqual([]) // no greeting
      wait(w, `Heard: "${said}"\nplays 0\n`)
      await w.clock.settle()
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
    await w.clock.settle()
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
    await w.clock.settle()
    expect(w.submits).toEqual([]) // within the start's grace
    await w.clock.advance(100_000)
    await reload($, w)
    wait(w, 'listener error ended\n')
    await w.clock.settle()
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
    await w.clock.settle()
    expect(w.runs.length).toBe(1)
    await heardTurn($, w)
    await shell($, 'npm test', { description: 'Run the tests' })
    expect(await due(w)).toEqual([line('I just finished running the tests.')])
    await turnEnd($)
    await finish($, w)
  })
})

describe('permission nudge and progress', () => {
  // Holds incantation C21.
  test('a permission prompt in a bound session runs nudge.mjs, not awaited, and passes the event on unchanged', async ($, on) => {
    const w = world(on)
    w.permission = { hookSpecificOutput: { decision: { behavior: 'allow' } } }
    await bind($, w)
    const answer = await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as any)
    expect(answer).toEqual({ hookSpecificOutput: { decision: { behavior: 'allow' } } })
    await w.clock.settle()
    expect(w.runs.length).toBe(1)
    expect(w.runs[0][0]).toBe('node')
    expect(w.runs[0][1].replace(/\\/g, '/')).toMatch(/\/skills\/incantation\/scripts\/nudge\.mjs$/)
    expect(w.runs[0].length).toBe(2)
    await finish($, w)
  })

  test('with no binding a permission prompt runs nothing', async ($, on) => {
    const w = world(on)
    await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as any)
    await w.clock.settle()
    expect(w.runs).toEqual([])
    await finish($, w)
  })

  const call = ($: any, tool: string, extra: object = {}) => $.tool.call({ tool, ...extra } as any)

  // Holds incantation C20.
  test('GRIM-317 claim 1: with tool calls ending every second a progress-due leads to one spoken line, and nothing in the session\'s context', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await heardTurn($, w)
    const contexts: unknown[] = []
    const edit = async () => contexts.push(((await call($, 'Edit', { file_path: '/x/secret.txt' })) as any).context)
    for (let i = 0; i < 12; i++) {
      await edit()
      await w.clock.advance(1_000)
    }
    expect(await due(w)).toEqual([line('I just finished changing a file.', 'I just finished changing a file.')])
    await edit()
    expect(contexts.every(given => given === undefined)).toBe(true)
    expect(w.submits.length).toBe(1)
    // Nothing new: the next check stays quiet, and still tells the listener that the work goes on.
    await w.clock.advance(12_000)
    await edit()
    expect(await due(w)).toEqual([])
    expect(workOns(w)).toBe(1)
    await turnEnd($)
    await w.clock.settle()
    expect(w.submits.length).toBe(1)
    await finish($, w)
  })

  test('GRIM-317 claim 3: side-by-side calls, a raised prompt, and a call that was refused, failed or threw', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await heardTurn($, w)
    let open = () => {}
    w.gate = new Promise<void>(res => (open = res))
    const running = shell($, 'npm test', { description: 'Run the whole test suite.' })
    await w.clock.settle()
    let openRead = () => {}
    w.gate = new Promise<void>(res => (openRead = res))
    const reading = call($, 'Read', { file_path: '/x/secret.txt' })
    await w.clock.settle()
    expect(await due(w)).toEqual([line("I'm running the whole test suite.")])
    await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as any)
    expect((await due(w))[0].text).toMatch(/question/)
    open()
    await running
    w.gate = undefined
    await w.clock.advance(21_000)
    expect((await due(w))[0].text).toMatch(/reading some files/)
    openRead()
    await reading
    await w.clock.advance(21_000)
    const said: any[] = []
    for (const result of [{ deny: 'no' }, { result: 'declined', text: 'declined', isError: true }, new Error('broke')]) {
      w.result = result
      await shell($, 'rm x', { description: 'Remove the old build' }).catch(() => undefined)
      said.push(...(await due(w)))
    }
    expect(said.length).toBe(1)
    expect(said[0].text).toMatch(/working out the next step/)
    await turnEnd($)
    await finish($, w)
  })

  // Holds incantation C131.
  test('GRIM-317 claim 3: the permission nudge ends the listener\'s working state, so the check is started again after it, but not while a question is open', async ($, on) => {
    const w = world(on)
    await bind($, w)
    for (const [works, after] of [['working\n', 1], ['waiting\n', 0]] as const) {
      w.works = works
      await heardTurn($, w)
      await shell($, 'npm test', { description: 'Run the tests' })
      await w.clock.settle()
      w.runs.length = 0
      await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as any)
      await w.clock.settle()
      expect(w.runs[0][1].replace(/\\/g, '/')).toMatch(/\/nudge\.mjs$/)
      expect(w.runs[0].length).toBe(2)
      expect(w.runs.slice(1).map(argv => argv[2])).toEqual(Array(after).fill('work-on'))
      await turnEnd($)
    }
    await finish($, w)
  })

  test("GRIM-723: a permission question that a page's own call raised is over once that call is", async ($, on) => {
    const w = world(on)
    await bind($, w)
    await heardTurn($, w)
    await shell($, 'npm test', { description: 'Run the tests' })
    let go = () => {}
    w.gate = new Promise<void>(done => (go = done))
    const page = $.tool.call({ tool: 'mcp__any_plugin__save', tool_use_id: 'toolu_mcp_call_1' } as any)
    await $.classic.PermissionRequest({ tool_name: 'mcp__any_plugin__save', tool_input: {} } as any)
    await w.clock.settle()
    go()
    await page
    expect(await due(w)).toEqual([line('I just finished running the tests.')])
    await turnEnd($)
    await finish($, w)
  })

  test('GRIM-317 claim 9: the check starts at the first call that is not Incantation\'s own, and again after each line of the session\'s', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await heardTurn($, w)
    await call($, 'Write', { file_path: `${HOME}${ON_WINDOWS ? '\\' : '/'}.grimoire/incantation/observe/say-0a1b2c3d.txt` })
    await shell($, 'ls', { agentId: 'a1', description: 'List the folder' })
    await w.clock.settle()
    expect(workOns(w)).toBe(0)
    expect(await due(w)).toEqual([])
    for (const _ of [1, 2]) await shell($, 'npm test', { description: 'Run the tests' })
    await w.clock.settle()
    expect(workOns(w)).toBe(1)
    await shell($, sayCommand($))
    await w.clock.settle()
    expect(workOns(w)).toBe(1)
    for (const _ of [1, 2]) await shell($, 'npm test', { description: 'Run the tests' })
    await w.clock.settle()
    expect(workOns(w)).toBe(2)
    // Its own calls and a subagent's are never what a line speaks of, though they are the newest.
    await shell($, startCommand($).replace(/ start$/, ' working'), { description: 'Mark the work' })
    await shell($, 'ls', { agentId: 'a1', description: 'List the folder' })
    expect(await due(w)).toEqual([line('I just finished running the tests.')])
    await turnEnd($)
    await finish($, w)
  })

  test('GRIM-317 claim 9: words heard mid-turn start the check once the session has read them, and a progress-due that comes with them says nothing', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    await step($)
    await shell($, 'ls')
    wait(w, 'Heard: "what about the tests?"\nprogress-due\nplays 0\n')
    await w.clock.settle()
    const r: any = await shell($, 'ls')
    expect(r.context).toEqual(['[voice] Heard: "what about the tests?" · plays 0 (heard while you worked)'])
    await shell($, 'ls') // beside it, in the step that has not read them
    await w.clock.settle()
    expect(w.runs).toEqual([])
    await step($)
    await shell($, 'npm test', { description: 'Run the tests' })
    await w.clock.settle()
    expect(workOns(w)).toBe(1)
    expect(await due(w)).toEqual([line('I just finished running the tests.')])
    await turnEnd($)
    await finish($, w)
  })

  test("GRIM-723: a page's own call is no work of the session's: it starts no check, and no progress line speaks of it", async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "what about the tests?"\nplays 0\n')
    await w.clock.settle()
    await step($)
    await shell($, 'ls')
    await step($)
    await $.tool.call({ tool: 'mcp__any_plugin__read_page', description: 'Read the page', tool_use_id: 'toolu_mcp_call_1' } as any)
    await w.clock.settle()
    expect(workOns(w)).toBe(0)
    // With no description of its own the command is no better a step than the page's call, which is newer.
    await shell($, 'npm test')
    await w.clock.settle()
    expect(workOns(w)).toBe(1)
    await $.tool.call({ tool: 'mcp__any_plugin__read_page', tool_use_id: 'toolu_mcp_call_2' } as any)
    expect(await due(w)).toEqual([line('I just finished running a command.', 'I just finished running a command.')])
    await turnEnd($)
    await finish($, w)
  })

  test('GRIM-317 claim 9: a typed turn gives no line and no work-on, unless the session itself says that it works; no turn gives none', async ($, on) => {
    const w = world(on)
    await bind($, w)
    expect(await due(w)).toEqual([])
    await turnStart($)
    await shell($, 'npm test', { description: 'Run the tests' })
    expect(await due(w)).toEqual([])
    expect(w.runs).toEqual([])
    await shell($, startCommand($).replace(/ start$/, ' working'))
    expect(await due(w)).toEqual([line('I just finished running the tests.')])
    expect(workOns(w)).toBe(1)
    // The next turn begins with nothing of it.
    await turnEnd($)
    await turnStart($)
    expect(await due(w)).toEqual([])
    expect(w.submits).toEqual([])
    await turnEnd($)
    await finish($, w)
  })

  test('GRIM-317 claim 6: over fifteen minutes the step is said at each time that is due and not between, past minute ten too; a dropped line is due again', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await heardTurn($, w)
    let open = () => {}
    w.gate = new Promise<void>(res => (open = res))
    const running = shell($, 'npm test', { description: 'Run the tests' })
    await w.clock.settle()
    w.spoken = 'progress-dropped\n'
    expect(await due(w)).toEqual([line("I'm running the tests.")])
    w.spoken = 'speaking\n'
    const at: number[] = []
    let beats = 0
    for (let s = 12; s <= 900; s += 12) {
      await w.clock.advance(12_000)
      if ((await due(w)).length > 0) at.push(s)
      beats += workOns(w)
    }
    expect(at).toEqual([12, 72, 192, 312, 432, 552, 672, 792])
    expect(beats).toBe(75)
    open()
    await running
    await turnEnd($)
    await finish($, w)
  })

  // GRIM-510 S6: a line the session wrote before it read a heard turn is never played ahead of that turn.
  const sayCommand = ($: any) => startCommand($).replace(/ start$/, ' say 0123abcd')
  const step = async ($: any) => {
    for await (const _ of $.turn.step({ turnId: 't1', index: 1, model: 'claude-opus-5-5' } as any)) void _
  }

  // Holds incantation C132.
  test('GRIM-510 claim 8: a say that runs while a heard turn waits to ride a result is held, unplayed, and the turn rides the next result', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "what about the tests?"\nplays 0\n')
    await w.clock.settle()
    const before = w.calls
    const r: any = await shell($, sayCommand($))
    expect(w.calls).toBe(before)
    expect(r.deny).toBe(SAY_HELD)
    expect(SAY_HELD).toMatch(/^say-held: .+ NEXT: .+/)
    expect(r.context).toBeUndefined()
    const next: any = await shell($, 'ls')
    // The turn is not lost: it rides the next result.
    expect(next.context).toEqual(['[voice] Heard: "what about the tests?" · plays 0 (heard while you worked)'])
    await finish($, w)
  })

  // Holds incantation C116, incantation C132.
  test('GRIM-602: a say whose script path or hex sits in a shell variable is held like any other, its file is removed, and a command that only speaks of a say runs', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'Heard: "what about the tests?"\nplays 0\n')
    await w.clock.settle()
    const script = /"?([^"\s]*listen\.mjs)/.exec(startCommand($))![1]
    const forms: [string, string][] = [
      ['Bash', `S="${script}"; node "$S" idle; node "$S" say 0123abcd; node "$S" working`],
      ['Bash', `S="${script}"; H=0123abcd; node "$S" say "$H"`],
      ['Bash', `node "${script}" say \\\n  0123abcd`],
      ['PowerShell', `$s = "${script}"; & node $s say 0123abcd`],
      ['Bash', `node "${script}" ask 0123abcd`],
      ['PowerShell', `$env:S = "${script}"; node $env:S say 0123abcd`],
      ['Bash', `node "${script}" say 0123abcd; node "${script}" say 89abcdef`],
    ]
    const before = w.calls
    for (const command of [`node "${script}" pass`, `S="${script}"; node "$S" pass`]) expect([command, ((await shell($, command, { tool: 'Bash' })) as any).deny]).toEqual([command, PASS_HELD])
    expect(PASS_HELD).toMatch(/^pass-held: .+ NEXT: .+/)
    for (const [tool, command] of forms) expect([command, ((await shell($, command, { tool })) as any).deny]).toEqual([command, SAY_HELD])
    expect(w.calls).toBe(before)
    await w.clock.settle()
    const one = ['drop', '0123abcd']
    // Each held line's file is removed.
    expect(w.runs.map(argv => argv.slice(2))).toEqual([one, one, one, one, one, one, [...one, '89abcdef']])
    for (const argv of w.runs) expect(argv[1]!.replace(/\\/g, '/')).toMatch(/\/skills\/incantation\/scripts\/nudge\.mjs$/)
    await finish($, w)
    // Each of these is the first call after a heard turn, so a wrong match would hold it.
    for (const command of [`node "${script}" idle`, `node "${script}" passed`, 'node "$OTHER" say 0123abcd', 'git commit -m "listen.mjs: they say 0123abcd is held"', 'grep -rn "say 0123abcd" tests/listen.mjs']) {
      await bind($, w)
      await turnStart($)
      wait(w, 'Heard: "what about the tests?"\nplays 0\n')
      await w.clock.settle()
      const ran: any = await shell($, command)
      expect([command, ran.deny]).toEqual([command, undefined])
      expect([command, ran.context]).toEqual([command, ['[voice] Heard: "what about the tests?" · plays 0 (heard while you worked)']])
      await finish($, w)
    }
  })

  // Holds incantation C132.
  test('GRIM-510 claim 8: a say in the same model step as the result a heard turn rode is held; one in a later step plays', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    await step($)
    wait(w, 'Heard: "what about the tests?"\nplays 0\n')
    await w.clock.settle()
    const write: any = await shell($, 'ls')
    expect(write.context).toEqual(['[voice] Heard: "what about the tests?" · plays 0 (heard while you worked)'])
    const held: any = await shell($, sayCommand($))
    expect(held.deny).toBe(SAY_HELD)
    await step($)
    const before = w.calls
    const played: any = await shell($, sayCommand($))
    expect(played.deny).toBeUndefined()
    expect(w.calls).toBe(before + 1)
    await finish($, w)
  })

  // Holds incantation C132, incantation C151.
  test('GRIM-815: talk in a group room that is for no chat holds no say, while it waits or in the step it rode, and holds a hand-over', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    await step($)
    const talk = 'room talk\nHeard: "pass the coffee"\nplays 0\nroom: group\n'
    const pass = `node "${/"?([^"\s]*listen\.mjs)/.exec(startCommand($))![1]}" pass`
    wait(w, talk)
    await w.clock.settle()
    expect(((await shell($, pass)) as any).deny).toBe(PASS_HELD)
    const said: any = await shell($, sayCommand($))
    expect(said.deny).toBeUndefined()
    // It rides that result, without the mark, and the next say of the same step plays too.
    expect(said.context).toEqual(['[voice] Heard: "pass the coffee" · plays 0 · room: group (heard while you worked)'])
    expect(((await shell($, sayCommand($))) as any).deny).toBeUndefined()
    // Words for this session among the talk hold it.
    wait(w, 'Heard: "Wisp, wait for Bo"\nplays 0\n')
    await w.clock.settle()
    wait(w, talk)
    await w.clock.settle()
    expect(((await shell($, sayCommand($))) as any).deny).toBe(SAY_HELD)
    await finish($, w)
  })

  test('GRIM-510 claim 8: a say with only a progress-due waiting, or with nothing heard, plays', async ($, on) => {
    const w = world(on)
    await bind($, w)
    await turnStart($)
    wait(w, 'progress-due\n')
    await w.clock.settle()
    const r: any = await shell($, sayCommand($))
    expect(r.deny).toBeUndefined()
    await finish($, w)
  })
})
