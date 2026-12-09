// The voice page as one document (docs/spec/0023-incantation-page.md, S6.1): this folder's files,
// with what it shares with the Brigade panel.

import { join } from 'node:path'
import { assembleBrowserPage, assemblePage, browserScript, readPart, sharedScript, sharedStyle } from '../panel/assemble.ts'
import { VOICE_ROOM } from './tools.ts'

const read = (name: string) => readPart(import.meta.dirname, name)

/** Where each reading of the page gets an id of its own, so that the server knows which page started voice. */
export const KEY_MARK = '{{key}}'

/** The creature, and then what the page does with it. */
const script = () => read('creature.js') + read('page.js')

/**
 * The whole page, with `KEY_MARK` and `HOST_MARK` in place of that id and the app's name. With the phone room, it has the
 * QR button and its popup (docs/spec/0053-voice-page-the-same-in-every-app.md, S4.4). It never has the page's mic:
 * no frame asks for it, in either app (S3).
 */
export const voicePage = (hasRoom = VOICE_ROOM) =>
  assemblePage(
    sharedStyle() + read('page.css') + read('wisp-settings.css') + read('wizard.css') + (hasRoom ? read('multiplayer.css') : ''),
    sharedScript() + (hasRoom ? read('qr.js') + read('multiplayer.js') : '') + read('wisp-settings.js') + read('wizard.js') + script(),
    read('page.html'),
  )

/**
 * The same page for a browser, for a Claude Code chat (docs/spec/0028-voice-page-in-a-browser.md, S3), and the policy that goes with it.
 * It holds the mic itself while voice is on (docs/spec/0044-incantation-hears-through-the-page.md, S4), with the phone's mic and speaker and its worklet at /worklet.js.
 */
export const browserVoicePage = () => ({
  ...assembleBrowserPage(
    sharedStyle() + read('page.css') + read('wisp-settings.css') + read('wizard.css') + read('multiplayer.css'),
    browserScript() + read('qr.js') + read('multiplayer.js') + read('wisp-settings.js') + read('wizard.js') + read('mic-sound.js') + read('page-mic.js') + script(),
    read('browser.html'),
  ),
  worklet: read('worklet.js'),
})

/** The same page for a phone (docs/spec/0034-incantation-from-a-phone.md, S3.4): its own way out, which joins first, in place of the sign-in of a link. */
export const phoneVoicePage = () => ({
  ...assembleBrowserPage(sharedStyle() + read('page.css') + read('phone.css'), read('qr.js') + read('mic-sound.js') + read('phone.js') + readPart(join(import.meta.dirname, '..', 'panel'), 'draw.js') + script(), read('browser.html')),
  /** The phone's mic, at /worklet.js (S8.1). */
  worklet: read('worklet.js'),
})
