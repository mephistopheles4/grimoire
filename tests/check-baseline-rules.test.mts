// Tests of rule 7 of scripts/check.mjs: what a SkillSpector baseline may hold.
// They call the rule, scripts/lib/baselines.mts, on a copy of the baselines.
// The fixture they share is in check-fixture.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './helpers.mts';
import { baselineTree, rootBaselineIn, skillBaselineIn, fixtureBaselineIn, baselinesPass, baselinesFail, baselineBody } from './check-fixture.mts';

test('the same rule twice in one baseline fails', () => {
  const dir = baselineTree();
  writeFileSync(
    rootBaselineIn(dir),
    baselineBody([
      { id: 'AR2', reason: 'One argument.' },
      { id: 'AR2', reason: 'A second argument.' },
    ]),
  );
  baselinesFail(dir, /AR2 appears twice/);
});

test('an unknown top-level key is named, not ignored', () => {
  // The reader is hand-written and reads one shape. A key it does not know is
  // a key it cannot honour, and honouring nothing quietly is how a baseline
  // grows a field that does nothing.
  const dir = baselineTree();
  appendFileSync(rootBaselineIn(dir), '\nseverity_floor: HIGH\n');
  baselinesFail(dir, /unknown key "severity_floor"/);
});

test('an unknown field inside a rule entry is named', () => {
  const dir = baselineTree();
  writeFileSync(
    rootBaselineIn(dir),
    'version: 2\nfingerprints: []\n\nrules:\n  - rule_id: "AR2"\n    severity: "LOW"\n    reason: "x"\n',
  );
  baselinesFail(dir, /unknown field "severity"/);
});

test('a nested value the reader cannot follow fails rather than being skipped', () => {
  const dir = baselineTree();
  writeFileSync(
    rootBaselineIn(dir),
    'version: 2\nfingerprints: []\n\nrules:\n  - rule_id: "AR2"\n    reason:\n      - "x"\n',
  );
  baselinesFail(dir, /not a "key: value" field|not a rule entry/);
});

test('an empty rules block fails, because a baseline that suppresses nothing is not one', () => {
  const dir = baselineTree();
  writeFileSync(rootBaselineIn(dir), 'version: 2\nfingerprints: []\n\nrules:\n');
  baselinesFail(dir, /no rules/);
});

// eagle-eye's AR2 entry as shipped: a file and an exact message, because a skill
// entry may narrow a rule-wide root entry. The root's AR2 names neither.
const SKILL_AR2 = '  - rule_id: "AR2"\n    file: "SKILL.md"\n    message: "do not judge"\n';

// head-chef ships two AR2 entries of its own and incantation one, on other files and another
// message. A case that narrows the root's AR2 to eagle-eye's file or message
// would see them as broader, so it takes them out of its copy first: those
// cases are about eagle-eye's entry.
function dropOtherAr2(dir: string) {
  for (const [skill, held] of [['head-chef', ['AR2', 'AR2']], ['incantation', ['AR2']]] as const) {
    const path = join(dir, 'skills', skill, '.skillspector-baseline.yaml');
    const text = lf(path);
    const at = text.indexOf('  - rule_id: "AR2"\n');
    assert.ok(at > 0, `${path} holds no AR2 entry`);
    // The AR2 entries are the file's last: an entry after them would drop out of these cases unseen.
    assert.deepEqual([...text.slice(at).matchAll(/rule_id: "(\w+)"/g)].map(m => m[1]), held, `${path}: its AR2 entries are not the last`);
    writeFileSync(path, text.slice(0, at));
  }
}
const ROOT_AR2 = '  - rule_id: "AR2"\n';

// A checkout with autocrlf holds CRLF, which the reader strips and these
// strings do not carry, so every read here goes through lf().
const lf = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

// Replaces text that must be there. A case that edits a file which no longer
// holds the text would otherwise pass for the wrong reason.
function edit(path: string, from: string, to: string) {
  const text = readFileSync(path, 'utf8');
  assert.ok(text.includes(from), `${path} does not hold ${JSON.stringify(from)}`);
  writeFileSync(path, text.replace(from, to));
}
const skillSides = (dir: string) => [skillBaselineIn(dir), fixtureBaselineIn(dir)];

