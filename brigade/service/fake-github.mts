// GitHub as the tests of the pull requests need it: it answers the query that ./pulls-query.ts sends through `gh`, with
// the fields the query asks for and no others. A field, an argument, a variable or a type that GitHub does not know
// fails the test, and so does a fragment that nothing uses.
// The tests run with nothing installed (CONTRIBUTING.md), so no GraphQL package reads the query here.

import type { RunOptions } from './processes.ts';

/** One check of a pull request: a check run, or an older commit status when it has a `context`. */
export type Check = { name?: string; context?: string; conclusion?: string | null; state?: string; at?: string; event?: string; app?: string; workflow?: string; run?: number };
export type Review = { id: string; state: string; as?: string; by?: string; oid?: string };
export type Pull = {
  number: number; title: string; state: string; isDraft: boolean; additions: number; deletions: number; updatedAt: string; url: string;
  isCrossRepository: boolean; author: string; base: string; head: string; oid: string; tip: string;
  mergeable: string; mergeStateStatus: string; reviewDecision: string | null; checks: Check[]; reviews: Review[];
  /** The fields GitHub fails to give, each with its word for why. */
  faults?: Record<string, string>;
};
/** What a whole run of `gh` comes to when it asks for a repository: an error thrown, what it printed, or no answer in time. */
export type Broken = Error | { exitCode: number; stdout: string; stderr?: string } | 'late';
/** A repository's pull requests, a word for why GitHub does not show it, or what a run that names it comes to. */
export type Github = Record<string, Pull[] | { fault: string } | { broken: Broken }>;
/** One run: the pull requests it asked for as `owner/name#1`, with a `!` behind one whose checks it asked for too, and the pages after the first. */
export type Asked = { at: number; pulls: string[]; pages: string[]; argv: readonly string[]; options: RunOptions };

/** A pull request that waits for a review, with one green check. */
export const pull = (repo: string, number: number, fields: Partial<Pull> = {}): Pull => ({
  number, title: `PR ${number}`, state: 'OPEN', isDraft: false, additions: 1, deletions: 2, updatedAt: '2026-12-01T00:00:00Z',
  url: `https://github.com/${repo}/pull/${number}`, isCrossRepository: false, author: 'alice', base: 'main', head: `branch-${number}`,
  oid: String(number % 10).repeat(40), tip: 'f'.repeat(40), mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', reviewDecision: null,
  checks: [{ name: 'test', conclusion: 'SUCCESS' }], reviews: [], ...fields,
});

type Selection = { alias: string; name: string; args: Record<string, unknown>; on?: string; inner: Selection[] };

/** Reads the query: its selections, each with its arguments, the variables filled in. */
function parsed(query: string, variables: Record<string, string | number>) {
  const tokens = query.match(/\.\.\.|\$?[A-Za-z_]\w*|\d+|[{}():,!]/g) ?? [];
  if (tokens.join('') !== query.replace(/\s/g, '')) throw new Error('the query has a character that no field, argument or variable has');
  let i = 0;
  const take = (wanted?: string) => {
    const token = tokens[i++];
    if (token === undefined || (wanted !== undefined && token !== wanted)) throw new Error(`the query has ${token} in place of ${wanted}`);
    return token;
  };
  const isNext = (token: string) => tokens[i] === token && ++i > 0;
  const used = new Set<string>();
  function value(): unknown {
    if (isNext('{')) return pairs('}');
    const token = take();
    if (!token.startsWith('$')) return /^\d/.test(token) ? Number(token) : token;
    if (!(token.slice(1) in variables)) throw new Error(`no variable ${token} was given`);
    used.add(token.slice(1));
    return variables[token.slice(1)];
  }
  function pairs(end: string): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    while (!isNext(end)) {
      const name = take();
      take(':');
      out[name] = value();
      isNext(',');
    }
    return out;
  }
  function selections(): Selection[] {
    take('{');
    const out: Selection[] = [];
    while (!isNext('}')) {
      if (isNext('...')) {
        const on = isNext('on') ? take() : undefined;
        out.push(on === undefined ? { alias: '', name: take(), args: {}, inner: [] } : { alias: '', name: '', args: {}, on, inner: selections() });
        continue;
      }
      const alias = take();
      const name = isNext(':') ? take() : alias;
      out.push({ alias, name, args: isNext('(') ? pairs(')') : {}, inner: tokens[i] === '{' ? selections() : [] });
    }
    return out;
  }
  take('query');
  take('(');
  const declared: string[] = [];
  while (!isNext(')')) {
    const name = take();
    take(':');
    const type = take();
    take('!');
    if (type !== 'Int' && type !== 'String') throw new Error(`the query has a type ${type}`);
    const given = variables[name.slice(1)];
    if (typeof given !== (type === 'Int' ? 'number' : 'string')) throw new Error(`${name} is ${typeof given}, and the query says ${type}`);
    declared.push(name.slice(1));
    isNext(',');
  }
  const top = selections();
  const fragments = new Map<string, { on: string; inner: Selection[] }>();
  while (isNext('fragment')) {
    const name = take();
    take('on');
    fragments.set(name, { on: take(), inner: selections() });
  }
  if (i !== tokens.length) throw new Error('more than one query');
  if (declared.length !== used.size || Object.keys(variables).length !== used.size) throw new Error('a variable that the query does not use');
  const spread = new Set<string>();
  const follow = (inner: readonly Selection[]): void => inner.forEach(one => {
    if (one.alias === '' && one.on === undefined) spread.add(one.name);
    follow(one.inner);
  });
  follow(top);
  for (const { inner } of fragments.values()) follow(inner);
  if (spread.size !== fragments.size || [...spread].some(name => !fragments.has(name))) throw new Error('a fragment that nothing uses, or that is not there');
  return { top, fragments };
}

