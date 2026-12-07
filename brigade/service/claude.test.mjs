// Claude Code members (docs/spec/0017-brigade-service.md, S5), driven through the
// service's pipe. No Claude Code runs: the adapter is given a runner that records
// each program and answers for it. The claim numbers are the spec's S10.

import { after, afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join, sep } from 'node:path';
import { fetchSentence, mayHaveStarted, MEMBER_SETTINGS, MEMBER_SETTINGS_ALLOWING, NAME_REASONS, NONE_STARTED, NOT_MAIN } from '../start.ts';
import { stopAnswer } from '../stop.ts';
import { claudeAdapter } from './claude.ts';
import { DEFAULTS } from './names.ts';
import { nodePorts } from './ports.ts';
import { run } from './processes.ts';
import { logEnds, startService } from './service.ts';
import { checkout, connect, request, standIn, whyOf } from './stand-in.mjs';
import { FIRST_LINES, INBOX_SAYS, nextOf, REFUSALS } from './words.ts';

const LIMIT = { timeout: 60000 };
const SECRET = 'PLANTED_SECRET_0123456789';
const SESSION = '11111111-2222-3333-4444-555555555555';
const SHA = '0123456789abcdef0123456789abcdef01234567';
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbc-')));
const bin = join(work, 'bin');
const open = [];
let at, folder, ran, answers, sessions, count = 0;

