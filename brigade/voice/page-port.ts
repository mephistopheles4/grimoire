// The ports kept for the pages on this computer (incantation C28 and C172, brigade-panel C106). A browser keeps its mic grant
// per origin, and a sign-in for that address (./page-keys.ts), and the origin has the port, so such a page listens on the
// same one at each link. Each is picked once per install from 20000 to 29999, below every system's ephemeral range, and
// kept in a file of its own in the service's state folder, where the owner can change it. No two pages share a number,
// and no other page that grimoire serves listens on one of them.

import { randomInt } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Incantation's page, Brigade's, and the pop-out of Codex and Antigravity. Where two hold one number, the first here keeps it. */
export const PORT_FILES = ['page-port.json', 'brigade-port.json', 'popout-port.json'] as const
export type PortFile = (typeof PORT_FILES)[number]
export const PAGE_PORTS = { from: 20000, to: 29999 } as const

const isPort = (port: unknown): port is number => Number.isInteger(port) && (port as number) >= 1024 && (port as number) <= 65535

/** The port in one of the files, or undefined with none there that reads as one. */
function portIn(folder: string, name: PortFile): number | undefined {
  try {
    const { port } = JSON.parse(readFileSync(join(folder, name), 'utf8')) as { port?: unknown }
    return isPort(port) ? port : undefined
  } catch {
    return undefined
  }
}

const portsIn = (folder: string, names: readonly PortFile[]) => names.map(name => portIn(folder, name)).filter(port => port !== undefined)

/** Every kept port as it is now, for a page that listens on any free one. It picks none. */
export const keptPorts = (folder: string): number[] => portsIn(folder, PORT_FILES)

const pickPort = () => randomInt(PAGE_PORTS.from, PAGE_PORTS.to + 1)

/** The port kept in this file, or, with none there that reads as a port or one that a file before it holds, a new one picked and written. Undefined when none can be kept. */
export function keptPortOf(folder: string, name: PortFile, pick = pickPort): number | undefined {
  const kept = portIn(folder, name)
  if (kept !== undefined && !portsIn(folder, PORT_FILES.slice(0, PORT_FILES.indexOf(name))).includes(kept)) return kept
  const taken = portsIn(folder, PORT_FILES.filter(other => other !== name))
  let port = pick()
  while (taken.includes(port)) port = pick()
  try {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, name), `${JSON.stringify({ port })}\n`)
  } catch {
    // Unkept, the page listens on any free port, as before.
    return undefined
  }
  return port
}