/** The arguments each field takes. One that is not here takes none. */
const ARGUMENTS: Record<string, readonly string[]> = {
  repository: ['owner', 'name'], pullRequest: ['number'], pullRequests: ['states', 'first', 'after', 'orderBy'],
  contexts: ['first', 'after', 'last', 'before'], reviews: ['first', 'after', 'last', 'before'], latestReviews: ['first', 'after', 'last', 'before'],
};

/** A field GitHub fails to give, with its word for why. */
class Fault {
  readonly type: string;
  constructor(type: string) {
    this.type = type;
  }
}

/** A page of a list, with a cursor that says where the next one starts. */
const paged = (list: readonly unknown[]) => ({ first, last, after, before }: Record<string, unknown>) => {
  const count = Number(first ?? last);
  if (!(count >= 1 && count <= 100)) throw new Error('a page holds 1 to 100');
  const start = first === undefined ? Math.max(0, (before === undefined ? list.length : Number(String(before).slice(3))) - count) : after === undefined ? 0 : Number(String(after).slice(3));
  const end = first === undefined ? (before === undefined ? list.length : Number(String(before).slice(3))) : Math.min(list.length, start + count);
  return {
    __typename: 'Connection', nodes: list.slice(start, end),
    pageInfo: { __typename: 'PageInfo', hasNextPage: end < list.length, endCursor: `at ${end}`, hasPreviousPage: start > 0, startCursor: `at ${start}` },
  };
};

const actor = (login: string) => ({ __typename: 'Actor', login });

function checkNode({ name, context, conclusion = null, state, at = '2026-12-01T00:00:00Z', event = 'pull_request', app = 'github-actions', workflow = 'ci', run = 1 }: Check) {
  if (context !== undefined) return { __typename: 'StatusContext', context, state, createdAt: at };
  return {
    __typename: 'CheckRun', name, conclusion, startedAt: at,
    checkSuite: { __typename: 'CheckSuite', app: { __typename: 'App', slug: app }, workflowRun: { __typename: 'WorkflowRun', event, runNumber: run, workflow: { __typename: 'Workflow', name: workflow } } },
  };
}

function pullNode({ author, base, head, oid, tip, checks, reviews, faults = {}, ...pull }: Pull) {
  const review = ({ id, state, as = 'NONE', by = 'coderabbitai', oid: of = oid }: Review) => ({ __typename: 'PullRequestReview', id, state, authorAssociation: as, author: actor(by), commit: { __typename: 'Commit', oid: of } });
  const latest = [...new Map(reviews.map(one => [one.by, one])).values()];
  return {
    __typename: 'PullRequest', ...pull, author: actor(author), baseRefName: base, headRefName: head, headRefOid: oid,
    baseRef: { __typename: 'Ref', target: { __typename: 'Commit', oid: tip } },
    statusCheckRollup: checks.length === 0 ? null : { __typename: 'StatusCheckRollup', contexts: paged(checks.map(checkNode)) },
    reviews: paged(reviews.map(review)), latestReviews: paged(latest.map(review)),
    ...Object.fromEntries(Object.entries(faults).map(([field, type]) => [field, new Fault(type)])),
  };
}

/** The repository as GitHub spells it: by the first pull request's address, or as it was asked for. */
const nameOf = (repo: string, pulls: readonly Pull[]) => pulls[0]?.url.split('/').slice(3, 5).join('/') ?? repo;

