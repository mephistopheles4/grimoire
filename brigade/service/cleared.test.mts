// Where each lead's History was cleared (docs/spec/brigade-panel/04-claims.md, C184).

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { openCleared } from './cleared.ts'

const mark = (id: number) => ({ id, at: id * 1000, kept: ['1 1000'] })

function opened(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'gbc-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const failed: string[] = []
  return { folder, failed, open: () => openCleared({ folder, failed: what => void failed.push(what) }) }
}

// Holds brigade-panel C184.
test('C184: a mark is kept for its lead alone and by the next service, and goes when History is shown again', t => {
  const { open } = opened(t)
  open().set('a', mark(3))
  open().set('b', mark(5))
  assert.deepEqual([open().of('a')?.id, open().of('b')?.id, open().of('c')], [3, 5, undefined])
  open().set('a', undefined)
  assert.deepEqual([open().of('a'), open().of('b')?.id], [undefined, 5])
})

// Holds brigade-panel C184.
test('C184: a file that cannot be read clears nothing, and one that cannot be written says so', t => {
  const { folder, failed, open } = opened(t)
  const file = join(folder, 'cleared.json')
  for (const text of ['{', '{"kind":"cleared","v":1,"marks":[{"lead":"a"}]}']) {
    writeFileSync(file, text)
    assert.equal(open().of('a'), undefined)
  }
  assert.equal(open().set('a', mark(3)), true)
  rmSync(file)
  mkdirSync(file)
  assert.equal(open().set('a', mark(3)), false)
  assert.deepEqual(failed, ['cleared history'])
})

// Holds brigade-panel C184.
test('C184: a clear that cannot be written leaves every lead\'s mark as it was', t => {
  const { folder, failed, open } = opened(t)
  open().set('a', mark(3))
  // The new marks are written here first, and never over the old ones.
  mkdirSync(join(folder, 'cleared.json.new'))
  assert.equal(open().set('b', mark(5)), false)
  assert.deepEqual([open().of('a')?.id, open().of('b'), failed], [3, undefined, ['cleared history']])
})

// Holds brigade-panel C184.
test('C184: the marks of the 50 leads cleared last are kept', t => {
  const cleared = opened(t).open()
  for (let n = 0; n <= 50; n++) cleared.set(`lead-${n}`, mark(n))
  assert.deepEqual([cleared.of('lead-0'), cleared.of('lead-1')?.id, cleared.of('lead-50')?.id], [undefined, 1, 50])
})
