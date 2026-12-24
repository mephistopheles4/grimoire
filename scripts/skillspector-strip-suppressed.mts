#!/usr/bin/env node
// Remove the baseline-suppressed results from a SARIF report before it is
// uploaded, and, when asked, the AE1 results the allowance accepts, so the
// Security tab carries only what the gate would fail on.
//
//   node scripts/skillspector-strip-suppressed.mts <in.sarif> <out.sarif> [--prefix <dir>/] [--allowances <file> --label skills/<name>]
//
// **Why this exists, measured rather than assumed.** SkillSpector keeps a
// baselined finding in its SARIF and marks it `suppressions: [{ kind:
// "external", justification: <the baseline's reason> }]`, which is what SARIF
// says a consumer should exclude from its counts. GitHub code scanning does not
// act on it. Its supported-properties page lists what code scanning reads and
// `result.suppressions` is not on the list. The uploaded report can be fetched
// back from the analyses API, and GitHub had in fact stored the property —
// re-serialised as `{"state": "accepted"}` — beside an alert it opened anyway.
// So twenty-three alerts sat open in the Security tab, every one of them a rule
// .skillspector-baseline.yaml argues away by name, under a workflow whose every
// run was green.
//
// A tab full of findings this project has already reasoned about is a tab
// nobody reads, and it is not even where the reasons are: those live in the
// baseline, and in `--show-suppressed` for anyone scanning this tree
// themselves. What belongs in the tab is what the gate goes red on.
//
// **It drops results and renumbers nothing** — not `tool.driver.rules`, not
// `artifacts`, not the order of what stays. Both of those arrays are referenced
// by index from the results that remain, so a tidy-up renumbering them would
// point a kept finding at the wrong rule. A rule left with no result keeps its
// place, but its descriptors are rewritten: SkillSpector fills them with the
// message of the first finding under the rule, suppressed or not, so a rule
// whose findings all went would still quote one. Each such descriptor's text
// becomes the rule id. A rule that keeps a result gets the same for a
// descriptor whose text is a dropped result's message and no kept one's.
//
// **The paths change too, when asked, and no other field does.** The workflow scans each
// skill on its own, and the scanner writes every path relative to the directory
// it was pointed at, with no flag to change that: a finding in
// skills/eagle-eye/SKILL.md arrives as `SKILL.md`. GitHub resolves a relative
// path against the repository root, so that alert would point at a file that
// does not exist. `--prefix skills/eagle-eye/` puts the directory back on every
// relative `uri` in an artifact location — the results, the scanner's own
// notifications, and the `artifacts` list. Nothing is renumbered, so the index
// argument above still holds. An absolute URI is left as it was and counted. A
// location carrying a `uriBaseId` fails instead: its path is relative to a base
// this script cannot see, and a guessed prefix would be a wrong path that looks
// right. The scanner writes none today.
//
// **It never drops what it cannot read.** A result that is not an object, or
// whose `suppressions` is not an array, is kept and said out loud. The one
// mistake this script can make is a silent removal, so every branch that
// removes something needs a suppression it could actually read. A malformed
// report fails instead, for the reason the gate refuses the same shapes: a file
// this step cannot read must not upload as a file with nothing in it.
//
// **An empty results array is not a no-op, and skipping the upload is not an
// optimisation.** GitHub marks an alert fixed when the next upload under the
// same category stops carrying it, so the empty array is exactly what closes
// the findings the baseline argued away. It is written, and it is uploaded.
//
// **The AE1 findings the allowance accepts go too, when asked.** With
// `--allowances .skillspector-allowances.json --label skills/<name>`, an AE1
// result — a reference to a file the scanner read in part — is dropped only
// when the gate's own rules accept its pair in this SARIF: the target is a file
// whose every partial read the allowance accepts, and the pair's count equals
// its entry. scripts/lib/skillspector-allowances.mts holds those rules, so the
// two steps cannot read the file two ways. Without this, every accepted AE1
// finding opens an alert while the gate is green.
//
// It judges from the SARIF alone. The workflow scans twice, once per format,
// and each scan draws fresh finding ids, so a join to the JSON report by id
// would match nothing — or, worse, the wrong thing. It drops nothing by id. A
// result whose key it cannot read is kept, and so is every result of a pair the
// gate would refuse.
//
// tests/skillspector-strip-suppressed.test.mts drives every rule above with
// reports written by hand, and never runs the scanner.

