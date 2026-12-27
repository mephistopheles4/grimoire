// Wisp settings constants and cached reader for brigade/voice/ (incantation C56).
// Parity-tested against skills/incantation/scripts/lib.mjs by tests/incantation-settings-parity.test.mts
// so brigade/ never imports outside brigade/ or hooks/ (scripts/check.mjs rule 6b).

import { execFile } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { SKILL } from './listener.ts'

export type PresetKey = 'wisp' | 'crisp' | 'playful' | 'quiet'
export type CustomCue = { text: string; on: boolean }
export type WispSettings = {
  installed: boolean
  corrupt?: boolean
  name: string
  preset: PresetKey
  cues: string[]
  customCues: CustomCue[]
  nameGatedCues: boolean
  proactiveGroup: boolean
  debugTrace: boolean
}

export const DEFAULT_NAME = 'Wisp'

/** Cues no longer offered, kept valid in an older settings file and left out when read (GRIM-326), as lib.mjs. */
export const RETIRED_CUES: readonly string[] = Object.freeze(['Mm-hmm.'])

export const WISP_CUES = Object.freeze([
  'Sparkling.',
  'Zipping along.',
  'Buzzing about.',
  'Flying by.',
  'Conjuring.',
  'Chasing a spark.',
  'Weaving a spell.',
  'Listening.',
  'One sec.',
  'Let me see.',
  'On it.',
  'Looking into it.',
  'Checking.',
  'Pondering.',
  'Percolating.',
  'Noodling on it.',
  'Ooh, let me look.',
  'Right away!',
])

export const FAMILIAR_PRESETS: Readonly<Record<PresetKey, { readonly label: string; readonly note: string; readonly cues: readonly string[] }>> = Object.freeze({
  wisp: Object.freeze({
    label: 'Wisp',
    note: 'Magical, with a little play',
    cues: Object.freeze(['Sparkling.', 'Zipping along.', 'Buzzing about.', 'Flying by.', 'Conjuring.', 'Chasing a spark.', 'Weaving a spell.']),
  }),
  crisp: Object.freeze({
    label: 'Crisp',
    note: 'Brief and direct',
    cues: Object.freeze(['One sec.', 'On it.', 'Checking.']),
  }),
  playful: Object.freeze({
    label: 'Playful',
    note: 'Lively and curious',
    cues: Object.freeze(['Ooh, let me look.', 'Percolating.', 'Noodling on it.', 'Right away!']),
  }),
  quiet: Object.freeze({
    label: 'Quiet',
    note: 'Minimal audio cues',
    cues: Object.freeze([]),
  }),
})

export const WISP_PATCH_KEYS = Object.freeze(['name', 'preset', 'cues', 'customCues', 'nameGatedCues', 'proactiveGroup', 'debugTrace'] as const)

const MAX_FILE = 1_000_000
// The profile ids of Phonon's English voices, as lib.mjs's VOICES holds them (tests/incantation-settings-parity.test.mts).
export const VOICE_IDS: readonly string[] = Object.freeze([
  'everly',
  'zoey',
  'juniper',
  'harper',
  'hadley',
  'delia',
  'easton',
  'micah',
  'trevor',
  'russell',
  'preston',
  'miles',
  'maeve',
  'freya',
  'pippa',
  'elodie-rose',
  'imogen',
  'lottie',
  'alfie',
  'hugh',
  'edwin',
  'spencer',
  'toby',
  'teddy',
  'bryony',
  'captain-silas-blackwater',
  'morwenna-of-the-deep',
  'old-mortlake',
  'azgorath',
  'fennick-the-young-elf',
  'the-thing-under-the-stairs',
  'vyrmathrax-the-ancient',
  'grub-the-ogre',
  'master-aldric',
  'the-snow-queen',
  'sir-bramwell',
  'fairy-godmother',
])
const CUE_STRIP = /[\x00-\x1F\x7F-\x9F\u{2028}\u{2029}\u{FFFE}\u{FFFF}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\p{Cs}]/gu

