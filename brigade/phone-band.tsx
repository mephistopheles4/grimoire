import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import {
  homeFrom, parsePhoneBand, phoneBandLines, phoneFile,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-view.ts'

// Phone access in every chat's band (docs/spec/0034-incantation-from-a-phone.md, S4.6): while the
// switch is on, a line above the prompt says `Network access on` with the address and who has joined,
// or why nothing listens. It reads run/phone, which the Brigade service writes, every 2 seconds, and
// draws whether or not voice is on. No file is a switch that is off, and no line. The names are
// what each person typed; no lead tool reads the line.

/** How often the file is read. */
export const PHONE_BAND_MS = 2000

// The file's text as last read: a change redraws.
const bandAtom = atom({ plugin: 'grimoire', key: 'phoneBand' } as const, '')

let timer: Timer | undefined
let beat = -Infinity
let starting = false

const homeOf = async ($: EngineInterface): Promise<string | undefined> => homeFrom(await $.env.get('USERPROFILE'), await $.env.get('HOME'))

async function readBand($: EngineInterface, home: string) {
  let raw = ''
  try {
    raw = String(await $.fs.read(phoneFile(home)))
  } catch (e) {
    // A file that will not read mid-rename changes nothing; one that is gone is off.
    if (!/ENOENT|no such file|not found/i.test(String((e as Error)?.message ?? e))) return
  }
  if (raw !== (await read($, bandAtom))) await update($, bandAtom, () => raw)
}

// The reads start at the first draw, as the mic band's do, and start again when their beat has gone quiet.
async function begin($: EngineInterface) {
  if (starting) return
  starting = true
  try {
    const now = await $.clock.now()
    if (timer !== undefined && now - beat >= 0 && now - beat <= 2 * PHONE_BAND_MS) return
    timer?.cancel()
    const home = await homeOf($)
    if (home === undefined) return
    beat = now
    let busy = false
    const tick = () => {
      if (busy) return
      busy = true
      void Promise.resolve($.clock.now())
        .then(t => (beat = t))
        .then(() => readBand($, home))
        .catch(() => undefined)
        .finally(() => (busy = false))
    }
    timer = $.clock.every(PHONE_BAND_MS, tick)
    tick()
  } finally {
    starting = false
  }
}

export function registerPhoneBand(on: On): void {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    let lines: string[] = []
    try {
      await begin($)
      const band = parsePhoneBand(await read($, bandAtom))
      if (band !== null && !e.props.hasSurvey) lines = phoneBandLines(band, Number(await $.clock.now()))
    } catch {
      lines = []
    }
    if (lines.length === 0) return next(e)
    const beneath = await next(e)
    try {
      const { Box, Text } = $.ui.resolve(e)
      return (
        <Box key="phone-band" flexDirection="column">
          {lines.map((line, i) => (
            <Text key={`phone-${i}`} color={i === 0 ? 'warning' : undefined} bold={i === 0} wrap="wrap">
              {line}
            </Text>
          ))}
          {beneath}
        </Box>
      )
    } catch {
      return beneath
    }
  }).catch(($, e, next) => next(e))
}
