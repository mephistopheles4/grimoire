import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import {
  homeFrom, parsePhoneBand, phoneBandLines, phoneFile,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-view.ts'
import {
  relayBound,
// @ts-ignore TS5097: Node needs the extension.
} from './voice-relay.ts'

// Phone access in every chat's band (docs/spec/incantation/03-modules.md): while the
// switch is on, a line above the prompt says `Multiplayer is on` with the address and who has joined,
// or why nothing listens. It reads run/network, which the Brigade service writes, every 2 seconds, and
// draws whether or not voice is on. With no file the switch is off, and the band draws no line. The names are
// what each person typed; no lead tool reads the line.
//
// When the switch turns on by any route but a command typed in this chat, which says so in its own
// reply, the chat that holds voice gets one note in its conversation (S4.6): the popup's switch is a
// press on that chat's page.

/** How often the file is read. */
export const PHONE_BAND_MS = 2000

// The file's text as last read: a change redraws.
const bandAtom = atom({ plugin: 'grimoire', key: 'phoneBand' } as const, '')

let timer: Timer | undefined
// Whether a read has been made: the switch that was already on when the mod started is no news.
let hasRead = false
// Whether this `on` has had its note, or needs none: with the file gone the switch is off, and the next one is news.
let isNoted = false
// When a command typed in this chat turned it on.
let typedOnAt = -Infinity
const TYPED_MS = 10_000

/** A command typed in this chat has just turned it on, and its reply says so. */
export function markTypedOn(now: number): void {
  typedOnAt = now
}

/** The conversation's note when multiplayer turns on (S4.6). */
// The join code is never in it: the note goes to the model's provider (docs/spec/incantation/03-modules.md).
export const onNote = (link: string): string =>
  `Multiplayer is on. People on this Wi-Fi who have the code can join this session at ${link} and talk to it; the QR code and the code are on this computer's Incantation page. Type /incantation phone off to stop it.`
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
  const was = String(await read($, bandAtom))
  if (raw === '') isNoted = false
  else if (!hasRead) isNoted = true
  hasRead = true
  if (raw === was) return
  await update($, bandAtom, () => raw)
  const band = parsePhoneBand(raw)
  // Once for each `on`, when it first listens: a room that closed and listens again, as after a trip, is no news.
  if (isNoted || band?.link === undefined) return
  isNoted = true
  if (!relayBound() || Number(await $.clock.now()) - typedOnAt < TYPED_MS) return
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: `Brigade (plugin note): ${onNote(band.link)}` }] } })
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
