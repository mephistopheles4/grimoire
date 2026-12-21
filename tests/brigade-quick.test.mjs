// A card's quick action (issue 223), tested at its own seam: brigade/quick.ts
// holds the rules and the press, with no engine import.
// The engine-driven press, the prompt box and the toasts run in
// brigade/set-roster.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { FILL_FAILED, SEND_FAILED, SEND_UNSAID, SENT, TITLE, pressInto, quickAction, quickDigest, quickPress, quickSurface } = await import('../brigade/quick.ts');
const { slug } = await import('../brigade/view.ts');

const card = (title, over = {}) => ({ title, work: 'w', settings: 's', status: 'working', since: 0, ...over });
const gh = (n, over = {}) => ({ number: n, title: 't', state: 'open', additions: 1, deletions: 1, updatedAt: 1, repo: 'o/r', ...over });
const answers = (rows = [], over = {}) => ({ base: new Map(rows.map(r => [r.number, r])), named: new Map(), pinned: 'o/r', ...over });
const NONE = answers();

test('claim 1: an idle card with a title that passes the rule gets Ask, and its line names the card', () => {
  const q = quickAction(card('alpha', { status: 'idle' }), NONE, new Map());
  assert.equal(q.action, 'ask');
  assert.ok(q.line.includes('"alpha"'), q.line);
});

test('581 C7: a working card the poll moved to waiting or idle gets Ask too', () => {
  for (const move of ['waiting', 'idle']) {
    assert.equal(quickAction(card('alpha'), NONE, new Map([['alpha', move]]))?.action, 'ask', move);
  }
});

test('581 C7: Ask shows on no working, done or stopped card, a move or not', () => {
  assert.equal(quickAction(card('alpha', { status: 'working' }), NONE, new Map()), undefined);
  // done and stopped cards ignore a move; with no PR they get Clean up, never Ask.
  for (const status of ['done', 'stopped']) {
    assert.equal(quickAction(card('alpha', { status }), NONE, new Map([['alpha', 'waiting']]))?.action, 'cleanup', status);
  }
});

test('claim 2: a done card with no repo field and an open PR gh answered gets Merge, with the number and repository from gh', () => {
  const q = quickAction(card('alpha', { status: 'done', pr: '18' }), answers([gh(18)]), new Map());
  assert.equal(q.action, 'merge');
  assert.ok(q.line.includes('#18') && q.line.includes('o/r'), q.line);
});

test('claim 3: a done or stopped card with no PR gets Clean up, and its line names the card', () => {
  for (const status of ['done', 'stopped']) {
    const q = quickAction(card('alpha', { status }), NONE, new Map());
    assert.equal(q.action, 'cleanup');
    assert.ok(q.line.includes('"alpha"'), q.line);
    assert.notEqual(q.line, quickAction(card('alpha', { status: 'idle' }), NONE, new Map()).line, 'Clean up asks something other than Ask');
  }
});

test('claim 3: a done or stopped card whose PR gh answered merged or closed gets Clean up, and so does a done card with a repo field', () => {
  for (const state of ['merged', 'closed']) {
    for (const status of ['done', 'stopped']) {
      assert.equal(quickAction(card('alpha', { status, pr: '18' }), answers([gh(18, { state })]), new Map())?.action, 'cleanup', `${status} ${state}`);
    }
    const named = answers([], { named: new Map([['x/y', new Map([[18, gh(18, { state, repo: 'x/y' })]])]]) });
    assert.equal(quickAction(card('alpha', { status: 'done', pr: '18', repo: 'x/y' }), named, new Map())?.action, 'cleanup', `named ${state}`);
  }
});

test('claim 4: no button on a working card, a draft PR, a stopped card with an open PR, a card with a repo field and an open PR, or a PR gh has not answered', () => {
  const none = (c, a = answers([gh(18)])) => assert.equal(quickAction(c, a, new Map()), undefined, JSON.stringify(c));
  none(card('alpha', { status: 'working' }));
  none(card('alpha', { status: 'working', pr: '18' }));
  none(card('alpha', { status: 'done', pr: '18' }), answers([gh(18, { state: 'draft' })]));
  none(card('alpha', { status: 'stopped', pr: '18' }));
  // The card names the pinned repository itself: only the `repo` field rule keeps Merge away.
  const named = answers([], { named: new Map([['o/r', new Map([[18, gh(18)]])]]) });
  none(card('alpha', { status: 'done', pr: '18', repo: 'o/r' }), named);
  none(card('alpha', { status: 'done', pr: '19' }));
  none(card('alpha', { status: 'done', pr: 'abc' }));
  none(card('alpha', { status: 'done', pr: '18' }), answers());
});

