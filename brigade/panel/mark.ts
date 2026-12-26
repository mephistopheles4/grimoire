// The head chef mark, Brigade's own icon (GRIM-801), as a data address: the page in this computer's browser has it as its
// tab icon, and the server names it to an app. `icons/favicon.svg` is a copy of docs/brand/head-chef/favicon.svg.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const MARK = `data:image/svg+xml;base64,${Buffer.from(readFileSync(join(import.meta.dirname, 'icons', 'favicon.svg'), 'utf8').replaceAll('\r\n', '\n')).toString('base64')}`
