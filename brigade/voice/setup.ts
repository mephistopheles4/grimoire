// The voice page's setup wizard, as the voice server and the Brigade service answer it (docs/spec/0054, S12).
// Each act runs `setup.mjs wizard <act>`, or the runtime install, as Wisp settings run setup.mjs: this Node,
// no shell, a fixed working folder and a time limit. A mic is its index and the list's stamp, a voice and a
// model are words from fixed tables: nothing the page sends reaches a command line as text of its own.
// What a mic is called and what was heard go to the page's data alone, never to an answer's text or a log.

import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { SKILL } from './listener.ts'
import { REFUSED, SETUP_ACTS } from './tools.ts'

export type SetupAnswer = { data: object } | { refused: string }

export const ACTS = SETUP_ACTS
export type Act = (typeof ACTS)[number]
const MODELS = ['parakeet', 'cohere']
/** The acts that open the mic or the speaker. */
const SOUND: readonly Act[] = ['level', 'hear', 'play']
/** What each act needs, beyond `act`. */
const NEEDS: Record<Act, readonly string[]> = {
  state: [], plan: ['hearing'], install: ['hearing'], progress: [], verify: ['hearing'], devices: [],
  level: ['mic', 'stamp'], hear: ['mic', 'stamp', 'hearing'], voices: [], play: ['voice'], stop: [], choose: ['mic', 'stamp', 'voice', 'hearing'],
}
/** What an act may also take. `level`'s `after` is the last count of digits the page has: the answer waits for a newer one. */
const MAY: Partial<Record<Act, readonly string[]>> = { level: ['after'] }
const FORMS: Record<string, RegExp> = { mic: /^\d{1,3}$/, stamp: /^[0-9a-f]{16}$/, voice: /^(?=.{1,32}$)[a-z]+(?:-[a-z]+)*$/, hearing: /^(parakeet|cohere)$/, after: /^\d{1,9}$/ }
/** Every input an act may take beyond `act`. The page tool's schema in tools.ts names each one, or the server refuses it first. */
export const SETUP_INPUTS: readonly string[] = Object.keys(FORMS)

/** How long each act may take. `hear` loads the hearing model and records 5 seconds. */
const LIMIT_MS: Partial<Record<Act, number>> = { state: 20_000, plan: 20_000, verify: 120_000, devices: 20_000, hear: 60_000, voices: 10_000, play: 40_000, choose: 60_000 }
/** A level capture ends when the page has not asked for this long. */
export const LEVEL_IDLE_MS = 2_000
/** How long a `level` ask with `after` waits for the capture's next digit before it answers what it has. */
export const LEVEL_WAIT_MS = 1_000
/** How long the mic list `devices` made stays good for a level capture, which then skips listing the mics again. */
export const LISTED_MS = 30_000

/** What runs setup.mjs: its arguments, and the answer's exit code and stdout. Replaced in the tests. */
export type RunSetup = (args: string[], limitMs: number) => Promise<{ code: number; stdout: string }>
/** What starts a long run of setup.mjs whose lines come as they are written. Replaced in the tests. */
export type StartSetup = (args: string[], line: (text: string) => void, ended: (code: number) => void) => { stdin?: { write(text: string): void; end(): void }; stop(): void }

export type SetupOptions = {
  home?: string
  /** Whether voice is on in any chat or app, which holds the mic. */
  isVoiceOn: () => boolean
  run?: RunSetup
  start?: StartSetup
  now?: () => number
}

const script = () => join(SKILL, 'scripts', 'setup.mjs')
const envOf = (home: string) => ({ ...process.env, HOME: home, USERPROFILE: home })

const runSetup = (home: string): RunSetup => (args, limitMs) =>
  new Promise(resolve => {
    execFile(process.execPath, [script(), ...args], { cwd: homedir(), env: envOf(home), shell: false, windowsHide: true, timeout: limitMs, maxBuffer: 1_000_000, encoding: 'utf8' }, (error, stdout) =>
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: stdout ?? '' }))
  })

