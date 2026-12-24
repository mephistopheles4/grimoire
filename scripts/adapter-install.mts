#!/usr/bin/env node
// Codex's adapter, installed for real on the system this runs on (GRIM-263).
//
//   node scripts/adapter-install.mts
//
// Runs the Brigade service's own install of the lockfile the plugin ships, from
// the npm registry, into a new temporary folder, and asks the installed adapter
// for its version. CI runs it on Linux, macOS and Windows. The tests install from
// a registry of their own, so only this shows that the shipped lockfile installs,
// and that what it leaves out is not needed to run. It needs no Codex and no sign-in.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adapterInstall, SHIPPED } from '../brigade/service/adapters.ts';
import { npmCi } from '../brigade/service/npm.ts';

const ADAPTER = '@agentclientprotocol/codex-acp';
const from = join(SHIPPED, 'codex');
const version = JSON.parse(readFileSync(join(from, 'adapter-package.json'), 'utf8')).dependencies[ADAPTER];
const made = mkdtempSync(join(tmpdir(), 'grimoire-adapter-'));

/** The service's log keeps npm's own words out; here they are the reason, so they are printed. */
async function ci(...args: Parameters<typeof npmCi>) {
  const ran = await npmCi(...args);
  if (ran.end !== 'done') console.error('problem' in ran ? ran.problem.message : `npm: ${ran.end}`);
  return ran;
}

function problem() {
  const program = join(to, 'node_modules', '@openai', `codex-${process.platform}-${process.arch}`);
  if (existsSync(program)) return 'the install brought a copy of Codex';
  const ran = spawnSync(process.execPath, [install.entry, '--version'], { encoding: 'utf8', timeout: 60_000 });
  return ran.status === 0 && ran.stdout.trim() === `${ADAPTER} ${version}` ? undefined : `the installed adapter did not answer with version ${version} (exit ${ran.status})`;
}

const to = join(made, 'codex');
const install = adapterInstall({ from, to, entry: join('node_modules', ...ADAPTER.split('/'), 'dist', 'index.js'), signal: new AbortController().signal, ci, noted: line => console.error(JSON.stringify(line)) });
try {
  const failed = (await install.ensure()) === 'installed' ? problem() : 'the install failed';
  if (failed) {
    console.error(`REFUSED: ${failed}.\nNEXT: Check that npm reaches its registry, then the lockfile in brigade/adapters/codex.`);
    process.exitCode = 1;
  } else console.log(`ok: ${ADAPTER} ${version} installs and runs on ${process.platform} ${process.arch}, with no copy of Codex`);
} finally {
  rmSync(made, { recursive: true, force: true, maxRetries: 5 });
}
