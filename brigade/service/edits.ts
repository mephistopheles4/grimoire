// What the code tools write (docs/spec/0017-brigade-service.md, S6.3, and
// docs/spec/0025-code-tools-in-every-chat.md, S7): the edits that a language server asks
// for, and a file that moves. Every file is opened and checked before the first is written.

import { closeSync, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { samePath } from '../start.ts'
import { holdingWorktree, isInside, ownFile, realPath } from './checkout.ts'
import { isCovered, languageOf, projectRoot } from './language-servers.ts'
import type { Language } from './language-servers.ts'
import { isLocal, localPath } from './local-files.ts'
import { pathOf } from './lsp.ts'
import type { Position, Range } from './lsp.ts'
import { PLATFORM } from './ports.ts'
import { CODE_REFUSALS, refuse } from './words.ts'

export type Edit = { range: Range; newText: string }
/** A server's edits by the address of their file. */
export type Changes = Map<string, Edit[]>
/** One file that changes, open since it was checked. */
export type Write = { path: string; file: number; before: Buffer; after: Buffer; count: number }

/** The edits of an answer, in either of the protocol's two shapes, or undefined when it would also make, move or delete a file. */
export function editsOf(answer: unknown): Changes | undefined {
  const { changes, documentChanges } = (answer ?? {}) as { changes?: { [uri: string]: Edit[] }; documentChanges?: { textDocument?: { uri: string }; edits?: Edit[] }[] }
  const byFile: Changes = new Map()
  const add = (uri: string, edits: Edit[]) => edits.length > 0 && byFile.set(uri, [...(byFile.get(uri) ?? []), ...edits])
  if (!documentChanges) for (const [uri, edits] of Object.entries(changes ?? {})) add(uri, edits)
  for (const { textDocument, edits } of documentChanges ?? []) {
    if (!textDocument || !edits) return undefined
    add(textDocument.uri, edits)
  }
  return byFile
}

type Checks = {
  worktree: string
  /** What ends a line for the server that made the changes. */
  lineEnds: RegExp
  /** When given, each edit must replace it, so none can be at a place that has moved. */
  replaced?: string
  /** Refuses a file that may not change. `text` is what it holds now, with no byte-order mark. */
  check: (path: string, text: string, edits: Edit[]) => void
}

/** Opens and checks every file of the changes and makes its new text. Then `work` writes them. */
export function withWrites<T>(changes: Changes, { worktree, lineEnds, replaced, check }: Checks, work: (writes: Write[]) => T): T {
  // One answer can spell a file's address in two ways.
  const byPath = new Map<string, Edit[]>()
  for (const [uri, edits] of changes) {
    const path = pathOf(uri) ?? refuse(CODE_REFUSALS.outside)
    const real = plainFile(path, worktree) ?? refuse(CODE_REFUSALS.outside)
    byPath.set(real, [...(byPath.get(real) ?? []), ...edits])
  }
  const writes: Write[] = []
  try {
    for (const [path, edits] of byPath) {
      const write: Write = { path, file: openOwn(path, worktree), before: Buffer.alloc(0), after: Buffer.alloc(0), count: edits.length }
      writes.push(write)
      write.before = readFileSync(write.file)
      const text = textIn(write.before)
      check(path, text, edits)
      const mark = write.before.length - Buffer.byteLength(text)
      write.after = Buffer.concat([write.before.subarray(0, mark), Buffer.from(applied(text, edits, lineEnds, replaced))])
    }
    return work(writes)
  } finally {
    for (const { file } of writes) closeSync(file)
  }
}

/** The text of a file with no byte-order mark, as the language servers get it. */
function textIn(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return refuse(CODE_REFUSALS.unfit)
  }
}

/** The path of a file of the worktree's own, as the disk spells it, or undefined when a link leads to it or from it. */
function plainFile(path: string, worktree: string): string | undefined {
  const real = ownFile(path, worktree)
  return real !== undefined && samePath(real, path, PLATFORM) && lstatSync(real).nlink === 1 ? real : undefined
}

/** Whether a path leads to the open file itself. */
function isAt(file: number, path: string): boolean {
  const held = fstatSync(file, { bigint: true })
  const there = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  return held.ino === there?.ino && held.dev === there.dev
}

// Opens a file to write. What is open is the very file that passed, so a link put
// in its place later is never followed.
function openOwn(path: string, worktree: string): number {
  let file: number
  try {
    file = openSync(path, 'r+')
  } catch {
    return refuse(CODE_REFUSALS.unwritten)
  }
  if (isAt(file, path) && plainFile(path, worktree) !== undefined) return file
  closeSync(file)
  return refuse(CODE_REFUSALS.outside)
}

/** The text with the edits made. Those at one place go in by their order, and new lines end as the file's own do. */
function applied(text: string, edits: Edit[], lineEnds: RegExp, replaced: string | undefined): string {
  const ends = [...text.matchAll(lineEnds)]
  const starts = [0, ...ends.map(end => end.index + end[0].length)]
  const at = ({ line, character }: Position) => (starts[line] ?? NaN) + character
  const own = ends.find(([end]) => end === '\n' || end === '\r\n')?.[0]
  let made = ''
  let done = 0
  for (const { range, newText } of [...edits].sort((a, b) => at(a.range.start) - at(b.range.start))) {
    const [from, to] = [at(range.start), at(range.end)]
    if (!(from >= done && to >= from && to <= text.length) || (replaced !== undefined && text.slice(from, to) !== replaced)) return refuse(CODE_REFUSALS.unfit)
    made += text.slice(done, from) + (own ? newText.replace(/\r\n|\n/g, own) : newText)
    done = to
  }
  return made + text.slice(done)
}