mkdirSync(bin);
writeFileSync(join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude'), '');
process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
// What the service has from the session that happened to start it.
process.env.CLAUDE_CONFIG_DIR = work;
Object.assign(process.env, { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: SECRET, CLAUDE_CODE_MESSAGING_TOKEN: SECRET, CLAUDE_JOB_DIR: SECRET, GRIMOIRE_BRIGADE_MEMBER: SECRET });

const NOT_PASSED = ['CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_JOB_DIR', 'CLAUDE_CODE_SANDBOXED', 'GRIMOIRE_BRIGADE_MEMBER'];

const printed = (stdout, exitCode = 0) => ({ exitCode, stdout, isStdoutTruncated: false });
const isClaude = argv => basename(argv[0]).startsWith('claude');

beforeEach(() => {
  const name = `t${count++}`;
  const data = join(work, `${name}-data`);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-claude-${process.pid}-${count}` : join(data, 's') };
  folder = checkout(join(work, name));
  ran = [];
  sessions = [];
  answers = {
    config: () => printed('https://github.com/owner/repo.git\n'),
    fetch: () => printed(''),
    '--bg': argv => {
      mkdirSync(worktree(argv[3]), { recursive: true });
      return printed(`backgrounded · ab12cd34 · ${argv[3]}\n  ${SECRET}\n`);
    },
    status: () => printed(''),
    'rev-parse': () => printed(`${SHA}\n`),
    stop: () => printed(SECRET),
    agents: () => printed(JSON.stringify(sessions)),
  };
});

// A service that still polled would take the next test's answers.
afterEach(() => Promise.all(open.splice(0).map(service => service.close())));

after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const worktree = name => join(folder, '.claude', 'worktrees', name);
/** The runner of one test's services. An install that waits for its worktree goes on after its service has closed, and gets no answer once its test is over. */
const runnerOf = own => async (argv, init) => {
  if (own !== count) return new Promise(() => {});
  ran.push({ argv, init });
  return answers[isClaude(argv) ? argv[1] : argv[3]](argv);
};
/** With `everyMs` the service follows its members' states. */
/** `root` is the copy of the plugin the service runs from: by default the test's own checkout, a test copy. */
async function serve(settings = {}, more = [], everyMs = 2 ** 30, root = folder) {
  const harnesses = new Map([['claude-code', claudeAdapter(runnerOf(count), everyMs, root)], ...more]);
  const service = await startService({ place: at, version: '0.10.0', settings: { ...DEFAULTS, helloMs: 0, ...settings }, harnesses });
  open.push(service);
  return service;
}
const asLead = () => connect(at, { folder, version: '0.10.0' });
const engine = fields => ({ session: SESSION, titles: [], sessionNames: ['Head Chef'], tried: [], isComplete: true, ...fields });
const fields = more => request({ harness: 'claude-code', folder, ...more });
/** A call as the mod makes it. */
const mod = async (who, tool, { engine, ...args }) => JSON.parse(await who.call(tool, { ...args, engine: { config: work, ...engine } }));
const modStart = (who, more, facts) => mod(who, 'start', fields({ engine: engine(facts), ...more }));
const programs = () => ran.map(({ argv }) => (isClaude(argv) ? `claude ${argv[1]}` : `git ${argv[3]}`));
const records = () => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8')));
const held = () => {
  let release;
  const promise = new Promise(resolve => (release = resolve));
  return { promise, release };
};
async function until(holds) {
  for (const end = Date.now() + 10000; Date.now() < end; await new Promise(done => setTimeout(done, 10))) if (holds()) return;
  assert.fail('timed out');
}
const started = (name, said) => `Started ${name}: job ab12cd34. Folder: ${worktree(name)}. Branch: worktree-${name}. ${said} Write its card with set_roster; the tool wrote none.`;

test('claim 17: the mod\'s start runs the fixed programs in order, for the session that calls, and answers as it did; its stop runs claude stop', LIMIT, async () => {
  await serve();
  const lead = await asLead();
  const first = await modStart(lead, { note: 'The spec is approved.' });
  assert.deepEqual(first, { result: started('worker', 'Fetched origin. Base: not read. Not installed: the install failed, was stopped or ran past four minutes. The member starts without its packages.'), member: records()[0].id });
  assert.deepEqual(await mod(lead, 'start', { engine: { finish: first.member } }), { result: started('worker', 'Fetched origin. Base: 0123456789ab. No install: no lockfile.') });

  assert.deepEqual(ran.map(({ argv }) => argv.slice(1)), [
    ['-C', folder, 'config', '--local', '--get-all', 'remote.origin.url'],
    ['-C', folder, 'fetch', '--quiet', 'origin'],
    [
      '--bg', '--remote-control', 'worker', '-n', 'worker', '-w', 'worker', '--model', 'opus', '--effort', 'low', '--settings', MEMBER_SETTINGS,
      'Your work is Linear item GRIM-92 for owner/repo. Send your questions and reports to Head Chef. Head Chef, not the owner, adds: The spec is approved.',
    ],
    ['-C', worktree('worker'), 'status', '--porcelain', '--untracked-files=no'],
    ['-C', worktree('worker'), 'rev-parse', '--verify', 'HEAD'],
  ]);
  assert.deepEqual(ran.map(({ init }) => [init.cwd, init.timeoutMs]), [[undefined, 15000], [undefined, 30000], [folder, 60000], [undefined, 5000], [undefined, 5000]]);
  for (const { argv, init: { env } } of ran) {
    const isFetch = argv[3] === 'fetch';
    assert.deepEqual([env.GIT_TERMINAL_PROMPT, env.GCM_INTERACTIVE], isFetch ? ['0', 'never'] : [undefined, undefined]);
    for (const name of NOT_PASSED) assert.ok(name in env && env[name] === undefined, name);
  }
  assert.equal(ran[2].init.env.CLAUDE_CODE_SESSION_ID, SESSION);

  const { harness, state, job, depth } = records()[0];
  assert.deepEqual({ harness, state, job, depth }, { harness: 'claude-code', state: 'working', job: 'ab12cd34', depth: 1 });

  ran = [];
  answers.stop = () => printed('', 1);
  assert.deepEqual(await mod(lead, 'stop', { engine: { job: 'ab12cd34' } }), { result: 'Not stopped: claude stop did not run, or did not exit 0. Tell the owner, who can stop it by hand.' });
  assert.equal(records()[0].state, 'working');
  answers.stop = () => printed(SECRET);
  const stopped = { result: 'Stopped: claude stop ran and exited 0. Its worktree and branch stay.' };
  assert.deepEqual(await mod(lead, 'stop', { engine: { job: 'ab12cd34' } }), stopped);
  assert.equal(records()[0].state, 'stopped');
  // A session from before the service, which has no record.
  assert.deepEqual(await mod(lead, 'stop', { engine: { job: '99999999' } }), stopped);
  for (const { init: { env } } of ran) for (const name of NOT_PASSED) assert.ok(name in env && env[name] === undefined, name);
  assert.deepEqual(ran.map(({ argv, init }) => [...argv.slice(1), init.timeoutMs]), [['stop', 'ab12cd34', 15000], ['stop', 'ab12cd34', 15000], ['stop', '99999999', 15000]]);
});

test('spec 0039 claim 10: the adapter of an installed copy starts a member with the code tools allowed, and a test copy\'s with spec 0033\'s settings alone', LIMIT, async () => {
  const settingsOf = () => ran.find(({ argv }) => argv[1] === '--bg').argv.find((_, n, argv) => argv[n - 1] === '--settings');
  // A copy with no .git, as Claude Code installs one, and the test's checkout, a test copy.
  const installed = join(work, `installed-${count}`);
  mkdirSync(installed, { recursive: true });
  for (const [root, settings] of [[installed, MEMBER_SETTINGS_ALLOWING], [folder, MEMBER_SETTINGS]]) {
    ran = [];
    await serve({}, [], 2 ** 30, root);
    const lead = await asLead();
    await modStart(lead, { name: root === installed ? 'allowed' : 'asked' });
    assert.equal(settingsOf(), settings, root);
    await Promise.all(open.splice(0).map(service => service.close()));
  }
});

test('GRIM-123: a lead that starts a member on an older copy is told in the start\'s answer, which waits for the member to connect, and in its status', LIMIT, async () => {
  await serve({ helloMs: 30000 });
  const lead = await asLead();
  const old = /This member's grimoire plugin is version 0\.9\.0, older than the Brigade service's 0\.10\.0\..*claude plugin update grimoire@mephistopheles4/;
  const joins = (name, version) => connect(at, { folder: worktree(name), version });
  // Both ways to start: the member connects only after the answer could have gone out.
  const viaMod = async name => {
    const { member } = await modStart(lead, { name });
    const end = mod(lead, 'start', { engine: { finish: member } });
    return { end: end.then(({ result }) => result) };
  };
  const plain = async name => {
    const end = lead.call('start', fields({ name }));
    await until(() => existsSync(worktree(name)));
    return { end };
  };
  for (const [way, begin] of [['mod', viaMod], ['plain', plain]]) {
    const older = await begin(`${way}-old`);
    await until(() => records().some(r => r.name === `${way}-old` && r.job));
    await new Promise(done => setTimeout(done, 300));
    await joins(`${way}-old`, '0.9.0');
    assert.match(await older.end, old, way);
    const same = await begin(`${way}-same`);
    await until(() => records().some(r => r.name === `${way}-same` && r.job));
    await joins(`${way}-same`, '0.10.0');
    assert.doesNotMatch(await same.end, /older than/, way);
  }
  const status = (await lead.call('status')).split('\n').slice(1).map(line => JSON.parse(line));
  assert.match(status.find(m => m.name === 'plain-old').olderCopy, old);
  assert.equal(status.find(m => m.name === 'plain-same').olderCopy, undefined);
});

test('GRIM-123: a start whose member never connects answers once the wait is over', { timeout: 5000 }, async () => {
  await serve({ helloMs: 50 });
  assert.match(await (await asLead()).call('start', fields()), /^Started worker: /);
});

test('claim 17: each check of the mod\'s start refuses by its own rule before claude runs, and keeps nothing', LIMIT, async () => {
  await serve();
  const lead = await asLead();
  // The mod is given the refusal's next step with it.
  const refuses = async (rule, more, facts) => assert.deepEqual(await modStart(lead, more, facts), { refused: rule, next: nextOf(rule) });
  await refuses(NOT_MAIN, { folder: work });
  // A session under another config folder, so perhaps another account.
  // The second is the right folder, but a path with another spelling than the start's folder may have is not opened.
  for (const config of [folder, join(work, 't0') + `${sep}..`]) {
    for (const [tool, args] of [['start', fields({ engine: engine({ config }) })], ['stop', { engine: { job: 'ab12cd34', config } }]]) {
      assert.equal(await lead.call(tool, args), `Refused: ${REFUSALS.config}.`);
    }
  }
  await refuses(NAME_REASONS.card, {}, { titles: ['Worker'] });
  await refuses(NAME_REASONS.session, {}, { sessionNames: ['worker'] });
  await refuses(NAME_REASONS.attempted, {}, { tried: ['worker'] });
  await refuses(NAME_REASONS.incomplete, {}, { isComplete: false });
  await refuses('note: names a session or a card', { note: 'Work with Other One.' }, { titles: ['Other one'] });
  mkdirSync(worktree('worker'), { recursive: true });
  await refuses(NAME_REASONS.worktree);
  execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--allow-empty', '-m', 'x']);
  execFileSync('git', ['-C', folder, 'branch', 'worktree-loose']);
  await refuses(NAME_REASONS.branch, { name: 'loose' });
  execFileSync('git', ['-C', folder, 'pack-refs', '--all']);
  await refuses(NAME_REASONS.branch, { name: 'loose' });
  assert.deepEqual(programs(), []);
  answers.config = () => printed('https://github.com/owner/other.git\n');
  await refuses(NOT_MAIN, { name: 'other' });
  assert.deepEqual(programs(), ['git config']);
  assert.deepEqual(records(), []);
});

test('claim 18, 0031 C1: a start in a folder Claude Code does not trust, which lists nothing and leaves no worktree or branch, is refused: nothing started', LIMIT, async () => {
  await serve();
  const lead = await asLead();
  answers['--bg'] = () => printed(`Workspace not trusted. Run claude in ${SECRET}`, 1);
  assert.deepEqual(await modStart(lead), { refused: NONE_STARTED, next: nextOf(NONE_STARTED) });
  assert.equal(await lead.call('start', fields({ name: 'second' })), `Refused: ${NONE_STARTED}.`);
  assert.deepEqual(records().map(record => [record.state, record.reason]), [['failed', 'none'], ['failed', 'none']]);
  assert.deepEqual(programs().filter(p => p.startsWith('claude')), ['claude --bg', 'claude agents', 'claude agents', 'claude --bg', 'claude agents', 'claude agents']);
  for (const file of ['start.log', 'service.log']) assert.ok(!readFileSync(join(at.folder, file), 'utf8').includes(SECRET), file);
});

test('0031 C2, C3: a run that prints no job id while the listing shows the name fresh in its folder started that job; a stale or foreign row does not count', LIMIT, async () => {
  await serve();
  const lead = await asLead();
  answers['--bg'] = argv => {
    mkdirSync(worktree(argv[3]), { recursive: true });
    sessions.push(
      { id: 'cafe0123', kind: 'background', name: argv[3], cwd: folder, startedAt: Date.now(), state: 'working' },
      { id: 'cafe0124', kind: 'background', name: argv[3], cwd: join(work, 'elsewhere'), startedAt: Date.now(), state: 'working' },
      { id: 'cafe0125', kind: 'background', name: argv[3], cwd: folder, startedAt: Date.now() - 3_600_000, state: 'done' },
    );
    return printed(`${SECRET}\n`);
  };
  const first = await modStart(lead);
  assert.match(first.result, /^Started worker: job cafe0123\. Folder: /);
  assert.equal(records()[0].job, 'cafe0123');
});

test('0031 C4: exit 0 with no job id and nothing listed may have started; the answer names the one name to look for', LIMIT, async () => {
  await serve();
  const lead = await asLead();
  answers['--bg'] = () => printed(SECRET);
  assert.deepEqual(await modStart(lead), { result: mayHaveStarted('claude', 'worker') });
  // A run that exits other than 0 but leaves its worktree may have started too, and so may one whose listing cannot be read.
  answers['--bg'] = argv => (mkdirSync(worktree(argv[3]), { recursive: true }), printed('', 1));
  assert.deepEqual(await modStart(lead, { name: 'second' }), { result: mayHaveStarted('claude', 'second') });
  answers['--bg'] = () => printed('', 1);
  answers.agents = () => printed('', 1);
  assert.deepEqual(await modStart(lead, { name: 'third' }), { result: mayHaveStarted('claude', 'third') });
  assert.deepEqual(records().map(record => record.reason), ['claude', 'claude', 'claude']);
});

test('0031 C6: a signal, an uncaught error and an unhandled rejection each write a line before the service ends', () => {
  const handlers = new Map();
  const lines = [];
  const exits = [];
  let closes = 0;
  logEnds({ on: (name, handler) => handlers.set(name, handler), exit: code => exits.push(code) }, (what, problem) => lines.push([what, problem.message]), () => closes++);
  handlers.get('SIGTERM')();
  handlers.get('SIGHUP')();
  handlers.get('uncaughtException')(new Error('boom'));
  handlers.get('unhandledRejection')(new Error('lost'));
  assert.deepEqual(lines, [['signal', 'SIGTERM'], ['signal', 'SIGHUP'], ['uncaught', 'boom'], ['unhandled', 'lost']]);
  assert.equal(closes, 2);
  assert.deepEqual(exits, [1, 1]);
  assert.ok(handlers.has('SIGINT'));
});

test('claim 17: the mod\'s start answers before the install, and an interrupted call runs no claude or ends the install', LIMIT, async () => {
  await serve();
  const lead = await asLead();
  const fetching = held();
  answers.fetch = async () => (await fetching.promise, printed(''));
  const cut = modStart(lead);
  await until(() => programs().includes('git fetch'));
  lead.cancel();
  // The answer to a later message: the service has read the one before it.
  await lead.tools();
  fetching.release();
  assert.match((await cut).refused, /interrupted/);
  assert.ok(!programs().includes('claude --bg'));

  // The new worktree is never clean, so its install waits.
  answers.status = () => printed(' M file');
  const first = await modStart(lead, { name: 'first' });
  assert.equal((await modStart(lead, { name: 'second' })).result.startsWith('Started second: '), true);
  const finish = mod(lead, 'start', { engine: { finish: first.member } });
  lead.cancel();
  assert.match((await finish).result, /^Started first: job ab12cd34\..* Not installed: the install failed, was stopped /);
});

test('claim 17: a program runs in its folder, and the install\'s own gives its exit code and ends at its time limit or when the call is interrupted', LIMIT, async () => {
  const program = code => [process.execPath, '-e', code];
  const { stdout } = await run(program('process.stdout.write(process.cwd())'), { timeoutMs: 15000, cwd: folder });
  assert.equal(realpathSync.native(stdout), folder);

  const spawn = (code, capMs, signal = new AbortController().signal) => nodePorts(folder, signal).spawn(program(code), { cwd: folder }, capMs);
  const hangs = 'setTimeout(() => {}, 90000)';
  assert.equal(await spawn("process.exit(fs.existsSync('.git') ? 7 : 1)", 15000), 7);
  // Each of these outlives the test's own limit unless it is ended.
  assert.notEqual(await spawn(hangs, 100), 0);
  assert.notEqual(await spawn(hangs, 90000, AbortSignal.timeout(100)), 0);
  const file = join(folder, 'ran');
  assert.equal(await spawn(`fs.writeFileSync(${JSON.stringify(file)}, '')`, 15000, AbortSignal.abort()), undefined);
  assert.ok(!existsSync(file));
});

test('S5.2 and claim 20: a lead on another harness starts by the records, under the limits, can stop the member and send to its inbox, but not read it', LIMIT, async () => {
  await serve({ maxMembers: 1 });
  const lead = await asLead();
  const told = await lead.call('start', fields());
  assert.equal(told, `Started worker: member ${records()[0].id}. Folder: ${worktree('worker')}. Job: ab12cd34. Branch: worktree-worker. Fetched origin. Base: 0123456789ab. No install: no lockfile.`);
  assert.equal(ran[2].init.env.CLAUDE_CODE_SESSION_ID, undefined);
  for (const name of ['WORKER', 'head-chef']) assert.match(await lead.call('start', fields({ name, lead: 'Head-Chef' })), /^Refused: name: /);
  assert.match(await lead.call('start', fields({ name: 'more' })), /^Refused: as many members are live as the limit allows/);
  // The mod's start has no such limit, and says so when origin was not fetched.
  answers.fetch = () => printed('', 128);
  assert.ok((await modStart(lead, { name: 'more' })).result.includes(` ${fetchSentence(false)} `));

  assert.equal(await lead.call('read', { member: 'worker' }), `Refused: ${REFUSALS.byHarness}.`);
  // Spec 0042: it takes messages through its inbox.
  assert.equal(await lead.call('send', { member: 'worker', message: 'Go on.' }), INBOX_SAYS.working('worker'));
  const other = await asLead();
  assert.match(await other.call('stop', { member: 'worker' }), /^Refused: you did not start that member/);
  answers.stop = () => printed('', 1);
  assert.equal(await lead.call('stop', { member: 'worker' }), `Refused: ${stopAnswer(undefined)}`);
  assert.equal(records().find(r => r.name === 'worker').state, 'working');
  answers.stop = () => printed('');
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.deepEqual(ran.at(-1).argv.slice(1), ['stop', 'ab12cd34']);
});

test('S3.12: a Claude Code member goes on without the service, keeps no restart waiting, and the next service can stop it', LIMIT, async () => {
  const service = await serve();
  const lead = await asLead();
  await mod(lead, 'start', { engine: { finish: (await modStart(lead)).member } });
  const newer = await connect(at, { folder });
  newer.restart();
  assert.equal(await service.done, 'restart');
  assert.ok(!programs().includes('claude stop'));
  // A service that died while it ran `claude`.
  const [record] = records();
  const { job, ...cut } = { ...record, id: 'f'.repeat(32), name: 'cut', worktree: worktree('cut'), state: 'starting' };
  writeFileSync(join(at.folder, 'records', `${cut.id}.json`), JSON.stringify(cut));

  await serve();
  const next = await asLead();
  assert.equal(records().find(r => r.name === 'cut').reason, 'crash');
  assert.match(await next.call('take_over', { member: 'worker' }), /^You are now the lead of worker, which is working/);
  assert.equal(await next.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.deepEqual(ran.at(-1).argv.slice(1), ['stop', job]);
});

test('S3.7: a member whose program the service runs cannot pass for the mod', LIMIT, async () => {
  const other = standIn();
  await serve({ maxDepth: 1 }, [['stand-in', other]]);
  const lead = await asLead();
  await lead.call('start', request({ folder, name: 'inner' }));
  const member = await connect(at, { member: other.members.get('inner').id });
  for (const [tool, args] of [['start', fields({ engine: engine() })], ['stop', { engine: { job: 'ab12cd34' } }]]) assert.match(await member.call(tool, args), /^Refused: input: /);
  assert.deepEqual(programs(), []);
});

const row = (id, state, more) => ({ id, kind: 'background', name: SECRET, cwd: SECRET, sessionId: SECRET, state, ...more });
const alive = { pid: 7, status: 'idle' };
const listings = () => programs().filter(program => program === 'claude agents').length;
/** Waits for `n` listings that began after this call, so the answer before the last of them has been taken in. */
const look = async (n = 2) => {
  const before = listings();
  await until(() => listings() >= before + n);
};

test('claim 19: a member\'s record follows the state its harness lists, through done and back, and keeps nothing else of the listing', LIMIT, async () => {
  await serve({ maxMembers: 1 }, [], 5);
  const lead = await asLead();
  sessions = [row('ab12cd34', 'working', alive), row('99999999', 'stopped'), { kind: 'interactive', name: SECRET }];
  assert.match(await lead.call('start', fields()), /^Started worker/);
  const state = () => records()[0].state;
  await look();
  assert.equal(state(), 'working');
  const { argv, init } = ran.find(program => program.argv[1] === 'agents');
  assert.deepEqual(argv.slice(1), ['agents', '--json', '--all']);
  for (const name of NOT_PASSED) assert.ok(name in init.env && init.env[name] === undefined, name);

  const waits = lead.call('wait', { member: 'worker' });
  // Answered after the wait has begun.
  await lead.tools();
  sessions = [row('ab12cd34', 'blocked', { pid: 7, status: 'busy' })];
  assert.match(await waits, /^Changed\.\n.*"state":"waiting"/);
  const follows = async (word, wanted) => {
    sessions = [row('ab12cd34', word, alive)];
    await until(() => state() === wanted);
  };
  // Spec 0033 claim 8: blocked and idle is a session the backstop denied, which waits on nobody.
  await follows('blocked', 'idle');
  await follows('done', 'done');
  // A finished member gives up its place, and can be sent back to work.
  await follows('working', 'working');
  await follows('failed', 'failed');
  assert.match(await lead.call('status'), /"reason":"a turn of it broke off with an error"/);
  await follows('working', 'working');
  assert.equal(records()[0].reason, undefined);
  // A word this version does not know, and a listing that cannot be read, change nothing.
  sessions = [row('ab12cd34', 'dreaming')];
  await look();
  for (const broken of [() => printed('', 1), () => printed(SECRET), () => printed('{}')]) {
    answers.agents = broken;
    await look(3);
  }
  assert.equal(state(), 'working');
  const log = readFileSync(join(at.folder, 'service.log'), 'utf8');
  assert.equal(log.match(/"what":"listing"/g).length, 1);
  assert.ok(!(log + JSON.stringify(records())).includes(SECRET));
});

test('S5.4: a session that was stopped or removed outside the service ends its member, which frees its name and its place', LIMIT, async () => {
  await serve({ maxMembers: 1 }, [], 5);
  const lead = await asLead();
  sessions = [row('ab12cd34', 'working', alive)];
  assert.match(await lead.call('start', fields()), /^Started worker/);
  answers.stop = () => printed('', 1);
  assert.equal(await lead.call('stop', { member: 'worker' }), `Refused: ${stopAnswer(undefined)}`);
  // One listing without it is not enough, however often: it takes two in a row.
  let turn = 0;
  answers.agents = () => printed(JSON.stringify(turn++ % 2 === 0 ? [] : sessions));
  await look(5);
  assert.equal(records()[0].state, 'working');
  answers.agents = () => printed('[]');
  await until(() => records()[0].state === 'stopped');
  rmSync(worktree('worker'), { recursive: true });
  answers.agents = () => printed(JSON.stringify(sessions));
  assert.match(await lead.call('start', fields()), /^Started worker: /);
  await look();
  assert.deepEqual(records().map(record => record.state).sort(), ['stopped', 'working']);
  // With nobody left to follow, the harness is not asked again.
  answers.agents = () => printed(JSON.stringify([row('ab12cd34', 'stopped')]));
  await until(() => records().every(record => record.state === 'stopped'));
  await new Promise(done => setTimeout(done, 50));
  const before = listings();
  await new Promise(done => setTimeout(done, 100));
  assert.equal(listings(), before);
});

test('S5.4: a finished member without a process is asked about again once it connects, may call then, and can be stopped', LIMIT, async () => {
  await serve({}, [], 5);
  const lead = await asLead();
  sessions = [row('ab12cd34', 'done')];
  assert.match(await lead.call('start', fields()), /^Started worker/);
  await until(() => records()[0].state === 'done');
  await new Promise(done => setTimeout(done, 50));
  const before = listings();
  await new Promise(done => setTimeout(done, 100));
  assert.equal(listings(), before);

  sessions = [row('ab12cd34', 'done', alive)];
  const member = await connect(at, { folder: worktree('worker') });
  assert.ok(!(await member.tools()).includes('answer'));
  assert.match(await member.call('wait', { member: 'other' }), /^Refused: member: /);
  sessions = [row('ab12cd34', 'working', alive)];
  await until(() => records()[0].state === 'working');
  sessions = [row('ab12cd34', 'done', alive)];
  await until(() => records()[0].state === 'done');
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.match(await member.call('wait', { member: 'other' }), /^Refused: you are a member that has ended/);
  // Claude Code can open a stopped session again. It is that member still, and no lead.
  const resumed = await connect(at, { folder: worktree('worker') });
  assert.ok(!(await resumed.tools()).includes('take_over'));
  assert.match(await resumed.call('start', fields({ name: 'helper' })), /^Refused: you are a member that has ended/);
});

test('0038, the Claude Code case: a stopped session the owner opened again asks from its worktree, reports once admitted, and the lead\'s stop ends the tie alone', LIMIT, async () => {
  await serve({}, [], 5);
  const lead = await asLead();
  sessions = [row('ab12cd34', 'working', alive)];
  assert.match(await lead.call('start', fields()), /^Started worker/);
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  const resumed = await connect(at, { folder: worktree('worker') });
  assert.match(await resumed.call('rejoin', { member: 'other' }), /^Refused: /);
  const id = /request ([0-9a-f]{32})/.exec(await resumed.call('rejoin', { member: 'worker' }))?.[1];
  assert.match(await lead.call('admit', { request: id, decision: 'allow' }), /^Admitted/);
  assert.match(await resumed.call('report', { text: 'Done: the tests pass.' }), /^Sent to your lead\./);
  assert.match(await lead.call('read', { member: 'worker' }), /^From the session admitted at \S+ by lead\.[^\n]*\n\nDone: the tests pass\.$/);
  const before = programs().length;
  assert.match(await lead.call('stop', { member: 'worker' }), /^Ended the tie of worker\. The session goes on outside the brigade\./);
  assert.equal(programs().length, before, 'that stop ran nothing');
  assert.match(await resumed.call('report', {}), /^Refused: Your tie to worker ended/);
  assert.match(await resumed.call('start', fields({ name: 'helper' })), /^Refused: you are a member that has ended/);
});

test('S5.4: a service under another config folder, whose listing has none of this one\'s sessions, leaves its members as they were, and the next one under this folder follows them', LIMIT, async t => {
  const service = await serve({}, [], 5);
  sessions = [row('ab12cd34', 'working', alive)];
  await (await asLead()).call('start', fields());
  await look();
  (await connect(at, { folder })).restart();
  await service.done;

  const own = process.env.CLAUDE_CONFIG_DIR;
  t.after(() => (process.env.CLAUDE_CONFIG_DIR = own));
  process.env.CLAUDE_CONFIG_DIR = join(work, 'other');
  sessions = [];
  const before = listings();
  const other = await serve({}, [], 5);
  await new Promise(done => setTimeout(done, 100));
  assert.equal(listings(), before);
  assert.equal(records()[0].state, 'working');

  await other.close();
  process.env.CLAUDE_CONFIG_DIR = own;
  await serve({}, [], 5);
  await until(() => records()[0].state === 'stopped');
});

// --- spec 0033, ticket 2: a Claude Code member's permission prompt reaches its lead ----------------------

const UI = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } };
const CONVERSATION = 'antigravity.google/conversation_id';
const ROOT = 'antigravity.google/root_conversation_id';
const CHAT = '0a1b2c3d-0000-4000-8000-00000000000a';
const REASON = 'Run the unit tests alone, with npm run unit.';
const COMMAND = `npm test -- --token ${SECRET}\necho done`;
const INPUT = JSON.stringify({ command: COMMAND, description: 'Run the tests' });

/** An Antigravity lead with its in-app panel, so that the owner's press can be made: `call` is its model, `press` its page. */
async function appLead() {
  const client = await connect(at, { folder, version: '0.10.0' });
  await client.ask('initialize', UI);
  const tool = (name, args, meta) => client.ask('tools/call', { _meta: meta, name, arguments: args });
  return {
    ...client,
    call: async (name, args) => whyOf((await tool(name, args, { [CONVERSATION]: CHAT, [ROOT]: CHAT })).content[0].text),
    press: (name, args) => tool(name, args, { [CONVERSATION]: CHAT }),
  };
}
/** The hook's call, as Claude Code makes it with the start's settings: the decision it gets, or undefined for none. */
const hook = async (who, input = INPUT, tool = 'Bash', session = SESSION) => {
  const { content } = await who.ask('tools/call', { name: 'permission_request', arguments: { session, agent: '', tool, input } });
  return content.length === 0 ? undefined : JSON.parse(content[0].text).hookSpecificOutput;
};
const statusOf = async lead => JSON.parse((await lead.call('status', {})).split('\n')[1]);

test('spec 0033 claims 1, 2 and 10: a member\'s prompt shows to its lead with no input, whole by its id, and the lead\'s deny reaches the member as its call\'s result', LIMIT, async () => {
  await serve();
  const lead = await appLead();
  assert.match(await lead.call('start', fields()), /^Started worker/);
  const member = await connect(at, { folder: worktree('worker') });
  assert.ok(!(await member.tools()).includes('permission_request'));
  assert.ok(!(await lead.tools()).includes('permission_request'));

  const waits = lead.call('wait', { member: 'worker' });
  // Answered after the wait has begun.
  await lead.tools();
  const asked = Date.now();
  const decided = hook(member);
  const woke = JSON.parse((await waits).split('\n')[1]);
  assert.ok(Date.now() - asked < 2000);
  const shown = await statusOf(lead);
  // The line count is of the input's text: the command's two lines and the description's one.
  const wanted = ['Bash', `Bash: npm test -- --token ${SECRET} +1 lines`, 3, INPUT.length, ['Allow once', 'Deny']];
  for (const { state, request } of [woke, shown]) {
    assert.equal(state, 'waiting');
    assert.deepEqual([request.kind, request.title, request.lines, request.inputLength, request.options], wanted);
    assert.ok(!('input' in request));
  }
  const { request } = shown;
  assert.ok((await lead.call('status', { request: request.id })).endsWith(`\n\n${INPUT}`));

  // No tool call allows, and the call waits on.
  assert.match(await lead.call('answer', { request: request.id, decision: 'allow' }), /^Refused: /);
  assert.match(await member.call('answer', { request: request.id, decision: 'deny', reason: REASON }), /^Refused: only a lead may call this/);
  assert.match(await lead.call('answer', { request: request.id, decision: 'deny', reason: REASON }), /^Denied request .* It reads the reason as the result of its call\.$/);
  assert.deepEqual(await decided, { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: `Your lead denied this. Its reason, in its own words: ${REASON}` } });
  assert.equal(records()[0].request, undefined);
  const log = join(at.folder, 'service.log');
  assert.ok(!existsSync(log) || !readFileSync(log, 'utf8').includes(SECRET));

  // The owner's press allows, with no change of input and no rule for later.
  const allowed = hook(member);
  await until(() => records()[0].request !== undefined);
  assert.equal((await lead.press('panel_answer_request', { request: records()[0].request.id, decision: 'allow' })).isError, undefined);
  assert.deepEqual(await allowed, { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } });
  assert.deepEqual(records()[0].answered.map(({ answer, who }) => [answer, who]), [['deny', 'lead'], ['allow', 'owner']]);
});

test('spec 0033 claim 10: a call from a lead, another harness\'s member, a stranger or a program that gives a member\'s id decides nothing; a member\'s own call holds its request whatever session it names', LIMIT, async () => {
  const other = standIn();
  await serve({}, [['stand-in', other]]);
  const lead = await appLead();
  assert.match(await lead.call('start', fields()), /^Started worker/);
  await lead.call('start', request({ harness: 'stand-in', folder, name: 'acp' }));
  const acp = await connect(at, { member: other.members.get('acp').id });
  const stranger = await connect(at, { member: 'f'.repeat(32) });
  // A program that read the worker's record and gives its id, from outside its worktree, does not pass for it.
  const named = await connect(at, { folder, member: records().find(record => record.name === 'worker').id });
  for (const who of [lead, acp, stranger, named]) assert.equal(await hook(who), undefined);
  assert.ok(records().every(record => record.request === undefined));
  // Whatever the call names, the request is that of the connection's own member.
  const member = await connect(at, { folder: worktree('worker') });
  void hook(member, JSON.stringify({ command: 'ls' }), 'Bash', other.members.get('acp').id);
  await until(() => records().some(record => record.request));
  assert.deepEqual(records().filter(record => record.request).map(record => record.name), ['worker']);
  await member.close();
  // Its connection ended, so nobody can answer it, and Claude Code's backstop denies the call.
  await until(() => records().every(record => record.request === undefined));
});

test('spec 0033 claim 16: a request nobody answers is denied by the service before the hook\'s 420 seconds, and is on the owner\'s list as timed out', LIMIT, async () => {
  assert.ok(DEFAULTS.answerMs < JSON.parse(MEMBER_SETTINGS).hooks.PermissionRequest[0].hooks[0].timeout * 1000);
  await serve({ answerMs: 150 });
  const lead = await appLead();
  assert.match(await lead.call('start', fields()), /^Started worker/);
  const member = await connect(at, { folder: worktree('worker') });
  assert.deepEqual(await hook(member), { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'Nobody answered within 5 minutes, so this did not run. Go another way, or stop and say in your report what you need.' } });
  const { ownerList } = await statusOf(lead);
  assert.deepEqual(ownerList.map(({ kind, why }) => [kind, why]), [['Bash', 'timed out']]);

  // Passed to the owner, it is denied at once with the Claude Code words that stand in for S4.4's, since the service can send it no message.
  const passed = hook(member, JSON.stringify({ file_path: 'C:\\x.txt' }), 'Write');
  await until(() => records()[0].request !== undefined);
  assert.equal(records()[0].request.title, 'Write: C:\\x.txt');
  await lead.call('answer', { request: records()[0].request.id, decision: 'owner', note: 'Needs a file outside its worktree.' });
  // It promises no message, which the service cannot send a Claude Code member.
  assert.equal((await passed).decision.message, 'Your lead passed this to the owner, who may be away. Go on with what does not need it. If you need it later, make the same call again: it runs if the owner has allowed it by then.');
});

test('spec 0033 S3.4: while its hook\'s call is open the member waits on it, whatever the listing says', LIMIT, async () => {
  await serve({}, [], 5);
  const lead = await appLead();
  sessions = [row('ab12cd34', 'working', { pid: 7, status: 'busy' })];
  assert.match(await lead.call('start', fields()), /^Started worker/);
  const member = await connect(at, { folder: worktree('worker') });
  const decided = hook(member);
  await until(() => records()[0].request !== undefined);
  await look(3);
  assert.equal(records()[0].state, 'waiting');
  await lead.call('answer', { request: records()[0].request.id, decision: 'deny', reason: REASON });
  assert.equal((await decided).decision.behavior, 'deny');
  await until(() => records()[0].state === 'working');
});

// --- a Claude Code member's inbox (docs/spec/0042-brigade-inbox-for-every-member.md) ---

const handOff = async (who, event, agent = '') => {
  const { content } = await who.ask('tools/call', { name: 'inbox_hand_off', arguments: { event, session: SESSION, agent } });
  return content.length === 0 ? undefined : JSON.parse(content[0].text);
};

test('spec 0042 claims 6 to 9 and 11: a Claude Code member\'s inbox goes beside its next tool call or in place of its stop, to it alone, and its hook\'s second call gets it again', LIMIT, async () => {
  const other = standIn();
  await serve({ maxWakesPerHour: 1 }, [['stand-in', other]], 5);
  const lead = await asLead();
  sessions = [row('ab12cd34', 'working', alive)];
  assert.match(await lead.call('start', fields()), /^Started worker/);
  await lead.call('start', request({ harness: 'stand-in', folder, name: 'acp' }));
  const member = await connect(at, { folder: worktree('worker') });
  const acp = await connect(at, { member: other.members.get('acp').id });
  for (const who of [member, lead, acp]) assert.ok(!(await who.tools()).includes('inbox_hand_off'));
  const worker = () => records().find(r => r.name === 'worker');
  assert.equal(worker().inbox, true);
  await until(() => worker().state === 'working');

  assert.equal(await lead.call('send', { member: 'worker', message: 'Rebase first.' }), INBOX_SAYS.working('worker'));
  assert.equal(await acp.call('send', { member: 'worker', message: 'My branch is pushed.' }), INBOX_SAYS.working('worker'));
  for (const who of [lead, acp]) assert.equal(await handOff(who, 'tool'), undefined, 'only the member takes its inbox');
  assert.equal(await handOff(member, 'tool', 'a1b2c3'), undefined, 'a subagent takes nothing');
  assert.equal(await handOff(member, 'other'), undefined);

  const both = `${FIRST_LINES.lead}\n\nRebase first.\n\n${FIRST_LINES.member('acp', 'stand-in')}\n\nMy branch is pushed.`;
  const beside = { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: both } };
  assert.deepEqual(await handOff(member, 'tool'), beside);
  assert.deepEqual(await handOff(member, 'tool'), beside, "the hook's second call");
  assert.equal(await handOff(member, 'stop'), undefined, "a stop is not handed the tool call's answer");
  await new Promise(done => setTimeout(done, 2100));
  assert.equal(await handOff(member, 'tool'), undefined, 'handed once');
  assert.equal(await handOff(member, 'stop'), undefined, 'an empty inbox lets it stop');

  await acp.call('send', { member: 'worker', message: 'Review mine.' });
  assert.deepEqual(await handOff(member, 'stop'), { decision: 'block', reason: `${FIRST_LINES.member('acp', 'stand-in')}\n\nReview mine.` });
  assert.match(await lead.call('status'), /"name":"worker".*"heldMessages":0/);
  await new Promise(done => setTimeout(done, 2100));
  assert.equal(await acp.call('send', { member: 'worker', message: 'One more.' }), INBOX_SAYS.working('worker'));
  assert.equal(await handOff(member, 'stop'), undefined, 'past the cap, a peer does not wake it');
  assert.deepEqual(await handOff(member, 'tool'), { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `${FIRST_LINES.member('acp', 'stand-in')}

One more.` } }, 'beside a tool call it goes all the same');

  sessions = [row('ab12cd34', 'blocked', alive)];
  await until(() => worker().state === 'idle');
  assert.equal(await acp.call('send', { member: 'worker', message: 'Still there?' }), INBOX_SAYS.capped('worker'), 'idle, and past the cap');
  assert.equal(await lead.call('send', { member: 'worker', message: 'Wake when you can.' }), INBOX_SAYS.idle('worker'), "a lead's message is not capped");
  assert.match(await lead.call('status'), /"name":"worker".*"heldMessages":2/);
});

test('spec 0042 S5.5: a Claude Code member started before members had an inbox is refused a message, which nothing would hand it', LIMIT, async () => {
  const service = await serve();
  const lead = await asLead();
  assert.match(await lead.call('start', fields()), /^Started worker/);
  const newer = await connect(at, { folder });
  newer.restart();
  assert.equal(await service.done, 'restart');
  const [record] = records();
  delete record.inbox;
  writeFileSync(join(at.folder, 'records', `${record.id}.json`), JSON.stringify(record));

  await serve();
  const next = await asLead();
  assert.equal(await next.call('send', { member: 'worker', message: 'Go on.' }), `Refused: ${REFUSALS.noInbox}.`);
});
