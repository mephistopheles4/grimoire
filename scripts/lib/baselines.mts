// Rule 7 of scripts/check.mjs. The SkillSpector baselines agree: a skill's entry gives the root's reason and is never broader.
//
// SkillSpector scans the prose this repository ships, and the workflow at
// .github/workflows/skillspector.yml fails on any finding a baseline does not
// cover. The baseline is therefore the argument, and there is a copy of it per
// directory somebody might scan: one at the top of each skill that needs it,
// and one at the repository root. Copies, because the scanner finds a baseline
// only at the top of the directory it was pointed at. The workflow scans each
// skill with the skill's own file, and so does a reader scanning a skill. The
// root file is for a reader who scans the whole repository, which is what the
// plugin route installs.
//
// Copies drift. The root file covers thirteen rules, a skill file the ones that
// fire inside it, and this rule holds the overlap to the same words. A rule
// quietly reasoned away in one file and not another is a suppression nobody
// has read.
//
// A skill's entry may be narrower than the root's, never broader. The root file
// is for a scan of the whole repository and keeps its entries rule-wide; a
// skill's file is for a scan of the skill's own folder, where a path is exact,
// so it may name the one file its rule fires on. Narrowing is allowed only as
// an exact path or an exact text, because this reader has no glob algebra and a
// wildcard would make "narrower" a claim nobody here could check.
//
// Every baseline under skills/ is read, not a named pair. What this does not
// hold is that each skill has one: it fails when skills/ carries no baseline
// at all, which is the shape of the tree having lost the argument entirely.
// The workflow holds the rest. It scans each skill with that skill's own file,
// so a skill that needs a baseline and lacks one goes red there, with the
// findings named — only the scanner knows where a finding lands.
//
// The reader below is written by hand and reads exactly the shape these two
// files are allowed to have: three top-level keys, and a list of entries with
// a rule identifier, an optional file glob, an optional message glob and a
// one-line reason, each value double-quoted. It is not a YAML parser and does not try to be. Adding one
// would be the dependency this repository does not take, so the shape is kept
// trivial instead, and anything outside it is named and refused rather than
// guessed at. A baseline this reader cannot understand is a baseline whose
// entries nobody here has checked.

import { readFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { shown } from './printable.mts';
import { isSkillPath, walk } from './tree.mts';

/** One rule entry of a baseline: where it stands, and the fields it gives. */
type Field = 'rule_id' | 'file' | 'message' | 'reason';
type Entry = { at: string } & Partial<Record<Field, string>>;
type NamedEntry = Entry & { rule_id: string };

const BASELINE = '.skillspector-baseline.yaml';
const BASELINE_KEYS = new Set(['version', 'fingerprints', 'rules']);
const ENTRY_KEYS = new Set(['rule_id', 'file', 'message', 'reason']);
// A scalar is bare or double-quoted, and a double-quoted one holds no quote
// and no escape of its own. Single quotes and block scalars are valid YAML and
// are not in this shape: an apostrophe inside a single-quoted string has to be
// doubled, and a folded block is two ways to write one line. Returns null when
// the value is quoted and something else, which the caller reports.
const QUOTED = /^"([^"]*)"$/;
function scalar(v: string) {
  if (!v.startsWith('"')) return v.includes('"') ? null : v;
  const m = QUOTED.exec(v);
  return m && !m[1].includes('\\') ? m[1] : null;
}