function repositoryNode(repo: string, pulls: readonly Pull[]) {
  return {
    __typename: 'Repository', nameWithOwner: nameOf(repo, pulls),
    pullRequest: ({ number }: Record<string, unknown>) => {
      const one = pulls.find(each => each.number === number);
      return one ? pullNode(one) : new Fault('NOT_FOUND');
    },
    pullRequests: (args: Record<string, unknown>) => {
      const listed = pulls.filter(({ state }) => state === args.states);
      const { field, direction } = args.orderBy as { field?: unknown; direction?: unknown };
      if ((field !== 'CREATED_AT' && field !== 'UPDATED_AT') || direction !== 'DESC') throw new Error(`no list goes by ${field} ${direction}`);
      const newest = (a: Pull, b: Pull) => (field === 'UPDATED_AT' ? Date.parse(b.updatedAt) - Date.parse(a.updatedAt) : 0) || b.number - a.number;
      return paged([...listed].sort(newest).map(pullNode))(args);
    },
  };
}

/** Answers `gh` in the place of `run` (./processes.ts), and keeps what was asked. What `github` holds may change between runs. */
export function fakeGithub(github: Github) {
  const asked: Asked[] = [];
  const runs = async (argv: readonly string[], options: RunOptions) => {
    if (argv.slice(1).join(' ') !== 'api graphql --hostname github.com --input -') throw new Error(`gh was run as ${argv.slice(1).join(' ')}`);
    const { query, variables } = JSON.parse(options.input ?? '') as { query: string; variables: Record<string, string | number> };
    const { top, fragments } = parsed(query, variables);
    const one: Asked = { at: Date.now(), pulls: [], pages: [], argv, options };
    asked.push(one);

    const errors: { type: string; path: (string | number)[]; message: string }[] = [];
    function project(value: unknown, inner: readonly Selection[], path: (string | number)[]): unknown {
      if (value instanceof Fault) {
        errors.push({ type: value.type, path, message: 'secret words of GitHub' });
        return null;
      }
      if (value === null || typeof value !== 'object') return value;
      if (Array.isArray(value)) return value.map((each, i) => project(each, inner, [...path, i]));
      const node = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const { alias, name, args: with_, on, inner: below } of inner) {
        const fragment = on === undefined && alias === '' ? fragments.get(name) : on === undefined ? undefined : { on, inner: below };
        if (fragment) {
          if (node.__typename === fragment.on) Object.assign(out, project(node, fragment.inner, path));
          continue;
        }
        for (const given of Object.keys(with_)) if (!ARGUMENTS[name]?.includes(given)) throw new Error(`${name} takes no ${given}`);
        if (!(name in node)) throw new Error(`GitHub has no field ${name} on ${node.__typename}`);
        const got = node[name];
        const isObject = typeof got === 'function' || (typeof got === 'object' && got !== null && !(got instanceof Fault));
        if (isObject && below.length === 0) throw new Error(`${name} needs its fields named`);
        out[alias] = project(typeof got === 'function' ? got(with_) : got, below, [...path, alias]);
      }
      return out;
    }
    let broken: Broken | undefined;
    const root = {
      __typename: 'Query',
      repository: ({ owner, name }: Record<string, unknown>) => {
        const repo = `${owner}/${name}`;
        const known = github[repo.toLowerCase()];
        if (known === undefined || 'fault' in known) return new Fault(known?.fault ?? 'NOT_FOUND');
        if ('broken' in known) {
          broken ??= known.broken;
          return null;
        }
        return repositoryNode(repo, known);
      },
    };
    const asksFor = (inner: readonly Selection[], name: string): Selection | undefined =>
      inner.flatMap(one => (one.name === name && one.alias !== '' ? one : asksFor(one.alias === '' && one.on === undefined ? fragments.get(one.name)?.inner ?? [] : one.inner, name)) ?? [])[0];
    for (const { args: { owner, name }, inner } of top) {
      for (const field of inner) {
        if (field.name === 'pullRequests' && field.args.after !== undefined) one.pages.push(`${owner}/${name} open`);
        if (field.name !== 'pullRequest') continue;
        const of = `${owner}/${name}#${field.args.number}`;
        const [checks, reviews] = [asksFor(field.inner, 'contexts'), asksFor(field.inner, 'reviews')];
        if (checks?.args.after !== undefined) one.pages.push(`${of} checks`);
        else if (reviews?.args.before !== undefined) one.pages.push(`${of} reviews`);
        else one.pulls.push(`${of}${checks ? '!' : ''}`);
      }
    }
    const data = project(root, top, []);
    if (broken instanceof Error) throw broken;
    if (broken === 'late') return undefined;
    if (broken !== undefined) return { stderr: '', ...(broken as Exclude<Broken, Error | string>), isStdoutTruncated: false as const };
    return { exitCode: errors.length > 0 ? 1 : 0, stdout: JSON.stringify({ data, ...(errors.length > 0 ? { errors } : {}) }), stderr: errors.length > 0 ? 'gh: secret words of GitHub' : '', isStdoutTruncated: false as const };
  };
  return {
    runs,
    asked,
    /** The repositories of each run, each once. */
    repos: () => asked.map(({ pulls, pages }) => [...new Set([...pulls, ...pages].map(of => of.replace(/#.*| open$/, '')))]),
  };
}
