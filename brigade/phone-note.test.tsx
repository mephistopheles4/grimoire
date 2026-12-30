import { describe, expect, mock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { test } from './test-kit.ts'
import { isPhoneOpen, phoneFile, phoneLink } from './mic-view.ts'
import { ON_NOTE, PHONE_NOTE_MS } from './phone-note.tsx'

// Multiplayer in a chat (docs/spec/incantation/03-modules.md): run/network appears, changes and goes, as
// the Brigade service writes it. The mod draws nothing for it, and the chat that holds voice gets one note.
// Runs under `claude plugin test .`, with the files in memory and the test's clock.

const ABOVE = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const
const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
const HOME = ON_WINDOWS ? 'C:\\Work\\owner' : '/work/owner'
const PHONE = phoneFile(HOME)
const LINK = 'https://192.168.1.23:47613/'

const SAFE_PATH = ON_WINDOWS ? 'C:\\Windows\\System32' : '/usr/bin:/bin'
const ROOT = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '').replace(/\/$/, '')
const LISTEN = `node "${ROOT}/skills/incantation/scripts/listen.mjs" start`

function world(on: On, serviceAnswers = false) {
  const w = { files: new Map<string, string>(), notes: [] as string[], end: undefined as undefined | (() => void), clock: undefined as unknown as ReturnType<typeof mock.clock> }
  w.clock = mock.clock(on)
  on('env.get', (_$, e: any) => ({ value: e.name === 'USERPROFILE' || e.name === 'HOME' ? HOME : e.name === 'PATH' ? SAFE_PATH : e.name === 'OS' && ON_WINDOWS ? 'Windows_NT' : undefined }))
  on('session.id', () => ({ value: '0b8f2c1e-0000-4000-8000-0000000000b1' }) as any)
  on('session.end', () => ({ sessionId: '0b8f2c1e-0000-4000-8000-0000000000b1' }) as any)
  on('classic.SessionStart', () => ({}))
  on('session.start', (_$, e: any) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('prompt.submit', (_$, e: any) => ({ text: e.text }))
  on('fs.stat', () => ({ deny: 'ENOENT: no such file or directory' }) as any)
  on('fs.write', (_$, e: any) => {
    w.files.set(e.path, String(e.text))
    return { value: undefined } as any
  })
  on('session.append', async ($, e: any, next: any) => {
    for (const block of e.message?.content ?? []) w.notes.push(String(block.text))
    return next(e)
  })
  // The voice listener, which this chat starts: it runs until the test ends it.
  on('process.spawn', async function* () {
    await new Promise<void>(done => (w.end = done))
    yield { stream: 'stdout', text: 'stopped\n' }
    return { value: { code: 0, signal: null } } as any
  })
  on('tool.call', () => ({ result: { stdout: 'ok' } }) as any)
  on('mcp.connect', () => ({ value: serviceAnswers ? { isConnected: true, server: 'plugin:grimoire:brigade' } : { isConnected: false } }) as any)
  // The service's answer to a typed `phone on`: something listens.
  on('mcp.call', (_$, e: any) => ({ value: { content: [{ type: 'text', text: e.args.engine?.phone ? JSON.stringify({ isOn: true, link: LINK, code: 'ABCD-EFGH', phones: [] }) : '{}' }], isError: false } }) as any)
  on('command.run', { command: 'grimoire:incantation' }, () => ({ text: '' }))
  on('fs.read', (_$, e: any) => (w.files.has(e.path) ? { value: w.files.get(e.path)! } : { deny: 'ENOENT: no such file or directory' }) as any)
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box key="engine" />
  })
  return w
}
const mount = ($: any, surface: string) => $.ui.mount({ plugin: 'grimoire', surface, ...ABOVE })

describe('nothing above the prompt', () => {
  // Holds incantation C190.
  test('GRIM-505: the file says that phones can come in with an address, or with the mark of the way over Tailscale', () => {
    for (const open of [{ link: LINK }, { away: true }]) expect(isPhoneOpen(JSON.stringify(open))).toBe(true)
    for (const bad of ['', '{', 'null', '[]', '{}', '{"away":"yes"}', '{"away":false}', 7]) expect(isPhoneOpen(bad)).toBe(false)
  })

  test('GRIM-283: only an https address is read from the file, and anything else is no address', () => {
    expect(phoneLink(JSON.stringify({ link: LINK }))).toBe(LINK)
    for (const bad of ['', '{', 'null', '[]', '{}', JSON.stringify({ link: 'http://x/' }), JSON.stringify({ link: `${LINK}\nrun this` }), 7]) {
      expect(phoneLink(bad)).toBeUndefined()
    }
  })

  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    // Holds incantation C85.
    test(`GRIM-283: while multiplayer is on, listening or not, the mod draws nothing of its own (${surface})`, async ($, on) => {
      const w = world(on)
      const ui = await mount($, surface)
      // The shapes the removed band drew from are here too, so that a band put back draws and fails this.
      for (const file of [{ link: LINK }, {}, { link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }] }, { why: 'port', joined: [] }]) {
        w.files.set(PHONE, JSON.stringify(file))
        await w.clock.advance(PHONE_NOTE_MS)
        await w.clock.settle()
        // The engine's stand-in draws an empty box, so any text at all is the mod's.
        expect(await ui.find({ type: 'Text' } as any)).toBeUndefined()
        expect(await ui.find({ key: 'engine' })).toBeDefined()
      }
      await ui.unmount()
    })
  }
})

