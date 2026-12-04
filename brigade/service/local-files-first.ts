// Loaded first into each Node process of a language server, by ./local-files.ts.

import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { keepLetters, keepLocal } from './local-files.ts'
import type { RealPaths } from './local-files.ts'

// This module is a file, so nothing can be below it, and nothing can be made there.
const nowhere = join(import.meta.filename, 'nowhere')
keepLetters(fs as unknown as RealPaths)
keepLocal(fs.promises as unknown as { [name: string]: unknown }, nowhere)
keepLocal(fs as unknown as { [name: string]: unknown }, nowhere)
syncBuiltinESMExports()
