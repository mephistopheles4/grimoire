import { describe, expect, mock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { test } from './test-kit.ts'
import { PHONE_COMMAND_SAYS, mayCommand, phoneCommand } from './phone-commands.ts'
import { PHONE_WHY_SAYS } from './mic-view.ts'
import { onNote } from './phone-note.tsx'
import { hmacSha256Hex, keyOf, keyTagOf, phoneMessage, renewMessage, renewSecretOf } from './pane-key.ts'

// Phone access as the owner switches it at the PC (docs/spec/incantation/03-modules.md):
// a command is typed, the mod answers it without a model turn, and the service is a script of answers.
// Runs under `claude plugin test .`. Claim 2 stays open until P6 has run; these cases hold the gate
// as S4.1 writes it.

const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
const SEP = ON_WINDOWS ? '\\' : '/'
const HOME = ON_WINDOWS ? 'C:\\Work\\owner' : '/work/owner'
const CONFIG = `${HOME}${SEP}.claude`
const SERVER = 'plugin:grimoire:brigade'
const LINK = 'https://192.168.1.23:47613/'
const PHONE_ID = '0b8f2c1e-0000-4000-8000-0000000000aa'
const PANE_KEY = 'ab'.repeat(32)
const NONCE = 'cd'.repeat(16)
const ONCE = 'Ab3_'.repeat(5) + 'xy'

let chats = 0

function world(on: On) {
  const w = {
    sid: `0b8f2c1e-0000-4000-8000-${String(++chats).padStart(12, '0')}`,
    asked: [] as Record<string, unknown>[],
    skills: [] as object[],
    status: { isOn: false, phones: [] as object[] } as Record<string, unknown>,
    why: undefined as string | undefined, // why nothing listens once on
    oneNetwork: {} as { oneNetwork?: true }, // the service's answer off Windows
    paneKey: undefined as string | undefined, // the key the service gives this connection
    renewed: undefined as string | undefined, // the key a renewal gives after a restart of the service
    isRestarted: false,
    renewals: [] as unknown[],
    mic: undefined as string | undefined, // the word the listener writes, with none no listener runs
    holder: '', // who holds the mic, as run/mic names it
    clock: undefined as unknown as ReturnType<typeof mock.clock>,
  }
  w.clock = mock.clock(on)
  on('env.get', (_$, e: any) => ({ value: e.name === 'USERPROFILE' || e.name === 'HOME' ? HOME : undefined }))
  on('session.id', () => ({ value: w.sid }) as any)
  on('classic.SessionStart', () => ({}))
  on('fs.read', (_$, e: any) => {
    if (/[\\/]run[\\/]mic$/.test(e.path)) return { value: w.holder } as any
    if (w.mic !== undefined && /[\\/]run[\\/]levels$/.test(e.path)) return { value: `${w.clock.now()} ${w.mic} ${'0'.repeat(24)}\n` } as any
    return { deny: 'ENOENT: no such file or directory' } as any
  })
  on('fs.stat', () => ({ deny: 'ENOENT: no such file or directory' }) as any)
  on('mcp.connect', () => ({ value: { isConnected: true, server: SERVER } }) as any)
  on('mcp.call', (_$, e: any) => {
    const { config, phone, pane } = e.args.engine ?? {}
    if (phone === undefined) {
      if (pane?.key && pane.renew) {
        w.renewals.push(pane.renew)
        w.paneKey = w.renewed
        w.isRestarted = false
      }
      const key = w.paneKey
      const listed = w.isRestarted ? { hasKey: false, items: [], renewNonce: NONCE } : { hasKey: true, items: [], keyTag: key && keyTagOf(keyOf(key)!), phoneNonce: NONCE }
      const said = key === undefined ? {} : pane?.key ? { key } : pane?.waiting ? listed : {}
      return { value: { content: [{ type: 'text', text: JSON.stringify(said) }], isError: false } } as any
    }
    expect([e.server, e.tool, config]).toEqual([SERVER, 'status', CONFIG])
    w.asked.push(phone)
    if (phone.on) w.status = w.why ? { isOn: true, why: w.why, phones: [] } : { isOn: true, link: LINK, phones: [], endsAt: Date.now() + 300 * 86400000 }
    if (phone.link) return { value: { content: [{ type: 'text', text: JSON.stringify({ ...w.status, once: ONCE }) }], isError: false } } as any
    if (phone.off || phone.erase) w.status = { isOn: false, phones: ((w.status.phones ?? []) as { mine?: boolean }[]).filter(one => phone.off && one.mine) }
    return { value: { content: [{ type: 'text', text: JSON.stringify({ ...w.status, ...w.oneNetwork }) }], isError: false } } as any
  })
  on('command.run', { command: 'grimoire:incantation' }, (_$, e: any) => {
    w.skills.push({ args: e.args, kind: e.origin?.kind })
    return { text: '' }
  })
  return w
}

const typed = ($: any, args: string, kind = 'composer') => $.command.run({ command: 'grimoire:incantation', args, origin: { kind } })

async function chat($: any, w: ReturnType<typeof world>) {
  await $.classic.SessionStart({ source: 'startup', session_id: w.sid, transcript_path: `${CONFIG}${SEP}projects${SEP}work${SEP}${w.sid}.jsonl` })
}

describe('phone access at the PC', () => {
  test('S4.1: the commands the mod answers, and the text that goes on to the skill', () => {
    expect(phoneCommand('phone on')).toEqual({ act: 'on' })
    expect(phoneCommand('  Phone   OFF ')).toEqual({ act: 'off' })
    expect(phoneCommand('phones')).toEqual({ act: 'list' })
    expect(phoneCommand('phone erase')).toEqual({ act: 'erase' })
    expect(phoneCommand('phone renew')).toEqual({ act: 'renew' })
    expect(phoneCommand('phone disconnect 2')).toEqual({ act: 'disconnect', number: 2 })
    expect(phoneCommand('phone me 1')).toEqual({ act: 'me', number: 1 })
    expect(phoneCommand('phone not-me 1')).toEqual({ act: 'not-me', number: 1 })
    for (const other of ['', 'browser', 'phone', 'phone on now', 'phone disconnect 0', 'phone disconnect x', 'please turn the phone on', 7]) expect(phoneCommand(other)).toBe(undefined)
  })

  test('the one gate lets through this computer\'s prompt, and Remote Control for all but me, renew and erase', () => {
    for (const act of ['on', 'off', 'list', 'link', 'disconnect', 'not-me', 'me', 'renew', 'erase'] as const) {
      expect(mayCommand({ kind: 'composer' }, act)).toBe(true)
      expect(mayCommand({ kind: 'bridge' }, act)).toBe(!['me', 'renew', 'erase'].includes(act))
      for (const origin of [{ kind: 'sdk' }, { kind: 'peer' }, { kind: 'peer-send-message' }, { kind: 'remote' }, {}, undefined, null, 'composer']) expect(mayCommand(origin, act)).toBe(false)
    }
  })

  test('S4.1, S4.6: typed here, on asks the service and says that multiplayer is on, with the address; the model gets no turn', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const { text } = await typed($, 'phone on')
    expect(w.asked).toEqual([{ on: {} }])
    expect(text).toBe(onNote(LINK))
    expect(text).toContain(LINK)
    expect(text).not.toMatch(/[A-Z0-9]{4}-[A-Z0-9]{4}/)
    expect(w.skills).toEqual([])
    expect((await typed($, 'phone off')).text).toBe(PHONE_COMMAND_SAYS.off)
  })

  test('GRIM-575 claim 2: from any other origin every act changes nothing and reaches nobody', async ($, on) => {
    const w = world(on)
    await chat($, w)
    for (const kind of ['sdk', 'peer', 'peer-send-message']) {
      for (const command of ['phone on', 'phone off', 'phone link', 'phone erase', 'phone renew', 'phones', 'phone me 1', 'phone disconnect 1', 'phone not-me 1']) {
        expect((await typed($, command, kind)).text).toBe(PHONE_COMMAND_SAYS.elsewhere)
      }
    }
    expect(w.asked).toEqual([])
    expect(w.skills).toEqual([])
  })

  test('GRIM-575 claim 1: over Remote Control the commands act as at the computer, but me, renew and erase say to type them there', async ($, on) => {
    const w = world(on)
    w.paneKey = PANE_KEY
    await chat($, w)
    for (const command of ['phone me 1', 'phone renew', 'phone erase']) expect((await typed($, command, 'bridge')).text).toBe(PHONE_COMMAND_SAYS.here)
    expect(w.asked).toEqual([])
    w.status = { isOn: true, link: LINK, phones: [{ id: PHONE_ID, person: 'Ali', phone: 'Desk', mine: false, address: '192.168.1.40', seenAt: Date.now() }] }
    const listed = w.status
    for (const command of ['phone on', 'phone link']) await typed($, command, 'bridge')
    w.status = listed
    for (const command of ['phones', 'phone not-me 1', 'phone disconnect 1', 'phone off']) await typed($, command, 'bridge')
    expect(w.asked.map(one => Object.keys(one)[0])).toEqual(['on', 'link', 'status', 'status', 'mark', 'status', 'disconnect', 'off'])
    expect(w.asked[1]).toEqual({ link: {}, proof: { nonce: NONCE, mac: hmacSha256Hex(keyOf(PANE_KEY)!, phoneMessage(NONCE, 'link')) } })
  })

  test('GRIM-575 claim 16: over Remote Control on and link say where to be and when to stop, and link and phones give the SHA-256', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const sha256 = 'ab'.repeat(32)
    const shown = `Certificate SHA-256: ${'AB:'.repeat(31)}AB`
    for (const command of ['phone on', 'phone link']) {
      const said = (await typed($, command, 'bridge')).text
      expect(said).toContain(PHONE_COMMAND_SAYS.away)
      expect(said).not.toContain(PHONE_COMMAND_SAYS.mic)
      expect((await typed($, command)).text).not.toContain(PHONE_COMMAND_SAYS.away)
    }
    w.status = { isOn: true, link: LINK, sha256, phones: [] }
    expect((await typed($, 'phones', 'bridge')).text).toContain(shown)
    w.mic = 'listening'
    const link = (await typed($, 'phone link', 'bridge')).text
    expect(link).toContain(`${LINK}#once=${ONCE}`)
    expect(link).toContain(shown)
    expect(link).toContain(PHONE_COMMAND_SAYS.mic)
    w.mic = 'muted'
    expect((await typed($, 'phone link', 'bridge')).text).not.toContain(PHONE_COMMAND_SAYS.mic)
    w.mic = 'listening'
    for (const holder of ['phone', 'left']) {
      w.holder = holder
      expect((await typed($, 'phone link', 'bridge')).text).not.toContain(PHONE_COMMAND_SAYS.mic)
    }
    w.holder = ''
    expect((await typed($, 'phone on', 'bridge')).text).toContain(PHONE_COMMAND_SAYS.mic)
    w.status = { ...w.status, oneNetwork: true }
    expect((await typed($, 'phone link', 'bridge')).text).toContain(PHONE_COMMAND_SAYS.awayOneNetwork)
  })

  test('GRIM-575 S3.3: a command that needs the mod\'s proof goes with it, signed with the pane\'s key', async ($, on) => {
    const w = world(on)
    w.paneKey = PANE_KEY
    await chat($, w)
    w.status = { isOn: true, link: LINK, phones: [{ id: PHONE_ID, person: 'Ali', phone: 'Desk', mine: false, address: '192.168.1.40', seenAt: Date.now() }] }
    const proof = (act: 'on' | 'me' | 'renew' | 'erase', id?: string) => ({ nonce: NONCE, mac: hmacSha256Hex(keyOf(PANE_KEY)!, phoneMessage(NONCE, act, id)) })
    await typed($, 'phone me 1')
    await typed($, 'phone on')
    await typed($, 'phone renew')
    await typed($, 'phone off')
    await typed($, 'phone erase')
    expect(w.asked).toEqual([{ status: {} }, { mark: { id: PHONE_ID, mine: true }, proof: proof('me', PHONE_ID) }, { on: {}, proof: proof('on') }, { renew: {}, proof: proof('renew') }, { off: {} }, { erase: {}, proof: proof('erase') }])
  })

  test('GRIM-575 S3.3: after a restart of the service the mod renews its key, and signs the command with the new one', async ($, on) => {
    const w = world(on)
    w.paneKey = PANE_KEY
    await chat($, w)
    w.renewed = 'ef'.repeat(32)
    w.isRestarted = true
    await typed($, 'phone on')
    expect(w.renewals).toEqual([{ nonce: NONCE, mac: hmacSha256Hex(keyOf(renewSecretOf(keyOf(PANE_KEY)!))!, renewMessage(NONCE)) }])
    expect(w.asked).toEqual([{ on: {}, proof: { nonce: NONCE, mac: hmacSha256Hex(keyOf(w.renewed)!, phoneMessage(NONCE, 'on')) } }])
  })

  test('GRIM-575 claim 4: the reply to off says how many phones stay paired', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const one = { id: PHONE_ID, person: 'Ali', phone: 'Desk', mine: true, address: '192.168.1.40', seenAt: Date.now() }
    w.status = { isOn: true, link: LINK, phones: [one, one, { ...one, mine: false }] }
    expect((await typed($, 'phone off')).text).toContain('2 phones of yours stay paired.')
  })

  test('S4.4: when nothing listens, the reply says why', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.why = 'public'
    expect((await typed($, 'phone on')).text).toBe(`Multiplayer is on. ${PHONE_WHY_SAYS.public}`)
  })

  test('M9: where the room holds to one network, the reply of on that opened it warns, and no other reply does', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.oneNetwork = { oneNetwork: true }
    expect((await typed($, 'phone on')).text).toBe(`${onNote(LINK)} ${PHONE_COMMAND_SAYS.oneNetwork}`)
    for (const command of ['phones', 'phone renew', 'phone off']) expect((await typed($, command)).text).not.toContain(PHONE_COMMAND_SAYS.oneNetwork)
    w.why = 'moved'
    expect((await typed($, 'phone on')).text).toBe(`Multiplayer is on. ${PHONE_WHY_SAYS.moved}`)
  })

  test('S6.2, S9.3: phones lists who joined, and This is me and Disconnect go by its numbers', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.status = { isOn: true, link: LINK, phones: [{ id: PHONE_ID, person: 'Maya', phone: 'Pixel 8', mine: false, address: '192.168.1.40', seenAt: Date.now() }] }
    const listed = (await typed($, 'phones')).text
    expect(listed).toContain('1. Maya on "Pixel 8", seen now')
    expect(listed).not.toContain('192.168.1.40')
    expect(listed).toContain('/incantation phone not-me <number>')
    await typed($, 'phone me 1')
    await typed($, 'phone disconnect 1')
    expect((await typed($, 'phone disconnect 2')).text).toBe(PHONE_COMMAND_SAYS.number)
    expect(w.asked).toEqual([{ status: {} }, { status: {} }, { mark: { id: PHONE_ID, mine: true } }, { status: {} }, { disconnect: { id: PHONE_ID } }, { status: {} }])
  })

  test('S6.5: erase tells the owner to clear each phone\'s site data', async ($, on) => {
    const w = world(on)
    await chat($, w)
    expect((await typed($, 'phone erase')).text).toBe(PHONE_COMMAND_SAYS.erased)
    expect(w.asked).toEqual([{ erase: {} }])
  })
})
