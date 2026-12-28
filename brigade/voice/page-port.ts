// The port kept for the PC's Incantation page (incantation C28,
// S7.2). A browser keeps its mic grant per origin, and the origin has the port, so the page listens on
// the same one at each link. It is picked once per install from 20000 to 29999, below every system's
// ephemeral range, and kept in `page-port.json` in the service's state folder, where the owner can change it.
// A browser may also keep a sign-in for that address (./page-keys.ts), so no other page is ever served there: the
// pop-out of Codex and Antigravity has a port and a file of its own, and never the same number.

import { randomInt } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const PAGE_PORT_FILE = 'page-port.json'
export const POPOUT_PORT_FILE = 'popout-port.json'
export const PAGE_PORTS = { from: 20000, to: 29999 } as const

const isPort = (port: unknown): port is number => Number.isInteger(port) && (port as number) >= 1024 && (port as number) <= 65535

/** The port in one of the two files, or undefined with none there that reads as one. */
function portIn(folder: string, name: string): number | undefined {
  try {
    const { port } = JSON.parse(readFileSync(join(folder, name), 'utf8')) as { port?: unknown }
    return isPort(port) ? port : undefined
  } catch {
    return undefined
  }
}

/** The Incantation page's port as it is kept now, for the other pages, which never listen there. It picks none. */
export const portOfPage = (folder: string): number | undefined => portIn(folder, PAGE_PORT_FILE)

const pickPort = () => randomInt(PAGE_PORTS.from, PAGE_PORTS.to + 1)

/** The kept port: the one in the file, or, with none there that reads as a port, a new one picked and written. Undefined when none can be kept. */
export function keptPagePort(folder: string, pick = pickPort): number | undefined {
  return portOfPage(folder) ?? keepPort(folder, PAGE_PORT_FILE, pick, portIn(folder, POPOUT_PORT_FILE))
}

/** The same for the pop-out of Codex and Antigravity. */
export function keptPopoutPort(folder: string, pick = pickPort): number | undefined {
  const page = portOfPage(folder)
  const kept = portIn(folder, POPOUT_PORT_FILE)
  return kept !== undefined && kept !== page ? kept : keepPort(folder, POPOUT_PORT_FILE, pick, page)
}

function keepPort(folder: string, name: string, pick: () => number, taken: number | undefined): number | undefined {
  let port = pick()
  while (port === taken) port = pick()
  try {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, name), `${JSON.stringify({ port })}\n`)
  } catch {
    // Unkept, the page listens on any free port, as before.
    return undefined
  }
  return port
}
