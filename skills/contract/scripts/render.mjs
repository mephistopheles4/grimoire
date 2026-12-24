#!/usr/bin/env node
// The contract skill's interview script. Zero dependencies, Node 24.0.0 or
// later. It makes an interview's scratch folder, checks a draft, writes the
// page the person answers on, reads an answer block back against its draft,
// and deletes its own files.
//
//   node render.mjs --version
//   node render.mjs --new-folder ['<parent>']
//   node render.mjs '<draft>' --check
//   node render.mjs '<draft>' --out '<page>' [--site] [--shared]
//   node render.mjs '<draft>' --answers '<block>' [--shared]
//   node render.mjs --clean '<folder>' [--draft]
//
// The checks are the format: no schema file ships beside them.
// references/hiring.md states the same shapes in prose, and
// tests/contract-render.test.mts and tests/contract-interview.test.mts bind the
// two. The page's logic, the block check included, sits in interview.js; this
// script requires it, so the page and the script run one copy.

import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import {
  VERSION,
  SCRATCH,
  FILES,
  MARKER,
  sha256,
  escaped,
  homes,
  pathFault,
  named,
  kindsBytes,
  unfence,
  inScratch,
  inWorkTree,
  defaultParent,
  readJsonData,
  renderStaticHtml,
  validateContractAnswers,
} from './page.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const Interview = createRequire(import.meta.url)(resolve(here, 'interview.js'));

const USAGE =
  'usage:\n' +
  "  node render.mjs --version\n" +
  "  node render.mjs --new-folder ['<parent>']\n" +
  "  node render.mjs '<draft>' --check\n" +
  "  node render.mjs '<draft>' --out '<page>' [--site] [--shared]\n" +
  "  node render.mjs '<draft>' --answers '<block>' [--shared]\n" +
  "  node render.mjs --clean '<folder>' [--draft]";

/* -- what the script prints -------------------------------------------------
 *
 * A draft and a block are a stranger's text, and what this script prints
 * goes back to the agent and the terminal. So every line shows each control
 * character, each character Unicode draws as nothing, and the line and
 * paragraph separators as a `\uXXXX` escape: a string cannot split a line,
 * fake a refusal, move the cursor or hide text. */
const say = line => console.error(escaped(line));
/** A refusal: what failed, then on a `NEXT:` line what to do instead
 *  (AGENTS.md, "Refusals"). */
const refuse = (what, next) => {
  say(what);
  say(`NEXT: ${next}`);
};
/** A line to standard output: warnings, the change list and the push-back list. */
const tell = line => console.log(escaped(line));

/** A draft or a block read from disk: its bytes and its parsed value, or the
 *  exit code after saying why not. `label` names it in every line. The size
 *  limit is checked before the file is read. A file that is not JSON is named
 *  with where it broke and none of its text: the parser's message can quote
 *  it. */
function readJson(file, label, strip = s => s) {
  const res = readJsonData(file, label, strip);
  if (!res.ok) {
    for (const line of res.lines) say(line);
    refuse(res.error, res.next);
    return { code: res.code };
  }
  return { bytes: res.bytes, value: res.value };
}

function newFolder(parentArg) {
  const parent = parentArg === undefined ? defaultParent() : resolve(parentArg);
  if (inWorkTree(parent)) {
    refuse('render.mjs: the parent folder is inside a git work tree, where the answers could be committed.', 'Name a folder outside any repository.');
    return 2;
  }
  const folder = join(parent, `contract-interview-${randomBytes(8).toString('hex')}`);
  const fault = pathFault(folder);
  if (fault) {
    refuse(`render.mjs: the scratch folder's path holds ${fault}, which could split a command.`, 'Name a parent folder whose path holds no control character.');
    return 2;
  }
  try {
    mkdirSync(folder);
  } catch (e) {
    refuse(`cannot make a folder in ${named(parent)}: ${e.code || e.name}`, 'Name a parent folder you can write to.');
    return 2;
  }
  console.log(folder);
  return 0;
}

/** Delete the script's own files in a scratch folder: the page, the answers
 *  file and the text for a field, and with `--draft` the draft. Nothing else,
 *  and never the folder. */
