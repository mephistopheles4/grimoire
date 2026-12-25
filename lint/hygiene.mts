// The test-hygiene plugin (GRIM-554): rules in ESLint's shape, which Oxlint loads as a JS plugin (GRIM-686), for what the
// pact's no-restricted-* selectors (lint/pact-selectors.mjs) cannot express, because a selector sees neither a name's value nor a string's text. Each rule
// runs on Oxlint's parse and scope analysis. lint/oxlint.config.mts maps each check to its rule here or to a selector.
//
// Oxlint runs this file in a process of its own, so what the recorder finds goes to a file that lint/check.mts reads.
//
// Each message starts `test-hygiene/<family>:`, the family lint/check.mts counts, and ends with its NEXT: step.
import { appendFileSync } from 'node:fs';

// Oxlint's own types are not in this tree (the lint is locked in tests/container/lint/), so its parts keep the shapes read here.
/** A node of the syntax tree. Each kind has its own fields, and the code asks for `type` before it reads one. */
type AstNode = any;
/** A name in a scope, with where it is defined and used. */
type Variable = any;
type ScopeOf = (node: AstNode) => any;
type Context = { report: (finding: { node: AstNode; message: string }) => void; sourceCode: any; filename: string; cwd: string; options: any[] };
/** A piece of a path: its text, `null` for a folder the test made, text that only starts a path, or a name another file exports. */
export type Piece = string | null | { start: string; from?: undefined; name?: undefined } | { start?: undefined; from: string; name: string };
/** What one linted file reads, and what it gives and takes that another file's reads go through. */
export type FileRecord = {
  reads: { line: number; names: Piece[] }[];
  helpers: Set<string>;
  imports: Map<string, { from: string; imported: string }>;
  calls: { line: number; name: string; names: Piece[] }[];
  values: Map<string, Piece[]>;
  /** The comments that try to set a rule, for Oxlint or for ESLint. */
  directives: { line: number; text: string }[];
};

/** The least a deadline may be: it ends a hang, and no slow machine meets it. */
export const LONG_MS = 60_000;

export const NEXT = {
  timer: 'Wait for the event with until, untilEnded or comes from brigade/service/wait.mts, or put the code on a mocked clock with mock.timers.',
  stopwatch: 'Count the work, or wait for the event with until; never time it.',
  limit: "Check the order of events or a count of work, not a duration; a hang is ended by until's one deadline.",
  deadline: `Give the shared wait no time of its own, and an answer at least ${LONG_MS} ms; a hang is ended by HANG_MS.`,
  timeout: `Drop the timeout, or give one of at least ${LONG_MS} ms that only ends a hang; a child run with spawnSync, execFileSync or execSync takes such a timeout.`,
  copy: 'Import the helper from brigade/service/wait.mts instead of writing a copy.',
  comment: 'Take the comment out and fix what it hides; no comment lifts a rule.',
  source: "Run the code and check what comes of it (CONTRIBUTING.md, \"Test what the code does\"); if only the text can show the rule, ask the owner for a yes to this pair by name before adding it to lint/reads-source.mts.",
};
export const say = (family: keyof typeof NEXT, what: string) => `test-hygiene/${family}: ${what}. NEXT: ${NEXT[family]}`;

const TIMER_NAMES = new Set(['setTimeout', 'setInterval']);
const TIMERS_MODULE = /^(?:node:)?timers(?:\/promises)?$/;
const SHARED_WAITS = ['until', 'untilEnded', 'comes'];
const COPIES = new Set([...SHARED_WAITS, 'shortTmp']);
const PATIENCE = new Set(['ask', 'say', 'within', 'raced']);
const BLOCKING = new Set(['spawnSync', 'execFileSync', 'execSync']);
const ALL_CAPS = /^[A-Z][A-Z\d_]*$/;

