// A card's quick action (issue 223), tested at its own seam: brigade/quick.ts
// holds the rules and the press, with no engine import.
// The engine-driven press, the prompt box and the toasts run in
// brigade/pane-panel.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { QuickAnswers } from '../brigade/quick.ts';
import type { GhPr } from '../brigade/roster.ts';

const { TITLE, quickAction } = await import('../brigade/quick.ts');

/** A card's fields that a test sets, of any value: the rules read a card as it was written. */
type CardFields = { [Name in 'status' | 'pr' | 'prs' | 'repo']?: unknown };
const card = (title: string, over: CardFields = {}) => ({ title, work: 'w', settings: 's', status: 'working', since: 0, ...over });
const gh = (n: number, over: Partial<GhPr> = {}): GhPr => ({ number: n, title: 't', state: 'open', additions: 1, deletions: 1, updatedAt: 1, repo: 'o/r', ...over });
const answers = (rows: GhPr[] = [], over: Partial<QuickAnswers> = {}): QuickAnswers => ({ base: new Map(rows.map(r => [r.number, r])), named: new Map(), pinned: 'o/r', ...over });
const NONE = answers();

test('claim 1: an idle card with a title that passes the rule gets Ask, and its line names the card', () => {
  const q = quickAction(card('alpha', { status: 'idle' }), NONE, new Map());
  assert.equal(q!.action, 'ask');
  assert.ok(q!.line.includes('"alpha"'), q!.line);
});

test('581 C7: a working card the poll moved to waiting or idle gets Ask too', () => {
  for (const move of ['waiting', 'idle'] as const) {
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
  assert.equal(q!.action, 'merge');
  assert.ok(q!.line.includes('#18') && q!.line.includes('o/r'), q!.line);
});

test('claim 3: a done or stopped card with no PR gets Clean up, and its line names the card', () => {
  for (const status of ['done', 'stopped']) {
    const q = quickAction(card('alpha', { status }), NONE, new Map());
    assert.equal(q!.action, 'cleanup');
    assert.ok(q!.line.includes('"alpha"'), q!.line);
    assert.notEqual(q!.line, quickAction(card('alpha', { status: 'idle' }), NONE, new Map())!.line, 'Clean up asks something other than Ask');
  }
});

test('claim 3: a done or stopped card whose PR gh answered merged or closed gets Clean up, and so does a done card with a repo field', () => {
  for (const state of ['merged', 'closed'] as const) {
    for (const status of ['done', 'stopped']) {
      assert.equal(quickAction(card('alpha', { status, pr: '18' }), answers([gh(18, { state })]), new Map())?.action, 'cleanup', `${status} ${state}`);
    }
    const named = answers([], { named: new Map([['x/y', new Map([[18, gh(18, { state, repo: 'x/y' })]])]]) });
    assert.equal(quickAction(card('alpha', { status: 'done', pr: '18', repo: 'x/y' }), named, new Map())?.action, 'cleanup', `named ${state}`);
  }
});

test('claim 4: no button on a working card, a draft PR, a stopped card with an open PR, a card with a repo field and an open PR, or a PR gh has not answered', () => {
  const none = (c: ReturnType<typeof card>, a = answers([gh(18)])) => assert.equal(quickAction(c, a, new Map()), undefined, JSON.stringify(c));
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

// Holds brigade-panel C55.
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

// Holds brigade-panel C55.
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
