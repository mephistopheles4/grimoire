// The contract skill's hiring page, at the seam the skill uses: the
// interview script's --out flag. A few tests run the rendered page's own
// scripts on a small stand-in document, to drive its logic: what it draws at
// load, and what a press or a keystroke leaves in its store. What only a
// browser shows (keyboard-only completion, real focus and pointer events,
// copy, restore after a close, the policy enforced, reduced motion) is on the
// named checklist of spec v4 S9 on #313, run in the built-in browser before
// the PR opens.
//
// Nothing here commits a fixture. Every draft is derived from the shipped
// example or the measurement draft and written to a temporary folder.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, statSync, chmodSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { contractModule, contractRender, measurementDraft, root, run, scriptBlocks } from './helpers.mts';

const work = mkdtempSync(join(tmpdir(), 'grimoire-contract-page-'));
after(() => rmSync(work, { recursive: true, force: true }));

const example = join(root, 'skills', 'contract', 'examples', 'release-notes.interview.json');
const template = readFileSync(join(root, 'skills', 'contract', 'assets', 'template.html'), 'utf8');
const Interview = createRequire(import.meta.url)(contractModule);
const kinds = JSON.parse(readFileSync(join(root, 'skills', 'contract', 'scripts', 'kinds.json'), 'utf8'));
const posix = process.platform !== 'win32';
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');

let n = 0;
/** A folder named as the interview script names its scratch folders. */
const scratch = () => {
  const dir = join(work, `contract-interview-${(n++).toString(16).padStart(16, '0')}`);
  mkdirSync(dir);
  return dir;
};
/** A draft derived from `source`, written to `dir`. */
function derive(source: string, mutate: ((draft: any) => unknown) | null | undefined, dir = work, name = `case-${n++}.interview.json`) {
  const draft = JSON.parse(readFileSync(source, 'utf8'));
  if (mutate) mutate(draft);
  const p = join(dir, name);
  writeFileSync(p, JSON.stringify(draft, null, 2));
  return p;
}
function render(draftFile: string, pageFile: string, ...flags: string[]) {
  const r = run(contractRender, [draftFile, '--out', pageFile, ...flags]);
  assert.equal(r.code, 0, r.stderr);
  return readFileSync(pageFile, 'utf8');
}
/** The page's data, read back from its script block as the page reads it. */
function dataOf(html: string) {
  const blocks = scriptBlocks(html);
  const page = blocks[blocks.length - 1];
  const m = /const D = ([\s\S]*?);\nconst draft = D\.draft;/.exec(page);
  assert.ok(m, 'the page script holds its data line');
  return { text: m[1], value: JSON.parse(m[1]) };
}

/* -- claim 3: the page shows every draft string as text --------------------- */

const HOSTILE = '</script><!--<script>alert(1)</script>"quoted" <b>markup</b> $& $\' $` /*MODULE*/ /*DATA*/';

