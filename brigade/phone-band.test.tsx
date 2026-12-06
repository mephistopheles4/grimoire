import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { PHONE_WHY_SAYS, parsePhoneBand, phoneBandLines, phoneFile } from './mic-view.ts'
import { PHONE_BAND_MS } from './phone-band.tsx'

// Phone access in every chat's band (docs/spec/0034-incantation-from-a-phone.md, S4.6): run/phone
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

function world(on: On) {
  const w = { files: new Map<string, string>(), clock: undefined as unknown as ReturnType<typeof mock.clock> }
  w.clock = mock.clock(on)
  on('env.get', (_$, e: any) => ({ value: e.name === 'USERPROFILE' || e.name === 'HOME' ? HOME : undefined }))
  on('fs.read', (_$, e: any) => (w.files.has(e.path) ? { value: w.files.get(e.path)! } : { deny: 'ENOENT: no such file or directory' }) as any)
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box key="engine" />
  })
  return w
}
const mount = ($: any, surface: string, props: Record<string, unknown> = {}) => $.ui.mount({ plugin: 'grimoire', surface, ...BAND, props: { ...BAND.props, ...props } })
const settle = () => new Promise<void>(done => setTimeout(done, 40))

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
    expect(phoneBandLines({ link: LINK, joined: [] }, now)).toEqual([`Network access on: ${LINK} · No phone has joined.`, 'If Windows asks about Node, allow it on Private networks only.'])
    expect(phoneBandLines({ link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }, { person: 'Guest 1', phone: 'Phone' }], endsAt: now + 400 * DAY }, now)).toEqual([`Network access on: ${LINK} · Maya joined on "Pixel 8" · Guest 1 joined on "Phone"`])
    expect(phoneBandLines({ link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }], endsAt: now + 10 * DAY }, now)[1]).toBe('The phone certificate ends on 2026-12-16. Type /incantation phone renew.')
    expect(phoneBandLines({ why: 'port', joined: [] }, now)).toEqual([`Network access on. ${PHONE_WHY_SAYS.port}`])
  })

  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    test(`S4.6: with no file no line; the line once the switch is on, with voice off; a join shows; no file again is no line (${surface})`, async ($, on) => {
      const w = world(on)
      const ui = await mount($, surface)
      await settle()
      expect(await ui.find({ key: 'phone-band' })).toBeUndefined()
      w.files.set(PHONE, JSON.stringify({ link: LINK, joined: [] }))
      await w.clock.advance(PHONE_BAND_MS)
      await settle()
      expect(await ui.find({ type: 'Text', text: `Network access on: ${LINK} · No phone has joined.` } as any)).toBeDefined()
      w.files.set(PHONE, JSON.stringify({ link: LINK, joined: [{ person: 'Maya', phone: 'Pixel 8' }] }))
      await w.clock.advance(PHONE_BAND_MS)
      await settle()
      expect(await ui.find({ type: 'Text', text: /Maya joined on "Pixel 8"/ } as any)).toBeDefined()
      w.files.delete(PHONE)
      await w.clock.advance(PHONE_BAND_MS)
      await settle()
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
    await settle()
    expect(await ui.find({ key: 'phone-band' })).toBeUndefined()
    await ui.unmount()
  })
})
