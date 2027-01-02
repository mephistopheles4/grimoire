// Starts the listener for a press on **Start listening**, before the chat has read the skill (incantation C201).
//
//   node press.mjs check   the setup check of guard.mjs: prints `ok`, or `guard` and the key of its line
//   node press.mjs start   starts `listen.mjs start press` on its own, and prints `listening` once its mic opens, or
//                          `listener error` and the reason
//
// The mod runs it. A process that the mod holds ends when the plugin reloads, so this one starts the listener as no child of
// the mod's and ends. The listener follows the chat's process, which CLAUDE_PID names. Nothing here prints a path, a token or
// a setting's value.

import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { keyOf, runGuard } from './guard.mjs';
import { PRESS_CODE, REASONS, ask, dropClaim, readChannel } from './listen.mjs';

const LISTEN = fileURLToPath(new URL('./listen.mjs', import.meta.url));
/** A device listing may take 15 s, and a slow disk more. */
const START_MS = 30_000;
const LOOK_MS = 50;

/** Starts the listener and answers what came of it. `run` starts the process; the rest is here for the tests. */
export async function startPressed({ home, run = () => spawn(process.execPath, [LISTEN, 'start', 'press'], { detached: true, stdio: 'ignore', windowsHide: true }), startMs = START_MS }) {
  const child = run();
  let over = null;
  child.once('error', () => (over = 'ended'));
  child.once('exit', code => (over = REASONS[code - PRESS_CODE] ?? 'ended'));
  for (const end = Date.now() + startMs; over === null && Date.now() < end; await new Promise(r => setTimeout(r, LOOK_MS))) {
    const channel = readChannel(home);
    // Another chat's listener may be there, and then this one ends by itself.
    if (channel?.pid !== child.pid || (await ask(channel, 'ping', 2000)) !== 'alive\n') continue;
    child.unref();
    return 'listening';
  }
  if (over === null) {
    child.kill();
    dropClaim(home, child.pid);
  }
  return `listener error ${over ?? 'ended'}`;
}

/** What the setup check says, as a key. */
export async function checkPressed(options) {
  const line = await runGuard(options);
  return line === 'ok' ? 'ok' : `guard ${keyOf(line)}`;
}

async function main(command) {
  if (command === 'check') return checkPressed({ home: homedir(), projectDir: process.cwd(), pathValue: process.env.PATH ?? process.env.Path, startDir: process.cwd() });
  if (command === 'start') return startPressed({ home: homedir() });
  return 'usage: press.mjs check | start\nNEXT: Run one of these commands.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const said = await main(process.argv[2]).catch(() => 'listener error settings');
  process.stdout.write(`${said}\n`, () => process.exit(said === 'ok' || said === 'listening' ? 0 : 1));
}
