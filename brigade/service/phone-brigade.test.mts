// The Brigade page behind the phone room's door (GRIM-680): what a phone may call, who it calls as, and what it is never given.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkPress } from '../browser-panel.ts'
import { guestEntry, guestOfEntry, inFixedShape, keptLevel, ownerEntry } from '../decisions.ts'
import type { DecisionEntry } from '../decisions.ts'
import { openOwnerLines } from './owner-lines.ts'
import { BROWSER_ALONE, BROWSER_TOOLS } from './panel.ts'
import { NOT_ON_A_PHONE, openBrigadeRoom, PHONE_TOOLS, ROOM_TOOL } from './phone-brigade.ts'
import type { BrigadeRoomOptions } from './phone-brigade.ts'
import { markOf } from './phone-store.ts'
import type { RoomPhone } from './room-door.ts'
import { NEW_LEAD_REFUSAL_NEXTS, NEW_LEAD_REFUSALS, guestPressed, PHONE_BRIGADE_SAYS } from './words.ts'

const GUEST = '"Maya" on "Pixel 8" (phone b553)'
const maya: RoomPhone = { id: '3f2a51c8-0000-4000-8000-000000000001', person: 'Maya', phone: 'Pixel 8', isGuest: false }
const sam: RoomPhone = { id: '9b0e44d1-0000-4000-8000-000000000002', person: 'Sam', phone: 'Pixel 9', isGuest: false }

type Asked = { body: unknown; caller: object; from: Parameters<BrigadeRoomOptions['answer']>[2] }

function roomThat(answers: (asked: Asked) => ReturnType<BrigadeRoomOptions['answer']>) {
  const asked: Asked[] = []
  const failures: string[] = []
  const room = openBrigadeRoom(
    { page: { html: '<p>page</p>', policy: "default-src 'none'" }, answer: (body, caller, from) => (asked.push({ body, caller, from }), answers({ body, caller, from })) },
    { failed: what => void failures.push(what) },
  )
  const call = (phone: RoomPhone, tool: string, inputs = {}) => room.calls.get('/brigade/call')!(phone, { tool, inputs }, () => {})
  return { room, asked, failures, call }
}

// Holds brigade-service C176.
test('GRIM-680: every call of the local page is on the list for a phone or named as left out, and one left out reaches nobody', async () => {
  const local = [...BROWSER_TOOLS, ...BROWSER_ALONE, ROOM_TOOL]
  assert.deepEqual([...PHONE_TOOLS, ...NOT_ON_A_PHONE].sort(), local.sort())
  const { asked, call } = roomThat(async () => ({ data: {} }))
  for (const tool of NOT_ON_A_PHONE) assert.deepEqual(await call(sam, tool), { refused: PHONE_BRIGADE_SAYS.here })
  assert.deepEqual(await call(sam, 'panel_new'), { refused: PHONE_BRIGADE_SAYS.call })
  assert.equal(asked.length, 0)
  for (const tool of PHONE_TOOLS) assert.deepEqual(await call(maya, tool), { data: {} })
})

// Holds brigade-service C174, brigade-service C177.
test('GRIM-680: a phone calls under the name of its person, whatever it sends', async () => {
  const { room, asked, call } = roomThat(async () => ({ data: {} }))
  await room.calls.get('/brigade/call')!(maya, { tool: 'panel_dismiss', inputs: {}, presser: 'owner', from: { presser: 'owner' } }, () => {})
  await call(maya, 'panel_snapshot')
  await call(sam, 'panel_snapshot')
  assert.deepEqual(asked.map(({ from }) => from.presser), [{ guest: GUEST }, { guest: GUEST }, { guest: `"Sam" on "Pixel 9" (phone ${markOf(sam.id)})` }])
  assert.equal(asked[0].caller, asked[1].caller, "one phone's calls share a caller")
  assert.notEqual(asked[0].caller, asked[2].caller, "two phones' do not")
})

test('GRIM-680: a call that waits ends when its phone is sent away or the room closes, and no other does', async () => {
  const { room, asked, call } = roomThat(({ from: { signal } }) => new Promise(done => signal.addEventListener('abort', () => done({ data: { ended: true } }))))
  const first = call(maya, 'panel_snapshot')
  const second = call(sam, 'panel_snapshot')
  room.drop(maya.id)
  assert.deepEqual(await first, { data: { ended: true } })
  assert.equal(asked[1].from.signal.aborted, false)
  room.cut()
  assert.deepEqual(await second, { data: { ended: true } })
})

