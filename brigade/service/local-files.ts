// The code tools stay on this machine's local disks (brigade-service C40).
// The service asks `isLocal` before it looks at a path. Each Node process of a language server loads ./local-files-first.ts, which
// keeps its file calls here.

import { isAbsolute, join, normalize, parse, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const WINDOWS = process.platform === 'win32'

/** A path that is not local by its spelling. `\\?\C:\` is a local path, and no other path that starts with two slashes is. */
export const isNetwork = (path: string) => (WINDOWS ? /^(?:[\\/]{2}(?!\?\\[A-Za-z]:(?:\\|$))|[\\/]\?\?[\\/])/ : /^\/\//).test(path)

/** A full path on this machine, as it is spelled: on Windows a drive letter first, elsewhere one slash. */
export const isLocal = (path: string) => !path.includes('\0') && (WINDOWS ? /^[A-Za-z]:[\\/]/ : /^\/(?!\/)/).test(path)

/** The full path that a text names, or undefined when it is none of this machine. With no `from`, a short path is none either. Nothing on disk is looked at. */
export function localPath(given: string, from?: string): string | undefined {
  const path = isAbsolute(given) ? normalize(given) : from === undefined ? '' : resolve(from, given)
  return !isNetwork(given) && isLocal(path) ? path : undefined
}

/** Whether a path is `outer` or lies inside it, as they are spelled. Nothing on disk is looked at. */
export function isNamedInside(path: string, outer: string): boolean {
  const way = relative(outer, path)
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

/** The real path of `path`, by the letter of its drive when that is a network drive. */
export function byLetter(path: string, real: string, realOf: (path: string) => string): string {
  if (isLocal(real)) return real
  const drive = parse(resolve(path)).root
  const top = realOf(drive)
  return !isLocal(top) && isNamedInside(real, top) ? join(drive, relative(top, real)) : real
}

const FIRST = join(import.meta.dirname, 'local-files-first.ts')

/** What the environment of a language server adds, so that each Node process and thread of it loads that module before any code of its own. A thread that runs a text and no file loads what `--require` names, and not what `--import` does. */
export const onLocalFiles = (env: { [name: string]: string | undefined }) => ({ NODE_OPTIONS: [env.NODE_OPTIONS, '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', `--require=${JSON.stringify(FIRST)}`].filter(Boolean).join(' ') })

/** The path that an argument of a file call is, when it is one. */
function spelled(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString()
  if (typeof value !== 'object' || value === null || !('href' in value && 'protocol' in value)) return undefined
  try {
    return fileURLToPath(value as URL)
  } catch {
    // No path, and Node says so.
    return undefined
  }
}

/** These take two paths. Any other file call's second argument can be a text to write. */
const TWO = new Set(['rename', 'link', 'symlink', 'copyFile', 'cp'])

/**
 * Wraps each function of an `fs` object, in place. Where a path that is not local is given, the
 * function gets `nowhere` for each of its paths: one that cannot be there. So each fails in its
 * own way, by its answer, a throw, a callback or a promise, as for a file that is not there.
 */
export function keepLocal(fs: { [name: string]: unknown }, nowhere: string): void {
  const wrap = (name: string, call: unknown) => {
    const paths = TWO.has(name.replace(/Sync$/, '')) ? 2 : 1
    const given = (args: unknown[]) => (args.slice(0, paths).some(value => isNetwork(spelled(value) ?? '')) ? args.map((value, at) => (at < paths ? nowhere : value)) : args)
    return new Proxy(call as (...args: unknown[]) => unknown, {
      apply: (target, self, args) => Reflect.apply(target, self, given(args)),
      construct: (target, args, as) => Reflect.construct(target, given(args), as),
    })
  }
  for (const [name, { get, set }] of Object.entries(Object.getOwnPropertyDescriptors(fs))) {
    // `Utf8Stream` can't be set, and opens its file with the `open` that is. A read of an old
    // name such as `F_OK` would put a warning into the server's error output.
    if (get && !set) continue
    const call = fs[name]
    if (typeof call !== 'function') continue
    const { native } = call as { native?: unknown }
    if (native) (call as { native?: unknown }).native = wrap(name, native)
    fs[name] = wrap(name, call)
  }
}

type RealPath = (path: unknown, options?: unknown) => unknown
type Done = (problem: unknown, real?: unknown) => void
export type RealPaths = {
  realpathSync: { native: RealPath }
  realpath: { native: (path: unknown, options: unknown, done: Done) => void }
  promises: { realpath: RealPath }
}

/** Makes the system's own real path, which names a network drive by its share, one by the drive's letter. Without it TypeScript loses the packages of a project there. */
export function keepLetters(fs: RealPaths): void {
  const { native } = fs.realpathSync
  const late = fs.realpath.native
  const soon = fs.promises.realpath
  const named = (path: unknown, real: unknown) => (typeof path === 'string' && typeof real === 'string' ? byLetter(path, real, native as (path: string) => string) : real)
  fs.realpathSync.native = (path, options) => named(path, native(path, options))
  fs.realpath.native = (path, options, done = options as Done) => late(path, typeof options === 'function' ? undefined : options, (problem, real) => (problem ? done(problem) : done(null, named(path, real))))
  fs.promises.realpath = async (path, options) => named(path, await soon(path, options))
}
