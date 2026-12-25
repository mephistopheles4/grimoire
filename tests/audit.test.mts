// The edge audit, at the seam an agent uses: the command line, and what the
// service on the other end of it sees.
//
// **This suite never reaches the network.** Every run that could send points
// the endpoint at a fake bound to 127.0.0.1 in this process, and the key the
// developer may have set is cleared from every child's environment unless a
// test hands it a fake one. The fake counts requests, so "sends nothing" is a
// number here rather than a hope.
//
// Nothing here commits a fixture. The boxes are the two kept decision records
// and the example the skill ships, read in place. The tests compare their
// bytes before and after, because the audit must never write a box.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort } from '../brigade/service/free-port.mts';
import { audit, renderer, root, run, runAsync } from './helpers.mts';
import type { RunResult } from './helpers.mts';

const work = mkdtempSync(join(tmpdir(), 'grimoire-audit-'));
after(() => rmSync(work, { recursive: true, force: true }));

const decisions = join(root, 'docs', 'decisions', 'publish-eagle-eye.box.json');
const portable = join(root, 'docs', 'decisions', 'portable-skill.box.json');

// A value nobody would type by accident, so finding it in any output is proof
// of a leak and not a coincidence.
const KEY = 'fake-key-3b7e91d0-never-print-me';
// The shape of an OpenRouter key: its prefix, then 64 hex characters.
const OR_KEY = `sk-or-v1-${'5eed'.repeat(16)}`;

// Every child starts with no key and no endpoint. A key in the developer's
// shell must never reach a test that did not ask for one.
function runAudit(args: string[]|undefined, env = {}) {
  return runAsync(audit, args, {
    env: {
      TYPESAFE_API_KEY: null,
      OPENROUTER_API_KEY: null,
      EAGLE_EYE_AUDIT_ENDPOINT: null,
      EAGLE_EYE_AUDIT_PROVIDER: null,
      ...env,
    },
  });
}

/** What a stand-in service answers its n-th request, whose body it has read. */
type Reply = (body: any, n: number) => { status?: number; body: unknown };

/**
 * A loopback stand-in for the service. `reply(body, n)` returns what the n-th
 * request gets: `{ status, body }`, where a string body is sent as it stands.
 * The default answers every question it was asked with a flat 0.2.
 */
