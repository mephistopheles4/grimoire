#!/usr/bin/env node
// eagle-eye renderer. Zero dependencies. Box file in, one self-contained HTML page out.
//
//   node render.mjs <box.json> [--out <page.html>] [--check] [--sel <restore code>]
//
//   --check   validate and print the findings for the chosen set; write nothing
//   --sel     print the findings for a configuration ("eagle-eye: opt-id, opt-id"), write nothing
//
// Validation is hand-rolled (no ajv): the checks below ARE the schema. box.schema.json documents the same shape.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { validateBox, formatFindings, renderStaticHtml } from './lib/page.mjs';

const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf(n); return i >= 0 ? (args[i + 1] ?? true) : undefined; };
// Each argument is judged at its own index. This looked the index up with
// args.indexOf(a), which finds the first occurrence by value rather than the
// position being examined, so a repeated value made the guard read the wrong
// neighbour. Brute-forced over every argv combination up to length 5: 304
// parse differently from a positional implementation, and 48 of those select
// the wrong file — `--out p p q` read q when the box the user named was p.
const boxPath = args.find((a, i) => !a.startsWith('--') && !['--out', '--sel'].includes(args[i - 1]));
// A refusal says what failed, then on a `NEXT:` line what to do instead (AGENTS.md, "Refusals").
const refuse = (code, what, next) => { console.error(what); console.error(`NEXT: ${next}`); process.exit(code); };
const usage = () => refuse(2, 'usage: node render.mjs <box.json> [--out page.html] [--check] [--sel "eagle-eye: ids"]', 'Run it again as the line above shows.');
if (!boxPath) usage();
// A flag that takes a value has two ways to arrive without one: last on the
// line, where `flag` returns the boolean true, or followed by another flag.
// --out already tested for the first; --sel tested for neither.
//
// A bare trailing --sel reached findings() and called a string method on a
// boolean: "TypeError: code.replace is not a function". `--sel --check` was
// worse — findings() read "--check" as a restore code and threw an uncaught
// "unknown option" with a stack trace. Both belong at the usage line.
//
// A restore code never begins with --, so treating a following flag as a
// missing value costs nothing. Every occurrence is checked, not the first.
// Checked here, with the other argument errors, so it does not depend on the
// box being readable — and it exits 2, the code a missing box path produces.
const missingValue = n => args.some((a, i) => a === n && (args[i + 1] === undefined || args[i + 1].startsWith('--')));
if (missingValue('--sel') || missingValue('--out')) usage();
// A second --sel is refused, as the audit refuses it. `flag` reads the first and the audit's loop
// read the last, so a line with two named a different set in each script.
if (args.filter(a => a === '--sel').length > 1) usage();

function findings(box, code) {
  const res = formatFindings(box, code);
  if (!res.ok) refuse(2, res.error, res.next);
  return res.text;
}

// ---- main ----
let box;
try { box = JSON.parse(readFileSync(boxPath, 'utf8')); } catch (e) { refuse(2, `cannot read ${boxPath}: ${e.message}`, 'Name a box file that holds JSON, or fix its JSON where it says.'); }
const { errors, warnings, stats } = validateBox(box);
warnings.forEach(w => console.error(`warning: ${w}`));
if (errors.length) { errors.forEach(e => console.error(`error: ${e}`)); refuse(1, `${errors.length} error(s) in the box`, 'Fix the box where each error line says, then run --check again.'); }
console.error(`ok: ${box.title} — ${stats.dims} decisions, ${stats.opts} options, ${stats.edges} edges (${stats.argued} argued), ${stats.strawmen} strawmen`);

if (flag('--check') || flag('--sel') !== undefined) {
  console.log(findings(box, flag('--sel')));
  process.exit(0);
}

const html = renderStaticHtml({ data: box });
const out = flag('--out') && flag('--out') !== true ? resolve(flag('--out')) : resolve(dirname(resolve(boxPath)), basename(boxPath).replace(/\.box\.json$|\.json$/, '') + '.local.html');
writeFileSync(out, html);
console.error(`wrote ${out}`);
console.log(findings(box));
