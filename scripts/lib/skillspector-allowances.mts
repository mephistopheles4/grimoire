// The partial reads this repository has accepted from SkillSpector, read one
// way by every script that needs them.
//
// SkillSpector 2.11.1 and later run two deeper, bounded passes that 2.11.0 did
// not have, and each one gives up on some ordinary code and prose:
//
//   - `static_parse_limit`: the shell-aware destructive-command parser
//     (`static_patterns_tool_misuse`) followed a command past its fixed span.
//     Only that one check stops.
//   - `obfuscated_instruction_text`: the declared-marker pass, which undoes
//     "remove the marker x from this text" tricks, could not settle a
//     directive. It runs on top of the plain scan, so every check still reads
//     the plain text in full.
//
// Where a pass gives up, the scanner records a ledger exception and counts the
// file as partly read, and the gate fails on that, rightly: not-read is not
// clean. .skillspector-allowances.json at the repository root lists the files
// where a person has looked and accepted it, each keyed by skill, file, reason
// code and the exact checks. No entry pins the file's content: an edit to an
// accepted file leaves its entry standing, and the review of the merge is what
// reads that edit. docs/security/scanners.md has the argument and what that
// leaves open; issue #178 has the measurements.
//
// Three callers, one reader: scripts/check.mjs validates the file and the
// files it names, scripts/skillspector-gate.mts judges a JSON report against it, and
// scripts/skillspector-strip-suppressed.mts judges a SARIF report against it.
// Separate readers would read one file two ways.
//
// Every lookup below is a Map. Skill and file names come from pull requests and
// from scanner output, and a plain object keyed by `constructor` or
// `__proto__` answers a question nobody asked.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** One file the scanner may read in part, and why. */
export type Exception = { skill: string; path: string; reason_code: string; analyzers: string[]; reason: string };
/** One file that may refer to such a file, and how many findings that makes. */
export type Reference = { skill: string; from: string; target: string; count: number };
export type Allowances = { version: number; exceptions: Exception[]; references: Reference[] };
/** What a read gives: the allowances, or null, and what is wrong. */
export type ReadAllowances = { value: Allowances; problems: string[] } | { value: null; problems: string[] };
/** The fields of a scan's exception that are compared, as the report holds them. */
export type LedgerException = { path?: unknown; reason_code?: unknown; analyzers?: unknown; outcome?: unknown; fatal?: unknown; phase?: unknown };
/** An AE1 finding, reduced to the pair of files it names. */
export type Ae1 = { from: string | null; target: string | null; tagged: boolean };
/** A finding of the scanner's report, as far as it is read here. */
export type Issue = { id?: unknown; rule_id?: unknown; finding?: unknown; location?: { file?: unknown; start_line?: unknown } | null; tags?: unknown };

export const ALLOWANCES = '.skillspector-allowances.json';

// Only these two. Each one names a deeper pass that gave up while the plain
// scan read everything. Every other code — a deadline overrun, a bytecode-walk
// overrun, a missing reference, a file not read at all — stays red, so the
// allowance cannot drift into "accept any partial read".
export const REASON_CODES = new Set([
  'static_parse_limit',
  'obfuscated_instruction_text',
]);

// The AE1 finding text the scanner writes for a reference to a file it read in
// part. A later release that changes it no longer parses here, and the gate
// goes red rather than guess.
export const AE1_TEXT = /^(.+) \(partial\)$/;
export const AE1_TAG = 'target-disposition:partial';

const TOP_KEYS = ['version', 'exceptions', 'references'];
const EXCEPTION_KEYS = ['skill', 'path', 'reason_code', 'analyzers', 'reason'];
const REFERENCE_KEYS = ['skill', 'from', 'target', 'count'];

// A reason a stranger cannot read is no reason. These are the shapes a
// half-written entry takes.
const PLACEHOLDER = /^(?:todo|tbd|fixme|xxx|placeholder|reason|n\/?a|none|\.\.\.|…|-+)\b|<[^>]*>/i;

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const sameKeys = (o: object, keys: string[]) => {
  const have = Object.keys(o);
  return have.length === keys.length && keys.every(k => Object.hasOwn(o, k));
};