test('a skill entry that names a file where the root names none passes', () => {
  // A skill entry may be narrower than the root's, never broader. The shipped
  // tree is the proof: the skill's AR2 is on SKILL.md and the root's is on no
  // file.
  const dir = baselineTree();
  assert.match(lf(skillBaselineIn(dir)), /rule_id: "AR2"\n    file: "SKILL\.md"\n/);
  assert.doesNotMatch(lf(rootBaselineIn(dir)), /rule_id: "AR2"\n    file:/);
  baselinesPass(dir);
});

test('a rule narrowed to the same file in both baselines passes', () => {
  const dir = baselineTree();
  dropOtherAr2(dir);
  edit(rootBaselineIn(dir), ROOT_AR2, `${ROOT_AR2}    file: "*SKILL.md"\n`);
  for (const p of skillSides(dir)) edit(p, '    file: "SKILL.md"\n    message: "do not judge"\n', '    file: "*SKILL.md"\n    message: "do not judge"\n');
  baselinesPass(dir);
});

test('a rule narrowed to a message in the skill and not the root fails when the message holds a wildcard', () => {
  // A message glob narrows a suppression the way a file glob does: the scanner
  // suppresses a finding only when its message, finding or matched text
  // matches. A narrowing of a rule-wide entry names one exact text.
  const dir = baselineTree();
  edit(skillBaselineIn(dir), 'message: "do not judge"', 'message: "*preview pane*"');
  const said = baselinesFail(dir, /matched to \*preview pane\* here and to every message/);
  assert.match(said, /a narrowing of a rule-wide entry names one exact text/);
});

test('a rule narrowed to the same message in both baselines passes', () => {
  const dir = baselineTree();
  dropOtherAr2(dir);
  edit(rootBaselineIn(dir), ROOT_AR2, `${ROOT_AR2}    file: "*SKILL.md"\n    message: "*preview pane*"\n`);
  for (const p of skillSides(dir)) edit(p, SKILL_AR2, '  - rule_id: "AR2"\n    file: "*SKILL.md"\n    message: "*preview pane*"\n');
  baselinesPass(dir);
});

test('a disagreeing glob is printed masked, because the CI log is public', () => {
  // The root baseline sits outside skills/, so the home-path rule never reads
  // it. A message glob is the field most likely to hold pasted matched text.
  const dir = baselineTree();
  edit(rootBaselineIn(dir), ROOT_AR2, `${ROOT_AR2}    file: "/Users/someone/*"\n    message: "*C:/Users/someone/box*"\n`);
  const said = baselinesFail(dir, /matched to do not judge here and to \*C:\/Users\/<name>\/box\* in/);
  assert.match(said, /narrowed to SKILL\.md here and to \/Users\/<name>\/\* in/);
  assert.doesNotMatch(said, /someone/);
});

test('a disagreeing glob on the skill side is printed masked too', () => {
  // The same lines print the skill's glob as well, so the mask is held on that
  // side by its own case. The clause after the dash is printed through
  // shown() as well.
  const dir = baselineTree();
  edit(skillBaselineIn(dir), SKILL_AR2, '  - rule_id: "AR2"\n    file: "/Users/someone/*"\n    message: "*C:/Users/someone/box*"\n');
  const said = baselinesFail(dir, /matched to \*C:\/Users\/<name>\/box\* here and to every message in/);
  assert.match(said, /narrowed to \/Users\/<name>\/\* here and to every file in/);
  assert.doesNotMatch(said, /someone/);
});

test('a value the reader refuses is printed masked too', () => {
  // A Windows path in double quotes holds backslashes, which this reader
  // refuses. The refusal names the value, and the root file is read by no
  // home-path rule, so the mask has to be on this line.
  const dir = baselineTree();
  const root = readFileSync(rootBaselineIn(dir), 'utf8');
  writeFileSync(rootBaselineIn(dir), root.replace('  - rule_id: "AR2"\n', '  - rule_id: "AR2"\n    message: "*C:\\Users\\someone\\box*"\n'));
  const said = baselinesFail(dir, /"message" is not a plainly double-quoted value/);
  assert.doesNotMatch(said, /someone/);
});