const startSetup = (home: string): StartSetup => (args, line, ended) => {
  const child: ChildProcess = spawn(process.execPath, [script(), ...args], { cwd: homedir(), env: envOf(home), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  let rest = ''
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
    rest += chunk
    const lines = rest.split('\n')
    rest = lines.pop() ?? ''
    for (const one of lines) if (one.trim()) line(one.trim())
  })
  child.on('error', () => ended(1))
  child.on('close', code => ended(typeof code === 'number' ? code : 1))
  child.stdin?.on('error', () => {})
  return { stdin: child.stdin ?? undefined, stop: () => void child.kill() }
}

/** The last JSON line of an answer, or a refusal: setup.mjs's own line with its NEXT step, or the fixed one. */
function answerOf({ code, stdout }: { code: number; stdout: string }): SetupAnswer {
  const lines = stdout.split('\n').map(l => l.trim()).filter(Boolean)
  if (code === 0) {
    try {
      const value = JSON.parse(lines.at(-1) ?? '')
      if (value && typeof value === 'object' && !Array.isArray(value)) return { data: value }
    } catch {}
    return { refused: REFUSED.setupFailed }
  }
  const text = lines.join('\n')
  return /\nNEXT: [^\n]+$/.test(text) && text.length <= 1_000 ? { refused: text } : { refused: REFUSED.setupFailed }
}

type PartState = 'ok' | 'failed' | 'skipped'
/** A level capture: its newest digits, how many lines of digits came (`seq`), whether any came yet (`live`: the mic is open), and the asks waiting for the next. */
type Level = { mic: string; stamp: string; digits: string; seq: number; live: boolean; waiting: Set<() => void>; askedAt: number; refused?: string; ended: boolean; run: ReturnType<StartSetup> }
type Install = { hearing: string; done: Record<string, PartState>; fetched: number; ended: boolean; code?: number; why?: string; run: { stop(): void } }

export type Setup = {
  answer(inputs: Record<string, unknown>): Promise<SetupAnswer>
  /** Ends the level capture and the install: the server is ending. */
  close(): void
}

