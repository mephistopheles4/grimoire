// Tests of rule 7 of scripts/check.mjs: the SkillSpector baselines agree. The
// first two start the script; the rest call the rule, scripts/lib/baselines.mjs,
// on a copy of the baselines. The fixture they share is in check-fixture.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, appendFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './helpers.mjs';
import { baselineName, tree, baselineTree, rootBaselineIn, skillBaselineIn, assertPasses, assertFails, baselinesPass, baselinesFail } from './check-fixture.mjs';

// Rule 7: the two SkillSpector baselines agree.
//
// The baselines are the argument for every finding this repository has decided
// is wrong, and the workflow fails on anything they do not cover. So the
// failure worth testing is not a scan — it is a suppression that stopped
// meaning what it says: a reason reworded in one file, a rule added to one and
// not the other, a fingerprint creeping in, or a shape the hand-written reader
// would have to guess at.
//
// No scan runs here. The scanner is a Python tool that installs on a runner,
// and this repository has no install step.

test('the two baselines as shipped agree', () => {
  assertPasses(tree());
});

test('the script runs the rule: a broken baseline ends it with exit code 1, each problem named', () => {
  const dir = tree();
  appendFileSync(rootBaselineIn(dir), '\nseverity_floor: HIGH\n');
  appendFileSync(skillBaselineIn(dir), '  - rule_id: "ZZ1"\n    reason: "Not argued anywhere else."\n');
  const r = assertFails(dir, /^  - \.skillspector-baseline\.yaml:\d+: unknown key "severity_floor"$/m);
  assert.match(r.stderr, /^  - skills\/eagle-eye\/\.skillspector-baseline\.yaml:\d+: ZZ1 is suppressed here and not at the repository root/m);
});

test('a reason reworded in one baseline and not the other fails', () => {
  // This is the drift the rule exists for. Both files still suppress AR2, and
  // a reader comparing them now gets two different arguments for it.
  const dir = baselineTree();
  const skill = readFileSync(skillBaselineIn(dir), 'utf8');
  writeFileSync(skillBaselineIn(dir), skill.replace(/reason: "False positive\./, 'reason: "Accepted.'));
  baselinesFail(dir, /gives a different reason here/);
});

test('a rule suppressed in the skill and not at the root fails', () => {
  const dir = baselineTree();
  appendFileSync(skillBaselineIn(dir), '  - rule_id: "ZZ1"\n    reason: "Not argued anywhere else."\n');
  baselinesFail(dir, /ZZ1 is suppressed here and not at the repository root/);
});

test('a rule suppressed at the root and not in the skill passes', () => {
  // The root covers the whole tree and the skill covers one directory, so the
  // root is a superset by design. Only the overlap has to match.
  const dir = baselineTree();
  appendFileSync(rootBaselineIn(dir), '  - rule_id: "ZZ1"\n    reason: "Fires outside the skill only."\n');
  baselinesPass(dir);
});

test('a missing baseline at the repository root fails', () => {
  const dir = baselineTree();
  rmSync(rootBaselineIn(dir));
  baselinesFail(dir, /missing from the repository root/);
});

test('a tree with no baseline under any skill fails', () => {
  // A reader who scans a skill rather than the repository finds no baseline
  // and no reasons, which is the state this file exists to end.
  //
  // The rule is tree-level rather than per skill, and that is a limit rather
  // than an oversight: only the scanner knows which directory a finding lands
  // in, so nothing here can say which skills need a baseline of their own. It
  // catches the practice being abandoned wholesale, and the agreement rules
  // below cover every baseline that does ship. Every skill in the copy carries
  // one today, the test fixture included, so this test removes them all.
  const dir = baselineTree();
  for (const skill of readdirSync(join(dir, 'skills'))) {
    const p = join(dir, 'skills', skill, baselineName);
    if (existsSync(p)) rmSync(p);
  }
  baselinesFail(dir, /a reader who scans the skill/);
  // A second plugin's baseline is no skill's of the root plugin.
  const other = join(dir, 'plugins', 'other', 'skills', 'other');
  mkdirSync(other, { recursive: true });
  cpSync(rootBaselineIn(dir), join(other, baselineName));
  baselinesFail(dir, /a reader who scans the skill/);
});

test('one skill keeping its baseline is not enough to excuse the other', () => {
  // Stated as the limit it is: with eagle-eye's baseline still there, removing
  // groundtrack's passes here. It fails in the SkillSpector workflow instead,
  // which scans groundtrack with groundtrack's own file and names the findings
  // it no longer suppresses. Only the scanner's report knows that, and the
  // report lives on the runner rather than here.
  const dir = baselineTree();
  rmSync(join(dir, 'skills', 'groundtrack', baselineName));
  baselinesPass(dir);
});

test('a fingerprint suppression fails, because it expires without saying so', () => {
  const dir = baselineTree();
  writeFileSync(
    rootBaselineIn(dir),
    'version: 2\nfingerprints: [one]\n\nrules:\n  - rule_id: "AR2"\n    reason: "x"\n',
  );
  baselinesFail(dir, /fingerprints is/);
});

test('a baseline with no version fails rather than being read as version 2', () => {
  const dir = baselineTree();
  writeFileSync(rootBaselineIn(dir), 'fingerprints: []\n\nrules:\n  - rule_id: "AR2"\n    reason: "x"\n');
  baselinesFail(dir, /version is absent/);
});

test('a rule with no reason fails, because a suppression nobody can audit is noise', () => {
  const dir = baselineTree();
  writeFileSync(rootBaselineIn(dir), 'version: 2\nfingerprints: []\n\nrules:\n  - rule_id: "AR2"\n');
  baselinesFail(dir, /has no reason/);
});
