// The worker that reads and checks a skill's page file: its limits, and what stays when one is reached (GRIM-851).

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { partsOf } from '../pages/page-parts.ts';
import { loadBrigadeDeps } from './deps.ts';
import { openPageFiles, PAGE_FILE_LIMITS } from './page-files.ts';
import { HANG_MS, until } from './wait.mts';
import { SKILL_PAGE_REFUSAL_NEXTS, SKILL_PAGE_REFUSALS } from './words.ts';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..', '..');
const deps = await loadBrigadeDeps();
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbpf-')));
after(() => rmSync(work, { recursive: true, force: true }));

/** Limits that no test here meets unless it sets its own: a busy machine is no answer. */
const WIDE = { fileMs: 10 * HANG_MS, startMs: 10 * HANG_MS };

function filesFor(t: TestContext, options: Partial<Parameters<typeof openPageFiles>[0]> = {}) {
  const files = openPageFiles({ depsDir: deps.dir, ...options, limits: { ...WIDE, ...options.limits } });
  t.after(() => files.close());
  return files;
}

function fileOf(name: string, text: string): string {
  const path = join(work, name);
  writeFileSync(path, text);
  return path;
}

const refusal = (code: keyof typeof SKILL_PAGE_REFUSALS) => ({ ok: false, error: SKILL_PAGE_REFUSALS[code], next: SKILL_PAGE_REFUSAL_NEXTS[code] });
const PAGE = '<!doctype html>\r\n<title>One</title><script>window.one = 1;</script><p>One</p>';

/** A worker that writes its start down, takes each file, and answers all but those whose title is `wait`. */
function standInWorker(name: string) {
  const starts = join(work, `${name}.starts`);
  const worker = fileOf(`${name}.mjs`, `
    import { appendFileSync } from 'node:fs';
    appendFileSync(${JSON.stringify(starts)}, process.pid + '\\n');
    process.on('disconnect', () => process.exit());
    process.on('message', request => process.send('begun', () => {
      const { title } = JSON.parse(request.input);
      if (title === 'wait') return;
      if (title === 'end') process.exit(1);
      process.send({ rest: JSON.stringify({ ok: true, title }), templateHtml: '', parts: { top: 0, scriptHashes: [], policies: [] } });
    }));
  `);
  return { worker, started: () => (existsSync(starts) ? readFileSync(starts, 'utf8').trim().split('\n').map(Number) : []) };
}

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

test('a page comes from the worker as its builder makes it, with the parts of its HTML', async t => {
  const files = filesFor(t);
  const inputs = [
    ['eagle-eye', 'skills/eagle-eye/lib/page.mjs', { sourcePath: join(ROOT, 'skills/eagle-eye/examples/eagle-eye-skill.box.json') }],
    ['groundtrack', 'skills/groundtrack/scripts/page.mjs', { sourcePath: join(ROOT, 'docs/examples/realtime-shadows.flightpath.json') }],
  ] as const;
  for (const [skill, builder, input] of inputs) {
    const { loadPageInput } = await import(pathToFileURL(join(ROOT, builder)).href);
    const made = await loadPageInput(input);
    assert.equal(made.ok, true, `${skill}: ${made.error}`);
    assert.deepEqual(await files.load(skill, input), { ...JSON.parse(JSON.stringify(made)), parts: partsOf(made.templateHtml, deps.html.parse) });
  }
  const page = await files.load('page', { sourcePath: fileOf('one.html', PAGE) });
  assert.ok(page.ok);
  assert.equal(page.templateHtml, PAGE.replace('\r\n', '\n'));
  assert.equal(page.parts.scriptHashes.length, 1);
});

test("a contract's answers are checked in the worker", async t => {
  const files = filesFor(t);
  const verdict = await files.checkAnswers({ draftData: {}, answersText: 'not an answer block' });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.error && verdict.next);
});

