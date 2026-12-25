// Which network a Mac or a Linux computer is on (docs/adr/0086): the place that multiplayer holds to there, since
// neither system marks a network Private. A place is one Ethernet or Wi-Fi adapter with the default route, this
// computer's address on it, and its router. It is read and sends nothing. It stays in memory: no interface name, router
// address, hardware address or program output goes into a file, a log, an answer or an error.

import { execFile } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { endianness, networkInterfaces } from 'node:os'
import { unixEnv } from './opener.ts'
import type { Network } from './room-door.ts'

/** One network, as this computer sees it. `hardware` is the router's hardware address, when it is known. */
export type Place = { interface: string; address: string; prefix: number; router: string; hardware?: string }

type Interfaces = () => ReturnType<typeof networkInterfaces>
/** Why a read gives no place, thrown inside a reader alone: each one answers it as its refusal. */
class NoPlace extends Error {
  readonly why: 'adapter' | 'unread'
  constructor(why: 'adapter' | 'unread') {
    super(why)
    this.why = why
  }
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/
const HARDWARE = /^[0-9a-f]{1,2}(:[0-9a-f]{1,2}){5}$/i
/** What a system shows in place of an address it does not know, or will not say. */
const PLACEHOLDERS = new Set(['00:00:00:00:00:00', 'ff:ff:ff:ff:ff:ff', '02:00:00:00:00:00'])

const numberOf = (address: string): number => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0)

/** Whether two reads show the same network. A part known in one and missing in the other is a difference. */
export const samePlace = (a: Place | undefined, b: Place | undefined): boolean =>
  a !== undefined && b !== undefined && a.interface === b.interface && a.address === b.address && a.prefix === b.prefix && a.router === b.router && a.hardware === b.hardware

