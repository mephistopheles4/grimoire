// The shipped files that a test may read as text, and why (GRIM-492), moved unchanged from tests/test-hygiene.test.mts
// by GRIM-554. lint/check.mts refuses a test that reads a shipped code file or a prompt not named here, and a pair here
// that no test reads any more. A new pair needs the owner's yes to it by name first, as before.

import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const TEXT_ALONE = 'only the text shows the rule';
const TWO_COPIES = 'two copies of one thing agree';
const NAMES = 'a name it uses exists there';
const RUN = 'it loads the code and runs it, or runs a copy of it';
const DOCUMENT = 'the document is the input: its commands, its example or its markers are read out and checked';
const PAGE = "a check of a finished page's style, kept by the owner's choice on GRIM-492";
/**
 * Each test file that may read shipped code, with the files it reads and why. The owner said yes to these on 2026-12-14
 * (GRIM-492). A new pair needs the owner's yes to it by name first.
 */
export const READS_SOURCE: Record<string, Record<string, string>> = {
  'brigade/voice/browser.test.mts': { 'brigade/voice/page-mic.js': RUN },
  'brigade/voice/popover-fit.test.mts': { 'brigade/voice/wisp-settings.js': RUN },
  'brigade/voice/wizard.test.mts': {
    'brigade/panel/draw.js': RUN,
    'brigade/voice/wizard.js': RUN,
    'skills/incantation/scripts/runtime/pins.mjs': RUN,
    'skills/incantation/scripts/wizard.mjs': RUN,
  },
  'tests/agent-check-guard.test.mts': { 'scripts/agent-check-guard.mjs': NAMES },
  // The script names two web hosts and no third, over https: a run shows only the hosts that one path calls.
  'tests/audit.test.mts': { 'skills/eagle-eye/audit.mjs': TEXT_ALONE },
  'tests/brigade-panel.test.mts': { 'brigade/panel/panel.css': PAGE },
  'tests/brigade-reminder.test.mts': { 'skills/head-chef/SKILL.md': NAMES },
  'tests/brigade-roster-rules.test.mts': { 'skills/head-chef/references/roster.md': DOCUMENT },
  'tests/brigade-test-kit.test.mts': { 'brigade/test-kit.ts': TEXT_ALONE },
  'tests/check-format.test.mts': { 'skills/eagle-eye/render.mjs': RUN },
  'tests/contract-interview.test.mts': { 'scripts/practice.mts': TWO_COPIES, 'skills/contract/references/template.md': DOCUMENT },
  'tests/contract-page.test.mts': {
    'skills/contract/assets/template.html': TEXT_ALONE,
    'skills/contract/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/contract/assets/vellum.bundle.css': TWO_COPIES,
  },
  'tests/contract-render.test.mts': { 'skills/contract/references/hiring.md': DOCUMENT },
  'tests/contract-schedules.test.mts': { 'skills/head-chef/references/CONTRACT.md': DOCUMENT },
  'tests/groundtrack-render.test.mts': {
    'skills/groundtrack/assets/template.html': TEXT_ALONE,
    'skills/groundtrack/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/groundtrack/assets/vellum.bundle.css': TWO_COPIES,
    'skills/groundtrack/scripts/groundtrack.js': TEXT_ALONE,
  },
  'tests/head-chef-evals.test.mts': {
    'skills/head-chef/SKILL.md': TWO_COPIES,
    'skills/head-chef/references/cleanup.md': DOCUMENT,
    'skills/head-chef/references/desktop.md': DOCUMENT,
    'skills/head-chef/references/posting.md': DOCUMENT,
    'skills/head-chef/references/roster.md': DOCUMENT,
    'skills/head-chef/references/starting.md': DOCUMENT,
  },
  'tests/incantation-skill.test.mts': {
    'skills/incantation/SKILL.md': DOCUMENT,
    // GRIM-429 S6.2a, the spec the owner approved on 2026-12-11: a test holds BACKCHANNELS and this paragraph to the same words;
    // GRIM-510 S5, the spec approved on 2026-12-18: and the progress beat to KNOBS.progressMs.
    'skills/incantation/references/tuning.md': TWO_COPIES,
    'skills/incantation/references/apps.md': NAMES,
    'skills/incantation/references/codex.md': TWO_COPIES,
  },
  'tests/practice.test.mts': { 'scripts/practice.mts': RUN },
  'tests/refusal-next.test.mts': {
    'brigade/mod/context-tool.ts': TEXT_ALONE,
    'brigade/mod/level-tool.ts': TEXT_ALONE,
    'brigade/mod/log-tool.ts': TEXT_ALONE,
    'brigade/mod/roster-tool.ts': TEXT_ALONE,
    'brigade/mod/sends.ts': TEXT_ALONE,
    'brigade/mod/start-tool.ts': TEXT_ALONE,
    'brigade/mod/stop-tool.ts': TEXT_ALONE,
    'brigade/register.tsx': TEXT_ALONE,
    'brigade/warning.tsx': TEXT_ALONE,
  },
  'tests/registry.test.mts': { 'skills/groundtrack/scripts/groundtrack.js': RUN },
  'tests/render.test.mts': {
    'skills/eagle-eye/SKILL.md': NAMES,
    'skills/eagle-eye/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/eagle-eye/assets/vellum.bundle.css': TWO_COPIES,
  },
  'tests/skillspector-scan.test.mts': { 'skills/eagle-eye/audit.mjs': RUN },
};

/** What a model reads as its prompt: a skill's SKILL.md, its contract and its references, and an agent's instructions. Not a README, a changelog or docs/. */
const PROMPT_FILE = /^skills\/[^/]+\/(?:(?:SKILL|CONTRACT)\.md$|references?\/.*(?<!changelog)\.md$)|(?:^|\/)(?:AGENTS|CLAUDE)\.md$/;
const CODE_FILE = /\.(?:ts|tsx|mts|cts|mjs|cjs|js|css|html|py|ps1|sh)$/;
export const SEEN_FILE = new RegExp(`${CODE_FILE.source}|\\.md$`);
const NOT_SHIPPED = /^(?:tests|video)\/|(?:^|\/)node_modules\/|\.test\.|(?:^|\/)(?:fake-[^/]*|stand-in\.m[jt]s)$/;

/** Whether a file, by its path in the repository, is a shipped code file or a prompt. */
export const isShippedCode = (rel: string) => (CODE_FILE.test(rel) || PROMPT_FILE.test(rel)) && !NOT_SHIPPED.test(rel);

/** Every shipped code file and prompt, by its path in the repository. */
export function shippedCode(dir = ROOT, out: string[] = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    if (entry.isDirectory()) shippedCode(full, out);
    else if (isShippedCode(rel)) out.push(rel);
  }
  return out;
}

