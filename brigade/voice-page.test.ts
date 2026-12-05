import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { levelsFile, startFile } from './mic-view.ts'
import { PANE_TOOL, SHOW_TOOL, VOICE_SAYS } from './voice-page.ts'

// The Incantation page in a browser, as the owner meets it in a chat
// (docs/spec/0028-voice-page-in-a-browser.md): voice starts, the band is drawn, its button is
// pressed, a command is typed, and the page asks for a start. The Brigade service is a script of
// answers. Runs under `claude plugin test .`. The claim numbers are the spec's S9.

const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
const SEP = ON_WINDOWS ? '\\' : '/'
const HOME = ON_WINDOWS ? 'C:\\Work\\owner' : '/work/owner'
const CONFIG = `${HOME}${SEP}.claude`
const LEVELS = levelsFile(HOME)
const START = startFile(HOME)
const SERVER = 'plugin:grimoire:brigade'
const LINK = 'http://127.0.0.1:50000/#the-one-time-code'
const OPENED = 'Opened the Incantation page in your browser.'
const SAFE_PATH = ON_WINDOWS ? 'C:\\Windows\\System32' : '/usr/bin:/bin'
const ROOT = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '').replace(/\/$/, '')
const LISTEN = `node "${ROOT}/skills/incantation/scripts/listen.mjs" start`

const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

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
    said: OPENED,
    isOld: false, // the service is an older one
    asked: [] as Record<string, unknown>[], // what the service was asked, without the config folder
    called: [] as Record<string, unknown>[], // what the app's tools were called with
    skills: [] as object[], // the commands that went on to the skill
    toasts: [] as string[],
    end: undefined as undefined | (() => void), // ends the listener
  }
  w.clock = mock.clock(on)
  on('env.get', (_$, e: any) => ({ value: e.name === 'USERPROFILE' || e.name === 'HOME' ? HOME : e.name === 'PATH' ? SAFE_PATH : e.name === 'OS' && ON_WINDOWS ? 'Windows_NT' : undefined }))
  on('session.id', () => ({ value: w.sid }) as any)
  on('classic.SessionStart', () => ({}))
  on('session.start', (_$, e: any) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: w.sid }))
  on('turn.complete', () => ({ text: '' }))
  on('fs.read', (_$, e: any) => (w.files.has(e.path) ? { value: w.files.get(e.path) } : { deny: 'ENOENT: no such file or directory' }) as any)
  on('fs.stat', () => ({ deny: 'ENOENT: no such file or directory' }) as any)
  on('store.get', (_$, e: any) => ({ value: w.store.get(e.key) }) as any)
  on('store.set', (_$, e: any) => {
    w.store.set(e.key, e.value)
    return { value: undefined } as any
  })
  on('process.spawn', async function* () {
    await new Promise<void>(done => (w.end = done))
    yield { stream: 'stdout', text: 'stopped\n' }
    return { value: { code: 0, signal: null } } as any
  })
  on('prompt.submit', (_$, e: any) => ({ text: e.text }))
  on('tool.list', () => ({ value: w.tools.map(name => ({ name, description: '', mcp: true })) }) as any)
  on('tool.call', (_$, e: any) => {
    if (e.tool !== PANE_TOOL && e.tool !== SHOW_TOOL) return { result: { stdout: 'ok' } } as any
    w.called.push({ tool: e.tool, ...(e.url === undefined ? {} : { url: e.url }), ...(e.pane === undefined ? {} : { pane: e.pane }) })
    return (e.tool === w.refuses ? { deny: 'no' } : { result: 'ok' }) as any
  })
  on('mcp.connect', () => ({ value: { isConnected: true, server: SERVER } }) as any)
  on('mcp.call', (_$, e: any) => {
    const { config, voice } = e.args.engine ?? {}
    if (voice === undefined) return { value: { content: [{ type: 'text', text: '{}' }], isError: false } } as any
    expect([e.server, e.tool, config]).toEqual([SERVER, 'status', CONFIG])
    w.asked.push(voice)
    const given = w.isOld ? { members: [] } : (voice.started ?? voice.isThere) ? { isThere: w.isThere } : voice.open.isInPane ? { link: LINK } : { said: w.said }
    return { value: { content: [{ type: 'text', text: JSON.stringify(given) }], isError: false } } as any
  })
  on('command.run', { command: 'grimoire:incantation' }, (_$, e: any) => {
    w.skills.push({ args: e.args, kind: e.origin?.kind })
    return { text: '' }
  })
  on('ui.toast', (_$, e: any) => {
    w.toasts.push(String(e.text))
    return { value: undefined } as any
  })
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({ key: 'engine' } as any) as any)
  return w
}
type World = ReturnType<typeof world>