function clean(folder, withDraft) {
  if (!SCRATCH.test(basename(resolve(folder)))) {
    refuse('render.mjs: --clean deletes only in a scratch folder, named contract-interview- and 16 lowercase hex digits. This folder is not one.', 'Name the scratch folder that --new-folder printed.');
    return 2;
  }
  let entries;
  try {
    if (!lstatSync(folder).isDirectory()) throw Object.assign(new Error(), { code: 'ENOTDIR' });
    entries = readdirSync(folder);
  } catch (e) {
    refuse(`cannot read ${named(folder)}: ${e.code || e.name}`, 'Name the scratch folder that --new-folder printed.');
    return 2;
  }
  const mine = [FILES.page, FILES.answers, FILES.fill, ...(withDraft ? [FILES.draft] : [])];
  for (const name of mine) {
    const p = join(folder, name);
    if (!entries.includes(name) || lstatSync(p).isDirectory()) continue;
    unlinkSync(p);
    tell(`deleted ${name}`);
  }
  const left = readdirSync(folder).length;
  tell(`${left} other ${left === 1 ? 'entry' : 'entries'} left in the folder, which stays`);
  return 0;
}

/* A sent block is the file that the page link keeps, and a pasted one is
 * written verbatim, fence and all. One surrounding code fence is stripped;
 * anything else is read as the block. */
function page(draft, draftBytes, opts) {
  return renderStaticHtml({ data: draft, draftBytes, site: opts.site, shared: opts.shared, folder: opts.folder });
}

/** `--answers`: check a block against its draft, then print the change list,
 *  the push-back list and the warnings. */
function answers(draftFile, blockFile, shared) {
  const d = readJson(draftFile, 'draft');
  if (!d.bytes) return d.code;
  const b = readJson(blockFile, 'block', unfence);
  if (!b.bytes) return b.code;
  const res = validateContractAnswers({ draftData: d.value, draftBytes: d.bytes, blockData: b.value, shared });
  if (!res.ok) {
    const lines = res.error.split('\n');
    for (const line of lines.slice(0, -1)) console.error(line);
    refuse(lines.at(-1), res.next);
    return 1;
  }
  for (const line of res.stdoutLines) console.log(line);
  console.error(res.okLine);
  return 0;
}

/** The first line of a file, read from its first bytes only. */
function firstLine(file) {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(MARKER.length + 2);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n).toString('utf8').split(/\r?\n/)[0];
  } finally {
    closeSync(fd);
  }
}

/** `--out`: check the draft, then write its page. */
function out(draftFile, pageFile, site, shared) {
  if (!pageFile.endsWith('.html')) {
    refuse('render.mjs: --out writes a page whose name ends in .html.', 'Name a page file that ends in .html.');
    return 2;
  }
  // lstat, not exists: a link at the target, even one to nothing, is not a
  // page this script wrote, and writing through it could land anywhere.
  let there;
  try {
    there = lstatSync(pageFile, { throwIfNoEntry: false });
  } catch (e) {
    refuse(`cannot read ${named(pageFile)}: ${e.code || e.name}`, 'Name a page file in a folder you can read.');
    return 2;
  }
  if (there) {
    let own = false;
    try {
      own = there.isFile() && firstLine(pageFile) === MARKER;
    } catch (e) {
      refuse(`cannot read ${named(pageFile)}: ${e.code || e.name}`, 'Name another page file.');
      return 2;
    }
    if (!own) {
      refuse('render.mjs: that file exists and is not a page this script wrote, so --out leaves it.', 'Name another page file.');
      return 2;
    }
  }
  const read = readJson(draftFile, 'draft');
  if (!read.bytes) return read.code;
  const kinds = JSON.parse(kindsBytes().toString('utf8'));
  const h = homes();
  const { refusals, warnings } = Interview.checkDraft(read.value, kinds, h);
  if (refusals.length) {
    for (const [path, why] of refusals) say(`draft: ${path}: ${why}`);
    refuse(`draft: ${refusals.length} refusal(s)`, 'Fix the draft where each line above says, and check it with --check.');
    return 1;
  }
  for (const [path, why] of warnings) tell(`warning: ${path}: ${why}`);
  // The top bar names the scratch folder, and only a scratch folder: any
  // other folder's name could be the person's own.
  const folder = !site && inScratch(pageFile) ? basename(dirname(resolve(pageFile))) : null;
  const html = page(read.value, read.bytes, { site, shared, folder });
  // A new page is created exclusively, so nothing put at the target since the
  // look above is written through.
  try {
    writeFileSync(pageFile, html, { flag: there ? 'w' : 'wx' });
  } catch (e) {
    refuse(`cannot write ${named(pageFile)}: ${e.code || e.name}`, 'Name a page file in a folder you can write to.');
    return 2;
  }
  say(`ok: wrote ${basename(pageFile)}, ${Buffer.byteLength(html).toLocaleString('en-US')} bytes, from sha256 ${sha256(read.bytes)} — ${Interview.quoted(read.value.title, h.homes, h.fold)}`);
  return 0;
}