test('a file past a limit is refused with a next step, and the next file opens', async t => {
  const files = filesFor(t, { limits: { mostJson: 1000, mostPage: 5000 } });
  const big = fileOf('big.html', PAGE);
  truncateSync(big, 5001);
  assert.deepEqual(await files.load('page', { sourcePath: big }), refusal('fileTooLarge'));
  assert.deepEqual(await files.load('eagle-eye', { sourcePath: fileOf('big.json', JSON.stringify({ note: 'x'.repeat(1000) })) }), refusal('fileTooLarge'));
  assert.deepEqual(await files.load('eagle-eye', { data: { note: 'x'.repeat(1000) } }), refusal('fileTooLarge'));
  assert.deepEqual(await files.load('eagle-eye', { sourcePath: work }), refusal('notAFile'));
  assert.deepEqual(await files.load('page', { sourcePath: join(work, 'none.html') }), refusal('badFile'));
  assert.equal((await files.load('page', { sourcePath: fileOf('two.html', PAGE) })).ok, true);
});

test('a page that needs more memory than a worker has is refused, and the next file opens', async t => {
  const files = filesFor(t, { limits: { heapMb: 64 } });
  assert.deepEqual(await files.load('page', { sourcePath: fileOf('many.html', '<p>text</p>'.repeat(400_000)) }), refusal('fileOverLimits'));
  assert.equal((await files.load('page', { sourcePath: fileOf('three.html', PAGE) })).ok, true);
});

test('a worker past its deadline is ended, and the files beside it and after it open', async t => {
  const { worker, started } = standInWorker('deadline');
  const files = filesFor(t, { worker, limits: { fileMs: 200 } });
  const slow = files.load('page', { title: 'wait' });
  assert.equal((await files.load('page', { title: 'beside' })).ok, true);
  assert.deepEqual(await slow, refusal('fileOverLimits'));
  assert.equal((await files.load('page', { title: 'after' })).ok, true);
  await until(() => started().filter(isRunning).length === 1, 'the worker past its deadline is gone');
});

test('a worker that ends by itself is a refusal of its file alone', async t => {
  const { worker } = standInWorker('ends');
  const files = filesFor(t, { worker });
  assert.deepEqual(await files.load('page', { title: 'end' }), refusal('fileOverLimits'));
  assert.equal((await files.load('page', { title: 'after' })).ok, true);
});

test('one worker is kept for the next file, and closing ends it and the ones at work', async t => {
  const { worker, started } = standInWorker('kept');
  const files = filesFor(t, { worker });
  await files.load('page', { title: 'one' });
  await files.load('page', { title: 'two' });
  assert.equal(started().length, 1);
  const working = files.load('page', { title: 'wait' });
  await files.load('page', { title: 'beside' });
  assert.equal(started().length, 2);
  await files.close();
  assert.equal((await working).ok, false);
  await until(() => !started().some(isRunning), 'every worker is gone');
  assert.deepEqual(await files.load('page', { title: 'late' }), refusal('builderUnavailable'));
});

test('no more workers run at once than the limit says, and a file that waits gets the next free one', async t => {
  const { worker, started } = standInWorker('many');
  const files = filesFor(t, { worker, limits: { atOnce: 2 } });
  const titles = ['a', 'b', 'c', 'd', 'e'];
  const got = await Promise.all(titles.map(title => files.load('page', { title })));
  assert.deepEqual(got.map(one => one.ok && one.title), titles);
  assert.equal(started().length, 2);
});

test('the limits that a refusal names are the ones in effect', () => {
  assert.ok(SKILL_PAGE_REFUSALS.fileOverLimits.includes(`${PAGE_FILE_LIMITS.fileMs / 1000} seconds and ${PAGE_FILE_LIMITS.heapMb} MB`));
  assert.ok(SKILL_PAGE_REFUSALS.fileTooLarge.includes(`${PAGE_FILE_LIMITS.mostJson / 2 ** 20} MB for a box`));
  assert.ok(SKILL_PAGE_REFUSALS.fileTooLarge.includes(`${PAGE_FILE_LIMITS.mostPage / 2 ** 20} MB for a page`));
});
