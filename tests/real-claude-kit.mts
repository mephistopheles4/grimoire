// What the tests of the checks against a real Claude Code share: claude-page-check.test.mts and make-lead-check.test.mts.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { shortTmp } from '../brigade/service/wait.mts';
import { brigadePackages } from '../scripts/lib/brigade-packages.mts';

export const hasClaude = spawnSync('claude', ['--version'], { timeout: 60_000, windowsHide: true }).status === 0;

/** Named to the script, whose empty home has none: without them the service would fetch its own from npm. */
export const packages = brigadePackages();
export const noPackages = !packages && "Brigade's runtime packages are not installed here";

/** Without a sign-in of any kind. */
export const NO_SIGN_IN = { ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: '', GRIMOIRE_DEPS_DIR: packages };

/** The processes that name `folder` in their command line, where the system lists them as files. */
const runningIn = (folder: string): string[] =>
  !existsSync('/proc/self/cmdline') ? [] : readdirSync('/proc').filter(entry => /^\d+$/.test(entry)).flatMap(pid => {
    try {
      const command = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      return command.includes(folder) ? [command.replaceAll('\0', ' ')] : [];
    } catch {
      return [];
    }
  });

/** A run of `scripts/<script>` with a home and a temporary folder of its own. */
export function run(t: TestContext, script: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  const folder = mkdtempSync(join(shortTmp(), 'gpt-'));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const [home, temp] = [join(folder, 'h'), join(folder, 't')];
  mkdirSync(home);
  mkdirSync(temp);
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'scripts', script), ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, TEMP: temp, TMP: temp, TMPDIR: temp, ...env },
    timeout: 240_000,
  });
  return { status, stdout, stderr, left: [...readdirSync(home), ...readdirSync(temp), ...runningIn(folder)] };
}
