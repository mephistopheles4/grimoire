import { describe, expect, mock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { test } from './test-kit.ts'
import { PHONE_WHY_SAYS, parsePhoneBand, phoneBandLines, phoneFile } from './mic-view.ts'
import { PHONE_BAND_MS, onNote } from './phone-band.tsx'

// Phone access in every chat's band (docs/spec/incantation/03-modules.md): run/network
// appears, changes and goes, as the Brigade service writes it, and the band follows within one read.
// Runs under `claude plugin test .`, with the files in memory and the test's clock.

const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const
const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
const HOME = ON_WINDOWS ? 'C:\\Work\\owner' : '/work/owner'
const PHONE = phoneFile(HOME)
const LINK = 'https://192.168.1.23:47613/'
const DAY = 24 * 60 * 60 * 1000

const SAFE_PATH = ON_WINDOWS ? 'C:\\Windows\\System32' : '/usr/bin:/bin'
const ROOT = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '').replace(/\/$/, '')
const LISTEN = `node "${ROOT}/skills/incantation/scripts/listen.mjs" start`

function world(on: On) {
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
  on('mcp.connect', () => ({ value: { isConnected: false } }) as any)
  on('fs.read', (_$, e: any) => (w.files.has(e.path) ? { value: w.files.get(e.path)! } : { deny: 'ENOENT: no such file or directory' }) as any)
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box key="engine" />
  })
  return w
}
const mount = ($: any, surface: string, props: Record<string, unknown> = {}) => $.ui.mount({ plugin: 'grimoire', surface, ...BAND, props: { ...BAND.props, ...props } })

describe('phone access in the band', () => {
  test('S4.6: the file in its one shape, and anything else is no line', () => {
    const on = { link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }] }
    expect(parsePhoneBand(JSON.stringify(on))).toEqual(on)
    expect(parsePhoneBand(JSON.stringify({ why: 'public', joined: [] }))).toEqual({ why: 'public', joined: [] })
    for (const bad of ['', '{', 'null', '[]', JSON.stringify({ joined: [] }), JSON.stringify({ link: 'http://x/', joined: [] }), JSON.stringify({ link: LINK, joined: [{ person: '<b>', phone: 'x' }] }), JSON.stringify({ link: LINK, joined: [{ person: 'A' }] }), 7]) {
      expect(parsePhoneBand(bad)).toBe(null)
    }
  })

  test('S4.6, S5.5: the lines: who has joined, the firewall box before anyone has, and the certificate from 30 days before it ends', () => {
    const now = Date.UTC(2026, 11, 6)
    const before = phoneBandLines({ link: LINK, joined: [] }, now)
    expect(before[0]).toBe(`Multiplayer is on: ${LINK} · No phone has joined.`)
    expect(before.length).toBe(2)
    expect(before[1].length > 0).toBe(true)
    expect(phoneBandLines({ link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }, { person: 'Guest 1', phone: 'Phone' }], endsAt: now + 400 * DAY }, now)).toEqual([`Multiplayer is on: ${LINK} · Maya joined on "Pixel 8" · Guest 1 joined on "Phone"`])
    expect(phoneBandLines({ link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }], endsAt: now + 10 * DAY }, now)[1]).toBe('The phone certificate ends on 2026-12-16. Type /incantation phone renew.')
    expect(phoneBandLines({ why: 'port', joined: [] }, now)).toEqual([`Multiplayer is on. ${PHONE_WHY_SAYS.port}`])
  })

  test('the owner\'s display name, and the owner\'s phone marked (host), which no name can copy', () => {
    const now = Date.UTC(2026, 11, 6)
    const named = { link: LINK, owner: 'Ali', joined: [{ person: 'Ali', phone: 'Pixel 8', host: true as const }, { person: 'AIi', phone: 'Tab' }] }
    expect(parsePhoneBand(JSON.stringify(named))).toEqual(named)
    expect(phoneBandLines(named, now)).toEqual([`Multiplayer is on, hosted by Ali: ${LINK} · Ali (host) joined on "Pixel 8" · AIi joined on "Tab"`])
    for (const bad of [{ link: LINK, owner: 'Ali (host)', joined: [] }, { link: LINK, owner: 7, joined: [] }, { link: LINK, joined: [{ person: 'Ali', phone: 'P', host: 'yes' }] }]) {
      expect(parsePhoneBand(JSON.stringify(bad))).toBe(null)
    }
  })

  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    test(`S4.6: with no file no line; the line once the switch is on, with voice off; a join shows; no file again is no line (${surface})`, async ($, on) => {
      const w = world(on)
      const ui = await mount($, surface)
      await w.clock.settle()
      expect(await ui.find({ key: 'phone-band' })).toBeUndefined()
      w.files.set(PHONE, JSON.stringify({ link: LINK, joined: [] }))
      await w.clock.advance(PHONE_BAND_MS)
      await w.clock.settle()
      expect(await ui.find({ type: 'Text', text: `Multiplayer is on: ${LINK} · No phone has joined.` } as any)).toBeDefined()
      w.files.set(PHONE, JSON.stringify({ link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }] }))
      await w.clock.advance(PHONE_BAND_MS)
      await w.clock.settle()
      expect(await ui.find({ type: 'Text', text: /Maya joined on "Pixel 8"/ } as any)).toBeDefined()
      w.files.delete(PHONE)
      await w.clock.advance(PHONE_BAND_MS)
      await w.clock.settle()
      expect(await ui.find({ key: 'phone-band' })).toBeUndefined()
      expect(await ui.find({ key: 'engine' })).toBeDefined()
      await ui.unmount()
    })
  }

  test('S4.6: a survey above the prompt hides the line', async ($, on) => {
    const w = world(on)
    w.files.set(PHONE, JSON.stringify({ link: LINK, joined: [] }))
    const ui = await mount($, 'desktop', { hasSurvey: true })
    await w.clock.advance(PHONE_BAND_MS)
    await w.clock.settle()
    expect(await ui.find({ key: 'phone-band' })).toBeUndefined()
    await ui.unmount()
  })
})