/** The node with TypeScript's wrappers taken off: `x as T`, `x!`, `<T>x`, `x satisfies T`. */
const bare = (node: AstNode): AstNode => (node && /^TS(?:As|NonNull|TypeAssertion|Satisfies)Expression$/.test(node.type) ? bare(node.expression) : node?.type === 'ChainExpression' ? bare(node.expression) : node);
const nameOf = (node: AstNode) => (node?.type === 'Identifier' ? node.name : undefined);
const propOf = (node: AstNode) => (node?.type === 'MemberExpression' && !node.computed ? node.property.name : undefined);
const isMember = (node: AstNode, object: string, property: string) => node?.type === 'MemberExpression' && !node.computed && nameOf(node.object) === object && node.property.name === property;
const isString = (node: AstNode) => node?.type === 'Literal' && typeof node.value === 'string';
const textOf = (node: AstNode) => (isString(node) ? node.value : node?.type === 'TemplateLiteral' ? node.quasis.map((q: AstNode) => q.value.cooked ?? q.value.raw).join('') : undefined);

/** Whether this Identifier is a name used as a value, not a key, a field after a dot or a declaration's label. */
function isReference(node: AstNode) {
  const p = node.parent;
  if (!p) return true;
  if ((p.type === 'Property' || p.type === 'PropertyDefinition' || p.type === 'MethodDefinition') && p.key === node && !p.computed && !p.shorthand) return false;
  if (p.type === 'MemberExpression' && p.property === node && !p.computed) return false;
  if (/^TS/.test(p.type) && p.type !== 'TSAsExpression' && p.type !== 'TSNonNullExpression' && p.type !== 'TSSatisfiesExpression') return false;
  return true;
}

/** A read of the clock: `Date.now()`, `+new Date()`, `new Date().getTime()` or `.valueOf()`. */
function isNow(node: AstNode) {
  const n = bare(node);
  if (n?.type === 'CallExpression' && n.arguments.length === 0) {
    if (isMember(n.callee, 'Date', 'now')) return true;
    const c = n.callee;
    if (c.type === 'MemberExpression' && !c.computed && /^(?:getTime|valueOf)$/.test(c.property.name) && isNewDate(c.object)) return true;
  }
  return n?.type === 'UnaryExpression' && n.operator === '+' && isNewDate(n.argument);
}
const isNewDate = (node: AstNode) => bare(node)?.type === 'NewExpression' && nameOf(bare(node).callee) === 'Date' && bare(node).arguments.length === 0;

/** A name or a chain of fields, such as `started` or `call.at`, that is no constant like `HOUR`. */
function isMark(node: AstNode): boolean {
  const n = bare(node);
  if (n?.type === 'Identifier') return !ALL_CAPS.test(n.name);
  return n?.type === 'MemberExpression' && !n.computed && (bare(n.object).type === 'Identifier' || bare(n.object).type === 'MemberExpression') && isMark(n.object) !== false;
}

/** The number an expression comes to, through a product or a `const` of the file; undefined for any other. */
function numberOf(node: AstNode, scopeOf: ScopeOf, seen: Set<AstNode> = new Set()): number | undefined {
  const n = bare(node);
  if (n?.type === 'Literal' && typeof n.value === 'number') return n.value;
  if (n?.type === 'BinaryExpression' && n.operator === '*') {
    const a = numberOf(n.left, scopeOf, seen);
    const b = numberOf(n.right, scopeOf, seen);
    return a === undefined || b === undefined ? undefined : a * b;
  }
  if (n?.type === 'Identifier' && !seen.has(n)) {
    const v = variableOf(n, scopeOf);
    const def = v?.defs.find((d: AstNode) => d.type === 'Variable' && d.parent?.kind === 'const' && d.node.init);
    return def ? numberOf(def.node.init, scopeOf, new Set([...seen, n])) : undefined;
  }
  return undefined;
}

/** The variable a name refers to, where scope analysis finds one. */
function variableOf(id: AstNode, scopeOf: ScopeOf) {
  for (let scope = scopeOf(id); scope; scope = scope.upper) {
    const v = scope.set.get(id.name);
    if (v) return v;
  }
  return undefined;
}

