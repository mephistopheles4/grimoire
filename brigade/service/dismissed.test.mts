// The dismissed cards of each lead (docs/spec/brigade-panel/04-claims.md, C170).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openDismissed } from './dismissed.ts'

const card = (title: string, word: string, { member, since = 1 }: { member?: string; since?: number } = {}) => ({ title, word, since, ...(member ? { member: { id: member } } : {}) })

// Holds brigade-panel C170.
test('C170: a dismissed card stays hidden for its lead alone, and comes back when it works again', () => {
  const dismissed = openDismissed()
  const idle = [card('tide', 'idle', { member: 'm1' }), card('dock', 'done')]
  dismissed.set('a', idle, [{ title: 'tide', member: 'm1' }, { title: 'dock' }], true)
  assert.deepEqual(dismissed.of('a', idle), [{ title: 'tide', member: 'm1' }, { title: 'dock' }])
  assert.deepEqual(dismissed.of('b', idle), [])
  assert.deepEqual(dismissed.of('a', [card('tide', 'working', { member: 'm1' }), card('dock', 'done')]), [{ title: 'dock' }])
  assert.deepEqual(dismissed.of('a', idle), [{ title: 'dock' }], 'a card that came back stays back')
  dismissed.set('a', idle, [{ title: 'dock' }], false)
  assert.deepEqual(dismissed.of('a', idle), [])
})

test('C170: an idle card that waits again from a new time comes back', () => {
  const dismissed = openDismissed()
  dismissed.set('a', [card('tide', 'idle')], [{ title: 'tide' }], true)
  assert.deepEqual(dismissed.of('a', [card('tide', 'idle', { since: 2 })]), [])
})

// Holds brigade-panel C170.
test('C170: a finished card that worked and ended again while no page looked comes back, and one whose end the lead only wrote down does not', () => {
  const dismissed = openDismissed()
  const at = (status: string, since: number) => [{ ...card('tide', 'done', { since }), status }]
  dismissed.set('a', at('working', 1), [{ title: 'tide' }], true)
  assert.deepEqual(dismissed.of('a', at('done', 2)), [{ title: 'tide' }], 'its member had ended before the lead wrote it')
  assert.deepEqual(dismissed.of('a', at('done', 2)), [{ title: 'tide' }])
  assert.deepEqual(dismissed.of('a', at('done', 3)), [])
})

test('C170: a card dismissed while others could not be read forgets none of those', () => {
  const dismissed = openDismissed()
  const [tide, dock] = [card('tide', 'done'), card('dock', 'done')]
  dismissed.set('a', [tide, dock], [{ title: 'tide' }], true)
  dismissed.set('a', [dock], [{ title: 'dock' }], true, false)
  assert.deepEqual(dismissed.of('a', [tide, dock]), [{ title: 'tide' }, { title: 'dock' }])
})

test('C170: a card that works or waits is not dismissed, nor one the lead does not have', () => {
  const dismissed = openDismissed()
  const cards = [card('tide', 'working'), card('dock', 'waiting')]
  dismissed.set('a', cards, [{ title: 'tide' }, { title: 'dock' }, { title: 'gone' }], true)
  assert.deepEqual(dismissed.of('a', cards), [])
})

test('C170: a card keeps its place when it gains a member, and one of the same title with another member is not it', () => {
  const dismissed = openDismissed()
  dismissed.set('a', [card('tide', 'done')], [{ title: 'tide' }], true)
  assert.deepEqual(dismissed.of('a', [card('tide', 'done', { member: 'm1' })]), [{ title: 'tide', member: 'm1' }])
  assert.deepEqual(dismissed.of('a', [card('tide', 'done', { member: 'm2' })]), [])
})

test('C170: a card that is gone is forgotten, so a new one of its name shows', () => {
  const dismissed = openDismissed()
  const cards = [card('tide', 'done')]
  dismissed.set('a', cards, [{ title: 'tide' }], true)
  assert.deepEqual(dismissed.of('a', []), [])
  assert.deepEqual(dismissed.of('a', cards), [])
})
