// What the tests of members on ACP agents share: each test's folders, its service, its fake agent (./fake-agent.mts) and the
// harnesses' settings. ./acp.test.mts runs them on real programs and a real checkout, ./acp-installs.test.mts,
// ./acp-resumes.test.mts, ./acp-starts.test.mts and ./acp-turns.test.mts on a stand-in.

import { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { acpHarnesses, antigravity } from './acp.ts';
import { DEFAULTS } from './names.ts';
import { startService } from './service.ts';
import { fakeMachine } from './fake-machine.mts';
import { connect, endNoted, request, voiceListener } from './stand-in.mts';
import { HANG_MS, until as wait } from './wait.mts';
import { antigravitySettings } from './trust.ts';
import { VOICE_ROOM_SAYS } from './words.ts';
import type { TestContext } from 'node:test';
import type { FakeMachine } from './fake-machine.mts';
import type { Service } from './service.ts';
import type { Place, Settings } from './names.ts';
import type { AcpOptions } from './acp.ts';
import type { Adapter, Args, Events } from './members.ts';
import type { StartFields } from './stand-in.mts';
import type { Ran } from './processes.ts';
import type { DispatchRecord } from './files.ts';

export const WINDOWS = process.platform === 'win32';
export const LIMIT = { timeout: 120000 };
export const SECRET = 'PLANTED_SECRET_0123456789';
export const AGENT = join(import.meta.dirname, 'fake-agent-program.mts');
export const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gba-')));
export const open: Service[] = [];
const closing: Promise<unknown>[] = [];
/** Each agent's id, with the time of the last line that names it. */
const agents = new Map<number, number>();
export let at: Place, folder: string, home: string, seat: string, count = 0;
// What a service that a member's shim started has: another member's id, which no agent may get.
process.env.GRIMOIRE_BRIGADE_MEMBER = 'f'.repeat(32);
// The tests' Codex has its settings in their own home folder.
delete process.env.CODEX_HOME;

/** The stand-in under the members of the running test, in a file whose tests have one. */
export let machine: FakeMachine | undefined;

/**
 * The folders each test of a file has to itself, and the end of its services. `makeFolder` makes the main checkout, of the
 * name it is given. Without `makeFolder`, the members run on a stand-in for the system's programs and git
 * (./fake-machine.mts), and the checkout is a plain folder.
 */
export function setUp(makeFolder?: (name: string) => string) {
  beforeEach(() => {
    const name = `t${count++}`;
    const data = join(work, `${name}-data`);
    seat = join(work, `${name}-agent`);
    home = join(work, `${name}-home`);
    mkdirSync(data);
    mkdirSync(seat);
    mkdirSync(dirname(antigravitySettings(home)), { recursive: true });
    folder = makeFolder ? makeFolder(name) : join(work, name);
    if (!makeFolder) {
      mkdirSync(folder);
      machine = fakeMachine(seat);
    }
    at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-acp-${process.pid}-${count}` : join(data, 's') };
  });

  // A service ends its agents as it closes. Kept until the end of the file, the agents of all its tests together met the limit of
  // programs a container or a runner sets, and tests of other files could start none (GRIM-491). The next test does not wait for
  // real programs. On the stand-in it does: else a limit that the closing service sets could use up the next test's `cutShort`.
  afterEach(async () => {
    const ended = Promise.all(open.splice(0).map(service => service.close()));
    ended.catch(() => {});
    closing.push(ended);
    if (!makeFolder) await ended;
  });

  after(async () => {
    await Promise.all(closing);
    // A test that failed may have left its agents.
    if (makeFolder) await endNoted([...agents].map(([pid, at]) => ({ pid, at })));
    rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
}

/** Whether a member's worktree is locked, on the stand-in. */
export const isLocked = (name = 'worker') => [...machine!.locks.keys()].some(worktree => basename(worktree) === name);

/** Whether an agent on the stand-in has ended. An id that is none would count as one that has. */
export const hasEnded = (pid: number) => {
  assert.ok(Number.isSafeInteger(pid) && pid > 0, `not a program's id: ${pid}`);
  return machine!.processes.isGone(pid);
};

export const command = () => [process.execPath, AGENT, seat, SECRET];
/** What the fake agent does, as `fake-agent.mts` reads it from plan.json. */
export type Offers = { efforts?: Record<string, string[]>; grouped?: boolean; bare?: boolean; ids?: Record<string, string>; fails?: { model?: string; thought_level?: string } };
export type Plan = { offers?: Offers } & { [Name in 'agentInfo' | 'ask' | 'asks' | 'asksAtCancel' | 'cancels' | 'capabilities' | 'errors' | 'first' | 'hangs' | 'helper' | 'holdsCancel' | 'holdsClose' | 'holdsResume' | 'leaves' | 'messages' | 'modes' | 'peerMessage' | 'peerResults' | 'promptSteers' | 'refuses' | 'remoteOff' | 'replay' | 'replayAsks' | 'results' | 'resumeModes' | 'server' | 'stays' | 'stderr' | 'steering' | 'swaps' | 'updates' | 'usage']?: unknown } & { remote?: { [Name in 'hangs' | 'error' | 'tool' | 'usage' | 'mode' | 'text' | 'late' | 'exits']?: unknown } };
export const plan = (value: Plan) => writeFileSync(join(seat, 'plan.json'), JSON.stringify(value));
export const trust = (value: string | string[]) => writeFileSync(antigravitySettings(home), typeof value === 'string' ? value : JSON.stringify({ trustedWorkspaces: value }));

export const harnessesOf = (agents: Settings['agents']) => acpHarnesses({ ...DEFAULTS, agents }, at.folder, home, { machine });
/** The harness of Antigravity, whose program is the fake agent. Its pause before the first prompt is a test's own. */
export const agy = (pauseMs = 1) => antigravity(home, command(), pauseMs, machine);

export async function serve(harnesses = harnessesOf({ fake: command() }), settings = DEFAULTS, options: Partial<Parameters<typeof startService>[0]> = {}) {
  const service = await startService({ place: at, version: '0.0.1', settings, harnesses, home, ...machine, ...options });
  open.push(service!);
  return service!;
}

export type Client = Awaited<ReturnType<typeof connect>>;
/** Whoever a call is made as: a chat, a member or a mod. */
export type Who = Pick<Client, 'call'>;
export type Fields = StartFields & { note?: string; lead?: string; stage?: string; tier?: string };
export const run = (who: Who, fields?: Fields) => who.call('start', request({ harness: 'fake', name: 'worker', folder, ...fields }));
export const seen = () => {
  // The agent may be in the middle of a line: only those that end in a newline are whole.
  const lines = existsSync(join(seat, 'seen.jsonl')) ? readFileSync(join(seat, 'seen.jsonl'), 'utf8').split('\n').slice(0, -1).filter(Boolean).map(line => JSON.parse(line)) : [];
  for (const { pid, at } of lines) if (pid) agents.set(pid, at);
  return lines;
};
export const got = (method: string) => seen().filter(message => message.method === method);
export const prompts = () => got('session/prompt').map(message => message.params.prompt[0].text);
// A service in another process may be in the middle of writing one.
export const records = () =>
  readdirSync(join(at.folder, 'records')).flatMap(file => {
    try {
      return [JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8'))];
    } catch {
      return [];
    }
  });
export const recordOf = (name = 'worker') => records().find(record => record.name === name);
export const waitFor = (what: string, holds: () => unknown) => wait(holds, what);
export const becomes = (state: string, name?: string) => waitFor(`it is ${state}`, () => recordOf(name)?.state === state);

export const modes = (...ids: string[]) => ({ currentModeId: 'default', availableModes: ids.map(id => ({ id, name: id })) });
export const OFFERED = modes('default', 'accept-edits', 'auto', 'plan');

/** A lead of a service with both harnesses, whose agents do what is planned. */
export async function ready(planned: Plan, pauseMs = 1) {
  plan(planned);
  trust([folder]);
  await serve(harnessesOf({ fake: command() }).set('antigravity', agy(pauseMs)));
  return connect(at, { folder });
}

/** Starts a member, and answers what its start said, the methods its agent got up to the first prompt, and the modes it was told to take. */
export async function opened(harness: string, planned: Plan, fields?: Fields, pauseMs?: number) {
  const lead = await ready(planned, pauseMs);
  const said = await run(lead, { harness, ...fields });
  assert.match(said, /^Started worker/);
  await becomes('idle');
  assert.deepEqual(seen()[0].args, [SECRET], 'no flag is added to its command');
  return { said, methods: seen().flatMap(({ method }) => method ?? []), set: got('session/set_mode').map(({ params }) => params) };
}
export const offers = { efforts: { opus: ['low'] } };
export const OPTIONS = [
  { optionId: 'forever', name: 'Always', kind: 'allow_always' },
  { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
  { optionId: 'never', name: 'Never', kind: 'reject_always' },
  { optionId: 'no', name: 'Deny', kind: 'reject_once' },
];

export const PROGRAM = WINDOWS ? 'codex.exe' : 'codex';
export const CODEX_MODES = modes('read-only', 'workspace-write', 'agent', 'agent-full-access');
export const codexTrust = (text: string) => {
  mkdirSync(join(home, '.codex'), { recursive: true });
  writeFileSync(join(home, '.codex', 'config.toml'), text);
};
/** One project's entry, in single quotes as Codex writes a Windows path, or in double quotes. */
export const entry = (path: string, level = 'trusted') => `[projects.'${path}']\ntrust_level = "${level}"\n`;
/** The command of a Codex member: a file that becomes the fake agent. The only `codex` on PATH is the test's own. */
export function codexSetup(t: TestContext) {
  const bin = join(seat, 'bin');
  const codex = join(bin, PROGRAM);
  const adapter = join(seat, 'adapter.mjs');
  mkdirSync(bin);
  writeFileSync(codex, '');
  writeFileSync(adapter, `process.argv.splice(2, 0, ${JSON.stringify(seat)});\nawait import(${JSON.stringify(pathToFileURL(AGENT).href)});\n`);
  const before = process.env.PATH!;
  t.after(() => (process.env.PATH = before));
  const others = before.split(delimiter).filter(folder => !['codex', 'codex.exe', 'codex.cmd'].some(file => existsSync(join(folder, file))));
  process.env.PATH = [bin, ...others].join(delimiter);
  return { codex, adapter, command: [process.execPath, adapter] };
}

// What an agent offers that opens a session again (brigade-service C25).
export const RESUMES = { loadSession: true, sessionCapabilities: { resume: {} } };
export const statusOf = async (who: Who, name = 'worker') =>
  (await who.call('status'))
    .split('\n')
    .slice(1)
    .map(line => JSON.parse(line))
    .find(view => view.name === name);
/** Reads a member until its text holds `words`, and answers all it read. */
export async function readUntil(lead: Who, words: string, name = 'worker') {
  let text = '';
  await waitFor(`it wrote ${words}`, async () => (text += await lead.call('read', { member: name })).includes(words));
  return text;
}
/** Every text of a call's answer: its own, then each inbox entry beside it. */
export const textsOf = async (who: Client, name: string, args: Args = {}) => (await who.ask('tools/call', { name, arguments: args })).content.map(({ text }: { text: string }) => text) as string[];
export const CLAUDE_PROGRAM = WINDOWS ? 'claude.exe' : 'claude';
export const ADAPTER_INFO = { name: '@agentclientprotocol/claude-agent-acp', title: 'Claude Agent', version: '0.117.1' };
export const claudeModes = (current = 'default') => ({ currentModeId: current, availableModes: ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'].map(id => ({ id, name: id })) });
/** Claude Code's list of trusted folders, in the `.claude.json` of `where`: the home folder, or the config folder. */
export const claudeTrust = (value: string | string[], where = home) =>
  writeFileSync(join(where, '.claude.json'), typeof value === 'string' ? value : JSON.stringify({ projects: Object.fromEntries(value.map(path => [path, { hasTrustDialogAccepted: true }])) }));

/**
 * A Claude Code member's setup: the adapter's file, which becomes the fake agent; a `claude` on PATH that is
 * the test's alone; and a runner that answers that `claude --version` with `state.version`, or fails with none.
 * Claude Code's settings are in the test's home folder unless the test names a config folder; the files that
 * share this process with it get their own back.
 */
export function claudeSetup(t: TestContext) {
  const bin = join(seat, 'bin');
  const claude = join(bin, CLAUDE_PROGRAM);
  const adapter = join(seat, 'adapter.mjs');
  mkdirSync(bin);
  writeFileSync(claude, '');
  writeFileSync(adapter, `process.argv.splice(2, 0, ${JSON.stringify(seat)});\nawait import(${JSON.stringify(pathToFileURL(AGENT).href)});\n`);
  const before = process.env.PATH!;
  const config = process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CLAUDE_CONFIG_DIR;
  t.after(() => {
    process.env.PATH = before;
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  });
  const others = before.split(delimiter).filter(folder => !['claude', 'claude.exe', 'claude.cmd'].some(file => existsSync(join(folder, file))));
  process.env.PATH = [bin, ...others].join(delimiter);
  const state: { version?: string; stop?: number | 'throws' } = { version: '2.1.337' };
  const ran: string[][] = [];
  const runs = async (argv: string[]): Promise<FakeRan> => {
    ran.push(argv);
    // A test of the old members' stop sets how `claude stop` ends: an exit code, or 'throws'.
    if (argv[1] === 'stop' && state.stop !== undefined) {
      if (state.stop === 'throws') throw new Error('spawn failed');
      return { exitCode: state.stop, stdout: '', isStdoutTruncated: false };
    }
    return state.version === undefined ? undefined : { exitCode: 0, stdout: `${state.version} (Claude Code)\n`, isStdoutTruncated: false };
  };
  const command = [process.execPath, adapter];
  // With no command named, a start installs the plugin's adapter: from a folder that is not there, unless a test names its own.
  const harnesses = (given: string[] | null = command, more: AcpOptions = {}) =>
    acpHarnesses({ ...DEFAULTS, agents: given ? { 'claude-code': given } : {} }, at.folder, home, { runs: runs as unknown as Runs, remoteMs: HANG_MS, adapters: join(seat, 'no-adapters'), machine, ...more });
  return { claude, adapter, command, state, ran, runs, harnesses };
}

/** A lead of a service whose Claude Code members run the fake agent, which does what is planned, in a folder Claude Code trusts. */
export async function claudeReady(t: TestContext, planned: Plan = {}, more?: AcpOptions, given?: string[] | null) {
  const setup = claudeSetup(t);
  claudeTrust([folder]);
  plan({ agentInfo: ADAPTER_INFO, modes: claudeModes(), ...planned });
  // Only an answer that the test holds back is too late.
  const remoteMs = planned.remote?.hangs || planned.remote?.late ? 1 : HANG_MS;
  await serve(setup.harnesses(given, { remoteMs, ...more }));
  return { lead: await connect(at, { folder }), setup };
}
export const runClaude = (lead: Who, fields?: Fields) => run(lead, { harness: 'claude-code', ...fields });

export const logged = () => (existsSync(join(at.folder, 'service.log')) ? readFileSync(join(at.folder, 'service.log'), 'utf8') : '');
/** The fake agent as a Claude Code member, with what its adapter hands the service: `running`, and how often it was `active`. */
export async function heldByTest(t: TestContext, planned: Plan = {}, events: Partial<Events> = {}) {
  const setup = claudeSetup(t);
  claudeTrust([folder]);
  plan({ agentInfo: ADAPTER_INFO, modes: claudeModes(), ...planned });
  const harnesses = setup.harnesses();
  const adapter = harnesses.get('claude-code')!;
  const seat = { active: 0 } as { active: number; running: Awaited<ReturnType<Adapter['start']>> };
  const start = async (member: Parameters<Adapter['start']>[0], told: Events) => (seat.running = await adapter.start(member, { ...told, activity: () => (seat.active++, told.activity()), ...events }));
  await serve(new Map([...harnesses, ['claude-code', { ...adapter, start }]]));
  const lead = await connect(at, { folder });
  await runClaude(lead);
  await becomes('idle');
  return { lead, seat };
}

/** What the adapter sets in a request's `_meta.claudeCode`, from Claude Code's own tool name and server provenance. */
export const codeToolMeta = (toolName: string, server: { name: string; source: string } | null = { name: 'brigade', source: 'dynamic' }) => ({ _meta: { claudeCode: { toolName, ...(server ? { mcpServer: server } : {}) } } });

export const SPOKEN = 'planted-spoken-line';
/** A permission request the fake agent is planned to ask. */
export type Asked = { call: { kind: string; title: string; rawInput: object; name?: string }; options: typeof OPTIONS; request?: object };
export const voiceCall = { kind: 'other', title: 'Run it', rawInput: { do: 'say', line: SPOKEN, after: 4 } };
/** Starts a member that asks for each `voice_room` call planned, outside the voice room and then in it, and holds each answer. */
export async function asksVoice(t: TestContext, lead: Client, harness: string, asks: { sure: Asked[]; others: Asked[] }, isIn: boolean) {
  const listener = await voiceListener(home);
  t.after(() => (rmSync(join(home, '.grimoire', 'incantation'), { recursive: true, force: true }), listener.close()));
  assert.match(await run(lead, { harness }), /^Started worker/);
  await becomes('idle');
  const answers = () => seen().filter(message => message.id === 'p1' && message.result).map(message => message.result.outcome.optionId);
  const ask = async (n: number) => {
    await becomes('idle');
    const before = answers().length;
    await lead.call('send', { member: 'worker', message: `ask ${n}` });
    // Nobody answers here, so a request that is held never gets its answer.
    await waitFor(`ask ${n} is answered`, () => answers().length === before + 1);
    assert.deepEqual([recordOf().request, recordOf().answered ?? []], [undefined, []]);
    return answers().at(-1);
  };
  const { sure, others } = asks;
  for (const n of [...sure, ...others].keys()) assert.equal(await ask(n), 'no', `outside the room, ask ${n}`);
  if (!isIn) return;
  await becomes('idle');
  // Another member's place in the room is its own.
  assert.match(await run(lead, { harness, name: 'other' }), /^Started other/);
  await becomes('idle', 'other');
  assert.equal(await lead.call('voice_room', { do: 'invite', chat: 'other', name: 'Other' }), VOICE_ROOM_SAYS.in('Other'));
  assert.equal(await ask(0), 'no', 'while another member is in the room');
  await becomes('idle');
  await lead.call('stop', { member: 'other' });
  assert.equal(await lead.call('voice_room', { do: 'invite', chat: 'worker', name: 'Chef' }), VOICE_ROOM_SAYS.in('Chef'));
  for (const n of sure.keys()) assert.equal(await ask(n), 'yes', `in the room, ask ${n}`);
  for (const n of others.keys()) assert.equal(await ask(sure.length + n), 'no', `in the room, a look-alike, ask ${n}`);
  for (const file of readdirSync(at.folder, { recursive: true }).map(name => join(at.folder, name as string)).filter(path => statSync(path).isFile())) assert.ok(!readFileSync(file, 'latin1').includes(SPOKEN), file);
}

/** What a fake runner answers: a run with no error text. */
export type FakeRan = Omit<Ran, 'stderr'> | undefined;
export type Runs = AcpOptions['runs'];

export const leadIdOf = async (lead: Who) => /You are Brigade lead ([0-9a-f]{32})/.exec(await lead.call('status'))?.[1];
export const tempOf = (name?: string) => join(at.folder, 'tmp', recordOf(name).id);
export const keep = (record: DispatchRecord) => writeFileSync(join(at.folder, 'records', `${record.id}.json`), JSON.stringify(record));
export const refusedAs = (why: string) => `Refused: ${why}.`;

export const RC_TEXT = 'Remote Control is active.';
export const STATES = { emitRawSDKMessages: [{ type: 'system', subtype: 'session_state_changed' }, { type: 'system', subtype: 'background_tasks_changed' }, { type: 'assistant' }, { type: 'result' }] };
export const NO_SKIP = { claudeCode: { options: { allowDangerouslySkipPermissions: false }, ...STATES } };
/** A folder's settings of `.mcp.json` servers in Claude Code's own list. */
export type Mcp = { [Name in 'enabledMcpjsonServers' | 'disabledMcpjsonServers' | 'enableAllProjectMcpServers' | 'hasTrustDialogAccepted']?: unknown };
export const INSTALLED_FIRST = "The plugin's adapter was installed first.";

/** Whether a service takes connections on the pipe. It says so once the service has closed this one, so no test takes it for a later one. */
export const pipeAnswers = () => new Promise<boolean>(done => net.connect(at.address, function (this: net.Socket) { this.end(); }).on('error', () => done(false)).on('close', hadError => done(!hadError)).resume());
export const RESUMED = /^Resumed worker: member [0-9a-f]{32}\. It is idle: send it a message to go on\.$/;
export const resumeOf = (who: Who, member = 'worker') => who.call('resume', { member });
/** A lead with a member that started, said its first turn, was read, and was stopped. */
export async function stoppedWorker(planned: Plan = {}, harnesses?: ReturnType<typeof harnessesOf>) {
  plan({ capabilities: RESUMES, ...planned });
  const service = await serve(harnesses);
  const lead = await connect(at, { folder });
  assert.match(await run(lead), /^Started worker/);
  await becomes('idle');
  await lead.call('read', { member: 'worker' });
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  return { service, lead };
}

/** A start's whole answer, its next step included, which `run` cuts off. */
export const told = async (lead: Client, fields?: Fields): Promise<string> => (await lead.ask('tools/call', { name: 'start', arguments: request({ harness: 'fake', name: 'worker', folder, ...fields }) })).content[0].text;
/** How a refused start ends when its name is free again, and when its worktree keeps the name. */
export const FREE = /\nNEXT: .*Its worktree and branch were removed, so its name is free\.$/;
export const TAKEN = /\nNEXT: .*so give it another name\.$/;
export const ADAPTER_PACKAGE = '@agentclientprotocol/claude-agent-acp';
export const CODEX_PACKAGE = '@agentclientprotocol/codex-acp';
export const installed = (harness = 'claude-code') => join(at.folder, 'adapters', harness);
export const installedVersion = () => JSON.parse(readFileSync(join(installed(), 'node_modules', ADAPTER_PACKAGE, 'package.json'), 'utf8')).version;

/** What publishes a package's files, and answers its entry in a lockfile: a registry for the real npm, or its stand-in. */
type Publisher = { publishFiles: (name: string, version: string, files: Record<string, string>, fields?: object) => { version: string; resolved: string; integrity: string; hasInstallScript: true } };

/**
 * The plugin's two files of an adapter, in a folder of the test's own. `publish` makes the adapter a package whose
 * dist/index.js runs the fake agent, with an optional package beside it, and `ship` writes the files for an entry it answered.
 */
export function adapterShip(registry: Publisher, harness = 'claude-code', adapterPackage = ADAPTER_PACKAGE) {
  const index = `process.argv.splice(2, 0, ${JSON.stringify(seat)});\nawait import(${JSON.stringify(pathToFileURL(AGENT).href)});\n`;
  const optional = registry.publishFiles('fake-optional', '1.0.0', { 'index.js': '' });
  const shipped = join(work, `adapters-${count}`);
  const ship = (entry: ReturnType<Publisher['publishFiles']>) => {
    const name = `grimoire-${harness}-adapter`;
    const dependencies = { [adapterPackage]: entry.version };
    const packages = {
      '': { name, dependencies },
      [`node_modules/${adapterPackage}`]: { ...entry, optionalDependencies: { 'fake-optional': '1.0.0' } },
      'node_modules/fake-optional': { ...optional, optional: true },
    };
    mkdirSync(join(shipped, harness), { recursive: true });
    writeFileSync(join(shipped, harness, 'adapter-package.json'), JSON.stringify({ name, private: true, dependencies }));
    writeFileSync(join(shipped, harness, 'adapter-package-lock.json'), JSON.stringify({ name, lockfileVersion: 3, requires: true, packages }, null, 2));
  };
  const publish = (version: string, more?: { minimumCodexVersion: string }) => registry.publishFiles(adapterPackage, version, { 'dist/index.js': index }, { type: 'module', optionalDependencies: { 'fake-optional': '1.0.0' }, ...more });
  return { shipped, ship, publish };
}
