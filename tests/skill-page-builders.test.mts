// The three skills' page builders, called as the Brigade service calls them (GRIM-465).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPageInput as loadContract, validateContractAnswers } from '../skills/contract/scripts/page.mjs';
import { loadPageInput as loadEagleEye, renderStaticHtml as renderEagleStatic } from '../skills/eagle-eye/lib/page.mjs';
import { loadPageInput as loadGroundtrack, renderStaticHtml as renderGroundtrackStatic } from '../skills/groundtrack/scripts/page.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
const EXAMPLE_BOX = join(ROOT, 'skills', 'eagle-eye', 'examples', 'eagle-eye-skill.box.json');
const EXAMPLE_CONTRACT = join(ROOT, 'skills', 'contract', 'examples', 'release-notes.interview.json');
const EXAMPLE_FLIGHTPATH = join(ROOT, 'skills', 'groundtrack', 'examples', 'greet.flightpath.json');
const nowhere = join(tmpdir(), 'grimoire-no-such-folder');
/** What a skill's `loadPageInput` answers, as a test reads it. */
type Loaded = { ok: boolean; error?: any; next?: any; data?: any };

test('every builder keeps a refusal and a summary to its own lines, and stops at the first refused key', async () => {
  const name = 'one\ntwo\u2028three\u200b\u001b[1m';
  const box = JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8'));
  const flightpath = JSON.parse(readFileSync(EXAMPLE_FLIGHTPATH, 'utf8'));
  const draft = JSON.parse(readFileSync(EXAMPLE_CONTRACT, 'utf8'));
  const load = async (builder: (input: any) => Promise<any>, data: unknown): Promise<any> => builder({ data });
  const refusals = [
    await load(loadEagleEye, { ...box, tour: [{ region: name, now: 'x', [name]: 1 }] }),
    await load(loadEagleEye, `{"a": ${name}`),
    await load(loadGroundtrack, { ...flightpath, [name]: 1 }),
    await load(loadContract, { ...draft, [name]: 1 }),
  ];
  for (const { ok, error, next } of refusals) {
    assert.equal(ok, false);
    assert.ok(next);
    assert.ok(!/[\u2028\u200b\u001b]/.test(error), error);
    assert.ok(!error.split('\n').some((line: string) => line.startsWith('two')), error);
  }
  const titled = [
    await load(loadEagleEye, { ...box, title: name, problem: name }),
    await load(loadGroundtrack, { ...flightpath, title: name }),
    await load(loadContract, { ...draft, title: name }),
  ];
  for (const { ok, error, summary } of titled) if (ok) assert.ok(!/[\u2028\u200b\u001b]|\ntwo/.test(summary), summary);
    else assert.ok(!/[\u2028\u200b\u001b]|\ntwo/.test(error), error);
  assert.equal(titled[0].ok, true);

  const nested = '{"b":'.repeat(40) + '{"__proto__":{"c":{"__proto__":{}}}}' + '}'.repeat(40);
  for (const load of [loadEagleEye, loadGroundtrack, loadContract]) {
    const { ok, error } = (await load({ data: nested } as object)) as { ok: boolean; error: string };
    assert.equal(ok, false);
    const named = error.split('\n').filter(line => line.includes('__proto__'));
    assert.equal(named.length, 1, error);
    assert.ok(named[0].length < 500, named[0]);
  }
});

test('shared page.mjs builders validate, refuse bad/__proto__ inputs with NEXT:, and validateContractAnswers checks hashes and masks secrets', async () => {
  const eeBad: Loaded = await loadEagleEye({ sourcePath: join(nowhere, 'missing.box.json') });
  assert.equal(eeBad.ok, false);
  assert.ok(eeBad.next && eeBad.next.length > 0);

  const eeProto: Loaded = await loadEagleEye({ data: '{"title":"T","dims":[{"id":"d","name":"D","opts":[{"id":"o","name":"O"}]}],"rel":{},"presets":[],"__proto__":{}}' });
  assert.equal(eeProto.ok, false);
  assert.match(eeProto.error, /__proto__/);
  assert.ok(eeProto.next.length > 0);

  const gtBad = await loadGroundtrack({ data: '{"id":"g","title":"T","blurb":"B","env":{},"nodes":{},"graphs":[],"__proto__":{}}' });
  assert.equal(gtBad.ok, false);
  assert.match(gtBad.error!, /__proto__/);
  assert.ok(gtBad.next!.length > 0);

  const cBad = await loadContract({ sourcePath: join(nowhere, 'missing.interview.json') } satisfies { sourcePath: string } as object);
  assert.equal(cBad.ok, false);
  assert.ok(cBad.next!.length > 0);

  // Static groundtrack HTML must NEVER include hosted [data-send]
  const gtLoaded = await loadGroundtrack({ sourcePath: EXAMPLE_FLIGHTPATH });
  assert.equal(gtLoaded.ok, true);
  const gtHtml = renderGroundtrackStatic({ data: gtLoaded.data });
  assert.ok(!/<[a-z]+[^>]*\bdata-send\b/i.test(gtHtml), 'static groundtrack HTML must not emit [data-send] element');

  const eeLoaded: Loaded = await loadEagleEye({ sourcePath: EXAMPLE_BOX });
  assert.equal(eeLoaded.ok, true);
  const eeHtml = renderEagleStatic({ data: eeLoaded.data });
  assert.ok(eeHtml.includes('const BOX ='), 'static eagle-eye HTML preserves const BOX =');

  // validateContractAnswers checks draft hash and masks secret-shaped fields
  const cLoaded = await loadContract({ sourcePath: EXAMPLE_CONTRACT } satisfies { sourcePath: string } as object);
  assert.equal(cLoaded.ok, true);
  const badHash = validateContractAnswers({
    draftPath: EXAMPLE_CONTRACT,
    answersText: JSON.stringify({
      format: 1,
      draft: '0'.repeat(64),
      kinds: cLoaded.extra!.kindsHash,
      answers: [],
      edits: [],
    }),
  } satisfies { draftPath: string; answersText: string } as object);
  assert.equal(badHash.ok, false);
  assert.ok(badHash.next!.length > 0);

  const secretTok = `ghp_${'A1b2C3d4E5'.repeat(4)}`;
  const goodBlock = validateContractAnswers({
    draftPath: EXAMPLE_CONTRACT,
    answersText: JSON.stringify({
      format: 1,
      draft: cLoaded.extra!.draftHash,
      kinds: cLoaded.extra!.kindsHash,
      answers: [{ id: 'why', mark: 'Decided', fields: { text: `secret ${secretTok}` } }],
      edits: [],
    }),
  } satisfies { draftPath: string; answersText: string } as object);
  assert.equal(goodBlock.ok, true, goodBlock.error);
  assert.ok(!goodBlock.summary!.includes(secretTok), 'validateContractAnswers masks secret-shaped values');
});
