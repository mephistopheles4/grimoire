import { describe, expect, mock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { test } from './test-kit.ts'
import { BROWSER_SAYS } from './browser-panel.ts'
import { hiddenFile, levelsFile, startFile } from './mic-view.ts'
import { hmacSha256Hex, keyOf, keyTagOf, phoneMessage } from './pane-key.ts'
import { PHONE_COMMAND_SAYS } from './phone-commands.ts'
import { wayOf } from './press-rules.ts'
import { PANE_TOOL, SHOW_TOOL, VOICE_SAYS } from './voice-page.ts'
import { NO_HOLDER } from './voice-relay.ts'

// The Incantation page in a browser, as the owner meets it in a chat
// (incantation C27): voice starts, the band is drawn, its button is
// pressed, a command is typed, and the page asks for a start. The Brigade service is a script of
// answers. Runs under `claude plugin test .`. The claim numbers are the spec's S9.

/** What the service says once every kept sign-in has ended. */
const SIGNED_OUT = 'Every kept sign-in has ended.'
const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
// macOS' own version file. On Windows the engine hands the hook a Unix path under the current drive, with `\` for `/`.
const MAC_FILE = /^(?:[A-Za-z]:)?[\\/]System[\\/]Library[\\/]CoreServices[\\/]SystemVersion\.plist$/
const SEP = ON_WINDOWS ? '\\' : '/'
const HOME = ON_WINDOWS ? 'C:\\Work\\owner' : '/work/owner'
const CONFIG = `${HOME}${SEP}.claude`
const LEVELS = levelsFile(HOME)
const START = startFile(HOME)
const HIDDEN = hiddenFile(HOME)
const SERVER = 'plugin:grimoire:brigade'
const LINK = 'http://127.0.0.1:50000/#the-one-time-code'
const ROOM = { isOn: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', phones: [] }
const PANE_KEY = 'ab'.repeat(32)
const NONCE = 'cd'.repeat(16)
const JOIN = `${ROOM.link}voice#join=${ROOM.code}`
const OPENED = 'Opened the Incantation page in your browser.'
const SAFE_PATH = ON_WINDOWS ? 'C:\\Windows\\System32' : '/usr/bin:/bin'
const ROOT = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '').replace(/\/$/, '')
const LISTEN = `node "${ROOT}/skills/incantation/scripts/listen.mjs" start`

const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

/** What the listener's scripts print when all goes well. */
const USUAL: Record<string, string> = { 'press check': 'ok', 'press start': 'listening', 'listen release': 'released', 'listen stop chat': 'listener stopped' }

let chats = 0

// Each test is a chat of its own, with an id that no test before it had.
function world(on: On, { hasPane = false } = {}) {
  const w = {
    clock: undefined as unknown as ReturnType<typeof mock.clock>,
    sid: `0b8f2c1e-0000-4000-8000-${String(++chats).padStart(12, '0')}`,
    files: new Map<string, string>(),
    store: new Map<string, unknown>(),
    tools: hasPane ? [PANE_TOOL, SHOW_TOOL] : [],
    refuses: '', // the app's tool that refuses
    isThere: false, // the service knows of a page
    isMac: false, // the computer is a Mac
    noAnswer: false, // the service gives this chat no answer about a page
    said: OPENED,
    pageKey: undefined as undefined | string, // what the service gives with a page it opened
    isOld: false, // the service is an older one
    here: [] as string[], // the chats that said they can take a start (incantation C173)
    asked: [] as Record<string, unknown>[], // what the service was asked, without the config folder
    called: [] as Record<string, unknown>[], // what the app's tools were called with
    skills: [] as object[], // the commands that went on to the skill
    toasts: [] as string[],
    heldRead: undefined as undefined | Promise<void>, // the read of the Hide file waits for this
    end: undefined as undefined | (() => void), // ends the listener
    outs: [] as string[], // what the listener's next waits print, in order
    wake: undefined as undefined | (() => void), // a wait looks at `outs` again
    heard: [] as Record<string, unknown>[], // the heard calls the service got, without the config folder
    service: 'answers' as 'answers' | 'errs' | 'throws' | 'gone', // how the service takes a heard call
    refuse: 0, // the engine refuses this many submits
    holds: 'this chat' as 'this chat' | 'nobody' | 'another chat', // who holds voice in the service (incantation C48)
    taking: true, // a `started` makes this chat the holder
    startRefused: false, // the service refuses a `started`
    steps: [] as Record<string, unknown>[], // the steps of a start that the service was told
    checks: [] as string[], // the commands the engine was asked about
    verdict: { decision: 'ask' } as Record<string, unknown> | ((tool: string, command: string) => Record<string, unknown>), // what its rules say of them
    asksFirst: undefined as undefined | Promise<unknown>, // a person is asked about the listener's command, until this is over
    hasShell: false, // the chat has a shell tool, so a press may open the mic itself
    scripts: [] as string[], // the listener scripts the mod ran, by their last words
    answers: {} as Record<string, string | (() => Promise<string>)>, // what one of them prints, in place of its usual line
    took: [] as number[], // the presses the service handed out
    stands: [] as boolean[], // what it says next of a press; with none, that it stands
    defaultMode: undefined as undefined | string, // the mode that the settings open a chat in
    shells: ['Bash'],
    statusAt: undefined as undefined | number, // when a listener last touched its status file
    claimedAt: undefined as undefined | number, // when a start took its place, by its file
    runsSkill: undefined as undefined | (() => Promise<unknown>), // what the engine does for the skill's command
    // Moves the time on with no beat between. To run each beat of 5 minutes takes most of the 10 real seconds that the engine
    // gives a held hook.
    ahead: 0,
    order: [] as string[], // heard and started calls, in the order the service got them
    submits: [] as string[],
    room: ROOM as object, // what the service says of the phone room
    phones: [] as object[], // the mod's calls for it
    beside: undefined as string | undefined, // what the service says beside a link for the pane
    paneKey: undefined as string | undefined, // the key the service gives this connection
  }
  w.clock = mock.clock(((event: string, hook: any) =>
    (on as any)(event, event === 'clock.now' ? async (...given: unknown[]) => ({ value: (await hook(...given)).value + w.ahead }) : hook)) as any)
  on('env.get', (_$, e: any) => ({ value: e.name === 'USERPROFILE' || e.name === 'HOME' ? HOME : e.name === 'PATH' ? SAFE_PATH : undefined }))
  on('session.id', () => ({ value: w.sid }) as any)
  on('classic.SessionStart', () => ({}))
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.Stop', () => ({}))
  on('session.start', (_$, e: any) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: w.sid }))
  on('turn.complete', () => ({ text: '' }))
  on('fs.read', async (_$, e: any) => {
    if (e.path === HIDDEN) await w.heldRead
    return (w.files.has(e.path) ? { value: w.files.get(e.path) } : { deny: 'ENOENT: no such file or directory' }) as any
  })
  on('fs.write', (_$, e: any) => {
    w.files.set(e.path, String(e.text))
    return { value: undefined } as any
  })
  on('fs.stat', (_$, e: any) => (w.statusAt !== undefined && /[\\/]run[\\/]status$/.test(e.path) ? { value: { kind: 'file', path: e.path, mtimeMs: w.statusAt } } : w.claimedAt !== undefined && /[\\/]run[\\/]claim$/.test(e.path) ? { value: { kind: 'file', path: e.path, mtimeMs: w.claimedAt } } : w.isMac && MAC_FILE.test(e.path) ? { value: { kind: 'file', path: e.path } } : { deny: 'ENOENT: no such file or directory' }) as any)
  on('store.get', (_$, e: any) => ({ value: w.store.get(e.key) }) as any)
  on('store.set', (_$, e: any) => {
    w.store.set(e.key, e.value)
    return { value: undefined } as any
  })
  on('process.spawn', async function* () {
    const out = await new Promise<string>(done => {
      w.end = () => done('stopped\n')
      w.wake = () => void (w.outs.length && done(w.outs.shift()!))
      w.wake()
    })
    yield { stream: 'stdout', text: out }
    return { value: { code: 0, signal: null } } as any
  })
  on('prompt.submit', (_$, e: any) => {
    w.submits.push(e.text)
    if (w.refuse > 0) {
      w.refuse--
      return { drop: 'busy' } as any
    }
    return { text: e.text }
  })
  on('turn.start', (_$, e: any) => ({ turnId: e.turnId }))
  on('turn.abort', () => undefined as any)
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '4321' } }) as any)
  on('settings.read', () => ({ value: { permissions: w.defaultMode === undefined ? {} : { defaultMode: w.defaultMode } } }) as any)
  on('tool.check', (_$, e: any, next: any) => {
    // The engine asks the same of each tool call that a test makes.
    if (!w.hasShell) return next(e)
    w.checks.push(`${e.tool}: ${e.input.command}`)
    return (typeof w.verdict === 'function' ? w.verdict(e.tool, e.input.command) : w.verdict) as any
  })
  on('process.run', async (_$, e: any) => {
    const script = /\/(\w+)\.mjs$/.exec(String(e.argv[1]).replace(/\\/g, '/'))?.[1]
    const word = `${script} ${e.argv.slice(2).join(' ')}`
    if (!Object.hasOwn(USUAL, word)) return { value: { exitCode: 0, stdout: '', stderr: '' } } as any
    w.scripts.push(word)
    w.order.push(word)
    expect(e.init?.env).toEqual({ CLAUDE_PID: '4321' })
    const given = w.answers[word] ?? USUAL[word]!
    return { value: { exitCode: 0, stdout: `${typeof given === 'string' ? given : await given()}\n`, stderr: '' } } as any
  })
  on('tool.list', () => ({ value: [...w.tools, ...(w.hasShell ? w.shells : [])].map(name => ({ name, description: '', mcp: true })) }) as any)
  on('tool.call', async (_$, e: any) => {
    if (e.command === LISTEN) await w.asksFirst
    if (e.tool !== PANE_TOOL && e.tool !== SHOW_TOOL) return { result: { stdout: 'ok' } } as any
    w.called.push({ tool: e.tool, ...(e.url === undefined ? {} : { url: e.url }), ...(e.pane === undefined ? {} : { pane: e.pane }) })
    return (e.tool === w.refuses ? { deny: 'no' } : { result: 'ok' }) as any
  })
  on('mcp.connect', () => ({ value: w.service === 'gone' ? { isConnected: false, reason: 'failed', message: 'gone' } : { isConnected: true, server: SERVER } }) as any)
  on('mcp.call', (_$, e: any) => {
    const { config, voice, phone, pane } = e.args.engine ?? {}
    if (phone?.link) {
      w.phones.push(phone)
      return { value: { content: [{ type: 'text', text: JSON.stringify(w.room) }], isError: false } } as any
    }
    if (pane && w.paneKey) return { value: { content: [{ type: 'text', text: JSON.stringify(pane.key ? { key: w.paneKey } : pane.waiting ? { hasKey: true, items: [], keyTag: keyTagOf(keyOf(w.paneKey)!), phoneNonce: NONCE } : {}) }], isError: false } } as any
    if (voice === undefined) return { value: { content: [{ type: 'text', text: '{}' }], isError: false } } as any
    expect([e.server, e.tool, config]).toEqual([SERVER, 'status', CONFIG])
    if (voice.heard) {
      w.heard.push(voice.heard)
      w.order.push(voice.heard.ended ? 'ended' : `heard ${voice.heard.text}`)
      if (w.service === 'throws') throw new Error('the service fell over')
      if (w.holds !== 'this chat') {
        const refused = w.holds === 'nobody' ? NO_HOLDER : 'heard: this connection and chat do not hold voice'
        return { value: { content: [{ type: 'text', text: JSON.stringify({ refused }) }], isError: false } } as any
      }
      return { value: { content: [{ type: 'text', text: w.service === 'errs' ? 'boom' : '{}' }], isError: w.service === 'errs' } } as any
    }
    if (voice.here) {
      w.here.push(voice.here.session)
      return { value: { content: [{ type: 'text', text: '{}' }], isError: false } } as any
    }
    if (voice.press) {
      if (w.isOld) return { value: { content: [{ type: 'text', text: JSON.stringify({ refused: 'session: not an id' }) }], isError: false } } as any
      const { session, at, take } = voice.press
      const stands = w.stands.length > 0 ? w.stands.shift()! : !take || !w.took.includes(at)
      if (take) w.took.push(at)
      w.order.push(take ? 'take' : 'stands?')
      expect(session).toBe(w.sid)
      return { value: { content: [{ type: 'text', text: JSON.stringify({ stands }) }], isError: false } } as any
    }
    if (voice.step) {
      w.steps.push(voice.step)
      return { value: { content: [{ type: 'text', text: '{}' }], isError: false } } as any
    }
    w.asked.push(voice)
    if (w.noAnswer && (voice.isThere || voice.signOut)) throw new Error('the service fell over')
    if (voice.started) {
      w.order.push('started')
      if (w.startRefused) return { value: { content: [{ type: 'text', text: JSON.stringify({ refused: 'session: not an id' }) }], isError: false } } as any
      if (w.taking) w.holds = 'this chat'
    }
    const given = w.isOld ? { members: [] } : (voice.started ?? voice.isThere) ? { isThere: w.isThere } : voice.signOut ? { said: SIGNED_OUT } : { ...(voice.open.isInPane ? { link: LINK, ...(w.beside && { said: w.beside }) } : { said: w.said }), ...(w.pageKey && { pageKey: w.pageKey }) }
    return { value: { content: [{ type: 'text', text: JSON.stringify(given) }], isError: false } } as any
  })
  on('skill.prompt', (_$, e: any) => ({ text: e.text }))
  on('classic.PermissionRequest', () => ({}) as any)
  on('command.run', { command: 'grimoire:incantation' }, async (_$, e: any) => {
    w.skills.push({ args: e.args, kind: e.origin?.kind })
    return { text: String((await w.runsSkill?.()) ?? '') }
  })
  on('ui.toast', (_$, e: any) => {
    w.toasts.push(String(e.text))
    return { value: undefined } as any
  })
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({ key: 'engine' } as any) as any)
  return w
}
type World = ReturnType<typeof world>

