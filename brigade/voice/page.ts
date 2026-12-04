// The voice page as one document (docs/spec/0023-incantation-page.md, S6.1): this folder's files,
// with what it shares with the Brigade panel.

import { assemblePage, readPart, sharedScript, sharedStyle } from '../panel/assemble.ts'

const read = (name: string) => readPart(import.meta.dirname, name)

/** The whole page, with `KEY_MARK` and `HOST_MARK` in place of a key and the app's name. */
export const voicePage = () => assemblePage(sharedStyle() + read('page.css'), sharedScript() + read('page.js'), read('page.html'))
