// The phones that joined, as the PC keeps them (docs/spec/incantation/03-modules.md and
// S6.4), and the tag that names who spoke (S9.1). `phones.json` holds names, addresses, times and the
// SHA-256 of each key, never a key. A file that does not read is set aside as `phones.json.bad`.

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** How a phone reaches the room: by the owner's own name (./phone-own-name.ts), by the computer's address or its `.local` name, or over Tailscale. */
export type Way = 'name' | 'address' | 'tailscale'

/** One joined phone, as `phones.json` keeps it. */
export type Phone = {
  id: string
  person: string
  /** Whether no name was given, so the page asks `Who's speaking?` again. */
  isGuest: boolean
  phone: string
  /** Always true: an app's voice server of an older version shares the file, and forgets a phone without it. */
  mine: boolean
  /** `mine` marks nobody here: the phone joined since such marks ended, or its mark was read once and is done with. */
  isUnmarked?: true
  /** The name that it joined by, the owner's own or this computer's Tailscale name: its key counts by that name alone. A record with none joined by address. */
  byName?: string
  /** It joined over Tailscale, and its key counts there alone. */
  over?: 'tailscale'
  /** SHA-256 of both halves of the key, in hex. */
  keyHash: string
  address: string
  joinedAt: number
  seenAt: number
}

/** The two halves of a key: one goes into the cookie, the other into the page's `localStorage`. */
export type Key = { cookie: string; header: string }

export const PHONES_FILE = 'phones.json'
export const BAD_FILE = 'phones.json.bad'
/** The owner's display name, alone (S6.8.2). */
export const OWNER_FILE = 'phone-owner.json'

/** A key not used for this long is refused (S6.4). */
export const UNUSED_MS = 90 * 24 * 60 * 60 * 1000
/** At most this many phones are joined at once, so a flood of joins cannot grow the file without end. */
export const MAX_PHONES = 32
const MAX_NAME = 32
/** What a phone goes by that gave no name of its own. */
const NO_PHONE_NAME = 'Phone'

/** Letters, digits, spaces and hyphens only, so a name cannot close the tag or pass as an instruction of its own (S9.1). */
const NAME = /^[\p{L}\p{N} -]*$/u