const visit = (node: AstNode, fn: (node: AstNode) => unknown, skipFunctions = false) => {
  if (!node || typeof node.type !== 'string') return;
  if (fn(node) === false) return;
  if (skipFunctions && /Function/.test(node.type)) return;
  for (const [key, value] of Object.entries<any>(node)) {
    if (key === 'parent') continue;
    if (Array.isArray(value)) for (const one of value) visit(one, fn, skipFunctions);
    else if (value && typeof value.type === 'string') visit(value, fn, skipFunctions);
  }
};

const rule = (create: (context: Context) => Record<string, (node: AstNode) => void>, description: string) => ({ meta: { type: 'problem', docs: { description }, schema: false }, create });

/** Rule 1, beyond the selectors: a timer by any spelling, in code or in a program a test writes as text. */
const timer = rule((context: Context) => {
  const report = (node: AstNode, what: string) => context.report({ node, message: say('timer', what) });
  return {
    Identifier(node: AstNode) {
      if (!isReference(node)) return;
      if (TIMER_NAMES.has(node.name)) return report(node, node.name);
      if (node.name === 'Atomics' || node.name === 'scheduler') return report(node, node.name);
      if (node.name === 'globalThis' || node.name === 'global') {
        const p = node.parent;
        if (p.type === 'MemberExpression' && p.object === node && !p.computed) return;
        // mock.method may have it, to count a timer's calls.
        if (p.type === 'CallExpression' && p.arguments[0] === node && propOf(p.callee) === 'method' && /(?:^|\.)mock$/.test(context.sourceCode.getText(p.callee.object))) return;
        return report(node, 'the global object handed on whole');
      }
    },
    MemberExpression(node: AstNode) {
      const prop = node.computed ? textOf(node.property) : node.property.name;
      if (!TIMER_NAMES.has(prop)) {
        if (isMember(node, 'AbortSignal', 'timeout')) report(node, 'AbortSignal.timeout');
        return;
      }
      // A made-up window or clock may have timers of its own.
      if (!node.computed && (nameOf(node.object) === 'window' || nameOf(node.object) === 'clock')) return;
      report(node, `${prop} off an object`);
    },
    Literal(node: AstNode) {
      if (!isString(node)) return;
      if (TIMERS_MODULE.test(node.value)) return report(node, 'the timers module');
      programText(node, node.value);
    },
    TemplateLiteral(node: AstNode) {
      if (node.parent?.type === 'TaggedTemplateExpression' && node.parent.quasi === node && nameOf(node.parent.tag) === 'String') return;
      programText(node, textOf(node));
    },
  };
  function programText(node: AstNode, text: string) {
    // A program that stays alive on an interval that does nothing waits for nothing.
    const program = text.replace(/\bsetInterval\(\(\) => \{\}, \d+\)/g, '');
    if (/\b(?:setTimeout|setInterval)\s*\([^]*?,\s*[\d_]+\s*\)/.test(program) || /\b(?:sleep|Start-Sleep|usleep)\s+(?:-\w+\s+)?[\d.]+|\btime\.sleep\(/.test(program)) report(node, 'a timer in a program written as text');
  }
}, 'No timer, by any spelling, in code or in program text.');

/** Rule 2, beyond the selectors: a stopwatch by any spelling, and the clock handed on uncalled. */
const stopwatch = rule((context: Context) => {
  const report = (node: AstNode, what: string) => context.report({ node, message: say('stopwatch', what) });
  return {
    Identifier(node: AstNode) {
      if (node.name === 'hrtime') report(node, 'hrtime');
    },
    MemberExpression(node: AstNode) {
      if (node.computed) return;
      if (node.property.name === 'now' && (nameOf(node.object) === 'performance' || propOf(node.object) === 'performance')) return report(node, 'performance.now');
      if (node.property.name === 'timeStamp') return report(node, 'timeStamp');
      if (isMember(node, 'Date', 'now')) {
        const p = node.parent;
        if (p.type === 'CallExpression' && p.callee === node) return;
        if (p.type === 'MemberExpression' && p.object === node && propOf(p) === 'mock') return;
        report(node, 'Date.now handed on uncalled');
      }
    },
  };
}, 'No stopwatch, and the clock never handed on uncalled.');

/** Rule 3: no limit on elapsed time, kept in a name or a field or not, and no read of the clock compared with a moment. */
const limit = rule((context: Context) => {
  const reads = new Set();
  const kept = new Set();
  const compared: AstNode[] = [];
  const expected: AstNode[] = [];
  const elapsed = (node: AstNode): boolean => {
    const n = bare(node);
    if (n?.type === 'CallExpression' && n.callee.type === 'MemberExpression' && nameOf(n.callee.object) === 'Math' && n.arguments.length) return elapsed(n.arguments[0]);
    if (n?.type !== 'BinaryExpression' || n.operator !== '-') return false;
    if (isNow(n.left) && isMark(n.right)) return true;
    return reads.size > 1 && reads.has(nameOf(bare(n.left))) && reads.has(nameOf(bare(n.right)));
  };
  const timed = (node: AstNode) => {
    const n = bare(node);
    return elapsed(n) || (n?.type === 'Identifier' && kept.has(n.name)) || (n?.type === 'MemberExpression' && !n.computed && kept.has(n.property.name));
  };
  const endsWithNow = (node: AstNode): boolean => {
    const n = bare(node);
    return isNow(n) || (n?.type === 'BinaryExpression' && /^[-+]$/.test(n.operator) && endsWithNow(n.right));
  };
  const keep = (name: string | undefined, value: AstNode) => {
    if (name && elapsed(value)) kept.add(name);
  };
  return {
    VariableDeclarator(node: AstNode) {
      if (isNow(node.init) && nameOf(node.id)) reads.add(node.id.name);
    },
    AssignmentExpression(node: AstNode) {
      if (isNow(node.right) && nameOf(node.left)) reads.add(node.left.name);
    },
    BinaryExpression(node: AstNode) {
      if (/^[<>]=?$/.test(node.operator)) compared.push(node);
    },
    CallExpression(node: AstNode) {
      if (/^toBe(?:Less|Greater)Than(?:OrEqual)?$/.test(propOf(node.callee) ?? '')) {
        const expectCall = bare(node.callee.object);
        if (expectCall?.type === 'CallExpression' && nameOf(expectCall.callee) === 'expect') expected.push(expectCall);
      }
    },
    'Program:exit'() {
      // Names and fields are kept once every read of the clock is known, as a kept name may come before its use.
      visit(context.sourceCode.ast, (node: AstNode) => {
        if (node.type === 'VariableDeclarator') keep(nameOf(node.id), node.init);
        if (node.type === 'AssignmentExpression') keep(nameOf(node.left) ?? propOf(node.left), node.right);
        if (node.type === 'Property' && !node.computed) keep(nameOf(node.key), node.value);
      });
      for (const node of compared) {
        if (timed(node.left) || timed(node.right)) context.report({ node, message: say('limit', 'a limit on elapsed time') });
        else if (endsWithNow(node.left) || isNow(node.right)) context.report({ node, message: say('limit', 'a moment compared with the clock') });
      }
      for (const node of expected) if (node.arguments.some(timed)) context.report({ node, message: say('limit', 'a limit on elapsed time') });
    },
  };
}, 'No limit on elapsed time, and no wait by the clock.');

/** Rule 4: the shared waits take no time, and an answer's patience is no less than LONG_MS. */
const deadline = rule((context: Context) => {
  const scopeOf = (node: AstNode) => context.sourceCode.getScope(node);
  const waits = new Set(SHARED_WAITS);
  return {
    ImportSpecifier(node: AstNode) {
      const imported = node.imported.name ?? node.imported.value;
      if (SHARED_WAITS.includes(imported)) waits.add(node.local.name);
    },
    CallExpression(node: AstNode) {
      const name = nameOf(node.callee);
      if (!name) return;
      if (waits.has(name) && node.arguments.length > 2) context.report({ node, message: say('deadline', `${name} given a time`) });
      if (PATIENCE.has(name) && node.arguments.slice(1).some((one: AstNode) => numberOf(one, scopeOf)! < LONG_MS)) context.report({ node, message: say('deadline', `an answer that must come in under ${LONG_MS} ms`) });
    },
  };
}, 'No deadline of its own.');

/** Rule 5: no `timeout:` under LONG_MS, and no child this program stands still for without one. */
const timeout = rule((context: Context) => {
  const scopeOf = (node: AstNode) => context.sourceCode.getScope(node);
  return {
    Property(node: AstNode) {
      if (node.computed || node.parent.type !== 'ObjectExpression') return;
      if ((nameOf(node.key) ?? (isString(node.key) ? node.key.value : undefined)) !== 'timeout') return;
      // A hook in a harness's settings is a command with a limit in seconds, which no test runs by.
      if (node.parent.properties.some((p: AstNode) => p.type === 'Property' && nameOf(p.key) === 'type' && isString(p.value) && p.value.value === 'command')) return;
      if (numberOf(node.value, scopeOf)! < LONG_MS) context.report({ node, message: say('timeout', `a timeout under ${LONG_MS} ms`) });
    },
    CallExpression(node: AstNode) {
      if (!BLOCKING.has(nameOf(node.callee))) return;
      let timed = false;
      for (const arg of node.arguments) visit(arg, (n: AstNode) => {
        if (nameOf(n) === 'timeout') timed = true;
      });
      if (!timed) context.report({ node, message: say('timeout', 'an untimed child that this program stands still for') });
    },
  };
}, 'No short timeout, and no untimed child.');

/** Rule 6: no copy of a shared helper. */
const copy = rule((context: Context) => ({
  'FunctionDeclaration, VariableDeclarator'(node: AstNode) {
    if (COPIES.has(nameOf(node.id))) context.report({ node, message: say('copy', `a copy of ${node.id.name}`) });
  },
}), 'No copy of until, untilEnded, comes or shortTmp.');

// --- Rule 7: the reads of files, recorded for lint/check.mts, which resolves them across files. ---

const READS = new Set(['readFile', 'readFileSync', 'createReadStream']);
const LIST_CALLS = /^(?:map|flatMap|forEach|filter|some|every|find)$/;
const OWN_FOLDER = new Set(['mkdtemp', 'mkdtempSync', 'shortTmp', 'tmpdir']);
const NO_PATH_CALLS = /^(?:require|import|run|spawn\w*)$/;
const isFunction = (node: AstNode) => /^(?:ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(bare(node)?.type ?? '');

/**
 * The names a path is made of: each string, and what each name it uses was last given before that place. A function,
 * or a value a module, a run or a spawn gives, is no path. A value made in a folder the test made is null: no shipped file.
 * `start` marks the names of a path that only starts at a file, as `dirname(script)` or `join(script, '..')` do.
 */
function piecesOf(node: AstNode, scopeOf: ScopeOf, seen: Set<Variable> = new Set()): Piece[] {
  const out: Piece[] = [];
  const add = (names: Piece[], start: boolean) => out.push(...(start ? names.map((one: AstNode) => (one === null ? null : { start: one })) : names));
  // A synthetic node from entryOf has no range; walk it all the same.
  const walk = (n: AstNode, start = false) => {
    n = bare(n);
    if (!n || isFunction(n)) return;
    if (isString(n)) return add([n.value], start);
    if (n.type === 'TemplateLiteral') {
      add([n.quasis.map((q: AstNode) => q.value.cooked ?? '').join('')], start);
      for (const e of n.expressions) walk(e, start);
      return;
    }
    if (n.type === 'Identifier') return add(valueOf(n, scopeOf, seen), start);
    if (n.type === 'MemberExpression') return walk(n.object, start);
    if (n.type === 'CallExpression' || n.type === 'NewExpression') {
      const callee = nameOf(n.callee) ?? propOf(n.callee);
      if (OWN_FOLDER.has(callee)) return out.push(null);
      if (NO_PATH_CALLS.test(callee ?? '')) return;
      if (callee === 'dirname') return n.arguments.forEach((a: AstNode) => walk(a, true));
      // A value a function of this file makes names the files that function reads.
      const made = nameOf(n.callee) ? variableOf(n.callee, scopeOf) : undefined;
      const fn = made?.defs.map((d: AstNode) => (d.type === 'FunctionName' ? d.node : d.type === 'Variable' && isFunction(d.node.init) ? bare(d.node.init) : null)).find(Boolean);
      if (fn && !seen.has(made)) {
        visit(fn.body, (inner: AstNode) => {
          if (inner.type === 'CallExpression' && (READS.has(nameOf(inner.callee)) || READS.has(propOf(inner.callee)))) out.push(...inner.arguments.flatMap((a: AstNode) => piecesOf(a, scopeOf, new Set([...seen, made]))));
        });
      }
      // What a list's callback looks for, such as `c => c.name === 'head-chef'`, names a folder, never the file.
      if (LIST_CALLS.test(propOf(n.callee) ?? '')) for (const a of n.arguments.filter(isFunction)) visit(bare(a).body, (inner: AstNode) => {
        if (isString(inner)) out.push({ start: inner.value });
      });
      n.arguments.forEach((a: AstNode, i: number) => walk(a, start || (isString(n.arguments[i + 1]) && n.arguments[i + 1].value === '..')));
      if (n.callee.type === 'MemberExpression') walk(n.callee.object, start);
      return;
    }
    if (n.type === 'ImportExpression') return;
    for (const [key, value] of Object.entries<any>(n)) {
      if (key === 'parent') continue;
      if (Array.isArray(value)) value.forEach(v => v && typeof v.type === 'string' && walk(v, start));
      else if (value && typeof value.type === 'string') walk(value, start);
    }
  };
  walk(node);
  return out;
}

/**
 * The value a name in a pattern takes from a list: in `[key, value]` over `Object.entries(X)` the key is one of X's keys and
 * the value one of its values; in any other pattern, nothing the scan can follow (null).
 */
function entryOf(pattern: AstNode, name: AstNode, list: AstNode, scopeOf: ScopeOf) {
  const l = bare(list);
  const kind = l?.type === 'CallExpression' && nameOf(l.callee.object) === 'Object' ? propOf(l.callee) : undefined;
  if (pattern?.type !== 'ArrayPattern' || !/^(?:entries|keys)$/.test(kind ?? '') || !l.arguments[0]) return null;
  const at = pattern.elements.indexOf(name);
  const objectOf = (node: AstNode): AstNode => {
    const n = bare(node);
    if (n?.type === 'Identifier') return bare(variableOf(n, scopeOf)?.defs.find((d: AstNode) => d.type === 'Variable' && d.node.init)?.node.init);
    if (n?.type === 'MemberExpression' && !n.computed) {
      const o = objectOf(n.object);
      const p = o?.type === 'ObjectExpression' ? o.properties.find((q: AstNode) => q.type === 'Property' && !q.computed && nameOf(q.key) === n.property.name) : undefined;
      return bare(p?.value);
    }
    return n;
  };
  const object = objectOf(l.arguments[0]);
  if (object?.type !== 'ObjectExpression') return null;
  const props = object.properties.filter((p: AstNode) => p.type === 'Property');
  if (at === 0) return { type: 'ArrayExpression', elements: props.map((p: AstNode) => (isString(p.key) ? p.key : { type: 'Literal', value: nameOf(p.key) ?? '' })) };
  return at === 1 && kind === 'entries' ? { type: 'ArrayExpression', elements: props.map((p: AstNode) => p.value) } : null;
}

/** What a name was last given before this place: a const, a let, a later assignment, a loop over a list, a list's callback. */
function valueOf(id: AstNode, scopeOf: ScopeOf, seen: Set<Variable>): Piece[] {
  const v = variableOf(id, scopeOf);
  if (!v || seen.has(v)) return [];
  const next = new Set([...seen, v]);
  const writes: { at: number; value: AstNode }[] = [];
  for (const def of v.defs) {
    if (def.type === 'Variable') {
      const loop = def.parent?.parent;
      if (def.node.init) writes.push({ at: def.node.range[0], value: def.node.id === def.name ? def.node.init : entryOf(def.node.id, def.name, def.node.init, scopeOf) });
      else if (loop?.type === 'ForOfStatement' && loop.left === def.parent) writes.push({ at: def.node.range[0], value: def.node.id === def.name ? loop.right : entryOf(def.node.id, def.name, loop.right, scopeOf) });
    }
    if (def.type === 'Parameter') {
      const fn = def.node;
      const call = fn.parent;
      if (call?.type === 'CallExpression' && call.arguments[0] === fn && LIST_CALLS.test(propOf(call.callee) ?? '')) writes.push({ at: fn.range[0], value: fn.params[0] === def.name ? call.callee.object : entryOf(fn.params[0], def.name, call.callee.object, scopeOf) });
    }
    // A name another module gives: lint/check.mts takes its value from that module's record.
    if (def.type === 'ImportBinding') {
      const s = def.node;
      return [{ from: def.parent.source.value, name: s.type === 'ImportSpecifier' ? (s.imported.name ?? s.imported.value) : s.type === 'ImportDefaultSpecifier' ? 'default' : '*' }];
    }
  }
  for (const ref of v.references) if (ref.writeExpr && ref.isWrite() && !ref.init) writes.push({ at: ref.identifier.range[0], value: ref.writeExpr });
  const last = writes.filter(w => w.at < id.range[0]).sort((a, b) => b.at - a.at)[0] ?? writes.sort((a, b) => a.at - b.at)[0];
  if (!last?.value) return [];
  if (isFunction(last.value)) return [];
  let noPath = false;
  visit(last.value, (n: AstNode) => {
    if ((n.type === 'CallExpression' && NO_PATH_CALLS.test(nameOf(n.callee) ?? '')) || n.type === 'ImportExpression') noPath = true;
  }, true);
  if (noPath) return [];
  return piecesOf(last.value, scopeOf, next);
}

// The comments ESLint takes as directives, and the ones Oxlint obeys. A line comment sets nothing in ESLint but for one line.
const BLOCK_DIRECTIVE = /^(?:eslint(?:-env|-enable|-disable(?:(?:-next)?-line)?)?|exported|globals?)(?:\s|$)/;
const LINE_DIRECTIVE = /^eslint-disable-(?:next-)?line(?:\s|$)/;
// Oxlint passes over white space that `trim` keeps, such as U+0085, so any sign may stand before its word.
const OXLINT_DIRECTIVE = /^\W*oxlint-(?:disable|enable)/;
const isDirective = ({ type, value }: AstNode) => type !== 'Shebang' && (OXLINT_DIRECTIVE.test(value) || (type === 'Line' ? LINE_DIRECTIVE : BLOCK_DIRECTIVE).test(value.trim()));

/** The records a run wrote, by file, each path from the folder the run was started in. */
export function recordsIn(text: string): Map<string, FileRecord> {
  return new Map(text.split('\n').filter(Boolean).map(line => {
    const { rel, helpers, imports, values, ...rest } = JSON.parse(line);
    return [rel, { ...rest, helpers: new Set(helpers), imports: new Map(imports), values: new Map(values) }];
  }));
}

/**
 * A rule that reports nothing: for each file it records the reads of files there (with the names their paths are made of),
 * the helpers it exports that read a path they are given, and the calls of helpers it imports. lint/check.mts resolves
 * them against the shipped files and READS_SOURCE. It records the comments that try to set a rule as well: Oxlint obeys
 * `oxlint-disable`, so a rule that reported one could be silenced by it, and a record cannot. Each record is a line of
 * JSON added to the file the rule's option names; a file with no record was not linted.
 */
const record = rule((context: Context) => {
  const rel = context.filename.slice(context.cwd.length + 1).split(/[\\/]/).join('/');
  const scopeOf = (node: AstNode) => context.sourceCode.getScope(node);
  const kept: FileRecord = { reads: [], helpers: new Set(), imports: new Map(), calls: [], values: new Map(), directives: [] };
  const reads = new Set(READS);
  const isRead = (node: AstNode) => reads.has(nameOf(node.callee)) || READS.has(propOf(node.callee));
  const helpers = new Map();
  const found: AstNode[] = [];
  return {
    ImportDeclaration(node: AstNode) {
      const from = node.source.value;
      for (const s of node.specifiers) {
        const imported = s.type === 'ImportSpecifier' ? (s.imported.name ?? s.imported.value) : s.type === 'ImportDefaultSpecifier' ? 'default' : '*';
        if (READS.has(imported)) reads.add(s.local.name);
        if (from.startsWith('.')) kept.imports.set(s.local.name, { from, imported });
      }
    },
    VariableDeclarator(node: AstNode) {
      const init = bare(node.init);
      if (nameOf(node.id) && init && (READS.has(nameOf(init)) || READS.has(propOf(init)))) reads.add(node.id.name);
      if (node.id.type === 'ObjectPattern') for (const p of node.id.properties) if (p.type === 'Property' && READS.has(nameOf(p.key)) && nameOf(p.value)) reads.add(p.value.name);
    },
    CallExpression(node: AstNode) {
      found.push(node);
    },
    'Program:exit'() {
      // A helper around a read is a read: a function whose read takes its path from the function's own parameters.
      visit(context.sourceCode.ast, (n: AstNode) => {
        const fn = n.type === 'FunctionDeclaration' ? n : n.type === 'VariableDeclarator' && isFunction(n.init) ? bare(n.init) : null;
        const name = n.type === 'FunctionDeclaration' ? nameOf(n.id) : nameOf(n.id);
        if (!fn || !name) return;
        const params = new Set(fn.params.flatMap((p: AstNode) => (nameOf(p) ? [p.name] : nameOf(p.left) ? [p.left.name] : [])));
        let wraps = false;
        visit(fn.body, (inner: AstNode) => {
          if (inner.type === 'CallExpression' && isRead(inner)) visit({ type: 'X', a: inner.arguments }, (a: AstNode) => {
            if (a.type === 'Identifier' && params.has(a.name)) wraps = true;
          });
        });
        if (wraps) helpers.set(name, fn);
      });
      for (const name of helpers.keys()) kept.helpers.add(name);
      // What each top-level name of the module holds, for a test that imports it.
      for (const statement of context.sourceCode.ast.body) {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
        if (declaration?.type !== 'VariableDeclaration') continue;
        for (const d of declaration.declarations) if (nameOf(d.id)) kept.values.set(d.id.name, valueOf(d.id, scopeOf, new Set()));
      }
      for (const node of found) {
        const callee = nameOf(node.callee);
        const line = node.loc.start.line;
        const args = node.arguments.filter((a: AstNode) => !isFunction(a));
        // What a function handed to the call says is no part of the path.
        const cut = node.arguments.findIndex(isFunction);
        const given = cut < 0 ? node.arguments : node.arguments.slice(0, cut);
        if (isRead(node) || helpers.has(callee)) kept.reads.push({ line, names: given.flatMap((a: AstNode) => piecesOf(a, scopeOf)) });
        else if (callee && kept.imports.has(callee)) kept.calls.push({ line, name: callee, names: args.flatMap((a: AstNode) => piecesOf(a, scopeOf)) });
      }
      for (const c of context.sourceCode.getAllComments().filter(isDirective)) kept.directives.push({ line: c.loc.start.line, text: c.value.trim().split('\n')[0].slice(0, 80) });
      appendFileSync(context.options[0].to, `${JSON.stringify({ rel, ...kept, helpers: [...kept.helpers], imports: [...kept.imports], values: [...kept.values] })}\n`);
    },
  };
}, 'Records the reads of files and the comments that set a rule, for lint/check.mts.');

export default { meta: { name: 'hygiene' }, rules: { timer, stopwatch, limit, deadline, timeout, copy, record } };
