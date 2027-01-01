// A stand-in for `npm ci` and the registry behind it (./npm.ts), in the test's own process: it installs what a folder's lockfile
// names from what the test published, checks each hash, leaves optional packages out and runs no script. What only the real npm
// can show, such as its settings or a run past its time, is tested with that one (./acp.test.mts, on ./fake-registry.mts).

import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { npmCi } from './npm.ts';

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