test('two different messages for one rule fail, not only a message on one side', () => {
  // Both sides narrowed is not agreement unless they narrow the same way: a
  // root that matches more than the skill would suppress more than it says.
  const dir = baselineTree();
  edit(rootBaselineIn(dir), ROOT_AR2, `${ROOT_AR2}    message: "*preview pane*"\n`);
  edit(skillBaselineIn(dir), 'message: "do not judge"', 'message: "*preview*"');
  edit(fixtureBaselineIn(dir), 'message: "do not judge"', 'message: "*preview pane*"');
  baselinesFail(dir, /matched to \*preview\* here and to \*preview pane\* in/);
});

// The reader and SkillSpector's YAML loader must agree on what an entry says.
// Each case below is a spelling they read differently, so two files could agree
// in the check while the scanner applied a broader suppression than either
// appears to say.
function rootWith(dir: string, fields: string) {
  writeFileSync(rootBaselineIn(dir), `version: 2\nfingerprints: []\n\nrules:\n  - rule_id: "AR2"\n${fields}    reason: "x"\n`);
}

test('a bare entry value with a trailing comment fails, because YAML ends the value at the comment', () => {
  const dir = baselineTree();
  rootWith(dir, '    message: preview pane # a note\n');
  baselinesFail(dir, /"message" must be double-quoted/);
});

test('a bare rule_id or reason fails too', () => {
  const dir = baselineTree();
  writeFileSync(rootBaselineIn(dir), 'version: 2\nfingerprints: []\n\nrules:\n  - rule_id: AR2\n    reason: "x"\n');
  baselinesFail(dir, /"rule_id" must be double-quoted/);
  writeFileSync(rootBaselineIn(dir), 'version: 2\nfingerprints: []\n\nrules:\n  - rule_id: "AR2"\n    reason: x\n');
  baselinesFail(dir, /"reason" must be double-quoted/);
});

test('a file or message written as a YAML null fails, because the scanner reads it as no narrowing', () => {
  for (const nul of ['~', 'null']) {
    for (const key of ['file', 'message']) {
      const dir = baselineTree();
      rootWith(dir, `    ${key}: ${nul}\n`);
      baselinesFail(dir, new RegExp(`"${key}" must be double-quoted`));
    }
  }
});

test('a rule_id with a wildcard fails, because the scanner reads it as a pattern', () => {
  for (const id of ['A*', 'AR?', 'A[RS]2', '*']) {
    const dir = baselineTree();
    writeFileSync(rootBaselineIn(dir), `version: 2\nfingerprints: []\n\nrules:\n  - rule_id: "${id}"\n    reason: "x"\n`);
    baselinesFail(dir, /"rule_id" holds a wildcard/);
  }
});

test('a file or message made only of wildcard characters fails, because it narrows nothing', () => {
  for (const key of ['file', 'message']) {
    for (const glob of ['', '*', '**', '?*', '[*]']) {
      const dir = baselineTree();
      rootWith(dir, `    ${key}: "${glob}"\n`);
      baselinesFail(dir, new RegExp(`"${key}" is empty or made only of wildcard characters`));
    }
  }
});

test('two rule ids that differ only in case fail, because the scanner ignores case', () => {
  // The scanner lower-cases both sides before it matches. A narrowed "AR2" and
  // an un-narrowed "ar2" are one rule to it, and the wide entry would win.
  const dir = baselineTree();
  writeFileSync(
    rootBaselineIn(dir),
    baselineBody([
      { id: 'AR2', reason: 'One argument.' },
      { id: 'ar2', reason: 'A second argument.' },
    ]),
  );
  baselinesFail(dir, /ar2 and AR2 are one rule/);
  // The mirror lookup folds case too: a skill's lower-case twin of AR2 is held
  // to the root's AR2 reason and scope, not skipped as an unknown rule.
  const other = baselineTree();
  edit(skillBaselineIn(other), SKILL_AR2, '  - rule_id: "ar2"\n    file: "*SKILL.md"\n');
  baselinesFail(other, /ar2 is narrowed to \*SKILL\.md here and to every file/);
});

test('a quoted version is read, because the entries accept quoting too', () => {
  const dir = baselineTree();
  const text = readFileSync(rootBaselineIn(dir), 'utf8');
  writeFileSync(rootBaselineIn(dir), text.replace('version: 2', 'version: "2"'));
  baselinesPass(dir);
});