/** Whether a connection's remote address is in this network's range. One that does not parse is not. */
export function isWithin(remote: string | undefined, { address, prefix }: Pick<Place, 'address' | 'prefix'>): boolean {
  const plain = (remote ?? '').replace(/^::ffff:/i, '')
  if (!IPV4.test(plain) || !IPV4.test(address) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false
  const size = 2 ** (32 - prefix)
  return Math.floor(numberOf(plain) / size) === Math.floor(numberOf(address) / size)
}

/** The router's hardware address in one form, or undefined for a placeholder. */
function hardwareOf(text: string): string | undefined {
  if (!HARDWARE.test(text)) throw new NoPlace('unread')
  const whole = text.toLowerCase().split(':').map(part => part.padStart(2, '0')).join(':')
  return PLACEHOLDERS.has(whole) ? undefined : whole
}

/** This computer's address on that interface: the one in the router's range, where it has more than one. */
function addressOn(name: string, router: string, interfaces: Interfaces): Pick<Place, 'address' | 'prefix'> {
  const found = (interfaces()[name] ?? [])
    .filter(({ family, internal, cidr }) => family === 'IPv4' && !internal && cidr !== null)
    .map(({ address, cidr }) => ({ address, prefix: Number(cidr?.split('/')[1]) }))
  const one = found.find(own => isWithin(router, own)) ?? found[0]
  if (!one || !isWithin(one.address, one)) throw new NoPlace('unread')
  return one
}

const networkOf = (place: Place): Network => ({ address: place.address, place })

async function answered(read: () => Promise<Place>): Promise<Network> {
  try {
    return networkOf(await read())
  } catch (problem) {
    return { refused: problem instanceof NoPlace ? problem.why : 'unread' }
  }
}

// --- macOS ---

const SCUTIL = '/usr/sbin/scutil'
const SCUTIL_MS = 2000

/** Runs `scutil`, which reads its commands on standard input, with nothing of this session's environment. */
function scutil(command: string): Promise<string> {
  return new Promise((done, failed) => {
    const child = execFile(SCUTIL, [], { env: unixEnv(process.env), timeout: SCUTIL_MS, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 }, (problem, stdout) =>
      problem ? failed(new NoPlace('unread')) : done(stdout))
    child.stdin?.on('error', () => {})
    child.stdin?.end(`${command}\n`)
  })
}

/** The top-level keys of what `scutil` shows, or undefined for a state that is not there. A key given twice is not read. */
function shown(text: string): Map<string, string> | undefined {
  const lines = text.split('\n').map(line => line.trim()).filter(line => line !== '')
  if (lines.length === 1 && lines[0] === 'No such key') return undefined
  if (lines.shift() !== '<dictionary> {' || lines.pop() !== '}') throw new NoPlace('unread')
  const keys = new Map<string, string>()
  let depth = 0
  for (const line of lines) {
    if (line === '}') depth--
    else {
      const [, key, value] = /^(\S+) : (.*)$/.exec(line) ?? []
      const opens = /^<(array|dictionary)> \{$/.test(value ?? '')
      if (depth === 0) {
        if (key === undefined || keys.has(key)) throw new NoPlace('unread')
        keys.set(key, value)
      }
      if (opens) depth++
    }
    if (depth < 0) throw new NoPlace('unread')
  }
  if (depth !== 0) throw new NoPlace('unread')
  return keys
}

export const readMacNetwork = ({ run = scutil, interfaces = networkInterfaces }: { run?(command: string): Promise<string>; interfaces?: Interfaces } = {}): Promise<Network> =>
  answered(async () => {
    const primary = shown(await run('show State:/Network/Global/IPv4'))
    const router = primary?.get('Router')
    // No default route, or one with no router, as a VPN's can be.
    if (!primary || router === undefined) throw new NoPlace('adapter')
    const name = primary.get('PrimaryInterface')
    const service = primary.get('PrimaryService')
    if (name === undefined || service === undefined || !/^[\w.-]{1,64}$/.test(service)) throw new NoPlace('unread')
    if (!/^en\d{1,3}$/.test(name)) throw new NoPlace('adapter')
    if (!IPV4.test(router)) throw new NoPlace('unread')
    const state = shown(await run(`show State:/Network/Service/${service}/IPv4`))
    if (!state) throw new NoPlace('unread')
    const resolved = state.get('ARPResolvedHardwareAddress')
    const isRouters = state.get('ARPResolvedIPAddress') === router && (state.get('InterfaceName') ?? name) === name
    const hardware = resolved !== undefined && isRouters ? hardwareOf(resolved) : undefined
    return { interface: name, ...addressOn(name, router, interfaces), router, ...(hardware ? { hardware } : {}) }
  })

// --- Linux, with no program ---

const UP = 0x1
const GATEWAY = 0x2
const REJECT = 0x200
const RESOLVED = 0x2

/** An address of `/proc/net/route`: one number in this computer's own byte order, as hex. */
function routeAddress(hex: string): string {
  const bytes = Buffer.from(hex, 'hex')
  return [...(endianness() === 'LE' ? bytes.reverse() : bytes)].join('.')
}

/** The rows of a `/proc` table, without its heading. */
const rowsOf = (text: string): string[][] => text.split('\n').slice(1).map(line => line.trim()).filter(line => line !== '').map(line => line.split(/\s+/))

export type LinuxFiles = { read(path: string): Promise<string>; isThere(path: string): Promise<boolean> }

const linuxFiles: LinuxFiles = {
  read: path => readFile(path, 'utf8'),
  isThere: path => access(path).then(() => true, () => false),
}

export const readLinuxNetwork = ({ files = linuxFiles, interfaces = networkInterfaces }: { files?: LinuxFiles; interfaces?: Interfaces } = {}): Promise<Network> =>
  answered(async () => {
    const table = await files.read('/proc/net/route')
    if (!/^Iface\s+Destination\s+Gateway\s+Flags\s+RefCnt\s+Use\s+Metric\s+Mask\b/.test(table)) throw new NoPlace('unread')
    const routes = rowsOf(table).map(([name, to, gateway, flags, , , metric, mask]) => {
      if (![to, gateway, mask].every(hex => /^[0-9A-F]{8}$/i.test(hex ?? '')) || !/^[0-9A-F]{4,8}$/i.test(flags ?? '') || !/^\d{1,10}$/.test(metric ?? '')) throw new NoPlace('unread')
      return { name, isDefault: Number(`0x${to}`) === 0 && Number(`0x${mask}`) === 0, gateway, flags: Number(`0x${flags}`), metric: Number(metric) }
    }).filter(({ isDefault, flags }) => isDefault && (flags & UP) !== 0 && (flags & REJECT) === 0)
    const lowest = Math.min(...routes.map(({ metric }) => metric))
    const first = routes.filter(({ metric }) => metric === lowest)
    // None, or two of the same metric.
    if (first.length !== 1) throw new NoPlace('adapter')
    const [{ name, gateway, flags }] = first
    if (!/^(?!\.+$)[\w.-]{1,15}$/.test(name)) throw new NoPlace('unread')
    // Ethernet or Wi-Fi, with a device behind it: a VPN, a bridge and a container's link have none.
    if ((await files.read(`/sys/class/net/${name}/type`)).trim() !== '1' || !(await files.isThere(`/sys/class/net/${name}/device`))) throw new NoPlace('adapter')
    if ((flags & GATEWAY) === 0) throw new NoPlace('adapter')
    const router = routeAddress(gateway)
    const known = rowsOf(await files.read('/proc/net/arp')).find(([address, , state, , , device]) => address === router && device === name && (Number(state) & RESOLVED) !== 0)
    const hardware = known ? hardwareOf(known[3]) : undefined
    return { interface: name, ...addressOn(name, router, interfaces), router, ...(hardware ? { hardware } : {}) }
  })