function readBaseline(path: string, rel: (p: string) => string, { skill = false } = {}): { rules: Entry[]; problems: string[] } {
  const problems = [];
  const top: Record<string, string> = {};
  const rules: Entry[] = [];
  let inRules = false;
  let entry: Entry | null = null;

  readFileSync(path, 'utf8')
    .split('\n')
    .forEach((raw, i) => {
      const at = `${rel(path)}:${i + 1}`;
      const line = raw.replace(/\r$/, '');
      if (!line.trim() || line.trimStart().startsWith('#')) return;
      const indent = line.length - line.trimStart().length;
      const text = line.trim();

      if (indent === 0) {
        inRules = false;
        entry = null;
        const m = /^([a-z_]+):\s*(.*)$/.exec(text);
        if (!m) return problems.push(`${at}: not a "key: value" line — ${shown(text)}`);
        const [, key, value] = m;
        if (!BASELINE_KEYS.has(key)) return problems.push(`${at}: unknown key "${key}"`);
        if (key === 'rules') {
          if (value) return problems.push(`${at}: "rules" must open a block, not hold ${shown(value)}`);
          inRules = true;
          return;
        }
        // Recorded either way, so the rules below report what the line said
        // rather than calling a key that is plainly there absent.
        const read = scalar(value);
        if (read === null) return problems.push(`${at}: "${key}" is not a bare or plainly quoted value — ${shown(value)}`);
        top[key] = read || 'empty';
        if (/^\[.+\]$/.test(read)) problems.push(`${at}: "${key}" holds an inline list — write one entry per line`);
        return;
      }

      if (!inRules) return problems.push(`${at}: indented line outside the rules block — ${shown(text)}`);

      if (indent === 2 && text.startsWith('- ')) {
        entry = { at };
        rules.push(entry);
      } else if (indent !== 4 || !entry) {
        return problems.push(`${at}: not a rule entry or one of its fields — ${shown(text)}`);
      }

      const field = text.startsWith('- ') ? text.slice(2) : text;
      const m = /^([a-z_]+):\s*(.+)$/.exec(field);
      if (!m) return problems.push(`${at}: not a "key: value" field — ${shown(field)}`);
      const [, key, value] = m;
      if (!ENTRY_KEYS.has(key)) return problems.push(`${at}: unknown field "${key}" in a rule entry`);
      if (key in entry!) return problems.push(`${at}: "${key}" set twice in one rule entry`);
      // An entry value is double-quoted, never bare. YAML ends a bare value at
      // a " #" comment and reads a bare ~ or null as no value at all, where
      // this reader would keep the whole line as text. Two files could then
      // agree here while the scanner applied a broader suppression than either
      // says. The top-level keys keep their bare form: `version: 2`.
      if (!value.startsWith('"')) return problems.push(`${at}: "${key}" must be double-quoted — ${shown(value)}`);
      const read = scalar(value);
      if (read === null) return problems.push(`${at}: "${key}" is not a plainly double-quoted value (no inner quote or escape) — ${shown(value)}`);
      // The scanner reads a rule_id as an fnmatch pattern, so a wildcard in one
      // suppresses a family of rules. A file or message of nothing but wildcard
      // characters reads as narrowing and narrows nothing.
      if (key === 'rule_id' && /[*?[]/.test(read)) return problems.push(`${at}: "rule_id" holds a wildcard — ${shown(value)}; name one rule`);
      if ((key === 'file' || key === 'message') && /^[*?[\]]*$/.test(read)) {
        return problems.push(`${at}: "${key}" is empty or made only of wildcard characters —${shown(value)}; it narrows nothing, so leave it out`);
      }
      entry![key as Field] = read;
    });

  if (top.version !== '2') {
    problems.push(`${rel(path)}: version is ${shown(top.version ?? 'absent')} — this shape is version 2`);
  }
  // A fingerprint is bound to the text it was taken from and reactivates on
  // the next edit. On prose this repository rewrites constantly that is a
  // suppression which expires without telling anybody, so the file declares an
  // empty list rather than leaving the key out and inviting one.
  if (top.fingerprints !== '[]') {
    problems.push(
      `${rel(path)}: fingerprints is ${shown(top.fingerprints ?? 'absent')} — write "fingerprints: []" and suppress by rule identifier`,
    );
  }
  if (!rules.length) problems.push(`${rel(path)}: no rules — a baseline that suppresses nothing should be deleted`);

  // Rule ids are compared without regard to case: the scanner lower-cases both
  // sides before it matches, so "AR2" and "ar2" are one rule to it.
  const seen = new Map<string, NamedEntry[]>();
  for (const r of rules) {
    if (!r.rule_id) problems.push(`${r.at}: a rule entry with no rule_id`);
    else {
      const key = r.rule_id.toLowerCase();
      const earlier = seen.get(key) ?? [];
      if (!skill && earlier.length) {
        problems.push(
          earlier[0].rule_id === r.rule_id
            ? `${r.at}: ${shown(r.rule_id)} appears twice`
            : `${r.at}: ${shown(r.rule_id)} and ${shown(earlier[0].rule_id)} are one rule, because the scanner ignores letter case`,
        );
      } else if (skill && earlier.length) {
        // A skill baseline may name a rule once per file it fires in. A copy
        // with no file would cover the rest of the folder and make the others
        // pointless; two copies on one file are one entry written twice, and
        // the scanner lower-cases the path before it compares.
        if (r.file === undefined || earlier.some(e => e.file === undefined)) {
          problems.push(`${r.at}: ${shown(r.rule_id)} appears twice and a copy names no file — a repeated rule names a file on every copy`);
        } else if (earlier.some(e => e.file!.toLowerCase() === r.file!.toLowerCase())) {
          problems.push(`${r.at}: ${shown(r.rule_id)} appears twice for ${shown(r.file)} — one entry per file`);
        }
      }
      seen.set(key, [...earlier, r as NamedEntry]);
    }
    // The scanner requires a reason too. This says so here, where the author
    // is, rather than on a runner an hour later.
    if (!r.reason) problems.push(`${r.at}: ${shown(r.rule_id ?? 'a rule')} has no reason — a suppression nobody can audit`);
  }
  return { rules, problems };
}

// Every way the baselines of the tree at `root` break the rule, one line each. `files` is the walk of that tree.
export function baselineProblems(root: string, files = walk(root).files) {
  const problems: string[] = [];
  const fail = (m: string) => problems.push(m);
  const rel = (p: string) => shown(relative(root, p).split(sep).join('/'));

  const rootBaseline = join(root, BASELINE);
  const skillBaselines = files.filter(f => isSkillPath(rel(f)) && basename(f) === BASELINE);
  let rootRules: Map<string, NamedEntry> | null = null;
  try {
    const parsed = readBaseline(rootBaseline, rel);
    for (const p of parsed.problems) fail(p);
    rootRules = new Map(parsed.rules.filter((r): r is NamedEntry => Boolean(r.rule_id)).map(r => [r.rule_id.toLowerCase(), r]));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    fail(
      `${BASELINE} is missing from the repository root — a reader who scans the whole repository, which is what the plugin route installs, would get every known false positive with no reason attached, and the skill baselines would have nothing to agree with.`,
    );
  }

  if (!skillBaselines.some(f => rel(f).startsWith('skills/'))) {
    fail(
      `no ${BASELINE} under skills/ — a reader who scans the skill rather than the repository sees the findings and none of the reasons, and so does the SkillSpector workflow, which scans each skill with its own file.`,
    );
  }
  for (const path of skillBaselines) {
    const parsed = readBaseline(path, rel, { skill: true });
    for (const p of parsed.problems) fail(p);
    if (!rootRules) continue;
    for (const r of parsed.rules) {
      if (!r.rule_id) continue;
      const mirror = rootRules.get(r.rule_id.toLowerCase());
      if (!mirror) {
        fail(`${r.at}: ${shown(r.rule_id)} is suppressed here and not at the repository root — the two baselines disagree`);
        continue;
      }
      if (mirror.reason !== r.reason) {
        fail(`${r.at}: ${shown(r.rule_id)} gives a different reason here than ${rel(rootBaseline)} does — say it once, the same way`);
      }
      // A skill's entry is held to the root's one field at a time. Where the root
      // names no file, the skill may name one exact path; where it names one, the
      // skill names the same. Comparing the reason alone let one file suppress AR2
      // everywhere while the other suppressed it in one place, and called that
      // agreement.
      const wild = (v: string) => /[*?[]/.test(v);
      const neverBroader = "a skill entry may be narrower than the root's, never broader";
      const scope = (field: Field, word: string, exact: string, none: string) => {
        const here = r[field];
        const there = mirror[field];
        const say = (v: string | undefined) => (v === undefined ? none : shown(v));
        const line = (clause: string) => fail(`${r.at}: ${shown(r.rule_id!)} is ${word} ${say(here)} here and to ${say(there)} in ${rel(rootBaseline)} — ${clause}`);
        if (there !== undefined) {
          if (here !== there) line(neverBroader);
        } else if (here !== undefined && wild(here as string)) {
          line(`a narrowing of a rule-wide entry names ${exact}`);
        }
      };
      // Both lines print each glob through shown(): the root file sits outside
      // skills/, so the home-path rule never reads it, and the CI log is public.
      scope('file', 'narrowed to', 'one exact path', 'every file');
      // A message narrows the same way: the scanner suppresses a finding only
      // when its message, its finding text or its matched text matches.
      scope('message', 'matched to', 'one exact text', 'every message');
    }
  }
  return problems;
}