import { readFileSync, writeFileSync } from 'node:fs';
import { AE1_TAG, AE1_TEXT, judge, readAllowances, skillFromLabel, type Ae1, type Allowances, type LedgerException } from './lib/skillspector-allowances.mts';

/** A part of the SARIF file as it is on disk: no field is known to hold what it should until the script has read it. */
type Json = any;

const USAGE =
  'usage: node scripts/skillspector-strip-suppressed.mts <in.sarif> <out.sarif> [--prefix <dir>/] [--allowances <file> --label skills/<name>]';
const positional = [];
let prefix: string | null = null;
let allowancesPath: string | null = null;
let label: string | null = null;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--prefix') {
    prefix = args[i + 1] ?? '';
    i += 1;
  } else if (args[i] === '--allowances') {
    allowancesPath = args[i + 1] ?? '';
    i += 1;
  } else if (args[i] === '--label') {
    label = args[i + 1] ?? '';
    i += 1;
  } else {
    positional.push(args[i]);
  }
}
const [input, output] = positional;
if (!input || !output || positional.length > 2 || prefix === '' || allowancesPath === '' || label === '') {
  console.error(USAGE);
  process.exit(1);
}
let allowances: Allowances | null = null;
let skill: string | null = null;
if (allowancesPath !== null) {
  skill = skillFromLabel(label!);
  if (!skill) {
    console.error(`--allowances needs --label skills/<name>, and the label is ${JSON.stringify(label)}`);
    process.exit(1);
  }
  const read = readAllowances(allowancesPath, allowancesPath);
  if (!read.value) {
    console.error(`the allowance file cannot be used:\n${read.problems.map(p => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
  allowances = read.value;
} else if (label !== null) {
  console.error(`--label is read only with --allowances\n${USAGE}`);
  process.exit(1);
}
if (prefix !== null) {
  // A repository-relative directory, written the way a SARIF uri is: forward
  // slashes, no scheme, no leading slash, no step upward. Anything else would
  // put a path in the Security tab that the repository does not have.
  if (/^[a-z][a-z0-9+.-]*:/i.test(prefix) || prefix.startsWith('/') || prefix.includes('\\') || prefix.split('/').includes('..')) {
    console.error(`--prefix ${prefix}: not a directory relative to the repository root`);
    process.exit(1);
  }
  if (!prefix.endsWith('/')) prefix += '/';
  // The prefix is a directory name and the result is a URI. A `#` would start
  // a fragment and a space is not allowed at all, so each segment is
  // percent-encoded and the slashes between them are kept. The workflow passes
  // a raw directory name, so nothing here is encoded twice.
  prefix = prefix.split('/').map(encodeURIComponent).join('/');
}

const die: (message: string) => never = message => {
  console.error(`${input}: ${message}`);
  console.error(
    '\nThe SARIF pass wrote something this step cannot filter. Uploading it unfiltered\n' +
      'would put the baselined findings back in the Security tab; uploading nothing would\n' +
      'mark every open alert fixed. Both are worse than a red step. A scanner version\n' +
      'that changed the report shape is the first thing to check.',
  );
  process.exit(1);
};

let raw: string;
try {
  raw = readFileSync(input, 'utf8');
} catch (e) {
  die(`cannot read it: ${(e as NodeJS.ErrnoException).code || (e as Error).message}`);
}

let report: { runs: Json[] } & Record<string, Json>;
try {
  report = JSON.parse(raw);
} catch (e) {
  die(`not JSON: ${(e as Error).message}`);
}
if (report === null || typeof report !== 'object' || Array.isArray(report)) die('not a JSON object');
if (!Array.isArray(report.runs)) die('has no "runs" array — an absent list is not an empty one');

// How many of each rule went, so the log says which findings were silenced and
// not merely how many. The counts drift as prose is edited and the rule
// identifiers do not, which makes this the line that shows a seventh rule
// appearing — it cannot appear quietly, because a rule outside the baseline is
// never suppressed and fails the gate.
const removed = new Map<string, number>();
let kept = 0;
let unreadable = 0;
// The message text of every result dropped, per run. A rule's descriptor holds
// the message of the first finding under it, so this is the text to look for in
// the descriptor of a rule that keeps some other result.
const goneTexts: Set<string>[] = [];

report.runs.forEach((run, i) => {
  const gone = new Set<string>();
  goneTexts.push(gone);
  if (run === null || typeof run !== 'object' || Array.isArray(run)) die(`runs[${i}] is not an object`);
  if (!Array.isArray(run.results)) {
    die(`runs[${i}] has no "results" array — an absent list is not an empty one`);
  }
  run.results = run.results.filter((r: Json) => {
    const keep = () => {
      kept += 1;
      return true;
    };
    if (r === null || typeof r !== 'object' || Array.isArray(r)) {
      unreadable += 1;
      return keep();
    }
    // Absent means no suppression. `null` does not, and the difference is not
    // a JavaScript habit: SkillSpector serialises its SARIF with Pydantic's
    // `exclude_none=True`, so a result it wrote either carries the key as an
    // array or does not carry it at all. A `null` here came from somewhere
    // else, which is exactly the thing this script says out loud rather than
    // reads past.
    const suppressions = r.suppressions;
    if (suppressions === undefined) return keep();
    if (!Array.isArray(suppressions)) {
      unreadable += 1;
      return keep();
    }
    if (!suppressions.length) return keep();
    const id = typeof r.ruleId === 'string' && r.ruleId ? r.ruleId : 'unidentified';
    removed.set(id, (removed.get(id) ?? 0) + 1);
    if (typeof r.message?.text === 'string') gone.add(r.message.text);
    return false;
  });
});

// The accepted AE1 findings, when asked. After the baseline filter, so the
// counts are the ones the gate sees, and before the paths are rebased, so each
// uri is still relative to the skill the way the allowance writes it.
const droppedPairs = new Map<string, number>();
if (allowances) {
  const isObj = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const uriOf = (x: Json): string | null => {
    const u = x?.locations?.[0]?.physicalLocation?.artifactLocation?.uri;
    return typeof u === 'string' ? u : null;
  };
  report.runs.forEach(run => {
    // The ledger exceptions. Notes the scanner marks out of scope — the
    // baseline file, a binary font — are not partial reads and never were.
    // Everything else that names a file is judged, so a shape this step has
    // not seen is refused rather than skipped.
    const exceptions = [];
    for (const inv of Array.isArray(run.invocations) ? run.invocations : []) {
      for (const n of Array.isArray(inv?.toolExecutionNotifications) ? inv.toolExecutionNotifications : []) {
        const p = isObj(n?.properties) ? n.properties : {};
        const path = uriOf(n);
        if (path === null || p.outcome === 'out_of_scope') continue;
        exceptions.push({ path, reason_code: p.reasonCode, analyzers: p.analyzers, outcome: p.outcome, fatal: p.fatal, phase: p.phase });
      }
    }
    const ae1Results = run.results.filter((r: Json) => isObj(r) && r.ruleId === 'AE1');
    const ae1: Ae1[] = ae1Results.map((r: Json) => {
      const finding = typeof r.properties?.finding === 'string' ? r.properties.finding : '';
      const m = AE1_TEXT.exec(finding);
      return { from: uriOf(r), target: m ? m[1] : null, tagged: Array.isArray(r.properties?.tags) && r.properties.tags.includes(AE1_TAG) };
    });
    const verdict = judge(skill!, { exceptions, ae1 }, allowances);
    const drop = new Set([...verdict.acceptedAe1].map(i => ae1Results[i]));
    for (const i of verdict.acceptedAe1) {
      const pair = `${ae1[i].from} -> ${ae1[i].target}`;
      droppedPairs.set(pair, (droppedPairs.get(pair) ?? 0) + 1);
    }
    for (const r of drop) if (typeof r.message?.text === 'string') goneTexts[report.runs.indexOf(run)].add(r.message.text);
    run.results = run.results.filter((r: Json) => !drop.has(r));
    kept -= drop.size;
  });
}

const DESCRIPTORS = ['shortDescription', 'fullDescription', 'help'];

// Every rule's descriptors, after both filters, so the results that stay are the
// ones judged. SkillSpector can fill a rule's descriptors with the message of the
// first finding under it, suppressed or not. Measured on v2.13.0, a static rule's
// descriptor is the rule's fixed name, which is no finding text, and a rule whose
// message is the matched clause, such as TR2, quotes that clause. So:
//   - A rule with no result left: each descriptor text becomes the rule id.
//   - A rule that keeps a result is left as it was, except for a descriptor
//     whose text is the message of a result dropped from this run and of no
//     result kept; that text becomes the rule id.
// The rule stays in its place either way, so no index moves.
let idOnly = 0;
let scrubbed = 0;
report.runs.forEach((run, runIndex) => {
  const rules = run.tool?.driver?.rules;
  if (!Array.isArray(rules)) return;
  const usedIds = new Set();
  const usedIndexes = new Set();
  const keptTexts = new Set();
  for (const r of run.results) {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) continue;
    if (typeof r.ruleId === 'string') usedIds.add(r.ruleId);
    if (Number.isInteger(r.ruleIndex)) usedIndexes.add(r.ruleIndex);
    if (Number.isInteger(r.rule?.index)) usedIndexes.add(r.rule.index);
    if (typeof r.rule?.id === 'string') usedIds.add(r.rule.id);
    if (typeof r.message?.text === 'string') keptTexts.add(r.message.text);
  }
  rules.forEach((rule: Json, i: number) => {
    if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) return;
    const used = usedIndexes.has(i) || (typeof rule.id === 'string' && usedIds.has(rule.id));
    const name = typeof rule.id === 'string' ? rule.id : `rule ${i}`;
    let changed = false;
    for (const key of DESCRIPTORS) {
      const d = rule[key];
      if (d === null || typeof d !== 'object' || Array.isArray(d)) continue;
      for (const field of ['text', 'markdown']) {
        const v = d[field];
        if (typeof v !== 'string' || v === name) continue;
        if (used && !(goneTexts[runIndex].has(v) && !keptTexts.has(v))) continue;
        d[field] = name;
        changed = true;
      }
    }
    if (changed) {
      if (used) scrubbed += 1;
      else idOnly += 1;
    }
  });
});