test('each line outside the one shape is refused by name, and printed masked', () => {
  const head = 'version: 2\nfingerprints: []\n\nrules:\n';
  const entry = '  - rule_id: "AR2"\n    reason: "x"\n';
  const rows = [
    [`/Users/someone/x\n${head}${entry}`, /:1: not a "key: value" line/],
    ['version: 2\nfingerprints: []\nrules: /Users/someone/x\n', /:3: "rules" must open a block/],
    [`version: "/Users/someone/x" y\nfingerprints: []\nrules:\n${entry}`, /:1: "version" is not a bare or plainly quoted value/],
    [`version: 2\nfingerprints: [/Users/someone/x]\nrules:\n${entry}`, /:2: "fingerprints" holds an inline list/],
    [`version: /Users/someone/x\nfingerprints: []\nrules:\n${entry}`, /version is \/Users\/<name>/],
    [`${head}    reason: "x"\n`, /:5: not a rule entry or one of its fields/],
    [`${head}  - rule_id: "/Users/someone/x"\n`, /:5: \S+ has no reason/],
    [`  /Users/someone/x\n${head}${entry}`, /:1: indented line outside the rules block/],
    [`${head}${entry}   /Users/someone/x\n`, /:7: not a rule entry or one of its fields/],
    [`${head}${entry}    /Users/someone/x\n`, /:7: not a "key: value" field/],
    [`${head}${entry}    reason: "y"\n`, /:7: "reason" set twice in one rule entry/],
    [`${head}${entry}    message: /Users/someone/x\n`, /:7: "message" must be double-quoted/],
    [`${head}  - rule_id: "/Users/someone/*"\n    reason: "x"\n`, /:5: "rule_id" holds a wildcard/],
    [`${head}${entry}  - reason: "y"\n`, /:7: a rule entry with no rule_id/],
  ] satisfies [string, RegExp][];
  const dir = baselineTree();
  for (const [text, refusal] of rows) {
    writeFileSync(rootBaselineIn(dir), text);
    assert.doesNotMatch(baselinesFail(dir, refusal), /someone/);
  }
});

// C1. The exact set of narrowed entries the four skills ship. The rule
// exports its problems and not its entries, so this parses the fixed entry shape
// itself: a "- rule_id" line opens an entry, and its file, message and reason
// lines follow, each double-quoted. An entry added, dropped or re-pointed needs
// an edit here in the same diff.
function entriesOf(path: string) {
  const out: Record<string, string>[] = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const text = line.replace(/\r$/, '');
    if (!text.trim() || text.trimStart().startsWith('#') || /^[a-z_]+:/.test(text)) continue;
    const m = /^(?:  - | {4})([a-z_]+):\s*"([^"]*)"\s*$/.exec(text);
    if (!m) throw new Error(`entriesOf cannot read: ${text}`);
    if (line.startsWith('  - ')) out.push({});
    if (out.length) out[out.length - 1][m[1]] = m[2];
  }
  return out;
}
const TR2_MESSAGE =
  'e asks for work to run in another session, to start or hand off to a new session, or to lead several sessions, or types /head-chef';
