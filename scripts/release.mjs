#!/usr/bin/env node
// The release after the merge (spec 0040). Zero dependencies, like the check.
//
//   node scripts/release.mjs label    the bump one pull request will get (S4, S5)
//   node scripts/release.mjs plan     what the next release holds (S6, step 1)
//   node scripts/release.mjs open     the release pull request, with the
//                                     workflow's own token (S6, steps 2 and 3)
//
// Every input comes from the environment, which the workflows fill through
// `env:`, never through `${{ }}` inside `run:`. The GitHub calls go through
// makeApi, and the git reads through a function, so tests/release.test.mjs
// replaces both and needs no network.

import { execFileSync } from 'node:child_process';
import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LEVELS = ['patch', 'minor', 'major'];
const LABELS = new Map(LEVELS.map(l => [`release:${l}`, l]));

// The root manifests, which rule 6c of scripts/check.mjs holds equal. The
// first is the one whose version marks a release in the history (S6).
export const ROOT_MANIFESTS = ['.claude-plugin/plugin.json', '.antigravity-plugin/plugin.json', '.codex-plugin/plugin.json'];
const PLUGINS_DIR = 'plugins';

// The one branch the release job writes (S6, step 2). It moves it by force to
// a new commit on main's head each run, so it never touches another branch.
export const RELEASE_BRANCH = 'release/next';
// The workflows whose jobs the ruleset requires. A push or a pull request made
// with the built-in token starts no workflow, so the job starts these by hand
// on the release branch (S6, step 3).
export const RELEASE_CHECKS = ['check.yml', 'skillspector.yml', 'zizmor.yml', 'release-label.yml'];
// GitHub's words when the Actions setting keeps the token from opening a pull
// request (S6, step 3).
const ACTIONS_MAY_NOT_OPEN = /GitHub Actions is not permitted to create or approve pull requests/;

export function bumpVersion(version, level) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
  if (!m) throw new Error(`version ${JSON.stringify(version)} is not MAJOR.MINOR.PATCH`);
  const [x, y, z] = m.slice(1).map(Number);
  if (level === 'major') return `${x + 1}.0.0`;
  if (level === 'minor') return `${x}.${y + 1}.0`;
  if (level === 'patch') return `${x}.${y}.${z + 1}`;
  throw new Error(`unknown level ${JSON.stringify(level)}`);
}