async function pass(w: World, ms: number) {
  await w.clock.advance(ms)
  await w.clock.settle()
}
const typed = ($: any, args: string, kind = 'composer') => $.command.run({ command: 'grimoire:incantation', args, origin: { kind } })

/** The chat with its band drawn. */
async function chat($: any, w: World, surface = 'desktop') {
  await $.classic.SessionStart({ source: 'startup', session_id: w.sid, transcript_path: `${CONFIG}${SEP}projects${SEP}work${SEP}${w.sid}.jsonl` })
  const band = await $.ui.mount({ plugin: 'grimoire', surface, ...BAND })
  await pass(w, 250)
  return band
}
/** The skill starts the listener, and the band's next beat comes. */
async function startVoice($: any, w: World) {
  await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
  w.files.delete(HIDDEN) // as listen.mjs does at each start
  w.files.set(LEVELS, `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
  await pass(w, 2250)
}
/** The listener's next wait prints this. */
async function hear(w: World, out: string) {
  w.outs.push(out)
  w.wake?.()
  await w.clock.settle()
}
/** The listener goes on for `ms`, its levels line kept fresh a second at a time. One settle at the end
 *  is enough, as the band's reads and asks all run on the clock; one each second spent a real second
 *  of the 5 s a test had then (GRIM-237). */
async function goOn(w: World, ms: number) {
  for (let i = 0; i < ms; i += 1000) {
    w.files.set(LEVELS, `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
    await w.clock.advance(1000)
  }
  await w.clock.settle()
}
async function stopVoice(w: World) {
  w.files.delete(LEVELS)
  w.end?.()
  await w.clock.settle()
  await pass(w, 2250)
}
async function finish($: any, w: World, band: any) {
  await band.unmount()
  await $.session.end({ reason: 'other' } as any)
  await w.clock.settle()
}

