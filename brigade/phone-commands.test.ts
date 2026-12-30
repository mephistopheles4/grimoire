import { describe, expect, mock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { test } from './test-kit.ts'
import { PHONE_COMMAND_SAYS, mayCommand, phoneCommand } from './phone-commands.ts'
import { CERTIFICATE_SAYS, HOME_WHY_SAYS, PHONE_WHY_SAYS } from './mic-view.ts'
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
const CODE = 'ABCD-EFGH'
const JOIN = `${LINK}voice#join=${CODE}`
const AWAY_LINK = 'https://my-computer.example.ts.net:47613/'
const AWAY_CODE = 'JKLM-NPQR'
const AWAY_JOIN = `${AWAY_LINK}voice#join=${AWAY_CODE}`
/** The answer to `link` with the way in over Tailscale: its link and code, as the service gives them with these two states alone. */
const overTailscale = (state: 'up' | 'unseen') => ({ state, link: AWAY_LINK, code: AWAY_CODE })

let chats = 0

function world(on: On) {
  const w = {
    sid: `0b8f2c1e-0000-4000-8000-${String(++chats).padStart(12, '0')}`,
    asked: [] as Record<string, unknown>[],
    skills: [] as object[],
    status: { isOn: false, phones: [] as object[] } as Record<string, unknown>,
    why: undefined as string | undefined, // why nothing listens once on
    onAway: undefined as object | undefined, // the way in over Tailscale, in the answer to `on`
    erasedAway: undefined as object | undefined, // that way as it stood before an erase, in its answer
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
    if (phone.link) return { value: { content: [{ type: 'text', text: JSON.stringify({ ...w.status, code: CODE }) }], isError: false } } as any
    if (phone.off || phone.erase) w.status = { isOn: false, phones: phone.off ? w.status.phones : [] }
    return { value: { content: [{ type: 'text', text: JSON.stringify({ ...w.status, ...w.oneNetwork, ...(phone.on && !w.why ? { code: CODE } : {}), ...(phone.on && w.onAway ? { away: w.onAway } : {}), ...(phone.erase && w.erasedAway ? { away: w.erasedAway } : {}) }) }], isError: false } } as any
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
    for (const other of ['', 'browser', 'phone', 'phone on now', 'phone disconnect 0', 'phone disconnect x', 'please turn the phone on', 7]) expect(phoneCommand(other)).toBe(undefined)
  })

  test('GRIM-724: the one gate lets through what a person types, at this computer or over Remote Control, and nothing else', () => {
    for (const kind of ['composer', 'bridge']) expect(mayCommand({ kind })).toBe(true)
    for (const origin of [{ kind: 'sdk' }, { kind: 'peer' }, { kind: 'peer-send-message' }, { kind: 'remote' }, {}, undefined, null, 'composer']) expect(mayCommand(origin)).toBe(false)
  })

  // Holds incantation C49.
  test('S4.1, S4.6: typed here, on asks the service and says that multiplayer is on, with the link that joins; the model gets no turn', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const { text } = await typed($, 'phone on')
    expect(w.asked).toEqual([{ on: {} }])
    expect(text).toContain(`${JOIN}\n${PHONE_COMMAND_SAYS.everyone}`)
    expect(w.skills).toEqual([])
    expect((await typed($, 'phone off')).text).toBe(PHONE_COMMAND_SAYS.off)
  })

  // Holds incantation C49, incantation C97.
  test('GRIM-575 claim 2: from any other origin every act changes nothing and reaches nobody', async ($, on) => {
    const w = world(on)
    await chat($, w)
    for (const kind of ['sdk', 'peer', 'peer-send-message']) {
      for (const command of ['phone on', 'phone off', 'phone link', 'phone erase', 'phone renew', 'phones', 'phone disconnect 1']) {
        expect((await typed($, command, kind)).text).toBe(PHONE_COMMAND_SAYS.elsewhere)
      }
    }
    expect(w.asked).toEqual([])
    expect(w.skills).toEqual([])
  })

  // Holds incantation C97.
  test('GRIM-724: over Remote Control every command acts as at the computer, renew and erase too', async ($, on) => {
    const w = world(on)
    w.paneKey = PANE_KEY
    await chat($, w)
    const listed = { isOn: true, link: LINK, phones: [{ id: PHONE_ID, person: 'Ali', phone: 'Desk', address: '192.168.1.40', seenAt: Date.now() }] }
    for (const command of ['phone on', 'phone link', 'phone renew', 'phones', 'phone disconnect 1', 'phone off', 'phone erase']) {
      w.status = listed
      await typed($, command, 'bridge')
    }
    const proof = (act: 'on' | 'link' | 'renew' | 'erase') => ({ nonce: NONCE, mac: hmacSha256Hex(keyOf(PANE_KEY)!, phoneMessage(NONCE, act)) })
    expect(w.asked).toEqual([
      { on: {}, proof: proof('on') }, { link: {}, proof: proof('link') }, { renew: {}, proof: proof('renew') },
      { status: {} }, { status: {} }, { disconnect: { id: PHONE_ID } }, { off: {} }, { erase: {}, proof: proof('erase') },
    ])
  })

  // Holds incantation C98, incantation C100.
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
    for (const command of ['phones', 'phone renew']) expect((await typed($, command, 'bridge')).text).toContain(shown)
    w.mic = 'listening'
    const link = (await typed($, 'phone link', 'bridge')).text
    expect(link).toContain(JOIN)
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
    const here = (await typed($, 'phone link', 'bridge')).text
    expect(here).toContain(PHONE_COMMAND_SAYS.awayOneNetwork)
    expect(here).toContain('on this Wi-Fi or your home network\'s VPN')
    expect(PHONE_COMMAND_SAYS.awayOneNetwork).toBe(PHONE_COMMAND_SAYS.away.replace(CERTIFICATE_SAYS.usual, CERTIFICATE_SAYS.oneNetwork))
  })

  // Holds incantation C93.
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

  // Holds incantation C94.
  test('GRIM-575 claim 4: the reply to off says how many phones stay paired', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const one = { id: PHONE_ID, person: 'Ali', phone: 'Desk', address: '192.168.1.40', seenAt: Date.now() }
    w.status = { isOn: true, link: LINK, phones: [one, one] }
    expect((await typed($, 'phone off')).text).toContain('2 phones stay paired,')
  })

  test('S4.4: when nothing listens, the reply says why', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.why = 'public'
    expect((await typed($, 'phone on')).text).toBe(`Multiplayer is on. ${PHONE_WHY_SAYS.public}`)
  })

  // Holds incantation C73.
  test('M9: where the room holds to one network, the reply of on that opened it warns, and no other reply does', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.oneNetwork = { oneNetwork: true }
    expect((await typed($, 'phone on')).text).toContain(` ${PHONE_COMMAND_SAYS.oneNetwork}`)
    for (const command of ['phones', 'phone renew', 'phone off']) expect((await typed($, command)).text).not.toContain(PHONE_COMMAND_SAYS.oneNetwork)
    w.why = 'moved'
    expect((await typed($, 'phone on')).text).toBe(`Multiplayer is on. ${PHONE_WHY_SAYS.moved}`)
  })

  test('S6.2, S9.3: phones lists who joined, and Disconnect goes by its numbers', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.status = { isOn: true, link: LINK, phones: [{ id: PHONE_ID, person: 'Maya', phone: 'Pixel 8', address: '192.168.1.40', seenAt: Date.now() }] }
    const listed = (await typed($, 'phones')).text
    expect(listed).toContain('1. Maya on "Pixel 8", seen now')
    expect(listed).not.toContain('192.168.1.40')
    await typed($, 'phone disconnect 1')
    expect((await typed($, 'phone disconnect 2')).text).toBe(PHONE_COMMAND_SAYS.number)
    expect(w.asked).toEqual([{ status: {} }, { status: {} }, { disconnect: { id: PHONE_ID } }, { status: {} }])
  })

  // Holds incantation C178.
  test('GRIM-853: phones says which removal is not saved and what to do, and off does not count that phone', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const one = { id: PHONE_ID, person: 'Maya', phone: 'Pixel 8', address: '192.168.1.40', seenAt: Date.now() }
    w.status = { isOn: true, link: LINK, phones: [{ ...one, isUnsaved: true }] }
    const listed = (await typed($, 'phones')).text
    expect(listed).toContain('1. Maya on "Pixel 8", removed but not saved')
    expect(listed).toContain(PHONE_COMMAND_SAYS.unsaved)
    w.status = { isOn: true, link: LINK, phones: [one, { ...one, isUnsaved: true }] }
    expect((await typed($, 'phone off')).text).toContain('1 phone stays paired,')
  })

  // Holds incantation C94.
  test('GRIM-726: phones says when the list could not be read, and what to do', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.status = { isOn: true, link: LINK, isListLost: true, phones: [] }
    expect((await typed($, 'phones')).text).toContain(PHONE_COMMAND_SAYS.listLost)
  })

  // Holds incantation C143.
  test('C143: with the owner\'s own name the replies hold each notice with its next step, how each phone joined, and no SHA-256 for its link', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const phones = [{ id: PHONE_ID, person: 'Maya', phone: 'Pixel 8', address: '192.168.1.40', seenAt: Date.now(), way: 'name' }]
    const byName = { isOn: true, link: 'https://brigade.example.com:47613/', ownName: 'brigade.example.com', certificate: 'name', sha256: 'ab'.repeat(32), endsAt: Date.now() + 86400000, phones }
    w.status = byName
    const link = (await typed($, 'phone link', 'bridge')).text
    expect(link).toContain('https://brigade.example.com:47613/voice#join=')
    expect(link).toContain(CERTIFICATE_SAYS.byName)
    expect(link).not.toContain(CERTIFICATE_SAYS.usual)
    expect(link).not.toContain('SHA-256')
    const listed = (await typed($, 'phones')).text
    expect(listed).toContain('1. Maya on "Pixel 8", by name, seen now')
    expect(listed).not.toContain('SHA-256')
    expect(listed).not.toContain('The phone certificate ends on')
    w.status = { ...byName, link: LINK, certificate: 'fallback', notices: [{ text: 'It has ended.', next: 'Run your tool.' }] }
    for (const command of ['phone link', 'phones']) expect((await typed($, command, 'bridge')).text).toContain('It has ended.\nNEXT: Run your tool.')
    expect((await typed($, 'phone link', 'bridge')).text).toContain(`${CERTIFICATE_SAYS.fallback} ${CERTIFICATE_SAYS.compare}`)
  })

  // Holds incantation C164.
  test('GRIM-833: the reply of renew says that it failed, with the room on and off', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const notices = [{ text: 'The certificate was not renewed.', next: 'Type /incantation phone renew.' }]
    for (const isOn of [true, false]) {
      w.status = { isOn, ...(isOn ? { link: LINK } : {}), notices, phones: [] }
      expect((await typed($, 'phone renew')).text).toContain('The certificate was not renewed.\nNEXT: Type /incantation phone renew.')
    }
  })

  test('S6.5: erase tells the owner to clear each phone\'s site data', async ($, on) => {
    const w = world(on)
    await chat($, w)
    expect((await typed($, 'phone erase')).text).toBe(PHONE_COMMAND_SAYS.erased)
    expect(w.asked).toEqual([{ erase: {} }])
  })

  // Holds incantation C191.
  test('C191: on and link give the Tailscale link first when it is up, each link with its own words, and the mic warning with either', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.mic = 'listening'
    const sha256 = 'ab'.repeat(32)
    w.status = { isOn: true, link: LINK, sha256, notices: [{ text: 'It has ended.', next: 'Run your tool.' }], away: overTailscale('up'), phones: [] }
    const link = (await typed($, 'phone link', 'bridge')).text
    const [first, second, ...rest] = link.split('\n\n')
    expect(first).toBe(`${PHONE_COMMAND_SAYS.tailscaleOn} ${AWAY_JOIN}\n${PHONE_COMMAND_SAYS.tailscaleWarning}`)
    expect(second).toBe(`${PHONE_COMMAND_SAYS.atHome} ${JOIN}`)
    expect(rest[0]).toBe(PHONE_COMMAND_SAYS.away)
    expect(rest[1]).toBe(`Certificate SHA-256: ${'AB:'.repeat(31)}AB`)
    expect(link).toContain('It has ended.\nNEXT: Run your tool.')
    expect(link).toContain(PHONE_COMMAND_SAYS.mic)
    w.status = { isOn: true, why: 'public', away: overTailscale('up'), phones: [] }
    const alone = (await typed($, 'phone link', 'bridge')).text
    expect(alone).toContain(AWAY_JOIN)
    expect(alone).toContain(PHONE_COMMAND_SAYS.mic)
    expect(alone).not.toContain(PHONE_COMMAND_SAYS.away)
    w.onAway = overTailscale('up')
    w.oneNetwork = { oneNetwork: true }
    const opened = (await typed($, 'phone on', 'bridge')).text
    expect(opened.split('\n\n').slice(0, 3)).toEqual([
      `Multiplayer is on. ${PHONE_COMMAND_SAYS.tailscaleOn} ${AWAY_JOIN}\n${PHONE_COMMAND_SAYS.tailscaleWarning}`,
      `${PHONE_COMMAND_SAYS.atHome} ${JOIN}\n${PHONE_COMMAND_SAYS.oneNetworkAtHome}`,
      PHONE_COMMAND_SAYS.awayOneNetwork,
    ])
    expect(opened).toContain(PHONE_COMMAND_SAYS.mic)
    w.why = 'public'
    const openedAway = (await typed($, 'phone on', 'bridge')).text
    expect(openedAway).toContain(AWAY_JOIN)
    expect(openedAway).toContain(PHONE_COMMAND_SAYS.mic)
    expect(openedAway).not.toContain(PHONE_COMMAND_SAYS.awayOneNetwork)
  })

  // Holds incantation C191.
  test('C191: a Tailscale link that does not open from this computer comes after the home link, and says to try it on the phone', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.status = { isOn: true, link: LINK, away: overTailscale('unseen'), phones: [] }
    const { text } = await typed($, 'phone link')
    expect(text.indexOf(JOIN)).toBeGreaterThan(-1)
    expect(text.indexOf(AWAY_JOIN)).toBeGreaterThan(text.indexOf(JOIN))
    expect(text).toContain(PHONE_COMMAND_SAYS.tailscaleUnseen)
  })

  // Holds incantation C191.
  test('C191: while the Tailscale way is up no reply says that nothing listens, and phones names who came over it but not the link', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const phones = [{ id: PHONE_ID, person: 'Maya', phone: 'Pixel 8', address: '100.64.0.7', seenAt: Date.now(), way: 'tailscale' }]
    for (const why of Object.keys(PHONE_WHY_SAYS) as (keyof typeof PHONE_WHY_SAYS)[]) {
      for (const [command, away] of [['phone link', overTailscale('up')], ['phones', { state: 'up', link: AWAY_LINK }], ['phone renew', { state: 'up', link: AWAY_LINK }]] as const) {
        w.status = { isOn: true, why, endsAt: Date.now() - 86400000, away, phones }
        const { text } = await typed($, command)
        expect(text).toContain(HOME_WHY_SAYS[why])
        expect(text).not.toMatch(/nothing listens/i)
        expect(text).not.toContain('The phone certificate ends on')
        if (command !== 'phone link') expect(text).not.toContain('ts.net')
      }
    }
    w.status = { isOn: true, isHomeWaiting: true, away: { state: 'up' }, phones }
    const listed = (await typed($, 'phones')).text
    expect(listed).toContain(HOME_WHY_SAYS.waiting)
    expect(listed).toContain('1. Maya on "Pixel 8", over Tailscale, seen now')
    const atHome = { ...phones[0], way: 'address' }
    w.status = { ...w.status, phones: [...phones, atHome] }
    expect((await typed($, 'phones')).text).toContain('2. Maya on "Pixel 8", at home, seen now')
    w.status = { ...w.status, ownName: 'your own name' }
    expect((await typed($, 'phones')).text).toContain('2. Maya on "Pixel 8", by address, seen now')
    w.status = { isOn: true, link: LINK, phones: [...phones, atHome, { ...atHome, way: 'name' }] }
    expect((await typed($, 'phones')).text).toContain('2. Maya on "Pixel 8", by address, seen now')
    w.status = { isOn: true, link: LINK, phones: [atHome] }
    expect((await typed($, 'phones')).text).toContain('1. Maya on "Pixel 8", by address, seen now')
  })

  // Holds incantation C191.
  test('C191: a chosen Tailscale link that is not up leaves the home reply as it is, with one line on where to look', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.status = { isOn: true, link: LINK, phones: [] }
    const before = (await typed($, 'phone link', 'bridge')).text
    w.status = { ...w.status, away: { state: 'stopped' } }
    expect((await typed($, 'phone link', 'bridge')).text).toBe(`${before}\n\n${PHONE_COMMAND_SAYS.tailscaleDown}`)
    w.status = { ...w.status, away: { state: 'starting' } }
    expect((await typed($, 'phone link', 'bridge')).text).toBe(`${before}\n\n${PHONE_COMMAND_SAYS.tailscaleStarting}`)
    w.status = { isOn: true, isHomeWaiting: true, away: { state: 'stopped' }, phones: [] }
    expect((await typed($, 'phones')).text).toContain(`${HOME_WHY_SAYS.waiting}\n\n${PHONE_COMMAND_SAYS.tailscaleDown}`)
  })

  // Holds incantation C191.
  test('C191: on says that only the link at home closes with the network, also while the Tailscale link is not up', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.oneNetwork = { oneNetwork: true }
    for (const state of ['starting', 'stopped'] as const) {
      w.onAway = { state }
      const { text } = await typed($, 'phone on')
      expect(text).toContain(JOIN)
      expect(text).toContain(` ${PHONE_COMMAND_SAYS.oneNetworkAtHome}`)
      expect(text).not.toContain(PHONE_COMMAND_SAYS.oneNetwork)
    }
  })

  // Holds incantation C191.
  test('C191: with Tailscale not chosen the replies are word for word as before it', async ($, on) => {
    const w = world(on)
    await chat($, w)
    const everyone = 'Anyone who joins can do everything you can, here and on the Brigade page.'
    const open = `Open this on each phone that should join, on this Wi-Fi or your home network's VPN: ${JOIN}\n${everyone} The link works until multiplayer is off or you disconnect a phone.`
    const remote = "\n\nBe on your home network or its VPN before you open this.\nThe phone's browser shows a certificate warning the first time, and again about once a week. Go past it only on your home network or its VPN. To be sure, compare its SHA-256 with the one /incantation phones gives in a Claude Code chat."
    const mic = "\nThis computer's mic is on: people near it are heard on the phones."
    const sha = `\n\nCertificate SHA-256: ${'AB:'.repeat(31)}AB`
    w.mic = 'listening'
    expect((await typed($, 'phone on')).text).toBe(`Multiplayer is on. ${open} Type /incantation phone off to stop it.`)
    expect((await typed($, 'phone on', 'bridge')).text).toBe(`Multiplayer is on. ${open} Type /incantation phone off to stop it.${remote}${mic}`)
    w.status = { isOn: true, link: LINK, sha256: 'ab'.repeat(32), notices: [{ text: 'It has ended.', next: 'Run your tool.' }], phones: [] }
    expect((await typed($, 'phone link', 'bridge')).text).toBe(`${open}${sha}\n\nIt has ended.\nNEXT: Run your tool.${remote}${mic}`)
    expect((await typed($, 'phones')).text).toBe(`Multiplayer is on. Type /incantation phone link for the link that joins. Type /incantation phone off to stop it.\n\nIt has ended.\nNEXT: Run your tool.\n\nNo phone has joined.${sha}`)
    const endsAt = Date.now() + 86400000
    w.status = { isOn: true, link: LINK, endsAt, phones: [] }
    expect((await typed($, 'phones')).text).toBe(`Multiplayer is on. Type /incantation phone link for the link that joins. Type /incantation phone off to stop it. The phone certificate ends on ${new Date(endsAt).toISOString().slice(0, 10)}. Type /incantation phone renew.\n\nNo phone has joined.`)
    w.oneNetwork = { oneNetwork: true }
    expect((await typed($, 'phone on')).text).toBe(`Multiplayer is on. ${open} Type /incantation phone off to stop it. Use it only on a network you trust. It stops when this computer leaves this network or Grimoire restarts. Type /incantation phone off if this is not your network.`)
  })

  // Holds incantation C191.
  test('C191: erase says what Tailscale keeps, when the name was made public', async ($, on) => {
    const w = world(on)
    await chat($, w)
    w.erasedAway = { state: 'up' }
    expect((await typed($, 'phone erase')).text).toBe(`${PHONE_COMMAND_SAYS.erased}${PHONE_COMMAND_SAYS.erasedAway}`)
  })
})
