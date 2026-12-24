#!/usr/bin/env node
// Releases through release-please (docs/adr/0023-releases-come-from-conventional-titles.md).
//
//   node scripts/release.mjs title      the pull request title and ticket check
//
// release-please reads the squashed commit subjects on main, which are the
// pull request titles, and keeps one release pull request open. This script
// holds what it does not: every title is a Conventional Commit, only the
// owner's account marks a major, only the release pull request moves the
// version, and the body closes, or keeps open, each ticket the pull request
// works on. Every input comes from the environment, which the workflows
// fill through `env:`, never through `${{ }}` inside `run:`. The GitHub calls
// go through makeApi, so tests/release.test.mts replaces it and needs no
// network.

import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LEVELS = ['patch', 'minor', 'major'];

// The root manifests, which rule 6c of scripts/check.mjs holds equal, and
// release-please's own record of the version.
export const ROOT_MANIFESTS = ['.claude-plugin/plugin.json', '.antigravity-plugin/plugin.json', '.codex-plugin/plugin.json'];
export const RELEASE_MANIFEST = '.release-please-manifest.json';

// release-please's branch for the root package into main, and the name
// some of its versions give it with the package's component after it. Only
// these two names count: any other branch is an ordinary pull request.
export const RELEASE_BRANCH_PREFIX = 'release-please--branches--main';
export const RELEASE_BRANCHES = [RELEASE_BRANCH_PREFIX, `${RELEASE_BRANCH_PREFIX}--components--grimoire`];

// The workflows whose jobs the ruleset requires. Each can also be
// started by hand (workflow_dispatch).
export const RELEASE_CHECKS = ['check.yml', 'skillspector.yml', 'zizmor.yml', 'pr-title.yml'];

// The types this repository uses, as the owner's stacks repository does.
// release-please releases `feat` as a minor and `fix` as a patch; a `!` after
// the type or scope is a major. The rest release nothing.
export const TYPES = ['build', 'chore', 'ci', 'docs', 'feat', 'fix', 'perf', 'refactor', 'revert', 'style', 'test'];
const TITLE = new RegExp(`^(${TYPES.join('|')})(?:\\(([A-Za-z0-9][A-Za-z0-9._-]*)\\))?(!)?: \\S`);
// What release-please reads in a commit's body as a major, a fixed version or
// another commit, past the title the check judged: a breaking-change note
// anywhere in the text, a Release-As footer, an override or nested-commit
// block, and a line that is itself a subject marked with "!".
const BANG_LINE = new RegExp(`^\\s*(?:${TYPES.join('|')})(?:\\([^)\\n]*\\))?!:`, 'im');
export function forcingMarker(text) {
  const t = String(text ?? '');
  if (/BREAKING[ -]CHANGE\s*:/i.test(t)) return 'a BREAKING CHANGE note';
  if (/^Release-As\s*:/im.test(t)) return 'a Release-As footer';
  const block = /BEGIN_(COMMIT_OVERRIDE|NESTED_COMMIT)/.exec(t);
  if (block) return `a BEGIN_${block[1]} block`;
  if (BANG_LINE.test(t)) return 'a line marked with "!"';
  return null;
}
const TICKET = /\bGRIM-\d+\b/gi;
const SUBJECT_SCOPE = /^[a-z]+\(([^)]*)\)!?:/i;
const TICKET_LIST = 'GRIM-\\d+\\b(?:(?:,| and|, and) *GRIM-\\d+\\b)*';
const CLOSES = new RegExp(`^\\s*(?:[-*+] +)?Closes (${TICKET_LIST})`, 'i');
const STAYS_OPEN = new RegExp(`^\\s*(?:[-*+] +)?Part of (${TICKET_LIST}),? which stays? open: *[^\\s<]`, 'i');
const DEPENDABOT = 'dependabot[bot]';

// The tickets a pull request works on that its body neither closes nor keeps
// open. Worked on means named in the title, which Linear links by itself, or in
// a commit subject's scope. Anywhere else a ticket is background, or this check
// would refuse pull requests that only mention one.
export function openTickets(title, commits, body) {
  const tickets = s => (s.match(TICKET) ?? []).map(t => t.toUpperCase());
  const scopes = commits.map(c => SUBJECT_SCOPE.exec(String(c.commit?.message ?? '').split('\n')[0])?.[1] ?? '');
  const accounted = String(body ?? '').split(/\r?\n/).flatMap(l => tickets((CLOSES.exec(l) ?? STAYS_OPEN.exec(l))?.[1] ?? ''));
  return [...new Set([String(title ?? ''), ...scopes].flatMap(tickets))].filter(t => !accounted.includes(t));
}

