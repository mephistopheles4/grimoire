// Prints how long a page file takes in this process and in the worker. For one CI run, not for main.
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadBrigadeDeps } from './deps.ts';
import { openPageFiles } from './page-files.ts';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..', '..');
const deps = await loadBrigadeDeps();
const KINDS = [
  ['eagle-eye', 'skills/eagle-eye/lib/page.mjs', 'skills/eagle-eye/examples/eagle-eye-skill.box.json'],
  ['contract', 'skills/contract/scripts/page.mjs', 'skills/contract/examples/release-notes.interview.json'],
  ['groundtrack', 'skills/groundtrack/scripts/page.mjs', 'docs/examples/realtime-shadows.flightpath.json'],
] as const;
const median = (all: number[]) => Math.round(all.sort((a, b) => a - b)[Math.floor(all.length / 2)]);

test('times', async t => {
  for (const [skill, builder, file] of KINDS) {
    const sourcePath = join(ROOT, file);
    const code = `
      const { parse } = await import(${JSON.stringify(pathToFileURL(join(deps.dir, 'node_modules/parse5/dist/index.js')).href)});
      const { partsOf } = await import(${JSON.stringify(new URL('../pages/page-parts.ts', import.meta.url).href)});
      const out = [];
      for (let i = 0; i < 2; i++) {
        const at = performance.now();
        const { loadPageInput } = await import(${JSON.stringify(pathToFileURL(join(ROOT, builder)).href)});
        const made = await loadPageInput({ sourcePath: ${JSON.stringify(sourcePath)} });
        partsOf(made.templateHtml, parse);
        out.push(performance.now() - at);
      }
      console.log(JSON.stringify(out));`;
    const here: number[][] = [[], []];
    const there: number[][] = [[], []];
    for (let i = 0; i < 7; i++) {
      JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' })).forEach((ms: number, n: number) => here[n].push(ms));
      const files = openPageFiles({ depsDir: deps.dir });
      for (const n of [0, 1]) {
        const at = performance.now();
        await files.load(skill, { sourcePath });
        there[n].push(performance.now() - at);
      }
      await files.close();
    }
    t.diagnostic(`TIMES ${process.platform} ${skill}: first ${median(here[0])} -> ${median(there[0])} ms, next ${median(here[1])} -> ${median(there[1])} ms`);
  }
});
