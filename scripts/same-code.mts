// After the pact's gates/typecheck/same-code.mts (mephistopheles4/the-pact 329eead9, PACT-210).
// Proof that a move to TypeScript changed no code (GRIM-652): each script a
// branch renamed from .mjs to .mts, or changed in place, against its version at
// the merge base, with types, comments and layout out and a relative load of a
// .mts read as .mjs. The last pull request of the move deletes this file.
//
//   npm ci --prefix pact/deps --ignore-scripts --no-bin-links
//   node scripts/same-code.mts [<base>]     base: origin/main
//
// It reads commits, never the working tree. It exits 0 when every pair is the
// same code and nothing old went without a pair. It exits 1 on an error, when a
// pair differs, with its lines, and when a script was deleted, or became a link,
// with nothing to compare it with. An added script has no old version: it is named.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
/** The packages of pact/deps, as scripts/toc.mjs loads them. */
const depsRequire = createRequire(join(REPO, 'pact', 'deps', 'package.json'));
const SCRIPT = /^(?!site\/)[^]*\.[cm]?[jt]sx?$/;
// A relative load of a .mts as esbuild prints it, or a whole string or template, which is stepped over: a load inside
// one is data, so its ending counts. A quote in a regular expression can put the reading out of step, up to the line's
// end for ' and ", and up to the next template for a backtick.
const LOAD = /(\bfrom |\bimport |\bimport\(|\bcreateRequire\(import\.meta\.url\)\()"(\.{1,2}\/[^"\n]+)\.mts"|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\[^])*`/g;

type Script = { path: string; text: string };

const esbuild = () => depsRequire('esbuild-wasm');

/** Ends esbuild's service, which would keep the process alive. */
export const stop = async (): Promise<void> => esbuild().stop();

/** A script's code alone, laid out afresh, one statement or part of one per line. */
async function codeOf({ path, text }: Script): Promise<string> {
  const options = { target: 'esnext', legalComments: 'none', charset: 'utf8', logLevel: 'silent' };
  // verbatimModuleSyntax keeps an import nothing uses, which esbuild would drop from TypeScript alone.
  const tsconfigRaw = { compilerOptions: { verbatimModuleSyntax: true } };
  const bare = await esbuild().transform(text, { ...options, tsconfigRaw, loader: /ts$/.test(path) ? 'ts' : 'js', minifyWhitespace: true });
  const { code } = await esbuild().transform(bare.code, { ...options, loader: 'js' });
  return code.replace(LOAD, (all: string, load?: string, path?: string) => (load ? `${load}"${path}.mjs"` : all));
}

/** The lines that differ between two versions of a script, `-` old and `+` new; empty when the code is the same. */
export async function differences(before: Script, after: Script): Promise<string[]> {
  const [was, is] = await Promise.all([codeOf(before), codeOf(after)]);
  if (was === is) return [];
  const parts: { added?: boolean; removed?: boolean; value: string }[] = depsRequire('diff').diffLines(was, is);
  return parts.filter(p => p.added || p.removed).flatMap(p => p.value.trimEnd().split('\n').map(l => `${p.added ? '+' : '-'} ${l}`));
}

/**
 * What `git diff --no-renames --name-status -z` says of the scripts: the pairs to compare, those only added, and those
 * that were there before and have nothing to be compared with, each with git's status letter.
 */
export function pairsOf(nameStatus: string): { pairs: [string, string][]; added: string[]; unpaired: string[] } {
  // As status, path, status, path: with --no-renames, a rename is a D and an A.
  const fields = nameStatus.split('\0');
  const scripts = fields.flatMap((status, i) => (i % 2 === 0 && SCRIPT.test(fields[i + 1] ?? '') ? [{ status, path: fields[i + 1] }] : []));
  const added = new Set(scripts.filter(s => s.status === 'A').map(s => s.path));
  const pairs: [string, string][] = [];
  const unpaired: string[] = [];
  for (const { status, path } of scripts) {
    const to = path.replace(/\.[cm]?js$/, '.mts');
    if (status === 'M') pairs.push([path, path]);
    else if (status === 'D' && added.delete(to)) pairs.push([path, to]);
    else if (status !== 'A') unpaired.push(`${status} ${path}`);
  }
  return { pairs, added: [...added], unpaired };
}

const git = (...args: string[]): string => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, windowsHide: true });

async function main([base = 'origin/main', ...rest]: string[]): Promise<boolean> {
  if (rest.length || base.startsWith('-')) throw new Error('it takes one argument, the base to compare with');
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const head = git('rev-parse', 'HEAD').trim();
  const { pairs, added, unpaired } = pairsOf(git('diff', '--no-renames', '--name-status', '-z', mergeBase, head));
  console.log(`same-code: ${head} against ${mergeBase}`);
  let differ = 0;
  for (const [from, to] of pairs) {
    const lines = await differences({ path: from, text: git('show', `${mergeBase}:${from}`) }, { path: to, text: git('show', `${head}:${to}`) });
    if (lines.length) differ += 1;
    console.log([`${lines.length ? 'differs' : 'same'}: ${from}${to === from ? '' : ` -> ${to}`}`, ...lines.map(l => `  ${l}`)].join('\n'));
  }
  for (const p of added) console.log(`added, not compared: ${p}`);
  for (const p of unpaired) console.log(`not compared (git status and path): ${p}`);
  const ok = !differ && !unpaired.length;
  if (!ok) console.log('NEXT: undo each difference, and give a renamed script its old name with the ending .mts; or list it with its reason in the pull request.');
  console.log(`RESULT: ${pairs.length - differ} the same, ${differ} differ, ${unpaired.length} not compared`);
  return ok;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = (await main(process.argv.slice(2))) ? 0 : 1;
  } catch (e) {
    console.log(`REFUSED: ${(e as Error).message}\nNEXT: run node scripts/same-code.mts [<base>] from a clone whose pact/deps is installed and whose base is fetched.`);
    process.exitCode = 1;
  } finally {
    // What the run said stands, whether or not esbuild was there to end.
    await stop().catch(() => {});
  }
}
