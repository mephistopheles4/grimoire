// The self-check of the skill pages in a real app (GRIM-719): its fixed list of steps, what counts as a pass, and its log.
// The page (brigade/pages/self-check.html) only measures. What it says is checked here, and nothing else of it is kept.

import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const SELF_CHECK = 'self-check'
/** As long as the longest call that a page makes, its poll. */
export const SELF_CHECK_HOLD_MS = 25_000
/** A step that has not come by then fails. A person may be asked about each call meanwhile. */
export const SELF_CHECK_LIMIT_MS = 5 * 60_000
export const SELF_CHECK_BYTES = 1024 * 1024
export const SELF_CHECK_LOG = 'page-check.jsonl'
const LOG_BYTES = 1024 * 1024

const STEPS = ['versions', 'found', 'answer', 'waits', 'look', 'times'] as const
type Step = (typeof STEPS)[number]
const TITLES: Record<Step, string> = {
  versions: 'Versions',
  found: 'The page found itself, and its calls carry the mark of a page',
  answer: 'An answer of 1 MiB came whole',
  waits: 'A long call was answered, and another one meanwhile',
  look: 'Mode, size, theme and safe area',
  times: 'Every short call was answered',
}

type Fact = string | number | boolean
type Verdict = { isPass: boolean; facts: Record<string, Fact> }
export type SelfCheckStep = { step: string; result: 'pass' | 'fail' | 'not yet'; facts: Record<string, Fact> }
export type SelfCheckResult = { isEnded: boolean; isPassed: boolean; steps: SelfCheckStep[]; text: string }
type Outcome = Pick<SelfCheckResult, 'text' | 'isEnded' | 'isPassed'>

type Run = {
  startedAt: number
  /** What the client said its version is. */
  client: string | undefined
  isFoundByCard: boolean
  verdicts: Map<Step, Verdict>
  hasBegun: boolean
  isEnded: boolean
  /** The app never asked for the page. */
  isUndrawn: boolean
  timesMounted: number
  /** The long call: not made, on its way, on its way while another call came, or over with none. */
  hold: 'none' | 'held' | 'met' | 'alone'
  /** The long call was held to its end. */
  isHoldWhole: boolean
  /** Ends the long call that is on its way. */
  cut?: () => void
  hasSentBig: boolean
}

const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,39}$/
const versionOf = (value: unknown): string => (typeof value === 'string' && VERSION.test(value) ? value : 'not told')
const sizeOf = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(Math.round(value), 1e9) : undefined)
const oneOf = <T extends string>(value: unknown, known: readonly T[]): T | undefined => known.find(one => one === value)
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const MODES = ['inline', 'fullscreen', 'pip'] as const

function lookOf(said: Record<string, unknown>): Verdict {
  const mode = oneOf(said.mode, MODES)
  const theme = oneOf(said.theme, ['light', 'dark'])
  const width = sizeOf(said.width)
  const height = sizeOf(said.height)
  // An app may refuse this with no press of a person, and that is an answer too.
  const side = oneOf(said.side, [...MODES, 'refused'])
  const edges = isObject(said.safeArea) ? said.safeArea : undefined
  const insets = (['top', 'right', 'bottom', 'left'] as const).map(edge => sizeOf(edges?.[edge]))
  return {
    isPass: mode !== undefined && theme !== undefined && side !== undefined && Boolean(width) && Boolean(height),
    facts: {
      mode: mode ?? 'not told',
      theme: theme ?? 'not told',
      size: width !== undefined && height !== undefined ? `${width} x ${height}` : 'not told',
      'asked for the side': side ?? 'no answer',
      'safe area': insets.every(one => one !== undefined) ? insets.join(' ') : 'not told',
    },
  }
}

