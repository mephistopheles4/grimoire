#!/usr/bin/env node
// groundtrack renderer. Zero dependencies. One flightpath file in, one
// self-contained HTML page out.
//
//   node render.mjs <topic>.flightpath.json
//     --check          validate; refusals on stderr, exit 1; findings on stdout
//     --out <page>     write one self-contained HTML file
//     --text [<run>]   print the tree to stdout
//     --graph <id>     which graph of the change to read
//
// Validation, findings, text formatting, and HTML rendering live in ./page.mjs
// so the CLI and Brigade's skill-page service share one implementation.

import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  Groundtrack,
  check,
  findings,
  text,
  page,
  renderStaticHtml,
  buildHostedViewSpec,
  loadPageInput,
  say,
  refuse,
  tell,
  named,
  clip,
  PRINTED,
} from './page.mjs';

export { Groundtrack, check, findings, text, page, renderStaticHtml, buildHostedViewSpec, loadPageInput };

const USAGE =
  'usage: node render.mjs <topic>.flightpath.json [--check] [--out page.html] [--text [run]] [--graph <id>]\n' +
  '  --check        validate; refusals on stderr, exit 1; findings on stdout\n' +
  '  --out <page>   write one self-contained HTML file\n' +
  '  --text [run]   print the tree to stdout for one run, by name or index\n' +
  '  --graph <id>   which graph --text reads. Needed when the file states more than one';

/** The command, as a function that returns its exit code. It never calls
 * `process.exit`: on Linux and macOS a write to a piped stdout is
 * asynchronous, and exiting at once cuts off whatever has not drained yet.
 * Setting `process.exitCode` lets Node finish writing, then exit. */