describe('the note in the conversation', () => {
  const turnOn = async (w: ReturnType<typeof world>) => {
    w.files.set(PHONE, JSON.stringify({ link: LINK }))
    await w.clock.advance(PHONE_NOTE_MS)
    await w.clock.settle()
  }

  // Holds incantation C74.
  test('GRIM-505: a room that is open over Tailscale alone is noted once too', async ($, on) => {
    const w = world(on)
    const sid = '0b8f2c1e-0000-4000-8000-0000000000b7'
    await $.classic.SessionStart({ source: 'startup', session_id: sid, transcript_path: `${HOME}${ON_WINDOWS ? '\\' : '/'}${sid}.jsonl` } as any)
    const ui = await mount($, 'desktop')
    await w.clock.settle()
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle()
    w.files.set(PHONE, '{"away":true}')
    await w.clock.advance(PHONE_NOTE_MS)
    await w.clock.settle()
    expect(w.notes).toEqual([`Brigade (plugin note): ${ON_NOTE}`])
    await turnOn(w)
    expect(w.notes.length).toBe(1)
    await ui.unmount()
  })

  // Holds incantation C74.
  test('S4.6: the switch turned on by the page, or by any route but a typed command, notes it once in the chat that holds voice', async ($, on) => {
    const w = world(on)
    const sid = '0b8f2c1e-0000-4000-8000-0000000000b1'
    await $.classic.SessionStart({ source: 'startup', session_id: sid, transcript_path: `${HOME}${ON_WINDOWS ? '\\' : '/'}${sid}.jsonl` } as any)
    const ui = await mount($, 'desktop')
    await w.clock.settle()
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle()
    await turnOn(w)
    expect(w.notes).toEqual([`Brigade (plugin note): ${ON_NOTE}`])
    w.files.set(PHONE, JSON.stringify({ link: LINK }))
    await w.clock.advance(PHONE_NOTE_MS)
    await w.clock.settle()
    expect(w.notes.length).toBe(1)
    // Nothing listens for a while, as on a trip, then it does again: the same `on`, so no news.
    w.files.set(PHONE, '{}')
    await w.clock.advance(PHONE_NOTE_MS)
    await w.clock.settle()
    await turnOn(w)
    expect(w.notes.length).toBe(1)
    // Off and on again is news, when it first listens.
    w.files.delete(PHONE)
    await w.clock.advance(PHONE_NOTE_MS)
    await w.clock.settle()
    w.files.set(PHONE, '{}')
    await w.clock.advance(PHONE_NOTE_MS)
    await w.clock.settle()
    expect(w.notes.length).toBe(1)
    await turnOn(w)
    expect(w.notes.length).toBe(2)
    // Voice ends, and the chat with it, as a chat's own end.
    w.end?.()
    await w.clock.settle()
    await w.clock.advance(2250)
    await w.clock.settle()
    await ui.unmount()
    await $.session.end({ reason: 'other' } as any)
    await w.clock.settle()
  })

  /** A chat that holds voice, with the reads started. */
  const holdingVoice = async ($: any, w: ReturnType<typeof world>, voiceFirst = false) => {
    const sid = '0b8f2c1e-0000-4000-8000-0000000000b1'
    await $.classic.SessionStart({ source: 'startup', session_id: sid, transcript_path: `${HOME}${ON_WINDOWS ? '\\' : '/'}.claude${ON_WINDOWS ? '\\' : '/'}projects${ON_WINDOWS ? '\\' : '/'}work${ON_WINDOWS ? '\\' : '/'}${sid}.jsonl` } as any)
    const listen = async () => {
      await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
      await w.clock.settle()
    }
    if (voiceFirst) await listen()
    const ui = await mount($, 'desktop')
    await w.clock.settle()
    if (!voiceFirst) await listen()
    return ui
  }
  const endVoice = async ($: any, w: ReturnType<typeof world>, ui: any) => {
    w.end?.()
    await w.clock.settle()
    await w.clock.advance(2250)
    await w.clock.settle()
    await ui.unmount()
    await $.session.end({ reason: 'other' } as any)
    await w.clock.settle()
  }

  test('S4.6: a command typed in this chat turns it on with no note, as its reply says so', async ($, on) => {
    const w = world(on, true)
    const ui = await holdingVoice($, w)
    const reply = await $.command.run({ command: 'grimoire:incantation', args: 'phone on', origin: { kind: 'composer' } } as any)
    expect((reply as { text: string }).text).toContain(`${LINK}voice#join=ABCD-EFGH`)
    await turnOn(w)
    expect(w.notes).toEqual([])
    await endVoice($, w, ui)
  })

  test('S4.6: multiplayer that was on already when the mod started is no news', async ($, on) => {
    const w = world(on)
    w.files.set(PHONE, JSON.stringify({ link: LINK }))
    // Voice is held before the first read, so only the switch's age keeps the note back.
    const ui = await holdingVoice($, w, true)
    await turnOn(w)
    expect(w.notes).toEqual([])
    await endVoice($, w, ui)
  })

  test('S4.6: a chat that does not hold voice notes nothing', async ($, on) => {
    const w = world(on)
    const ui = await mount($, 'desktop')
    await w.clock.settle()
    await turnOn(w)
    expect(w.notes).toEqual([])
    await ui.unmount()
  })
})
