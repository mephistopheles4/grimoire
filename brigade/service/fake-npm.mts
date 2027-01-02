// A stand-in for `npm ci` and the registry behind it (./npm.ts), in the test's own process: it installs what a folder's lockfile
// names from what the test published, checks each hash, leaves optional packages out and runs no script. What only the real npm
// can show, such as its settings or a run past its time, is tested with that one (./acp.test.mts, on ./fake-registry.mts).
// `fakeInstall` stands in for `npm install` of the language servers: it takes the latest version that fits what was asked, and
// skips one that is there already. It reads and writes no lockfile and checks no hash. ./code.test.mts runs the real one too.

import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { installFakes } from './fake-language-server.mts';
import { filesOf } from './fake-registry.mts';
import type { npmCi, npmInstall } from './npm.ts';

type Locked = { resolved: string; integrity: string; optional?: true };

export function fakeNpm() {
  const published = new Map<string, { files: Record<string, string>; integrity: string }>();
  const npm = {
    /** The folder each install ran in. */
    runs: [] as string[],
    /** Every package file that was asked for. */
    asked: [] as string[],
    /** Set to a promise to hold each package file back until it is settled. */
    held: undefined as Promise<unknown> | undefined,
    /** Publishes a package of the given files, and answers its entry in a lockfile. */
    publishFiles(name: string, version: string, files: Record<string, string>, fields: object = {}) {
      const all = { ...files, 'package.json': JSON.stringify({ name, version, ...fields }) };
      const resolved = `stand-in:${name}/-/${version}.tgz`;
      const integrity = `sha512-${createHash('sha512').update(JSON.stringify(all)).digest('base64')}`;
      published.set(resolved, { files: all, integrity });
      return { version, resolved, integrity, hasInstallScript: true as const };
    },
    ci: (async (folder, _ms, signal) => {
      npm.runs.push(folder);
      const { packages } = JSON.parse(readFileSync(join(folder, 'package-lock.json'), 'utf8')) as { packages: Record<string, Locked> };
      for (const [path, { resolved, integrity, optional }] of Object.entries(packages)) {
        if (path === '' || optional) continue;
        npm.asked.push(resolved);
        if (!signal.aborted) await Promise.race([npm.held, once(signal, 'abort')]);
        if (signal.aborted) return { end: 'stopped', problem: new Error('stopped'), isIntegrity: false };
        const found = published.get(resolved);
        if (found?.integrity !== integrity) return { end: 'failed', problem: new Error(found ? 'not the hash of the lockfile' : 'not published'), isIntegrity: found !== undefined };
        for (const [file, text] of Object.entries(found.files)) {
          mkdirSync(dirname(join(folder, path, file)), { recursive: true });
          writeFileSync(join(folder, path, file), text);
        }
      }
      return { end: 'done' };
    }) as typeof npmCi,
  };
  return npm;
}

/**
 * `folder` is one to make the packages in. Each is a fake of ./fake-language-server.mts, with an empty file `mark.js` that the service does not
 * look for: a test takes it away to see whether an install puts it back.
 */
export function fakeInstall(folder: string) {
  const published = new Map<string, Map<string, Record<string, string | Buffer>>>();
  let cut = new AbortController();
  const npm = {
    /** Every package file that was asked for, as `name@version`. */
    asked: [] as string[],
    /** Set to a promise to hold each package file back until it is settled. */
    held: undefined as Promise<unknown> | undefined,
    /** Publishes a package as the latest version. */
    publish(name: string, version: string) {
      const made = mkdtempSync(join(folder, 'made-'));
      installFakes(made);
      const files = filesOf(join(made, 'node_modules', name));
      const manifest = JSON.stringify({ ...JSON.parse(String(files['package.json'])), name, version });
      published.set(name, (published.get(name) ?? new Map()).set(version, { ...files, 'package.json': manifest, 'mark.js': '' }));
    },
    /** Ends the install that runs, as another program could. */
    end() {
      cut.abort();
      cut = new AbortController();
    },
    install: (async (tools, packages, _ms, signal) => {
      const over = AbortSignal.any([signal, cut.signal]);
      for (const asked of packages) {
        const [, name, wanted] = /^(.+)@([^@]+)$/.exec(asked)!;
        const version = [...(published.get(name)?.keys() ?? [])].filter(one => wanted === 'latest' || one.split('.')[0] === wanted).at(-1);
        if (version === undefined) return { end: 'failed', problem: new Error('not published'), isIntegrity: false };
        const root = join(tools, 'node_modules', name);
        // As npm does, it takes a package of that version that is there for whole.
        if (existsSync(join(root, 'package.json')) && JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version === version) continue;
        npm.asked.push(`${name}@${version}`);
        if (!over.aborted) await Promise.race([npm.held, once(over, 'abort')]);
        if (over.aborted) return { end: 'stopped', problem: new Error('stopped'), isIntegrity: false };
        for (const [file, text] of Object.entries(published.get(name)!.get(version)!)) {
          mkdirSync(dirname(join(root, file)), { recursive: true });
          writeFileSync(join(root, file), text);
        }
      }
      return { end: 'done' };
    }) as typeof npmInstall,
  };
  return npm;
}
