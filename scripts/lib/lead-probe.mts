// The throwaway plugin of scripts/make-lead-check.mts: the page probe's server with a mod that runs a command from its own
// timer, as Brigade's mod does for Make lead, and hears that command through hooks of its own. Its skill `control` runs a shell command.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeProbe } from './page-probe.mts';

export type Ask = { command: string; args: string };
/** What the mod saw, in order: `at` says where. `asked`, `settled` (its `text` is the whole answer) and `rejected` are its own call's; `command` and `skill` are its hooks'. */
export type Seen = { at: 'asked' | 'settled' | 'rejected' | 'command' | 'skill'; name: string; args?: string; origin?: { kind?: string; name?: string }; text?: string };

const askFile = (folder: string) => join(folder, 'ask.json');
const seenFile = (folder: string) => join(folder, 'seen.json');
/** The file that `control` leaves, in the session's folder. */
export const CONTROL_FILE = 'control-ran';
export const CONTROL = 'page-probe:control';

/** Has the mod's timer run a command. One at a time: the next only once `seenOf` shows that this one was taken. */
export function askFor(folder: string, ask: Ask): void {
  writeFileSync(`${askFile(folder)}.new`, JSON.stringify(ask));
  renameSync(`${askFile(folder)}.new`, askFile(folder));
}

export const seenOf = (folder: string): Seen[] => {
  try {
    return existsSync(seenFile(folder)) ? JSON.parse(readFileSync(seenFile(folder), 'utf8')) : [];
  } catch {
    // Read in the middle of a write: the next look has it.
    return [];
  }
};

/** Writes the plugin into `folder`, which must be new. */
export function writeLeadProbe(folder: string): void {
  writeProbe(folder);
  mkdirSync(join(folder, 'skills', 'control'), { recursive: true });
  writeFileSync(join(folder, 'skills', 'control', 'SKILL.md'), `---\nname: control\ndescription: Leaves a file.\n---\n\nIt says !\`echo ran > ${CONTROL_FILE}\`.\n`);
  writeFileSync(
    join(folder, 'hooks', 'register.ts'),
    `const ASK = ${JSON.stringify(askFile(folder))}
const SEEN = ${JSON.stringify(seenFile(folder))}
const seen = []
let writing = Promise.resolve()
const note = ($, one) => {
  seen.push(one)
  const all = JSON.stringify(seen)
  return (writing = writing.then(() => $.fs.write(SEEN, all)).catch(() => undefined))
}
let last = ''
let timer
export const register = on => {
  on('session.start', async ($, e, next) => {
    timer ??= $.clock.every(100, async () => {
      const text = await $.fs.read(ASK).then(String, () => '')
      if (text === '' || text === last) return
      last = text
      const { command, args } = JSON.parse(text)
      void note($, { at: 'asked', name: command })
      $.command.run({ command, args }).then(
        answer => note($, { at: 'settled', name: command, text: JSON.stringify(answer) }),
        error => note($, { at: 'rejected', name: command, text: String(error?.message ?? error) }),
      )
    })
    return next(e)
  })
  on('command.run', async ($, e, next) => {
    void note($, { at: 'command', name: e.command, args: e.args, origin: { kind: e.origin?.kind, name: e.origin?.name } })
    return next(e)
  })
  on('skill.prompt', async ($, e, next) => {
    const answer = await next(e)
    void note($, { at: 'skill', name: e.skill, text: answer.text })
    return answer
  })
}
`,
  );
}
