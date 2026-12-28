// A name of the owner's own for the phone room (docs/spec/incantation/03-modules.md, docs/adr/0099): the settings name it
// and the two files that the owner's certificate tool keeps fresh. This reads them, checks the pair and looks the name
// up. It asks no authority and holds no token. The key stays in memory, and no notice holds a path or an error's text.

import { createPrivateKey, X509Certificate } from 'node:crypto'
import { lookup as lookUp } from 'node:dns/promises'
import { statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { duplexPair } from 'node:stream'
import tls from 'node:tls'
import type { SecureContext } from 'node:tls'
import { readPhoneName } from './names.ts'
import type { PhoneName } from './names.ts'
import { OWN_NAME_SAYS, OWN_PAIR_SAYS } from './words.ts'

/** One line for the person at the computer: what is wrong, and what to do. `{name}` stands for the name (`named`). */
export type Notice = { text: string; next: string; /** The app on the phone stops, or soon will, or a renewal failed, so the Brigade page says it too, with the popup closed. */ isOnPage?: true }

export type OwnNameOptions = {
  /** The service's state folder, whose `settings.json` holds the entry. */
  folder: string
  now(): number
  /** Hears that the lookup has answered. */
  looked(): void
  /** Here for the tests: whom the pair's chain must lead to, and the lookup. */
  roots?: readonly string[]
  lookup?(name: string): Promise<string[]>
}

/** Why a pair is not used, as the notice names it. */
type Fault = keyof typeof OWN_PAIR_SAYS
type Pair = { context: SecureContext; from: number; endsAt: number }

export type OwnName = {
  /** Reads the entry alone afresh. */
  read(): void
  /** Reads the entry afresh, and the files when one of them changed or the last read failed. */
  check(): Promise<void>
  /** The name, while the settings hold a usable entry. */
  name(): string | undefined
  /** What TLS serves for the name, while its certificate is good. */
  context(): SecureContext | undefined
  /** Asks where the name leads, unless it is known to lead to `address`. `isFresh` asks again all the same. */
  look(address: string, isFresh: boolean): void
  /** Whether the name leads to the address of the last look, or undefined while nothing has answered yet. */
  leadsHere(): boolean | undefined
  /** Settles once the lookup under way has answered, or has been given up. */
  settled(): Promise<void>
  notices(): Notice[]
}

/** Failed checks in a row before the notice: a tool can be halfway through writing at one. */
const FAILS = 3
const LOOKUP_MS = 2 * 1000
const HANDSHAKE_MS = 5 * 1000
/** A certificate file with a long chain is under 20 KB. */
const MAX_FILE = 256 * 1024

/** What a phone would find, tried in memory: Node checks a chain only in a handshake. */
async function chainFault(context: SecureContext, name: string, roots: readonly string[]): Promise<Fault | undefined> {
  const [near, far] = duplexPair()
  const server = new tls.TLSSocket(far as never, { isServer: true, secureContext: context })
  server.on('error', () => {})
  let timer: NodeJS.Timeout | undefined
  const client = tls.connect({ socket: near as never, servername: name, ca: [...roots], rejectUnauthorized: true })
  try {
    return await new Promise<Fault | undefined>(done => {
      client.once('secureConnect', () => done(undefined))
      client.on('error', () => done('chain'))
      client.once('close', () => done('chain'))
      timer = setTimeout(() => done('chain'), HANDSHAKE_MS)
    })
  } finally {
    clearTimeout(timer)
    client.destroy()
    server.destroy()
  }
}

/** The pair in two files' text, or why it is not used. */
async function pairOf(cert: string, key: string, name: string, now: number, roots: readonly string[]): Promise<Pair | { fault: Fault; endsAt?: number }> {
  let read: X509Certificate
  let context: SecureContext
  try {
    read = new X509Certificate(cert)
    const secret = createPrivateKey(key)
    if (!read.checkPrivateKey(secret)) return { fault: 'key' }
    context = tls.createSecureContext({ cert, key })
  } catch {
    return { fault: 'form' }
  }
  const [from, endsAt] = [Date.parse(read.validFrom), Date.parse(read.validTo)]
  if (read.checkHost(name, { subject: 'never' }) === undefined) return { fault: 'name' }
  if (!(from <= now && now < endsAt)) return { fault: 'dates', endsAt }
  const fault = await chainFault(context, name, roots)
  return fault ? { fault } : { context, from, endsAt }
}

/** A notice with its `{name}` filled in. */
export const named = ({ text, next }: Notice, shown: string): Pick<Notice, 'text' | 'next'> => ({ text: text.replaceAll('{name}', shown), next })

/** What an answer says in place of the name, where it may not hold it. */
export const UNNAMED = "the phone room's own name"

export function openOwnName({ folder, now, looked, roots = tls.rootCertificates, lookup = async name => (await lookUp(name, { all: true })).map(({ address }) => address) }: OwnNameOptions): OwnName {
  let entry: PhoneName | undefined
  let wrong: keyof PhoneName | undefined
  let isUnread = false
  let pair: Pair | undefined
  /** The files' times and sizes at the last read, and what was wrong with them then, for how many checks in a row. */
  let stamp = ''
  let fault: { fault: Fault; endsAt?: number; checks: number } | undefined

  /** The last answer, for one name and address, and the question under way. */
  let answer: { of: string; isHere: boolean } | undefined
  /** What was asked about last. An answer about another name or address counts for nothing. */
  let wanted: { of: string; address: string } | undefined
  let asking: { of: string; done: Promise<void> } | undefined
  /** The names whose lookup the system still works on: none is asked twice at once, however slow its DNS server is. */
  const under = new Set<string>()

  function take(next: PhoneName | undefined): void {
    if (next?.name !== entry?.name) {
      pair = undefined
      answer = undefined
    }
    if (next?.name !== entry?.name || next?.certificate !== entry?.certificate || next?.key !== entry?.key) {
      stamp = ''
      fault = undefined
    }
    entry = next
  }

  function stampOf({ certificate, key }: PhoneName): string | undefined {
    try {
      const files = [certificate, key].map(path => statSync(path))
      if (files.some(file => !file.isFile() || file.size > MAX_FILE)) return undefined
      return files.map(({ mtimeMs, size }) => `${mtimeMs} ${size}`).join(' ')
    } catch {
      return undefined
    }
  }

  async function readPair(from: PhoneName): Promise<void> {
    const seen = stampOf(from)
    if (seen !== undefined && seen === stamp && !fault) return
    const failed = (what: { fault: Fault; endsAt?: number }) => (fault = { ...what, checks: (fault?.checks ?? 0) + 1 })
    if (seen === undefined) return void failed({ fault: 'files' })
    let texts: string[]
    try {
      texts = await Promise.all([from.certificate, from.key].map(path => readFile(path, 'utf8')))
    } catch {
      return void failed({ fault: 'files' })
    }
    const found = await pairOf(texts[0], texts[1], from.name, now(), roots)
    if ('fault' in found) return void failed(found)
    pair = found
    stamp = seen
    fault = undefined
  }

  function read(): void {
    const found = readPhoneName(folder)
    isUnread = 'isUnread' in found
    // A file caught half saved, or typed wrong, changes nothing: the last good entry stays.
    if ('isUnread' in found) return
    wrong = 'wrong' in found ? found.wrong : undefined
    take('entry' in found ? found.entry : undefined)
  }

  function look(address: string, isFresh: boolean): void {
    if (!entry) return
    const { name } = entry
    const of = `${name} ${address}`
    wanted = { of, address }
    if (answer?.of !== of) answer = undefined
    if (asking?.of === of || under.has(name) || (answer?.isHere && !isFresh)) return
    under.add(name)
    let timer: NodeJS.Timeout | undefined
    const found = lookup(name).catch((): string[] => []).finally(() => under.delete(name))
    const late = new Promise<string[]>(done => (timer = setTimeout(() => done([]), LOOKUP_MS)))
    const mine = { of, done: Promise.resolve() }
    mine.done = Promise.race([found, late]).then(addresses => {
      clearTimeout(timer)
      if (asking !== mine) return
      asking = undefined
      // Another name or address is in question since.
      if (wanted?.of !== of) return void (wanted && look(wanted.address, true))
      // A phone may take any of them.
      answer = { of, isHere: addresses.length > 0 && addresses.every(one => one === address) }
      looked()
    })
    asking = mine
  }

  const isGood = () => entry !== undefined && pair !== undefined && now() < pair.endsAt

  return {
    read,
    async check() {
      read()
      if (entry) await readPair(entry)
    },
    name: () => entry?.name,
    context: () => (isGood() ? pair?.context : undefined),
    look,
    leadsHere: () => answer?.isHere,
    settled: async () => asking?.done,
    notices() {
      const said: Notice[] = []
      if (isUnread) said.push(OWN_NAME_SAYS.settings)
      if (wrong) said.push(OWN_NAME_SAYS.entry(wrong))
      if (!entry) return said
      const day = (at: number) => new Date(at).toISOString().slice(0, 10)
      if (!isGood()) {
        // Files that ended say that they did. New ones that cannot be used say why, once a tool has had the time to write them whole.
        const isOver = fault?.fault === 'dates' && fault.endsAt !== undefined && fault.endsAt <= now()
        said.push(isOver || (pair !== undefined && (fault?.checks ?? 0) < FAILS) ? OWN_NAME_SAYS.ended : OWN_NAME_SAYS.never(fault?.fault ?? 'files'))
      } else if (fault && fault.checks >= FAILS) said.push(OWN_NAME_SAYS.unusable(fault.fault))
      if (isGood() && pair && pair.endsAt - now() < (pair.endsAt - pair.from) / 4) said.push(OWN_NAME_SAYS.ends(day(pair.endsAt)))
      if (answer?.isHere === false) said.push(OWN_NAME_SAYS.elsewhere)
      return said
    },
  }
}