test('--out writes a page that holds every hostile draft string as data, inside its own script block', () => {
  const file = derive(example, (d: any) => {
    d.title = `Release notes ${HOSTILE}`.replace(/[\r\n]/g, ' ');
    for (const list of Object.values<any[]>(d.parts)) for (const c of list) if (c.fields) for (const k of Object.keys(c.fields)) {
      if (k === 'choice' || k === 'status' || (c.kind === 'why')) continue;
      c.fields[k] = `${c.fields[k]} ${HOSTILE}`;
    }
    for (const q of d.questions) { q.situation += ` ${HOSTILE}`; for (const o of q.options) o.label += ` ${HOSTILE}`; }
  });
  const html = render(file, join(work, `hostile-${n++}.html`));
  // The tokenizer sees the template's three script elements and no more: no
  // draft string closed one or opened another.
  const blocks = scriptBlocks(html);
  assert.equal(blocks.length, (template.match(/<script>/gi) || []).length);
  assert.match(blocks[1], /const Interview = \(\(\) => \{/, 'the module is in its block, not in the title');
  assert.match(blocks[2], /render\(\);\s*$/, 'the page script ends where the template ends it');
  // The data parses back to the draft it came from, with the schedules part
  // an older draft lacks added empty, and holds no raw "<".
  const { text, value } = dataOf(html);
  assert.ok(!text.includes('<'), 'a raw "<" in the inlined data');
  const written = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(!Object.hasOwn(written.parts, 'schedules'), 'the draft on disk has no schedules key');
  assert.deepEqual(value.draft, { ...written, parts: { ...written.parts, schedules: [] } });
  // The title is element content with its markup characters dropped.
  const title = /<title>([\s\S]*?)<\/title>/.exec(html)![1];
  assert.ok(!/[<>&]/.test(title.replace(/^Hiring interview: /, '')), title);
});

test('every script block of a rendered page compiles', () => {
  const html = render(example, join(work, `compile-${n++}.html`));
  for (const [i, block] of scriptBlocks(html).entries()) {
    assert.doesNotThrow(() => new vm.Script(block, { filename: `script ${i}` }), `script block ${i} does not compile`);
  }
});

test('the template puts no slot in an attribute, and uses no style attribute and no inline handler', () => {
  for (const line of template.split('\n')) {
    if (/\/\*(TITLE|VELLUM|BEHAVIOURS|FONTS|DATA|MODULE)\*\//.test(line)) assert.doesNotMatch(line.replace(/<title>.*<\/title>/, ''), /=\s*"[^"]*\/\*[A-Z]+\*\//, line);
  }
  assert.match(template, /<meta http-equiv="Content-Security-Policy" content="\/\*CSP\*\/">/);
  const markup = template.replace(/<script>[\s\S]*?<\/script>/gi, '').replace(/<style>[\s\S]*?<\/style>/gi, '');
  assert.doesNotMatch(markup, /\sstyle\s*=/i, 'a style attribute');
  assert.doesNotMatch(markup, /\son[a-z]+\s*=/i, 'an inline handler');
  // Nor does the page script build either one.
  const page = template.slice(template.lastIndexOf('<script>'));
  assert.doesNotMatch(page, /setAttribute\(\s*'(style|on[a-z]+)'/);
  assert.doesNotMatch(page, /\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=|document\.write/);
});

test('the page loads nothing from the network, and its policy allows exactly its own scripts and styles', () => {
  const html = render(example, join(work, `plain-${n++}.html`));
  assert.doesNotMatch(html, /<(link|img|iframe|object|embed|audio|video|source)\b/i);
  assert.doesNotMatch(html, /\s(src|href|srcset|action|formaction)\s*=/i);
  assert.doesNotMatch(html, /@import/i);
  for (const m of html.matchAll(/url\(\s*(['"]?)([^'")\s]{0,12})/g)) assert.ok(m[2].startsWith('data:'), `a url() that is not inline data: ${m[2]}`);
  assert.doesNotMatch(html, /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/);
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)![1];
  const policy = new Map(csp.split('; ').map(d => { const [k, ...v] = d.split(' '); return [k, v]; }));
  assert.deepEqual(policy.get('default-src'), ["'none'"]);
  assert.deepEqual(policy.get('base-uri'), ["'none'"]);
  assert.deepEqual(policy.get('form-action'), ["'none'"]);
  assert.deepEqual(policy.get('font-src'), ['data:']);
  assert.deepEqual(policy.get('img-src'), ['data:']);
  const hashes = (tag: string) => [...html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  assert.deepEqual(policy.get('script-src'), hashes('script'));
  assert.deepEqual(policy.get('style-src'), hashes('style'));
  // The policy comes before anything it governs.
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script>'));
});

test('a CLAUDE.md draft renders and carries its type', () => {
  const file = derive(example, (d: any) => {
    d.type = 'CLAUDE.md';
    d.name = 'release-tools';
    d.parts.purpose = d.parts.purpose.filter((c: any) => c.kind !== 'name');
  });
  const html = render(file, join(work, `claude-md-${n++}.html`));
  assert.equal(dataOf(html).value.draft.type, 'CLAUDE.md');
});

/* -- the fill, in one pass (q20's review, moved here from issue 343) ---------- */

test('slots are filled in one pass: a title that spells a later slot takes no fill', () => {
  const file = derive(example, (d: any) => { d.title = 'Notes /*VELLUM*/ /*BEHAVIOURS*/ /*FONTS*/ /*MODULE*/ /*DATA*/ /*CSP*/'; });
  const html = render(file, join(work, `slots-${n++}.html`));
  const title = /<title>([\s\S]*?)<\/title>/.exec(html)![1];
  assert.equal(title, 'Hiring interview: Notes /*VELLUM*/ /*BEHAVIOURS*/ /*FONTS*/ /*MODULE*/ /*DATA*/ /*CSP*/');
  assert.match(scriptBlocks(html)[1], /const Interview = /);
  assert.equal(html.split('const Interview = (() =>').length, 2, 'the module appears once');
});

/* -- claim 4: --out's refusals ----------------------------------------------- */

test('--out refuses a target that does not end in .html, and writes nothing', () => {
  const target = join(work, `page-${n++}.htm`);
  const r = run(contractRender, [example, '--out', target]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /ends in \.html/);
  assert.ok(!existsSync(target));
});

test('--out refuses an existing file that is not its own page, and leaves it as it was', () => {
  const target = join(work, `theirs-${n++}.html`);
  writeFileSync(target, '<!doctype html>\n<p>someone else\'s page</p>\n');
  const before = readFileSync(target);
  const r = run(contractRender, [example, '--out', target]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /not a page this script wrote/);
  assert.deepEqual(readFileSync(target), before);
  // Its own page it replaces.
  const own = join(work, `own-${n++}.html`);
  render(example, own);
  render(example, own, '--shared');
  assert.equal(dataOf(readFileSync(own, 'utf8')).value.shared, true);
});

test('--out refuses a draft its check refuses, and writes no page', () => {
  const file = derive(example, (d: any) => { d.parts.roles[0].mark = 'Decided'; });
  const target = join(work, `refused-${n++}.html`);
  const r = run(contractRender, [file, '--out', target]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /parts\.roles\[0\]\.mark/);
  assert.ok(!existsSync(target));
});

test('--out sets no mode: a new page takes the default, and an earlier page keeps the mode it has', { skip: !posix && 'POSIX modes' }, () => {
  const dir = scratch();
  const draft = derive(example, null, dir, 'draft.interview.json');
  const target = join(dir, 'interview.html');
  render(draft, target);
  const plain = join(dir, 'plain.txt');
  writeFileSync(plain, 'x');
  assert.equal(statSync(target).mode & 0o777, statSync(plain).mode & 0o777, 'a new page');
  chmodSync(target, 0o640);
  render(draft, target);
  assert.equal(statSync(target).mode & 0o777, 0o640, 'an earlier page');
});

/* -- claim 5: what a question shows before a pick ---------------------------- */

test('a high-stakes question shows no proposal and no fields until the person picks; stakes come from kinds.json', () => {
  const draft = JSON.parse(readFileSync(example, 'utf8'));
  assert.deepEqual(Interview.reveal(draft, kinds, 'stop-gap', false), { high: true, proposal: false, fields: false });
  assert.deepEqual(Interview.reveal(draft, kinds, 'stop-gap', true), { high: true, proposal: true, fields: true });
  assert.deepEqual(Interview.reveal(draft, kinds, 'job', false), { high: false, proposal: true, fields: true });
  // Flip the table, and the same draft follows it.
  const flipped = { ...kinds, kinds: kinds.kinds.map((k: any) => (k.id === 'job' ? { ...k, stakes: 'high' } : k.id === 'stop' ? { ...k, stakes: 'low' } : k)) };
  assert.equal(Interview.reveal(draft, flipped, 'job', false).proposal, false);
  assert.equal(Interview.reveal(draft, flipped, 'stop-gap', false).proposal, true);
  // A draft cannot say otherwise: a clause carrying stakes is refused.
  const r = run(contractRender, [derive(example, (d: any) => { d.parts.roles[4].stakes = 'low'; }), '--check']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /parts\.roles\[4\]: unknown key "stakes"/);
  // The page asks the module, and shows the options' wording only when it says so.
  const page = template.slice(template.lastIndexOf('<script>'));
  assert.match(page, /const r = q \? Interview\.reveal\(draft, kinds, x\.id, S\.answers\.has\(x\.id\)\)/);
  assert.match(page, /if \(!r\.fields\) return `\[\$\{opening\(q\.situation\)\}\]`;/);
  assert.match(page, /showSays \? h\('span', \{ class: 'says' \}/);
});

/* -- claim 13: --site, and the folder line ----------------------------------- */

test('--site builds a page with no store, no Reset and no folder', () => {
  const dir = scratch();
  const draft = derive(example, null, dir, 'draft.interview.json');
  const html = render(draft, join(dir, 'interview.html'), '--site');
  const { value } = dataOf(html);
  assert.equal(value.site, true);
  assert.equal(value.folder, null);
  const page = scriptBlocks(html).at(-1);
  // The store is the one way the page reaches saved answers, and --site
  // gives it none; the only other storage it touches is the theme key.
  assert.match(page!, /const store = D\.site \? null : /);
  const uses = [...scriptBlocks(html).join('\n').matchAll(/localStorage\.([a-zA-Z]+)\(\s*'([^']*)'/g)].map(m => m[2]);
  assert.deepEqual([...new Set(uses)], ['vellum-scheme']);
  // Vellum writes the choice through a name, so the key behind it is checked too.
  assert.match(html, /var SCHEME_KEY = 'vellum-scheme';/);
  assert.equal((page!.match(/window\.localStorage/g) || []).length, 1);
  assert.match(page!, /D\.site \? null : resetButton\(\),/);
  // And the module, given no store, reads and writes nothing.
  const d = JSON.parse(readFileSync(example, 'utf8'));
  const hashes = { draft: 'a'.repeat(64), kinds: 'b'.repeat(64) };
  assert.equal(Interview.save(null, d, kinds, hashes, { answers: new Map([['job', { option: 'job-a' }]]), edits: [] }), false);
  assert.equal(Interview.restore(null, d, kinds, hashes).count, 0);
  assert.equal(Interview.forget(null, d), 0);
});

test('the top bar names a scratch folder, and no other folder', () => {
  const dir = scratch();
  const inside = render(derive(example, null, dir, 'draft.interview.json'), join(dir, 'interview.html'));
  assert.equal(dataOf(inside).value.folder, basename(dir));
  const outside = render(example, join(work, `elsewhere-${n++}.html`));
  assert.equal(dataOf(outside).value.folder, null);
});

test('no rendered page holds the running account\'s home folder, --site included', () => {
  const home = homedir();
  const forms = [home, home.replaceAll('\\', '/'), home.replaceAll('\\', '\\\\')];
  for (const flags of [[], ['--site'], ['--shared']]) {
    const dir = scratch();
    const html = render(derive(example, null, dir, 'draft.interview.json'), join(dir, 'interview.html'), ...flags);
    for (const f of forms) assert.ok(!html.includes(f), `the page holds the home folder (${flags.join(' ') || 'no flag'})`);
  }
});

/* -- claim 22: the page budget ----------------------------------------------- */

/* The page rendered from the measurement draft sets the budget, at the same
 * multiple as the limits (spec v4.1 S7 on #313): four times its size when
 * measured, 2026-10-18, at the head of the review of issue 344, at 381,464
 * bytes. The figure and the multiple go into hiring-interview.md's limits
 * with the owner's diff. */
const PAGE_BUDGET = 4 * 381464;

test('the page from the measurement draft is within the page budget', () => {
  const html = render(measurementDraft, join(work, `budget-${n++}.html`));
  assert.ok(Buffer.byteLength(html) <= PAGE_BUDGET, `${Buffer.byteLength(html)} bytes, over the budget of ${PAGE_BUDGET}`);
});

/* -- the assets -------------------------------------------------------------- */

/* Vellum, at the commit assets/VELLUM.md names. A checkout may turn a text
 * file's line ends, so a text file is hashed with the LF it was copied with. */
const VELLUM = {
  commit: '2250e8a29a6d6b01e8d0f727865de06c99d240ef',
  files: {
    'vellum.bundle.css': '89671e3c803dbd3544200de71754ee1b5a23b06532eb5b5b5de35f39d9b8d7c0',
    'vellum.behaviours.js': '8a49eef56d3f496b4fa8729935e6280d4c46940d5a071e8034e73017374d248e',
    'archivo-latin.woff2': '7150c0ec5ad356453013d11affec1fbab95de0dd2dcecb043b4f1cb7f87c4ba4',
    'public-sans-latin.woff2': 'c1b6da516e0062e9c2f341b3a51dd2d621d946da72f06c6cfe05fd9d2dd8622d',
    'chivo-mono-latin.woff2': 'aa138151dbaaf3a008469af5fd30d1e917b67d2b645dec435586f5a144082d1b',
    'OFL.txt': '9c7a9f9c56cdf8ad3f93ffef2f2d3c10bca38ac941181fafbe5bc1d90308a3ec',
  },
};

test('the copy of Vellum is the pinned commit\'s, byte for byte, and the page carries it whole', () => {
  const assets = join(root, 'skills', 'contract', 'assets');
  assert.ok(readFileSync(join(assets, 'VELLUM.md'), 'utf8').includes(VELLUM.commit), 'VELLUM.md names another commit');
  const html = render(example, join(work, `vellum-${n++}.html`));
  for (const [f, hash] of Object.entries(VELLUM.files)) {
    const bytes = readFileSync(join(assets, f));
    if (f !== 'OFL.txt') assert.ok(html.includes(bytes.toString(f.endsWith('.woff2') ? 'base64' : 'utf8')), `the page does not carry ${f}`);
    assert.equal(sha(f.endsWith('.woff2') ? bytes : bytes.toString('utf8').replaceAll('\r\n', '\n')), hash, f);
  }
});

/* -- the page's own logic, run on a stand-in document ------------------------- */

/* A document just big enough for the page script: elements with children,
 * properties, a class list and listeners; focus that moves and fires blur
 * and focus; and a selector matcher for the selectors the page uses. A
 * selector it does not know throws, so a page change that needs more says
 * so. Reduced motion is on, so no animation runs. Timers run on a hand
 * clock. */
function standIn() {
  let now = 0;
  let next = 1;
  const timers = new Map();
  const clock = {
    setTimeout: (fn: (event?: any) => unknown, ms = 0) => { const id = next++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id: any) => { timers.delete(id); },
    tick(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
  const compound = (part: string) => {
    const m = /^([a-z0-9]*|\*)((?:\.[a-zA-Z0-9_-]+)*)((?:\[[a-z-]+(?:="[^"]*")?\])*)((?::not\(\[[a-z]+\]\))*)$/.exec(part);
    if (!m) throw new Error(`the stand-in document does not know the selector ${part}`);
    const classes = m[2].split('.').filter(Boolean);
    const attrs = [...m[3].matchAll(/\[([a-z-]+)(?:="([^"]*)")?\]/g)].map(x => [x[1], x[2]]);
    const nots = [...m[4].matchAll(/:not\(\[([a-z]+)\]\)/g)].map(x => x[1]);
    return (el: any) => (m[1] === '' || m[1] === '*' || el.tagName === m[1].toUpperCase())
      && classes.every(c => el.classList.contains(c))
      && attrs.every(([a, v]) => el.hasAttribute(a) && (v === undefined || el.getAttribute(a) === v))
      && nots.every(a => !(el[a] || el.hasAttribute(a)));
  };
  /* Steps from the right: a space looks up through every ancestor, a `>` at the parent alone. */
  const complex = (selector: string) => {
    const steps = selector.trim().replace(/\s*>\s*/g, ' >').split(/\s+/).map((s: string) => ({ child: s.startsWith('>'), is: compound(s.replace(/^>/, '')) }));
    const from = (el: any, i: number) => {
      if (!steps[i].is(el)) return false;
      if (i === 0) return true;
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (from(up, i - 1)) return true;
        if (steps[i].child) return false;
      }
      return false;
    };
    return (el: any) => from(el, steps.length - 1);
  };
  const matcher = (selector: string) => {
    const any = selector.split(',').map(complex);
    return (el: any) => any.some(is => is(el));
  };
  let doc: any = null;
  /** An event at `target`, bubbling to the document unless told not to. */
  function fire(target: any, type: string, init: { key?: string; bubbles?: boolean } = {}) {
    let stopped = false;
    const e = { type, target, key: init.key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; } };
    const path = [target];
    if (init.bubbles !== false) {
      for (let x = target.parentNode; x; x = x.parentNode) path.push(x);
      path.push(doc);
    }
    for (const x of path) {
      for (const fn of (x.listeners.get(type) || []).slice()) fn(e);
      if (stopped) break;
    }
    return e;
  }
  class Text {
    declare nodeType: number;
    declare data: string;
    declare parentNode: El | null;
    constructor(data: unknown) { this.nodeType = 3; this.data = String(data); this.parentNode = null; }
    get textContent() { return this.data; }
  }
  class El {
    declare nodeType: number;
    declare tagName: string;
    declare childNodes: any[];
    declare parentNode: El | null;
    declare attrs: Map<string, string>;
    declare listeners: Map<string, ((event?: any) => unknown)[]>;
    declare style: Record<string, string>;
    declare hidden: boolean;
    declare classList: { add(...c: string[]): void; remove(...c: string[]): void; toggle(c: string, on?: boolean): boolean; contains(c: string): boolean; names: Set<string> };
    /** What a page sets on it, such as `id` or `value`. */
    [key: string]: any;
    constructor(tag: string) {
      this.nodeType = 1;
      this.tagName = tag.toUpperCase();
      this.childNodes = [];
      this.parentNode = null;
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this.hidden = false;
      const names = new Set<string>();
      this.classList = {
        add: (...c) => c.forEach(x => names.add(x)),
        remove: (...c) => c.forEach(x => names.delete(x)),
        toggle: (c, on = !names.has(c)) => { if (on) names.add(c); else names.delete(c); return on; },
        contains: c => names.has(c),
        names,
      };
      if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA') { this.value = ''; this.selectionStart = 0; this.selectionEnd = 0; }
    }
    get className() { return [...this.classList.names].join(' '); }
    set className(v) { this.classList.names.clear(); for (const c of String(v).split(/\s+/)) if (c) this.classList.names.add(c); }
    get parentElement(): El | null { return this.parentNode instanceof El ? this.parentNode : null; }
    get children() { return this.childNodes.filter(x => x instanceof El); }
    get textContent() { return this.childNodes.map(x => x.textContent).join(''); }
    set textContent(v) { this.replaceChildren(String(v)); }
    get innerText() { return this.textContent; }
    get offsetHeight() { return 0; }
    get scrollHeight() { return 0; }
    append(...kids: any[]) {
      for (const k of kids) {
        const node = typeof k === 'string' ? new Text(k) : k;
        if (node.parentNode) node.parentNode.childNodes.splice(node.parentNode.childNodes.indexOf(node), 1);
        node.parentNode = this;
        this.childNodes.push(node);
      }
    }
    replaceChildren(...kids: any[]) {
      for (const x of this.childNodes) x.parentNode = null;
      this.childNodes = [];
      this.append(...kids);
    }
    remove() { if (this.parentNode) { this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); this.parentNode = null; } }
    contains(x: any) { for (let y = x; y; y = y.parentNode) if (y === this) return true; return false; }
    setAttribute(k: any, v: unknown) { this.attrs.set(k, String(v)); }
    getAttribute(k: any) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    removeAttribute(k: any) { this.attrs.delete(k); }
    hasAttribute(k: any) { return this.attrs.has(k); }
    addEventListener(type: string, fn: (event?: any) => unknown) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type)!.push(fn); }
    descendants(): any[] { return this.children.flatMap(c => [c, ...c.descendants()]); }
    querySelectorAll(s: string) { return this.descendants().filter(matcher(s)); }
    querySelector(s: string) { return this.querySelectorAll(s)[0] || null; }
    matches(s: string) { return matcher(s)(this); }
    closest(s: string) { const m = matcher(s); for (let x: El | null = this; x; x = x.parentElement) if (m(x)) return x; return null; }
    getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }; }
    scrollIntoView() {}
    setSelectionRange(a: any, b: any) { this.selectionStart = a; this.selectionEnd = b; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    /* Focus moves: the element that had it gets blur, even when a redraw
     * has already taken it out of the page, as some browsers do. */
    focus() {
      const was = doc.activeElement;
      if (was === this) return;
      doc.activeElement = this;
      if (was && was !== doc.body) fire(was, 'blur', { bubbles: false });
      fire(this, 'focus', { bubbles: false });
    }
    blur() { if (doc.activeElement === this) { doc.activeElement = doc.body; fire(this, 'blur', { bubbles: false }); } }
  }
  const html = new El('html');
  const body = new El('body');
  const app = new El('div');
  app.id = 'app';
  body.append(app);
  html.append(body);
  doc = {
    documentElement: html,
    readyState: 'loading',
    body,
    activeElement: body,
    listeners: new Map(),
    createElement: (tag: string) => new El(tag),
    createElementNS: (ns: string, tag: string) => new El(tag),
    createTextNode: (data: unknown) => new Text(data),
    getElementById: (id: any) => html.descendants().find(el => el.id === id) || null,
    querySelectorAll: (s: string) => html.querySelectorAll(s),
    querySelector: (s: string) => html.querySelector(s),
    addEventListener: El.prototype.addEventListener,
  };
  return { doc, clock, fire };
}

/** A page rendered from the shipped example and loaded on a stand-in
 *  document. Its store holds `seed` when given, saved by the module the page
 *  inlines, under the page's own hashes. */
const pages = new Map<string, string>();
function loadPage({ flags = [], seed, source = example, tweak }: { flags?: string[]; seed?: object; source?: string; tweak?: (html: string) => string } = {}) {
  const at = `${flags.join(' ')}|${source}`;
  if (!pages.has(at)) pages.set(at, render(source, join(work, `logic-${n++}.html`), ...flags));
  const html = tweak ? tweak(pages.get(at)!) : pages.get(at);
  const D = dataOf(html!).value;
  const map = new Map<string, string>();
  const store = {
    getItem: (k: any) => (map.has(k) ? map.get(k) : null),
    setItem: (k: any, v: unknown) => { map.set(k, String(v)); },
    removeItem: (k: any) => { map.delete(k); },
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
  if (seed) Interview.save(store, D.draft, D.kinds, D.hashes, seed);
  const { doc, clock, fire } = standIn();
  const sandbox: Record<string, unknown> = {
    document: doc,
    localStorage: store,
    matchMedia: () => ({ matches: true }),
    navigator: {},
    innerHeight: 800,
    addEventListener() {},
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const [i, block] of scriptBlocks(html!).entries()) vm.runInContext(block, ctx, { filename: `script ${i}` });
  const all = () => doc.documentElement.descendants();
  const prefix = `contract-interview:${D.draft.type}:${D.draft.name}:`;
  return {
    D, map, clock, doc,
    key: (k: any) => all().find((el: any) => el.pageKey === k) || null,
    keys: (start: string) => all().filter((el: any) => typeof el.pageKey === 'string' && el.pageKey.startsWith(start)),
    text: () => doc.documentElement.textContent,
    /** The block saved under this draft's key, or null. */
    saved: () => (map.has(prefix + D.hashes.draft) ? JSON.parse(map.get(prefix + D.hashes.draft)!).block : null),
    click: (el: any) => fire(el, 'click'),
    /** A press as a pointer makes it: focus, then click. */
    press: (el: any) => { el.focus(); fire(el, 'click'); },
    type: (el: any, value: unknown) => { el.value = value; fire(el, 'input'); },
    fire,
  };
}

test('a page whose store holds an edit of every kind loads, and names each change', () => {
  const edits = [
    { op: 'add', id: 'added-1', part: 'roles', kind: 'duty', fields: { text: 'a restored duty' } },
    { op: 'rename', part: 'roles', kind: 'duty', name: 'Chores' },
    { op: 'move', id: 'duty-read', to: 1 },
    { op: 'remove', id: 'stays-out-one-pr' },
    { op: 'rekind', id: 'duty-group', kind: 'checked', fields: { what: 'the changes', by: 'a person' } },
    { op: 'none', part: 'roles', kind: 'trigger' },
  ];
  let page;
  assert.doesNotThrow(() => { page = loadPage({ seed: { answers: new Map(), edits } }); });
  const text = page!.text();
  assert.doesNotMatch(text, /did not fit this draft/, 'the seeded edits were dropped, so the test proves nothing');
  assert.match(text, /Changes brought back from this browser/);
  assert.match(text, /Added an entry: a duty/);
  assert.match(text, /Renamed a schedule: a duty in roles/);
  assert.match(text, /Moved [^.]*\(duty-read\)/);
  assert.match(text, /Removed [^.]*\(stays-out-one-pr\)/);
  assert.match(text, /Changed the kind of [^.]*\(duty-group\)/);
  assert.match(text, /Agreed where its trigger lives in roles holds none/);
  assert.doesNotMatch(text, /Forget/, 'the page still names Forget');
});

test('the notices are open at load, on a page from disk and on the published example, and the info button toggles them', () => {
  for (const flags of [[], ['--site']]) {
    const page = loadPage({ flags });
    const open = page.text();
    assert.equal(page.key('info').getAttribute('aria-expanded'), 'true', `the notices are open at load (${flags.join(' ') || 'no flag'})`);
    page.click(page.key('info'));
    assert.ok(page.text().length < open.length, 'the info button closes the notices');
    assert.equal(page.key('info').getAttribute('aria-expanded'), 'false');
    page.click(page.key('info'));
    assert.equal(page.text(), open, 'and opens them again');
  }
});

test('Reset holds against a second press; its own Undo button brings the answers back for ten seconds', () => {
  const seed = () => ({ answers: new Map([['job', { option: 'job-b' }]]), edits: [] });
  const page = loadPage({ seed: seed() });
  const entries = (p: any) => [...p.map.keys()].filter(k => k.startsWith(`contract-interview:${p.D.draft.type}:${p.D.draft.name}:`));
  assert.ok(page.saved(), 'the seeded answer is in the store');
  assert.ok(!page.key('undo-reset'), 'Undo is offered before any Reset');
  page.press(page.key('reset'));
  assert.equal(page.saved(), null, 'Reset left the answers in the store');
  assert.equal(page.key('undo-reset').textContent, 'Undo reset');
  assert.ok(page.key('undo-reset').classList.contains('reset'), "Undo lost the class that keeps an agent's press off it");
  // A double-click, or a second Enter, on Reset undoes nothing and keeps Undo on offer.
  page.press(page.key('reset'));
  assert.equal(page.saved(), null, 'a second press wrote the answers back');
  assert.doesNotMatch(page.text(), /Undone/);
  assert.ok(page.key('undo-reset'), 'a second press took Undo away');
  // A redraw neither ends the ten seconds nor starts them again.
  page.clock.tick(9000);
  page.click(page.key('info'));
  assert.match(page.text(), /Undo reset/);
  page.clock.tick(1500);
  assert.doesNotMatch(page.text(), /Undo reset/, 'Undo was still offered after ten seconds');
  // A later save writes no entry until the person answers again.
  page.click(page.key('info'));
  assert.deepEqual(entries(page), [], 'a save after Reset wrote an entry back');
  // Saving starts again with the next answer, and an answer taken back is gone from the store too.
  page.click(page.key('mode'));
  const why = page.key('why:why');
  why.textContent = 'mine';
  page.fire(why, 'input');
  assert.equal(page.saved().answers[0].id, 'why', 'the first answer after Reset was not saved');
  why.textContent = '';
  page.fire(why, 'input');
  assert.deepEqual(page.saved().answers, [], 'an answer taken back after Reset stayed in the store');
  // Undo, in time.
  const again = loadPage({ seed: seed() });
  again.press(again.key('reset'));
  again.press(again.key('reset'));
  again.clock.tick(9000);
  again.press(again.key('undo-reset'));
  assert.equal((again.saved() || { answers: [] }).answers[0]?.id, 'job', 'Undo within ten seconds did not put the answers back');
  assert.match(again.text(), /Undone: your answers are back\./);
  assert.doesNotMatch(again.text(), /Undo reset/, 'Undo is still offered after it was used');
  // A new answer after Reset withdraws Undo, so it never puts the cleared answers over newer work.
  const newer = loadPage({ seed: seed() });
  newer.press(newer.key('reset'));
  newer.click(newer.key('blank:job'));
  newer.fire(newer.key('opt:job-c'), 'change');
  assert.equal(newer.saved().answers[0].option, 'job-c');
  assert.doesNotMatch(newer.text(), /Undo reset/, 'Undo is offered over a newer pick');
});

test('the page says, before Sign and after it, how many terms are unanswered and what becomes of them', () => {
  const page = loadPage();
  const said = /7 terms in the letter are not answered\. You can still sign: each stays a proposal, and your agent lists them before it builds anything\./;
  assert.match(page.text(), said, 'nothing says so before the press');
  assert.ok(!page.key('sign').classList.contains('vl-tool-chip--on'), 'Sign is the strongest button with terms unanswered');
  assert.doesNotMatch(page.text(), /when every term is agreed/);
  page.click(page.key('sign'));
  assert.match(page.text(), said, 'the signing page does not say so');
  assert.match(page.text(), /What you have agreed so far\./);
  assert.doesNotMatch(page.text(), /Here is what you agreed\./, 'an unanswered term is called agreed');
  // One answer less to go, and the words follow.
  const one = loadPage();
  one.click(one.key('blank:job'));
  one.fire(one.key('opt:job-c'), 'change');
  assert.match(one.text(), /6 terms in the letter are not answered\./);
  // With every term answered, an empty reason for hiring is still said beside Sign, for it stops the build.
  const all = loadPage();
  all.click(all.key('mode'));
  for (const q of all.D.draft.questions) {
    if (!all.key(`opt:${q.options[0].id}`)) all.click(all.key(`blank:${q.clause}`));
    all.fire(all.key(`opt:${q.options[0].id}`), 'change');
  }
  assert.match(all.text(), /7 of 7 terms answered/);
  assert.match(all.text(), /Why we are hiring is still empty\. Nothing is built until you write it\./);
  assert.ok(!all.key('sign').classList.contains('vl-tool-chip--on'), 'Sign looks ready with the reason empty');
  // An answer this browser kept is a proposal until its Keep, so both pages count it, and neither calls it agreed.
  const back = loadPage({ seed: { answers: new Map([['job', { option: 'job-b' }]]), edits: [] } });
  assert.match(back.text(), said);
  back.click(back.key('sign'));
  assert.match(back.text(), said, 'the signing page counts a restored answer as given');
  assert.match(back.text(), /What you have agreed so far\./);
});

test('a planted restored value keeps its restored mark until its own Keep: a typed edit, a chip, skip or flag tap keeps the mark, and a new pick or Agree takes no planted chip or flag', () => {
  const D = dataOf(render(example, join(work, `planted-${n++}.html`))).value;
  const answerOf = (page: any, id: any) => page.saved().answers.find((a: any) => a.id === id);
  // A keystroke in each of a planted answer's fields: the answer, its chip
  // and its flag stay restored and Proposed, each field holding what was typed.
  const edited = loadPage({ seed: { answers: new Map([['job', { fields: { does: 'planted does', for: 'planted for' }, chip: 0, flag: true }]]), edits: [] } });
  edited.click(edited.key('blank:job'));
  edited.type(edited.key('field:job:does'), 'planted does!');
  edited.type(edited.key('field:job:for'), 'planted for!');
  assert.deepEqual(answerOf(edited, 'job'), { id: 'job', fields: { does: 'planted does!', for: 'planted for!' }, mark: 'Proposed', chip: 0, flag: true, restored: true }, 'a typed edit took a planted answer as the person\'s');
  assert.match(edited.text(), /1 answer came back from this browser\. Each shows a dotted line, even as you type in it, until you press its Keep; Agree or a new pick replaces it\./);
  edited.click(edited.key('sign'));
  assert.match(edited.text(), /1restored, not kept yet/, 'the tally does not count the restored answer as not kept');
  edited.click(edited.key('sign'));
  // The question's own Keep makes the restored answer the person's.
  if (!edited.key('done:job')) edited.click(edited.key('blank:job'));
  assert.ok(edited.key('keep:job'), 'a restored answer to a question has no Keep');
  edited.click(edited.key('keep:job'));
  assert.equal(answerOf(edited, 'job').restored, undefined, 'a restored answer to a question has no Keep');
  // The same for the name heading, whose Agree then takes the drafted name
  // and no planted flag, and for the why blank, kept only by its own Keep.
  const named = loadPage({ seed: { answers: new Map([['name', { fields: { name: 'planted' }, flag: true }], ['why', { fields: { text: 'planted why' } }]]), edits: [] } });
  named.type(named.key('field:name:name'), 'planted!');
  assert.deepEqual(answerOf(named, 'name'), { id: 'name', fields: { name: 'planted!' }, mark: 'Proposed', flag: true, restored: true }, 'a typed edit took a planted name as the person\'s');
  named.click(named.key('agree:name'));
  assert.deepEqual(answerOf(named, 'name'), { id: 'name', fields: D.draft.parts.purpose.find((c: any) => c.id === 'name').fields, mark: 'Confirmed' }, 'Agree kept a planted flag');
  named.click(named.key('mode'));
  const why = named.key('why:why');
  why.textContent = 'planted why!';
  named.fire(why, 'input');
  assert.deepEqual(answerOf(named, 'why'), { id: 'why', fields: { text: 'planted why!' }, mark: 'Proposed', restored: true }, 'a typed edit took a planted why as the person\'s');
  named.click(named.key('keep:why'));
  assert.deepEqual(answerOf(named, 'why'), { id: 'why', fields: { text: 'planted why!' }, mark: 'Decided' }, 'the why\'s own Keep did not keep it');
  // The name and the why warn on a key or an email, as every other typed field does.
  const warns = () => named.doc.documentElement.querySelectorAll('.warn').map((w: any) => w.textContent).filter(Boolean);
  named.type(named.key('field:name:name'), `ghp_${'A1b2C3d4E5'.repeat(4)}`);
  assert.match(warns().join('\n'), /^This holds a key-shaped value\. It is already kept in this browser/m, 'the name took a key with no warning');
  const why2 = named.key('why:why');
  why2.textContent = 'write to a@example.org';
  named.fire(why2, 'input');
  assert.equal(warns().filter((w: string) => /^This holds an email address\./.test(w)).length, 1, 'the why took an email with no warning');
  // A chip, skip or flag tap on a planted pick leaves it restored.
  const tapped = loadPage({ seed: { answers: new Map([['job', { option: 'job-b' }]]), edits: [] } });
  tapped.click(tapped.key('blank:job'));
  for (const press of [(p: any) => p.keys('chip:job:')[0], (p: any) => p.key('chip:job:skip'), (p: any) => p.key('flag:job')]) {
    tapped.click(press(tapped));
    assert.equal(answerOf(tapped, 'job').restored, true, 'a tap cleared the restored mark');
  }
  // A new pick replaces the planted value, and brings no planted chip or flag with it.
  const picked = loadPage({ seed: { answers: new Map([['job', { option: 'job-b', chip: 0, flag: true }]]), edits: [] } });
  assert.equal(answerOf(picked, 'job').chip, 0, 'the seeded chip came back');
  assert.equal(answerOf(picked, 'job').flag, true, 'the seeded flag came back');
  picked.click(picked.key('blank:job'));
  picked.fire(picked.key('opt:job-c'), 'change');
  assert.deepEqual(answerOf(picked, 'job'), { id: 'job', option: 'job-c', mark: 'Confirmed' });
  // A field edit on a planted added entry leaves the entry a proposal.
  const added = { op: 'add', id: 'added-1', part: 'roles', kind: 'duty', fields: { text: 'planted duty' } };
  const entry = loadPage({ seed: { answers: new Map(), edits: [added] } });
  entry.click(entry.key('mode'));
  entry.type(entry.key('field:added-1:text'), 'planted duty, and mine');
  assert.equal(entry.saved().edits[0].restored, true, 'a field edit kept a planted entry without its Keep');
});

test('the answer block names a tapped chip by its place in the question, carries none of the draft\'s chip text, and reads back with the text', () => {
  const page = loadPage();
  const chips = page.D.draft.questions.find((q: any) => q.clause === 'job').chips;
  page.click(page.key('blank:job'));
  page.fire(page.key('opt:job-b'), 'change');
  page.click(page.keys('chip:job:')[1]);
  page.click(page.key('sign'));
  const text = page.key('block').value;
  for (const c of chips) assert.ok(!text.includes(c), `the block carries the chip text ${JSON.stringify(c)}`);
  const block = JSON.parse(text.replace(/^```json\n|```\n$/g, ''));
  assert.equal(block.answers.find((a: any) => a.id === 'job').chip, 1);
  // The script reads it back, and prints the chip's own text from the draft.
  const dir = scratch();
  writeFileSync(join(dir, 'answers.json'), text);
  const r = run(contractRender, [example, '--answers', join(dir, 'answers.json')]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`purpose/job picked .*; chip ${JSON.stringify(chips[1]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
});

/* -- the schedules part (#604, T1) ------------------------------------------- */

const MARKUP = 'Run <b>the</b> steps & stop.\n\n</script><marquee>x</marquee><img src=x onerror=alert(1)> "q" $& $\' `ticks`\n\nlast &amp; &lt;i&gt;';
const SCHEDULED = [
  { id: 'sched-start', name: 'Starting a session', home: 'SKILL.md', text: MARKUP },
  { id: 'sched-clean', name: 'Removing a worktree (1 of 2)', home: 'references/cleanup.md', text: 'Ask first.' },
  { id: 'sched-clean-2', name: 'Removing a worktree (2 of 2)', home: 'references/cleanup.md', text: 'Then remove it.' },
];
/** The example with the schedules part filled; each schedule carries out the first duty. */
const scheduled = () => derive(example, (d: any) => {
  d.parts.schedules = SCHEDULED.map(({ id, ...fields }) => ({ id, kind: 'schedule', fields, mark: 'Proposed', refs: [d.parts.roles[0].id] }));
});
const SHEET = 'Schedules attached to the letter';

/** What is wrong with a page's drawing of the schedules part: empty when its
 *  sheet holds every schedule's name, home and text as data. */
function undrawn(page: any) {
  const problems = [];
  // The sheet is drawn when the person asks for everything at once.
  if (page.key('mode') && page.key('mode').getAttribute('aria-pressed') !== 'true') page.click(page.key('mode'));
  const sheet = page.doc.documentElement.querySelectorAll('section').find((s: any) => s.getAttribute('aria-label') === SHEET);
  if (!sheet) return ['the sheet of schedules'];
  // The sheet holds a box for each part but `why`, in the order of the parts;
  // the schedules part is the last, and its schedules sit in that box.
  const boxes = sheet.querySelectorAll('.sched-part');
  if (boxes.length !== kinds.parts.length - 1) problems.push(`${boxes.length} boxes in the sheet, for ${kinds.parts.length - 1} parts`);
  const box = boxes.length === kinds.parts.length - 1 ? boxes.at(-1) : null;
  for (const s of SCHEDULED) {
    for (const f of ['name', 'home', 'text']) {
      const ctl = page.key(`field:${s.id}:${f}`);
      if (!ctl) problems.push(`${s.id} ${f}: not drawn`);
      else if (!box || !box.contains(ctl)) problems.push(`${s.id} ${f}: not in the schedules part's box`);
      else if (ctl.value !== s[f as keyof typeof s]) problems.push(`${s.id} ${f}: holds ${JSON.stringify(ctl.value)}`);
    }
  }
  // The text is data: it reaches the page as a control's value. That no
  // markup in it becomes an element is held by the static ban on writing HTML
  // from the page script (the doesNotMatch on innerHTML, near line 112 of this
  // file), since the stand-in document has no parser to turn a string into
  // elements.
  return problems;
}

test('a draft with schedules draws the schedules sheet: each name, home and text, the text as data', () => {
  const file = scheduled();
  const page = loadPage({ source: file });
  assert.deepEqual(undrawn(page), []);
  // The page names the kind, high stakes, one by one.
  assert.match(page.text(), /A procedure it follows/);
  assert.match(page.text(), /high stakes, agreed one by one/);
  assert.doesNotMatch(page.text(), /undefined|\[object/, 'a heading or a value the page could not name');
  // An older draft with no schedules key draws the same page without one.
  const old = loadPage();
  assert.equal(old.key('field:sched-start:text'), null);
  assert.equal(old.D.kinds.parts.at(-1), 'schedules');
  assert.deepEqual(old.D.draft.parts.schedules, [], 'the page holds the older draft\'s schedules part empty');
});

/** Press the control under `key` until the page no longer draws it. */
function pressThrough(page: any, key: string) {
  for (let i = 0; page.key(key); i++) {
    assert.ok(i < 100, `${key} is still drawn after 100 presses`);
    page.click(page.key(key));
  }
}
/** Open the dialog on the last schedule: the schedules part is the last. */
function openLastSchedule(page: any) {
  pressThrough(page, 'next');
  page.click(page.key('review'));
  pressThrough(page, 'modal-next');
}

test('the schedules part has a heading, in the sheet and in the title of its schedule\'s dialog (GRIM-20)', () => {
  const page = loadPage({ source: scheduled() });
  openLastSchedule(page);
  assert.ok(page.key('field:sched-start:text'), 'the dialog shows the schedules part');
  assert.match(page.key('modal-head').textContent, /^Procedures, schedule [A-Z]$/);
  page.click(page.key('modal-done'));
  page.click(page.key('mode'));
  const heads = page.doc.documentElement.querySelectorAll('.sched-part').map((b: any) => b.querySelectorAll('h3')[0].textContent);
  assert.equal(heads.at(-1), 'Procedures');
  assert.ok(heads.every(Boolean), `a part with no heading: ${JSON.stringify(heads)}`);
});

test('the page offers no way to add a schedule of procedure, which the read-back refuses (GRIM-20)', () => {
  const labels = (page: any) => page.doc.documentElement.querySelectorAll('.sched-part').at(-1).querySelectorAll('button').map((b: any) => b.textContent);
  const adds = (page: any) => labels(page).filter((t: string) => /^(Add|Replace)/.test(t));
  const page = loadPage({ source: scheduled() });
  page.click(page.key('mode'));
  const others = page.D.kinds.levels[page.D.draft.level].filter((p: any) => p !== 'why' && p !== 'schedules');
  assert.deepEqual(others.filter((p: any) => !page.key(`addsched:${p}`)), [], 'every other part still offers a schedule');
  assert.ok(page.key('add:roles/duty') && page.key('replace:record-none'), 'and an entry, and an entry in place of none');
  assert.deepEqual(adds(page), []);
  // Nor once the person says the job needs none.
  page.click(page.doc.documentElement.querySelectorAll('.sched-part').at(-1).querySelectorAll('button').find((b: any) => b.textContent === 'It needs none of these'));
  assert.equal(page.key('field:sched-start:text'), null, 'the schedules are gone');
  assert.deepEqual(adds(page), []);
  // Nor on a draft that has none.
  const empty = loadPage();
  empty.click(empty.key('mode'));
  assert.deepEqual(adds(empty), []);
});

test('focus stays on the page when a schedule of procedure is removed, from the sheet or its dialog (GRIM-20)', () => {
  const one = derive(scheduled(), (d: any) => { d.parts.schedules.length = 1; });
  const removeBy = (page: any, menu: string) => page.click(page.key(menu).parentNode.querySelectorAll('button').find((b: any) => b.textContent === 'Remove'));
  const cases = [
    ['sheet', 'menu:schedules/schedule', one, 'sheet-head'],
    ['sheet', 'menu:sched-start', one, 'sheet-head'],
    ['sheet', 'menu:sched-start', scheduled(), 'menu:schedules/schedule'],
    ['dialog', 'menu:schedules/schedule', one, 'sign'],
    ['dialog', 'menu:sched-start', one, 'sign'],
  ];
  for (const [from, menu, source, lands] of cases) {
    const page = loadPage({ source });
    if (from === 'sheet') page.click(page.key('mode')); else openLastSchedule(page);
    removeBy(page, menu);
    assert.equal(page.key('field:sched-start:text'), null, `${from}, ${menu}: removed`);
    assert.equal(page.doc.activeElement && page.doc.activeElement.pageKey, lands, `${from}, ${menu}`);
  }
});

test('the check for the sheet fails when the part is not drawn', () => {
  const file = scheduled();
  const page = loadPage({ source: file, tweak: html => {
    const from = 'const PARTS = kinds.parts;';
    assert.ok(html.includes(from), 'the page still reads its parts from the kinds table');
    return html.replace(from, "const PARTS = kinds.parts.filter(p => p !== 'schedules');");
  } });
  const problems = undrawn(page);
  assert.ok(problems.length >= SCHEDULED.length * 3, `the check names what is missing: ${problems.join('; ')}`);
  assert.ok(problems.some(p => /not drawn/.test(p)), problems.join('; '));
});

test('--check names a key or an email in a schedule\'s text and its answer reads back masked', () => {
  const key = `ghp_${'A1b2C3d4E5'.repeat(4)}`;
  const file = derive(scheduled(), (d: any) => { d.parts.schedules[0].fields.text = `Send ${key} to a@example.org first.`; });
  const check = run(contractRender, [file, '--check']);
  assert.equal(check.code, 0, check.stderr);
  assert.match(check.stderr + check.stdout, /warning: parts\.schedules\[0\]\.fields\.text: holds a key-shaped value/);
  const page = loadPage({ source: file });
  page.click(page.key('mode'));
  page.type(page.key('field:sched-start:text'), `Send ${key} to a@example.org second.`);
  page.click(page.key('sign'));
  const text = page.key('block').value;
  const dir = scratch();
  writeFileSync(join(dir, 'answers.json'), text);
  const r = run(contractRender, [file, '--answers', join(dir, 'answers.json')]);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!r.stdout.includes(key) && !r.stdout.includes('a@example.org'), 'the read-back printed the key or the email');
  assert.match(r.stdout, /schedules\/sched-start wrote its own words; marked Decided/);
  assert.match(r.stdout, /schedules\/sched-start text "Send \[masked\] to \[masked\] second\."/);
});

test('a field that holds more than a line wraps and grows, in the sheet as in the letter (#606)', () => {
  // The sheet is filled after the letter is sized, so it is sized on its own.
  assert.match(template, /modalEl\.querySelectorAll\('textarea\.ed'\)\) size\(el\)/);
  assert.match(template, /textarea\.ed\{[^}]*overflow:hidden/);
  assert.doesNotMatch(template, /h\('input', \{ class: 'ed'/);
});

test('an entry\'s menu sits at the entry\'s top right, not in its foot line (#606)', () => {
  assert.match(template, /\.rec\.has-menu>\.vl-menu\{position:absolute;top:[^;}]+;right:0\}/);
  assert.match(template, /rec\.append\(entryMenu\(x, where\.schedule\)\)/);
  assert.doesNotMatch(template, /foot\.append\(entryMenu/);
});