test('GRIM-415 C55: a done card with several pull requests gets Merge only when exactly one is not ended and every other is known merged or closed', () => {
  const two = card('a', { status: 'done', prs: [{ pr: '1' }, { pr: '2' }] });
  const merged1 = gh(1, { state: 'merged' });
  assert.equal(quickAction(two, answers([merged1, gh(2)]))?.line, 'Merge PR #2 in o/r.');
  // Two open: no Merge, and no Clean up either.
  assert.equal(quickAction(two, answers([gh(1), gh(2)])), undefined);
  // One the gh answer does not hold yet may be open, so no Merge.
  assert.equal(quickAction(two, answers([gh(2)])), undefined);
  // The open one names its own repository, and gh answered it open there: still no Merge.
  const inXY = answers([merged1], { named: new Map([['x/y', new Map([[2, gh(2, { repo: 'x/y' })]])]]) });
  assert.equal(quickAction(card('a', { status: 'done', prs: [{ pr: '1' }, { pr: '2', repo: 'x/y' }] }), inXY), undefined);
  // A pull request the check refused may be open: no Merge for the other.
  assert.equal(quickAction(card('a', { status: 'done', prs: [{ pr: 'abc' }, { pr: '2' }] }), answers([gh(2)])), undefined);
});

test('GRIM-415 C55: Clean up only when every pull request on the card is known merged or closed', () => {
  const two = card('a', { status: 'stopped', prs: [{ pr: '1' }, { pr: '2' }] });
  assert.equal(quickAction(two, answers([gh(1, { state: 'merged' }), gh(2, { state: 'closed' })]))?.action, 'cleanup');
  assert.equal(quickAction(two, answers([gh(1, { state: 'merged' })])), undefined);
  assert.equal(quickAction(two, answers([gh(1, { state: 'merged' }), gh(2)])), undefined);
  // A pull request the check refused is not known to be finished.
  assert.equal(quickAction(card('a', { status: 'stopped', prs: [{ pr: '1' }, { pr: 'abc' }] }), answers([gh(1, { state: 'merged' })])), undefined);
});

test('GRIM-285 F39: a title with spaces, letters outside ASCII or quote marks gets its button, quoted in the line', () => {
  for (const title of ['fix the login', 'Ünïcode café', 'O\'Brien\'s "home"', 'back\\slash']) {
    const quoted = JSON.stringify(title);
    const ask = quickAction(card(title, { status: 'idle' }), NONE, new Map());
    assert.equal(ask?.action, 'ask', title);
    assert.ok(ask.line.includes(quoted), title);
    assert.ok(quickAction(card(title, { status: 'stopped' }), NONE, new Map())?.line.includes(quoted), title);
  }
  assert.ok(quickAction(card('has space', { status: 'done', pr: '18' }), answers([gh(18)]), new Map())?.line.includes('#18'));
  // The pull request and quiet notes keep the bare-word rule.
  assert.equal(TITLE.test('has space'), false);
});

test('claim 5: a title outside the rule gets no button, on any row', () => {
  const hidden = ['tab\there', 'new\nline', 'zero​width', 'bidi‮flip', 'soft­hyphen', 'line sep', 'bom﻿'];
  for (const title of ['', '   ', 'a'.repeat(81), ...hidden]) {
    assert.equal(quickAction(card(title, { status: 'idle' }), NONE, new Map()), undefined, `ask ${JSON.stringify(title)}`);
    assert.equal(quickAction(card(title, { status: 'done' }), NONE, new Map()), undefined, `cleanup ${JSON.stringify(title)}`);
    assert.equal(quickAction(card(title, { status: 'done', pr: '18' }), answers([gh(18)]), new Map()), undefined, `merge ${JSON.stringify(title)}`);
  }
  assert.equal(quickAction(card('a'.repeat(80), { status: 'done' }), NONE, new Map())?.action, 'cleanup');
});

test('claim 5: a gh repository that fails REPO or the dot rule, or is not the pinned one, gets no Merge', () => {
  const c = card('alpha', { status: 'done', pr: '18' });
  for (const repo of ['no-slash', 'o/..', 'o/.', '-o/r', 'o/r r', 'o/r\nx']) {
    assert.equal(quickAction(c, answers([gh(18, { repo })], { pinned: repo }), new Map()), undefined, repo);
  }
  assert.equal(quickAction(c, answers([gh(18, { repo: 'other/r' })]), new Map()), undefined);
  assert.equal(quickAction(c, answers([gh(18)], { pinned: undefined }), new Map()), undefined);
});

test('claim 11: quickSurface is true for desktop alone', () => {
  assert.equal(quickSurface('desktop'), true);
  for (const surface of ['terminal', 'mobile', 'vscode', '', undefined, null, 'Desktop', 7]) assert.equal(quickSurface(surface), false, String(surface));
});