// A version as the check prints it: one from a pull request's head is the
// author's text, so anything but MAJOR.MINOR.PATCH is not echoed.
const shownVersion = v => (/^\d+\.\d+\.\d+$/.test(String(v)) ? v : 'a version that is no MAJOR.MINOR.PATCH');
const versionIn = (file, text) => {
  try {
    return file === RELEASE_MANIFEST ? JSON.parse(text)['.'] : versionOf(text);
  } catch {
    // The parser's message quotes the file, so it is not passed on.
    return undefined;
  }
};

export const versionOf = text => JSON.parse(text).version;

export function bumpVersion(version, level) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
  if (!m) throw new Error(`version ${JSON.stringify(version)} is not MAJOR.MINOR.PATCH`);
  const [x, y, z] = m.slice(1).map(Number);
  if (level === 'major') return `${x + 1}.0.0`;
  if (level === 'minor') return `${x}.${y + 1}.0`;
  if (level === 'patch') return `${x}.${y}.${z + 1}`;
  throw new Error(`unknown level ${JSON.stringify(level)}`);
}

// A title, read: its type, scope and whether it marks a major; null when it is
// no Conventional Commit subject.
export function parseTitle(title) {
  const m = TITLE.exec(String(title ?? ''));
  if (!m) return null;
  return { type: m[1], scope: m[2] ?? null, major: m[3] === '!' };
}

// The account that set the title as it is now: the last `renamed` event whose
// new title it is, or the pull request's author when none renamed it there.
export function titleSetBy(pull, events) {
  let by = pull.user?.id ?? null;
  for (const e of events) {
    if (e.event === 'renamed' && e.rename?.to === pull.title) by = e.actor?.id ?? null;
  }
  return by;
}

// A small GitHub client. `get` follows every page of a list, on the API's own
// host only.
export function makeApi({ token, repo, fetchImpl = fetch, base = 'https://api.github.com' }) {
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'grimoire-release' };
  if (token) headers.authorization = `Bearer ${token}`;
  const call = async (url, init = {}) => {
    const r = await fetchImpl(url, { ...init, headers: { ...headers, ...init.headers } });
    if (!r.ok) {
      let detail = '';
      try {
        detail = String((await r.json())?.message ?? '');
      } catch {
        // no body
      }
      throw Object.assign(new Error(`GitHub answered ${r.status} for ${url.replace(base, '')}${detail ? `: ${detail}` : ''}`), { status: r.status });
    }
    return r;
  };
  const get = async path => {
    let url = `${base}${path}`;
    let out = null;
    while (url) {
      const r = await call(url);
      const body = await r.json();
      if (!Array.isArray(body)) return body;
      out = (out ?? []).concat(body);
      const next = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') ?? '');
      if (next && !next[1].startsWith(`${base}/`)) throw new Error('GitHub gave a next page on another host');
      url = next ? next[1] : null;
    }
    return out;
  };
  return {
    pull: n => get(`/repos/${repo}/pulls/${n}`),
    events: n => get(`/repos/${repo}/issues/${n}/events?per_page=100`),
    commits: n => get(`/repos/${repo}/pulls/${n}/commits?per_page=100`),
    files: n => get(`/repos/${repo}/pulls/${n}/files?per_page=100`),
    pullsOf: sha => get(`/repos/${repo}/commits/${sha}/pulls?per_page=100`),
    // A file's text at a commit, or null when it has none there.
    fileAt: async (path, sha) => {
      try {
        const f = await get(`/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`);
        return Buffer.from(f.content, 'base64').toString('utf8');
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
  };
}

// release-please names its branch release-please--branches--main, with
// --components--<name> after it in some versions.
const isReleaseRef = ref => RELEASE_BRANCHES.includes(ref);
const isReleasePull = (pull, repo) => isReleaseRef(pull.head?.ref) && pull.head?.repo?.full_name === repo;

// Every reason one pull request's title, commits or version move is refused
// (checks-and-release C14 to C16), and the tickets its body leaves out (C23),
// which a draft and the two bots' pull requests need not name. `read` reads the
// base's checkout.
export async function judge({ api, repo, number, ownerId, read }) {
  const problems = [];
  const pull = await api.pull(number);
  const t = parseTitle(pull.title);
  if (!t) {
    problems.push(`the title is no Conventional Commit subject: <type>(<scope>)!: <subject>, type one of ${TYPES.join(', ')}, scope the issue key such as GRIM-295 (checks-and-release C14)`);
  } else if (t.major && titleSetBy(pull, (await api.events(number)) ?? []) !== ownerId) {
    problems.push('the title marks a major with "!", and only the repository owner\'s account sets that (checks-and-release C15)');
  }
  // The squash message may take the body or the commits, by the repository's
  // setting, so both are read.
  const inBody = forcingMarker(pull.body);
  if (inBody) problems.push(`the body carries ${inBody}, which release-please would read past the title when the squash message takes the body (checks-and-release C15)`);
  const commits = (await api.commits(number)) ?? [];
  for (const c of commits) {
    const m = forcingMarker(String(c.commit?.message ?? '').split('\n').slice(1).join('\n'));
    if (m) problems.push(`commit ${String(c.sha).slice(0, 12)} carries ${m} in its body, which release-please would read past the title (checks-and-release C15)`);
  }
  const moved = await versionMoveProblem({ api, repo, pull, read });
  if (moved) problems.push(moved);
  const exempt = pull.draft || isReleasePull(pull, repo) || pull.user?.login === DEPENDABOT;
  return { pull, title: t, problems, open: exempt ? [] : openTickets(pull.title, commits, pull.body) };
}

// A pull request that moves the version. Rule 5 of scripts/check.mjs passes
// any branch that changes only versions, and a pull request that does cannot
// edit the base's script, which this check runs. So here: only the release
// pull request, from release-please's branch in this repository, moves the
// version, and only by one patch, minor or major step from the base's.
export async function versionMoveProblem({ api, repo, pull, read }) {
  const files = ((await api.files(pull.number)) ?? []).map(f => f.filename);
  // Each root manifest and release-please's own record, which it reads as the
  // last release, judged on its own.
  for (const file of [...ROOT_MANIFESTS, RELEASE_MANIFEST].filter(m => files.includes(m))) {
    const base = read(file);
    if (base === null) continue;
    const was = versionIn(file, base);
    const at = await api.fileAt(file, pull.head.sha);
    const now = at === null ? was : versionIn(file, at);
    if (now === undefined) return `${file} at the pull request's head is not JSON (checks-and-release C16)`;
    if (was === now) continue;
    const move = `it moves the version in ${file} from ${shownVersion(was)} to ${shownVersion(now)}`;
    if (!isReleasePull(pull, repo)) return `${move}, and only release-please's pull request, from ${RELEASE_BRANCH_PREFIX} in ${repo}, moves it (checks-and-release C16)`;
    if (!LEVELS.map(l => bumpVersion(was, l)).includes(now)) return `${move}, which is no one patch, minor or major step (checks-and-release C16)`;
  }
  return null;
}

// A manifest the check reads is a plain file in the checkout.
export const readManifest = root => rel => {
  const path = join(root, ...rel.split('/'));
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return null;
  }
  if (!st.isFile()) throw new Error(`${rel} is not a plain file; the check reads only plain manifests`);
  return readFileSync(path, 'utf8');
};

