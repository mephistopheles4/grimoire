// Rule 2 of scripts/check.mjs. No fixed paths in anything a skill or the mod ships.
//
// This read files named SKILL.md, so the three patterns never ran against a
// skill's lib/, reference/, renderer or schema. A hardcoded home directory
// anywhere but the skill's own prose passed the gate that exists to catch it.
//
// Scoped to skills/ and the mod's folders, plus the two places isContainerConfig
// names below, and not to the whole tree, because
// the rule is about what lands on somebody else's computer under an install
// route nobody here chooses. A repository script is not that, and
// tests/check-paths.test.mts
// carries all five of these patterns on purpose — as the strings that prove
// the rule works. Counted from the file rather than remembered: an earlier
// draft of this comment said two, and the third was added in the same change
// that wrote it.
//
// The five, in order: the config folder under a home; a Linux home; a
// Windows home after any drive letter, with any number of backslashes, a
// forward slash or VS Code's encoded colon, and the bare root a name is
// joined to; a Mac home, a file link to one, and the bare root; and the same
// Windows home as Git Bash, WSL and Cygwin write it. `/Users` is matched
// case-sensitively, because lowercase /users/42 is a REST route. It must not
// follow a word character, a dot or a dash, so a URL route such as
// api/Users/42 passes. A `$` after a root is a template or shell variable
// joined to it. `\r?$` because a CRLF checkout leaves `\r` on every
// line split here. The rule reads text as written; what it does not catch,
// and why, is the threat model's R3 and R9, the one list of those to keep in step.

import { readFileSync } from 'node:fs';
import { masked, printable } from './printable.mts';
import { excerpt, isContainerConfig, isShipped, pathsIn } from './shipped.mts';
import { walk } from './tree.mts';

const FIXED = [
  /~\/\.claude/,
  /\/home\/[a-z$]/i,
  /(?<![A-Za-z])[A-Za-z](?::|%3A)(?:\\+|\/)Users(?!\w)/i,
  /(?<![\w.-])\/Users(?:\/[A-Za-z]|\/?(?=['"`$]|\r?$))/,
  /(?<![\w.-])(?:\/mnt|\/cygdrive)?\/[A-Za-z]\/Users(?:\/[A-Za-z]|\/?(?=['"`$]|\r?$))/,
];
const isReadForPaths = (src: string) => isShipped(src) || isContainerConfig(src);

export function fixedPathProblems(root: string, files = walk(root).files) {
  const problems: string[] = [];
  const fail = (m: string) => problems.push(m);
  const { rel } = pathsIn(root);
  for (const shipped of files.filter(f => isReadForPaths(rel(f)))) {
    // The block-quote exemption is markdown only. `>` opens a quotation in prose
    // and means nothing in JavaScript, JSON or HTML, so honouring it everywhere
    // would let a fixed path walk through the gate on any line that happened to
    // start with one. The exemption exists because a quoted example is not an
    // instruction, and only a markdown file can quote.
    const quotable = shipped.endsWith('.md');
    readFileSync(shipped, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (quotable && line.trimStart().startsWith('>')) return;
        // One failure a line: C:/Users/ matches two patterns, and one fix
        // clears both.
        if (FIXED.some(re => re.test(line))) {
          fail(`${rel(shipped)}:${i + 1} holds a fixed path: ${printable(excerpt(masked(line.trim())))}`);
        }
      });
  }
  return problems;
}
