// What the site says about grimoire, in one place: the hosts, the skills and the example pages.
import grimoire from './marks/grimoire.svg?raw';
import incantation from './marks/incantation.svg?raw';
import headChef from './marks/head-chef.svg?raw';
import contract from './marks/contract.svg?raw';
import eagleEye from './marks/eagle-eye.svg?raw';
import groundtrack from './marks/groundtrack.svg?raw';
import oracle from './marks/oracle.svg?raw';
import mirari from './marks/mirari.svg?raw';

export const GITHUB = 'https://github.com/mephistopheles4/grimoire';
export const BLOB = `${GITHUB}/blob/main/`;

/** A path inside the site, with the base in front: url('install/') is /install/. */
export const url = (path = '') => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${path}`;

export const MARKS = { grimoire, incantation, 'head-chef': headChef, contract, 'eagle-eye': eagleEye, groundtrack, oracle, mirari };

/**
 * One install per host. `get` is what that install gives: [thing, YES | NO | CHECK].
 * The commands are the ones in the latest release's README; the install page repeats them.
 * Antigravity has no marketplace to ask, so its command names the release. The README's moves with each release,
 * and `readme` links to it in place of a command here, which would go stale.
 */
export const HOSTS = [
  {
    id: 'claude',
    name: 'Claude Code',
    commands: ['claude plugin marketplace add mephistopheles4/grimoire', 'claude plugin install grimoire@mephistopheles4'],
    get: [
      ['The seven skills', 'YES'],
      ['The Brigade page, with /brigade', 'YES'],
      ["incantation's mic band", 'YES'],
      ['head-chef needs node 24 on your PATH', 'CHECK'],
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    commands: ['codex plugin marketplace add mephistopheles4/grimoire', 'codex plugin add grimoire@mephistopheles4'],
    after: 'Then restart the Codex app.',
    get: [
      ['The seven skills', 'YES'],
      ['The Brigade panel, in the app', 'YES'],
      ['Voice, in the app, with $incantation', 'YES'],
      ['node 24 on the app’s PATH', 'CHECK'],
    ],
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    commands: [],
    readme: { text: 'Copy the command from the README', href: `${BLOB}README.md#install-the-whole-grimoire` },
    after: 'It is under Antigravity, and names the latest release.',
    get: [
      ['The seven skills', 'YES'],
      ['The Brigade panel, in the app', 'YES'],
      ['Voice, in the app, with /incantation', 'YES'],
      ['node 24 on your PATH', 'CHECK'],
    ],
  },
  {
    id: 'any',
    name: 'Any agent',
    commands: ['npx skills@latest add mephistopheles4/grimoire'],
    after: 'Cursor, Gemini CLI, Copilot, Windsurf, Zed, opencode and about seventy more.',
    get: [
      ['The seven skill folders', 'YES'],
      ['The Brigade page', 'NO'],
      ["incantation's mic band", 'NO'],
    ],
  },
];

/**
 * The example pages the gallery publishes, by file name under gallery/. `say` is what a visitor sees on the page.
 * Each has its picture at plates/<the same name>.webp; README.md, under The gallery, says how to take them.
 */
export const EXAMPLES = {
  'docs-decisions-publish-eagle-eye.html': { skill: 'eagle-eye', title: 'The decision to publish this repository', say: 'Eight linked decisions, from the licence to the install route. Change one and see what it does to the rest.' },
  'skills-eagle-eye-examples-eagle-eye-skill.html': { skill: 'eagle-eye', title: 'eagle-eye, about itself', say: 'The thirteen decisions behind the skill, drawn with the skill.' },
  'docs-decisions-portable-skill.html': { skill: 'eagle-eye', title: 'What is left after npx skills add', say: 'Four decisions about making a skill work in agents other than Claude Code.' },
  'skills-groundtrack-examples-pr-313.html': { skill: 'groundtrack', title: 'A pull request, stepped through', say: 'One change as a call graph on two sheets. Press Play to step through it.' },
  'docs-examples-realtime-shadows.html': { skill: 'groundtrack', title: 'A larger pull request, 88 nodes on seven sheets', say: 'How a big change looks: seven entry points, each with its own graph to step through.' },
  'skills-groundtrack-examples-map-300-woodwork.html': { skill: 'groundtrack', title: 'A plan and how it went: ship the woodwork', say: 'One plan’s tickets as a call graph: how it went, and four ways it could have gone wrong.' },
  'skills-groundtrack-examples-greet.html': { skill: 'groundtrack', title: 'The worked example: greet a user', say: 'The smallest one: two functions, and a call that can fail. A good first look.' },
  'skills-contract-examples-release-notes.html': { skill: 'contract', title: 'An interview for a release-notes skill', say: 'An offer letter with seven terms to agree, one question at a time.' },
};