async function fake(reply: Reply = body => ({ body: { model: 'fake', answers: flat(body, 0.2) } })) {
  const seen: any[] = [];
  const server = createServer((req, res) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', d => (data += d));
    req.on('end', () => {
      const body = JSON.parse(data);
      seen.push({ body, auth: req.headers.authorization });
      const r = reply(body, seen.length);
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
      res.end(typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/v1/systemone`,
    seen,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

function flat(body: any, p: number) {
  return Object.fromEntries(Object.keys(body.questions).map(q => [q, { type: 'noul', noul: p }]));
}

function assertNoKey(r: RunResult) {
  for (const k of [KEY, OR_KEY]) {
    assert.ok(!r.stdout.includes(k), 'a key reached standard output');
    assert.ok(!r.stderr.includes(k), 'a key reached standard error');
  }
}

test('with no key it sends nothing, exits 3, and names the variable it looked for', async () => {
  const svc = await fake();
  try {
    const r = await runAudit([decisions], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url });
    assert.equal(r.code, 3, r.stderr);
    assert.equal(svc.seen.length, 0);
    // The absent-key message names both variables the audit reads.
    assert.match(r.stderr, /TYPESAFE_API_KEY/);
    assert.match(r.stderr, /OPENROUTER_API_KEY/);
    // Standard output stays empty, so nothing on it reads as a ranking.
    assert.equal(r.stdout, '');
  } finally {
    await svc.close();
  }
});

// ---- the OpenRouter route (#117) ----

test('with only an OpenRouter key, the run sends OpenRouter\'s request shape, pinned to one upstream, and ranks', async () => {
  const svc = await fake(body => ({ body: { model: 'typesafe/jev-1.13-20260917', answers: flat(body, 0.2), usage: { cost: 0.00002 } } }));
  try {
    const r = await runAudit([portable], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, OPENROUTER_API_KEY: OR_KEY });
    assert.equal(r.code, 0, r.stderr);
    assertNoKey(r);
    assert.equal(svc.seen.length, 1);
    const [s] = svc.seen;
    assert.equal(s.auth, `Bearer ${OR_KEY}`);
    assert.equal(s.body.model, '~typesafe/jev-latest');
    assert.deepEqual(s.body.provider, { only: ['typesafe'], allow_fallbacks: false });
    assert.equal(Object.keys(s.body.questions).length, 8);
    // The provider's own model string, not rewritten, and no cost.
    assert.match(r.stdout, /^Scored by typesafe\/jev-1\.13-20260917\.$/m);
    assert.match(r.stderr, /^Sent 1 request to OpenRouter, charged to your key\. Answered by typesafe\/jev-1\.13-20260917\.$/m);
    assert.doesNotMatch(r.stdout + r.stderr, /0\.00002|cost/);
  } finally {
    await svc.close();
  }
});

test('with both keys set, TypeSafe is used and OpenRouter\'s key is never sent', async () => {
  const svc = await fake();
  try {
    const r = await runAudit([portable], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY, OPENROUTER_API_KEY: OR_KEY });
    assert.equal(r.code, 0, r.stderr);
    assertNoKey(r);
    assert.equal(svc.seen.length, 1);
    assert.equal(svc.seen[0].auth, `Bearer ${KEY}`);
    assert.equal(svc.seen[0].body.model, 'jev-latest');
    assert.equal(svc.seen[0].body.provider, undefined);
    assert.match(r.stderr, /^Sent 1 request to TypeSafe/m);
  } finally {
    await svc.close();
  }
});

test('an OpenRouter key in TYPESAFE_API_KEY is refused with exit 3 before any request, in every mode', async () => {
  const svc = await fake();
  try {
    for (const env of [{ TYPESAFE_API_KEY: OR_KEY }, { TYPESAFE_API_KEY: OR_KEY, OPENROUTER_API_KEY: OR_KEY }]) {
      const e = { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, ...env };
      for (const args of [[portable], [portable, '--dry-run']]) {
        const r = await runAudit(args, e);
        assert.equal(r.code, 3, `${args.join(' ')}: ${r.stderr}`);
        assert.match(r.stderr, /TYPESAFE_API_KEY holds an OpenRouter key/);
        assert.match(r.stderr, /OPENROUTER_API_KEY/);
        assert.match(r.stderr, /Nothing was sent/);
        assert.equal(r.stdout, '');
        assertNoKey(r);
      }
      // The probe says no, so the skill never offers a run that would be refused.
      const probe = await runAudit(['--probe'], e);
      assert.equal(probe.stdout.trim(), 'no');
      assertNoKey(probe);
    }
    assert.equal(svc.seen.length, 0);
  } finally {
    await svc.close();
  }
});

test('--dry-run and --provider name the provider a run would use', async () => {
  const svc = await fake();
  try {
    const env = { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, OPENROUTER_API_KEY: OR_KEY };
    const dry = await runAudit([decisions, '--dry-run'], env);
    assert.equal(dry.code, 0, dry.stderr);
    // Both companies the text reaches, named before the user says yes.
    assert.match(dry.stderr, /\b11 requests to OpenRouter\b/);
    assert.match(dry.stderr, /TypeSafe/);
    assert.equal(JSON.parse(dry.stdout).model, '~typesafe/jev-latest');
    assertNoKey(dry);

    const cases = [
      [{ OPENROUTER_API_KEY: OR_KEY }, 'OpenRouter'],
      [{ TYPESAFE_API_KEY: KEY, OPENROUTER_API_KEY: OR_KEY }, 'TypeSafe'],
      [{ TYPESAFE_API_KEY: OR_KEY }, 'none'],
      [{}, 'none'],
    ] satisfies [Record<string, string>, string][];
    for (const [keys, want] of cases) {
      const r = await runAudit(['--provider'], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, ...keys });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.stdout.trim(), want);
      assertNoKey(r);
    }
    // The probe keeps its contract: one word, yes or no.
    const probe = await runAudit(['--probe'], env);
    assert.equal(probe.stdout, 'yes\n');
    assert.equal(svc.seen.length, 0);
  } finally {
    await svc.close();
  }
});

test('--probe says yes or no, never the value, and opens no connection', async () => {
  const svc = await fake();
  try {
    const without = await runAudit(['--probe'], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url });
    assert.equal(without.code, 0, without.stderr);
    assert.equal(without.stdout.trim(), 'no');

    const withKey = await runAudit(['--probe'], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(withKey.code, 0, withKey.stderr);
    assert.equal(withKey.stdout.trim(), 'yes');
    assertNoKey(withKey);

    // A box path beside the flag changes nothing: the probe still reads no box
    // and still sends nothing.
    const beside = await runAudit([decisions, '--probe'], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(beside.stdout.trim(), 'yes');

    assert.equal(svc.seen.length, 0);
  } finally {
    await svc.close();
  }
});

test('an endpoint override that is not loopback is refused before the key is read', async () => {
  for (const url of ['https://example.com/v1/systemone', 'http://10.0.0.1/x', 'http://127.0.0.1.example.com/x', 'http://localhost:9/x', 'not a url']) {
    // No key is set. Were the key read first, this would exit 3 and say so.
    const r = await runAudit([decisions], { EAGLE_EYE_AUDIT_ENDPOINT: url });
    assert.equal(r.code, 5, `${url}: ${r.stderr}`);
    assert.match(r.stderr, /loopback/);
    assert.doesNotMatch(r.stderr, /TYPESAFE_API_KEY/);
  }
  // The probe reads the environment too, so it is refused the same way.
  const probe = await runAudit(['--probe'], { EAGLE_EYE_AUDIT_ENDPOINT: 'https://example.com/', TYPESAFE_API_KEY: KEY });
  assert.equal(probe.code, 5);
  assertNoKey(probe);
});

test('--dry-run prints one request body with the rich state, and sends nothing', async () => {
  const svc = await fake();
  try {
    const r = await runAudit([decisions, '--dry-run'], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(svc.seen.length, 0);
    assertNoKey(r);

    // The size, on standard error so standard output stays one parseable body.
    // The skill's offer repeats this line: a count and who pays, never a
    // price, because a price is the provider's to change. Five argued edges
    // and six controls.
    assert.match(r.stderr, /\b11 requests to TypeSafe\b/);
    assert.match(r.stderr, /\b5 argued edges and 6 controls\b/);
    assert.match(r.stderr, /about [\d,]+ input tokens/);
    assert.doesNotMatch(r.stderr, /[$€£]|\bUSD\b/);

    const body = JSON.parse(r.stdout);
    assert.equal(body.model, 'jev-latest');
    assert.equal(Object.keys(body.questions).length, 8);
    for (const q of Object.values<any>(body.questions)) assert.equal(q.type, 'noul');

    // The first argued edge in the decisions box: publishing in somebody
    // else's marketplace rules out promising answers on issues. Written out
    // from the file by hand, not recomputed the way the tool does it. The
    // source option carries no notes, so the state carries none for it.
    assert.match(body.state.box.problem, /^The skill works on one machine/);
    const { edge } = body.state;
    assert.equal(edge.why, 'The author does not own the tracker, so the author cannot promise an answer.');
    assert.match(edge.claim, /^conflict/);
    assert.deepEqual(edge.source, {
      option: 'Add the skill to a marketplace that somebody else owns. Publish no repo.',
      row: 'What the repo holds',
      question: 'Does the repo carry one skill, three skills, or a marketplace?',
      why: 'The later answer. Put the skill in an existing marketplace and publish no repo of your own.',
      src: 'assistant proposal, /eagle-eye session 2026-08-26',
    });
    assert.deepEqual(edge.target, {
      option: 'Issues welcome. The author reads pull requests case by case.',
      row: 'Support posture',
      question: 'What does the author promise a reader who has a problem?',
      why: 'A middle posture. Readers report problems, and the author keeps control of the text.',
      notes: ['A skill is prose. A patch to prose is harder to review than a patch to code.'],
      src: 'assistant proposal, /eagle-eye session 2026-08-26',
    });
  } finally {
    await svc.close();
  }
});

// Answers for the kept decisions box, keyed off what the request carries. A
// request whose `why` belongs to a sourced edge but whose target is not that
// edge's target is a shuffled control, and scores high on weakly connected.
// One argued edge is made to score inside the controls' range, and one just
// under it. Everything else scores low.
const INSIDE = 'Under this option the author publishes no repository, so there is no repository to serve Pages from.';
const UNDER = 'The host repo sets the version scheme.';
function decisionsReply() {
  const box = JSON.parse(readFileSync(decisions, 'utf8'));
  const labels = new Map(box.dims.flatMap((d: any) => d.opts.map((o: any) => [o.id, o.label])));
  const sourced = new Map();
  for (const entry of Object.values<any>(box.rel)) {
    for (const [target, , why, tier] of entry.rel ?? []) {
      if (tier === 'sourced') sourced.set(why, labels.get(target));
    }
  }
  return (body: any) => {
    const { why, target } = body.state.edge;
    let weak = 0.2;
    if (sourced.has(why) && sourced.get(why) !== target.option) weak = 0.6 + 0.1 * (why.length % 3);
    else if (why === INSIDE) weak = 0.65;
    else if (why === UNDER) weak = 0.55;
    const answers = flat(body, 0.1);
    answers['weakly connected'].noul = weak;
    return { body: { model: 'fake', answers, usage: { input_tokens: 1, output_tokens: 1 } } };
  };
}

const blocks = (stdout: string) => stdout.split(/\r?\n\r?\n/).filter((b: string) => /^(FLAG| {4}) {2}\S/.test(b));

test('the kept decisions box ranks, calibrates on six shuffled controls, and flags the edge inside their range', async () => {
  const svc = await fake(decisionsReply());
  const before = readFileSync(decisions);
  const sidecar = join(work, 'ranking.json');
  try {
    const r = await runAudit([decisions, '--json', sidecar], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 0, r.stderr);
    assertNoKey(r);

    // Five argued edges and six controls, one request each, each carrying the
    // key as a bearer token.
    assert.equal(svc.seen.length, 11);
    for (const s of svc.seen) assert.equal(s.auth, `Bearer ${KEY}`);

    // The run ends by saying how many it sent, where, and which version answered.
    assert.match(r.stderr, /^Sent 11 requests to TypeSafe\b.*\bfake\b/m);

    // The report names the one model that scored every edge and every control.
    assert.match(r.stdout, /^Scored by fake\.$/m);
    assert.match(r.stdout, /Calibrated: 6 shuffled controls score 0\.60 to 0\.80 on weakly connected/);
    assert.match(r.stdout, /The floor is 4 controls\./);

    const all = blocks(r.stdout);
    assert.equal(all.length, 5);
    const flagged = all.filter((b: string) => b.startsWith('FLAG'));
    assert.equal(flagged.length, 1);
    assert.equal(flagged[0], all[0], 'the flagged edge ranks first');
    assert.match(flagged[0], /What the repo holds: Somebody else's repo rules out What the README shows first: Live page/);
    assert.match(flagged[0], /weakly connected 0\.65/);
    assert.match(flagged[0], /top: weakly connected 0\.65/);
    assert.ok(flagged[0].includes(`why: ${INSIDE}`));
    // Just under the lowest control is ranked second and not flagged.
    assert.ok(all[1].startsWith('    ') && all[1].includes(UNDER));

    const json = JSON.parse(readFileSync(sidecar, 'utf8'));
    assert.equal(json.model, 'fake');
    assert.equal(json.calibrated, true);
    assert.equal(json.floor, 4);
    assert.equal(json.edges.length, 5);
    assert.equal(json.controls.length, 6);
    assert.deepEqual(
      json.edges.filter((e: any) => e.flagged).map((e: any) => `${e.source} ${e.kind} ${e.target}`),
      ['scope-guest conf proof-pages'],
    );

    assert.deepEqual(readFileSync(decisions), before, 'the box file changed');
  } finally {
    await svc.close();
  }
});

test('a box with no sourced edge gets an uncalibrated ranking, flags nothing, and says so in one line', async () => {
  const svc = await fake();
  try {
    const r = await runAudit([portable], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(svc.seen.length, 1);
    const lines = r.stdout.split(/\r?\n/).filter(l => l.startsWith('Uncalibrated:'));
    assert.equal(lines.length, 1);
    // The counts it reports: controls, sourced or measured edges, and the floor.
    assert.deepEqual(lines[0].match(/\d+/g), ['0', '0', '4']);
    const all = blocks(r.stdout);
    assert.equal(all.length, 1);
    assert.ok(all.every((b: string) => !b.startsWith('FLAG')));
  } finally {
    await svc.close();
  }
});

test('nothing is cached: a second run asks for every edge and every control again, and names the model that answered it', async () => {
  // A cache served one model's answers after the alias had moved on (#106).
  // Every run now asks the service for every edge and every control anew, so
  // a run after the alias moves is scored by the new model alone (#104).
  let model = 'jev-1.13.0';
  const reply = decisionsReply();
  const svc = await fake(body => {
    const r = reply(body);
    r.body.model = model;
    return r;
  });
  try {
    const env = { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY };
    const first = await runAudit([decisions], env);
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /^Scored by jev-1\.13\.0\.$/m);
    model = 'jev-1.14.0';
    const second = await runAudit([decisions], env);
    assert.equal(second.code, 0, second.stderr);
    assert.equal(svc.seen.length, 22, 'the second run was answered from somewhere other than the service');
    assert.match(second.stdout, /^Scored by jev-1\.14\.0\.$/m);
    assert.doesNotMatch(second.stdout, /jev-1\.13\.0/);
    assert.equal(second.stdout.replace('jev-1.14.0', 'jev-1.13.0'), first.stdout);
    assert.match(second.stderr, /^Sent 11 requests to TypeSafe, charged to your key\. Answered by jev-1\.14\.0\.$/m);
  } finally {
    await svc.close();
  }
});

test('answers from two models in one run are refused with exit 4, and nothing more is sent', async () => {
  // The alias moved mid-run. Ranking would compare one model's edges with
  // another model's controls, so the run stops at the first answer that
  // disagrees. Every later request would be charged for nothing.
  const moved = await fake((body, n) => ({ body: { model: n <= 3 ? 'jev-1.13.0' : 'jev-1.14.0', answers: flat(body, 0.2) } }));
  const sidecar = join(work, 'moved.json');
  try {
    const r = await runAudit([decisions, '--json', sidecar], { EAGLE_EYE_AUDIT_ENDPOINT: moved.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 4, r.stderr);
    assert.equal(r.stdout, '', 'a ranking was printed');
    assert.throws(() => readFileSync(sidecar), 'a ranking was written');
    assert.equal(moved.seen.length, 4);
    assert.match(r.stderr, /^Refused: .*jev-1\.13\.0.*jev-1\.14\.0.*no ranking is printed\.$/m);
    assert.match(r.stderr, /^Sent 4 requests to TypeSafe, charged to your key\. Answered by jev-1\.13\.0 and jev-1\.14\.0\.$/m);
    assertNoKey(r);
  } finally {
    await moved.close();
  }
});

test('an answer that names no model is refused, because the report could not say what scored it', async () => {
  for (const model of [undefined, '', '   ', 42]) {
    const svc = await fake(body => ({ body: { model, answers: flat(body, 0.2) } }));
    try {
      const r = await runAudit([portable], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
      assert.equal(r.code, 4, `${model}: ${r.stderr}`);
      assert.match(r.stderr, /names no model/);
      assert.equal(r.stdout, '');
      assert.match(r.stderr, /^Sent 1 request to TypeSafe, charged to your key\.$/m);
    } finally {
      await svc.close();
    }
  }
});

// ---- --sel: one configuration ----
//
// A configuration of the kept decisions box that does not hold, for three
// edges: two argued conflicts and one sourced requirement. The first argued
// edge is the one the full run flags.
const FAILING = 'eagle-eye: scope-guest, sup-archive, rel-main';
const SOURCED_UNMET = 'Branch protection blocks a merge on a required check, and only CI supplies one.';

// The edges the renderer names for a code, read off its own --sel lines, as
// `<why> [<tier>]`. The audit must treat exactly these as active.
function rendererActive(code: string) {
  const r = run(renderer, [decisions, '--sel', code]);
  assert.equal(r.code, 0, r.stderr);
  return r.stdout
    .split(/\r?\n/)
    .filter(l => /^ {2}(conflict|not met): /.test(l))
    .map(l => l.replace(/^.* — /, ''))
    .sort();
}

test('--sel scores only the configuration\'s argued edges, against the full run\'s controls, and flags them the same way', async () => {
  const svc = await fake(decisionsReply());
  const sidecar = join(work, 'sel.json');
  const fullSidecar = join(work, 'full.json');
  const before = readFileSync(decisions);
  try {
    const env = { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY };
    const r = await runAudit([decisions, '--sel', FAILING, '--json', sidecar], env);
    assert.equal(r.code, 0, r.stderr);
    assertNoKey(r);

    // Two argued edges and the same six controls a full run builds. The
    // sourced edge is never sent.
    assert.equal(svc.seen.length, 8);
    assert.match(r.stderr, /^Sent 8 requests to TypeSafe, charged to your key\./m);
    // A control reuses a sourced `why` with another target, so the test is the
    // pair: that `why` never goes out pointing at its own target.
    const own = (s: any) => s.body.state.edge.why === SOURCED_UNMET && s.body.state.edge.target.option === 'A GitHub Action checks every example box on push. Tags on top.';
    assert.equal(svc.seen.filter(own).length, 0, 'the sourced active edge was sent');
    assert.match(r.stdout, /Calibrated: 6 shuffled controls score 0\.60 to 0\.80 on weakly connected/);

    const all = blocks(r.stdout);
    assert.equal(all.length, 2);
    assert.ok(all[0].startsWith('FLAG') && all[0].includes(INSIDE));
    assert.ok(all[1].startsWith('    '));

    // The sourced edge is listed, with the reason it is not scored.
    assert.match(r.stdout, /not scored: sourced — recheck its src/);
    assert.ok(r.stdout.includes(SOURCED_UNMET));

    // The same edges the renderer names for the same code.
    const json = JSON.parse(readFileSync(sidecar, 'utf8'));
    assert.equal(json.sel, FAILING);
    assert.equal(json.holds, false);
    assert.equal(json.controls.length, 6);
    assert.deepEqual(json.edges.map((e: any) => `${e.why} [${e.tier}]`).sort(), rendererActive(FAILING));
    const unscored = json.edges.filter((e: any) => e.scored === false);
    assert.deepEqual(unscored.map((e: any) => `${e.source} ${e.kind} ${e.target}`), ['sec-platform req rel-ci']);
    assert.equal(unscored[0].scores, undefined);

    // Each scored edge carries the flag the full run gives it.
    const full = await runAudit([decisions, '--json', fullSidecar], env);
    assert.equal(full.code, 0, full.stderr);
    const fullJson = JSON.parse(readFileSync(fullSidecar, 'utf8'));
    const fullFlags = new Map(fullJson.edges.map((e: any) => [`${e.source} ${e.kind} ${e.target}`, e.flagged]));
    const scored = json.edges.filter((e: any) => e.scored !== false);
    assert.equal(scored.length, 2);
    for (const e of scored) assert.equal(e.flagged, fullFlags.get(`${e.source} ${e.kind} ${e.target}`), `${e.source} ${e.kind} ${e.target}`);
    assert.equal(json.threshold, fullJson.threshold);

    assert.deepEqual(readFileSync(decisions), before, 'the box file changed');
  } finally {
    await svc.close();
  }
});

test('--sel on a set that holds says so, sends nothing, and exits 0', async () => {
  const svc = await fake();
  const sidecar = join(work, 'holds.json');
  try {
    const r = await runAudit([decisions, '--sel', 'eagle-eye: none', '--json', sidecar], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(svc.seen.length, 0);
    assert.doesNotMatch(r.stderr, /Sent \d/);
    const json = JSON.parse(readFileSync(sidecar, 'utf8'));
    assert.equal(json.sel, 'eagle-eye: none');
    assert.equal(json.holds, true);
    assert.deepEqual(json.edges, []);
  } finally {
    await svc.close();
  }
});

test('--sel on a set that fails only on sourced edges lists them and sends nothing', async () => {
  const svc = await fake();
  try {
    const r = await runAudit([decisions, '--sel', 'eagle-eye: rel-main'], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(svc.seen.length, 0);
    assert.match(r.stdout, /not scored: sourced — recheck its src/);
    assert.ok(r.stdout.includes(SOURCED_UNMET));
  } finally {
    await svc.close();
  }
});

test('--sel --dry-run counts the configuration\'s requests and sends nothing', async () => {
  const svc = await fake();
  try {
    const r = await runAudit([decisions, '--sel', FAILING, '--dry-run'], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(svc.seen.length, 0);
    assert.match(r.stderr, /A real run sends 8 requests to TypeSafe: 2 argued edges and 6 controls\./);
    assert.match(r.stderr, /Nothing was sent\./);
    assert.equal(JSON.parse(r.stdout).state.edge.why, INSIDE);

    const holds = await runAudit([decisions, '--sel', 'eagle-eye: none', '--dry-run'], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url });
    assert.equal(holds.code, 0, holds.stderr);
    assert.match(holds.stdout, /The set holds/);
    assert.equal(svc.seen.length, 0);
  } finally {
    await svc.close();
  }
});

test('--sel scores an argued conflict whose mirror is sourced, which the renderer prints once', async () => {
  // The renderer prints a conflict drawn from both ends once. That is display.
  // Each direction is its own edge with its own evidence, so the audit scores
  // the argued one and lists the sourced one, whichever the renderer printed.
  const box = JSON.parse(readFileSync(decisions, 'utf8'));
  box.rel['proof-pages'].rel = [
    ...(box.rel['proof-pages'].rel ?? []),
    ['scope-guest', 'conf', 'Pages serves a repository the author owns.', 'sourced', 'GitHub Pages documentation'],
  ];
  const mirrored = join(work, 'mirrored.json');
  writeFileSync(mirrored, JSON.stringify(box));
  const svc = await fake(decisionsReply());
  const sidecar = join(work, 'mirrored-sel.json');
  try {
    const r = await runAudit([mirrored, '--sel', 'eagle-eye: scope-guest', '--json', sidecar], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 0, r.stderr);
    const json = JSON.parse(readFileSync(sidecar, 'utf8'));
    assert.deepEqual(
      json.edges.map((e: any) => `${e.source} ${e.kind} ${e.target} ${e.scored}`).sort(),
      ['proof-pages conf scope-guest false', 'scope-guest conf proof-pages true'],
    );
  } finally {
    await svc.close();
  }
});

test('--sel refuses an unknown id, a missing value, and a following flag with exit 2', async () => {
  const svc = await fake();
  try {
    const env = { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY };
    const unknown = await runAudit([decisions, '--sel', 'eagle-eye: no-such-option'], env);
    assert.equal(unknown.code, 2, unknown.stderr);
    assert.match(unknown.stderr, /unknown option "no-such-option"/);
    assert.doesNotMatch(unknown.stderr, /at Object|at Module/);
    // An id a plain object would find on its prototype is still unknown.
    const proto = await runAudit([decisions, '--sel', 'eagle-eye: constructor'], env);
    assert.equal(proto.code, 2, proto.stderr);
    // A second --sel is refused rather than read: the renderer and the audit
    // would otherwise each pick a different one of the two.
    const twice = [decisions, '--sel', 'eagle-eye: none', '--sel', FAILING];
    for (const args of [[decisions, '--sel'], [decisions, '--sel', '--json', join(work, 'x.json')], twice]) {
      const r = await runAudit(args, env);
      assert.equal(r.code, 2, `${args.join(' ')}: ${r.stderr}`);
      assert.match(r.stderr, /^usage:/);
    }
    assert.equal(svc.seen.length, 0);
  } finally {
    await svc.close();
  }
});

test('a response without answers is refused with a message, never guessed at', async () => {
  const svc = await fake(() => ({ body: { model: 'fake', usage: { input_tokens: 1, output_tokens: 1 } } }));
  try {
    const r = await runAudit([decisions], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 4);
    assert.match(r.stderr, /no answers field/);
    assert.equal(r.stdout, '');
    assert.equal(svc.seen.length, 1);
    // A refused run still says what it spent before it stopped.
    assert.match(r.stderr, /^Sent 1 request to TypeSafe, charged to your key\. Answered by fake\.$/m);
    assertNoKey(r);
  } finally {
    await svc.close();
  }
});

test('an answer that is not a Noul probability is refused', async () => {
  const svc = await fake(body => {
    const answers = flat(body, 0.2);
    answers.vague = { type: 'noul', noul: 1.7 };
    return { body: { model: 'fake', answers } };
  });
  try {
    const r = await runAudit([decisions], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 4);
    assert.match(r.stderr, /"vague"/);
  } finally {
    await svc.close();
  }
});

test('a first 5xx is retried once, and a second one fails', async () => {
  const once = await fake((body, n) => (n === 1 ? { status: 503, body: 'busy' } : { body: { model: 'fake', answers: flat(body, 0.2) } }));
  try {
    const r = await runAudit([portable], { EAGLE_EYE_AUDIT_ENDPOINT: once.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 0, r.stderr);
    // One edge, asked twice.
    assert.equal(once.seen.length, 2);
  } finally {
    await once.close();
  }

  const always = await fake(() => ({ status: 529, body: 'overloaded' }));
  try {
    const r = await runAudit([portable], { EAGLE_EYE_AUDIT_ENDPOINT: always.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 4);
    assert.match(r.stderr, /HTTP 529 twice/);
    assert.equal(always.seen.length, 2);
    // The service received both, so the closing line counts both.
    assert.match(r.stderr, /^Sent 2 requests to TypeSafe, charged to your key\.$/m);
    assertNoKey(r);
  } finally {
    await always.close();
  }
});

test('a 4xx is not retried', async () => {
  const svc = await fake(() => ({ status: 401, body: '{"error":"bad key"}' }));
  try {
    const r = await runAudit([portable], { EAGLE_EYE_AUDIT_ENDPOINT: svc.url, TYPESAFE_API_KEY: KEY });
    assert.equal(r.code, 4);
    assert.match(r.stderr, /HTTP 401\. The key was refused\./);
    assert.equal(svc.seen.length, 1);
    assertNoKey(r);
  } finally {
    await svc.close();
  }
});

test('an unreachable service is retried once, then fails', async () => {
  // Nothing listens on this port, and no other test file is given it.
  const url = `http://127.0.0.1:${await freePort()}/v1/systemone`;
  const r = await runAudit([portable], { EAGLE_EYE_AUDIT_ENDPOINT: url, TYPESAFE_API_KEY: KEY });
  assert.equal(r.code, 4);
  assert.match(r.stderr, /could not be reached twice \(ECONNREFUSED\)/);
  // Nothing reached the service, so nothing was charged and nothing is claimed.
  assert.doesNotMatch(r.stderr, /Sent \d/);
  assertNoKey(r);
});

// The skill prose says "the model provider". The one file that names the
// service is the one that calls it, and this holds that line. It is not a
// vocabulary denylist — docs/adr/0001 argues against those — but the other
// half of the paragraph that ADR gained with this tool: code that calls a
// service names it, and prose does not.
test('under skills/, only the audit script names a provider', () => {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (!/\.woff2$/.test(e.name) && /typesafe|openrouter|\bjev\b/i.test(readFileSync(p, 'utf8'))) hits.push(p);
    }
  };
  walk(join(root, 'skills'));
  assert.deepEqual(hits, [audit]);
});

// C11. Where the edge audit can send. The SkillSpector baseline covers every
// E1 finding in audit.mjs, so the scan does not hold which providers receive
// a box's text and the key. This does: every http(s) URL literal in the file
// names one of two hosts. A host assembled at run time from parts would pass;
// review holds that. The loopback-only endpoint override has its own tests.
// Every scheme counts, whatever follows it: slashes, backslashes, or nothing.
const urlsIn = (text: string) => [...text.matchAll(/(https?):[\\/]*([^\s\\/'"`)\]}>,;?#:]+)/gi)].map(m => ({ scheme: m[1].toLowerCase(), host: m[2].toLowerCase() }));
const hostsIn = (text: string) => [...new Set(urlsIn(text).map(u => u.host))].sort();

test('the edge audit names exactly two provider hosts in its source, over https', () => {
  const text = readFileSync(audit, 'utf8');
  assert.deepEqual(hostsIn(text), ['api.typesafe.ai', 'openrouter.ai']);
  // Plain http would send the key and the box text unencrypted.
  assert.deepEqual([...new Set(urlsIn(text).map(u => u.scheme))], ['https']);
  // The red cases: a third URL, one written with backslashes, and a plain
  // http one are each seen.
  assert.deepEqual(hostsIn(`${text}\nconst x = "https://example.invalid/v1";\n`), ['api.typesafe.ai', 'example.invalid', 'openrouter.ai']);
  assert.deepEqual(hostsIn(`${text}\nconst x = "https:\\\\example.invalid";\n`), ['api.typesafe.ai', 'example.invalid', 'openrouter.ai']);
  assert.ok(urlsIn(`${text}\nconst x = "http://api.typesafe.ai/";\n`).some(u => u.scheme === 'http'));
});

// ---- the local Clef route (eagle-eye C12, eagle-eye C13 and eagle-eye C14) ----
//
// Every Clef run here gets a home folder of its own, so the real
// ~/.pact/tools/clef.mjs is never reached. The fake clef.mjs records its
// arguments and prints what the test asks it to.

const PROVIDER_VAR = 'EAGLE_EYE_AUDIT_PROVIDER';

/** What a stand-in for the Clef tool prints and ends with, or that there is none. */
type ClefHome = { out?: string | string[]; err?: string; code?: number; script?: boolean };

// `out` is what each call prints; an array gives the n-th call its n-th entry,
// and the last entry to every call after it. Each call records its
// arguments, its working folder, and the names of the variables it got.
function clefHome({ out = '', err = '', code = 0, script = true }: ClefHome = {}) {
  const home = mkdtempSync(join(work, 'home-'));
  const tools = join(home, '.pact', 'tools');
  const log = join(home, 'clef-calls.log');
  const outs = Array.isArray(out) ? out : [out];
  if (script) {
    mkdirSync(tools, { recursive: true });
    writeFileSync(
      join(tools, 'clef.mjs'),
      [
        "import { appendFileSync, existsSync, readFileSync } from 'node:fs';",
        `const log = ${JSON.stringify(log)};`,
        `const outs = ${JSON.stringify(outs)};`,
        "const n = existsSync(log) ? readFileSync(log, 'utf8').split('\\n').filter(Boolean).length : 0;",
        'appendFileSync(log, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env: Object.keys(process.env) }) + "\\n");',
        'process.stdout.write(outs[Math.min(n, outs.length - 1)]);',
        `process.stderr.write(${JSON.stringify(err)});`,
        `process.exitCode = ${code};`,
        '',
      ].join('\n'),
    );
  }
  const records = () => {
    try {
      return readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
    } catch {
      return [];
    }
  };
  return { home, tools, records, calls: () => records().map(r => r.args) };
}

const bare = (body: any, p = 0.2) => Object.fromEntries(Object.keys(body.questions).map(q => [q, { noul: p }]));

// A loopback stand-in for the Clef supervisor. It answers with the bare map
// that Clef's contract documents, and records each request's path, headers
// and body.
async function clefFake(reply: Reply = body => ({ body: bare(body) })) {
  const seen: any[] = [];
  const server = createServer((req, res) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', d => (data += d));
    req.on('end', () => {
      const body = JSON.parse(data);
      seen.push({ body, url: req.url, headers: req.headers });
      const r = reply(body, seen.length);
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
      res.end(typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, port, seen, close: () => new Promise(resolve => server.close(resolve)) };
}

const ready = (url: string) => `${JSON.stringify({ url, state: 'ready' })}\n`;

function runClef(args: string[], home: string, env = {}) {
  return runAudit(args, { [PROVIDER_VAR]: 'clef', HOME: home, USERPROFILE: home, ...env });
}

test('C1 C5 C8: on the Clef route a run ensures Clef, sends to the URL it printed, and ranks', async () => {
  const svc = await clefFake();
  const { home, calls } = clefHome({ out: ready(svc.base) });
  const sidecar = join(home, 'ranking.json');
  try {
    const before = readFileSync(decisions);
    const r = await runClef([decisions, '--json', sidecar], home);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(svc.seen.length > 0);
    assert.ok(svc.seen.every(s => s.url === '/v1/systemone'));
    assert.deepEqual(calls(), [['ensure', '--wait', '60']]);
    assert.match(r.stdout, /Scored by clef-local\./);
    assert.match(r.stderr, /Sent \d+ requests? to Clef on this machine\. No key was charged\. Answered by clef-local\./);
    assert.equal(JSON.parse(readFileSync(sidecar, 'utf8')).model, 'clef-local');
    assert.deepEqual(readFileSync(decisions), before);
  } finally {
    await svc.close();
  }
});

test('C2: a Clef request carries no key, no Origin and no model, even with both keys set, and clef.mjs gets no key', async () => {
  const svc = await clefFake();
  // The endpoint override is not used on this route: this fake must see nothing.
  const decoy = await clefFake();
  const { home, records } = clefHome({ out: ready(svc.base) });
  try {
    // An OpenRouter key in TYPESAFE_API_KEY is not refused here: no key is read.
    const r = await runClef([portable], home, {
      TYPESAFE_API_KEY: OR_KEY,
      OPENROUTER_API_KEY: KEY,
      // On Windows a name in another case is the same variable.
      typesafe_api_key: KEY,
      EAGLE_EYE_AUDIT_ENDPOINT: `${decoy.base}/v1/systemone`,
    });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(decoy.seen.length, 0);
    assertNoKey(r);
    const [call] = records();
    for (const v of ['TYPESAFE_API_KEY', 'OPENROUTER_API_KEY', PROVIDER_VAR, 'EAGLE_EYE_AUDIT_ENDPOINT']) {
      assert.ok(!call.env.some((k: string) => k.toUpperCase() === v), `${v} reached clef.mjs`);
    }
    assert.ok(svc.seen.length > 0);
    for (const s of svc.seen) {
      assert.equal(s.headers.authorization, undefined);
      assert.equal(s.headers.origin, undefined);
      assert.equal(s.headers.host, `127.0.0.1:${svc.port}`);
      assert.equal(s.headers['content-type'], 'application/json');
      assert.deepEqual(Object.keys(s.body).sort(), ['questions', 'state']);
      assert.equal(Object.keys(s.body.questions).length, 8);
    }
  } finally {
    await svc.close();
    await decoy.close();
  }
});

test('C3: --probe and --provider name the Clef route and never run clef.mjs; an unknown value is no route', async () => {
  const { home, calls } = clefHome({ out: ready('http://127.0.0.1:9') });
  assert.equal((await runClef(['--probe'], home)).stdout, 'yes\n');
  assert.equal((await runClef(['--provider'], home)).stdout, 'Clef\n');
  // Case and spaces are ignored.
  assert.equal((await runClef(['--provider'], home, { [PROVIDER_VAR]: ' CLEF ' })).stdout, 'Clef\n');
  assert.deepEqual(calls(), []);

  const svc = await clefFake();
  try {
    // A key beside an unknown value is not used either: the person asked for
    // a route that does not exist, and a run that quietly paid would hide it.
    const odd = { [PROVIDER_VAR]: 'clef-full', TYPESAFE_API_KEY: KEY, EAGLE_EYE_AUDIT_ENDPOINT: `${svc.base}/v1/systemone` };
    assert.equal((await runClef(['--probe'], home, odd)).stdout, 'no\n');
    assert.equal((await runClef(['--provider'], home, odd)).stdout, 'none\n');
    for (const args of [[decisions], [decisions, '--dry-run']]) {
      const r = await runClef(args, home, odd);
      assert.equal(r.code, 3, r.stderr);
      assert.match(r.stderr, new RegExp(`${PROVIDER_VAR}=clef`));
      assert.match(r.stderr, /Nothing was sent/);
      assert.equal(r.stdout, '');
      assertNoKey(r);
    }
    assert.deepEqual(calls(), []);
    assert.equal(svc.seen.length, 0);
  } finally {
    await svc.close();
  }
});

test('C4: a Clef dry run counts its requests to the local address, runs no clef.mjs, and sends nothing', async () => {
  const svc = await clefFake();
  const { home, calls } = clefHome({ out: ready(svc.base) });
  try {
    const r = await runClef([decisions, '--dry-run'], home);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(Object.keys(JSON.parse(r.stdout)).sort(), ['questions', 'state']);
    assert.match(r.stderr, /\b\d+ requests\b.*127\.0\.0\.1/);
    assert.deepEqual(calls(), []);
    assert.equal(svc.seen.length, 0);
  } finally {
    await svc.close();
  }
});

test('C6: when Clef is not ready or ensure answers oddly, the run exits 3, sends nothing, and prints no output of ensure', async () => {
  const svc = await clefFake();
  const PRIVATE = 'C:/Users/someone/private/clef-folder';
  const cases: [ClefHome, RegExp][] = [
    [{ script: false }, /no Clef tool/],
    [{ out: `${JSON.stringify({ state: 'not-set-up', reason: 'missing' })}\n`, code: 3 }, /not-set-up[\s\S]*7 GB/],
    [{ out: `${JSON.stringify({ state: 'failed', reason: 'exit' })}\n`, code: 4 }, /failed/],
    [{ out: `${JSON.stringify({ url: svc.base, state: 'starting' })}\n` }, /still starting after 180 seconds/],
    [{ out: `REFUSED clef-home: ${PRIVATE}\nRESULT: refused clef-home\n`, err: `Error: ${PRIVATE}\n`, code: 2 }, /no answer/],
    [{ out: `${JSON.stringify({ state: PRIVATE })}\n` }, /no answer/],
    [{ out: ready(`http://10.0.0.1:${svc.port}`) }, /not a loopback/],
    [{ out: ready(`http://localhost:${svc.port}`) }, /not a loopback/],
    [{ out: ready(`${svc.base}/elsewhere`) }, /not a loopback/],
    [{ out: ready(`https://127.0.0.1:${svc.port}`) }, /not a loopback/],
    [{ out: ready(`http://127.0.0.1`) }, /not a loopback/],
    [{ out: `${JSON.stringify({ state: 'ready', url: [svc.base] })}\n` }, /not a loopback/],
  ];
  try {
    await Promise.all(cases.map(async ([opts, want]) => {
      const { home } = clefHome(opts);
      const r = await runClef([decisions], home);
      assert.equal(r.code, 3, `${JSON.stringify(opts)}: ${r.stderr}`);
      assert.match(r.stderr, want);
      assert.match(r.stderr, /Nothing was sent/);
      assert.ok(!r.stderr.includes(PRIVATE), 'the output of ensure reached the message');
      assert.ok(!r.stderr.includes(home), 'the home path reached the message');
      assert.equal(r.stdout, '');
    }));
    assert.equal(svc.seen.length, 0);
  } finally {
    await svc.close();
  }
});

test('C5: ensure runs from the caller\'s folder, again while Clef is starting, three times at most, and never stop', async () => {
  const [svcLate, svcNever] = await Promise.all([clefFake(), clefFake()]);
  const starting = `${JSON.stringify({ state: 'starting' })}\n`;
  try {
    // Only the last line of stdout is the answer.
    const late = clefHome({ out: [starting, starting, `clef: a log line\n${ready(svcLate.base)}`] });
    const never = clefHome({ out: starting });
    const [r, r2] = await Promise.all([
      runClef([decisions], late.home),
      runClef([decisions], never.home),
    ]);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(late.calls(), Array(3).fill(['ensure', '--wait', '60']));
    // From the audit's own working folder (runAsync uses the repository root),
    // so Clef's check on a Claude home folder inside it still judges the run.
    assert.ok(late.records().every(c => realpathSync(c.cwd) === realpathSync(root)), 'ensure ran outside the caller\'s folder');

    assert.equal(r2.code, 3, r2.stderr);
    assert.equal(never.calls().length, 3);
    assert.equal(svcNever.seen.length, 0);
  } finally {
    await Promise.all([svcLate.close(), svcNever.close()]);
  }
});

test('C10: a Clef dry run warns when a request holds more state than Clef takes, and only then', async () => {
  const { home } = clefHome();
  const big = join(home, 'big.box.json');
  const box = JSON.parse(readFileSync(decisions, 'utf8'));
  writeFileSync(big, JSON.stringify({ ...box, problem: 'a long problem statement. '.repeat(1300) }));
  const r = await runClef([big, '--dry-run'], home);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /largest request holds [\d,]+ characters\b.*\b30,000\b/);
  const small = await runClef([decisions, '--dry-run'], home);
  assert.doesNotMatch(small.stderr, /largest request/);
});

test('C7: a Clef answer that lacks a pattern, adds a key or leaves 0 to 1 is refused with exit 4', async () => {
  const bad = [
    (body: any) => Object.fromEntries(Object.entries(bare(body)).slice(1)),
    (body: any) => ({ ...bare(body), extra: { noul: 0.2 } }),
    (body: any) => Object.fromEntries(Object.keys(body.questions).map(q => [q, { noul: 0.2, confidence: 0.9 }])),
    (body: any) => bare(body, 1.5),
    (body: any) => Object.fromEntries(Object.keys(body.questions).map(q => [q, { score: 0.2 }])),
    (body: any) => ({ model: 'x', answers: bare(body) }),
    () => [],
  ];
  await Promise.all(bad.map(async make => {
    const svc = await clefFake(body => ({ body: make(body) }));
    const { home } = clefHome({ out: ready(svc.base) });
    try {
      const r = await runClef([decisions], home);
      assert.equal(r.code, 4, r.stderr);
      assert.match(r.stderr, /Refused:/);
      assert.equal(r.stdout, '');
    } finally {
      await svc.close();
    }
  }));
});

// ---- a proxy in the environment (eagle-eye C13) ----
//
// A plain-http endpoint is always a loopback one, on the Clef route and under
// the override. Its requests go only to that address, even when the
// environment names a proxy that Node's fetch would use for it. The control
// shows that this Node's fetch does use the proxy, so the test can fail.

// A stand-in proxy that records what reached it and refuses all of it. A
// CONNECT gets a 403, since a proxy that drops one makes some fetch retry.
async function proxyFake() {
  const seen: any[] = [];
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    req.resume();
    res.writeHead(403).end();
  });
  server.on('connect', (req, socket) => {
    seen.push(`CONNECT ${req.url}`);
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, seen, close: () => new Promise(resolve => server.close(resolve)) };
}

const proxied = (proxy: { url: string }) => ({
  NODE_USE_ENV_PROXY: '1',
  HTTP_PROXY: proxy.url,
  http_proxy: null,
  HTTPS_PROXY: null,
  https_proxy: null,
  NO_PROXY: null,
  no_proxy: null,
});

test('C13: with a proxy in the environment, loopback requests reach their address and never the proxy', async () => {
  const proxy = await proxyFake();
  const clef = await clefFake();
  const svc = await fake();
  const { home } = clefHome({ out: ready(clef.base) });
  try {
    // The control: this Node's fetch sends a loopback request to the proxy.
    const probe = join(work, 'fetch-probe.mjs');
    writeFileSync(probe, 'await fetch(process.argv[2], { method: "POST", body: "{}" }).catch(() => {});\n');
    await runAsync(probe, [`${clef.base}/v1/systemone`], { env: proxied(proxy) });
    assert.ok(proxy.seen.length > 0, 'fetch did not use the proxy, so this test shows nothing');
    assert.equal(clef.seen.length, 0);
    proxy.seen.length = 0;

    const local = await runClef([decisions], home, proxied(proxy));
    assert.equal(local.code, 0, local.stderr);
    assert.ok(clef.seen.length > 0);

    const keyed = await runAudit([decisions], { ...proxied(proxy), TYPESAFE_API_KEY: KEY, EAGLE_EYE_AUDIT_ENDPOINT: svc.url });
    assert.equal(keyed.code, 0, keyed.stderr);
    assert.ok(svc.seen.length > 0);
    assert.ok(svc.seen.every(s => s.auth === `Bearer ${KEY}`));

    assert.deepEqual(proxy.seen, []);
  } finally {
    await Promise.all([proxy.close(), clef.close(), svc.close()]);
  }
});
