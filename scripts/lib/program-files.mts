// The test files that may start a program (GRIM-874): what a line of tests/program-files.txt means, and what is wrong with a
// file at its end. The hook beside it (program-starts.mts) asks this. After the pact's gates/testlint/program-files.mts
// (mephistopheles4/the-pact, PACT-517). Importing this touches no file.

import { posix } from 'node:path';

export const LIST = 'tests/program-files.txt';
/** The systems a line may name, by the word it uses. */
const SYSTEMS: Record<string, string> = { linux: 'linux', windows: 'win32', macos: 'darwin' };
const LINE = /^([\w./-]+\.test\.m[jt]s)(?: \(([a-z, ]+)\))?: \S/;

/** Each file's path from the repository's root, to the systems its line names; none means every system. */
export type ProgramFiles = Map<string, string[]>;

/** The list's lines: `<path>: <reason>`, or `<path> (windows, macos): <reason>` where it starts a program on those alone. */
export function parseProgramFiles(text: string): ProgramFiles {
  const list: ProgramFiles = new Map();
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (line === '' || line.startsWith('#')) continue;
    const [, file, systems] = LINE.exec(line) ?? [];
    const words = systems?.split(', ') ?? [];
    const wrong = !file || words.some(word => !Object.hasOwn(SYSTEMS, word)) ? 'not "<path of a test file>: <reason>", with "(linux)", "(windows)" or "(macos)" after the path where it starts a program there alone' : list.has(file) ? 'a file already listed' : undefined;
    if (wrong) throw new Error(`${LIST} line ${i + 1}: ${wrong}\nNEXT: Write one test file to a line, once, by its path from the repository's root, with the reason it needs a real program.`);
    list.set(file, words.map(word => SYSTEMS[word]));
  }
  return list;
}

/** A test file and the test files it only brings in, as those in tests/ do with Brigade's own: each has its own line. */
export const broughtIn = (file: string, text: string): string[] =>
  [file, ...[...text.matchAll(/^import '(\.\.?\/[^']+\.test\.m[jt]s)';/gm)].map(([, path]) => posix.join(posix.dirname(file), path))];

const isOn = (systems: string[] | undefined, platform: string) => systems !== undefined && (systems.length === 0 || systems.includes(platform));

/** Whether one of `files`, which run in one process, may start a program on this system. */
export const mayStart = (list: ProgramFiles, files: string[], platform: string): boolean => files.some(file => isOn(list.get(file), platform));

/** What to say when `files` started `program` and may not. */
export const refusal = (files: string[], program: string): string =>
  `${files.join(', ')} started a program (${program}), and is not on ${LIST} for this system.\nNEXT: Hand the code a stand-in for the program, in the test's own process, as brigade/service/fake-machine.mts is for a member's program and git. If the test is about the program itself, put it in a file that is on the list. CONTRIBUTING.md ("A test starts no program") says more.`;

/**
 * What is wrong at the end of a process that ran `files`: a program they may not start, or lines they no longer need. Only a
 * full run judges a line, since a run of some tests may leave out the ones that start a program.
 */
export function problemsAtEnd({ list, files, platform, isFull, started }: { list: ProgramFiles; files: string[]; platform: string; isFull: boolean; started: string[] }): string[] {
  if (!mayStart(list, files, platform)) return started.length > 0 ? [refusal(files, [...new Set(started)].join(', '))] : [];
  if (!isFull || started.length > 0) return [];
  return files.filter(file => isOn(list.get(file), platform)).map(file => `${file} is on ${LIST} for this system and started no program.\nNEXT: If its tests were skipped here for a missing tool, leave its line. If it starts one on another system alone, name that system on its line. Else take the line off the list.`);
}