// A path as the report writes it: relative to the skill, forward slashes, no
// empty, `.` or `..` segment, no scheme, no leading slash.
export function isSkillPath(p: unknown): p is string {
  if (typeof p !== 'string' || !p || p.includes('\\') || p.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(p)) return false;
  return p.split('/').every(s => s && s !== '.' && s !== '..');
}

// One directory name under skills/.
export const isSkillName = (s: unknown): s is string => typeof s === 'string' && isSkillPath(s) && !s.includes('/');

// The skill an entry names: one directory name under skills/.
export const isEntrySkill = isSkillName;

// Where an entry's skill lives, for a message.
export const skillHome = (s: string) => `skills/${s}`;

export const exceptionKey = (e: Pick<Exception, 'skill' | 'path' | 'reason_code'>) => JSON.stringify([e.skill, e.path, e.reason_code]);
export const referenceKey = (r: Pick<Reference, 'skill' | 'from' | 'target'>) => JSON.stringify([r.skill, r.from, r.target]);

// Parse and validate the file's text. Never throws. A file with any problem is
// refused whole: `value` is null whenever `problems` is non-empty, so no caller
// can treat a broken file as an empty one.
export function parseAllowances(text: string, where = ALLOWANCES): ReadAllowances {
  const problems = [];
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { value: null, problems: [`${where} is not JSON: ${(e as Error).message}`] };
  }
  // Canonical form. JSON.parse keeps the last of two repeated keys and says
  // nothing, so the one way to refuse a repeat is to refuse every text that is
  // not the single way of writing what was parsed.
  const canonical = `${JSON.stringify(value, null, 2)}\n`;
  if (text.replace(/\r\n/g, '\n') !== canonical) {
    problems.push(
      `${where} is not in canonical form — it must equal JSON.stringify(parsed, null, 2) plus a newline, which also refuses a repeated key`,
    );
  }
  if (!isObject(value) || !sameKeys(value, TOP_KEYS)) {
    problems.push(`${where}: the top level must be an object with exactly the keys ${TOP_KEYS.join(', ')}`);
    return { value: null, problems };
  }
  if (value.version !== 1) problems.push(`${where}: "version" must be 1`);
  if (!Array.isArray(value.exceptions)) problems.push(`${where}: "exceptions" must be a list`);
  if (!Array.isArray(value.references)) problems.push(`${where}: "references" must be a list`);
  if (problems.length && !(Array.isArray(value.exceptions) && Array.isArray(value.references))) return { value: null, problems };

  const seenExceptions = new Map<string, number>();
  (value.exceptions as unknown[]).forEach((e: unknown, i: number) => {
    const at = `${where}: exceptions[${i}]`;
    if (!isObject(e) || !sameKeys(e, EXCEPTION_KEYS)) {
      problems.push(`${at} must have exactly the keys ${EXCEPTION_KEYS.join(', ')}`);
      return;
    }
    if (!isEntrySkill(e.skill)) problems.push(`${at}: "skill" must be one directory name under skills/`);
    if (!isSkillPath(e.path)) problems.push(`${at}: "path" must be relative to the skill, with forward slashes and no . or .. segment`);
    if (!REASON_CODES.has(e.reason_code as string)) {
      problems.push(`${at}: "reason_code" ${JSON.stringify(e.reason_code)} is not one of ${[...REASON_CODES].join(', ')}`);
    }
    if (!Array.isArray(e.analyzers) || !e.analyzers.length || !e.analyzers.every(a => typeof a === 'string' && a)) {
      problems.push(`${at}: "analyzers" must be a non-empty list of check names`);
    } else {
      const sorted = [...e.analyzers].sort();
      if (sorted.some((a, j) => a !== (e.analyzers as unknown[])[j])) problems.push(`${at}: "analyzers" must be sorted`);
      if (new Set(e.analyzers).size !== e.analyzers.length) problems.push(`${at}: "analyzers" must not repeat a check`);
    }
    if (typeof e.reason !== 'string' || !e.reason.trim() || PLACEHOLDER.test(e.reason.trim())) {
      problems.push(`${at}: "reason" must be a sentence a stranger can read, not empty and not a placeholder`);
    }
    const key = exceptionKey(e as Exception);
    if (seenExceptions.has(key)) problems.push(`${at} repeats exceptions[${seenExceptions.get(key)}] (same skill, path and reason code)`);
    else seenExceptions.set(key, i);
  });

  const seenReferences = new Map<string, number>();
  (value.references as unknown[]).forEach((r: unknown, i: number) => {
    const at = `${where}: references[${i}]`;
    if (!isObject(r) || !sameKeys(r, REFERENCE_KEYS)) {
      problems.push(`${at} must have exactly the keys ${REFERENCE_KEYS.join(', ')}`);
      return;
    }
    if (!isEntrySkill(r.skill)) problems.push(`${at}: "skill" must be one directory name under skills/`);
    if (!isSkillPath(r.from)) problems.push(`${at}: "from" must be relative to the skill, with forward slashes and no . or .. segment`);
    if (!isSkillPath(r.target)) problems.push(`${at}: "target" must be relative to the skill, with forward slashes and no . or .. segment`);
    if (!Number.isInteger(r.count) || (r.count as number) < 1) problems.push(`${at}: "count" must be a positive whole number`);
    const key = referenceKey(r as Reference);
    if (seenReferences.has(key)) problems.push(`${at} repeats references[${seenReferences.get(key)}] (same skill, from and target)`);
    else seenReferences.set(key, i);
    // A reference is accepted only to a file under an exception, so one that
    // names no such file can never match and only reads as an allowance.
    if (!(value.exceptions as unknown[]).some((e: unknown) => isObject(e) && e.skill === r.skill && e.path === r.target)) {
      problems.push(`${at}: target ${JSON.stringify(r.target)} in ${JSON.stringify(r.skill)} has no exception entry`);
    }
  });

  return problems.length ? { value: null, problems } : { value: value as Allowances, problems };
}