export const isName = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 24 && /^\p{L}[\p{L}\p{M}]*(?:[ '-]\p{L}[\p{L}\p{M}]*)*$/u.test(v)

export const cleanCueText = (raw: unknown): string => String(raw).replace(CUE_STRIP, '').replace(/[ \t]+/g, ' ').trim()

const isCueLength = (cleaned: string): boolean => {
  const len = Array.from(cleaned).length
  return len >= 1 && len <= 28
}

export const isPreset = (v: unknown): v is PresetKey => typeof v === 'string' && Object.hasOwn(FAMILIAR_PRESETS, v)

export const isCuesList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= 24 && v.every(c => typeof c === 'string' && (WISP_CUES.includes(c) || RETIRED_CUES.includes(c))) && new Set(v).size === v.length

export const isCustomCues = (v: unknown): v is CustomCue[] => {
  if (!Array.isArray(v) || v.length > 8) return false
  const seen = new Set<string>()
  for (const item of v) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return false
    const rec = item as Record<string, unknown>
    const keys = Object.keys(rec)
    if (keys.length !== 2 || !Object.hasOwn(rec, 'text') || !Object.hasOwn(rec, 'on')) return false
    if (typeof rec.text !== 'string' || rec.text.length > 128 || typeof rec.on !== 'boolean') return false
    const cleaned = cleanCueText(rec.text)
    if (!isCueLength(cleaned)) return false
    const key = cleaned.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

const KEYS: Record<string, (v: unknown) => boolean> = {
  engine: v => typeof v === 'string' && /^[a-z]{1,32}$/.test(v),
  profile: v => typeof v === 'string' && VOICE_IDS.includes(v),
  device: v => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false
    const d = v as Record<string, unknown>
    return (
      Object.keys(d).every(k => ['index', 'stamp', 'id', 'name'].includes(k)) &&
      Number.isInteger(d.index) &&
      (d.index as number) >= 0 &&
      (d.index as number) <= 999 &&
      typeof d.stamp === 'string' &&
      /^[0-9a-f]{16}$/.test(d.stamp) &&
      ['id', 'name'].every(k => !(k in d) || (typeof d[k] === 'string' && /^[0-9a-f]{64}$/.test(d[k] as string)))
    )
  },
  recorder: v => typeof v === 'string' && v.length <= 1024 && isAbsolute(v) && !v.includes('\0'),
  endOfSpeechMs: v => Number.isInteger(v) && (v as number) >= 300 && (v as number) <= 3000,
  dip: v => typeof v === 'boolean',
  name: isName,
  preset: isPreset,
  cues: isCuesList,
  customCues: isCustomCues,
  nameGatedCues: v => typeof v === 'boolean',
  proactiveGroup: v => typeof v === 'boolean',
  // Debug mode (GRIM-429 S3.3): the turn trace keeps the words heard. Written only when it is true.
  debugTrace: v => typeof v === 'boolean',
  // A switch from before every install had the voice room (GRIM-626): nothing reads it.
  voiceRoom: () => true,
  // The switch that kept the page off the mic, gone in GRIM-826: nothing reads it.
  pageMic: () => true,
  // The hearing model (incantation C59): written only when it is Cohere.
  hearing: v => v === 'cohere',
}

/** The keys a settings file may hold. tests/incantation-settings-parity.test.mts holds them equal to lib.mjs's SETTINGS_KEYS. */
export const SETTINGS_KEY_NAMES: readonly string[] = Object.keys(KEYS)

const defaults = (): Omit<WispSettings, 'installed' | 'corrupt'> => ({
  name: DEFAULT_NAME,
  preset: 'wisp',
  cues: [...FAMILIAR_PRESETS.wisp.cues],
  customCues: [],
  nameGatedCues: true,
  proactiveGroup: false,
  debugTrace: false,
})

const clone = (s: WispSettings): WispSettings => ({
  ...s,
  cues: [...s.cues],
  customCues: s.customCues.map(c => ({ ...c })),
})

type CacheEntry = { mtimeMs: number; ctimeMs: number; size: number; ino: number; value: WispSettings }
const cache = new Map<string, CacheEntry>()

export function invalidateWispSettingsCache(home?: string): void {
  if (home === undefined) cache.clear()
  else cache.delete(join(home, '.grimoire', 'incantation', 'settings.json'))
}

/** Reads Wisp settings with stat-keyed caching, catching ENOENT and malformed files locally. */
export function readWispSettings(home: string): WispSettings {
  const path = join(home, '.grimoire', 'incantation', 'settings.json')
  let st
  try {
    st = statSync(path)
  } catch (e: unknown) {
    cache.delete(path)
    const code = (e as { code?: string } | null)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { installed: false, ...defaults() }
    return { installed: true, corrupt: true, ...defaults() }
  }
  if (!st.isFile() || st.size > MAX_FILE) {
    cache.delete(path)
    return { installed: true, corrupt: true, ...defaults() }
  }
  const hit = cache.get(path)
  if (hit && hit.mtimeMs === st.mtimeMs && hit.ctimeMs === st.ctimeMs && hit.size === st.size && hit.ino === st.ino) {
    return clone(hit.value)
  }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    const val: WispSettings = { installed: true, corrupt: true, ...defaults() }
    cache.set(path, { mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, size: st.size, ino: st.ino, value: val })
    return clone(val)
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    const val: WispSettings = { installed: true, corrupt: true, ...defaults() }
    cache.set(path, { mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, size: st.size, ino: st.ino, value: val })
    return clone(val)
  }
  const rec = raw as Record<string, unknown>
  const valid =
    ['engine', 'profile', 'device', 'recorder'].every(k => Object.hasOwn(rec, k)) &&
    Object.entries(rec).every(([k, v]) => Object.hasOwn(KEYS, k) && KEYS[k](v))
  if (!valid) {
    const val: WispSettings = { installed: true, corrupt: true, ...defaults() }
    cache.set(path, { mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, size: st.size, ino: st.ino, value: val })
    return clone(val)
  }
  const preset: PresetKey = Object.hasOwn(rec, 'preset') ? (rec.preset as PresetKey) : 'wisp'
  const cues = Object.hasOwn(rec, 'cues') ? (rec.cues as string[]).filter(c => !RETIRED_CUES.includes(c)) : [...FAMILIAR_PRESETS[preset].cues]
  const customCues = Object.hasOwn(rec, 'customCues')
    ? (rec.customCues as CustomCue[]).map(c => ({ text: cleanCueText(c.text), on: c.on }))
    : []
  const val: WispSettings = {
    installed: true,
    name: Object.hasOwn(rec, 'name') ? (rec.name as string) : DEFAULT_NAME,
    preset,
    cues,
    customCues,
    nameGatedCues: Object.hasOwn(rec, 'nameGatedCues') ? (rec.nameGatedCues as boolean) : true,
    proactiveGroup: Object.hasOwn(rec, 'proactiveGroup') ? (rec.proactiveGroup as boolean) : false,
    debugTrace: rec.debugTrace === true,
  }
  cache.set(path, { mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, size: st.size, ino: st.ino, value: val })
  return clone(val)
}

export type WispAction =
  | { kind: 'read' }
  | { kind: 'reset' }
  | { kind: 'preview'; text: string }
  | { kind: 'patch'; patch: Record<string, unknown> }

/** Validates voice_settings arguments (excluding `key`) with strict mutual exclusion (incantation C56). */
export function validateWispAction(inputs: Record<string, unknown>): WispAction | null {
  if (inputs === null || typeof inputs !== 'object' || Array.isArray(inputs)) return null
  const entries = Object.entries(inputs).filter(([k]) => k !== 'key')
  if (entries.length === 0) return { kind: 'read' }
  const keys = entries.map(([k]) => k)
  if (keys.includes('reset')) {
    return keys.length === 1 && inputs.reset === true ? { kind: 'reset' } : null
  }
  if (keys.includes('preview')) {
    if (keys.length !== 1 || typeof inputs.preview !== 'string' || inputs.preview.length > 128) return null
    const cleaned = cleanCueText(inputs.preview)
    if (!isCueLength(cleaned)) return null
    return { kind: 'preview', text: cleaned }
  }
  const patch: Record<string, unknown> = {}
  for (const [k, v] of entries) {
    if (!(WISP_PATCH_KEYS as readonly string[]).includes(k)) return null
    if (!KEYS[k]?.(v)) return null
    patch[k] = v
  }
  return { kind: 'patch', patch }
}

function runSetupStdin(home: string, subcommand: 'settings' | 'preview', payload: object, timeoutMs: number): Promise<{ ok: boolean; unset: boolean }> {
  const script = join(SKILL, 'scripts', 'setup.mjs')
  const body = JSON.stringify(payload)
  if (Buffer.byteLength(body, 'utf8') > 65_536) return Promise.resolve({ ok: false, unset: false })
  return new Promise(resolve => {
    const child = execFile(
      process.execPath,
      [script, subcommand, '--stdin'],
      {
        cwd: homedir(),
        env: { ...process.env, HOME: home, USERPROFILE: home },
        shell: false,
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 65_536,
        encoding: 'utf8',
      },
      (error, stdout) => {
        if (!error) return resolve({ ok: true, unset: false })
        resolve({ ok: false, unset: typeof stdout === 'string' && stdout.includes('no usable settings') })
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(body)
  })
}

export async function applyWispPatch(home: string, payload: Record<string, unknown>): Promise<{ ok: true; wisp: WispSettings } | { ok: false; unset: boolean }> {
  const res = await runSetupStdin(home, 'settings', payload, 10_000)
  invalidateWispSettingsCache(home)
  if (!res.ok) return { ok: false, unset: res.unset }
  return { ok: true, wisp: readWispSettings(home) }
}

export function runOffVoicePreview(home: string, text: string): Promise<{ ok: boolean; unset: boolean }> {
  return runSetupStdin(home, 'preview', { text }, 25_000)
}
