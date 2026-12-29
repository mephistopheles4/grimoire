// The sign-ins that a browser keeps for the Incantation page (ADR 0101): what is on disk, and what ends one.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UNUSED_MS } from '../service/phone-store.ts';
import { MAX_PAGE_KEYS, openPageKeys as openKeys } from './page-keys.ts';
import { keptPortOf, keptPorts, PORT_FILES } from './page-port.ts';

const PAGE_KEYS_FILE = 'page-keys.json';
const PAGE_KEYS_BAD = 'page-keys.json.bad';
const openPageKeys = (folder: string, options?: Parameters<typeof openKeys>[2]) => openKeys(folder, PAGE_KEYS_FILE, options);

const work = mkdtempSync(join(tmpdir(), 'gpk-'));
after(() => rmSync(work, { recursive: true, force: true }));
const folder = () => mkdtempSync(join(work, 'state-'));
const PORT = 20001;

test('incantation C170: the file holds a hash, two times and the port, and the key opens the store that is read again', () => {
  const at = folder();
  const { key, id } = openPageKeys(at, { now: () => 5 }).make(PORT);
  assert.match(key, /^[A-Za-z0-9_-]{43}$/);
  const text = readFileSync(join(at, PAGE_KEYS_FILE), 'utf8');
  assert.deepEqual(JSON.parse(text), { port: PORT, keys: [{ hash: id, madeAt: 5, usedAt: 5 }] });
  assert.ok(!text.includes(key));
  const again = openPageKeys(at, { now: () => 6 });
  assert.equal(again.find(key), id);
  for (const wrong of ['', id, `${key}A`, 'A'.repeat(43)]) assert.equal(again.find(wrong), undefined);
});

test('incantation C171: a key ends after 90 days unused, and each use starts them again', () => {
  const at = folder();
  let now = 0;
  const keys = openPageKeys(at, { now: () => now });
  const { key, id } = keys.make(PORT);
  now = UNUSED_MS;
  assert.equal(keys.find(key), id);
  keys.used(id);
  now += UNUSED_MS;
  assert.ok(openPageKeys(at, { now: () => now }).any(), 'the use is on disk');
  now += 1;
  assert.deepEqual([keys.any(), keys.has(id), keys.find(key)], [false, false, undefined]);
});

test('incantation C171: a fifth key takes the place of the one unused longest', () => {
  let now = 0;
  const keys = openPageKeys(folder(), { now: () => ++now });
  const made = Array.from({ length: MAX_PAGE_KEYS }, () => keys.make(PORT));
  keys.used(made[0].id, true);
  const fifth = keys.make(PORT);
  assert.deepEqual([...made, fifth].map(({ id }) => keys.has(id)), [true, false, true, true, true]);
});

test('incantation C171: an end is of one key alone, and one that could not be saved says so and is saved later', () => {
  const dir = folder();
  const store = openPageKeys(dir);
  const [first, second] = [store.make(PORT), store.make(PORT)];
  assert.equal(store.end(first.id), true);
  assert.deepEqual([store.find(first.key), store.find(second.key)], [undefined, second.id]);
  // A folder in its place takes no file, on every system.
  const file = join(dir, PAGE_KEYS_FILE);
  rmSync(file);
  mkdirSync(join(file, 'in the way'), { recursive: true });
  assert.equal(store.clear(), false);
  assert.equal(store.any(), false, 'it has ended for this service');
  assert.equal(store.clear(), false, 'nor is the next try called done');
  rmSync(file, { recursive: true });
  store.settle();
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).keys, []);
  assert.equal(store.clear(), true);
});

test('incantation C171: a file that does not read is set aside, and a changed port ends every key', () => {
  for (const text of ['{', '[]', '{"port":20001,"keys":[{"hash":"x"}]}']) {
    const at = folder();
    writeFileSync(join(at, PAGE_KEYS_FILE), text);
    assert.equal(openPageKeys(at).any(), false);
    assert.equal(readFileSync(join(at, PAGE_KEYS_BAD), 'utf8'), text);
    assert.ok(!existsSync(join(at, PAGE_KEYS_FILE)));
  }
  const at = folder();
  const keys = openPageKeys(at);
  assert.equal(keys.endIfMoved(PORT + 1), false, 'with no key there is none to end');
  keys.make(PORT);
  assert.deepEqual([keys.endIfMoved(PORT), keys.any()], [false, true]);
  assert.deepEqual([keys.endIfMoved(PORT + 1), keys.any(), openPageKeys(at).any()], [true, false, false]);
});

test('incantation C171: a file that can be neither read nor set aside is written anew by a sign-out', () => {
  const at = folder();
  mkdirSync(join(at, PAGE_KEYS_BAD, 'in the way'), { recursive: true });
  writeFileSync(join(at, PAGE_KEYS_FILE), 'not JSON');
  assert.equal(openPageKeys(at).clear(), true);
  assert.deepEqual(JSON.parse(readFileSync(join(at, PAGE_KEYS_FILE), 'utf8')).keys, []);
});

// Holds incantation C172 and brigade-panel C106.
test('the three kept ports are never the same number, whichever is picked first', () => {
  const from = (...ports: number[]) => () => ports.shift()!;
  for (const first of PORT_FILES) for (const second of PORT_FILES.filter(name => name !== first)) {
    const at = folder();
    assert.equal(keptPortOf(at, first, from(PORT)), PORT);
    assert.equal(keptPortOf(at, second, from(PORT, PORT + 1)), PORT + 1, `${second} after ${first}`);
    assert.deepEqual(keptPorts(at).sort(), [PORT, PORT + 1]);
  }
});

// Holds incantation C172 and brigade-panel C106.
test('where two files hold one number, the first in the order keeps it and the other moves', () => {
  for (const [i, first] of PORT_FILES.entries()) for (const second of PORT_FILES.slice(i + 1)) {
    const at = folder();
    for (const name of [first, second]) writeFileSync(join(at, name), JSON.stringify({ port: PORT }));
    const none = () => assert.fail('it picks none');
    assert.equal(keptPortOf(at, first, none), PORT);
    assert.equal(keptPortOf(at, second, () => PORT + 1), PORT + 1);
    assert.deepEqual([keptPortOf(at, first, none), keptPortOf(at, second, none)], [PORT, PORT + 1], 'and both stay there');
  }
});
