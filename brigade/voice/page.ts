// The voice page as one document (docs/spec/incantation/03-modules.md): this folder's files,
// with what it shares with the Brigade panel.

import { join } from 'node:path'
import { appsScript, assembleBrowserPage, assemblePage, browserScript, phoneStyle, popoverScript, qrPackage, readPart, sharedScript, sharedStyle } from '../panel/assemble.ts'
import { appLibrary } from '../panel/app-library.ts'
import { COMPUTER_APP, PHONE_APPS } from '../panel/phone-app.ts'
import { WORKER } from '../service/web.ts'

const read = (name: string) => readPart(import.meta.dirname, name)

/** Where each reading of the page gets an id of its own, so that the server knows which page started voice. */
export const KEY_MARK = '{{key}}'

/**
 * The QR code's script: the pinned qrcode-generator's browser file, from the folder of the pinned packages (../service/deps.ts),
 * then ./qr.js, which draws with it. Read at each build, as the page's own files are.
 */
export const qrLibrary = (depsDir: string) =>
  `${qrPackage(depsDir)}\n${read('qr.js')}`

/** The creature, and then what the page does with it. */
const script = () => read('creature.js') + read('page.js')

/**
 * The whole page, with `KEY_MARK` and `HOST_MARK` in place of that id and the app's name. With the phone room, it has the
 * QR button and its popup (docs/spec/incantation/03-modules.md). It never has the page's mic:
 * no frame asks for it, in either app (S3). Its bridge speaks through the ext-apps App class, from the deps folder `depsDir`.
 */
export const voicePage = (hasRoom: boolean, depsDir: string) =>
  assemblePage(
    sharedStyle() + read('page.css') + read('pop.css') + read('wisp-settings.css') + read('wizard.css') + (hasRoom ? read('multiplayer.css') : ''),
    appLibrary(depsDir) + sharedScript() + popoverScript() + (hasRoom ? qrLibrary(depsDir) + read('multiplayer.js') + read('chat-list.js') : '') + read('wisp-settings.js') + read('wizard.js') + script(),
    read('page.html'),
  )

/** What the browser keeps beside a sign-in, for when nothing answers (incantation C174): the worker, with the page it answers with. */
export const workerScript = () => `const NO_ANSWER = ${JSON.stringify(assembleBrowserPage(sharedStyle() + read('page.css'), read('no-answer.js'), read('no-answer.html')))};\n${read('worker.js')}`

/**
 * The same page for a browser, for a Claude Code chat (incantation C27), and the policy that goes with it.
 * It holds the mic itself while voice is on (incantation C28), with the phone's mic and speaker and its worklet at /worklet.js.
 * A browser may install it as an app, by its manifest and icons in `files` (incantation C173).
 */
export const browserVoicePage = (depsDir: string) => ({
  ...assembleBrowserPage(
    sharedStyle() + read('page.css') + read('pop.css') + read('wisp-settings.css') + read('wizard.css') + read('multiplayer.css'),
    appsScript() + browserScript() + popoverScript() + qrLibrary(depsDir) + read('multiplayer.js') + read('chat-list.js') + read('wisp-settings.js') + read('wizard.js') + read('mic-sound.js') + read('page-mic.js') + read('install.js') + script(),
    read('browser.html'),
    COMPUTER_APP,
  ),
  worklet: read('worklet.js'),
  files: COMPUTER_APP.files().set(WORKER, { body: workerScript(), type: 'text/javascript; charset=utf-8' }),
})

/** The same page for a phone (docs/spec/incantation/03-modules.md): its own way out, which joins first, in place of the sign-in of a link. */
export const phoneVoicePage = (depsDir: string) => ({
  ...assembleBrowserPage(sharedStyle() + read('page.css') + read('pop.css') + read('wisp-settings.css') + read('multiplayer.css') + read('phone.css') + phoneStyle(), appsScript() + popoverScript() + qrLibrary(depsDir) + read('multiplayer.js') + read('chat-list.js') + read('wisp-settings.js') + read('mic-sound.js') + read('float.js') + read('phone.js') + readPart(join(import.meta.dirname, '..', 'panel'), 'draw.js') + script(), read('browser.html'), PHONE_APPS.voice),
  /** The phone's mic, at /worklet.js (S8.1). */
  worklet: read('worklet.js'),
})
