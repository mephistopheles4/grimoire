// The port kept for the PC's Incantation page (docs/spec/0044-incantation-hears-through-the-page.md,
// S7.2). A browser keeps its mic grant per origin, and the origin has the port, so the page listens on
// the same one at each link. It is picked once per install from 20000 to 29999, below every system's
// ephemeral range, and kept in `page-port.json` in the service's state folder, where the owner can change it.

import { randomInt } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const PAGE_PORT_FILE = 'page-port.json'
export const PAGE_PORTS = { from: 20000, to: 29999 } as const

const isPort = (port: unknown): port is number => Number.isInteger(port) && (port as number) >= 1024 && (port as number) <= 65535

/** The kept port: the one in the file, or, with none there that reads as a port, a new one picked and written. Undefined when none can be kept. */
export function keptPagePort(folder: string, pick = () => randomInt(PAGE_PORTS.from, PAGE_PORTS.to + 1)): number | undefined {
  const file = join(folder, PAGE_PORT_FILE)
  try {
    const { port } = JSON.parse(readFileSync(file, 'utf8')) as { port?: unknown }
    if (isPort(port)) return port
  } catch {
    // None yet, or not one this can read: a new one takes its place.
  }
  const port = pick()
  try {
    mkdirSync(folder, { recursive: true })
    writeFileSync(file, `${JSON.stringify({ port })}\n`)
  } catch {
    // Unkept, the page listens on any free port, as before.
    return undefined
  }
  return port
}
