// The listener's stand-in: it opens no mic. It ends when the process it was given is gone.
import { appendFileSync } from 'node:fs';
const [, , parent, out] = process.argv;
const note = at => appendFileSync(out, `${JSON.stringify({ at, pid: process.pid, ppid: process.ppid, parent: Number(parent), cwd: process.cwd(), when: Date.now() })}\n`);
const isAlive = pid => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};
note('up');
setInterval(() => {
  if (isAlive(Number(parent))) return;
  note('ended');
  process.exit(0);
}, 500);
