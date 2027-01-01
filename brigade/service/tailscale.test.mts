// The way over the person's Tailscale network (./tailscale.ts). The first half runs the real holder with a stand-in for the
// `tailscale` command (./fake-tailscale.mts), and the second gives the module a system of its own on a mocked clock.
// No Tailscale is asked or needed.

import { after, afterEach, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { rootCertificates } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { fakeCertificate } from './fake-certificate.mts';
import type { Call, World } from './fake-tailscale.mts';
import { freePort } from './free-port.mts';
import { runningAs, type Running } from './processes.ts';
import { endNoted } from './stand-in.mts';
import { endLeftRoute, findTailscale, openTailscale, statusWithin, visitWith, type Away, type Command, type Held, type System, type Tailscale } from './tailscale.ts';
import { comes, HANG_MS, isRunning, passing, shortTmp, until, untilEnded } from './wait.mts';

const LIMIT = { timeout: 4 * HANG_MS };
const NAME = 'my-computer.example.ts.net';
const FAKE = fileURLToPath(new URL('./fake-tailscale.mts', import.meta.url));
const HOLDER = fileURLToPath(new URL('./tailscale-hold.ts', import.meta.url));
const MODULE = new URL('./tailscale.ts', import.meta.url).href;
const PAIR = fakeCertificate([NAME]);

/** What a computer says of itself, with what nobody may keep of it. */
const says = (more: object = {}) => ({
  Version: '1.106.7-t0123456789-g0123456789',
  BackendState: 'Running',
  Self: { DNSName: `${NAME}.`, TailscaleIPs: ['127.0.0.1', '::1'], UserID: 1 },
  User: { 1: { LoginName: 'someone@example.com' } },
  ...more,
});

const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gts-')));
/** Each program the tests here started, with the time its id was noted. */
const noted: { pid: number; at: number }[] = [];
const opened: Tailscale[] = [];
const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map(one => one.stop()));
  for (const server of servers.splice(0)) server.close().closeAllConnections();
});
after(async () => {
  // Each look at the log notes its calls again: one line for an id is enough, and a live one is asked about once.
  await endNoted(new Map(noted.map(line => [line.pid, line])).values());
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

// --- the real holder, with the stand-in for the command ---

/** A folder with a made-up Tailscale in it, and the module that uses it. */
async function computer(world: Partial<World> = {}, port?: number) {
  const folder = mkdtempSync(join(work, 'c-'));
  const set = (next: Partial<World>) => writeFileSync(join(folder, 'world.json'), JSON.stringify({ status: says(), pair: PAIR, ...next }));
  set(world);
  const calls = (first: string): Call[] => {
    const lines = existsSync(join(folder, 'calls.log')) ? readFileSync(join(folder, 'calls.log'), 'utf8').split('\n').filter(Boolean) : [];
    const all: Call[] = lines.map(line => JSON.parse(line));
    noted.push(...all);
    return all.filter(call => call.args[0] === first);
  };
  const command: Command = { file: process.execPath, args: [FAKE, folder], typed: 'tailscale' };
  const outside = port ?? await freePort();
  const seen: (Away | undefined)[] = [];
  const route = openTailscale({ folder, port: outside, changed: () => seen.push(route.away()), system: { find: () => command, status: statusWithin(HANG_MS), visit: visitWith([PAIR.cert]) } });
  opened.push(route);

  /** What listens at the route's end: it answers a visit, and says hello to anybody else. */
  const asked: string[] = [];
  const server = http.createServer((request, response) => {
    if (route.arrives(request.url)) return response.writeHead(204).end();
    asked.push(request.url!);
    response.end('hello');
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const inside = (server.address() as AddressInfo).port;
  return { folder, port: outside, inside, route, seen, asked, calls, set, command, child: join(folder, 'tailscale-child.json') };
}

const is = (route: Tailscale, state: Away['state']) => until(() => route.away()?.state === state, `the state is ${state}`);

test('a yes to the name puts one route up, and stop ends it with the command and its holder (GRIM-505 K7 a)', LIMIT, async () => {
  const { route, port, inside, calls, asked, child } = await computer();
  assert.deepEqual([calls('status'), route.away()], [[], undefined], 'nothing runs before somebody asks');
  assert.deepEqual(await route.look(), { state: 'ask', name: NAME });
  assert.deepEqual(calls('serve'), [], 'nothing goes up before a yes');

  route.start({ inside, name: NAME });
  await is(route, 'up');
  assert.deepEqual(route.away(), { state: 'up', name: NAME });
  const [call, ...more] = calls('serve');
  assert.deepEqual([call.args, call.isCli, more], [['serve', '--yes', '--bg=false', `--https=${port}`, `http://127.0.0.1:${inside}`], true, []]);
  assert.deepEqual(asked, [], 'its own visit is told apart from a phone');
  await visitWith([PAIR.cert])({ address: '127.0.0.1', name: NAME, port, path: '/brigade', limitMs: HANG_MS }, new AbortController().signal);
  assert.deepEqual(asked, ['/brigade']);
  await until(() => existsSync(child), 'the command is recorded');
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(child, 'utf8'))).sort(), ['pid', 'program', 'startedAt']);

  await route.stop();
  await untilEnded([call.pid, call.holder], 'the command and its holder have ended');
  assert.deepEqual([existsSync(child), route.away()], [false, undefined]);
  assert.deepEqual(calls('status').filter(({ args, isCli }) => !isCli || args.join(' ') !== 'status --json --peers=false'), []);
});

/** A service of its own that puts the route up, once its command runs and is recorded. */
async function service() {
  const { folder, port, inside, command, calls, child } = await computer();
  const text = `
    const { module, folder, port, inside, name, command } = JSON.parse(process.argv[1]);
    const { openTailscale } = await import(module);
    openTailscale({ folder, port, changed() {}, system: { find: () => command } }).start({ inside, name });
    process.stdin.resume();
  `;
  const given = JSON.stringify({ module: MODULE, folder, port, inside, name: NAME, command });
  const program = spawn(process.execPath, ['--input-type=module', '-e', text, given], { stdio: ['pipe', 'ignore', 'inherit'] });
  noted.push({ pid: program.pid!, at: Date.now() });
  await until(() => existsSync(child) && calls('serve').length > 0, 'the command runs and is recorded');
  return { folder, child, program, call: calls('serve')[0] };
}

test('the route ends with a service that is killed (GRIM-505 K7 b)', LIMIT, async () => {
  const { program, call } = await service();
  program.kill('SIGKILL');
  await untilEnded([program.pid, call.holder, call.pid], 'nothing of the service is left');
});

test('a command whose service and holder were killed at once is ended as the next service starts', LIMIT, async () => {
  const { folder, child, program, call } = await service();
  process.kill(call.holder, 'SIGKILL');
  program.kill('SIGKILL');
  await untilEnded([program.pid, call.holder], 'both have ended');
  await endLeftRoute(folder);
  await untilEnded(call.pid, 'the command has ended');
  assert.equal(existsSync(child), false);
});

test('the holder ends a command that ignores a polite request', LIMIT, async () => {
  const { folder, calls } = await computer();
  const holder = spawn(process.execPath, [HOLDER, JSON.stringify({ file: process.execPath, args: [FAKE, folder, 'stay'] })], { stdio: ['pipe', 'ignore', 'inherit'] });
  noted.push({ pid: holder.pid!, at: Date.now() });
  const [call] = await until(() => calls('stay').length > 0 && calls('stay'), 'the command runs');
  holder.stdin!.end();
  await untilEnded([call.pid, holder.pid], 'both have ended');
});

test('the command ends when its holder is killed, and the route comes back while it is wanted (GRIM-505 K7 c)', LIMIT, async () => {
  const { route, inside, calls } = await computer();
  route.start({ inside, name: NAME });
  await is(route, 'up');
  const [first] = calls('serve');
  process.kill(first.holder, 'SIGKILL');
  await untilEnded([first.holder, first.pid], 'the first command has ended');
  await until(() => calls('serve').length === 2, 'a second one runs');
  await is(route, 'up');
});

/** A program that runs, and what the system names it. */
async function other(t: TestContext, folder: string) {
  const program = spawn(process.execPath, [FAKE, folder, 'stay'], { stdio: 'ignore' });
  t.after(() => program.kill('SIGKILL'));
  const pid = program.pid!;
  const running = await until(async () => {
    const now = await runningAs(pid);
    return typeof now === 'object' && now;
  }, 'the system names the program') as Running;
  return { pid, running };
}

test('a command that an ended service left has ended before a start runs anything', LIMIT, async t => {
  const { folder, port, child } = await computer();
  const left = await other(t, folder);
  writeFileSync(child, JSON.stringify(left.running));
  const seen: boolean[] = [];
  const route = openTailscale({
    folder, port, changed() {}, system: {
      find: () => ({ file: 'tailscale', args: [], typed: 'tailscale' }),
      status: async () => ({ exitCode: 0, stdout: JSON.stringify(says()), stderr: '' }),
      hold() {
        seen.push(isRunning(left.pid));
        return { pid: Promise.resolve(undefined), ended: new Promise(() => {}), said() {}, letGo() {}, kill() {} };
      },
    },
  });
  route.start({ inside: 1, name: NAME });
  await until(() => seen.length > 0, 'the start runs its command');
  assert.deepEqual(seen, [false]);
  await route.stop();
});

test('another program that has the id of the recorded command is not ended', LIMIT, async t => {
  const { folder, route, inside, child } = await computer();
  const { pid, running } = await other(t, folder);
  writeFileSync(child, JSON.stringify({ ...running, startedAt: 1 }));
  route.start({ inside, name: NAME });
  await is(route, 'up');
  assert.equal(isRunning(pid), true);
});

test("Tailscale's page for the person's OK shows while the command waits, and the route goes up after it", LIMIT, async () => {
  const enable = 'https://login.tailscale.com/f/serve?node=n1';
  const { folder, route, inside, calls } = await computer({ enable });
  route.start({ inside, name: NAME });
  await is(route, 'enable');
  assert.deepEqual(route.away(), { state: 'enable', enable });
  writeFileSync(join(folder, 'enabled'), '');
  await is(route, 'up');
  assert.equal(calls('serve').length, 1);
});

// Holds incantation C186.
test('no route starts over a port that a route already uses, and the state says so (GRIM-505 K8)', LIMIT, async t => {
  const first = await computer();
  first.route.start({ inside: first.inside, name: NAME });
  await is(first.route, 'up');
  const second = await computer({}, first.port);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  second.route.start({ inside: second.inside, name: NAME });
  await passing(t.mock, is(second.route, 'port'), 'the state says that the port is taken');
  assert.equal(second.calls('serve').length, 4, 'one try and three more');
  await visitWith([PAIR.cert])({ address: '127.0.0.1', name: NAME, port: first.port, path: '/still', limitMs: HANG_MS }, new AbortController().signal);
  assert.deepEqual([first.asked, second.asked], [['/still'], []]);
});

test('a visit counts only with a certificate that an authority of Node vouches for', LIMIT, async () => {
  const { route, port, inside, asked } = await computer();
  route.start({ inside, name: NAME });
  await is(route, 'up');
  await visitWith(rootCertificates)({ address: '127.0.0.1', name: NAME, port, path: '/strange', limitMs: HANG_MS }, new AbortController().signal);
  await visitWith([PAIR.cert])({ address: '127.0.0.1', name: 'other.example.ts.net', port, path: '/other', limitMs: HANG_MS }, new AbortController().signal);
  assert.deepEqual(asked, []);
});

// --- a system in the test's hands, on a mocked clock ---

const MINUTE = 60_000;
const TAKEN = 'Available within your tailnet:\n\nhttps://my-computer.example.ts.net:47613/\n';
const PORT_TAKEN = 'sending serve config: updating config: listener already exists for port 47613\n';

type Start = { say(piece: string): void; end(): void; isEnded: boolean; isKilled: boolean; at: number; endsIn(ms: number): void };

/** `serves` is what each start does, and `visits` whether a visit arrives, by the time since the route was taken. */
function clocked(t: TestContext, { port = 47613, serves = start => start.say(TAKEN), visits = () => true }: { port?: number; serves?: (start: Start, nth: number) => void; visits?: (sinceMs: number) => boolean | Promise<boolean> } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const began = Date.now();
  const starts: Start[] = [];
  const world = { status: says() as object | undefined, serves, visits, statuses: 0, visited: [] as number[], isMissing: false, isStuck: false };
  const now = () => Date.now() - began;
  const dues: { at: number; act(): void }[] = [];
  const later = (ms: number, act: () => void) => void dues.push({ at: now() + ms, act });
  const system: System = {
    find: () => (world.isMissing ? undefined : { file: 'tailscale', args: [], typed: 'tailscale' }),
    async status() {
      world.statuses++;
      if (world.status && 'error' in world.status) return { exitCode: 1, stdout: '', stderr: String(world.status.error) };
      return world.status && { exitCode: 0, stdout: JSON.stringify(world.status), stderr: '' };
    },
    hold() {
      let hear = (_: string) => {};
      let done = () => {};
      const ended = new Promise<void>(settle => (done = settle));
      const start: Start = { say: piece => hear(piece), end: () => (start.isEnded = true, done()), isEnded: false, isKilled: false, at: now(), endsIn: ms => later(ms, start.end) };
      starts.push(start);
      const held: Held = {
        pid: Promise.resolve(undefined),
        ended,
        said(next) {
          hear = next;
          world.serves(start, starts.length);
        },
        letGo: () => void (world.isStuck || start.end()),
        kill: () => (start.isKilled = true, start.end()),
      };
      return held;
    },
    async visit({ path, limitMs }, signal) {
      world.visited.push(now());
      const isOver = new Promise<false>(done => {
        later(limitMs, () => done(false));
        signal.addEventListener('abort', () => done(false));
      });
      if (await Promise.race([world.visits(now() - starts.at(-1)!.at), isOver])) route.arrives(path);
    },
  };
  const route = openTailscale({ folder: mkdtempSync(join(work, 'm-')), port, changed() {}, system });
  opened.push(route);
  /** What waits for no timer comes to its end. */
  const settle = async () => {
    for (let turn = 0; turn < 5; turn++) await new Promise(done => setImmediate(done));
  };
  const go = async (ms: number) => {
    for (let past = 0; past < ms; past += 1000) {
      t.mock.timers.tick(1000);
      for (const { act } of dues.filter(({ at }) => at === now())) act();
      await settle();
    }
  };
  return { route, world, starts, go, settle, state: () => route.away()?.state, start: async (name = NAME) => (route.start({ inside: 1, name }), settle()) };
}

const REFUSALS: { title: string; world: { status?: object; refusal?: string }; away: Away }[] = [
  { title: 'signed out', world: { status: says({ BackendState: 'NeedsLogin' }) }, away: { state: 'signedOut' } },
  { title: 'turned off', world: { status: says({ BackendState: 'Stopped' }) }, away: { state: 'stopped' } },
  { title: 'waiting for the network\'s owner', world: { status: says({ BackendState: 'NeedsMachineAuth' }) }, away: { state: 'approval' } },
  { title: 'used by another account', world: { status: says({ BackendState: 'InUseOtherUser' }) }, away: { state: 'otherUser' } },
  { title: 'starting', world: { status: says({ BackendState: 'Starting' }) }, away: { state: 'starting' } },
  { title: 'in a state nobody knows', world: { status: says({ BackendState: 'Dreaming' }) }, away: { state: 'refused' } },
  { title: 'older than the oldest allowed', world: { status: says({ Version: '1.104.3' }) }, away: { state: 'old' } },
  { title: 'not running', world: { status: { error: "failed to connect to local tailscaled; it doesn't appear to be running" } }, away: { state: 'silent' } },
  { title: 'failing in a way nobody knows', world: { status: { error: 'someone@example.com broke it' } }, away: { state: 'refused' } },
  {
    title: 'closed to this account on Linux',
    world: { refusal: "Access denied: serve config denied\n\nUse 'sudo tailscale serve'.\nTo not require root, use 'sudo tailscale set --operator=$USER' once." },
    away: { state: 'rights', command: `sudo tailscale set --operator=${account()}` },
  },
  {
    title: 'closed to this account on a Mac',
    world: { refusal: "Access denied\n\nWrite access requires membership in the admin group.\nAn administrator can grant full CLI access to this user with 'tailscale set --operator=someone'." },
    away: { state: 'rights', command: `sudo tailscale set --operator=${account()}` },
  },
  {
    title: 'not allowed to serve yet, and the command does not wait',
    world: { refusal: '\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=n1\n' },
    away: { state: 'enable', enable: 'https://login.tailscale.com/f/serve?node=n1' },
  },
  { title: 'refusing for a reason nobody knows', world: { refusal: 'someone@example.com may not' }, away: { state: 'refused' } },
];

/** The account's name as a shell takes it. */
function account(): string {
  const { username } = userInfo();
  return /^[\w.-]+$/.test(username) ? username : `'${username}'`;
}

for (const { title, world: { status = says(), refusal }, away } of REFUSALS) {
  test(`Tailscale ${title}: the state is ${away.state}, and the person's next step goes on by itself`, async t => {
    const { route, world, starts, go, start } = clocked(t, { serves: one => (one.say(refusal!), one.end()) });
    world.status = status;
    await start();
    assert.deepEqual([route.away(), starts.length], [away, refusal === undefined ? 0 : 1]);
    world.status = says();
    world.serves = one => one.say(TAKEN);
    await go(5 * MINUTE);
    assert.deepEqual(route.away(), { state: 'up', name: NAME }, 'with no press');
  });
}

test('the page for the OK shows only once all of its address has come', async t => {
  const { route, start } = clocked(t, { serves: one => one.say('To enable, visit:\n\n  https://login.tailscale.com/f/ser') });
  await start();
  assert.deepEqual(route.away(), { state: 'starting' });
});

test('the oldest Tailscale allowed carries a route', async t => {
  const { world, start, state } = clocked(t);
  world.status = says({ Version: '1.104.4' });
  await start();
  assert.equal(state(), 'up');
});

test('with visits that always fail, a route is started twice at most in ten minutes, and is then left alone as unseen (GRIM-505 K15)', async t => {
  const { route, starts, world, go, start } = clocked(t, { visits: () => false });
  await start();
  await go(10 * MINUTE);
  assert.deepEqual([starts.length, starts[1].isEnded, route.away()], [2, false, { state: 'unseen', name: NAME }]);
  world.visits = () => true;
  await go(5 * MINUTE);
  assert.deepEqual([starts.length, route.away()], [2, { state: 'up', name: NAME }]);
});

test('a certificate that takes 60 seconds, and visits that fail for the first 10, start the route once (GRIM-505 K15)', async t => {
  let gives = (_: boolean) => {};
  const { route, world, starts, go, start, state } = clocked(t, { visits: () => new Promise(done => (gives = done)) });
  await start();
  await go(MINUTE);
  assert.deepEqual([world.visited.length, state()], [1, 'starting']);
  gives(true);
  await go(1000);
  assert.deepEqual([starts.length, state()], [1, 'up']);

  world.visits = since => since >= 10_000;
  await route.stop();
  await start();
  await go(9000);
  assert.deepEqual([starts.length, state()], [2, 'starting']);
  await go(2000);
  assert.deepEqual([starts.length, state()], [2, 'up']);
});

test("a port that Brigade's own old route holds for 6 seconds is waited for, with no press (GRIM-505 K15)", async t => {
  const { starts, go, start, state } = clocked(t, {
    serves: one => {
      if (one.at >= 6000) return one.say(TAKEN);
      one.say(PORT_TAKEN);
      one.end();
    },
  });
  await start();
  assert.equal(state(), 'starting');
  await go(10_000);
  assert.deepEqual([starts.length, state()], [3, 'up']);
});

test('a port that stays taken is tried again at a look, after 10 seconds, and every 5 minutes with none', async t => {
  const { route, starts, world, go, start, state } = clocked(t, { serves: one => (one.say(PORT_TAKEN), one.end()) });
  await start();
  await go(16_000);
  assert.deepEqual([starts.length, state()], [4, 'port']);
  await route.look();
  assert.equal(starts.length, 4, 'too soon after the last try');
  await go(9000);
  await route.look();
  assert.deepEqual([starts.length, state()], [5, 'port']);
  await go(4 * MINUTE);
  assert.equal(starts.length, 5);
  world.serves = one => one.say(TAKEN);
  await go(MINUTE);
  assert.deepEqual([starts.length, state()], [6, 'up']);
});

for (const words of ['Another client is changing the serve config; please try again.\n', 'updating config: config file is locked\n']) {
  test(`another program that changes Tailscale's routes at the same moment is waited for: ${words.trim()}`, async t => {
    const { starts, go, start, state } = clocked(t, {
      serves: (one, nth) => (nth > 1 ? one.say(TAKEN) : (one.say(words), one.end())),
    });
    await start();
    await go(5000);
    assert.deepEqual([starts.length, state()], [2, 'up']);
  });
}

test('a route that was up and fails two visits in a row is started again, later ones after 1 and 5 minutes', async t => {
  let isBroken = false;
  const { starts, world, go, start, state } = clocked(t, { visits: since => !isBroken || since < 1000 });
  await start();
  assert.equal(state(), 'up');
  await go(MINUTE);
  world.visits = (() => {
    let left = 1;
    return () => left-- <= 0;
  })();
  await go(MINUTE);
  assert.deepEqual([starts.length, state()], [1, 'up'], 'one failed visit changes nothing');

  // From here on each route works right after its start, and breaks once the first visit has come through.
  world.visits = since => !isBroken || since < 1000;
  isBroken = true;
  await go(20 * MINUTE);
  const gaps = starts.slice(1).map((one, i) => (one.at - starts[i].at) / 1000);
  assert.deepEqual(gaps.slice(0, 3), [180, 60, 300]);
});

test('a route whose command keeps ending comes back at once, then after 1 and each 5 minutes, and no look hurries it', async t => {
  const { route, starts, go, start } = clocked(t, { serves: one => (one.say(TAKEN), one.endsIn(1000)) });
  await start();
  for (let past = 0; past < 12 * MINUTE; past += 10_000) {
    await go(10_000);
    await route.look();
  }
  assert.deepEqual(starts.map(({ at }) => at / 1000), [0, 1, 61, 361, 661]);
});

test('a Tailscale that goes off and on leaves the route down for 5 minutes at most', async t => {
  const { world, starts, go, start, state } = clocked(t);
  await start();
  for (let turn = 0; turn < 6; turn++) {
    world.status = says({ BackendState: 'Stopped' });
    starts.at(-1)!.end();
    await go(40_000);
    world.status = says();
    await go(40_000);
    assert.equal(state(), 'up');
  }
  starts.at(-1)!.end();
  await go(5 * MINUTE);
  assert.equal(state(), 'up');
});

test('while Tailscale is off the route is left alone, and it is seen up again once Tailscale runs', async t => {
  const { route, world, starts, go, start, state } = clocked(t);
  await start();
  world.status = says({ BackendState: 'Stopped' });
  await route.look();
  assert.equal(state(), 'stopped');
  const { length } = world.visited;
  const before = world.statuses;
  await go(5 * MINUTE);
  assert.equal(world.statuses - before, 10, 'every 30 seconds for 5 minutes');
  await go(10 * MINUTE);
  assert.equal(world.statuses - before, 12, 'and every 5 minutes after that');
  assert.equal(world.visited.length, length);
  world.status = says();
  await go(5 * MINUTE);
  assert.deepEqual([starts.length, state()], [1, 'up']);
});

test('nothing goes up under a new name before a new yes (GRIM-505 K9)', async t => {
  const { route, world, starts, go, start } = clocked(t);
  await start();
  world.status = says({ Self: { DNSName: 'renamed.example.ts.net.', TailscaleIPs: ['127.0.0.1'] } });
  await go(60 * MINUTE);
  assert.deepEqual([route.away(), starts.length, starts[0].isEnded], [{ state: 'ask', name: 'renamed.example.ts.net' }, 1, true]);
  await start('renamed.example.ts.net');
  assert.deepEqual([route.away(), starts.length], [{ state: 'up', name: 'renamed.example.ts.net' }, 2]);
});

for (const port of [8443, 10000]) {
  // Holds incantation C186.
  test(`no route starts on ${port}, which Tailscale can open to the internet (GRIM-505 K8)`, async t => {
    const { route, starts, go, start } = clocked(t, { port });
    await start();
    await go(10 * MINUTE);
    assert.deepEqual([route.away(), starts.length], [{ state: 'funnelPort' }, 0]);
  });
}

test('a Tailscale that gives no answer, or no state for a minute, is silent', async t => {
  const { route, world, go, start, state } = clocked(t);
  world.status = undefined;
  assert.deepEqual(await route.look(), { state: 'silent' });
  world.status = says({ BackendState: 'NoState' });
  await start();
  assert.equal(state(), 'starting');
  await go(MINUTE);
  assert.equal(state(), 'silent');
  world.status = says();
  await go(MINUTE);
  assert.equal(state(), 'up');

  world.status = says({ BackendState: 'NoState' });
  await route.look();
  await route.stop();
  await go(MINUTE);
  await start();
  assert.equal(state(), 'starting', 'the minute counts from this start');
});

test('a stop while a start is under way leaves nothing up', async t => {
  const { route, world, starts, go, settle } = clocked(t);
  route.start({ inside: 1, name: NAME });
  await comes(route.stop(), 'the stop settles');
  await settle();
  const { statuses } = world;
  await go(10 * MINUTE);
  assert.deepEqual([starts.filter(one => !one.isEnded).length, route.away(), world.statuses], [0, undefined, statuses]);
});

test('a stop while a start waits for the last route to end leaves nothing up', async t => {
  const { route, world, starts, go, settle, start } = clocked(t);
  await start();
  world.isStuck = true;
  route.start({ inside: 2, name: NAME });
  await settle();
  const stopped = route.stop();
  await go(10_000);
  await comes(stopped, 'the stop settles');
  assert.deepEqual([starts.length, route.away()], [1, undefined]);
});

test('a holder that does not end is killed after 3 seconds', async t => {
  const { route, world, starts, settle, start } = clocked(t);
  await start();
  world.isStuck = true;
  const stopped = route.stop();
  t.mock.timers.tick(2999);
  await settle();
  assert.equal(starts[0].isKilled, false);
  t.mock.timers.tick(1);
  await comes(stopped, 'the stop settles');
  assert.equal(starts[0].isKilled, true);
});

test('the command is found where each system installs it, then on PATH, and is named as a person can type it', () => {
  const found = (platform: string, files: string[], PATH = '') => findTailscale({ platform, env: { PATH, ProgramFiles: 'C:\\Program Files' }, isFile: path => files.includes(path) });
  const app = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';
  assert.deepEqual(found('darwin', [app]), { file: app, args: [], typed: `"${app}"` });
  assert.deepEqual(found('darwin', [app, '/usr/local/bin/tailscale'], '/usr/local/bin'), { file: app, args: [], typed: 'tailscale' });
  assert.equal(found('linux', ['/snap/bin/tailscale'])?.file, '/snap/bin/tailscale');
  assert.equal(found('linux', ['/opt/mine/tailscale'], 'relative:/opt/mine')?.file, '/opt/mine/tailscale');
  assert.equal(found('linux', ['relative/tailscale'], 'relative'), undefined);
  assert.equal(found('win32', ['C:\\Program Files\\Tailscale\\tailscale.exe'])?.file, 'C:\\Program Files\\Tailscale\\tailscale.exe');
  assert.equal(found('win32', ['D:\\tools\\tailscale.exe'], 'C:\\none;D:\\tools')?.file, 'D:\\tools\\tailscale.exe');
});

test('with no program the state is missing and nothing is run, and the route goes up once there is one', async t => {
  const { route, world, go, start } = clocked(t);
  world.isMissing = true;
  await start();
  assert.deepEqual([route.away(), world.statuses], [{ state: 'missing' }, 0]);
  world.isMissing = false;
  await go(MINUTE);
  assert.deepEqual(route.away(), { state: 'up', name: NAME });
});