describe('the note in the conversation', () => {
  const turnOn = async (w: ReturnType<typeof world>) => {
    w.files.set(PHONE, JSON.stringify({ link: LINK, joined: [] }))
    await w.clock.advance(PHONE_BAND_MS)
    await w.clock.settle()
  }

  test('S4.6: the switch turned on by the page, or by any route but a typed command, notes it once in the chat that holds voice', async ($, on) => {
    const w = world(on)
    const sid = '0b8f2c1e-0000-4000-8000-0000000000b1'
    await $.classic.SessionStart({ source: 'startup', session_id: sid, transcript_path: `${HOME}${ON_WINDOWS ? '\\' : '/'}${sid}.jsonl` } as any)
    const ui = await mount($, 'desktop')
    await w.clock.settle()
    await $.tool.call({ tool: 'Bash', command: LISTEN } as any)
    await w.clock.settle()
    await turnOn(w)
    expect(w.notes).toEqual([`Brigade (plugin note): ${onNote(LINK)}`])
    w.files.set(PHONE, JSON.stringify({ link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }] }))
    await w.clock.advance(PHONE_BAND_MS)
    await w.clock.settle()
    expect(w.notes.length).toBe(1)
    // Nothing listens for a while, as on a trip, then it does again: the same `on`, so no news.
    w.files.set(PHONE, JSON.stringify({ why: 'moved', joined: [] }))
    await w.clock.advance(PHONE_BAND_MS)
    await w.clock.settle()
    await turnOn(w)
    expect(w.notes.length).toBe(1)
    // Off and on again is news, when it first listens.
    w.files.delete(PHONE)
    await w.clock.advance(PHONE_BAND_MS)
    await w.clock.settle()
    w.files.set(PHONE, JSON.stringify({ why: 'port', joined: [] }))
    await w.clock.advance(PHONE_BAND_MS)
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

  test('S4.6: a chat that does not hold voice notes nothing; its band says it', async ($, on) => {
    const w = world(on)
    const ui = await mount($, 'desktop')
    await w.clock.settle()
    await turnOn(w)
    expect(w.notes).toEqual([])
    expect(await ui.find({ key: 'phone-band' })).toBeDefined()
    await ui.unmount()
  })
})