export function openSetup({ home = homedir(), isVoiceOn, run = runSetup(home), start = startSetup(home), now = () => Date.now() }: SetupOptions): Setup {
  let install: Install | undefined
  /** The level capture under way: which mic, its newest digits, and when the page last asked. */
  let level: Level | undefined
  let idle: ReturnType<typeof setInterval> | undefined
  /** The mic list of the last `devices`, with its ids: kept here alone, in memory, never in a page's answer. */
  let listed: { stamp: string; listing: object; at: number } | undefined
  /** The one Play under way: from the press until its line has played. */
  let playing: ReturnType<StartSetup> | undefined

  function endLevel(): void {
    if (!level) return
    for (const wake of level.waiting) wake()
    level.run.stdin?.end()
    level.run.stop()
    level = undefined
    if (idle) clearInterval(idle)
    idle = undefined
  }

  function startInstall(hearing: string): SetupAnswer {
    if (install && !install.ended) return { refused: REFUSED.setupInstalling }
    const now: Install = { hearing, done: {}, fetched: 0, ended: false, run: { stop() {} } }
    install = now
    now.run = start(['runtime', 'install', hearing], text => {
      const part = /^(addon|hearing|detector|python|turn|phonon) (ok|failed|skipped)\b/.exec(text)
      if (part) now.done[part[1]!] = part[2] as PartState
      else if (/^fetched \w+ /.test(text)) now.fetched += 1
      // The installer's own refusal before any part: no path is in it.
      else if (/^install: /.test(text)) now.why = text.replace(/^install: /, '')
    }, code => {
      now.ended = true
      now.code = code
    })
    return { data: { started: true } }
  }

  /** The newest digits of the mic named, starting or keeping its capture while the page asks. With `after`, the answer
   *  comes as soon as the capture writes a newer digit, or after LEVEL_WAIT_MS: the page's meter moves as the mic is measured. */
  async function levelOf(mic: string, stamp: string, after?: string): Promise<SetupAnswer> {
    const was: Level | undefined = level
    if (was && (was.mic !== mic || was.stamp !== stamp || was.ended)) {
      endLevel()
      if (was.mic === mic && was.stamp === stamp && was.refused) return { refused: was.refused }
    }
    let kept: Level | undefined = level
    if (!kept) {
      const now0: Level = { mic, stamp, digits: '0'.repeat(24), seq: 0, live: false, waiting: new Set(), askedAt: now(), ended: false, run: { stop() {} } }
      const wake = () => {
        for (const one of now0.waiting) one()
        now0.waiting.clear()
      }
      const lines: string[] = []
      // The list `devices` made a moment ago goes to the capture on its stdin, so it need not list the mics again
      // (about 1.4 s on Windows). It checks the list against the stamp itself and lists them when they differ.
      const fresh = listed !== undefined && listed.stamp === stamp && now() - listed.at < LISTED_MS ? listed : undefined
      now0.run = start(['wizard', 'level', mic, stamp, ...(fresh ? ['listed'] : [])], text => {
        lines.push(text)
        try {
          const value = JSON.parse(text)
          if (typeof value?.digits === 'string' && /^[0-8]{24}$/.test(value.digits)) {
            now0.digits = value.digits
            now0.seq += 1
            now0.live = true
            wake()
          }
        } catch {}
      }, code => {
        now0.ended = true
        wake()
        if (code !== 0) {
          const said = answerOf({ code, stdout: lines.filter(l => !l.startsWith('{')).join('\n') })
          if ('refused' in said) now0.refused = said.refused
        }
      })
      if (fresh) now0.run.stdin?.write(`${JSON.stringify(fresh.listing)}\n`)
      level = kept = now0
      idle = setInterval(() => {
        if (level && now() - level.askedAt > LEVEL_IDLE_MS) endLevel()
      }, 500)
      idle.unref?.()
    }
    kept.askedAt = now()
    if (after !== undefined && Number(after) === kept.seq && !kept.ended) {
      const it = kept
      await new Promise<void>(done => {
        const timer = setTimeout(go, LEVEL_WAIT_MS)
        function go(): void {
          clearTimeout(timer)
          it.waiting.delete(go)
          done()
        }
        it.waiting.add(go)
      })
      it.askedAt = now()
      return { data: { digits: it.digits, seq: it.seq, live: it.live } }
    }
    return { data: { digits: kept.digits, seq: kept.seq, live: kept.live } }
  }

  /** Plays a voice's line, one at a time (GRIM-388). The answer comes when the sound starts, `{ sounding, ms }`,
   *  after the voice's file, the model's warm-up and the line's synthesis, so the page's Play loads until then and
   *  plays for `ms`; or as the run ends, with its refusal. The run goes on until the line has played. */
  function playOf(voice: string): Promise<SetupAnswer> {
    if (playing) return Promise.resolve({ refused: REFUSED.setupPlaying })
    return new Promise(resolve => {
      const lines: string[] = []
      let told = false
      const tell = (said: SetupAnswer) => {
        if (told) return
        told = true
        resolve(said)
      }
      const run = start(['wizard', 'play', voice, 'held'], text => {
        lines.push(text)
        try {
          const value = JSON.parse(text)
          if (value?.sounding === true) tell({ data: { sounding: true, ms: Number.isInteger(value.ms) && value.ms >= 0 && value.ms <= LIMIT_MS.play! ? value.ms : 0 } })
        } catch {}
      }, code => {
        clearTimeout(timer)
        if (playing === run) playing = undefined
        tell(answerOf({ code, stdout: lines.join('\n') }))
      })
      playing = run
      const timer = setTimeout(() => run.stop(), LIMIT_MS.play!)
      timer.unref?.()
    })
  }

  /** The page's Stop: the play run's stdin ends, so it stops its line, or its load, at once and ends; a run that
   *  has not ended a second later is stopped. Answers whether a Play was under way. */
  function stopPlay(): SetupAnswer {
    const run = playing
    if (!run) return { data: { stopped: false } }
    run.stdin?.end()
    const late = setTimeout(() => run.stop(), 1_000)
    late.unref?.()
    return { data: { stopped: true } }
  }

  function progress(): object {
    if (!install) return { running: false }
    const { hearing, done, ended, code, why } = install
    return { running: !ended, hearing, done, ...(ended ? { ended: true, ok: code === 0 } : {}), ...(why ? { why } : {}) }
  }

  async function answer(inputs: Record<string, unknown>): Promise<SetupAnswer> {
    const act = inputs.act as Act
    if (!ACTS.includes(act)) return { refused: REFUSED.input }
    const given = Object.keys(inputs).filter(k => k !== 'act' && k !== 'key')
    const needs = NEEDS[act]
    const may = MAY[act] ?? []
    if (!needs.every(k => given.includes(k)) || !given.every(k => (needs.includes(k) || may.includes(k)) && typeof inputs[k] === 'string' && FORMS[k]!.test(inputs[k] as string))) return { refused: REFUSED.input }
    const [mic, stamp, voice, hearing] = ['mic', 'stamp', 'voice', 'hearing'].map(k => inputs[k] as string)
    if (hearing !== undefined && !MODELS.includes(hearing)) return { refused: REFUSED.input }
    if (SOUND.includes(act) && isVoiceOn()) {
      endLevel()
      return { refused: REFUSED.setupVoiceOn }
    }
    switch (act) {
      case 'state': {
        const got = answerOf(await run(['wizard', 'state'], LIMIT_MS.state!))
        return 'data' in got ? { data: { ...got.data, installing: install !== undefined && !install.ended } } : got
      }
      case 'plan':
        return answerOf(await run(['wizard', 'plan', hearing!], LIMIT_MS.plan!))
      case 'install':
        return startInstall(hearing!)
      case 'progress':
        return { data: progress() }
      case 'verify': {
        const { stdout } = await run(['runtime', 'verify', hearing!], LIMIT_MS.verify!)
        const done: Record<string, string> = {}
        for (const line of stdout.split('\n')) {
          const part = /^(addon|hearing|detector|python|turn|phonon) (ok|failed|skipped)\b/.exec(line.trim())
          if (part) done[part[1]!] = part[2]!
        }
        return { data: { done } }
      }
      case 'devices': {
        const got = answerOf(await run(['wizard', 'devices'], LIMIT_MS.devices!))
        if (!('data' in got)) return got
        const { listing, ...data } = got.data as { listing?: object; stamp?: unknown }
        listed = listing && typeof data.stamp === 'string' ? { stamp: data.stamp, listing, at: now() } : undefined
        return { data }
      }
      case 'level':
        return levelOf(mic!, stamp!, inputs.after as string | undefined)
      case 'hear':
        endLevel()
        return answerOf(await run(['wizard', 'hear', mic!, stamp!, hearing!], LIMIT_MS.hear!))
      case 'voices':
        return answerOf(await run(['wizard', 'voices'], LIMIT_MS.voices!))
      case 'play':
        return playOf(voice!)
      case 'stop':
        return stopPlay()
      case 'choose': {
        const done = await run(['choose', mic!, stamp!, voice!, hearing!], LIMIT_MS.choose!)
        return done.code === 0 ? { data: { chosen: true } } : answerOf(done)
      }
    }
  }

  return {
    answer,
    close() {
      endLevel()
      install?.run.stop()
      playing?.stop()
    },
  }
}
