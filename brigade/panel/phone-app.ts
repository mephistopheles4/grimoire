// What makes the phone room's pages an app on a phone's home screen (docs/spec/incantation/03-modules.md): the manifest,
// its icons and the lines that link them. The room's door (../service/room-door.ts) serves the files to anyone who
// reaches it, joined or not, as it does the pages: none holds a join code, a name or an address of this computer.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const MANIFEST = '/manifest.webmanifest'
const TOUCH_ICON = '/apple-touch-icon.png'
/** The page's dark ground (panel.css). A manifest holds one colour for both themes. */
const GROUND = '#161a19'

/** One app for both pages: a link from the Brigade page to the voice page stays inside it. */
const manifest = {
  id: '/brigade',
  name: 'Brigade',
  short_name: 'Brigade',
  start_url: '/brigade',
  scope: '/',
  display: 'standalone',
  background_color: GROUND,
  theme_color: GROUND,
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}

/** The files, by path. */
export function phoneAppFiles(): Map<string, { body: string | Buffer; type: string }> {
  const files = new Map<string, { body: string | Buffer; type: string }>([[MANIFEST, { body: JSON.stringify(manifest), type: 'application/manifest+json' }]])
  for (const path of [TOUCH_ICON, ...manifest.icons.map(({ src }) => src)]) files.set(path, { body: readFileSync(join(import.meta.dirname, 'icons', path)), type: 'image/png' })
  return files
}

/** What a phone's page has in its head, and in its policy, beside what the computer's has. iOS takes its icon and name from lines of its own. */
export const PHONE_APP = {
  head: `<link rel="icon" type="image/png" href="${manifest.icons[0]!.src}"><link rel="manifest" href="${MANIFEST}"><link rel="apple-touch-icon" href="${TOUCH_ICON}"><meta name="apple-mobile-web-app-title" content="${manifest.short_name}">`,
  policy: "; manifest-src 'self'; img-src 'self'",
}