test('claim 7: quickPress returns undefined when the place, slug, action or digest no longer matches', () => {
  const cards = [card('alpha', { status: 'done', pr: '18' })];
  const a = answers([gh(18)]);
  const d = quickDigest('merge', 'alpha', 'Merge PR #18 in o/r.');
  assert.match(d, /^[0-9a-f]{16}$/);
  const press = (over = {}) => {
    const p = { cards, place: 0, slugged: 'alpha', action: 'merge', digest: d, answers: a, ...over };
    return quickPress(p.cards, p.place, p.slugged, p.action, p.digest, c => quickAction(c, p.answers, new Map()));
  };
  assert.equal(press(), 'Merge PR #18 in o/r.');
  assert.equal(press({ place: 1 }), undefined);
  assert.equal(press({ slugged: 'beta' }), undefined);
  assert.equal(press({ action: 'cleanup' }), undefined);
  assert.equal(press({ digest: '0'.repeat(16) }), undefined);
  assert.equal(press({ digest: undefined }), undefined);
  // The PR number changed since the draw.
  assert.equal(press({ cards: [card('alpha', { status: 'done', pr: '19' })], answers: answers([gh(19)]) }), undefined);
  // The card is no longer in a state that gets this action.
  assert.equal(press({ cards: [card('alpha', { status: 'working', pr: '18' })] }), undefined);
  assert.equal(press({ answers: answers([gh(18, { state: 'merged' })]) }), undefined);
});

test('claim 7: a rename from ab-c to abc keeps the slug, and the digest still refuses the press, even for Merge, whose line holds no title', () => {
  assert.equal(slug('ab-c'), slug('abc'));
  const actionOf = c => quickAction(c, answers([gh(18)]), new Map());
  const d = quickDigest('merge', 'ab-c', 'Merge PR #18 in o/r.');
  assert.equal(quickPress([card('ab-c', { status: 'done', pr: '18' })], 0, 'abc', 'merge', d, actionOf), 'Merge PR #18 in o/r.');
  assert.equal(quickPress([card('abc', { status: 'done', pr: '18' })], 0, 'abc', 'merge', d, actionOf), undefined);
});

// --- the press ---
//
// The engine's stand-in puts its own text in what `prompt.fill` answers, and only presses a key its surface drew, so
// these two cases are held here, on the press itself. The rest of it runs in brigade/set-roster.test.ts.

const SECRET = 'sk-SECRET-draft-0123456789';

/** One press, with what it asked, what it said and every field it read off the fill's answer. */
async function pressed(surface, { answer = { isFilled: true, text: SECRET } } = {}) {
  const seen = { asked: [], toasts: [], fields: [], printed: [] };
  const watched = new Proxy(answer, {
    get: (of, field) => (field !== 'then' && seen.fields.push(String(field)), of[field]),
    ownKeys: of => (seen.fields.push('every field'), Reflect.ownKeys(of)),
  });
  const kept = new Map(['log', 'info', 'warn', 'error', 'debug'].map(name => [name, console[name]]));
  for (const name of kept.keys()) console[name] = (...said) => seen.printed.push(said);
  try {
    const given = await pressInto({
      surface,
      line: async () => (seen.asked.push('line'), 'Merge PR #18 in o/r.'),
      read: async () => (seen.asked.push('read'), { text: '' }),
      fill: async what => (seen.asked.push(what), watched),
      toast: text => seen.toasts.push(text),
    });
    assert.equal(given, undefined, 'the press hands nothing back');
  } finally {
    for (const [name, own] of kept) console[name] = own;
  }
  return seen;
}

test('claim 11: a press that reports any surface but Desktop asks nothing, fills nothing and says nothing', async () => {
  for (const surface of ['terminal', 'mobile', 'vscode', undefined]) assert.deepEqual(await pressed(surface), { asked: [], toasts: [], fields: [], printed: [] }, String(surface));
});

test("claims 9 and 12: the press reads only isFilled off the fill's answer, which holds the owner's text, and says nothing of it", async () => {
  const good = await pressed('desktop');
  assert.deepEqual(good, { asked: ['line', 'read', { text: ' Merge PR #18 in o/r.', mode: 'append' }], toasts: [], fields: ['isFilled'], printed: [] });
  const failed = await pressed('desktop', { answer: { isFilled: 'yes', text: SECRET } });
  assert.deepEqual([failed.toasts, failed.fields, failed.printed], [[FILL_FAILED('Merge PR #18 in o/r.')], ['isFilled'], []]);
});

test('GRIM-566: with a send, a press sends the line and says so, and leaves the prompt box alone; one that fails gives the line to type', async () => {
  for (const [isSent, said] of [[true, SENT], [false, SEND_FAILED('What does "a" need from me?')], [undefined, SEND_UNSAID]]) {
    const [sent, toasts] = [[], []];
    const never = async () => assert.fail('the box is the owner\'s');
    await pressInto({ surface: 'desktop', line: async () => 'What does "a" need from me?', send: async line => (sent.push(line), isSent), read: never, fill: never, toast: text => toasts.push(text) });
    assert.deepEqual([sent, toasts], [['What does "a" need from me?'], [said]]);
  }
});