/** The names that would make a line's tag read as nobody's in particular, as letters alone, in any case (S9.1). */
const RESERVED = new Set(['theowner', 'owner', 'you'])
/** Latin in one name with a script that has letters like it: the mix a lookalike of "the owner" needs (S9.1). */
const LATIN = /\p{Script=Latin}/u
const LOOKALIKE_SCRIPTS = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}\p{Script=Coptic}\p{Script=Georgian}\p{Script=Lisu}]/u
/** A letter that is drawn as nothing, such as a Hangul filler. */
const BLANK = /\p{Default_Ignorable_Code_Point}/u
/** Cyrillic, Greek and Lisu letters, and Latin small capitals, that look like the plain Latin ones of the reserved names. */
const LOOKS_LATIN: Record<string, string> = { а: 'a', е: 'e', һ: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', ѡ: 'w', ԝ: 'w', п: 'n', г: 'r', ο: 'o', υ: 'u', ν: 'v', τ: 't', η: 'n', ε: 'e', ω: 'w', ꓔ: 't', ꓧ: 'h', ꓰ: 'e', ꓳ: 'o', ꓪ: 'w', ꓠ: 'n', ꓣ: 'r', ꓬ: 'y', ꓴ: 'u', ᴛ: 't', ʜ: 'h', ᴇ: 'e', ᴏ: 'o', ᴡ: 'w', ɴ: 'n', ʀ: 'r', ʏ: 'y', ᴜ: 'u' }

/** A name as letters alone, lower case, with each lookalike letter read as the Latin one it looks like. */
const lettersOf = (name: string) =>
  [...name.toLowerCase()].map(letter => LOOKS_LATIN[letter] ?? letter).filter(letter => /\p{L}/u.test(letter)).join('')

/** A name as S6.8.4 compares two: one form, lower case, look-alike letters read as Latin, letters and digits alone. */
export const foldName = (name: string): string =>
  [...name.normalize('NFKC').toLowerCase()].map(letter => LOOKS_LATIN[letter] ?? letter).filter(letter => /[\p{L}\p{N}]/u.test(letter)).join('')

/** The label that someone who gave no name gets, folded: a display name may not be one (S6.8.1). */
const GUEST_LABEL = /^guest\d*$/

/**
 * A name as typed, folded to one form (NFKC, so wide letters read as plain ones), trimmed and with its spaces run together;
 * or null when it holds anything else or a letter that is drawn as nothing, is too long, mixes Latin with a script of like letters,
 * or reads as a reserved name.
 */
export function nameOf(typed: unknown): string | null {
  if (typeof typed !== 'string') return null
  const name = typed.normalize('NFKC').trim().replace(/ {2,}/g, ' ')
  if (name.length > MAX_NAME || !NAME.test(name) || BLANK.test(name)) return null
  if (LATIN.test(name) && LOOKALIKE_SCRIPTS.test(name)) return null
  return RESERVED.has(lettersOf(name)) ? null : name
}

/** What starts each line a phone says (S9.1). */
export const tagOf = ({ person, phone }: Pick<Phone, 'person' | 'phone'>): string => `[voice from ${person} on "${phone}"]`

/** Who pressed on the Brigade page: the person at the computer, or one who joined by phone, by the name they gave and their phone's. It says who, and limits nobody. */
export type Presser = 'owner' | { guest: string }

/** What tells one joined phone from another in a log and in the list of who joined. It opens nothing, and is of a hash, so
 * no page or log gets a part of the store's id. */
export const markOf = (id: string): string => createHash('sha256').update(id).digest('hex').slice(0, 4)

/**
 * Who a press from this phone is by. Both names passed `nameOf`, so neither closes its quotes.
 * The mark is this phone's own while it is joined, since two people may give the same names.
 */
export const presserOf = ({ id, person, phone }: Pick<Phone, 'id' | 'person' | 'phone'>): Presser => ({ guest: `"${person}" on "${phone}" (phone ${markOf(id)})` })

const hashOf = ({ cookie, header }: Key) => createHash('sha256').update(`${cookie}.${header}`).digest('hex')
const half = () => randomBytes(16).toString('base64url')
/** A key half as the page sends it: base64url of 16 bytes. */
const HALF = /^[A-Za-z0-9_-]{22}$/

/** Whether this is a phone's record, whatever its two names are. */
function isPhone(value: unknown): value is Phone {
  const p = value as Phone
  return (
    typeof p === 'object' && p !== null &&
    typeof p.id === 'string' && typeof p.person === 'string' && typeof p.isGuest === 'boolean' &&
    typeof p.phone === 'string' && typeof p.mine === 'boolean' &&
    typeof p.keyHash === 'string' && /^[0-9a-f]{64}$/.test(p.keyHash) && typeof p.address === 'string' &&
    Number.isFinite(p.joinedAt) && Number.isFinite(p.seenAt)
  )
}

export const wayOf = ({ byName, over }: Pick<Phone, 'byName' | 'over'>): Way => over ?? (byName === undefined ? 'address' : 'name')

const isAllowed = (name: string) => name !== '' && nameOf(name) === name

/** The highest number a `Guest <n>` of these phones has. */
const mostGuests = (phones: Phone[]) =>
  phones.reduce((most, { person, isGuest }) => (isGuest ? Math.max(most, Number(/\d+$/.exec(person)?.[0] ?? 0)) : most), 0)

/** The phones as saved, each name that is refused now replaced by the one a phone gets that gave none (GRIM-735). */
function withAllowedNames(saved: Phone[]): Phone[] {
  let guests = mostGuests(saved.filter(({ person }) => isAllowed(person)))
  return saved.map(phone => ({
    ...phone,
    ...(isAllowed(phone.person) ? {} : { person: `Guest ${++guests}`, isGuest: true }),
    ...(isAllowed(phone.phone) ? {} : { phone: NO_PHONE_NAME }),
  }))
}

/** What a phone came by. */
export type By = Pick<Phone, 'byName' | 'over'>

export type PhoneStore = {
  list(): Phone[]
  /** Joins a phone. Answers its record and its key, or null when as many phones are joined as the limit allows. */
  join(person: string, phone: string, address: string, now: number, by?: By): { phone: Phone; key: Key } | null
  /** The phone whose key this is, while it is used within 90 days and on the way it joined by, or undefined. Marks it seen. */
  find(key: Partial<Key>, now: number, by?: By): Phone | undefined
  /** Gives a phone's person another name (S6.1). Undefined for an empty one. */
  rename(id: string, person: string): Phone | undefined
  /** The owner's display name, or undefined for none (S6.8). */
  owner(): string | undefined
  /** Sets the owner's display name, as `nameOf` gave it; '' clears it. Refused when it is the label of a phone that gave no name. */
  setOwner(name: string): 'set' | 'guest'
  /** Whether a person's name is the same as the owner's display name (S6.8.4). */
  isOwners(person: string): boolean
  /** Refuses that phone's key from now on, whether or not the file can be written: a write that fails throws, and the phone is then in `unsaved`. Answers whether it was there, or in `unsaved`, which writes again. With `canSave` false it writes nothing: this memory may be older than the file. */
  disconnect(id: string, canSave?: boolean): boolean
  /** The phones that are disconnected but still in the file, since no write went through yet. Any write that does ends it. */
  unsaved(): Phone[]
  /** Whether a file of joined phones, or one set aside, is there. */
  hasFile(): boolean
  /** Whether a file that did not read was set aside, so its phones join again. */
  hasBad(): boolean
  /** Forgets every phone but those that joined by a name and were used within 90 days, and keeps the file. Deletes a `phones.json.bad`, but until `off` not one that held such a phone, so the page can say that it joins again. */
  keepNamed(now: number, isOff?: boolean): void
  /** What `off` keeps (S4.1): the phones used within 90 days. Deletes any `phones.json.bad`. */
  keepUsed(now: number): void
  /** Reads both files afresh, as a new holder of the host lock does (docs/spec/incantation/03-modules.md). */
  reload(): void
  /** Deletes `phones.json`, any `phones.json.bad` and `phone-owner.json` (S6.5). */
  erase(): void
}

/** The store of one state folder. It reads the file once and writes it after each change, in full, by a rename. */
export function openPhoneStore(folder: string): PhoneStore {
  const file = join(folder, PHONES_FILE)
  const ownerFile = join(folder, OWNER_FILE)
  let owner = readOwner()
  /** The display name came from a phone that an older version marked, and is in no file yet. */
  let isOwnerUnsaved = false
  let phones: Phone[] = brought(read())
  let guests = mostGuests(phones)
  let unsaved: Phone[] = []

  function read(): Phone[] {
    if (!existsSync(file)) return []
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
      if (Array.isArray(parsed) && parsed.every(isPhone)) return withAllowedNames(parsed)
    } catch {}
    // Everyone joins again.
    renameSync(file, join(folder, BAD_FILE))
    return []
  }

  /**
   * Once, for what a version kept that marked the owner's own phones: a marked phone went by the computer's display
   * name, so it takes it. With none set, the first one's own name becomes the computer's, and any other keeps its own.
   * The next write keeps them all.
   */
  function brought(kept: Phone[]): Phone[] {
    return kept.map(phone => {
      if (phone.isUnmarked) return phone
      const hasName = !phone.isGuest && !GUEST_LABEL.test(foldName(phone.person))
      if (phone.mine && owner === undefined && hasName) {
        owner = phone.person
        isOwnerUnsaved = true
      }
      const isNamed = phone.mine && owner !== undefined && !(isOwnerUnsaved && hasName)
      return { ...phone, ...(isNamed ? { person: owner!, isGuest: false } : {}), mine: true, isUnmarked: true }
    })
  }

  /** A file that does not read counts as no name (S6.8.2). */
  function readOwner(): string | undefined {
    try {
      const { name } = JSON.parse(readFileSync(ownerFile, 'utf8')) as { name?: unknown }
      const read = nameOf(name)
      return read ? read : undefined
    } catch {
      return undefined
    }
  }

  const isOwners = (person: string) => owner !== undefined && foldName(owner) !== '' && foldName(person) === foldName(owner)

  function write(): void {
    mkdirSync(folder, { recursive: true })
    const next = `${file}.${process.pid}.tmp`
    writeFileSync(next, JSON.stringify(phones, null, 1))
    renameSync(next, file)
    unsaved = []
    if (isOwnerUnsaved) writeOwner()
  }

  function writeOwner(): void {
    isOwnerUnsaved = false
    if (owner === undefined) return rmSync(ownerFile, { force: true })
    mkdirSync(folder, { recursive: true })
    const next = `${ownerFile}.${process.pid}.tmp`
    writeFileSync(next, JSON.stringify({ name: owner }))
    renameSync(next, ownerFile)
  }

  return {
    list: () => phones.map(phone => ({ ...phone })),
    join(person, phone, address, now, { byName, over } = {}) {
      if (phones.length >= MAX_PHONES) return null
      const isGuest = person === ''
      const key = { cookie: half(), header: half() }
      const record: Phone = { id: randomUUID(), person: isGuest ? `Guest ${++guests}` : person, isGuest, phone: phone || NO_PHONE_NAME, mine: true, isUnmarked: true, keyHash: hashOf(key), address, joinedAt: now, seenAt: now, ...(byName === undefined ? {} : { byName }), ...(over ? { over } : {}) }
      phones.push(record)
      write()
      return { phone: { ...record }, key }
    },
    find({ cookie, header }, now, { byName, over } = {}) {
      if (!cookie || !header || !HALF.test(cookie) || !HALF.test(header)) return undefined
      const wanted = Buffer.from(hashOf({ cookie, header }), 'hex')
      const found = phones.find(({ keyHash }) => timingSafeEqual(Buffer.from(keyHash, 'hex'), wanted))
      // The server's own date of the last use counts, not the cookie's.
      if (!found || found.byName !== byName || found.over !== over || now - found.seenAt > UNUSED_MS) return undefined
      // A write a minute at most, for a phone that asks every few seconds.
      if (now - found.seenAt > 60 * 1000) {
        found.seenAt = now
        write()
      }
      return { ...found }
    },
    rename(id, person) {
      const found = phones.find(phone => phone.id === id)
      if (!found || person === '') return undefined
      found.person = person
      found.isGuest = false
      write()
      return { ...found }
    },
    owner: () => owner,
    setOwner(name) {
      if (name !== '' && GUEST_LABEL.test(foldName(name))) return 'guest'
      owner = name === '' ? undefined : name
      writeOwner()
      // An older version's marks may still be in the file: read again with no name set, they would bring one back.
      if (existsSync(file)) write()
      return 'set'
    },
    isOwners,
    disconnect(id, canSave = true) {
      const found = phones.find(phone => phone.id === id)
      if (found) {
        phones = phones.filter(phone => phone !== found)
        unsaved.push(found)
      } else if (!unsaved.some(phone => phone.id === id)) return false
      if (canSave) write()
      return true
    },
    unsaved: () => unsaved.map(phone => ({ ...phone })),
    hasFile: () => existsSync(file) || existsSync(join(folder, BAD_FILE)),
    hasBad: () => existsSync(join(folder, BAD_FILE)),
    keepUsed(now) {
      phones = phones.filter(phone => now - phone.seenAt <= UNUSED_MS)
      write()
      rmSync(join(folder, BAD_FILE), { force: true })
    },
    reload() {
      owner = readOwner()
      isOwnerUnsaved = false
      const kept = brought(read())
      const isRemoved = ({ id }: Phone) => unsaved.some(phone => phone.id === id)
      phones = kept.filter(phone => !isRemoved(phone))
      // One that the file no longer has was removed by the other host.
      unsaved = kept.filter(isRemoved)
      guests = mostGuests(phones)
    },
    keepNamed(now, isOff = false) {
      phones = phones.filter(phone => phone.byName !== undefined && now - phone.seenAt <= UNUSED_MS)
      write()
      const bad = join(folder, BAD_FILE)
      // A set-aside file holds names and addresses no one can use: off removes it too.
      if (isOff || !existsSync(bad) || !readFileSync(bad, 'utf8').includes('"byName"')) rmSync(bad, { force: true })
    },
    erase() {
      phones = []
      owner = undefined
      isOwnerUnsaved = false
      // The owner's name first: should deleting a phones file another program holds open throw, the name is gone already.
      rmSync(ownerFile, { force: true })
      rmSync(file, { force: true })
      unsaved = []
      rmSync(join(folder, BAD_FILE), { force: true })
    },
  }
}