// A short real-time wait for steps that no timer holds.
const settle = () => new Promise<void>(done => setTimeout(done, 40))
async function pass(w: World, ms: number) {
  await w.clock.advance(ms)
  await settle()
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
  w.files.set(LEVELS, `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
  await pass(w, 2250)
}
async function stopVoice(w: World) {
  w.files.delete(LEVELS)
  w.end?.()
  await settle()
  await pass(w, 2250)
}
async function finish($: any, w: World, band: any) {
  await band.unmount()
  await $.session.end({ reason: 'other' } as any)
  await settle()
}

describe('the Incantation page', () => {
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

  test('claim 5: in Claude Desktop the page opens in the Browser pane, which is then shown, and no browser is asked for', async ($, on) => {
    const w = world(on, { hasPane: true })
    const band = await chat($, w)
    await startVoice($, w)
    expect(w.asked).toEqual([{ started: { session: w.sid } }, { open: { session: w.sid, isInPane: true } }])
    expect(w.called).toEqual([{ tool: PANE_TOOL, url: LINK }, { tool: SHOW_TOOL, pane: 'preview' }])
    expect((await typed($, 'browser')).text).toBe(VOICE_SAYS.beside)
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

  test('S5: `browser` counts when it was typed at this computer, all else is the skill\'s, and an older service is told of', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    expect((await typed($, 'browser', 'bridge')).text).toBe('Type it on the computer: it opens a browser there.')
    expect(w.asked).toEqual([])
    expect((await typed($, 'browser', 'sdk')).text).toBe(OPENED)
    for (const args of ['', 'mute', 'browser now', 'observe browser']) await typed($, args)
    expect(w.skills.map((one: any) => one.args)).toEqual(['', 'mute', 'browser now', 'observe browser'])
    w.isOld = true
    expect((await typed($, 'browser')).text).toBe('The Brigade service is being updated. Try again when no member is running.')
    await finish($, w, band)
  })

  test('0029 claim 10: Hide takes the band away while a page is open, also through a reload, and it is back once the page has gone and when voice starts', async ($, on) => {
    const w = world(on)
    const band = await chat($, w)
    const isDrawn = async () => (await band.find({ key: 'mic-band' })) !== undefined
    const goOn = async (ms: number) => {
      for (let i = 0; i < ms; i += 1000) {
        w.files.set(LEVELS, `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
        await pass(w, 1000)
      }
    }
    await startVoice($, w)
    await band.press({ key: 'hide-band' })
    expect([await isDrawn(), w.toasts]).toEqual([true, [VOICE_SAYS.notHidden]])
    w.isThere = true
    await band.press({ key: 'hide-band' })
    expect([await isDrawn(), Object.keys(w.asked.at(-1)!)]).toEqual([false, ['isThere']])
    await goOn(12_000)
    expect(await isDrawn()).toBe(false)
    // A reload: voice goes on and has not started. The module is bare for a while, as in GRIM-181's test.
    const { end, sid } = w
    w.sid = '0b8f2c1e-0000-4000-8000-777777777777'
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    await goOn(2000)
    w.sid = sid
    await $.session.start({ cwd: HOME, surface: null, isInteractive: false } as any)
    w.asked.length = 0
    await goOn(6000)
    end?.()
    expect([await isDrawn(), w.asked.some(one => 'started' in one), w.asked.some(one => 'isThere' in one), w.asked.some(one => 'open' in one)]).toEqual([false, true, true, false])
    w.isThere = false
    await goOn(6000)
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

  test('S5: a band on a phone has no Open page and no Hide', async ($, on) => {
    const w = world(on)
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
    ask(w.sid)
    await pass(w, 2250)
    expect(w.skills).toEqual([]) // this chat has opened no page
    await typed($, 'browser')
    ask('0b8f2c1e-0000-4000-8000-999999999999')
    await pass(w, 2250)
    ask(w.sid, w.clock.now() - 10_001)
    await pass(w, 2250)
    expect(w.skills).toEqual([])
    ask(w.sid)
    await pass(w, 2250)
    expect(w.skills).toEqual([{ args: '', kind: 'plugin' }])
    await pass(w, 5000)
    expect(w.skills.length).toBe(1)
    // After a clear the page still names the chat by its old id.
    const before = w.sid
    w.sid = '0b8f2c1e-0000-4000-8000-888888888888'
    ask(before)
    await pass(w, 2250)
    expect(w.skills.length).toBe(2)
    await finish($, w, band)
  })
})
