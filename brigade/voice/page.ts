// The voice page as one document (docs/spec/0023-incantation-page.md, S6.1): this folder's files,
// with what it shares with the Brigade panel.

import { assembleBrowserPage, assemblePage, browserScript, readPart, sharedScript, sharedStyle } from '../panel/assemble.ts'

const read = (name: string) => readPart(import.meta.dirname, name)

/** Where each reading of the page gets an id of its own, so that the server knows which page started voice. */
export const KEY_MARK = '{{key}}'

/** The creature, and then what the page does with it. */
const script = () => read('creature.js') + read('page.js')

/** The whole page, with `KEY_MARK` and `HOST_MARK` in place of that id and the app's name. */
export const voicePage = () => assemblePage(sharedStyle() + read('page.css'), sharedScript() + script(), read('page.html'))

/** The same page for a browser, for a Claude Code chat (docs/spec/0028-voice-page-in-a-browser.md, S3), and the policy that goes with it. */
export const browserVoicePage = () => assembleBrowserPage(sharedStyle() + read('page.css'), browserScript() + script(), read('browser.html'))