// Only the version value's text changes, so a manifest keeps its layout and
// the diff of a release is one line a file.
// The top-level key is the one changed, whatever nests a `version` above it, and
// the result must parse to the old manifest with that one value changed.
const VERSION_FIELD = /("version"\s*:\s*")([^"]*)(")/g;
export function setVersionText(text, version) {
  const want = JSON.stringify({ ...JSON.parse(text), version });
  for (const m of text.matchAll(VERSION_FIELD)) {
    const candidate = text.slice(0, m.index) + m[1] + version + m[3] + text.slice(m.index + m[0].length);
    try {
      if (JSON.stringify(JSON.parse(candidate)) === want) return candidate;
    } catch {
      // not this match
    }
  }
  throw new Error('no top-level "version" field to change');
}
export const versionOf = text => JSON.parse(text).version;

const highest = levels => levels.reduce((a, b) => (LEVELS.indexOf(b) > LEVELS.indexOf(a) ? b : a), 'patch');

// Replay a pull request's label events (S5). Up to the merge every account's
// events count; after it only the owner's. `majorBy` is the account id of the
// event that last added release:major and counted.
export function labelState(events, { mergedAt = null, ownerId }) {
  const labels = new Set();
  let majorBy = null;
  const cutoff = mergedAt ? Date.parse(mergedAt) : Infinity;
  for (const e of events) {
    if (e.event !== 'labeled' && e.event !== 'unlabeled') continue;
    const name = e.label?.name;
    if (!LABELS.has(name)) continue;
    const actor = e.actor?.id ?? null;
    if (Date.parse(e.created_at) > cutoff && actor !== ownerId) continue;
    if (e.event === 'labeled') {
      labels.add(name);
      if (name === 'release:major') majorBy = actor;
    } else {
      labels.delete(name);
      if (name === 'release:major') majorBy = null;
    }
  }
  return { labels, majorBy };
}

// The bump a label set gives, and the reason a major does not stand.
export function levelOf({ labels, majorBy }, ownerId) {
  const levels = [...labels].map(l => LABELS.get(l));
  const level = highest(levels);
  const problem = labels.has('release:major') && majorBy !== ownerId
    ? 'release:major was not added by the repository owner\'s account — only the owner sets a major (spec 0040, S5)'
    : null;
  const note = levels.length > 1 ? `more than one release label (${[...labels].sort().join(', ')}): the highest, ${level}, counts` : levels.length === 0 ? 'no release label: a patch' : null;
  return { level, problem, note };
}

// gh-readonly-queue/<base>/pr-<n>-<sha>, with or without refs/heads/ (S4).
export function prFromQueueRef(ref) {
  const m = /^(?:refs\/heads\/)?gh-readonly-queue\/[^/]+\/pr-(\d+)-[0-9a-f]{40}$/.exec(String(ref ?? ''));
  if (!m) throw new Error(`the merge group's head ref ${JSON.stringify(String(ref ?? ''))} is not gh-readonly-queue/<base>/pr-<n>-<sha>`);
  return Number(m[1]);
}

// A small GitHub client. `get` follows every page of a list.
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
  const send = async (method, path, body) => {
    const r = await call(`${base}${path}`, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
    return r.status === 204 ? null : r.json();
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
      // The token goes only to the API's own host: a next page anywhere else ends
      // the list with an error.
      if (next && !next[1].startsWith(`${base}/`)) throw new Error('GitHub gave a next page on another host');
      url = next ? next[1] : null;
    }
    return out;
  };
  return {
    pull: n => get(`/repos/${repo}/pulls/${n}`),
    events: n => get(`/repos/${repo}/issues/${n}/events?per_page=100`),
    files: n => get(`/repos/${repo}/pulls/${n}/files?per_page=100`),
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
    pullsOf: sha => get(`/repos/${repo}/commits/${sha}/pulls?per_page=100`),
    headOf: async branch => (await get(`/repos/${repo}/branches/${encodeURIComponent(branch)}`)).commit.sha,
    treeOf: async sha => (await get(`/repos/${repo}/git/commits/${sha}`)).tree.sha,
    createTree: body => send('POST', `/repos/${repo}/git/trees`, body),
    createCommit: body => send('POST', `/repos/${repo}/git/commits`, body),
    // The ref of a branch, or null when the branch does not exist.
    refOf: async branch => {
      try {
        return (await get(`/repos/${repo}/git/ref/heads/${branch}`)).object.sha;
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    createRef: (branch, sha) => send('POST', `/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha }),
    moveRef: (branch, sha) => send('PATCH', `/repos/${repo}/git/refs/heads/${branch}`, { sha, force: true }),
    openPulls: (head, branch) => get(`/repos/${repo}/pulls?state=open&head=${encodeURIComponent(head)}&base=${encodeURIComponent(branch)}&per_page=100`),
    createPull: body => send('POST', `/repos/${repo}/pulls`, body),
    updatePull: (n, body) => send('PATCH', `/repos/${repo}/pulls/${n}`, body),
    dispatch: (workflow, ref) => send('POST', `/repos/${repo}/actions/workflows/${workflow}/dispatches`, { ref }),
  };
}

// The bump one pull request gets (S4, S5).
export async function labelFor(api, number, ownerId) {
  const pull = await api.pull(number);
  const state = labelState(await api.events(number), { mergedAt: pull.merged_at ?? null, ownerId });
  return { number, title: pull.title, pull, ...levelOf(state, ownerId) };
}

// A pull request that moves the version (S4). Rule 5 of scripts/check.mjs
// passes any branch that changes only versions, and a pull request that does
// cannot edit the base's script, which this check runs. So here: only the
// release pull request, from RELEASE_BRANCH in this repository, moves the
// version, and only by one patch, minor or major step from the base's. `read`
// reads the base's checkout.
export async function versionMoveProblem({ api, repo, pull, read }) {
  const [root] = ROOT_MANIFESTS;
  const files = ((await api.files(pull.number)) ?? []).map(f => f.filename);
  if (!ROOT_MANIFESTS.some(m => files.includes(m))) return null;
  const was = versionOf(read(root));
  const at = await api.fileAt(root, pull.head.sha);
  const now = at === null ? was : versionOf(at);
  if (was === now) return null;
  if (pull.head.ref !== RELEASE_BRANCH || pull.head.repo?.full_name !== repo) {
    return `it moves the version from ${was} to ${now}, and only the release pull request, from ${RELEASE_BRANCH} in ${repo}, moves it (spec 0040, S4)`;
  }
  const steps = LEVELS.map(l => bumpVersion(was, l));
  if (!steps.includes(now)) return `it moves the version from ${was} to ${now}, which is no one patch, minor or major step (spec 0040, S4)`;
  return null;
}

export const gitIn = dir => (...args) => {
  try {
    return execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }).toString().trim();
  } catch {
    return null;
  }
};

// The newest first-parent commit that moved the first root manifest's version.
// Under rule 5 only a release moves it (S6).
export function lastRelease(git, head = 'HEAD') {
  const [manifest] = ROOT_MANIFESTS;
  const commits = (git('log', '--first-parent', '--format=%H', head, '--', manifest) ?? '').split('\n').filter(Boolean);
  for (const c of commits) {
    const now = git('show', `${c}:${manifest}`);
    const before = git('show', `${c}^:${manifest}`);
    if (now === null) continue;
    if (before === null || versionOf(before) !== versionOf(now)) return c;
  }
  return null;
}

// What the next release holds (S6, step 1).
export async function plan({ git, api, ownerId, head, branch = 'main', read }) {
  const notes = [];
  const last = lastRelease(git, head);
  if (!last) return { status: 'blocked', notes: [`no commit on ${branch} moved the version in ${ROOT_MANIFESTS[0]} — there is no release to count from`] };
  const commits = (git('rev-list', '--first-parent', '--reverse', `${last}..${head}`) ?? '').split('\n').filter(Boolean);
  if (!commits.length) return { status: 'nothing', last, notes: [`nothing since the last release, ${last.slice(0, 12)}`] };
  const live = await api.headOf(branch);
  if (live !== head) return { status: 'moved', last, notes: [`${branch} has moved past this run's commit, to ${live.slice(0, 12)}; the run for the newer push releases the whole range`] };

  const prs = [];
  const problems = [];
  const seen = new Set();
  for (const sha of commits) {
    const pulls = (await api.pullsOf(sha)) ?? [];
    const pull = pulls.find(p => p.merge_commit_sha === sha) ?? pulls.find(p => p.merged_at);
    if (!pull) {
      prs.push({ sha, number: null, level: 'patch', note: 'no pull request: a patch' });
      continue;
    }
    if (seen.has(pull.number)) continue;
    seen.add(pull.number);
    const one = await labelFor(api, pull.number, ownerId);
    prs.push({ sha, ...one });
    if (one.problem) problems.push(`#${one.number}: ${one.problem}`);
  }
  if (problems.length) return { status: 'blocked', last, prs, notes: problems };

  const level = highest(prs.map(p => p.level));
  const files = {};
  const current = read(ROOT_MANIFESTS[0]);
  const version = bumpVersion(versionOf(current), level);
  for (const m of ROOT_MANIFESTS) files[m] = setVersionText(read(m), version);

  const touched = (git('diff', '--name-only', last, head, '--', PLUGINS_DIR) ?? '').split('\n').filter(Boolean);
  const plugins = [...new Set(touched.map(p => p.split('/')[1]).filter(Boolean))].sort();
  for (const name of plugins) {
    const m = `${PLUGINS_DIR}/${name}/.claude-plugin/plugin.json`;
    const text = read(m);
    if (text === null) {
      notes.push(`${PLUGINS_DIR}/${name}/ changed and has no manifest now — skipped`);
      continue;
    }
    files[m] = setVersionText(text, bumpVersion(versionOf(text), level));
  }
  return { status: 'release', last, head, level, version, prs, files, notes };
}

export function message(p) {
  // Numbers, not titles: GitHub links each number to its pull request, and a
  // title copied into main's history outlives the author's edits to it.
  const lines = p.prs.map(x => (x.number ? `- #${x.number} (${x.level})` : `- ${x.sha.slice(0, 12)}, no pull request (patch)`));
  return { headline: `Release ${p.version}`, body: `A ${p.level} release.\n\n${lines.join('\n')}` };
}

// The release pull request's text. Merging it is the release. It names the
// job's own commit, so a reader can tell a push on top of it from the release
// (S9): merge it only at that head.
export function pullText(p, oid) {
  const m = message(p);
  return {
    title: m.headline,
    body: `${m.body}\n\nMerging this pull request releases ${p.version}. \`release.yml\` made its one commit, ${oid}, on \`main\`'s head, keeps it current with \`main\` after each merge on the branch \`${RELEASE_BRANCH}\`, and started the required checks on it by hand, because a pull request the workflow's own token opens starts none.\n\nMerge it only while its head is ${oid}. A release changes nothing but manifest versions: any other file under Files changed, or any other head, means someone pushed onto the branch, so do not merge it.`,
  };
}

// The release pull request (S6, steps 2 and 3), with the workflow's own token
// alone. One commit on the run's head holds the new manifests; RELEASE_BRANCH,
// and no other branch, moves to it in one ref update; the one open pull request
// from that branch is retitled, or opened when there is none. A head that moved
// in between is a note, not a failure: the run for the newer push opens the
// release for the whole range.
export async function openRelease({ api, repo, branch = 'main', p }) {
  const notes = [];
  const live = await api.headOf(branch);
  if (live !== p.head) return { status: 'moved', notes: [`${branch} moved to ${live.slice(0, 12)} before the release pull request; the run for the newer push opens it for the range`] };
  const m = message(p);
  const tree = await api.createTree({
    base_tree: await api.treeOf(p.head),
    tree: Object.entries(p.files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
  });
  const commit = await api.createCommit({ message: `${m.headline}\n\n${m.body}`, tree: tree.sha, parents: [p.head] });
  if (await api.refOf(RELEASE_BRANCH)) await api.moveRef(RELEASE_BRANCH, commit.sha);
  else await api.createRef(RELEASE_BRANCH, commit.sha);

  const text = pullText(p, commit.sha);
  const [owner] = repo.split('/');
  const open = (await api.openPulls(`${owner}:${RELEASE_BRANCH}`, branch)) ?? [];
  let number = null;
  let status;
  if (open.length) {
    number = open[0].number;
    await api.updatePull(number, text);
    status = 'updated';
  } else {
    try {
      number = (await api.createPull({ ...text, head: RELEASE_BRANCH, base: branch, maintainer_can_modify: false })).number;
      status = 'opened';
    } catch (e) {
      // The repository setting "Allow GitHub Actions to create and approve pull
      // requests" is off. The branch is current; the pull request waits. Any
      // other refusal, a 403 for another reason included, fails the run.
      if (e.status !== 403 || !ACTIONS_MAY_NOT_OPEN.test(e.message)) throw e;
      notes.push(`GitHub refused to open the release pull request (${e.message}).`);
      notes.push(`NEXT: open a pull request from ${RELEASE_BRANCH} into ${branch}, or turn on "Allow GitHub Actions to create and approve pull requests" in the repository's Actions settings (the owner's step).`);
      status = 'branch';
    }
  }
  for (const w of RELEASE_CHECKS) await api.dispatch(w, RELEASE_BRANCH);
  return { status, number, oid: commit.sha, notes };
}

// After a release lands by another pull request, a release pull request still
// open carries an old bump: close it, so only a current one is ever open.
export async function closeStale({ api, repo, branch = 'main' }) {
  const [owner] = repo.split('/');
  const open = (await api.openPulls(`${owner}:${RELEASE_BRANCH}`, branch)) ?? [];
  for (const pr of open) await api.updatePull(pr.number, { state: 'closed' });
  return open.map(pr => pr.number);
}

// ---- the command line ----

// A manifest the release reads is a plain file in the checkout. A link could
// put another file's text into a public commit on main.
export const readManifest = root => rel => {
  const path = join(root, ...rel.split('/'));
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return null;
  }
  if (!st.isFile()) throw new Error(`${rel} is not a plain file; a release reads only plain manifests`);
  return readFileSync(path, 'utf8');
};

// The command line. `env`, the client and the folder come in as arguments, so
// the tests run each command as the workflow does, with a fake GitHub.
export async function main(cmd, { env = process.env, api: apiFor = makeApi, root = process.cwd() } = {}) {
  const say = text => {
    console.log(text);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
  };
  const output = (k, v) => {
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${k}=${v}\n`);
  };
  const need = k => {
    const v = env[k];
    if (!v) throw new Error(`${k} is not set`);
    return v;
  };
  const ownerIdFromEnv = () => {
    const n = Number(need('OWNER_ID'));
    if (!Number.isSafeInteger(n)) throw new Error('OWNER_ID is not a number');
    return n;
  };
  const repo = need('GITHUB_REPOSITORY');
  if (cmd === 'label') {
    const api = apiFor({ token: env.GITHUB_TOKEN, repo });
    const ownerId = ownerIdFromEnv();
    let numbers;
    if (env.PR_NUMBER) numbers = [Number(env.PR_NUMBER)];
    else if (env.QUEUE_REF) numbers = [prFromQueueRef(env.QUEUE_REF)];
    else {
      // Started by hand, as the release job starts it on its branch: judge each
      // open pull request whose head is this commit, so a green check here can
      // never stand for a pull request it did not read.
      const sha = need('DISPATCH_SHA');
      numbers = ((await api.pullsOf(sha)) ?? []).filter(p => p.state === 'open' && p.head?.sha === sha).map(p => p.number);
      if (!numbers.length) say(`No open pull request has ${sha.slice(0, 12)} as its head: nothing to judge.`);
    }
    let code = 0;
    for (const number of numbers) {
      const one = await labelFor(api, number, ownerId);
      say(`#${number} releases as a ${one.level}${one.note ? ` (${one.note})` : ''}.`);
      if (one.problem) {
        say(`Refused: ${one.problem}.`);
        say('NEXT: remove the label, or have the owner add it.');
        code = 1;
      }
      const moved = await versionMoveProblem({ api, repo, pull: one.pull, read: readManifest(root) });
      if (moved) {
        say(`Refused: #${number}: ${moved}.`);
        say(`NEXT: put the version back to the base's; release.yml opens the release pull request from ${RELEASE_BRANCH}.`);
        code = 1;
      }
    }
    return code;
  }
  if (cmd === 'plan') {
    const api = apiFor({ token: env.GITHUB_TOKEN, repo });
    const p = await plan({ git: gitIn(root), api, ownerId: ownerIdFromEnv(), head: need('GITHUB_SHA'), read: readManifest(root) });
    for (const n of p.notes ?? []) say(`note: ${n}`);
    output('status', p.status);
    // The open job, which holds the write token, gets the plan as one line,
    // with no pull request title in it.
    if (p.status === 'release' || p.status === 'nothing') {
      const slim = { ...p, prs: (p.prs ?? []).map(({ title, pull, ...x }) => x) };
      output('plan', Buffer.from(JSON.stringify(slim)).toString('base64'));
    }
    if (p.status === 'blocked') {
      say('No release: the labels above block it.');
      say('NEXT: fix the labels, then run release.yml by hand.');
      return 1;
    }
    if (p.status !== 'release') return 0;
    const m = message(p);
    say(`${m.headline}\n\n${m.body}`);
    output('version', p.version);
    return 0;
  }
  if (cmd === 'open') {
    const api = apiFor({ token: need('GITHUB_TOKEN'), repo });
    const p = JSON.parse(Buffer.from(need('PLAN'), 'base64').toString('utf8'));
    if (p.status === 'nothing') {
      const closed = await closeStale({ api, repo });
      for (const n of closed) say(`Closed #${n}: a release landed since it was opened, so its bump is out of date.`);
      return 0;
    }
    if (p.status !== 'release') return 0;
    const r = await openRelease({ api, repo, p });
    for (const n of r.notes ?? []) say(n.startsWith('NEXT:') ? n : `note: ${n}`);
    if (r.status === 'opened') say(`Opened #${r.number} to release ${p.version}.`);
    if (r.status === 'updated') say(`Updated #${r.number} to release ${p.version}.`);
    if (r.status === 'branch') say(`${RELEASE_BRANCH} holds the release of ${p.version}, with no pull request yet.`);
    return 0;
  }
  throw new Error('usage: node scripts/release.mjs label|plan|open');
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
