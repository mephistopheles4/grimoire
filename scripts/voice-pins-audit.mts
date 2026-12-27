#!/usr/bin/env node
// Whether each pinned file of the voice runtime is still where the installer fetches it (GRIM-823).
//
//   node scripts/voice-pins-audit.mts
//
// It asks for the headers of each file that pins.mjs in skills/incantation/scripts/runtime and the languages beside it name, and
// of each wheel that a lock of theirs names by its address, and downloads none: the installer checks the hash of what it
// downloads. Each must have its pinned size, but for the addon's archives, whose size npm does not tell, and the wheels,
// whose size is not pinned. Most are models on pages of other people, who can take one down, and an install would then
// fail with nobody told. weekly-audit.yml runs it and opens an issue for the owner.
// It asks up to three times, so a short outage fails nothing. The check script does not run it: it uses the network.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { LANGUAGES } from '../skills/incantation/scripts/languages/index.mjs';
import { voicePins } from '../skills/incantation/scripts/runtime/pocket.mjs';
import { POCKET_PINS } from '../skills/incantation/scripts/runtime/pocket-pins.mjs';
import { ARCHIVES, FILES, SOURCES } from '../skills/incantation/scripts/runtime/pins.mjs';

type Pinned = { part: string; src: string; base: string; files: readonly (readonly unknown[])[] };
/** `size` is null where the size is not compared. */
type Wanted = { what: string; url: string; size: number | null };
type Head = (url: string) => Promise<{ status: number; size: number }>;

const TRIES = 3;
const AT_ONCE = 6;

export const head: Head = async url => {
  const res = await fetch(url, { method: 'HEAD', headers: { 'accept-encoding': 'identity', 'user-agent': 'incantation-installer' }, signal: AbortSignal.timeout(30_000) });
  return { status: res.status, size: Number(res.headers.get('content-length')) };
};

/** Every file the installer fetches by an address of its own. */
export function wanted(): Wanted[] {
  const english = (FILES as readonly Pinned[]).flatMap(g => g.files.map(([name, size]) => ({ what: `${g.part} ${name}`, url: `${SOURCES[g.src as keyof typeof SOURCES].origin}${g.base}${name}`, size: size as number })));
  const archives = ARCHIVES.map(a => ({ what: `addon ${a.name}`, url: `${SOURCES.npm.origin}${a.url}`, size: null }));
  const languages = LANGUAGES.flatMap(language => [...language.model, ...voicePins(language)].map(([name, path, size]) => ({ what: `${language.id} ${name}`, url: `${SOURCES.hf.origin}${path}`, size: size as number })));
  const wheels = Object.values(POCKET_PINS.LOCKS).flatMap(({ file }) =>
    [...readFileSync(new URL(`../skills/incantation/scripts/runtime/${file}`, import.meta.url), 'utf8').matchAll(/^(\S+) @ (https:\/\/\S+)/gm)].map(m => ({ what: `${file} ${m[1]}`, url: m[2], size: null })));
  return [...english, ...archives, ...languages, ...wheels];
}

/** One line for each file that is gone or has another size, after `TRIES` asks each. */
export async function missing(files: readonly Wanted[], ask: Head = head, pause = (ms: number) => new Promise<void>(done => setTimeout(done, ms))) {
  const bad: string[] = [];
  const next = files.values();
  const worker = async () => {
    for (const f of next) {
      let why = '';
      for (let i = 0; i < TRIES; i++) {
        if (i) await pause(20_000 * i);
        why = await ask(f.url).then(got => (got.status !== 200 ? `answers ${got.status}` : f.size !== null && got.size !== f.size ? `is ${got.size} bytes, pinned at ${f.size}` : ''), () => 'does not answer');
        if (!why) break;
      }
      if (why) bad.push(`${f.what} ${why}`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return bad.sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bad = await missing(wanted());
  for (const line of bad) console.log(`FAIL: ${line}`);
  if (bad.length) console.log('NEXT: Open the page of each file above. When it moved or is gone, pin another copy with the same sha256 in pins.mjs or the language\'s file in languages/, or choose another model.');
  else console.log('ok: every pinned voice file is where the installer fetches it');
  process.exitCode = bad.length ? 1 : 0;
}
