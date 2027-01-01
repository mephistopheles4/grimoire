// The machine under a member, in the test's own process: `acp.ts` and `members.ts` take it in place of the real programs
// and git (./processes.ts, ./worktree.ts). The agent is the one of ./fake-agent.mts.
// A worktree is a plain folder, and a lock is known here alone. What only the real ones can show, such as a program
// that outlives its agent, is tested with those.

import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { NAME_REASONS, worktreeFolder } from '../start.ts';
import type { Machine } from './acp.ts';
import { fakeAgent } from './fake-agent.mts';
import { PLATFORM } from './ports.ts';
import type { Running } from './processes.ts';

/** The fake agent's own file, which a command can name. An adapter's file that becomes the agent is in the agent's folder. */
const AGENT = join(import.meta.dirname, 'fake-agent-program.mts');

/** Over every id a system gives a program, so that no check or kill by id can meet a real one. */
const FIRST_PID = 2 ** 30;

/** What git says comes in a later turn of the loop than the one that asked, as git is a program. */
const soon = async <T,>(work: () => T): Promise<T> => {
  await new Promise(done => setImmediate(done));
  return work();
};

type Program = { facts: Running; end: (code: number | null, by: NodeJS.Signals | null) => void };

export type FakeMachine = Machine & {
  /** The worktrees that are locked, each with the member's id it is locked under. */
  locks: Map<string, string>
  /** Ends a program from outside, as another program could. */
  kill: (pid: number) => void
};

/** `seat` is the folder each agent reads its plan from. */
export function fakeMachine(seat: string): FakeMachine {
  const programs = new Map<number, Program>();
  const locks = new Map<string, string>();
  let last = FIRST_PID;

  function open(program: string, [file, ...given]: readonly string[], { cwd, env }: { cwd: string; env: NodeJS.ProcessEnv }) {
    const pid = ++last;
    // An adapter's own file puts the folder in by itself.
    const args = given[0] === seat ? given.slice(1) : given;
    const [stdin, stdout, stderr] = [new PassThrough(), new PassThrough(), new PassThrough()];
    const child = Object.assign(new EventEmitter(), { pid, stdin, stdout, stderr });
    let stays = false;
    const end: Program['end'] = (code, by) => {
      if (!programs.delete(pid)) return;
      stdout.end();
      stderr.end();
      stdin.destroy();
      setImmediate(() => child.emit('exit', code, by));
    };
    programs.set(pid, { facts: { pid, startedAt: Date.now(), program }, end });
    const isOver = () => !programs.has(pid);
    // A program answers nothing in the turn of the loop that starts it.
    setImmediate(() => {
      if (isOver()) return;
      // Node ends at once on a file that is not there, and another file is no agent.
      if (!existsSync(file) || (file !== AGENT && dirname(file) !== seat)) return end(1, null);
      fakeAgent({
        folder: seat, args, pid, cwd, env, input: stdin, isOver,
        write: text => isOver() || stdout.write(text),
        error: text => isOver() || stderr.write(text),
        stays: () => (stays = true),
        exit: code => end(code, null),
      });
      stdin.once('end', () => stays || setImmediate(end, 0, null));
    });
    return child as unknown as ChildProcessWithoutNullStreams;
  }

  const isGone = (pid: number) => !programs.has(pid);
  const kill = (pid: number) => programs.get(pid)?.end(null, 'SIGKILL');
  return {
    locks,
    kill,
    processes: {
      open,
      isGone,
      isEnded: async ({ pid }) => isGone(pid),
      runningAs: async pid => programs.get(pid)?.facts ?? 'none',
      killTree: async pid => kill(pid),
      endGroup: () => {},
      endRecorded: async ({ pid }) => (kill(pid), true),
    },
    worktrees: {
      checkoutRefusal: () => soon(() => undefined),
      nameRefusal: (folder, name) => soon(() => (existsSync(worktreeFolder(folder, name, PLATFORM)) ? NAME_REASONS.worktree : undefined)),
      makeWorktree: ({ folder, name }, id) =>
        soon(() => {
          const worktree = worktreeFolder(folder, name, PLATFORM);
          mkdirSync(worktree, { recursive: true });
          locks.set(worktree, id);
          return { said: 'Fetched origin.', base: '0'.repeat(40) };
        }),
      install: () => soon(() => `Base: ${'0'.repeat(12)}.`),
      takeBack: ({ folder, name }) =>
        soon(() => {
          const worktree = worktreeFolder(folder, name, PLATFORM);
          // Git removes no worktree that is locked.
          if (locks.has(worktree)) return 'git';
          rmSync(worktree, { recursive: true });
        }),
      lockWorktree: (_folder, worktree, id) =>
        soon(() => {
          if (!existsSync(worktree) || ![undefined, id].includes(locks.get(worktree))) return false;
          locks.set(worktree, id);
          return true;
        }),
      unlockWorktree: (_folder, id) =>
        soon(() => {
          for (const [worktree, by] of locks) if (by === id) locks.delete(worktree);
        }),
    },
  };
}
