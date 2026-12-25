// Where Brigade's pinned runtime packages are installed on this machine, for a script or test that starts the service
// with a home folder of its own and must not make it install them again.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { serviceFolder } from '../../brigade/dispatch.ts';

/** The folder that GRIMOIRE_DEPS_DIR names, else the installed plugin's own for this checkout's lock. Undefined when there is neither. */
export function brigadePackages(): string | undefined {
  if (process.env.GRIMOIRE_DEPS_DIR) return process.env.GRIMOIRE_DEPS_DIR;
  const lock = createHash('sha256').update(readFileSync(join(import.meta.dirname, '..', '..', 'brigade', 'deps', 'deps-package-lock.json'))).digest('hex');
  const folder = join(serviceFolder(homedir(), process.platform === 'win32' ? '\\' : '/'), 'deps', lock.slice(0, 16));
  return existsSync(join(folder, 'node_modules')) ? folder : undefined;
}