function put(file: number, text: Buffer): void {
  for (let at = 0; at < text.length; ) at += writeSync(file, text, at, text.length - at, at)
  ftruncateSync(file, text.length)
}

/** Writes every file and then does what comes `last`, or puts back what was written. */
export function writeAll(writes: Write[], last = () => {}): void {
  const touched: Write[] = []
  try {
    for (const write of writes) {
      touched.push(write)
      put(write.file, write.after)
    }
    last()
  } catch {
    let isBack = true
    for (const { file, before } of touched) {
      try {
        put(file, before)
      } catch {
        isBack = false
      }
    }
    refuse(isBack ? CODE_REFUSALS.unwritten : CODE_REFUSALS.halfWritten)
  }
}

/** Where the file of a call is: its real path, its checkout and its project. */
type From = { file: string; worktree: string; root: string; language: Language }

/** On Windows such a part of a path names another file than it spells, or a stream of one. */
const ODD_PART = PLATFORM === 'win32' ? /[<>:"|?*]|[. ]$/ : /\0/

/** The path that a file may move to, as the disk spells its folders. `own` is the top of the caller's own worktree. */
export function newPlace(given: string, own: string | undefined, { file, worktree, root, language }: From): string {
  if (own === undefined && !isAbsolute(given)) return refuse(CODE_REFUSALS.newPath)
  const path = localPath(given, own) ?? refuse(CODE_REFUSALS.newPath)
  let rest: string
  let place: string
  try {
    let folder = dirname(path)
    while (!lstatSync(folder, { throwIfNoEntry: false }) && folder !== dirname(folder)) folder = dirname(folder)
    rest = relative(folder, path)
    const real = realPath(folder)
    place = join(real, rest)
    if (!isLocal(real) || !samePath(holdingWorktree(real) ?? '', worktree, PLATFORM)) return refuse(CODE_REFUSALS.newPath)
  } catch {
    return refuse(CODE_REFUSALS.newPath)
  }
  const isOdd = rest.split(sep).some(part => ODD_PART.test(part))
  if (isOdd || languageOf(place) !== language || !isCovered(place, worktree) || projectRoot(place, worktree, language) !== root) return refuse(CODE_REFUSALS.newPath)
  return lstatSync(place, { throwIfNoEntry: false }) && !isRespelled(file, place) ? refuse(CODE_REFUSALS.taken) : place
}

/** Whether a path is the file's own with other capital letters, on a disk that takes the two for one. */
function isRespelled(file: string, place: string): boolean {
  if (place === file || place.toLowerCase() !== file.toLowerCase()) return false
  const [old, there] = [file, place].map(path => lstatSync(path, { bigint: true, throwIfNoEntry: false }))
  return old !== undefined && old.ino === there?.ino && old.dev === there.dev
}

/**
 * Moves one of the files, with its new text, and writes the others. It is written anew, never
 * moved by its path, which would replace a file that lies at the new one.
 */
export function moveTo(place: string, moved: Write, others: Write[], worktree: string): void {
  const atOld = (act: () => void) => () => {
    if (!isAt(moved.file, moved.path)) throw new Error('Another file lies there now.')
    act()
  }
  if (isRespelled(moved.path, place)) return writeAll([moved, ...others], atOld(() => renameSync(moved.path, place)))
  const folder = dirname(place)
  let made: string | undefined
  let file: number
  try {
    made = mkdirSync(folder, { recursive: true })
    file = openSync(place, 'wx', fstatSync(moved.file).mode & 0o777)
  } catch (problem) {
    removeFolders(folder, made)
    return refuse((problem as { code?: string }).code === 'EEXIST' ? CODE_REFUSALS.taken : CODE_REFUSALS.unwritten)
  }
  try {
    // No text goes in before it is known where the file is.
    if (!isAt(file, place) || plainFile(place, worktree) === undefined) return refuse(CODE_REFUSALS.outside)
    const fresh: Write = { path: place, file, before: Buffer.alloc(0), after: moved.after, count: 0 }
    writeAll([fresh, ...others], atOld(() => unlinkSync(moved.path)))
  } catch (problem) {
    const isGone = removed(file, place)
    removeFolders(folder, made)
    if (!isGone) return refuse(CODE_REFUSALS.halfWritten)
    throw problem
  } finally {
    closeSync(file)
  }
}

function removed(file: number, path: string): boolean {
  try {
    if (isAt(file, path)) unlinkSync(path)
    return true
  } catch {
    return false
  }
}

/** Removes the folders that were made for a file, from its own up to `first`. */
function removeFolders(folder: string, first: string | undefined): void {
  if (first === undefined) return
  try {
    for (let at = folder; isInside(at, first); at = dirname(at)) rmdirSync(at)
  } catch {
    // Another program put a file there.
  }
}
