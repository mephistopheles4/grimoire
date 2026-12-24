// The text of brigade/recorded-stats.ts, which scripts/record-brigade-stats.mts
// writes, and how it compares two of them: by what Claude Code answered. The version that gave them is named and is no
// difference, or every Claude Code update would fail the check (GRIM-611).

const ENGINE = /^  engine: "(.*)",$/m;
const plain = (text: string) => text.replace(/\r\n/g, '\n');

/** Whether the two hold the same answers, and the version each was made on. */
export function compareRecordings(kept: string, now: string) {
  const [recordedOn, answeredBy] = [kept, now].map(text => ENGINE.exec(plain(text))?.[1]);
  return { isSame: plain(kept).replace(ENGINE, '') === plain(now).replace(ENGINE, ''), recordedOn, answeredBy };
}

/** The file for one recording. */
export function recordingText(recording: unknown) {
  return `// Written by scripts/record-brigade-stats.mts: what Claude Code's own
// \`$.fs.stat(path, { resolve: true })\` answered about each kind of real link,
// built for real in a temporary folder. \`realPath\` says where the answer's
// real path landed: the path itself, the link's target, or nowhere (absent).
// A rejection is its message, with the path and the plugin's name taken out.
// \`list\` is what \`$.fs.list\` answered for the folder holding them: the
// fields each entry carried, and each entry's kind and isLink by its name.
// Do not edit by hand; run the script with --write.

export const RECORDED = ${JSON.stringify(recording, null, 2).replace(/"([A-Za-z]+)":/g, '$1:')} as const
`;
}
