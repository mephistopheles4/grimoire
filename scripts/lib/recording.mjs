// How scripts/record-brigade-stats.mjs compares two recordings of what Claude
// Code answered: by the answers. The version that gave them is named and is no
// difference, or every Claude Code update would fail the check (GRIM-611).

const ENGINE = /^  engine: "(.*)",$/m;
const plain = text => text.replace(/\r\n/g, '\n');

/** Whether the two hold the same answers, and the version each was made on. */
export function compareRecordings(kept, now) {
  const [recordedOn, answeredBy] = [kept, now].map(text => ENGINE.exec(plain(text))?.[1]);
  return { isSame: plain(kept).replace(ENGINE, '') === plain(now).replace(ENGINE, ''), recordedOn, answeredBy };
}