// Read and parse the file. A missing or unreadable file is a problem, never an
// empty allowance.
export function readAllowances(path: string, where = ALLOWANCES): ReadAllowances {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    return { value: null, problems: [`cannot read ${where}: ${(e as NodeJS.ErrnoException).code || (e as Error).message}`] };
  }
  return parseAllowances(text, where);
}

// The skill a label names. The workflow labels each scan `skills/<name>`, and
// only that shape says which skill's entries apply.
export function skillFromLabel(label: string | undefined): string | null {
  const m = /^skills\/([^/]+)$/.exec(label ?? '');
  return m && isSkillName(m[1]) ? m[1] : null;
}

const sortedEqual = (a: unknown, b: unknown[]) => {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  const s = [...a].sort();
  return s.every((x, i) => x === b[i]);
};

/**
 * Judge one scan of one skill against the allowance. Both reports go through
 * here, so the gate and the strip step apply the same rules.
 *
 * `exceptions` are the scanner's ledger exceptions, each read into
 * { path, reason_code, analyzers, outcome, fatal, phase }. `ae1` is every AE1
 * finding, each read into { from, target, tagged } — `target` null when its
 * text did not parse.
 *
 * Returns:
 *   - `acceptedExceptions`: indices into `exceptions` an entry accepts.
 *   - `acceptedFiles`: the files whose every exception is accepted.
 *   - `acceptedAe1`: indices into `ae1` an entry accepts.
 *   - `refusedAe1`: { index, why } for the rest.
 *   - `unused`: one line per entry for this skill that matched nothing.
 *   - `miscounted`: one line per reference whose count disagrees with the scan.
 */
