// Shared non-CLI validator, payload builder, static HTML renderer, and
// --answers validator for contract. Browser-safe logic stays in interview.js.

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const assetsDir = resolve(scriptsDir, '..', 'assets');
const require = createRequire(import.meta.url);
const Interview = require(resolve(scriptsDir, 'interview.js'));

export const VERSION = '0.20.0';
export const SCRATCH = /^contract-interview-[0-9a-f]{16}$/;
export const FILES = { page: 'interview.html', answers: 'answers.json', fill: 'fill.txt', draft: 'draft.interview.json' };
export const MARKER = "<!doctype html><!-- the contract skill's interview page, written by render.mjs -->";

const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, ' +
  'U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const FONTS = [
  ['Archivo', 'archivo-latin.woff2'],
  ['Public Sans', 'public-sans-latin.woff2'],
  ['Chivo Mono', 'chivo-mono-latin.woff2'],
];

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

const UNSAFE = /[\p{Cc}\p{Default_Ignorable_Code_Point}\u{2028}\u{2029}]/gu;
const unit = u => `\\u${u.toString(16).padStart(4, '0')}`;
export const escaped = s => s.replace(UNSAFE, c => [...c].map(ch => unit(ch.charCodeAt(0)) + (ch.length > 1 ? unit(ch.charCodeAt(1)) : '')).join(''));

export const homes = () => {
  const home = homedir();
  if (!home) return { homes: [], fold: false };
  const up = dirname(home);
  const list = [home];
  if (up !== parse(up).root) list.push(up + sep);
  return { homes: list, fold: process.platform === 'win32' };
};

export const pathFault = p => (/\p{Cc}/u.test(p) ? 'a control character' : null);

export const named = file => {
  const home = homedir();
  if (!home || !isAbsolute(file)) return file;
  const fold = process.platform === 'win32' ? Interview.folded : s => s;
  if (fold(file) === fold(home)) return '~';
  return fold(file).startsWith(fold(home + sep)) ? `~${file.slice(home.length)}` : file;
};

export const kindsBytes = () => readFileSync(resolve(scriptsDir, 'kinds.json'));

export const unfence = text => {
  const m = /^\s*```[A-Za-z]*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text);
  return m ? m[1] : text;
};

export const inScratch = file => SCRATCH.test(basename(dirname(resolve(file))));

export const inWorkTree = folder => {
  for (let dir = resolve(folder); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return true;
    if (dirname(dir) === dir) return false;
  }
};

export function defaultParent() {
  if (process.platform === 'win32' || process.platform === 'darwin') return tmpdir();
  const cache = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  const dir = join(cache, 'contract-interview');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export function readJsonData(file, label, strip = s => s) {
  let bytes;
  try {
    const size = statSync(file).size;
    if (size > Interview.LIMITS.bytes) {
      return {
        ok: false,
        code: 1,
        lines: [`${label}: file: larger than the limit of ${Interview.LIMITS.bytes.toLocaleString('en-US')} bytes`],
        error: `${label}: 1 refusal(s)`,
        next: `Make the ${label} smaller than the limit, then run the command again.`,
      };
    }
    bytes = readFileSync(file);
  } catch (e) {
    return {
      ok: false,
      code: 2,
      lines: [],
      error: `cannot read ${named(file)}: ${e.code || e.name}`,
      next: `Check that the ${label} is at that path and readable, then run the command again.`,
    };
  }
  try {
    return { ok: true, bytes, value: JSON.parse(strip(bytes.toString('utf8'))) };
  } catch (e) {
    const at = e instanceof SyntaxError && /\(line (\d+) column (\d+)\)/.exec(e.message);
    return {
      ok: false,
      code: 2,
      lines: [],
      error: `cannot read ${named(file)}: not valid JSON${at ? `, at line ${at[1]} column ${at[2]}` : ''}`,
      next: `Fix the ${label}'s JSON there, then run the command again.`,
    };
  }
}

const cspHash = text => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

