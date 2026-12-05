// Node's types for a project that has none (docs/spec/0025-code-tools-in-every-chat.md, S5.10).
// An editor downloads such types by itself. The service has them beside its own TypeScript, and
// this file is also the plugin that tells TypeScript of them, with no change to the project's settings.

import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join } from 'node:path'

const NAME = 'grimoire-node-types'

// What the plugin uses of TypeScript 6.
type Resolved = { resolvedModule?: { resolvedFileName: string; extension: string; isExternalLibraryImport?: boolean } }
type Resolve = (literals: readonly { text: string }[], file: string, redirected: unknown, options: object, ...rest: unknown[]) => readonly Resolved[]
type Host = { resolveModuleNameLiterals?: Resolve }
type Typescript = { resolveTypeReferenceDirective(name: string, file: string, options: object, host: Host): { resolvedTypeReferenceDirective?: unknown } }
type Info<Service> = { languageServiceHost: Host; languageService: Service }

/** Where the types lie in the tools folder, as TypeScript spells a path, or undefined before an install that brings them. */
function typesIn(tools: string): string | undefined {
  const path = join(tools, 'node_modules', '@types', 'node', 'index.d.ts')
  return statSync(path, { throwIfNoEntry: false })?.isFile() ? path.replaceAll('\\', '/') : undefined
}

export const hasNodeTypes = (tools: string) => typesIn(tools) !== undefined

/** What the language server is told of the plugin. TypeScript loads one by its name alone, from a `node_modules`, so a file there leads to this one. */
export function nodeTypesPlugin(tools: string): { name: string; location: string }[] {
  const types = typesIn(tools)
  if (types === undefined) return []
  const location = join(tools, 'plugins')
  const entry = join(location, 'node_modules', NAME, 'index.js')
  const text = `module.exports = require(${JSON.stringify(import.meta.filename)}).pluginFor(${JSON.stringify(types)})\n`
  if (!statSync(entry, { throwIfNoEntry: false }) || readFileSync(entry, 'utf8') !== text) {
    mkdirSync(dirname(entry), { recursive: true })
    writeFileSync(entry, text)
  }
  return [{ name: NAME, location }]
}

/**
 * Leads an import of one of Node's modules to the types when nothing else answers it. With that file come
 * Node's globals, so a project for the browser, whose files import none, keeps the browser's own `setTimeout`.
 */
export const pluginFor =
  (types: string) =>
  ({ typescript }: { typescript: Typescript }) => ({
    create<Service>({ languageServiceHost: host, languageService }: Info<Service>): Service {
      const resolve = host.resolveModuleNameLiterals?.bind(host)
      if (!resolve) return languageService
      host.resolveModuleNameLiterals = (literals, file, redirected, options, ...rest) => {
        const found = resolve(literals, file, redirected, options, ...rest)
        // What a package's own types import says nothing of the project: that can be one for the browser.
        if (file.includes('/node_modules/')) return found
        const isLeft = ({ resolvedModule }: Resolved, at: number) => !resolvedModule && isBuiltin(literals[at].text)
        // Types of the project's own answer for the module by its name, with no file that the import leads to.
        if (!found.some(isLeft) || typescript.resolveTypeReferenceDirective('node', file, options, host).resolvedTypeReferenceDirective) return found
        return found.map((one, at) => (isLeft(one, at) ? { ...one, resolvedModule: { resolvedFileName: types, extension: '.d.ts', isExternalLibraryImport: true } } : one))
      }
      return languageService
    },
  })