export function judge(skill: string, { exceptions, ae1 }: { exceptions: LedgerException[]; ae1: Ae1[] }, allowances: Allowances) {
  const entries = new Map<string, { entry: Exception; used: boolean }>();
  for (const e of allowances.exceptions) if (e.skill === skill) entries.set(exceptionKey(e), { entry: e, used: false });
  const refs = new Map<string, { entry: Reference; seen: number[] }>();
  for (const r of allowances.references) if (r.skill === skill) refs.set(JSON.stringify([r.from, r.target]), { entry: r, seen: [] });

  const acceptedExceptions = new Set<number>();
  const byFile = new Map<string, boolean>();
  exceptions.forEach((x, i) => {
    const file = typeof x.path === 'string' ? x.path : null;
    let ok = false;
    if (file !== null && x.outcome === 'partial' && x.fatal === false && x.phase === 'static') {
      const hit = entries.get(exceptionKey({ skill, path: file, reason_code: x.reason_code as string }));
      if (hit && sortedEqual(x.analyzers, hit.entry.analyzers)) {
        hit.used = true;
        ok = true;
      }
    }
    if (ok) acceptedExceptions.add(i);
    // An exception with no path still counts against a file, one no real path
    // can equal: the NUL character never appears in a path the scanner writes,
    // so that file is never an accepted one.
    const k = file ?? '\u{0}unknown';
    byFile.set(k, (byFile.get(k) ?? true) && ok);
  });
  const acceptedFiles = new Set([...byFile].filter(([, ok]) => ok).map(([f]) => f));

  const refusedAe1 = [];
  ae1.forEach((f, i) => {
    if (!f.tagged) return refusedAe1.push({ index: i, why: `it is not tagged ${AE1_TAG}` });
    if (f.target === null) return refusedAe1.push({ index: i, why: 'its text does not parse as a reference to a partly read file' });
    if (!acceptedFiles.has(f.target)) return refusedAe1.push({ index: i, why: `its target ${f.target} is not a file the allowance accepts in this scan` });
    const ref = refs.get(JSON.stringify([f.from, f.target]));
    if (!ref) return refusedAe1.push({ index: i, why: `no references entry names ${f.from} to ${f.target}` });
    ref.seen.push(i);
  });
  // A count that disagrees refuses every finding of the pair, not the extra
  // ones: which of them is "the new one" is not something the report says.
  const acceptedAe1 = new Set<number>();
  const unused = [];
  const miscounted = [];
  for (const { entry, seen } of refs.values()) {
    if (!seen.length) {
      unused.push(`references entry ${entry.from} -> ${entry.target} matched no AE1 finding the allowance accepts`);
    } else if (seen.length !== entry.count) {
      miscounted.push(`references entry ${entry.from} -> ${entry.target} expects ${entry.count} AE1 finding(s) and the scan has ${seen.length}`);
      for (const i of seen) refusedAe1.push({ index: i, why: `the pair has ${seen.length} finding(s) and its entry expects ${entry.count}` });
    } else {
      for (const i of seen) acceptedAe1.add(i);
    }
  }
  for (const { entry, used } of entries.values()) {
    if (!used) unused.push(`exception entry ${entry.path} (${entry.reason_code}) matched no ledger exception`);
  }
  refusedAe1.sort((a, b) => a.index - b.index);
  return { acceptedExceptions, acceptedFiles, acceptedAe1, refusedAe1, unused, miscounted };
}

// One JSON-report AE1 finding, read for `judge`.
export function readJsonAe1(issue: Issue): Ae1 {
  const m = AE1_TEXT.exec(typeof issue.finding === 'string' ? issue.finding : '');
  return {
    from: typeof issue.location?.file === 'string' ? issue.location.file : null,
    target: m ? m[1] : null,
    tagged: Array.isArray(issue.tags) && issue.tags.includes(AE1_TAG),
  };
}

export const isAe1 = (issue: unknown): issue is Issue => isObject(issue) && (issue.id ?? issue.rule_id) === 'AE1';