function readAssets() {
  const template = readFileSync(join(assetsDir, 'template.html'), 'utf8');
  const kb = kindsBytes();
  const moduleSource = readFileSync(resolve(scriptsDir, 'interview.js'), 'utf8').replace(/\nif \(typeof module[^\n]*\n?$/, '\n');
  const vellum = readFileSync(join(assetsDir, 'vellum.bundle.css'), 'utf8');
  const behaviours = readFileSync(join(assetsDir, 'vellum.behaviours.js'), 'utf8');
  const faces = FONTS.map(([family, file]) => {
    const b64 = readFileSync(join(assetsDir, file)).toString('base64');
    return `@font-face{font-family:'${family}';font-style:normal;font-weight:100 900;font-display:block;unicode-range:${LATIN};src:url(data:font/woff2;base64,${b64}) format('woff2')}`;
  }).join('\n');
  return { template, kb, moduleSource, vellum, behaviours, faces };
}

export function renderStaticHtml({ data, title, draftBytes, site = false, shared = false, folder = null } = {}) {
  const { template, kb, moduleSource, vellum, behaviours, faces } = readAssets();
  const isPayload = data && typeof data === 'object' && Object.hasOwn(data, 'draft') && Object.hasOwn(data, 'hashes');
  const draft = isPayload ? data.draft : data;
  const kinds = isPayload && data.kinds ? data.kinds : JSON.parse(kb.toString('utf8'));
  const hashes = isPayload ? data.hashes : { draft: sha256(draftBytes || Buffer.from(JSON.stringify(draft), 'utf8')), kinds: sha256(kb) };
  const payload = JSON.stringify({
    draft,
    kinds,
    hashes,
    site: isPayload ? Boolean(data.site) : Boolean(site),
    shared: isPayload ? Boolean(data.shared) : Boolean(shared),
    folder: isPayload ? (data.folder ?? null) : (folder ?? null),
  }).replace(/</g, '\\u003c');

  const [head, tail] = template.split('/*CSP*/');
  if (tail === undefined || /\/\*[A-Z]+\*\//.test(head)) throw new Error('template: the policy slot must come before every other slot');

  const pageTitle = (typeof title === 'string' && title.trim() ? title.trim() : draft.title).replace(/[<>&]/g, '');
  const fills = {
    '/*TITLE*/': () => pageTitle,
    '/*VELLUM*/': () => vellum,
    '/*BEHAVIOURS*/': () => behaviours,
    '/*FONTS*/': () => faces,
    '/*DATA*/': () => payload,
    '/*MODULE*/': () => moduleSource,
  };
  const filled = tail.replace(/\/\*(?:TITLE|VELLUM|BEHAVIOURS|FONTS|DATA|MODULE)\*\//g, slot => fills[slot]());

  const hashesOf = tag => [...filled.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => cspHash(m[1]));
  const blocks = (text, tag) => (text.match(new RegExp(`<${tag}\\b`, 'gi')) || []).length;
  for (const tag of ['script', 'style']) {
    if (blocks(filled, tag) !== blocks(tail, tag)) throw new Error(`template: the filled page holds ${blocks(filled, tag)} ${tag} blocks, not the template's ${blocks(tail, tag)}`);
  }
  const csp = [
    "default-src 'none'",
    `script-src ${hashesOf('script').join(' ')}`,
    `style-src ${hashesOf('style').join(' ')}`,
    'font-src data:',
    'img-src data:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return head + csp + filled;
}

export function buildHostedViewSpec() {
  const { template, moduleSource, vellum, behaviours, faces } = readAssets();
  const norm = s => s.replace(/\r\n?/g, '\n');
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(template);
  const styleBlocks = [...template.matchAll(/<style>([\s\S]*?)<\/style>/gi)].map(m => norm(m[1]));
  const scriptBlocks = [...template.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map(m => norm(m[1]));
  const ownStyleCss = styleBlocks.find(s => !s.includes('/*FONTS*/') && !s.includes('/*VELLUM*/')) || '';
  const shellJs = scriptBlocks.find(s => s.includes('Interview.redraft')) || '';
  const bodyHtml = bodyMatch ? norm(bodyMatch[1]).replace(/<script>[\s\S]*?<\/script>/gi, '').trim() : '';
  return {
    kind: 'contract',
    templateHtml: norm(template),
    vellumCss: norm(vellum),
    vellumJs: norm(behaviours),
    fontsCss: norm(faces),
    moduleJs: norm(moduleSource),
    styleCss: ownStyleCss,
    bodyHtml,
    shellJs,
  };
}

export async function loadPageInput({ sourcePath, data, title, site = false, shared = false, folder = null } = {}) {
  if (sourcePath !== undefined && data !== undefined) {
    return { ok: false, error: 'Pass either sourcePath or data, not both.', next: 'Call again with only sourcePath or only data.' };
  }
  let draft, draftBytes;
  if (sourcePath !== undefined) {
    if (typeof sourcePath !== 'string' || !sourcePath.trim() || pathFault(sourcePath)) {
      return { ok: false, error: 'sourcePath must be a plain path without control characters.', next: 'Give a valid path to a .interview.json draft.' };
    }
    const read = readJsonData(sourcePath, 'draft');
    if (!read.ok) {
      return { ok: false, error: [...read.lines, read.error].join('\n'), next: read.next };
    }
    draft = read.value;
    draftBytes = read.bytes;
  } else if (data !== undefined) {
    if (typeof data === 'string') {
      draftBytes = Buffer.from(data, 'utf8');
      if (draftBytes.length > Interview.LIMITS.bytes) {
        return {
          ok: false,
          error: `draft: file: larger than the limit of ${Interview.LIMITS.bytes.toLocaleString('en-US')} bytes`,
          next: 'Make the draft smaller than the limit, then open it again.',
        };
      }
      try {
        draft = JSON.parse(data);
      } catch (e) {
        return { ok: false, error: `cannot read inline draft: not valid JSON`, next: 'Fix the draft JSON, then open it again.' };
      }
    } else if (data && typeof data === 'object' && !Array.isArray(data)) {
      draft = data;
      draftBytes = Buffer.from(JSON.stringify(draft), 'utf8');
      if (draftBytes.length > Interview.LIMITS.bytes) {
        return {
          ok: false,
          error: `draft: file: larger than the limit of ${Interview.LIMITS.bytes.toLocaleString('en-US')} bytes`,
          next: 'Make the draft smaller than the limit, then open it again.',
        };
      }
    } else {
      return { ok: false, error: 'data must be a draft object.', next: 'Pass a valid draft object or sourcePath.' };
    }
  } else {
    return { ok: false, error: 'No draft file or data was given.', next: 'Pass sourcePath to a .interview.json file or pass inline data.' };
  }

  const kb = kindsBytes();
  const kinds = JSON.parse(kb.toString('utf8'));
  const h = homes();
  const { refusals, warnings } = Interview.checkDraft(draft, kinds, h);
  if (refusals.length) {
    return {
      ok: false,
      error: `${refusals.map(([p, why]) => escaped(`draft: ${p}: ${why}`)).join('\n')}\ndraft: ${refusals.length} refusal(s)`,
      next: 'Fix the draft where each line above says, then open it again.',
    };
  }

  const draftHash = sha256(draftBytes);
  const kindsHash = sha256(kb);
  let folderName = null;
  let scratchDir = null;
  if (!site) {
    if (typeof folder === 'string' && folder.trim() && !pathFault(folder)) {
      const resolved = resolve(folder);
      if (SCRATCH.test(basename(resolved))) {
        folderName = basename(resolved);
        scratchDir = resolved;
      }
    } else if (sourcePath !== undefined && inScratch(sourcePath)) {
      scratchDir = dirname(resolve(sourcePath));
      folderName = basename(scratchDir);
    }
  }

  const payload = {
    draft,
    kinds,
    hashes: { draft: draftHash, kinds: kindsHash },
    site: Boolean(site),
    shared: Boolean(shared),
    folder: folderName,
  };
  const finalTitle = typeof title === 'string' && title.trim() ? title.trim() : draft.title;
  const templateHtml = renderStaticHtml({ data: payload, title: finalTitle });
  const stateKey = `contract-${draft.type}-${draft.name}-${draftHash}`;
  const summary = escaped(`ok: sha256 ${draftHash} — ${Interview.quoted(draft.title, h.homes, h.fold)}`);

  return {
    ok: true,
    kind: 'contract',
    title: finalTitle,
    data: payload,
    summary,
    templateHtml,
    stateKey,
    extra: {
      warnings: warnings.map(([p, why]) => [p, why]),
      draftHash,
      kindsHash,
      site: Boolean(site),
      shared: Boolean(shared),
      folder: folderName,
      scratchFolder: scratchDir,
    },
  };
}

export function validateContractAnswers({ draftPath, draftData, draftBytes, answersText, blockData, scratchFolder, shared = false } = {}) {
  let draft, dBytes, providedDraftHash;
  if (draftPath !== undefined) {
    if (typeof draftPath !== 'string' || !draftPath.trim() || pathFault(draftPath)) {
      return { ok: false, error: 'draftPath must be a plain path without control characters.', next: 'Pass a valid path to draft.interview.json.' };
    }
    const read = readJsonData(draftPath, 'draft');
    if (!read.ok) return { ok: false, error: [...read.lines, read.error].join('\n'), next: read.next };
    draft = read.value;
    dBytes = read.bytes;
  } else if (draftData && typeof draftData === 'object' && !Array.isArray(draftData)) {
    if (draftData.draft && typeof draftData.draft === 'object' && !Array.isArray(draftData.draft)) {
      draft = draftData.draft;
      providedDraftHash = draftData.hashes && typeof draftData.hashes.draft === 'string' ? draftData.hashes.draft : undefined;
      dBytes = draftBytes || Buffer.from(JSON.stringify(draft), 'utf8');
    } else {
      draft = draftData;
      dBytes = draftBytes || Buffer.from(JSON.stringify(draft), 'utf8');
    }
  } else {
    return { ok: false, error: 'Either draftPath or draftData is required.', next: 'Pass draftPath or draftData for the interview draft.' };
  }

  let block;
  if (answersText !== undefined) {
    if (typeof answersText !== 'string') {
      return { ok: false, error: 'answersText must be a string.', next: 'Pass the answer block text from the page.' };
    }
    if (Buffer.byteLength(answersText, 'utf8') > Interview.LIMITS.bytes) {
      return {
        ok: false,
        error: `block: file: larger than the limit of ${Interview.LIMITS.bytes.toLocaleString('en-US')} bytes`,
        next: 'Make the block smaller than the limit, then send it again.',
      };
    }
    try {
      block = JSON.parse(unfence(answersText));
    } catch (e) {
      const at = e instanceof SyntaxError && /\(line (\d+) column (\d+)\)/.exec(e.message);
      return {
        ok: false,
        error: `cannot read block: not valid JSON${at ? `, at line ${at[1]} column ${at[2]}` : ''}`,
        next: 'Copy the block again from the page, or send it again.',
      };
    }
  } else if (blockData && typeof blockData === 'object' && !Array.isArray(blockData)) {
    block = blockData;
  } else {
    return { ok: false, error: 'Either answersText or blockData is required.', next: 'Send or paste the answer block from the page.' };
  }

  const kb = kindsBytes();
  const kinds = JSON.parse(kb.toString('utf8'));
  const h = homes();
  const draftCheck = Interview.checkDraft(draft, kinds, h);
  if (draftCheck.refusals.length) {
    return {
      ok: false,
      refusals: draftCheck.refusals,
      error: `${draftCheck.refusals.map(([p, why]) => escaped(`draft: ${p}: ${why}`)).join('\n')}\ndraft: ${draftCheck.refusals.length} refusal(s)`,
      next: 'Fix the draft where each line above says, and check it with --check.',
    };
  }

  const draftHash = providedDraftHash || sha256(dBytes);
  const kindsHash = sha256(kb);
  const { refusals } = Interview.checkBlock(block, draft, kinds, { draft: draftHash, kinds: kindsHash });
  if (refusals.length) {
    return {
      ok: false,
      refusals,
      error: `${refusals.map(([p, why]) => escaped(`block: ${p}: ${why}`)).join('\n')}\nblock: ${refusals.length} refusal(s)`,
      next: 'Copy the block again from the page, or send it again, then run the command again.',
    };
  }

  const { changes, pushback, warnings } = Interview.readBack(block, draft, kinds, { ...h, shared: Boolean(shared) });
  const stdoutLines = [
    'Changes:',
    ...(changes.length ? changes : ['  none']),
    'Push back on:',
    ...(pushback.length ? pushback : ['  none']),
    ...warnings.map(([name, why]) => `warning: ${name}: ${why}`),
  ].map(escaped);
  const okLine = escaped(`ok: the block matches its draft, sha256 ${draftHash} — ${Interview.quoted(draft.title, h.homes, h.fold)}`);
  const text = [...stdoutLines, okLine].join('\n');

  let answersFile = null;
  if (typeof scratchFolder === 'string' && scratchFolder.trim() && !pathFault(scratchFolder)) {
    const resolved = resolve(scratchFolder);
    if (SCRATCH.test(basename(resolved)) && !inWorkTree(resolved)) {
      try {
        if (lstatSync(resolved).isDirectory()) {
          answersFile = join(resolved, 'answers.txt');
          writeFileSync(answersFile, `${text}\n`, 'utf8');
        }
      } catch {
        answersFile = null;
      }
    }
  }

  return {
    ok: true,
    draftHash,
    kindsHash,
    changes,
    pushback,
    warnings,
    stdoutLines,
    okLine,
    text,
    summary: text,
    answersFile,
  };
}