/** The command, as a function that returns its exit code. It never calls
 * `process.exit`, so a piped stdout drains before Node exits. */
function main(argv) {
  const args = argv.slice(2);
  const usage = () => {
    console.error(USAGE);
    say('NEXT: Run one of the commands above, with its arguments in that order.');
    return 2;
  };
  const flags = args.filter(a => a.startsWith('--'));
  const values = args.filter(a => !a.startsWith('--'));
  for (const p of values) {
    const fault = pathFault(p);
    if (fault) {
      refuse(`render.mjs: a path given holds ${fault}, which could split a command.`, 'Name a path that holds no control character.');
      return 2;
    }
  }
  const only = (...allowed) => flags.every(f => allowed.includes(f)) && new Set(flags).size === flags.length;

  if (args.length === 1 && args[0] === '--version') {
    console.log(`render.mjs ${VERSION}, Node ${process.version}`);
    return 0;
  }

  if (args[1] === '--check' && args.length === 2 && values.length === 1) {
    const draftFile = values[0];
    const read = readJson(draftFile, 'draft');
    if (!read.bytes) return read.code;
    const draft = read.value;
    const kinds = JSON.parse(kindsBytes().toString('utf8'));
    const { refusals, warnings } = Interview.checkDraft(draft, kinds, homes());
    if (refusals.length) {
      for (const [path, why] of refusals) say(`draft: ${path}: ${why}`);
      refuse(`draft: ${refusals.length} refusal(s)`, 'Fix the draft where each line above says, then check it again.');
      return 1;
    }
    for (const [path, why] of warnings) tell(`warning: ${path}: ${why}`);
    // The hash comes first: Claude reads it from here, and the title is the
    // file's text, printed as a quoted, cut and masked literal.
    const h = homes();
    say(`ok: sha256 ${sha256(read.bytes)} — ${Interview.quoted(draft.title, h.homes, h.fold)}`);
    return 0;
  }
  if (args[1] === '--out' && values.length === 2 && args[2] === values[1] && args.length - 3 === flags.length - 1 && only('--out', '--site', '--shared')) {
    return out(values[0], values[1], flags.includes('--site'), flags.includes('--shared'));
  }
  if (args[1] === '--answers' && values.length === 2 && args[2] === values[1] && args.length - 3 === flags.length - 1 && only('--answers', '--shared')) {
    return answers(values[0], values[1], flags.includes('--shared'));
  }
  if (args[0] === '--new-folder' && only('--new-folder') && values.length <= 1 && (values.length === 0 || args[1] === values[0])) return newFolder(values[0]);
  if (args[0] === '--clean' && only('--clean', '--draft') && values.length === 1 && args[1] === values[0]) return clean(values[0], flags.includes('--draft'));
  return usage();
}
// The last guard. A crash no rule foresees prints one line naming the kind of
// error, never a stack trace, which would carry the install path.
try {
  process.exitCode = main(process.argv);
} catch (e) {
  console.error(`render.mjs: the script stopped (${(e && e.code) || (e instanceof Error ? e.name : 'an error')})`);
  console.error('NEXT: Run the command again; if it stops the same way, tell the owner the kind of error above.');
  process.exitCode = 2;
}
