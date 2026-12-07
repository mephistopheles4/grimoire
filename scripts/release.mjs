#!/usr/bin/env node
// Releases through release-please (spec 0040, revision 3). Zero dependencies,
// like the check.
//
//   node scripts/release.mjs title      the pull request title check (S4, S5)
//   node scripts/release.mjs dispatch   start the required checks on the open
//                                       release pull request (S6)
//
// release-please reads the squashed commit subjects on main, which are the
// pull request titles, and keeps one release pull request open. This script
// holds what it does not: every title is a Conventional Commit, only the
// owner's account marks a major, only the release pull request moves the
// version, and the required checks run on a pull request the workflow's own
// token opened. Every input comes from the environment, which the workflows
// fill through `env:`, never through `${{ }}` inside `run:`. The GitHub calls
// go through makeApi, so tests/release.test.mjs replaces it and needs no
// network.

import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LEVELS = ['patch', 'minor', 'major'];

// The root manifests, which rule 6c of scripts/check.mjs holds equal, and
// release-please's own record of the version.
export const ROOT_MANIFESTS = ['.claude-plugin/plugin.json', '.antigravity-plugin/plugin.json', '.codex-plugin/plugin.json'];
export const RELEASE_MANIFEST = '.release-please-manifest.json';

// release-please's branch for the root package into main (S6).
export const RELEASE_BRANCH_PREFIX = 'release-please--branches--main';

// The workflows whose jobs the ruleset requires. A pull request the workflow's
// own token opens or updates starts no workflow, so the release job starts
// these by hand on its branch (S6).
export const RELEASE_CHECKS = ['check.yml', 'skillspector.yml', 'zizmor.yml', 'pr-title.yml'];

// The types this repository uses, as the owner's stacks repository does.
// release-please releases `feat` as a minor and `fix` as a patch; a `!` after
// the type or scope is a major. The rest release nothing.
export const TYPES = ['build', 'chore', 'ci', 'docs', 'feat', 'fix', 'perf', 'refactor', 'revert', 'style', 'test'];
const TITLE = new RegExp(`^(${TYPES.join('|')})(?:\\(([A-Za-z0-9][A-Za-z0-9._-]*)\\))?(!)?: \\S`);
// A footer in a commit that release-please would read as a major or a fixed
// version, past the title the check judged.
const FORCING_FOOTER = /^(BREAKING[ -]CHANGE|Release-As)\s*:/im;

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

// gh-readonly-queue/<base>/pr-<n>-<sha>, with or without refs/heads/.
export function prFromQueueRef(ref) {
  const m = /^(?:refs\/heads\/)?gh-readonly-queue\/[^/]+\/pr-(\d+)-[0-9a-f]{40}$/.exec(String(ref ?? ''));
  if (!m) throw new Error(`the merge group's head ref ${JSON.stringify(String(ref ?? ''))} is not gh-readonly-queue/<base>/pr-<n>-<sha>`);
  return Number(m[1]);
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
    openPulls: branch => get(`/repos/${repo}/pulls?state=open&base=${encodeURIComponent(branch)}&per_page=100`),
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
    dispatch: async (workflow, ref) => {
      await call(`${base}/repos/${repo}/actions/workflows/${workflow}/dispatches`, { method: 'POST', body: JSON.stringify({ ref }), headers: { 'content-type': 'application/json' } });
    },
  };
}

const isReleasePull = (pull, repo) => String(pull.head?.ref ?? '').startsWith(RELEASE_BRANCH_PREFIX) && pull.head?.repo?.full_name === repo;

// Every reason one pull request's title, commits or version move is refused
// (S4, S5). `read` reads the base's checkout.
export async function judge({ api, repo, number, ownerId, read }) {
  const problems = [];
  const pull = await api.pull(number);
  const t = parseTitle(pull.title);
  if (!t) {
    problems.push(`the title is no Conventional Commit subject: <type>(<scope>)!: <subject>, type one of ${TYPES.join(', ')}, scope the issue key such as GRIM-295 (spec 0040, S4)`);
  } else if (t.major && !isReleasePull(pull, repo) && titleSetBy(pull, (await api.events(number)) ?? []) !== ownerId) {
    problems.push('the title marks a major with "!", and only the repository owner\'s account sets that (spec 0040, S5)');
  }
  // The squash message may take the body or the commits, by the repository's
  // setting, so both are read.
  const inBody = FORCING_FOOTER.exec(pull.body ?? '');
  if (inBody) problems.push(`the body carries a "${inBody[1]}:" footer, which would set the release past the title when the squash message takes the body (spec 0040, S5)`);
  for (const c of (await api.commits(number)) ?? []) {
    const m = FORCING_FOOTER.exec(c.commit?.message ?? '');
    if (m) problems.push(`commit ${String(c.sha).slice(0, 12)} carries a "${m[1]}:" footer, which would set the release past the title; release-please reads it on main (spec 0040, S5)`);
  }
  const moved = await versionMoveProblem({ api, repo, pull, read });
  if (moved) problems.push(moved);
  return { pull, title: t, problems };
}

// A pull request that moves the version. Rule 5 of scripts/check.mjs passes
// any branch that changes only versions, and a pull request that does cannot
// edit the base's script, which this check runs. So here: only the release
// pull request, from release-please's branch in this repository, moves the
// version, and only by one patch, minor or major step from the base's.
export async function versionMoveProblem({ api, repo, pull, read }) {
  const [root] = ROOT_MANIFESTS;
  const files = ((await api.files(pull.number)) ?? []).map(f => f.filename);
  if (![...ROOT_MANIFESTS, RELEASE_MANIFEST].some(m => files.includes(m))) return null;
  const was = versionOf(read(root));
  const at = await api.fileAt(root, pull.head.sha);
  const now = at === null ? was : versionOf(at);
  if (was === now) return null;
  if (!isReleasePull(pull, repo)) return `it moves the version from ${was} to ${now}, and only release-please's pull request, from ${RELEASE_BRANCH_PREFIX} in ${repo}, moves it (spec 0040, S4)`;
  if (!LEVELS.map(l => bumpVersion(was, l)).includes(now)) return `it moves the version from ${was} to ${now}, which is no one patch, minor or major step (spec 0040, S4)`;
  return null;
}

// The required checks, started by hand on each open release pull request's
// branch (S6). It returns the branches it started them on.
export async function dispatchChecks({ api, repo, branch = 'main' }) {
  const refs = ((await api.openPulls(branch)) ?? []).filter(p => isReleasePull(p, repo)).map(p => p.head.ref);
  for (const ref of refs) for (const w of RELEASE_CHECKS) await api.dispatch(w, ref);
  return refs;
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
    else if (env.QUEUE_REF) numbers = [prFromQueueRef(env.QUEUE_REF)];
    else {
      // Started by hand, as the release job starts it: judge each open pull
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
      if (r.problems.length) say('NEXT: retitle the pull request as <type>(GRIM-<n>): <subject>, leave "!" to the owner, and drop any BREAKING CHANGE or Release-As footer from its commits.');
    }
    return code;
  }
  if (cmd === 'dispatch') {
    const api = apiFor({ token: need('GITHUB_TOKEN'), repo });
    const refs = await dispatchChecks({ api, repo });
    say(refs.length ? `Started ${RELEASE_CHECKS.join(', ')} on ${refs.join(', ')}.` : 'No release pull request is open.');
    return 0;
  }
  throw new Error('usage: node scripts/release.mjs title|dispatch');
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