describe('the Incantation page', () => {
  // Holds incantation C27.
  test('claim 4: a voice start opens one page, and none where one is there', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    expect(w.asked).toEqual([])
    await startVoice($, w)
    expect(w.asked).toEqual([{ started: { session: w.sid } }, { open: { session: w.sid } }])
    await pass(w, 5000)
    expect(w.asked.length).toBe(2)
    await stopVoice(w)
    w.isThere = true
    await startVoice($, w)
    expect(w.asked.slice(2)).toEqual([{ started: { session: w.sid } }])
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C173.
  test('a chat says that it is open every 30 seconds, also while voice is on, and at once for a new session', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await pass(w, 2250)
    expect(w.here).toEqual([w.sid])
    await pass(w, 20_000)
    expect(w.here.length).toBe(1)
    await pass(w, 12_000)
    expect(w.here).toEqual([w.sid, w.sid])
    await startVoice($, w)
    const before = w.here.length
    await goOn(w, 40_000)
    expect(w.here.length).toBeGreaterThan(before)
    await stopVoice(w)
    w.sid = '0b8f2c1e-0000-4000-8000-666666666666'
    await pass(w, 2250)
    expect(w.here.at(-1)).toBe(w.sid)
    await finish($, w, band)
  })

  // Holds incantation C173.
  test('a chat that no service heard says so again at the next beat, not 30 seconds later', async ($, on) => {
    const w = world(on)
    w.service = 'gone'
    const band = await chat($, w)
    await pass(w, 2250)
    expect(w.here).toEqual([])
    w.service = 'answers'
    await pass(w, 4500)
    expect(w.here).toEqual([w.sid])
    await finish($, w, band)
  })

  // Holds incantation C48.
  test('GRIM-619: voice that starts again, and voice that a reload takes up, name the page by the key the service gave with it', async ($, on) => {
    // What the engine's state holds after the reload. A key kept in the module alone would be lost there.
    let held: { session: string; pageKey: string } | undefined
    on('state.get', (_$: any, e: any, next: any) => (held !== undefined && e.key === 'voicePageKey' ? { value: { value: held, version: 1 } } : next(e)))
    const w = world(on)
    w.pageKey = 'a'.repeat(64)
    const band = await chat($, w)
    await startVoice($, w)
    expect(w.asked).toEqual([{ started: { session: w.sid } }, { open: { session: w.sid } }])
    await stopVoice(w)
    w.isThere = true
    await startVoice($, w)
    expect(w.asked.slice(2)).toEqual([{ started: { session: w.sid, pageKey: w.pageKey } }])
    held = { session: w.sid, pageKey: 'b'.repeat(64) }
    // The band's beat sees the module bare before the binding is back, as a fresh module's first beat does.
    const end = w.end
    const sid = w.sid
    w.sid = '0b8f2c1e-0000-4000-8000-777777777777'
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    await pass(w, 2250)
    w.sid = sid
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    await pass(w, 2250)
    end?.()
    expect(w.asked.slice(3)).toEqual([{ started: { session: w.sid, pageKey: held.pageKey } }])
    await stopVoice(w)
    // Another session's key is not this one's to give.
    held = { session: '0b8f2c1e-0000-4000-8000-777777777777', pageKey: 'c'.repeat(64) }
    await startVoice($, w)
    expect(w.asked.slice(4)).toEqual([{ started: { session: w.sid } }])
    await stopVoice(w)
    await finish($, w, band)
  })

  test('GRIM-181 claim 3: after a reload a page that is there goes on, and one the owner closed stays closed', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await startVoice($, w)
    w.asked.length = 0
    // The band's beat sees the module bare before the binding is back, as a fresh module's first beat does.
    const end = w.end
    const sid = w.sid
    w.sid = '0b8f2c1e-0000-4000-8000-777777777777'
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    await pass(w, 2250)
    w.sid = sid
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    await pass(w, 2250)
    end?.()
    expect(w.asked).toEqual([{ started: { session: w.sid } }])
    expect(await band.find({ key: 'mic-toggle' })).toBeDefined()
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C27.
  test('claim 4: with `browser off` a voice start opens none and the button still does, and `browser on` undoes it', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    expect((await typed($, 'browser off')).text).toBe(VOICE_SAYS.off)
    await startVoice($, w)
    expect(w.asked).toEqual([{ started: { session: w.sid } }])
    await band.press({ key: 'open-page' })
    expect(w.asked.slice(1)).toEqual([{ open: { session: w.sid } }])
    expect(w.toasts).toEqual([OPENED])
    await stopVoice(w)
    expect((await typed($, ' Browser  ON ')).text).toBe(VOICE_SAYS.on)
    await startVoice($, w)
    expect(w.asked.slice(2)).toEqual([{ started: { session: w.sid } }, { open: { session: w.sid } }])
    expect(w.skills).toEqual([])
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C27.
  test('GRIM-827: on a Mac with no choice typed the page opens in the default browser beside a Browser pane too, until `browser` is typed; that choice holds', async ($, on) => {
    const w = world(on, { hasPane: true })
    w.isMac = true
    const band = await chat($, w)
    await startVoice($, w)
    expect(w.toasts).toEqual([OPENED])
    await band.press({ key: 'open-page' })
    expect(w.called).toEqual([])
    expect(w.asked.filter(one => 'open' in one)).toEqual([{ open: { session: w.sid } }, { open: { session: w.sid } }])
    await stopVoice(w)
    expect((await typed($, 'browser')).text).toBe(VOICE_SAYS.beside)
    w.asked.length = 0
    await startVoice($, w)
    expect(w.asked).toEqual([{ started: { session: w.sid } }, { open: { session: w.sid, isInPane: true } }])
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C27.
  test('GRIM-827: with no choice typed the page opens beside the chat where there is a Browser pane, and with none in the default browser, which the chat says', async ($, on) => {
    const w = world(on, { hasPane: true })
    const band = await chat($, w)
    await startVoice($, w)
    expect(w.asked).toEqual([{ started: { session: w.sid } }, { open: { session: w.sid, isInPane: true } }])
    expect(w.called).toEqual([{ tool: PANE_TOOL, url: LINK }, { tool: SHOW_TOOL, pane: 'preview' }])
    expect(w.toasts).toEqual([])
    await stopVoice(w)
    w.tools = []
    await startVoice($, w)
    expect(w.asked.at(-1)).toEqual({ open: { session: w.sid } })
    expect(w.toasts).toEqual([OPENED])
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C27.
  test('GRIM-218: `browser` typed where there is no Browser pane, or before this version, is no choice of the pane', async ($, on) => {
    const w = world(on)
    w.isMac = true // where no choice is the default browser
    const band = await chat($, w)
    expect((await typed($, 'browser')).text).toBe(OPENED)
    w.tools = [PANE_TOOL, SHOW_TOOL]
    for (const kept of [w.store.get('voicePageInDefault'), false]) {
      w.store.set('voicePageInDefault', kept)
      w.asked.length = 0
      await typed($, 'install')
      expect(w.asked.filter(one => 'open' in one)).toEqual([{ open: { session: w.sid, setup: true } }])
    }
    expect(w.called).toEqual([])
    await finish($, w, band)
  })

  // Holds incantation C27.
  test('`browser default` opens the page in the default browser even beside a Browser pane', async ($, on) => {
    const w = world(on, { hasPane: true })
    const band = await chat($, w)
    expect((await typed($, ' Browser  DEFAULT ')).text).toBe(OPENED)
    expect(w.called).toEqual([])
    expect(w.asked).toEqual([{ open: { session: w.sid } }])
    await finish($, w, band)
  })

  test('incantation C64: `/incantation install` typed here opens the page on the setup and goes on to the skill; from elsewhere it opens none', async ($, on) => {
    const w = world(on, { hasPane: true })
    const band = await chat($, w)
    await typed($, ' Install ')
    expect(w.asked).toEqual([{ open: { session: w.sid, isInPane: true, setup: true } }])
    w.asked.length = 0
    expect(w.skills).toEqual([{ args: ' Install ', kind: 'composer' }])
    await typed($, 'install', 'bridge')
    expect(w.asked).toEqual([])
    expect(w.skills.length).toBe(2)
    await typed($, 'browser')
    expect(w.asked).toEqual([{ open: { session: w.sid, isInPane: true } }])
    await typed($, 'install')
    expect(w.asked.slice(1)).toEqual([{ open: { session: w.sid, isInPane: true, setup: true } }])
    await finish($, w, band)
  })

  test('incantation C64: with no Browser pane, `/incantation install` opens the default browser on the setup', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await typed($, 'install')
    expect(w.asked).toEqual([{ open: { session: w.sid, setup: true } }])
    expect(w.skills).toEqual([{ args: 'install', kind: 'composer' }])
    expect(w.toasts).toEqual([OPENED])
    await finish($, w, band)
  })

  // Holds incantation C27.
  test('GRIM-326: after `browser default`, Open page and the start of voice open the default browser beside a Browser pane too, until `browser`', async ($, on) => {
    const w = world(on, { hasPane: true })
    const band = await chat($, w)
    expect((await typed($, 'browser default')).text).toBe(OPENED)
    await startVoice($, w)
    await band.press({ key: 'open-page' })
    expect(w.called).toEqual([])
    expect(w.asked).toEqual([{ open: { session: w.sid } }, { started: { session: w.sid } }, { open: { session: w.sid } }, { open: { session: w.sid } }])
    w.asked.length = 0
    expect((await typed($, 'browser')).text).toBe(VOICE_SAYS.beside)
    await band.press({ key: 'open-page' })
    expect(w.asked).toEqual([{ open: { session: w.sid, isInPane: true } }, { open: { session: w.sid, isInPane: true } }])
    await stopVoice(w)
    await finish($, w, band)
  })

  test('claim 5: without one of the pane\'s tools, or when one refuses, the default browser opens once', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    for (const tools of [[PANE_TOOL], [SHOW_TOOL]]) {
      w.tools = tools
      expect((await typed($, 'browser')).text).toBe(OPENED)
    }
    expect(w.called).toEqual([])
    expect(w.asked).toEqual([{ open: { session: w.sid } }, { open: { session: w.sid } }])
    w.tools = [PANE_TOOL, SHOW_TOOL]
    for (const tool of w.tools) {
      w.refuses = tool
      w.asked.length = 0
      expect((await typed($, 'browser')).text).toBe(OPENED)
      expect(w.asked).toEqual([{ open: { session: w.sid, isInPane: true } }, { open: { session: w.sid } }])
    }
    await finish($, w, band)
  })

  // Holds incantation C27.
  test('S5: `browser` counts when it was typed at this computer, over Remote Control it answers with the link for a phone, all else is the skill\'s, and an older service is told of', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    expect((await typed($, 'browser', 'peer')).text).toBe(BROWSER_SAYS.elsewhere)
    expect(w.asked).toEqual([])
    w.paneKey = PANE_KEY
    for (const command of ['browser', 'browser default']) {
      w.asked.length = 0
      const { text } = await typed($, command, 'bridge')
      expect(text).toContain(JOIN)
      expect(text).toContain(PHONE_COMMAND_SAYS.away)
      // The phone's Start listening then starts voice in this chat, and nothing opens on the computer.
      expect(w.asked).toEqual([{ isThere: { session: w.sid, isSent: true } }])
      expect(w.phones.at(-1)).toEqual({ link: {}, proof: { nonce: NONCE, mac: hmacSha256Hex(keyOf(PANE_KEY)!, phoneMessage(NONCE, 'link')) } })
    }
    expect(w.store.has('voicePageInDefault')).toBe(false)
    w.room = { isOn: false, phones: [] }
    expect((await typed($, 'browser', 'bridge')).text).toBe(PHONE_COMMAND_SAYS.noLink)
    w.asked.length = 0
    expect((await typed($, 'browser', 'sdk')).text).toBe(OPENED)
    for (const args of ['', 'mute', 'browser now', 'browser defaults', 'observe browser']) await typed($, args)
    expect(w.skills.map((one: any) => one.args)).toEqual(['', 'mute', 'browser now', 'browser defaults', 'observe browser'])
    w.isOld = true
    expect((await typed($, 'browser')).text).toBe(BROWSER_SAYS.updating)
    await finish($, w, band)
  })

  test('incantation C171: `browser sign-out` typed here or over Remote Control asks the service to end every kept sign-in, and from elsewhere does nothing', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    w.asked.length = 0
    expect((await typed($, 'browser sign-out', 'peer')).text).toBe(BROWSER_SAYS.elsewhere)
    expect(w.asked).toEqual([])
    for (const kind of ['composer', 'sdk', 'bridge']) {
      w.asked.length = 0
      expect((await typed($, 'browser sign-out', kind)).text).toBe(SIGNED_OUT)
      expect(w.asked).toEqual([{ signOut: { session: w.sid } }])
    }
    expect(w.skills).toEqual([])
    w.noAnswer = true
    expect((await typed($, 'browser sign-out')).text).toContain('did not pass the call on to the Brigade service')
    w.noAnswer = false
    w.isOld = true
    expect((await typed($, 'browser sign-out')).text).toBe(BROWSER_SAYS.updating)
    await finish($, w, band)
  })

  test('incantation C172: beside the chat too, the command says that the port is busy', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    w.tools = [PANE_TOOL, SHOW_TOOL]
    w.beside = 'The port is busy.'
    expect((await typed($, 'browser')).text).toBe(`${VOICE_SAYS.beside} The port is busy.`)
    await finish($, w, band)
  })

  // Claim 10 is two tests (GRIM-237): each simulated second costs real time, as the band reads four
  // times a second, and as one test the claim took nearly all of the 5 s a test had then on Windows CI.
  test('Hide takes the band away while a page is open, also through a reload', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    const isDrawn = async () => (await band.find({ key: 'mic-band' })) !== undefined
    await startVoice($, w)
    await band.press({ key: 'hide-band' })
    expect([await isDrawn(), w.toasts]).toEqual([true, [OPENED, VOICE_SAYS.notHidden]])
    w.isThere = true
    await band.press({ key: 'hide-band' })
    expect([await isDrawn(), Object.keys(w.asked.at(-1)!)]).toEqual([false, ['isThere']])
    await goOn(w, 12_000)
    expect(await isDrawn()).toBe(false)
    // A reload: voice goes on and has not started. The module is bare for a while, as in GRIM-181's test.
    const { end, sid } = w
    w.sid = '0b8f2c1e-0000-4000-8000-777777777777'
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    await goOn(w, 2000)
    w.sid = sid
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    w.asked.length = 0
    await goOn(w, 6000)
    end?.()
    expect([await isDrawn(), w.asked.some(one => 'started' in one), w.asked.some(one => 'isThere' in one), w.asked.some(one => 'open' in one)]).toEqual([false, true, true, false])
    await stopVoice(w)
    await finish($, w, band)
  })

  test('a hidden band is back once the page has gone, and when voice starts', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    const isDrawn = async () => (await band.find({ key: 'mic-band' })) !== undefined
    await startVoice($, w)
    w.isThere = true
    await band.press({ key: 'hide-band' })
    expect(await isDrawn()).toBe(false)
    w.isThere = false
    await goOn(w, 6000)
    expect(await isDrawn()).toBe(true)
    w.isThere = true
    await band.press({ key: 'hide-band' })
    expect(await isDrawn()).toBe(false)
    await stopVoice(w)
    await startVoice($, w)
    expect(await isDrawn()).toBe(true)
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C26.
  test('GRIM-828: a press of Hide in one chat hides the band in every other, also in one opened after it, and the page\'s end brings it back', async ($, on) => {
    const w = world(on)
    w.isThere = true
    // Another chat pressed Hide before this one was opened, and the listener runs.
    w.files.set(HIDDEN, 'hidden')
    // Held back, that press is not known yet: the band waits for it and is not drawn first.
    let letGo = () => {}
    w.heldRead = new Promise<void>(done => void (letGo = done))
    w.files.set(LEVELS, `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
    const band = await chat($, w)
    const isDrawn = async () => (await band.find({ key: 'mic-band' })) !== undefined
    expect(await isDrawn()).toBe(false)
    letGo()
    w.heldRead = undefined
    // The chat is new, and the service does not answer it yet.
    w.noAnswer = true
    await goOn(w, 2000)
    expect(await isDrawn()).toBe(false)
    w.noAnswer = false
    await goOn(w, 6000)
    expect([await isDrawn(), w.files.get(HIDDEN)]).toEqual([false, 'hidden'])
    // No answer is no word for the other chats: this one alone draws its band, until there is an answer.
    w.noAnswer = true
    await goOn(w, 12_000)
    expect([await isDrawn(), w.files.get(HIDDEN)]).toEqual([true, 'hidden'])
    w.noAnswer = false
    await goOn(w, 2000)
    expect(await isDrawn()).toBe(false)
    // A press while this chat still draws its band for want of an answer holds at once.
    w.noAnswer = true
    await goOn(w, 12_000)
    expect(await isDrawn()).toBe(true)
    w.noAnswer = false
    await band.press({ key: 'hide-band' })
    await w.clock.advance(250)
    await w.clock.settle()
    expect(await isDrawn()).toBe(false)
    w.isThere = false
    await goOn(w, 6000)
    expect([await isDrawn(), w.files.get(HIDDEN)]).toEqual([true, 'shown'])
    // A press in another chat takes away a band that is drawn here.
    w.isThere = true
    w.files.set(HIDDEN, 'hidden')
    await goOn(w, 1000)
    expect(await isDrawn()).toBe(false)
    w.files.set(HIDDEN, 'shown')
    await goOn(w, 1000)
    expect(await isDrawn()).toBe(true)
    // The page's end is every chat's: this one's own press says it to the others.
    await band.press({ key: 'hide-band' })
    expect([await isDrawn(), w.files.get(HIDDEN)]).toEqual([false, 'hidden'])
    await stopVoice(w)
    await finish($, w, band)
  })

  test('S5: a band on a phone has no Open page and no Hide', async ($, on) => {
    const w = world(on)
    w.files.set(HIDDEN, 'hidden') // a press at the computer hides nothing on a phone
    w.isThere = true
    const band = await chat($, w, 'mobile')
    w.files.set(LEVELS, `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
    await pass(w, 2250)
    expect(await band.find({ key: 'mic-toggle' })).toBeDefined()
    expect(await band.find({ key: 'open-page' })).toBeUndefined()
    expect(await band.find({ key: 'hide-band' })).toBeUndefined()
    await finish($, w, band)
  })

  test('claim 3: a press on the page runs the skill once, in its own chat alone, and an old one runs nothing', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    const ask = (chatId: string, at = w.clock.now()) => w.files.set(START, `${at} ${chatId}\n`)
    ask('0b8f2c1e-0000-4000-8000-999999999999')
    await pass(w, 2250)
    ask(w.sid, w.clock.now() - 10_001)
    await pass(w, 2250)
    expect(w.skills).toEqual([])
    // It has opened no page: the installed app lists it, and that is enough (incantation C173).
    ask(w.sid)
    await pass(w, 2250)
    expect(w.skills).toEqual([{ args: '', kind: 'plugin' }])
    await pass(w, 5000)
    expect(w.skills.length).toBe(1)
    // Incantation C177: after a clear this window holds another chat, and the one before may be open in a second window.
    const before = w.sid
    w.sid = '0b8f2c1e-0000-4000-8000-888888888888'
    ask(before)
    await pass(w, 2250)
    expect(w.skills.length).toBe(1)
    ask(w.sid)
    await pass(w, 2250)
    expect(w.skills.length).toBe(2)
    // It opens the first one again, so it takes that one's start again.
    w.sid = before
    ask(before)
    await pass(w, 2250)
    expect(w.skills.length).toBe(3)
    await finish($, w, band)
  })

  /** A press on the page for this chat, which its next beats take. */
  async function pressed(w: World) {
    const at = Number(w.clock.now())
    w.files.set(START, `${at} ${w.sid}\n`)
    await pass(w, 2250)
    return at
  }
  /** The engine holds the skill's command until `loads`, as it does behind a busy turn. */
  function held(w: World) {
    const runs: (() => void)[] = []
    w.runsSkill = () => new Promise<void>(run => runs.push(run))
    return async () => {
      runs.shift()!()
      await w.clock.settle()
    }
  }
  const told = (w: World) => w.steps.map(({ is }) => is)

  // Holds incantation C199.
  test('GRIM-877: the chat tells the service each step of a press, once, and nothing more once the listener hands over words', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    const loads = held(w)
    await $.turn.start({ turnId: 'before' } as any)
    expect(w.steps).toEqual([])
    const at = await pressed(w)
    expect(w.steps).toEqual([{ session: w.sid, at, is: 'busy' }])
    // What a subagent asks is not the start's.
    await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {}, agent_id: 'helper' } as any)
    await w.clock.settle()
    expect(told(w)).toEqual(['busy'])
    await $.turn.complete({ turnId: 'before', answer: 'Done.' } as any)
    await loads()
    await $.turn.start({ turnId: 'start' } as any)
    await $.tool.call({ tool: 'Read', file_path: 'SKILL.md' } as any)
    await w.clock.settle()
    expect(told(w)).toEqual(['busy', 'taken'])
    await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as any)
    await $.tool.call({ tool: 'Read', file_path: 'beside.md' } as any)
    await w.clock.settle()
    expect(told(w)).toEqual(['busy', 'taken', 'asking'])
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle()
    expect(told(w)).toEqual(['busy', 'taken', 'asking', 'taken', 'starting'])
    await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
    await hear(w, 'ready\n')
    await stopVoice(w)
    expect(told(w).length).toBe(5)
    expect(w.steps.every(one => one.session === w.sid && one.at === at)).toBe(true)
    await finish($, w, band)
  })

  // Holds incantation C199.
  test('GRIM-877: a start fails when its turn ends with no listener, when the listener ends first, when the command cannot run and when the chat ends', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    const loads = held(w)
    const startTurn = async () => {
      await loads()
      await $.turn.start({ turnId: 'start' } as any)
    }
    await pressed(w)
    await $.turn.start({ turnId: 'other' } as any)
    await $.turn.complete({ turnId: 'other', answer: 'Done.' } as any)
    await w.clock.settle()
    expect(told(w)).toEqual(['taken', 'busy', 'taken'])
    await startTurn()
    await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
    await w.clock.settle()
    expect(told(w).slice(3)).toEqual(['failed'])
    w.steps = [{ is: 'taken' }, { is: 'failed' }] as any
    await pressed(w)
    await startTurn()
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await hear(w, 'listener error device\n')
    expect(told(w).slice(2)).toEqual(['taken', 'starting', 'failed'])
    await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
    w.runsSkill = () => Promise.reject(new Error('the engine fell over'))
    await pressed(w)
    expect(told(w).slice(5)).toEqual(['taken', 'failed'])
    w.runsSkill = undefined
    await pressed(w)
    await finish($, w, band)
    expect(told(w).slice(7)).toEqual(['taken', 'failed'])
  })

  // Holds incantation C201, C203.
  test('GRIM-877: a press opens the mic before the chat has read the skill, and hands over what was heard once it has', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    const loads = held(w)
    await $.turn.start({ turnId: 'before' } as any)
    await pressed(w)
    expect(w.scripts).toEqual(['press check', 'press start'])
    expect(w.order.slice(0, 5)).toEqual(['take', 'press check', 'stands?', 'press start', 'stands?'])
    expect(w.steps.map(({ is, isOpen }) => [is, isOpen])).toEqual([['opening', undefined], ['busy', true]])
    expect(w.skills).toEqual([{ args: 'pressed', kind: 'plugin' }])
    await $.turn.complete({ turnId: 'before', answer: 'Done.' } as any)
    await w.clock.settle()
    expect(w.scripts.length).toBe(2)
    await loads()
    expect(w.scripts.slice(2)).toEqual(['listen release'])
    expect(w.steps.slice(2).map(({ is, isOpen }) => [is, isOpen])).toEqual([['taken', true], ['ready', true]])
    await hear(w, 'said early: never a yes\nHeard: "run the tests"\nready 42 voice everly\n')
    expect(w.submits).toEqual(['[voice] said early: never a yes · Heard: "run the tests" · ready 42 voice everly'])
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C202.
  test('GRIM-877: what the rules say decides whether a press opens the mic, and plan and don\'t-ask mode take the chat\'s own way', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    const outcomes: unknown[] = []
    const tries = async (verdict: Record<string, unknown>) => {
      w.verdict = verdict
      w.scripts.length = w.skills.length = w.steps.length = 0
      w.answers['press check'] = 'guard late' // no mic is needed to see the way
      await pressed(w)
      outcomes.push([w.scripts.length > 0 ? 'press' : w.skills.length > 0 ? 'chat' : 'none', w.steps.at(-1)?.why])
    }
    for (const verdict of [{ decision: 'ask' }, { decision: 'allow', rule: 'Bash(node:*)' }]) await tries(verdict)
    for (const more of [{ rule: 'Bash(node:*)' }, { setting: 'permissions.x' }, { plugin: 'other' }]) await tries({ decision: 'ask', ...more })
    await tries({ decision: 'deny', rule: 'Bash(node:*)' })
    expect(outcomes).toEqual([['press', 'guard-late'], ['press', 'guard-late'], ...Array(3).fill(['chat', undefined]), ['none', 'rule']])
    // The engine drops a ceiling that a test's hook gives.
    expect([wayOf([{ decision: 'ask', ceiling: 'ask' }], undefined), wayOf([], undefined), wayOf([{ decision: 'allow' }, { decision: 'deny' }], 'plan')]).toEqual(['chat', 'chat', 'deny'])
    expect([...new Set(w.checks)].every(one => /^Bash: node "?[^"]*skills.incantation.scripts.listen\.mjs"? start$/.test(one))).toBe(true)
    outcomes.length = 0
    w.defaultMode = 'plan'
    await tries({ decision: 'ask' })
    await $.classic.UserPromptSubmit({ prompt: 'Hello.', permission_mode: 'default' } as any)
    await tries({ decision: 'ask' })
    await $.classic.Stop({ permission_mode: 'dontAsk' } as any)
    await tries({ decision: 'ask' })
    expect(outcomes.map(one => (one as unknown[])[0])).toEqual(['chat', 'press', 'chat'])
    // An older service keeps no press, so it cannot take one back.
    await $.classic.Stop({ permission_mode: 'default' } as any)
    outcomes.length = 0
    await tries({ decision: 'ask' })
    w.isOld = true
    await tries({ decision: 'ask' })
    expect(outcomes.map(one => (one as unknown[])[0])).toEqual(['press', 'chat'])
    await finish($, w, band)
  })

  // Holds incantation C202.
  test('GRIM-877: a press that was taken back opens no mic, and closes one that opened meanwhile', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    w.stands = [false]
    await pressed(w)
    expect([w.scripts, w.skills, w.steps]).toEqual([[], [], []])
    w.stands = [true, false]
    await pressed(w)
    expect(w.scripts).toEqual(['press check'])
    w.scripts.length = 0
    w.stands = [true, true, false]
    await pressed(w)
    expect(w.scripts).toEqual(['press check', 'press start', 'listen stop chat'])
    expect(w.skills).toEqual([])
    w.end?.()
    await w.clock.settle()
    // The chat's own way: its skill was asked to run already, so the listener's command is what is refused.
    w.hasShell = false
    await pressed(w)
    await $.turn.start({ turnId: 'start' } as any)
    w.stands = [false]
    const refused = (await $.tool.call({ tool: 'Bash', command: LISTEN } as any)) as any
    expect(String(refused.deny)).toMatch(/^start-withdrawn: .* NEXT: /)
    await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
    await startVoice($, w)
    expect(w.order.at(-1)).toBe('started')
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C206.
  test('GRIM-877: an open mic behind a busy chat shows its band, and closes after 5 minutes', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    const loads = held(w)
    await $.turn.start({ turnId: 'before' } as any)
    await pressed(w)
    expect(w.scripts).toEqual(['press check', 'press start'])
    w.files.set(LEVELS, `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
    await w.clock.advance(2250)
    expect(await band.find({ key: 'mic-toggle' })).toBeDefined()
    w.files.delete(LEVELS)
    w.ahead += 284_000
    await w.clock.advance(3_000)
    expect(w.scripts.length).toBe(2)
    await w.clock.advance(12_000)
    expect(w.scripts.slice(2)).toEqual(['listen stop chat'])
    expect(w.steps.at(-1)).toMatchObject({ is: 'failed', isOpen: true, why: 'busy-limit' })
    w.end?.()
    await loads()
    expect(w.submits).toEqual([])
    expect(w.scripts).not.toContain('listen release')
    await finish($, w, band)
  })

  // Holds incantation C206.
  test('GRIM-877: an open mic closes once the chat was free for 60 seconds and has not read the skill', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    const loads = held(w)
    await $.turn.start({ turnId: 'before' } as any)
    await pressed(w)
    w.ahead += 97_000
    await w.clock.advance(3_000)
    await $.turn.complete({ turnId: 'before', answer: 'Done.' } as any)
    await w.clock.advance(2_000)
    w.ahead += 50_000
    await w.clock.advance(3_000)
    expect(w.scripts).toEqual(['press check', 'press start'])
    await w.clock.advance(7_000)
    expect(w.scripts.slice(2)).toEqual(['listen stop chat'])
    expect(w.steps.at(-1)).toMatchObject({ is: 'failed', why: 'late' })
    w.end?.()
    await loads()
    expect(w.submits).toEqual([])
    await finish($, w, band)
  })

  // Holds incantation C204, C206.
  test('GRIM-877: a listener that ends before the chat is ready tells the page why and the chat nothing, and a chat that ends stops it', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    const loads = held(w)
    for (const [out, why] of [['stopped\n', 'stopped'], ['listener error mic\n', 'mic']] as const) {
      await pressed(w)
      await hear(w, out)
      expect(w.steps.at(-1)).toMatchObject({ is: 'failed', why })
      await loads()
    }
    expect(w.scripts).not.toContain('listen release')
    expect(w.submits).toEqual([])
    w.answers['press start'] = 'listener error busy'
    await pressed(w)
    expect(w.steps.at(-1)).toMatchObject({ is: 'failed', why: 'busy' })
    delete w.answers['press start']
    await pressed(w)
    w.scripts.length = 0
    await band.unmount()
    await $.session.end({ reason: 'clear' } as any)
    await w.clock.settle()
    expect(w.scripts).toEqual(['listen stop chat'])
    w.end?.()
  })

  // Holds incantation C203, C206.
  test('GRIM-877: a reload in the middle keeps the hold and its limit', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    const loads = held(w)
    await $.turn.start({ turnId: 'before' } as any)
    await pressed(w)
    w.ahead += 197_000
    await w.clock.advance(3_000)
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    await $.turn.start({ turnId: 'again' } as any)
    w.ahead += 87_000
    await w.clock.advance(3_000)
    expect(w.scripts).not.toContain('listen stop chat')
    await w.clock.advance(12_000)
    expect(w.scripts).toContain('listen stop chat')
    expect(w.submits).toEqual([])
    w.end?.()
    await loads()
    await finish($, w, band)
  })

  // Holds incantation C203.
  test('GRIM-877: after a reload in the hold the page hears of the open mic again, and the chat gets what was heard', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    w.runsSkill = () => new Promise(() => undefined)
    const at = await pressed(w)
    w.steps.length = 0
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    await w.clock.settle()
    expect(w.steps.at(-1)).toMatchObject({ at, is: 'taken', isOpen: true })
    w.runsSkill = undefined
    await $.command.run({ command: 'grimoire:incantation', args: 'pressed' } as any)
    await w.clock.settle()
    expect(w.scripts.filter(one => one === 'listen release').length).toBe(1)
    await hear(w, 'Heard: "run the tests"\nready 42 voice everly\n')
    expect(w.submits.filter(one => one.includes('run the tests')).length).toBe(1)
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C202.
  test('GRIM-877: in the chat\'s own way a press taken back while a person is asked, or while the mic opens, ends the listener', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    let answer!: () => void
    w.asksFirst = new Promise<void>(done => (answer = done))
    await pressed(w)
    await $.turn.start({ turnId: 'start' } as any)
    const call = $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle()
    w.stands = [false]
    w.answers['listen stop chat'] = '' // it cannot be reached yet
    answer()
    expect(((await call) as any).deny).toBeUndefined()
    await w.clock.settle()
    await w.clock.advance(1000)
    w.answers['listen stop chat'] = 'listener stopped'
    await w.clock.advance(1000)
    const stops = w.scripts.length
    expect(stops).toBeGreaterThan(1)
    await w.clock.advance(5000)
    expect(w.scripts).toEqual(Array(stops).fill('listen stop chat'))
    await hear(w, 'stopped\n')
    await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
    await w.clock.settle()
    expect(w.submits).toEqual(['[voice] stopped'])

    // Once it hands over a line, the service reaches it, and the press is asked about no more.
    w.scripts.length = 0
    await pressed(w)
    await $.turn.start({ turnId: 'again' } as any)
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle() // its wait is there
    await hear(w, 'ready 42 voice everly\n')
    await w.clock.advance(2000)
    await w.clock.settle()
    const asks = w.order.filter(one => one === 'stands?').length
    w.stands = [false]
    await w.clock.advance(5000)
    expect(w.order.filter(one => one === 'stands?').length).toBe(asks)
    expect(w.scripts).toEqual([])
    w.stands = []
    await $.turn.complete({ turnId: 'again', answer: 'Done.' } as any)
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C202.
  test('GRIM-877: a start that seemed to have another listener beside it is refused or ended too when its press is taken back', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    w.claimedAt = Number(w.clock.now()) + 60_000 // a start that was killed left its place, or one is there
    await pressed(w)
    await $.turn.start({ turnId: 'start' } as any)
    w.stands = [false]
    const first = (await $.tool.call({ tool: 'Bash', command: LISTEN } as any)) as any
    expect(String(first.deny)).toMatch(/^start-withdrawn: /)
    w.stands = [true, true, false]
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle()
    expect(w.scripts).toEqual([])
    await w.clock.advance(1000)
    await w.clock.settle()
    expect(w.scripts).toEqual(['listen stop chat'])
    expect(w.order).not.toContain('started')
    await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
    // One that ended by itself, as its turn's end tells: the other chat's listener is left alone.
    w.scripts.length = 0
    w.claimedAt = Number(w.clock.now()) + 60_000
    await pressed(w)
    await $.turn.start({ turnId: 'again' } as any)
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await $.turn.complete({ turnId: 'again', answer: 'Voice is starting in another chat.' } as any)
    w.stands = [false, false, false]
    await w.clock.advance(3000)
    await w.clock.settle()
    expect(told(w).at(-1)).toBe('failed')
    expect(w.scripts).toEqual([])
    w.stands = []
    await finish($, w, band)
  })

  // Holds incantation C202.
  test('GRIM-877: a start that a person allows after another chat\'s voice came on holds nothing and stops nothing', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    let answer!: () => void
    w.asksFirst = new Promise<void>(done => (answer = done))
    await pressed(w)
    await $.turn.start({ turnId: 'start' } as any)
    const call = $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle()
    w.statusAt = Number(w.clock.now()) + 60_000 // another chat's listener
    w.stands = [false]
    answer()
    expect(((await call) as any).deny).toBeUndefined()
    await w.clock.advance(5000)
    await w.clock.settle()
    expect(w.scripts).toEqual([])
    expect(told(w).at(-1)).toBe('ready')
    w.outs.push('Heard: "for the other chat"\n')
    w.wake?.()
    await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
    await w.clock.settle()
    expect(w.submits).toEqual([])
    await finish($, w, band)
  })

  // Holds incantation C202.
  test('GRIM-877: a start whose listener never answers failed by itself, so no other voice is stopped for it', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await pressed(w)
    await $.turn.start({ turnId: 'start' } as any)
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    for (let look = 0; look < 3; look++) {
      await w.clock.settle()
      await hear(w, 'listener error ended\n')
      if (look === 2) w.stands = [false, false, false] // the report of the failure ends the press in the service
      await w.clock.advance(2000 * 2 ** look)
    }
    await w.clock.settle()
    expect(told(w).at(-1)).toBe('failed')
    expect(w.scripts).toEqual([])
    await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
    await finish($, w, band)
  })

  // Holds incantation C202.
  test('GRIM-877: a press whose chat never ran the listener does not refuse a start that the person types later', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await pressed(w)
    await $.turn.start({ turnId: 'start' } as any)
    await $.turn.complete({ turnId: 'start', answer: 'Not now.' } as any)
    w.stands = [false]
    const later = (await $.tool.call({ tool: 'Bash', command: LISTEN } as any)) as any
    expect(later.deny).toBeUndefined()
    await w.clock.advance(2000)
    expect(w.scripts).toEqual([])
    w.stands = []
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C201, C206.
  test('GRIM-877: a typed start that a person allows after a press opened the mic leaves the hold and its limits as they are', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    const loads = held(w)
    let answer!: () => void
    w.asksFirst = new Promise<void>(done => (answer = done))
    w.verdict = { decision: 'allow' } // the engine asks the same of the test's own call
    await $.turn.start({ turnId: 'typed' } as any)
    const call = $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle()
    await pressed(w)
    expect(w.scripts).toEqual(['press check', 'press start'])
    answer()
    expect(((await call) as any).deny).toBeUndefined()
    await $.turn.complete({ turnId: 'typed', answer: 'Done.' } as any)
    await loads()
    expect(w.scripts.slice(2)).toEqual(['listen release'])
    await hear(w, 'Heard: "run the tests"\n')
    expect(w.submits).toEqual(['[voice] Heard: "run the tests"'])
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C201.
  test('GRIM-877: a typed start that took the place while the press was opening holds voice, and the press is over', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    let opens!: (said: string) => void
    w.answers['press start'] = () => new Promise<string>(done => (opens = done))
    await pressed(w)
    w.verdict = { decision: 'allow' } // the engine asks the same of the test's own call
    await $.turn.start({ turnId: 'typed' } as any)
    expect(((await $.tool.call({ tool: 'Bash', command: LISTEN } as any)) as any).deny).toBeUndefined()
    opens('listener error busy')
    await w.clock.settle()
    expect(told(w).at(-1)).toBe('ready')
    expect(w.skills).toEqual([])
    await $.turn.complete({ turnId: 'typed', answer: 'Done.' } as any)
    await hear(w, 'Heard: "run the tests"\n')
    expect(w.submits).toEqual(['[voice] Heard: "run the tests"'])
    await stopVoice(w)
    await finish($, w, band)
  })

  // Holds incantation C202.
  test('GRIM-877: each form and shell of the command counts, a mode this version does not know takes the chat\'s way, and so does a check that fails', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    w.shells = ['Bash', 'PowerShell']
    const band = await chat($, w)
    w.answers['press check'] = 'guard late'
    const tries = async () => {
      w.scripts.length = w.skills.length = w.steps.length = 0
      await pressed(w)
      return w.scripts.length > 0 ? 'press' : w.skills.length > 0 ? 'chat' : 'none'
    }
    const ASK = { decision: 'ask' }
    w.verdict = () => ASK
    expect(await tries()).toBe('press')
    w.verdict = tool => (tool === 'PowerShell' ? { decision: 'deny' } : ASK)
    expect(await tries()).toBe('none')
    w.verdict = (_tool, command) => (command.includes('"') ? ASK : { decision: 'deny' })
    expect(await tries()).toBe('none')
    w.verdict = () => {
      throw new Error('no answer')
    }
    expect(await tries()).toBe('chat')
    w.verdict = ASK
    await $.classic.Stop({ permission_mode: 'someNewMode' } as any)
    expect(await tries()).toBe('chat')
    await finish($, w, band)
  })

  // Holds incantation C203, C206.
  test('GRIM-877: a listener that does not take the release, or a skill that did not load, closes the mic', async ($, on) => {
    const w = world(on)
    w.hasShell = true
    const band = await chat($, w)
    w.answers['listen release'] = ''
    await pressed(w)
    await w.clock.settle()
    expect(w.scripts).toEqual(['press check', 'press start', 'listen release', 'listen release', 'listen stop chat'])
    w.end?.()
    await w.clock.settle()
    w.scripts.length = 0
    w.runsSkill = async () => 'Another plugin answered.'
    await pressed(w)
    await w.clock.settle()
    expect(w.scripts).toEqual(['press check', 'press start', 'listen stop chat'])
    expect(told(w).at(-1)).toBe('failed')
    expect(w.submits).toEqual([])
    w.end?.()
    await finish($, w, band)
  })

  // Holds incantation C199.
  test('GRIM-877: a listener that never answers fails the start after its third look, and the next press starts again', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    const starts = async () => {
      await pressed(w)
      await $.turn.start({ turnId: 'start' } as any)
      await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
      await $.turn.complete({ turnId: 'start', answer: 'Done.' } as any)
      await w.clock.settle()
    }
    const misses = async () => {
      await hear(w, 'listener error ended\n')
      await pass(w, 2250)
      await hear(w, 'listener error ended\n')
      await pass(w, 4250)
    }
    await starts()
    await misses()
    expect(told(w)).toEqual(['taken', 'starting'])
    await hear(w, 'listener error ended\n')
    expect(told(w)).toEqual(['taken', 'starting', 'failed'])
    await starts()
    expect(w.skills.length).toBe(2)
    expect(told(w).slice(3)).toEqual(['taken', 'starting'])
    await hear(w, 'ready\n')
    await stopVoice(w)
    await pass(w, 10_000) // the first listener's waits notice that they are over
    expect(told(w).length).toBe(5)
    await starts()
    await misses()
    await hear(w, 'listener error ended\n')
    await pass(w, 10_000)
    await pressed(w)
    await finish($, w, band)
    expect(told(w).slice(5)).toEqual(['taken', 'starting', 'failed', 'taken', 'failed'])
  })

  test('each heard line goes to the service once, in order, when the chat takes the turn, and the end of voice says so', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await startVoice($, w)
    await hear(w, 'Heard: "Look at \\"the\\" tide table, C:\\\\tides."\nHeard (after reply): "and the planner"\ntiming: wait 12 stt 340\nplays 1\n')
    expect(w.submits.length).toBe(1)
    expect(w.heard).toEqual([
      { session: w.sid, text: '[voice] Look at "the" tide table, C:\\tides.' },
      { session: w.sid, text: '[voice] and the planner' },
    ])
    await hear(w, 'interrupted\nHeard: "and the pier"\nmic-muted\n')
    expect(w.heard.slice(2)).toEqual([{ session: w.sid, text: '[voice] and the pier' }])
    w.heard.length = 2
    await hear(w, 'mic-muted\n')
    await hear(w, 'dropped 2\n')
    expect(w.heard.length).toBe(2)
    await stopVoice(w)
    expect(w.heard.slice(2)).toEqual([{ session: w.sid, ended: true }])
    await finish($, w, band)
  })

  test('after a service restart the holding chat sends started once and the same line again, and the line after it goes once', async ($, on) => {
    const w = world(on)
    w.pageKey = 'a'.repeat(64)
    const band = await chat($, w)
    await startVoice($, w)
    w.holds = 'nobody' // the service has started again
    w.order.length = 0
    await hear(w, 'Heard: "first after"\n')
    await hear(w, 'Heard: "second"\n')
    expect(w.order).toEqual(['heard [voice] first after', 'started', 'heard [voice] first after', 'heard [voice] second'])
    expect(w.asked.at(-1)).toEqual({ started: { session: w.sid, pageKey: w.pageKey } })
    await stopVoice(w)
    await finish($, w, band)
  })

  test('a started that does not take drops the line, the next line tries once more, and an ended with no holder sends no started', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await startVoice($, w)
    w.holds = 'nobody'
    w.taking = false
    w.order.length = 0
    await hear(w, 'Heard: "lost"\n')
    await hear(w, 'Heard: "also lost"\n')
    expect(w.order).toEqual(['heard [voice] lost', 'started', 'heard [voice] lost', 'heard [voice] also lost', 'started', 'heard [voice] also lost'])
    w.startRefused = true
    w.order.length = 0
    await hear(w, 'Heard: "start refused"\n')
    expect(w.order).toEqual(['heard [voice] start refused', 'started'])
    w.order.length = 0
    await stopVoice(w)
    expect(w.order).toEqual(['ended'])
    await finish($, w, band)
  })

  test('with another chat holding voice, the relay sends nothing more and never takes it back', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await startVoice($, w)
    w.holds = 'another chat'
    w.order.length = 0
    await hear(w, 'Heard: "not mine to show"\n')
    await hear(w, 'Heard: "nor this"\n')
    expect(w.order).toEqual(['heard [voice] not mine to show', 'heard [voice] nor this'])
    expect(w.submits.length).toBe(2) // the chat still gets every turn
    await stopVoice(w)
    await finish($, w, band)
  })

  test('a turn refused twice sends its lines once it is taken, and one dropped after its last try sends none', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await startVoice($, w)
    w.refuse = 2
    await hear(w, 'Heard: "first"\n')
    expect(w.heard).toEqual([])
    await pass(w, 1000)
    expect(w.heard).toEqual([])
    await pass(w, 1000)
    expect(w.heard).toEqual([{ session: w.sid, text: '[voice] first' }])
    w.refuse = 1000
    await hear(w, 'Heard: "never taken"\n')
    for (let n = 0; n < 21; n++) await pass(w, 1000)
    expect(w.submits.filter(text => text.includes('never taken')).length).toBe(20)
    expect(w.heard).toEqual([{ session: w.sid, text: '[voice] first' }])
    w.refuse = 0
    await stopVoice(w)
    await finish($, w, band)
  })

  test('lines heard while the chat works go when they ride a tool result', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await startVoice($, w)
    await $.turn.start({ text: '', turnId: 't1' } as any)
    await hear(w, 'Heard: "while you work"\n')
    expect(w.heard).toEqual([])
    const r: any = await $.tool.call({ tool: 'Bash', command: 'ls' } as any)
    expect(String(r.context)).toContain('while you work')
    await w.clock.settle()
    expect(w.heard).toEqual([{ session: w.sid, text: '[voice] while you work' }])
    await $.turn.complete({ turnId: 't1', reason: 'answer', answer: '', durationMs: 1, isAborted: false } as any)
    await stopVoice(w)
    await finish($, w, band)
  })

  test('whatever the service does, every heard turn reaches the chat', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    await startVoice($, w)
    for (const service of ['errs', 'throws', 'gone'] as const) {
      w.service = service
      await hear(w, `Heard: "said while the service ${service}"\n`)
      expect(w.submits.at(-1)).toBe(`[voice] Heard: "said while the service ${service}"`)
    }
    w.service = 'answers'
    await hear(w, 'Heard: "and after"\n')
    expect(w.submits.at(-1)).toBe('[voice] Heard: "and after"')
    expect(w.heard.at(-1)).toEqual({ session: w.sid, text: '[voice] and after' })
    await stopVoice(w)
    await finish($, w, band)
  })
})
