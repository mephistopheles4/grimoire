// Holds facts against the real Claude Code on this machine: starts it with this checkout and a throwaway probe plugin,
// a stand-in for the model and a Brigade service with a home of its own, runs each fact, and leaves nothing behind.

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { ownPlace } from '../../brigade/service/names.ts';
import { shortTmp, until } from '../../brigade/service/wait.mts';
import { brigadePackages } from './brigade-packages.mts';
import { startSession, type Session } from './claude-session.mts';
import { startFakeModel, type FakeModel } from './fake-model.mts';
import { PROBE_PREFIX } from './page-probe.mts';

/** `probe` is the probe plugin's folder, `work` the session's, and `address` the service's. */
export type Bench = { session: Session; model: FakeModel; probe: string; work: string; address: string };
export type Fact = { fact: string; run(bench: Bench): Promise<void> };
/** `writeProbe` writes the probe plugin into a folder that is not there yet. */
type Check = { name: string; facts: Fact[]; writeProbe(folder: string): void };

const root = join(import.meta.dirname, '..', '..');

/** Prints each fact as `ok` or `FAIL`, and ends the process: 0 when all hold or no Claude Code is here, 1 when one fails, 2 for an argument. */
export async function checkFacts({ name, facts, writeProbe }: Check): Promise<never> {
  if (process.argv.length > 2) {
    console.error(`Refused: ${name} takes no arguments.\nNEXT: Run node scripts/${name}.mts.`);
    process.exit(2);
  }
  const version = spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
  if (version.error || version.status !== 0) {
    console.log(`skipped: no Claude Code answers on this machine${process.platform === 'win32' ? ' as claude.exe' : ''} (${version.error?.message ?? `exit ${version.status}`})`);
    process.exit(0);
  }

  const scratch = realpathSync.native(mkdtempSync(join(shortTmp(), 'gpc-')));
  const home = join(scratch, 'home');
  const work = join(scratch, 'work');
  const probe = join(scratch, 'probe');
  const place = ownPlace(root, home);
  mkdirSync(place.folder, { recursive: true });
  mkdirSync(work);
  writeProbe(probe);

  const model = await startFakeModel(request => request.tools?.some(tool => tool.name.startsWith(PROBE_PREFIX)) === true);
  const packages = brigadePackages();
  const env: NodeJS.ProcessEnv = {
    // Nothing of a session around this one, nor its sign-in.
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC_|CLAUDE|GRIMOIRE_|GH_|NODE_OPTIONS$)/i.test(name))),
    HOME: home,
    USERPROFILE: home,
    // Claude Code leaves a folder in the temporary one.
    TEMP: scratch,
    TMP: scratch,
    TMPDIR: scratch,
    // The stand-ins are on this machine, so a proxy must not get their requests.
    NO_PROXY: '127.0.0.1',
    no_proxy: '127.0.0.1',
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    ANTHROPIC_BASE_URL: model.url,
    ANTHROPIC_API_KEY: 'none',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    // Every tool is in the request itself, so a fact can read what the model is offered. What tool search would list is not covered.
    ENABLE_TOOL_SEARCH: 'false',
    ...(packages ? { GRIMOIRE_DEPS_DIR: packages } : {}),
    // As root, which a container's user is, Claude Code offers bypass mode only in a sandbox. Nothing here runs a model's words.
    ...(process.getuid?.() === 0 ? { IS_SANDBOX: '1' } : {}),
  };

  // Started here and not by the session, so that it ends with this script.
  const service = spawn(process.execPath, [join(root, 'brigade', 'service', 'main.ts'), 'service', place.folder, place.address], { cwd: place.folder, env, stdio: 'ignore', windowsHide: true });
  const answers = () =>
    new Promise<boolean>(resolve => {
      const socket = net.connect(place.address, () => resolve(true)).on('error', () => resolve(false));
      socket.on('connect', () => socket.destroy());
    });

  let failed = 0;
  let session: Session | undefined;
  try {
    await until(async () => service.exitCode !== null || answers(), 'the Brigade service answers');
    if (service.exitCode !== null) throw new Error(`the Brigade service ended with exit ${service.exitCode}`);
    session = await startSession({ plugins: [probe, root], cwd: work, env });
    for (const { fact, run } of facts) {
      try {
        await run({ session, model, probe, work, address: place.address });
        console.log(`ok    ${fact}`);
      } catch (problem) {
        failed++;
        console.log(`FAIL  ${fact}\n      ${(problem as Error).message.replace(/\n/g, '\n      ')}`);
      }
    }
  } finally {
    await session?.close();
    const ended = new Promise<void>(resolve => (service.exitCode === null ? service.once('exit', () => resolve()) : resolve()));
    service.kill();
    await ended;
    model.close();
    rmSync(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(`${facts.length - failed} of ${facts.length} facts hold on Claude Code ${version.stdout.trim().split(/\s/)[0]}, ${process.platform}`);
  process.exit(failed === 0 ? 0 : 1);
}