// The paths, when asked. After the filter, so a dropped result is not counted.
let prefixed = 0;
let absolute = 0;
if (prefix !== null) {
  const rebase = (loc: Json, where: string) => {
    if (loc === null || typeof loc !== 'object' || typeof loc.uri !== 'string') return;
    if (loc.uriBaseId !== undefined) {
      die(`${where} carries a uriBaseId ("${loc.uriBaseId}"), so its path is relative to a base this step cannot see`);
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(loc.uri) || loc.uri.startsWith('/')) {
      absolute += 1;
      return;
    }
    loc.uri = `${prefix}${loc.uri}`;
    prefixed += 1;
  };
  const walk = (v: unknown, where: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`));
    else if (v !== null && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (k === 'artifactLocation') rebase(x, `${where}.${k}`);
        walk(x, `${where}.${k}`);
      }
    }
  };
  report.runs.forEach((run, i) => {
    walk(run, `runs[${i}]`);
    // The one artifact location SARIF does not call `artifactLocation`.
    if (Array.isArray(run.artifacts)) run.artifacts.forEach((a: Json, j: number) => rebase(a?.location, `runs[${i}].artifacts[${j}].location`));
  });
}

try {
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
} catch (e) {
  console.error(`cannot write ${output}: ${(e as NodeJS.ErrnoException).code || (e as Error).message}`);
  process.exit(1);
}

const total = [...removed.values()].reduce((a, b) => a + b, 0);
console.log(`ok: stripped ${total} suppressed result(s), kept ${kept}`);
if (total) {
  const tally = [...removed].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, n]) => `${id}×${n}`);
  console.log(`      by rule: ${tally.join(', ')}`);
}
if (allowances) {
  const n = [...droppedPairs.values()].reduce((a, b) => a + b, 0);
  console.log(`ok: stripped ${n} AE1 result(s) the allowance accepts, in ${droppedPairs.size} pair(s)`);
  for (const [pair, count] of [...droppedPairs].sort(([a], [b]) => (a < b ? -1 : 1))) console.log(`      ${pair} ×${count}`);
}
if (idOnly) console.log(`ok: set the descriptors of ${idOnly} rule(s) with no result left to the rule id`);
if (scrubbed) console.log(`ok: set a dropped result's message in the descriptors of ${scrubbed} rule(s) that keep a result to the rule id`);
if (prefix !== null) {
  console.log(`ok: put ${prefix} in front of ${prefixed} relative path(s)`);
  if (absolute) console.log(`note: left ${absolute} absolute URI(s) as they were`);
}
if (unreadable) {
  console.log(
    `note: ${unreadable} result(s) kept because this script could not read a suppression on them — nothing is dropped that it cannot judge`,
  );
}