const SHIPPED = {
  'eagle-eye': [
    ['AR2', 'SKILL.md', 'do not judge'],
    ['EA2', 'SKILL.md'],
    ['EA2', 'CONTRACT.md'],
    ['EA3', 'assets/OFL-Archivo.txt'],
    ['EA3', 'assets/OFL-ChivoMono.txt'],
    ['EA3', 'assets/OFL-PublicSans.txt'],
    ['LP3', 'SKILL.md'],
    ['MP3', 'lib/template.html'],
    ['RA2', 'SKILL.md'],
    ['RA2', 'audit.mjs'],
    ['PE3', 'audit.mjs', '.env '],
    ['E1', 'audit.mjs'],
  ],
  groundtrack: [
    ['LP3', 'SKILL.md'],
    ['EA3', 'assets/OFL.txt'],
    ['P2', 'assets/template.html'],
  ],
  'head-chef': [
    ['RP1', 'README.md'],
    ['TR2', '*SKILL.md', TR2_MESSAGE],
    ['EA2', 'SKILL.md'],
    ['EA2', 'references/CONTRACT.md'],
    ['EA2', 'README.md'],
    ['EA2', 'references/contract.changelog.md'],
    ['EA2', 'references/other-apps.md', 'without asking'],
    ['AR2', 'README.md', 'no warning'],
    ['AR2', 'references/CONTRACT.md', 'no warning'],
  ],
  contract: [
    ['EA2', 'references/binding-antigravity.md'],
    ['EA2', 'references/binding-claude.md'],
    ['EA2', 'references/binding-codex.md'],
    ['EA2', 'references/contract.changelog.md'],
    ['EA2', 'references/CONTRACT.md'],
    ['EA2', 'README.md'],
    ['P2', 'SKILL.md'],
    ['RA2', 'references/binding-codex.md'],
    // GRIM-285 F40: quoting.md's sentence on quoting a path through a home folder named O'Brien.
    ['RA2', 'references/quoting.md'],
    ['LP3', 'SKILL.md'],
    ['MP1', '*contract.changelog.md'],
    ['RA2', 'README.md'],
    ['EA3', 'assets/OFL.txt'],
    ['EA3', 'assets/MARKED-LICENSE.txt'],
    ['AS3', 'references/template.md', 'skills/*/SKILL.md'],
  ],
};

