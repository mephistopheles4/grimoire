// What makes the phone room's two pages two apps on a phone's home screen (docs/spec/incantation/03-modules.md): a manifest
// for each, its icons and the lines that link them. The room's door (../service/room-door.ts) serves the files to anyone who
// reaches it, joined or not, as it does the pages: none holds a join code, a name or an address of this computer.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The pages' dark ground (panel.css). A manifest holds one colour for both themes. */
const GROUND = '#161a19'

/**
 * One page as an app. `path` is its id, its start and its scope: a browser offers no install of an app inside another's
 * scope, so no page's path may begin with another's. `file` is the manifest's own path, and `icons` starts its icons' names.
 */
export function pageApp({ name, path, file, icons }: { name: string; path: string; file: string; icons: string }) {
  const touchIcon = `/${icons}apple-touch-icon.png`
  const manifest = {
    id: path,
    name,
    short_name: name,
    start_url: path,
    scope: path,
    display: 'standalone',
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

/** Both apps' files, by path. */
export const phoneAppFiles = () => new Map([...PHONE_APPS.brigade.files(), ...PHONE_APPS.voice.files()])
