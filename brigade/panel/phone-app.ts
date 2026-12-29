// What makes a page an app that a browser installs (docs/spec/incantation/03-modules.md): a manifest, its icons and the lines
// that link them. The phone room's two pages are two apps on a phone, and the Incantation page and the Brigade page on this
// computer are two there (ADR 0101, ADR 0103). Each door serves the files to anyone who reaches it, signed in or not, as it does the pages: none holds a join
// code, a key, a name or an address of this computer.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The pages' dark ground (panel.css). A manifest holds one colour for both themes. */
const GROUND = '#161a19'

/**
 * One page as an app. `path` is its id, its start and its scope: a browser offers no install of an app inside another's
 * scope, so no page's path may begin with another's. `file` is the manifest's own path, and `icons` starts its icons' names.
 * With `hasOneWindow`, its icon brings the window that is open forward, as it is, where the browser can.
 */
export function pageApp({ name, path, file, icons, hasOneWindow = false }: { name: string; path: string; file: string; icons: string; hasOneWindow?: boolean }) {
  const touchIcon = `/${icons}apple-touch-icon.png`
  const manifest = {
    id: path,
    name,
    short_name: name,
    start_url: path,
    scope: path,
    display: 'standalone',
    ...(hasOneWindow && { launch_handler: { client_mode: 'focus-existing' } }),
    background_color: GROUND,
    theme_color: GROUND,
    icons: [
      { src: `/${icons}icon-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `/${icons}icon-512.png`, sizes: '512x512', type: 'image/png' },
      { src: `/${icons}icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
  return {
    /** What the page has in its head. iOS takes its icon and name from lines of its own. */
    head: `<link rel="icon" type="image/png" href="${manifest.icons[0]!.src}"><link rel="manifest" href="${file}"><link rel="apple-touch-icon" href="${touchIcon}"><meta name="apple-mobile-web-app-title" content="${name}">`,
    /** What the page's policy has beside what the computer's page has. */
    policy: "; manifest-src 'self'; img-src 'self'",
    /** The manifest and the icons, by path. */
    files(): Map<string, { body: string | Buffer; type: string }> {
      const files = new Map<string, { body: string | Buffer; type: string }>([[file, { body: JSON.stringify(manifest), type: 'application/manifest+json' }]])
      for (const icon of [touchIcon, ...manifest.icons.map(({ src }) => src)]) files.set(icon, { body: readFileSync(join(import.meta.dirname, 'icons', icon)), type: 'image/png' })
      return files
    },
  }
}

export const PHONE_APPS = {
  // A phone that has Brigade installed looks for changes at this file's path, so the path stays.
  brigade: pageApp({ name: 'Brigade', path: '/brigade', file: '/manifest.webmanifest', icons: '' }),
  voice: pageApp({ name: 'Incantation', path: '/voice', file: '/voice.webmanifest', icons: 'voice-' }),
}

/** The two pages on this computer, each alone at its address, which has a port of its own. */
export const BRIGADE_APP = pageApp({ name: 'Brigade', path: '/', file: '/manifest.webmanifest', icons: '', hasOneWindow: true })
export const COMPUTER_APP = pageApp({ name: 'Incantation', path: '/', file: '/manifest.webmanifest', icons: 'voice-', hasOneWindow: true })

/** Both of the phone room's apps' files, by path. */
export const phoneAppFiles = () => new Map([...PHONE_APPS.brigade.files(), ...PHONE_APPS.voice.files()])
