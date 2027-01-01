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
import { HANG_MS, passing, until } from './wait.mts';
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

function fileOf(name: string, text: string | Buffer): string {
  const path = join(work, name);
  writeFileSync(path, text);
  return path;
}

const refusal = (code: keyof typeof SKILL_PAGE_REFUSALS) => ({ ok: false, error: SKILL_PAGE_REFUSALS[code], next: SKILL_PAGE_REFUSAL_NEXTS[code] });
const PAGE = '<!doctype html>\r\n<title>One</title><script>window.one = 1;</script><p>One</p>';

/** A worker that writes its start down and answers each file. One titled `wait` it only takes, one titled `silent` not even that, and `end` ends it. */
function standInWorker(name: string) {
  const starts = join(work, `${name}.starts`);
  const worker = fileOf(`${name}.mjs`, `
    import { appendFileSync } from 'node:fs';
    appendFileSync(${JSON.stringify(starts)}, process.pid + '\\n');
    process.on('disconnect', () => process.exit());
    process.on('message', request => {
      const { title, answersText } = JSON.parse(request.input);
      if (title === 'silent') return;
      process.send('begun', () => {
        if (title === 'wait') return;
        if (title === 'end' || answersText === 'end') process.exit(1);
        process.send({ rest: JSON.stringify({ ok: true, title }), templateHtml: '', parts: { top: 0, scriptHashes: [], policies: [] } });
      });
    });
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
    ['contract', 'skills/contract/scripts/page.mjs', { sourcePath: join(ROOT, 'skills/contract/examples/release-notes.interview.json') }],
  ] as const;
  for (const [skill, builder, input] of inputs) {
    const { loadPageInput } = await import(pathToFileURL(join(ROOT, builder)).href);
    const made = await loadPageInput(input);
    assert.equal(made.ok, true, `${skill}: ${made.error}`);
    const { templateHtml, ...rest } = made;
    const data = JSON.stringify(rest);
    assert.deepEqual(await files.load(skill, input), { ...JSON.parse(data), templateHtml, parts: partsOf(templateHtml, deps.html.parse), size: data.length + templateHtml.length });
  }
  const page = await files.load('page', { sourcePath: fileOf('one.html', PAGE) });
  assert.ok(page.ok);
  assert.equal(page.templateHtml, PAGE.replace('\r\n', '\n'));
  assert.equal(page.parts.scriptHashes.length, 1);
});

test('a self-contained page is read in its own encoding, and each of its line ends becomes one kind', async t => {
  const files = filesFor(t);
  const text = '<!doctype html>\r\n<p>Zoë</p>\r<p>二</p>\n';
  const little = Buffer.from(`\uFEFF${text}`, 'utf16le');
  const written = { 'utf-8': Buffer.from(text), 'utf-8 with a mark': Buffer.from(`\uFEFF${text}`), 'utf-16le': little, 'utf-16be': Buffer.from(little).swap16() };
  for (const [name, bytes] of Object.entries(written)) {
    const page = await files.load('page', { sourcePath: fileOf(`${name}.html`, bytes) });
    assert.ok(page.ok, name);
    assert.equal(page.templateHtml, '<!doctype html>\n<p>Zoë</p>\n<p>二</p>\n', name);
  }
});

test("a contract's answers are checked in the worker", async t => {
  const files = filesFor(t);
  const input = { draftData: {}, answersText: 'not an answer block' };
  const { loadPageInput, validateContractAnswers } = await import(pathToFileURL(join(ROOT, 'skills/contract/scripts/page.mjs')).href);
  const { ok, error, next } = await validateContractAnswers(input);
  assert.equal(ok, false);
  assert.deepEqual(await files.checkAnswers(input), { ok, error, next });

  const draftPath = join(ROOT, 'skills/contract/examples/release-notes.interview.json');
  const { extra } = await loadPageInput({ sourcePath: draftPath });
  const answers = [{ id: 'why', mark: 'Decided', fields: { text: 'So that a reader knows what changed.' } }];
  const good = { draftPath, answersText: JSON.stringify({ format: 1, draft: extra.draftHash, kinds: extra.kindsHash, answers, edits: [] }) };
  const taken = await validateContractAnswers(good);
  assert.equal(taken.ok, true, taken.error);
  assert.match(taken.summary, /So that a reader knows what changed\./);
  assert.deepEqual(await files.checkAnswers(good), { ok: true, summary: taken.summary });

  const ending = filesFor(t, { worker: standInWorker('answers').worker });
  assert.deepEqual(await ending.checkAnswers({ draftData: {}, answersText: 'end' }), refusal('answersUnchecked'));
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

test('a small file is refused when its page is past the limit or its data nests too deep, and a long refusal is cut', async t => {
  const box = join(ROOT, 'skills/eagle-eye/examples/eagle-eye-skill.box.json');
  assert.deepEqual(await filesFor(t, { limits: { mostPage: 5000 } }).load('eagle-eye', { sourcePath: box }), refusal('fileTooLarge'));

  const files = filesFor(t);
  const text = readFileSync(box, 'utf8').trim();
  const nested = (levels: number) => `${text.slice(0, -1)},"note":${'['.repeat(levels)}${']'.repeat(levels)}}`;
  assert.equal((await files.load('eagle-eye', { sourcePath: fileOf('nested.json', nested(900)) })).ok, true);
  assert.deepEqual(await files.load('eagle-eye', { sourcePath: fileOf('deep.json', nested(1100)) }), refusal('fileOverLimits'));

  const long = await files.load('eagle-eye', { data: { ...JSON.parse(text), tour: Array.from({ length: 3000 }, () => ({ region: 'none', now: 'x' })) } });
  assert.ok(!long.ok);
  assert.match(long.error, /\n… and more$/);
  assert.ok(long.error.length < 20_100, `${long.error.length} characters`);
});

test('a long summary is cut at a line, and a long title at its length', async t => {
  const box = JSON.parse(readFileSync(join(ROOT, 'skills/eagle-eye/examples/eagle-eye-skill.box.json'), 'utf8'));
  const [one, two] = box.dims.map((dim: { opts: { id: string; chosen?: boolean }[] }) => dim.opts.find(opt => opt.chosen)!.id);
  box.rel[one] = { ...box.rel[one], rel: Array.from({ length: 3000 }, () => [two, 'conf', 'The one rules the other out.', 'argued']) };
  box.title = 'a'.repeat(3000);
  const made = await filesFor(t).load('eagle-eye', { data: box });
  assert.ok(made.ok);
  assert.match(made.summary, /^ok: .*\n[^]*\n… and more$/);
  assert.ok(made.summary.length < 20_100, `${made.summary.length} characters`);
  assert.equal(made.title, `${'a'.repeat(500)}…`);
});

test('a page that needs more memory than a worker has is refused, and the next file opens', async t => {
  const files = filesFor(t, { limits: { heapMb: 64 } });
  assert.deepEqual(await files.load('page', { sourcePath: fileOf('many.html', '<p>text</p>'.repeat(400_000)) }), refusal('fileOverLimits'));
  assert.equal((await files.load('page', { sourcePath: fileOf('three.html', PAGE) })).ok, true);
});

test('a worker past its deadline is ended, and the files beside it and after it open', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { worker, started } = standInWorker('deadline');
  const files = filesFor(t, { worker, limits: { fileMs: PAGE_FILE_LIMITS.fileMs } });
  const slow = files.load('page', { title: 'wait' });
  assert.equal((await files.load('page', { title: 'beside' })).ok, true);
  assert.deepEqual(await passing(t.mock, slow, 'the file past its deadline is refused'), refusal('fileOverLimits'));
  assert.equal((await files.load('page', { title: 'after' })).ok, true);
  await until(() => started().filter(isRunning).length === 1, 'the worker past its deadline is gone');
  assert.deepEqual(await passing(t.mock, files.load('page', { title: 'silent' }), 'a worker that takes no file is given up', 100_000), refusal('builderUnavailable'));
});

test('a kept worker ends after its time, its time stops while it works, and one that ended meanwhile is replaced', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { worker, started } = standInWorker('idle');
  const files = filesFor(t, { worker });
  assert.equal((await files.load('page', { title: 'one' })).ok, true);
  t.mock.timers.tick(PAGE_FILE_LIMITS.idleMs - 1);
  const reused = files.load('page', { title: 'two' });
  t.mock.timers.tick(1);
  assert.equal((await reused).ok, true);
  assert.equal(started().length, 1);
  t.mock.timers.tick(PAGE_FILE_LIMITS.idleMs);
  await until(() => !started().some(isRunning), 'the kept worker ends');

  assert.equal((await files.load('page', { title: 'three' })).ok, true);
  process.kill(started()[1], 'SIGKILL');
  assert.equal((await files.load('page', { title: 'four' })).ok, true);
  assert.equal(started().length, 3);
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
