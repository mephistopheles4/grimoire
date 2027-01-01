import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import {
  EASE_MS, EASE_STEPS, ROOM_WORDS, SLOW_EVERY, SPOKEN_STEP, TICK_MS, advanceLine, clickFile, clickText, colorAt, commandFile, fullWidth, hiddenFile, homeFrom, isTyped, joinedFile, labelOf, levelsFile, micFile, micNote, parseJoined, parseLevels, parseRoomWord, parseSpoken, roomLine, speakersFile, spokenFile, spokenWindow, toggleFor, typedFile, voiceFile, voiceToggleFor, voicesFile, voicesNote,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-view.ts'
import type { Line, MicFrame, RoomWord, ShownChat } from './mic-view.ts'
import {
  relayBound, relayResumed,
// @ts-ignore TS5097: Node needs the extension.
} from './voice-relay.ts'
import {
  VOICE_SAYS, isPageThere, openVoicePage, opensInDefault, showVoicePage, takeStart,
// @ts-ignore TS5097: Node needs the extension.
} from './voice-page.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadBeat } from './mod/lead-ask.ts'
import {
  orbSvg,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-svg.ts'

// The Incantation mic band: a row above the prompt that shows what the voice
// listener is doing, a wave of what it hears, and a button that mutes and
// unmutes it. The terminal's status line is not drawn by the desktop app, so
// this is the one place both draw. A surface with an `Svg` element (the
// desktop, the editor and the mobile app) draws an orb with the wave flowing
// out of it as an image (mic-svg.ts); one without (the terminal) draws the wave
// as two block rows as wide as the terminal.
//
// It reads one file the listener writes, run/levels, four times a second while
// a listener is writing and once in eight ticks while none is, and it writes
// one word, mute or unmute, to run/command when the button is pressed. It
// holds the loudness as 24 digits and nothing of what the person said,
// runs no process and keeps nothing across sessions. With no listener, it draws
// nothing.
//
// It also shows what Claude has said aloud, in order, so a person who was away
// can read it. The listener keeps the newest 20 lines in run/spoken until it
// stops. A heard turn or a typed message changes nothing on screen: the next line
// said begins a new group, and the lines before it wait behind a button. The band holds them in this module's memory only, and drops them
// when the file goes or no listener is writing. Every session's band shows
// them, as it shows the wave. No lead tool reads them. In the session that
// started the listener, the person's own typed message writes one fixed word to
// run/typed; only where the message came from is read, never its text.
//
// With other chats in the voice room, run/joined says who they are, each with its app and whether it is
// answering, and each one's Remove writes `remove` and its name to run/command. Each spoken line then opens with its
// speaker's name (GRIM-624).

//
// The Incantation page in a browser is voice-page.ts's. The band has the button that opens it, and
// its beat tells that file that this chat has started voice, or that none is on.
//
// Hide takes the band away in every chat on this computer while such a page is open, by a word in
// run/hidden that each chat's band reads (GRIM-828). It is back when the page has gone, and when voice
// starts. A chat that gets no answer about the page draws its own band. No lead tool reads whether it is hidden.

const frameAtom = atom({ plugin: 'grimoire', key: 'micFrame' } as const, null)
const prevAtom = atom({ plugin: 'grimoire', key: 'micPrev' } as const, '')
const voiceAtom = atom({ plugin: 'grimoire', key: 'micVoiceMuted' } as const, false)
// The line for a phone that left the mic (docs/spec/incantation/03-modules.md), or ''.
const noteAtom = atom({ plugin: 'grimoire', key: 'micPhoneNote' } as const, '')
// The lines themselves are in `said` below; state holds only a count that redraws the band, and the scroll.
const spokenAtom = atom({ plugin: 'grimoire', key: 'micSpoken' } as const, 0)
const upAtom = atom({ plugin: 'grimoire', key: 'micSpokenUp' } as const, 0)
// Who was brought into the voice room.
const joinedAtom = atom({ plugin: 'grimoire', key: 'micJoined' } as const, [])
const hiddenAtom = atom({ plugin: 'grimoire', key: 'micHidden' } as const, false)
const easeAtom = atom({ plugin: 'grimoire', key: 'micEase' } as const, { from: 'listening', to: 'listening', step: EASE_STEPS })

/** How far ahead of the clock each picture is laid out, ms: the desktop starts
 *  a picture's animations a moment after the draw. Fixed, from a live trial. */
const LEAD_MS = 100

/** Cells the word and the four buttons take of the band's first row, and the
 *  least that must be left between them for the spoken lines to sit there. */
const BESIDE_TAKEN = 73
const BESIDE_LEAST = 40

/** How often a hidden band asks whether the page is still there. */
const PAGE_LOOK_MS = 5000
/** How soon it asks again after no answer: a new chat's connection to the service may still be on its way. */
const PAGE_RETRY_MS = 1000

let timer: Timer | undefined
/** When it last asked. */
let looked = -Infinity
/** When the looks began to get no answer. */
let missedFrom: number | undefined
/** Whether they got none for PAGE_LOOK_MS: this chat then draws the band, as the only sign that the mic is on. */
let isUnsure = false
function sure() {
  missedFrom = undefined
  isUnsure = false
}
let eases: Timer[] = []
let generation = 0
let quiet = 0
// The moment of the last read that gave a reading. Unchanged readings are not
// redrawn, so the drawn frame's own stamp can be old while the listener is
// plainly writing; a read that fails is judged against this instead.
let seen = -Infinity
// Whether this chat's own voice was on at the last beat.
let wasBound = false
let saidRaw = ''
let said = parseSpoken('')

// Leaves a click's word for the listener, one press after another. No waiting click, or one that will not read, is none to go beside.
let pressed: Promise<unknown> = Promise.resolve()
async function press($: EngineInterface, dir: string, word: string) {
  const mine = pressed.then(async () => {
    const waiting = await $.fs.read(commandFile(dir)).then(String, () => undefined)
    const path = clickFile(dir, word, waiting)
    const there = path === commandFile(dir) ? waiting : await $.fs.read(path).then(String, () => undefined)
    await $.fs.write(path, clickText(word, there))
  })
  pressed = mine.catch(() => {})
  await mine
}

// What run/spoken holds now. A file that is not there is no lines; one that will
// not read (a rename mid-write on Windows) changes nothing. New lines open at the newest.
async function readSpoken($: EngineInterface, dir: string, live: () => boolean, listening: boolean) {
  let raw = ''
  if (listening) {
    try {
      raw = String(await $.fs.read(spokenFile(dir)))
    } catch (e) {
      if (!isGone(e)) return
    }
  }
  if (!live() || raw === saidRaw) return
  saidRaw = raw
  said = parseSpoken(raw)
  await update($, upAtom, () => 0)
  await update($, spokenAtom, n => (Number(n) || 0) + 1)
}

// Back in every chat once the page has gone. The beat does not wait for the answer.
async function lookForPage($: EngineInterface, dir: string, now: number) {
  if (now - looked < (missedFrom === undefined ? PAGE_LOOK_MS : PAGE_RETRY_MS)) return
  looked = now
  const isThere = await isPageThere($).catch(() => undefined)
  if (isThere === undefined) {
    missedFrom ??= now
    isUnsure = now - missedFrom >= PAGE_LOOK_MS
  } else sure()
  // The engine gives a mod no way to delete a file: any other word is a band that shows.
  if (isThere === false) await $.fs.write(hiddenFile(dir), 'shown')
}

const isGone = (e: unknown): boolean => /ENOENT|no such file|not found/i.test(String((e as Error)?.message ?? e))

const wordOf = (v: unknown): RoomWord => ((ROOM_WORDS as readonly unknown[]).includes(v) ? (v as RoomWord) : 'listening')

/** A reading, and what the room does while this computer's mic is muted: its mute changes the label and the button alone (GRIM-878). */
type Reading = MicFrame & { room?: RoomWord }
const roomOf = ({ word, room }: Reading): RoomWord => wordOf(word === 'muted' ? room : word)

const homeOf = async ($: EngineInterface): Promise<string | undefined> => homeFrom(await $.env.get('USERPROFILE'), await $.env.get('HOME'))

// One reading. A file that is not there clears the band at once; one that
// will not read leaves what it showed until its stamp goes stale.
async function tick($: EngineInterface, dir: string, live: () => boolean) {
  if (!live()) return
  if (relayBound() !== wasBound) {
    wasBound = !wasBound
    // Voice goes on whatever comes of the page.
    if (wasBound) void showVoicePage($, !relayResumed()).catch(() => undefined)
  }
  const path = levelsFile(dir)
  const now = await $.clock.now()
  // Also while a listener runs: a chat can be made a lead then too. The beat does not wait for the service.
  void leadBeat($, now).catch(() => undefined)
  // A file that is not there is no listener: null at once. Any other read
  // failure (a rename mid-write on Windows) is no new reading.
  let next: Reading | null | undefined
  try {
    next = parseLevels(String(await $.fs.read(path)), now)
  } catch (e) {
    next = isGone(e) ? null : undefined
  }
  if (next?.word === 'muted') {
    try {
      // The word alone: who is heard stays in the file.
      next = { ...next, room: parseRoomWord(await $.fs.read(speakersFile(dir)), now) }
    } catch {
      // An older listener, or a rename mid-write: the room is listening.
    }
  }
  if (!live()) return
  // The voice's own switch: a missing or unreadable file is a voice that is on.
  let voiceMuted = false
  try {
    voiceMuted = String(await $.fs.read(voiceFile(dir))).trim() === 'muted'
  } catch {
    voiceMuted = false
  }
  if (voiceMuted !== Boolean(await read($, voiceAtom))) await update($, voiceAtom, () => voiceMuted)
  // A page that let go of the mic, or the voices' word (S8.7.2): the band says so. No file, or one that will not read, is no line.
  let note = ''
  try {
    note = micNote(String(await $.fs.read(micFile(dir)))) ?? ''
  } catch {
    note = ''
  }
  if (!note) {
    try {
      note = voicesNote(String(await $.fs.read(voicesFile(dir)))) ?? ''
    } catch {
      note = ''
    }
  }
  if (note !== String((await read($, noteAtom)) ?? '')) await update($, noteAtom, () => note)
  // Set before the reading is, so a chat opened after the press never draws the band first.
  let isHidden = false
  try {
    isHidden = String(await $.fs.read(hiddenFile(dir))).trim() === 'hidden'
  } catch {
    isHidden = false
  }
  if (!live()) return
  if (!isHidden) sure()
  if ((isHidden && !isUnsure) !== Boolean(await read($, hiddenAtom))) await update($, hiddenAtom, () => isHidden && !isUnsure)
  let chats: ShownChat[] = []
  try {
    chats = parseJoined(String(await $.fs.read(joinedFile(dir))), now).map(({ name, app, is }) => ({ name, app, ...(is && { is }) }))
  } catch {
    chats = []
  }
  if (JSON.stringify(chats) !== JSON.stringify(await read($, joinedAtom))) await update($, joinedAtom, () => chats)
  const was = (await read($, frameAtom)) as Reading | null
  if (next) seen = now
  if (next === undefined) next = was !== null && Math.abs(now - seen) <= 10_000 ? was : null
  quiet = next === null ? quiet + 1 : 0
  await readSpoken($, dir, live, next !== null)
  if (!live()) return
  if (next === null && was === null) {
    if (wasBound) return
    return takeStart($, dir, now)
  }
  if (next !== null && isHidden) void lookForPage($, dir, now).catch(() => undefined)
  if (next !== null && was !== null && next.word === was.word && roomOf(next) === roomOf(was) && next.digits === was.digits) return
  // While Claude speaks the picture draws no loudness, so a new reading changes
  // nothing in it; redrawing it anyway restarted its ripple four times a second,
  // and a redraw that started late threw the ripple back.
  if (next !== null && was !== null && next.word === was.word && roomOf(next) === 'speaking' && roomOf(was) === 'speaking') return
  // Every new reading is drawn (four a second), and nothing between but the
  // colour ease: on a change of word the ease redraws the same reading at 75 ms
  // steps, and the picture's clock holds through those redraws. A change of word
  // draws at once, as any new reading does.
  await update($, prevAtom, () => (was === null ? '' : was.digits))
  await update($, frameAtom, () => next)
  if (next !== null && (was === null || roomOf(was) !== roomOf(next))) {
    const to = roomOf(next)
    const from = was === null ? to : roomOf(was)
    await update($, easeAtom, () => ({ from, to, step: 0 }))
    for (const t of eases) t.cancel()
    eases = []
    for (let i = 1; i <= EASE_STEPS; i++) {
      eases.push($.clock.after(EASE_MS * i, () => void (live() && update($, easeAtom, s => (s.to === to ? { ...s, step: i } : s)))))
    }
  }
}

// The reads start at the first draw of the band, once: the mod has one
// session.start hook already, and the band draws as soon as the prompt does.
// A draw writes no state, so the reads are told apart by their own beat: the
// timer stamps each period on the engine clock, and a stamp within a second
// of now means they run. A timer that has gone quiet, one a reload left
// behind, or a clock that has started over, is started again.
const ALIVE_MS = 1000
let beat = -Infinity
let starting = false
async function begin($: EngineInterface) {
  if (starting) return
  starting = true
  try {
    const now = await $.clock.now()
    if (timer !== undefined && now - beat >= 0 && now - beat <= ALIVE_MS) return
    timer?.cancel()
    const dir = await homeOf($)
    if (dir === undefined) return
    const mine = ++generation
    const live = () => generation === mine
    quiet = 0
    seen = -Infinity
    looked = -Infinity
    sure()
    beat = now
    let skip = 0
    // One read at a time: a slow one must not be overtaken by the next, or an
    // older reading could be drawn over a newer one.
    let busy = false
    timer = $.clock.every(TICK_MS, () => {
      if (!live()) return
      void Promise.resolve($.clock.now()).then(t => (beat = t), () => undefined)
      // With no listener writing, one tick in SLOW_EVERY reads.
      if (quiet > 0) {
        skip = (skip + 1) % SLOW_EVERY
        if (skip !== 0) return
      }
      if (busy) return
      busy = true
      void tick($, dir, live)
        .catch(() => undefined)
        .finally(() => {
          busy = false
        })
    })
  } finally {
    starting = false
  }
}

// What the picture last drew. Its clock is taken once per reading, when that
// reading is first drawn: any other redraw of the same reading (the colour
// easing when the word changes, a button press) makes the very same picture,
// so the desktop keeps it running instead of restarting it.
let shown = { stamp: -1, t: 0, digits: '', prev: '', word: 'listening', at: 0 }

// The moment of the newest reading, kept by the mod itself (advanceLine, mic-view.ts).
let line: Line = { t: -1, stamp: 0, digits: '' }
function advance(stamp: number, digits: string, ms: number): number {
  line = advanceLine(line, stamp, digits, ms)
  return line.t
}

export function registerMic(on: On) {
  // The message goes in first, as sent; a failed mark only starts no new group.
  on('prompt.submit', async ($, e, next) => {
    const r = await next(e)
    if (!relayBound() || r.drop !== undefined || !isTyped(e)) return r
    try {
      const dir = await homeOf($)
      if (dir !== undefined) await $.fs.write(typedFile(dir), 'typed')
    } catch {
      // The next message marks it.
    }
    return r
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // With nothing to draw the hook hands the chain on untouched, so a session
    // with no listener sees the band exactly as it was.
    let frame: Reading | null = null
    try {
      await begin($)
      // A phone always draws it: the page is on the computer.
      const isHidden = e.surface !== 'mobile' && Boolean(await read($, hiddenAtom))
      frame = e.props.hasSurvey || isHidden ? null : ((await read($, frameAtom)) as Reading | null)
      if (frame !== null && parseLevels(`${frame.stamp} ${frame.word} ${frame.digits}`, frame.stamp) === null) frame = null
    } catch {
      frame = null
    }
    if (frame === null) return next(e)
    const beneath = await next(e)
    try {
      const ease = await read($, easeAtom)
      const word = roomOf(frame)
      const label = labelOf(word, frame.word === 'muted')
      const color = colorAt(wordOf(ease.from), wordOf(ease.to), Math.min(EASE_STEPS, Math.max(0, Math.trunc(Number(ease.step)) || 0)))
      const toggle = toggleFor(frame.word)
      const voiceToggle = voiceToggleFor(Boolean(await read($, voiceAtom)))
      const note = String((await read($, noteAtom)) ?? '')
      const chats = (await read($, joinedAtom)) as ShownChat[]
      const inRoom = roomLine(chats)
      const els = $.ui.resolve(e) as unknown as Record<string, (p: unknown) => unknown>
      // The picture is an Svg on every surface that has one (the desktop, the
      // editor, the mobile app); the terminal has none and draws two block rows.
      const picture = e.surface !== 'terminal'
      // A new reading: take its picture clock now, once.
      if (picture && shown.stamp !== frame.stamp) {
        const prev = String((await read($, prevAtom)) ?? '')
        shown = { stamp: frame.stamp, t: advance(frame.stamp, frame.digits, TICK_MS), digits: frame.digits, prev: shown.digits || prev, word, at: Number(await $.clock.now()) }
      }
      const { Box, Button, Text } = $.ui.resolve(e)
      const Svg = els.Svg as any
      const columns = (e as { viewport?: { columns?: number } }).viewport?.columns
      // The spoken lines: between the word and the buttons where there is room, else in a row of their own.
      await read($, spokenAtom)
      const body = Number(e.props.bodyColumns) || columns || 80
      const beside = body - BESIDE_TAKEN >= BESIDE_LEAST
      const lines = spokenWindow(said, beside ? body - BESIDE_TAKEN : body, Number(await read($, upAtom)))
      const spoken =
        said.lines.length === 0 ? null : (
          <Box key="mic-spoken" flexDirection="column" flexGrow={1} flexShrink={1}>
            {lines.earlier > 0 || lines.up > 0 ? (
              <Box key="spoken-move" flexDirection="row" alignItems="center" gap="sm">
                {lines.earlier > 0 ? <Button key="spoken-up" label={`${lines.earlier} earlier ${lines.earlier === 1 ? 'line' : 'lines'}`} onPress={() => update($, upAtom, () => lines.up + SPOKEN_STEP)} /> : null}
                {lines.up > 0 ? <Button key="spoken-down" label="Newer" onPress={() => update($, upAtom, () => Math.max(0, lines.up - SPOKEN_STEP))} /> : null}
              </Box>
            ) : null}
            {lines.rows.map((row, i) => (
              <Text key={`spoken-${i}`}>{row}</Text>
            ))}
          </Box>
        )
      // Every animation in the picture begins this far in the past.
      const el = Number(await $.clock.now()) - shown.at
      return (
        <Box key="mic-band" flexDirection="column">
          <Box key="mic-row" flexDirection="row" alignItems={spoken !== null && beside ? 'flex-start' : 'center'} justifyContent="space-between" gap="md">
            <Text color={color} bold>
              {label}
            </Text>
            {beside ? spoken : null}
            <Box key="mic-buttons" flexDirection="row" alignItems="center" gap="sm">
              <Button
                key="mic-toggle"
                label={toggle.label}
                onPress={async () => {
                  // Only for a listener that is writing now: the file is the listener's own folder's.
                  const dir = await homeOf($)
                  const now = (await read($, frameAtom)) as MicFrame | null
                  if (dir === undefined || now === null) return
                  await press($, dir, toggleFor(now.word).command)
                }}
              />
              <Button
                key="voice-toggle"
                label={voiceToggle.label}
                onPress={async () => {
                  const dir = await homeOf($)
                  const now = (await read($, frameAtom)) as MicFrame | null
                  if (dir === undefined || now === null) return
                  await press($, dir, voiceToggleFor(Boolean(await read($, voiceAtom))).command)
                }}
              />
              {/* From a phone it would open where nobody is. */}
              {e.surface === 'mobile' ? null : <Button key="open-page" label="Open page" onPress={async () => $.ui.toast(await openVoicePage($, await opensInDefault($)))} />}
              {e.surface === 'mobile' ? null : (
                <Button
                  key="hide-band"
                  label="Hide"
                  onPress={async () => {
                    const dir = await homeOf($)
                    if (dir === undefined || !(await isPageThere($))) return $.ui.toast(VOICE_SAYS.notHidden)
                    looked = Number(await $.clock.now())
                    sure()
                    try {
                      await $.fs.write(hiddenFile(dir), 'hidden')
                    } catch {
                      return $.ui.toast(VOICE_SAYS.unkept)
                    }
                    await update($, hiddenAtom, () => true)
                  }}
                />
              )}
            </Box>
          </Box>
          {note ? <Text key="mic-note">{note}</Text> : null}
          {inRoom ? (
            <Box key="mic-room" flexDirection="row" alignItems="center" gap="md">
              <Text key="mic-room-line">{inRoom}</Text>
              {chats
                .filter(({ is }) => is !== 'gone')
                .map(({ name }) => (
                  <Button
                    key={`mic-remove-${name}`}
                    label={`Remove ${name}`}
                    onPress={async () => {
                      const dir = await homeOf($)
                      if (dir !== undefined && (await read($, frameAtom)) !== null) await press($, dir, `remove ${name}`)
                    }}
                  />
                ))}
            </Box>
          ) : null}
          {beside ? null : spoken}
          {!picture ? (
            <Box key="mic-wave" flexDirection="column" overflow="hidden">
              {fullWidth(frame.digits, columns ?? 80).map((row, i) => (
                <Text key={`wave-${i}`} color={color} wrap="truncate-end">
                  {row}
                </Text>
              ))}
            </Box>
          ) : (
            <Box key="mic-wave" flexDirection="column" width="100%">
              <Svg key="mic-svg" source={orbSvg(shown.prev, shown.digits, wordOf(shown.word), TICK_MS, shown.t, shown.at + LEAD_MS, el)} alt={label} height={44} isInteractive={false} />
            </Box>
          )}
          {beneath}
        </Box>
      )
    } catch {
      return beneath
    }
  }).catch(($, e, next) => next(e))
}