export function openSelfChecks({ folder, version, now = Date.now, holdMs = SELF_CHECK_HOLD_MS, limitMs = SELF_CHECK_LIMIT_MS }: { folder: string; version?: string; now?: () => number; holdMs?: number; limitMs?: number }) {
  const runs = new Map<string, Run>()
  const holds = new Set<() => void>()
  const file = join(folder, SELF_CHECK_LOG)

  function log(line: object): void {
    const text = `${JSON.stringify({ at: new Date(now()).toISOString(), ...line })}\n`
    try {
      const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0
      if (size + text.length <= LOG_BYTES) return appendFileSync(file, text, { mode: 0o600 })
      const kept = readFileSync(file, 'utf8').slice(-LOG_BYTES / 2)
      writeFileSync(file, kept.slice(kept.indexOf('\n') + 1) + text, { mode: 0o600 })
    } catch {
      // The lead still gets the result.
    }
  }

  const stepsOf = (run: Run): SelfCheckStep[] =>
    STEPS.map(step => {
      const verdict = run.verdicts.get(step)
      return { step, result: verdict ? (verdict.isPass ? 'pass' : 'fail') : run.isEnded ? 'fail' : 'not yet', facts: verdict?.facts ?? {} }
    })

  function end(run: Run): void {
    if (run.isEnded) return
    run.isEnded = true
    const steps = stepsOf(run)
    log({ result: steps.every(({ result }) => result === 'pass') ? 'pass' : 'fail', ...(run.isUndrawn ? { asked: false } : {}), steps })
  }

  function resultOf(pageId: string): SelfCheckResult | undefined {
    const run = runs.get(pageId)
    if (!run) return undefined
    if (now() - run.startedAt >= limitMs) end(run)
    const steps = stepsOf(run)
    const passed = steps.filter(({ result }) => result === 'pass').length
    const isPassed = passed === STEPS.length
    const lines = steps.map(({ step, result, facts }, at) => {
      const told = Object.entries(facts).map(([name, value]) => `${name}: ${value}`).join(', ')
      return `${at + 1}. ${TITLES[step as Step]}: ${result}${told ? ` (${told})` : result === 'fail' ? ' (the page did not report it)' : ''}`
    })
    return {
      isEnded: run.isEnded,
      isPassed,
      steps,
      text: [
        run.isEnded ? `Self-check: ${isPassed ? 'pass' : 'fail'}, ${passed} of ${STEPS.length} steps passed.` : 'Self-check: not finished. NEXT: Call skill_page_wait again.',
        ...lines,
        ...(run.isUndrawn ? ['Claude never asked for the page, so it shows none in this chat. NEXT: Open pages with no `surface`, so they open in the browser.'] : []),
        ...(run.isEnded && !run.isUndrawn && run.verdicts.size === 0 ? ['No call of the page came here. NEXT: Run it in a chat whose mode lets the page call its tool, and allow the calls.'] : []),
        ...(run.timesMounted > 0 ? [`mounted again: ${run.timesMounted}`] : []),
      ].join('\n'),
    }
  }

  /** What the card shows of a run, and what its bar says. */
  function outcomeOf(pageId: string): Outcome {
    const { text, isEnded, isPassed } = resultOf(pageId)!
    return { text, isEnded, isPassed }
  }

  /** The long call. The answer to another call that comes meanwhile shows that two go at once. */
  async function hold(run: Run, signal: AbortSignal): Promise<{ ok: boolean }> {
    if (run.hold !== 'none') return { ok: false }
    run.hold = 'held'
    const isWhole = await new Promise<boolean>(resolve => {
      const done = (whole: boolean) => {
        clearTimeout(timer)
        holds.delete(cut)
        signal.removeEventListener('abort', cut)
        resolve(whole)
      }
      const cut = () => done(false)
      const timer = setTimeout(() => done(true), holdMs)
      timer.unref?.()
      holds.add(cut)
      run.cut = cut
      signal.addEventListener('abort', cut, { once: true })
    })
    run.isHoldWhole = isWhole
    if (run.hold === 'held') run.hold = 'alone'
    return { ok: isWhole }
  }

  return {
    start(pageId: string, client?: string): void {
      runs.set(pageId, { startedAt: now(), client, isFoundByCard: false, verdicts: new Map(), hasBegun: false, isEnded: false, isUndrawn: false, timesMounted: 0, hold: 'none', isHoldWhole: false, hasSentBig: false })
    },

    /** What a copy that starts is told: whether the check ran already, and what came of it. The app may hold a second call for that. */
    opened(pageId: string, isFoundByCard: boolean): { hasRun: false } | ({ hasRun: true } & Outcome) {
      const run = runs.get(pageId)
      if (run) run.isFoundByCard ||= isFoundByCard
      if (!run?.hasBegun) return { hasRun: false }
      run.timesMounted++
      log({ note: 'mounted again' })
      return { hasRun: true, ...outcomeOf(pageId) }
    },

    /** Ends a run whose page the app never asked for: no step of it can come. */
    endUndrawn(pageId: string): void {
      const run = runs.get(pageId)
      if (!run) return
      run.isUndrawn = true
      end(run)
    },

    async take(pageId: string, payload: unknown, signal: AbortSignal): Promise<Record<string, unknown>> {
      const run = runs.get(pageId)
      const said = isObject(payload) ? payload : {}
      if (!run) return { ok: false }
      // The time may be up while the page still works. Then it shows what the lead got.
      if (run.isEnded) return said.step === 'end' ? { ok: true, ...outcomeOf(pageId) } : { ok: false }
      run.hasBegun = true
      switch (said.step) {
        case 'versions': {
          const app = versionOf(said.app)
          const grimoire = versionOf(version)
          run.verdicts.set('versions', { isPass: app !== 'not told' && grimoire !== 'not told', facts: { grimoire, 'Claude Code': versionOf(run.client), app } })
          return { ok: true }
        }
        case 'found': {
          const ways = [run.isFoundByCard && 'card', oneOf(said.by, ['data', 'text'])].filter(Boolean)
          // A call without a page's mark is refused before it comes here.
          run.verdicts.set('found', { isPass: ways.length > 0, facts: { by: ways.join(' and ') || 'nothing' } })
          return { ok: true }
        }
        case 'big':
          if (run.hasSentBig) return { ok: false }
          run.hasSentBig = true
          return { ok: true, big: 'x'.repeat(SELF_CHECK_BYTES) }
        case 'answer': {
          const bytes = sizeOf(said.bytes) ?? 0
          const as = oneOf(said.as, ['data', 'text'])
          run.verdicts.set('answer', { isPass: bytes === SELF_CHECK_BYTES && as !== undefined, facts: { bytes, as: as ?? 'nothing' } })
          return { ok: true }
        }
        case 'hold':
          return hold(run, signal)
        case 'beside':
          if (run.hold === 'held') run.hold = 'met'
          return { ok: true, isMeanwhile: run.hold === 'met' }
        case 'held': {
          const wasMet = run.hold === 'met'
          run.verdicts.set('waits', { isPass: said.isAnswered === true && run.isHoldWhole && wasMet, facts: { answered: said.isAnswered === true, ms: sizeOf(said.ms) ?? 0, 'another meanwhile': wasMet } })
          return { ok: true }
        }
        case 'look':
          run.verdicts.set('look', lookOf(said))
          return { ok: true }
        case 'times': {
          const calls = Array.isArray(said.ms) ? said.ms.slice(0, 200).map(sizeOf) : []
          // A slow one is no failure: in auto mode Claude looks at each call itself first.
          const answered = calls.filter(ms => ms !== undefined)
          run.verdicts.set('times', { isPass: calls.length > 0 && answered.length === calls.length, facts: { calls: calls.length, answered: answered.length, 'slowest in ms': Math.max(0, ...answered) } })
          return { ok: true }
        }
        case 'end':
          end(run)
          return { ok: true, ...outcomeOf(pageId) }
        default:
          return { ok: false }
      }
    },

    resultOf,
    letGo(): void {
      for (const cut of [...holds]) cut()
    },
    forget(pageId: string): void {
      runs.get(pageId)?.cut?.()
      runs.delete(pageId)
    },
  }
}