// The existence checks, for scripts/check.mjs. `hasFile(skill, path)` says
// whether the skill holds that file; `isSkill(skill)` says whether
// skills/<skill>/SKILL.md exists. Injected, so this module reads no tree of its
// own.
export function checkAgainstTree(allowances: Allowances, { isSkill, hasFile }: { isSkill: (skill: string) => boolean; hasFile: (skill: string, path: string) => boolean }) {
  const problems: string[] = [];
  allowances.exceptions.forEach((e: Pick<Exception, 'skill' | 'path' | 'reason_code'>, i) => {
    const at = `${ALLOWANCES}: exceptions[${i}] (${e.skill}/${e.path}, ${e.reason_code})`;
    if (!isSkill(e.skill)) return problems.push(`${at}: ${skillHome(e.skill)}/ has no SKILL.md`);
    if (!hasFile(e.skill, e.path)) problems.push(`${at}: ${skillHome(e.skill)}/${e.path} does not exist`);
  });
  allowances.references.forEach((r: Pick<Reference, 'skill' | 'from' | 'target'>, i) => {
    const at = `${ALLOWANCES}: references[${i}] (${r.skill}: ${r.from} -> ${r.target})`;
    if (!isSkill(r.skill)) return problems.push(`${at}: ${skillHome(r.skill)}/ has no SKILL.md`);
    if (!hasFile(r.skill, r.from)) problems.push(`${at}: ${skillHome(r.skill)}/${r.from} does not exist`);
    if (!hasFile(r.skill, r.target)) problems.push(`${at}: ${skillHome(r.skill)}/${r.target} does not exist`);
  });
  return problems;
}

// Rule 7b of scripts/check.mjs, but for the notice of what changed: the allowance file in this tree, with every problem of
// its format and of the files it names.
export function heldAllowances(root: string): ReadAllowances {
  const read = readAllowances(join(root, ALLOWANCES));
  if (!read.value) return read;
  const skillDir = (s: string) => join(root, 'skills', s);
  const problems = checkAgainstTree(read.value, {
    isSkill: s => existsSync(join(skillDir(s), 'SKILL.md')),
    hasFile: (s, p) => statSync(join(skillDir(s), ...p.split('/')), { throwIfNoEntry: false })?.isFile() ?? false,
  });
  return { value: read.value, problems: [...read.problems, ...problems] };
}

// What changed against the base: entries added, removed or with changed
// checks, and references added, removed or recounted.
// `before` may be null when the base has no file.
export function diffAllowances(before: Allowances | null, after: Allowances) {
  const lines = [];
  const index = <T,>(list: T[] | undefined, key: (x: T) => string) => new Map((list ?? []).map(x => [key(x), x]));
  const was = index(before?.exceptions, exceptionKey);
  const now = index(after.exceptions, exceptionKey);
  for (const [k, e] of now) {
    const old = was.get(k);
    if (!old) lines.push(`added exception ${e.skill}/${e.path} (${e.reason_code})`);
    else if (!sortedEqual(old.analyzers, e.analyzers)) lines.push(`changed the checks on exception ${e.skill}/${e.path} (${e.reason_code})`);
  }
  for (const [k, e] of was) if (!now.has(k)) lines.push(`removed exception ${e.skill}/${e.path} (${e.reason_code})`);
  const wasR = index(before?.references, referenceKey);
  const nowR = index(after.references, referenceKey);
  for (const [k, r] of nowR) {
    const old = wasR.get(k);
    if (!old) lines.push(`added reference ${r.skill}: ${r.from} -> ${r.target} (${r.count})`);
    else if (old.count !== r.count) lines.push(`recounted reference ${r.skill}: ${r.from} -> ${r.target} (${old.count} to ${r.count})`);
  }
  for (const [k, r] of wasR) if (!nowR.has(k)) lines.push(`removed reference ${r.skill}: ${r.from} -> ${r.target}`);
  return lines;
}
