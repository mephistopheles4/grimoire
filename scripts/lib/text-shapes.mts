// Rules 3 and 3b of scripts/check.mjs: two shapes of text that may not be in the tree.

import { readFileSync } from 'node:fs';
import { CODE, pathsIn } from './shipped.mts';
import { walk } from './tree.mts';

// 3. The single-pass tag strip does not come back.
// CodeQL raised js/incomplete-multi-character-sanitization on this exact form,
// in two files, on the first scan. The output is not an HTML sink and the
// bypass is hard to build, so this guard holds a shape, not a hole.
// docs/security/scanners.md carries the triage.
const SINGLE_PASS = /=>\s*s\.replace\(\/<\[\^>\]\+>\/g/;

// 3b. No fenced code block declares no language.
//
// CodeRabbit raised one of these on #6, and there was no local gate to catch
// it. A bare fence renders without highlighting and tells a reader nothing
// about what they are looking at.
//
// This is a state machine and not a per-line regex, which is the same shape
// the rule started as. A naive regex matches the closing fence too, and every
// closing fence declares no language, so it reported sixteen lines of which
// thirteen were closing ones.
//
// The open fence is held whole, not as its first character. CommonMark closes
// a fence only on the same character, at the same length or longer, so ```` a
// four-backtick block holding a three-backtick example stays one block. Held
// as a character, the inner ``` closed the outer block and the example's own
// closing fence then read as a new bare one — a failure on correct markdown,
// in a repository whose files document fenced blocks. The same rule lets a
// ``` block hold a ~~~ line untouched.
//
// Only the bare fence is checked. markdownlint reports about forty long lines
// in this tree at its defaults, and that is a separate decision nobody has
// taken. See docs/security/scanners.md for why no linter is installed.
const FENCE = /^\s*(`{3,}|~{3,})\s*(\S*)/;

export function textShapeProblems(root: string, files = walk(root).files) {
  const problems: string[] = [];
  const fail = (m: string) => problems.push(m);
  const { rel } = pathsIn(root);
  for (const f of files.filter(f => CODE.test(f) || f.endsWith('.html'))) {
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (SINGLE_PASS.test(line)) {
          fail(`${rel(f)}:${i + 1} strips tags in one pass — repeat until the string stops changing`);
        }
      });
  }

  for (const md of files.filter(f => f.endsWith('.md'))) {
    let open: string | null = null;
    readFileSync(md, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const m = FENCE.exec(line);
        if (!m) return;
        const [, marker, lang] = m;
        if (open === null) {
          open = marker;
          if (!lang) fail(`${rel(md)}:${i + 1} opens a code fence with no language — say what the block holds`);
        } else if (marker[0] === open[0] && marker.length >= open.length && !lang) {
          open = null;
        }
      });
  }
  return problems;
}