test('each skill ships exactly its narrowed entries, none with a wildcard except head-chef TR2 and contract MP1 and AS3', () => {
  for (const [skill, want] of Object.entries(SHIPPED)) {
    const got = entriesOf(join(root, 'skills', skill, '.skillspector-baseline.yaml'));
    assert.deepEqual(
      got.map(e => [e.rule_id, e.file, e.message].filter(v => v !== undefined)),
      want,
      `${skill}: the shipped entries`,
    );
    for (const e of got) {
      // These keep the root's own wildcard, which a skill entry may repeat.
      if (e.rule_id === 'TR2' || (skill === 'contract' && (e.rule_id === 'MP1' || e.rule_id === 'AS3'))) continue;
      assert.doesNotMatch(`${e.file}${e.message ?? ''}`, /[*?[]/, `${skill} ${e.rule_id}: a wildcard in a narrowing`);
    }
  }
});

// The root's own narrowed entries, pinned too: a skill entry may be narrower
// than the root's, so dropping a root file or message would otherwise pass.
test('the root baseline keeps its four narrowed entries', () => {
  const got = entriesOf(join(root, '.skillspector-baseline.yaml')).filter(e => e.file !== undefined || e.message !== undefined);
  assert.deepEqual(
    got.map(e => [e.rule_id, e.file, e.message].filter(v => v !== undefined)),
    [['AS3', 'skills/*/SKILL.md'], ['MP1', '*contract.changelog.md'], ['AST4', '*dip-worker.py'], ['TR2', '*SKILL.md']],
  );
});

// C5. A skill entry that is broader than, or different from, the root's.
test('a skill entry broader than or different from the root entry fails', () => {
  const rows = [
    // the root names a file, the skill names another
    ['a different file', d => edit(rootBaselineIn(d), ROOT_AR2, `${ROOT_AR2}    file: "*SKILL.md"\n`), /narrowed to SKILL\.md here and to \*SKILL\.md in/],
    // the root names a file, the skill names none
    ['no file where the root has one', d => {
      edit(rootBaselineIn(d), ROOT_AR2, `${ROOT_AR2}    file: "SKILL.md"\n`);
      for (const p of skillSides(d)) edit(p, '    file: "SKILL.md"\n    message: "do not judge"\n', '    message: "do not judge"\n');
    }, /narrowed to every file here and to SKILL\.md in/],
    // the root names none, the skill names a wildcard
    ...['*SKILL.md', 'SKILL.m?', 'SKILL.m[d]'].map((g): [string, (dir: string) => void, RegExp] => [`a wildcard file ${g} on a rule-wide root entry`, d => edit(skillBaselineIn(d), 'file: "SKILL.md"\n    message: "do not judge"', `file: "${g}"\n    message: "do not judge"`), new RegExp(`narrowed to ${g.replace(/[\\*?[\]]/g, '\\$&')} here and to every file in`)]),
  ] satisfies [string, (dir: string) => void, RegExp][];
  for (const [, mutate, fault] of rows) {
    const dir = baselineTree();
    mutate(dir);
    baselinesFail(dir, fault);
  }
});

// C6. A skill baseline may repeat a rule, each copy on its own file.
test('a skill baseline repeats a rule only when every copy names a different file', () => {
  const ea2 = '  - rule_id: "EA2"\n    file: "CONTRACT.md"\n';
  const rows = [
    ['a distinct file on every copy passes', p => edit(p, ea2, '  - rule_id: "EA2"\n    file: "README.md"\n'), null],
    ['a copy with no file fails', p => edit(p, ea2, '  - rule_id: "EA2"\n'), /EA2 appears twice and a copy names no file/],
    ['an earlier copy with no file fails', p => edit(p, '  - rule_id: "EA2"\n    file: "SKILL.md"\n', '  - rule_id: "EA2"\n'), /EA2 appears twice and a copy names no file/],
    ['equal files fail', p => edit(p, ea2, '  - rule_id: "EA2"\n    file: "SKILL.md"\n'), /EA2 appears twice for SKILL\.md/],
    ['files equal once case-folded fail', p => edit(p, ea2, '  - rule_id: "EA2"\n    file: "skill.MD"\n'), /EA2 appears twice for skill\.MD/],
  ] satisfies [string, (p: string) => unknown, null | RegExp][];
  for (const [, mutate, fails] of rows) {
    const dir = baselineTree();
    for (const p of skillSides(dir)) mutate(p);
    if (fails) baselinesFail(dir, fails);
    else baselinesPass(dir);
  }
  // A refusal prints the file masked, because the CI log is public.
  const dup = baselineTree();
  edit(skillBaselineIn(dup), ea2, '  - rule_id: "EA2"\n    file: "/Users/someone/x"\n');
  edit(skillBaselineIn(dup), '  - rule_id: "EA2"\n    file: "SKILL.md"\n', '  - rule_id: "EA2"\n    file: "/users/someone/X"\n');
  const said = baselinesFail(dup, /EA2 appears twice for \/Users\/<name>\/x/);
  assert.doesNotMatch(said, /someone/);
  // The root never repeats a rule.
  const rootDir = baselineTree();
  edit(rootBaselineIn(rootDir), '  - rule_id: "EA2"\n', '  - rule_id: "EA2"\n    file: "A.md"\n    reason: "x"\n  - rule_id: "EA2"\n    file: "B.md"\n');
  baselinesFail(rootDir, /EA2 appears twice/);
});

// C7. An exact message narrows a rule-wide root entry; a wildcard one does not.
test('a skill entry may pin an exact message where the root has none, never a wildcard or a different one', () => {
  const pass = baselineTree();
  edit(skillBaselineIn(pass), 'message: "do not judge"', 'message: "another exact text"');
  baselinesPass(pass);
  for (const bad of ['do not *', 'do not judg?', 'do not [j]udge']) {
    const dir = baselineTree();
    edit(skillBaselineIn(dir), 'message: "do not judge"', `message: "${bad}"`);
    baselinesFail(dir, /matched to .* here and to every message in/);
  }
  const differs = baselineTree();
  edit(rootBaselineIn(differs), ROOT_AR2, `${ROOT_AR2}    file: "SKILL.md"\n    message: "root text"\n`);
  baselinesFail(differs, /matched to do not judge here and to root text in/);
});

// The skill's RA2 entry names its file, and dropping it, or widening it, would
// pass every other check: pin the entries here.
test('the incantation skill ships exactly its seven entries, LP3, RA2 with its four files, AST4 on the dip worker and AR2 on one phrase of the README', () => {
  const got = entriesOf(join(root, 'skills', 'incantation', '.skillspector-baseline.yaml'));
  assert.deepEqual(
    got.map(e => [e.rule_id, e.file, e.message].filter(v => v !== undefined)),
    [
      ['LP3'],
      ['RA2', 'SKILL.md'],
      ['RA2', 'references/tuning.md'],
      ['RA2', 'README.md'],
      ['RA2', 'scripts/lib.mjs'],
      ['AST4', '*dip-worker.py'],
      ['AR2', 'README.md', 'no warning'],
    ],
  );
});
