// The worktrees that a lead's ended members left on this computer (GRIM-441). It looks and removes
// nothing: who removes one is docs/adr/0016-cleanup-is-the-owners-yes-in-chat.md and
// 0078-a-start-that-fails-before-its-first-prompt-takes-its-worktree-back.md.

import { lstatSync } from 'node:fs'
import { folderId } from '../dispatch.ts'
import { isLive } from './files.ts'
import type { DispatchRecord } from './files.ts'

function isFolder(path: string): boolean {
  try {
    return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true
  } catch {
    return false
  }
}

/** Whether the record's program may be at work: one that failed to stop may still run, so its worktree is still its own. */
export const mayStillRun = (record: DispatchRecord): boolean => isLive(record) || record.reason === 'stop'

/**
 * Those of `own` that have ended and whose worktree is still there, the last to end first. `all` is every record: a name
 * is free again only once its folder has gone, so a folder is the newest record's, whoever leads it, and none's once the
 * service took that one back. One that may still run has its folder whatever the times say: a late stop of an earlier
 * member of the name is newer.
 */
export function leftoversOf(own: readonly DispatchRecord[], all: readonly DispatchRecord[]): DispatchRecord[] {
  const newest = new Map<string, DispatchRecord>()
  for (const record of all) {
    const folder = folderId(record.worktree)
    const other = newest.get(folder)
    const isFirst = !other || (mayStillRun(record) === mayStillRun(other) ? record.stateAt > other.stateAt : mayStillRun(record))
    if (isFirst) newest.set(folder, record)
  }
  return own
    .filter(record => !mayStillRun(record) && !record.isTakenBack && newest.get(folderId(record.worktree))?.id === record.id && isFolder(record.worktree))
    .sort((a, b) => b.stateAt - a.stateAt)
}