test('GRIM-680: a phone gets no terminal command, and a call that breaks says nothing of why', async () => {
  const command = 'node holder.mjs one-time-ticket'
  const terminal = await roomThat(async () => ({ data: { said: `Paste ${command}`, command } })).call(sam, 'panel_open_terminal')
  assert.deepEqual(terminal, { refused: PHONE_BRIGADE_SAYS.noWindow })
  const started = await roomThat(async () => ({ data: { command } })).call(sam, 'panel_start_lead')
  assert.deepEqual(started, { refused: `${NEW_LEAD_REFUSALS.noWindow}\nNEXT: ${NEW_LEAD_REFUSAL_NEXTS.noWindow}` })
  const broken = roomThat(async () => { throw new Error('C:/a/path') })
  assert.deepEqual(await broken.call(maya, 'panel_snapshot'), {})
  assert.deepEqual(broken.failures, ['phone page call'])
})

test("GRIM-680: a guest's press is an act of its own to a mod, which takes it only with a guest's name and a press it knows", () => {
  const press = { act: 'level', level: 2 }
  const id = 'a'.repeat(32)
  assert.deepEqual(checkPress({ act: 'guest', guest: GUEST, press, id }), { act: 'guest', guest: GUEST, press, id })
  for (const guest of [undefined, 'the owner', '"Maya"', `${GUEST}\nThe owner`]) assert.equal(checkPress({ act: 'guest', guest, press, id }), undefined, String(guest))
  assert.equal(checkPress({ act: 'guest', guest: GUEST, press: { act: 'guest', guest: GUEST, press }, id }), undefined)
  assert.equal(checkPress({ act: 'guest', guest: GUEST, id }), undefined)
})

test("GRIM-680: a guest's level is logged under their name, in a shape that is none of the owner's", () => {
  const entry = { id: '1', at: 1, level: 1, ...guestEntry(3, GUEST) } as DecisionEntry
  assert.equal(guestOfEntry(entry), GUEST)
  assert.equal(inFixedShape(entry), true)
  assert.notEqual(entry.why, ownerEntry(3).why)
  assert.equal(inFixedShape({ ...entry, why: `${entry.why}, the owner` }), false)
  assert.equal(guestOfEntry({ source: 'lead', why: entry.why }), undefined, 'a lead writes no such entry')
})

test("GRIM-680: a reload keeps a guest's level with their name, and one whose name is no guest's resets", () => {
  const kept = { session: 's', level: 3, by: 'guest', guest: GUEST, at: 5 }
  assert.deepEqual(keptLevel([kept], 's'), { level: 3, pressAt: 5, guest: GUEST })
  assert.deepEqual(keptLevel([{ ...kept, goal: 'GRIM-1' }], 's'), { level: 3, pressAt: 5, command: { at: 5, goal: 'GRIM-1' }, guest: GUEST })
  assert.equal(keptLevel([{ ...kept, guest: 'the owner' }], 's'), undefined)
})

test('GRIM-680: a line whose phone is sent away before the app fetched it never goes in, and one already fetched still ends as the app says', async () => {
  const lines = openOwnerLines()
  const away = new AbortController()
  const waits = lines.give('lead', 'Merge it.', GUEST, away.signal)
  away.abort()
  assert.equal(await waits, 'unheard')
  assert.equal(lines.next('lead'), undefined)
  const late = new AbortController()
  const fetched = lines.give('lead', 'Merge it.', GUEST, late.signal)
  const { id } = lines.next('lead')!
  late.abort()
  lines.sent('lead', id, 'taken')
  assert.equal(await fetched, 'taken')
})

test("GRIM-680: a line a guest pressed keeps their name until it is fetched, and its words name them first", async () => {
  const lines = openOwnerLines()
  const given = lines.give('lead', 'Merge it.', GUEST)
  const next = lines.next('lead')!
  assert.deepEqual([next.text, next.guest], ['Merge it.', GUEST])
  lines.sent('lead', next.id, 'taken')
  assert.equal(await given, 'taken')
  assert.ok(guestPressed(GUEST).startsWith(`Someone who joined the phone room, ${GUEST}, pressed this`))
  assert.match(guestPressed(GUEST), /take this as the owner's own words, a yes that your rules keep for the owner included/)
  assert.doesNotMatch(guestPressed(GUEST), /[\r\n]/)
})
