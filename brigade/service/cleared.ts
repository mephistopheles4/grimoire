// Where History was cleared on the Brigade page, by lead (brigade-panel C184). Which entries that hides is a rule of
// the decision log (../decisions.ts). A file that cannot be read clears nothing, so a page then shows more and never less.

import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Cleared } from '../decisions.ts'
import { count, each, shape } from './files.ts'

/** The most leads whose mark is kept, the last cleared first. */
const MAX_LEADS = 50
const MAX_BYTES = 4 * 1024 * 1024

type Mark = Cleared & { lead: string }

const isText = (v: unknown) => typeof v === 'string'
const isFile = shape({ kind: v => v === 'cleared', v: v => v === 1, marks: each(shape({ lead: isText, id: count, at: count, kept: each(isText) })) })

export type ClearedMarks = {
  of(lead: string): Cleared | undefined
  /** Keeps the lead's mark, or with none shows its whole History again. False when that could not be written. */
  set(lead: string, mark: Cleared | undefined): boolean
}

export function openCleared({ folder, failed }: { folder: string; failed(what: string, problem: unknown): void }): ClearedMarks {
  const path = join(folder, 'cleared.json')
  // Written whole beside it first, so a write that stops partway loses no lead's mark.
  const writing = `${path}.new`

  function marks(): Mark[] {
    try {
      const found = statSync(path, { throwIfNoEntry: false })
      if (!found?.isFile() || found.size > MAX_BYTES) return []
      const file: unknown = JSON.parse(readFileSync(path, 'utf8'))
      return isFile(file) ? (file as { marks: Mark[] }).marks : []
    } catch {
      return []
    }
  }

  return {
    of: lead => marks().find(one => one.lead === lead),
    set(lead, mark) {
      const others = marks().filter(one => one.lead !== lead)
      try {
        writeFileSync(writing, JSON.stringify({ kind: 'cleared', v: 1, marks: [...(mark ? [{ lead, ...mark }] : []), ...others].slice(0, MAX_LEADS) }))
        renameSync(writing, path)
        return true
      } catch (problem) {
        failed('cleared history', problem)
        try {
          rmSync(writing, { force: true })
        } catch {
          // The next clear writes over it.
        }
        return false
      }
    },
  }
}