// The command line. `env`, the client and the folder come in as arguments, so
// the tests run each command as the workflow does, with a fake GitHub.
export async function main(cmd, { env = process.env, api: apiFor = makeApi, root = process.cwd() } = {}) {
  const say = text => {
    console.log(text);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
  };
  const need = k => {
    const v = env[k];
    if (!v) throw new Error(`${k} is not set`);
    return v;
  };
  const repo = need('GITHUB_REPOSITORY');
  if (cmd === 'title') {
    const api = apiFor({ token: env.GITHUB_TOKEN, repo });
    const ownerId = Number(need('OWNER_ID'));
    if (!Number.isSafeInteger(ownerId)) throw new Error('OWNER_ID is not a number');
    let numbers;
    if (env.PR_NUMBER) numbers = [Number(env.PR_NUMBER)];
    else {
      // Started by hand: judge each open pull
      // request whose head is this commit, and only those.
      const sha = need('DISPATCH_SHA');
      numbers = ((await api.pullsOf(sha)) ?? []).filter(p => p.state === 'open' && p.head?.sha === sha).map(p => p.number);
      if (!numbers.length) say(`No open pull request has ${sha.slice(0, 12)} as its head: nothing to judge.`);
    }
    let code = 0;
    for (const number of numbers) {
      const r = await judge({ api, repo, number, ownerId, read: readManifest(root) });
      if (r.title) say(`#${number} is a ${r.title.type}${r.title.major ? ', a major' : ''}.`);
      for (const p of r.problems) {
        say(`Refused: #${number}: ${p}.`);
        code = 1;
      }
      if (r.problems.length) say('NEXT: retitle the pull request as <type>(GRIM-<n>): <subject>, leave "!" and version moves to the owner, and drop any breaking-change note, Release-As footer, override or nested-commit block and "!" line from the body and commits.');
      if (r.open.length) {
        const left = r.open.join(', ');
        say(`Refused: #${number}: the body neither closes nor keeps open ${left} (checks-and-release C23).`);
        say(`NEXT: start a line of the pull request body with "Closes ${left}" for the tickets this pull request finishes, and a line with "Part of ${left}, which stays open: <why>" for those with more to come, each ticket on one of the two and not both; saving the edit runs this check again.`);
        code = 1;
      }
    }
    return code;
  }
  throw new Error('usage: node scripts/release.mjs title');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).then(
    code => process.exit(code),
    e => {
      console.error(`release: ${e.message}`);
      process.exit(1);
    },
  );
}