function main(argv) {
  const args = argv.slice(2);
  const usage = () => {
    console.error(USAGE);
    say('NEXT: Run it again as the usage line above shows.');
    return 2;
  };

  const has = n => args.includes(n);
  /* Each argument is judged at its own index. Looking the index up by value
   * finds the first occurrence rather than the position being examined, so a
   * repeated value makes the guard read the wrong neighbour. */
  const valueOf = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const VALUED = ['--out', '--text', '--graph'];
  /* A flag that takes a value has two ways to arrive without one: last on the
   * line, or followed by another flag. --text's value is optional, so it is
   * not refused for a missing one; --out and --graph are. */
  const missingValue = n => args.some((a, i) => a === n && (args[i + 1] === undefined || args[i + 1].startsWith('--')));
  if (missingValue('--out') || missingValue('--graph')) return usage();

  const positional = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
  if (positional.length !== 1) return usage();
  const file = positional[0];
  /* The file the last guard names, at the end of this module, if a crash
   * escapes everything below. */
  reading = file;

  const outPath = has('--out') ? valueOf('--out') : undefined;
  const wantText = has('--text');
  const runArg = wantText && valueOf('--text') !== undefined && !valueOf('--text').startsWith('--') ? valueOf('--text') : undefined;
  const graphArg = has('--graph') ? valueOf('--graph') : undefined;

  let prog;
  try {
    /* Hardened before anything asks the file a question: JSON.parse hands
     * back plain objects, so an unhardened node map answers constructor with
     * a function and the not-a-node guard stops firing. */
    prog = Groundtrack.hardenKeys(JSON.parse(readFileSync(file, 'utf8')));
  } catch (e) {
    /* The parser's own message can quote the start of the file, so a file
     * that is not JSON is named with where it broke and none of its text. */
    if (e instanceof SyntaxError) {
      const at = /\(line (\d+) column (\d+)\)/.exec(e.message);
      refuse(`cannot read ${named(file)}: not valid JSON${at ? `, at line ${at[1]} column ${at[2]}` : ''}`, "Fix the file's JSON there, then run the command again.");
    } else refuse(`cannot read ${named(file)}: ${e.code || e.name}`, 'Name a flightpath file that is at that path and readable.');
    return 2;
  }

  const errs = check(prog, file);
  if (errs.length) {
    for (const e of errs) say(e);
    refuse(`${file}: ${errs.length} refusal(s)`, 'Fix the file where each line above says, then run --check again.');
    return 1;
  }

  const notes = findings(prog);

  /* --graph names the one graph a reading is of, and only --text is a reading
   * of one. --check validates every graph of the change. The page carries
   * every graph and puts a picker over them, so it is not a reading of one
   * either — and *which sheet it opens on* is a thing this flag does not do.
   * Accepting it in either case and quietly ignoring it would answer a
   * question the reader asked with one they did not, at exit 0 and in
   * silence, which is the failure this validator exists to refuse. */
  if (graphArg !== undefined && !wantText) {
    refuse(
      `${file}: --graph names the one graph a reading is of, and only --text is one. --check validates every graph, and the page carries every graph and offers a sheet picker over them — it does not open on a named sheet.`,
      'Drop --graph, or add --text.',
    );
    return 2;
  }

  /* A graph the reader named, refused by name when the file has not got it. */
  let graphIndex = 0;
  if (graphArg !== undefined) {
    graphIndex = prog.graphs.findIndex(g => g.id === graphArg);
    if (graphIndex < 0) {
      refuse(`${file}: no graph called "${graphArg}". This file has: ${prog.graphs.map(g => `"${g.id}"`).join(', ')}`, 'Name one of those graphs with --graph.');
      return 1;
    }
  }

  if (has('--check')) {
    for (const n of notes) tell(n);
    const runs = prog.graphs.reduce((s, g) => s + g.presets.length, 0);
    say(
      `ok: ${clip(prog.title, PRINTED)} — ${Object.keys(prog.nodes).length} node(s), ${prog.graphs.length} graph(s), ${runs} run(s), ${notes.length} finding(s)`,
    );
    return 0;
  }

  if (wantText) {
    /* Nothing ranks the graphs and nothing suggests one. A change with two
     * entry points has two starting points and no reason to prefer either, so
     * the command says what there is and stops rather than picking. The same
     * rule the skill already states for choosing a graph to draw. */
    if (prog.graphs.length > 1 && graphArg === undefined) {
      for (const g of prog.graphs) tell(`${g.id}  ${g.title}`);
      refuse(`${file}: this file states ${prog.graphs.length} graphs; their ids are listed above.`, 'Name one with --graph <id>.');
      return 1;
    }
    const graph = prog.graphs[graphIndex];
    let index;
    if (runArg !== undefined) {
      index = graph.presets.findIndex(p => p.name === runArg);
      if (index < 0 && /^\d+$/.test(runArg)) index = Number(runArg);
      if (index < 0 || !graph.presets[index]) {
        refuse(
          `${file}: no run called "${runArg}" in graph "${graph.id}". That graph has: ${graph.presets.map(p => `"${p.name}"`).join(', ')}`,
          'Name one of those runs after --text.',
        );
        return 1;
      }
    }
    console.log(text(prog, graphIndex, index));
    return 0;
  }

  /* A run writes its file and its page to scratch, never beside its input, so
   * a working tree does not collect untracked pages. The renderer therefore
   * requires an output path rather than choosing one. */
  if (!outPath) {
    say(
      `${file}: no page was named. This renderer writes no page beside its input, because a page dropped next to the file it was made from is an artifact nobody asked for and nothing cleans up.`,
    );
    console.error(USAGE);
    say('NEXT: Name the page to write with --out, in a scratch folder.');
    return 2;
  }

  /* An output path equal to the input overwrites the program with its own
   * page, and there is no copy. Refused rather than written. */
  const source = resolve(file);
  const target = resolve(outPath);
  const refuseSelf = () => {
    refuse(`${file}: --out names the file being rendered; this would replace the program with its own drawing.`, 'Write the page somewhere else.');
    return 2;
  };
  if (source === target) return refuseSelf();
  /* Two names can be one file. Comparing the text of the paths does not see a
   * symbolic link or a hard link, so the identity is read off the filesystem
   * as well. Only when both sides report a real device and inode: some
   * filesystems report zero for both, and two different files would then look
   * like one. */
  /* A page that cannot be written names the page, which is the path the
   * person chose, and not the input file, which is fine. */
  const cannotWrite = e => {
    refuse(`cannot write ${named(outPath)}: ${e.code || e.name}`, 'Name a page in a folder you can write to.');
    return 2;
  };
  try {
    const a = statSync(source);
    const b = statSync(target);
    if (a.dev && a.ino && a.dev === b.dev && a.ino === b.ino) return refuseSelf();
  } catch (e) {
    /* No such target yet is the ordinary case and means nothing to compare. */
    if (e.code !== 'ENOENT') return cannotWrite(e);
  }

  const html = page(prog);
  try {
    writeFileSync(target, html);
  } catch (e) {
    return cannotWrite(e);
  }
  say(`wrote ${named(outPath)}`);
  for (const n of notes) tell(n);
  return 0;
}

// This file is a command, not a module: nothing imports it. It used to run
// main() only when the path node was given matched its own, and through a
// symlinked skill directory the two never matched, so every command exited 0
// having done nothing. A check that says nothing reads as a file with no
// refusals. Run unconditionally, so no path can reach the silent case.
//
// The last guard. A crash the rules above do not foresee, such as nesting deep
// enough to overflow a JSON conversion, prints one line naming the file and
// the kind of error, never a stack trace, which would carry the install path.
// Not a size limit: it refuses nothing a rule above would accept.
let reading = 'groundtrack';
try {
  process.exitCode = main(process.argv);
} catch (e) {
  refuse(
    `${reading}: the renderer stopped on this file (${(e && e.code) || (e instanceof Error ? e.name : 'an error')})`,
    'Run --check on the file; if it stops the same way, make the file smaller or flatter, or tell the owner the kind of error above.',
  );
  process.exitCode = 2;
}
