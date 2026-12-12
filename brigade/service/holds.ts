// The held calls for a lead's view (docs/adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md): one that
// asks with what it last drew is answered once the view differs from that, or after a while with no change.

import type { Args } from './members.ts'

/** Whose call it is. The service counts an app's with the calls of its pipe, and a browser's with those of its web server. */
export type HeldFor = 'app' | 'browser'

export type Holds<T> = {
  /**
   * Answers `look` at once when it is not what `args` names by its `epoch` and `version`, and else when a later look is
   * not. Of one page, `args.page` on `owner`, only the newest call is held: the one before ends with no change.
   */
  ask(kind: HeldFor, owner: object, args: Args, signal: AbortSignal, look: () => T): Promise<T>
  /** How many are held now. A restart waits for none of them. */
  count(kind: HeldFor): number
  /** Ends each with no change, so that its page asks again. */
  letGo(): void
}

/**
 * How often a held call looks again. It looks, and waits for no notice, because some changes come with none: a member
 * that stops answering, what `gh` found, a file that another program wrote.
 */
export const LOOK_MS = 500
/** How long one is held, under the 30 seconds a page waits for an answer. */
export const HOLD_MS = 20_000

const isMark = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 64

/** `markOf` is what names an answer, or undefined for one that always goes out, such as a refusal. */
export function openHolds<T>(markOf: (answer: T) => { epoch: string; version: number } | undefined, unchanged: T, { lookMs = LOOK_MS, holdMs = HOLD_MS } = {}): Holds<T> {
  const held = new Map<() => void, HeldFor>()
  const byPage = new WeakMap<object, Map<string, () => void>>()

  return {
    async ask(kind, owner, args, signal, look) {
      const { epoch, version, page } = args
      const isDrawn = (answer: T) => {
        const mark = markOf(answer)
        return mark !== undefined && mark.epoch === epoch && mark.version === version
      }
      if (!isMark(page)) return look()
      const pages = byPage.get(owner) ?? new Map<string, () => void>()
      byPage.set(owner, pages)
      pages.get(page)?.()
      const first = look()
      if (!isDrawn(first) || signal.aborted) return first
      return new Promise<T>((resolve, reject) => {
        const until = Date.now() + holdMs
        const over = () => {
          clearTimeout(timer)
          held.delete(end)
          if (pages.get(page) === end) pages.delete(page)
          signal.removeEventListener('abort', end)
        }
        const end = () => {
          over()
          resolve(unchanged)
        }
        const again = () => {
          try {
            const answer = look()
            if (!isDrawn(answer)) {
              over()
              return resolve(answer)
            }
          } catch (problem) {
            over()
            return reject(problem)
          }
          if (Date.now() >= until) return end()
          timer = setTimeout(again, lookMs)
        }
        let timer = setTimeout(again, lookMs)
        held.set(end, kind)
        pages.set(page, end)
        signal.addEventListener('abort', end, { once: true })
      })
    },
    count: kind => [...held.values()].filter(one => one === kind).length,
    letGo: () => [...held.keys()].forEach(end => end()),
  }
}