export const gallery = name => url(`gallery/${name}`);

/** What each skill that has examples draws, for the head of its group on the Examples page. */
export const DRAWS = {
  contract: 'An interview that agrees what a new skill should do.',
  'eagle-eye': 'A grid of linked decisions and their options.',
  groundtrack: 'A call graph you can play step by step.',
};

/**
 * The seven skills, in plate order: the order of the marks at the top of main's README. `plate` is the picture on the home page and at the top of the skill's page;
 * `sheet` is a drawing that explains the page the skill makes.
 * `kind` says honestly what a picture is: a live page, a drawing of one, or a card.
 */
export const SKILLS = [
  {
    slug: 'incantation',
    say: 'A familiar at your shoulder. Think out loud together.',
    plate: { src: 'plates/incantation-turn.svg', w: 800, h: 606, kind: 'drawing', alt: 'One spoken turn. You talk, here or by phone. Your computer writes down what you said, and only the words go to your chat’s model. The answer comes back as words, and your computer says it.' },
    plateText: 'You talk with your session. It says a change back first, and waits for your yes unless the act is easy to undo.',
  },
  {
    slug: 'head-chef',
    say: 'Lead the sessions; let them do the work.',
    plate: { src: 'plates/head-chef-card.svg', w: 1280, h: 640, kind: 'card', alt: 'The head-chef card: lead the sessions; let them do the work' },
    plateText: 'One chat leads. It starts the other sessions, relays between them and cleans up, and you set how far it may go without asking. The Brigade page shows them all.',
  },
  {
    slug: 'contract',
    say: 'Agree the terms first. The prompt is build output.',
    plate: { src: 'plates/skills-contract-examples-release-notes.webp', w: 1440, h: 900, kind: 'live page', alt: 'The contract interview for a release-notes skill: an offer letter with the job’s terms underlined to agree, and a count of terms answered', page: 'skills-contract-examples-release-notes.html' },
    plateText: 'An interview, one question at a time, written down as the contract a skill is generated from.',
      },
  {
    slug: 'eagle-eye',
    say: 'A decision is made once it has been seen against the whole system.',
    plate: { src: 'plates/docs-decisions-publish-eagle-eye.webp', w: 1440, h: 900, kind: 'live page', alt: 'The eagle-eye page for the decision to publish this repository: eight decisions as rows, their options as cells, the chosen option in each row outlined, and the verdict “as chosen” below', page: 'docs-decisions-publish-eagle-eye.html' },
    plateText: 'The decision to publish this repository. Click an option and watch the grid recolour. eagle-eye drew it, about itself.',
    sheet: { src: 'plates/eagle-eye-sheet.svg', w: 1600, h: 2281, alt: 'A drawing of an eagle-eye page after one option changes, with each region numbered in a parts list and the panes it hides until you click drawn beside it' },
    sheetText: 'The page after one option changes, every region numbered, and every pane it hides until you click.',
  },
  {
    slug: 'groundtrack',
    say: 'A reader who did not write a change cannot see its shape.',
    plate: { src: 'plates/skills-groundtrack-examples-pr-313.webp', w: 1440, h: 900, kind: 'live page', alt: 'The groundtrack page for pull request 313: a call graph of six parts, the source of the selected part below it, and its call stack, arguments and error path beside it', page: 'skills-groundtrack-examples-pr-313.html' },
    plateText: 'A pull request, stepped through: what calls what, what each part hands back, and where it can break.',
    sheet: { src: 'plates/groundtrack-sheet.svg', w: 1600, h: 2394, alt: 'A drawing of the groundtrack page on the greet example, each region numbered in a parts list, with the rail, the files tab, the contract tab, the tree and the tests layer drawn as separate views' },
    sheetText: 'The page on the worked example, every region numbered, and every pane it hides until you click.',
  },
  {
    slug: 'oracle',
    say: 'A calm place to hold the big picture.',
    plate: { src: 'plates/oracle-card.svg', w: 1280, h: 640, kind: 'card', alt: 'The oracle card: a calm place to hold the big picture' },
    plateText: 'A quiet chat for stepping back. It reads the tracker and the open pull requests, and helps you decide what comes next.',
  },
  {
    slug: 'mirari',
    say: 'Mirror, Mirror on the Wall',
    plate: { src: 'plates/mirari-card.svg', w: 1280, h: 640, kind: 'card', alt: 'The mirari card: Mirror, Mirror on the Wall' },
    plateText: 'Ask for it, and it reads the chat back to you: where you said something sharp and how you got there, and where a question was skipped.',
  },
];

export const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export const NAV = [
  { href: url('install/'), name: 'Install', keep: true },
  { href: url('#skills'), name: 'Skills' },
  { href: url('examples/'), name: 'Examples', keep: true },
  { href: GITHUB, name: 'GitHub' },
];
