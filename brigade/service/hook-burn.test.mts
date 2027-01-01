// Tests for the Antigravity hooks.json shape and minimal hook-burn.ts entrypoint (GRIM-578 C4).

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { DEFAULTS, ownPlace, VERSION } from './names.ts';
import { startService } from './service.ts';
import { checkout, standIn } from './stand-in.mts';
import { shortTmp, until } from './wait.mts';
import { onLines, parse, send, type Message } from './wire.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const HOOK = join(ROOT, 'brigade', 'service', 'hook-burn.ts');

const runHook = (env: NodeJS.ProcessEnv, stdin: string) =>
  new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = execFile(process.execPath, [HOOK], { env, timeout: 60_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${err.message}\n${stderr}`));
      else resolve({ stdout, stderr });
    });
    child.stdin?.end(stdin);
  });

test('C4: hooks.json uses wrapper for PostToolUse and flat lists for SessionStart and Stop', () => {
  const parsed = JSON.parse(readFileSync(join(ROOT, 'hooks.json'), 'utf8'));
  const grimoire = parsed.grimoire;
  assert.ok(grimoire && typeof grimoire === 'object');
  assert.equal('PostInvocation' in grimoire, false, 'PostInvocation must not be registered');

  assert.equal(Array.isArray(grimoire.PostToolUse), true);
  assert.equal(grimoire.PostToolUse.length, 1);
  assert.equal(typeof grimoire.PostToolUse[0].matcher, 'string');
  assert.equal(Array.isArray(grimoire.PostToolUse[0].hooks), true);

  for (const event of ['SessionStart', 'Stop']) {
    const handlers = grimoire[event];
    assert.equal(Array.isArray(handlers), true, `${event} must be a flat array`);
    assert.equal(handlers.length, 1);
    assert.equal('hooks' in handlers[0], false, `${event} handler must not use a hooks wrapper`);
    assert.equal('matcher' in handlers[0], false, `${event} handler must not carry a matcher`);
    assert.deepEqual(handlers[0], {
      type: 'command',
      command: 'node ./brigade/service/hook-burn.ts',
      timeout: 2,
    });
  }
});

test('C4: hook-burn.ts exits with {} when GRIMOIRE_BRIGADE_MEMBER is unset', async () => {
  const env = { ...process.env };
  delete env.GRIMOIRE_BRIGADE_MEMBER;
  const { stdout } = await runHook(env, JSON.stringify({ transcriptPath: '/tmp/ignored.jsonl' }));
  assert.equal(stdout.trim(), '{}');
});

/** A service of the test's own, on the place that a hook with this home folder finds. Each line it gets is kept, and `answers` says what it answers. */
async function listenAt(t: TestContext, home: string, answers: (brigade: unknown) => Message | undefined) {
  const place = ownPlace(ROOT, home);
  mkdirSync(place.folder, { recursive: true });
  const received: (Message | undefined)[] = [];
  const sockets = new Set<net.Socket>();
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    onLines(socket, line => {
      const message = parse(line);
      received.push(message);
      const answer = answers(message?.brigade);
      if (answer) send(socket, answer);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(place.address, resolve);
  });
  t.after(() => new Promise(resolve => (server.close(resolve), sockets.forEach(socket => socket.destroy()))));
  return received;
}
const asService = (brigade: unknown) => ({ hello: { brigade: 'welcome', version: VERSION, hosts: ['codex'] }, chat_seen: { brigade: 'ok' } })[brigade as string];
/** A home folder, and the environment of a hook in a chat that is no member's. */
function ownHome(t: TestContext) {
  const home = realpathSync.native(mkdtempSync(join(shortTmp(), 'gj-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete (env as NodeJS.ProcessEnv).GRIMOIRE_BRIGADE_MEMBER;
  return { home, env };
}

/** Gives the hook 50 seconds in place of its half: these runs are about what it says, on a machine however busy. */
const patient = (env: NodeJS.ProcessEnv) => ({ ...env, NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`import { linger } from ${JSON.stringify(new URL('./wait.mts', import.meta.url).href)};\nlinger();`)}` });

const CHAT = '11111111-1111-4111-8111-111111111111';
const FOLDER = 'c:\\code\\storefront';
const SAID = { hookEventName: 'SessionStart', conversationId: CHAT, rootConversationId: CHAT, cwd: 'c:\\code', workspacePaths: [FOLDER, 'c:\\code\\recipes'], transcriptPath: '/tmp/t.jsonl', model: 'a-model', lastUserInput: '\n  Fix the slow search  \r\nIt takes 9 seconds.' };

// Holds brigade-service C204.
test('GRIM-863: in a chat that is no member\'s the hook tells its id, its folder and one line, and nothing of a helper agent', async t => {
  const { home, env } = ownHome(t);
  const received = await listenAt(t, home, asService);
  const told = async (input: object) => {
    received.length = 0;
    assert.equal((await runHook(patient(env), JSON.stringify(input))).stdout.trim(), '{}');
    return received;
  };
  assert.deepEqual(await told(SAID), [{ brigade: 'hello', version: VERSION }, { brigade: 'chat_seen', conversation: CHAT, folder: FOLDER, line: 'Fix the slow search', transcript: '/tmp/t.jsonl' }]);
  assert.deepEqual((await told({ conversationId: CHAT, cwd: FOLDER }))[1], { brigade: 'chat_seen', conversation: CHAT, folder: FOLDER });
  assert.deepEqual((await told({ conversationId: CHAT, lastUserInput: '[brigade] a wake note\nmore' }))[1], { brigade: 'chat_seen', conversation: CHAT });
  assert.equal((await told({ ...SAID, lastUserInput: 'y'.repeat(299) + '\u{1F600} and more' }))[1]!.line, 'y'.repeat(299), 'at most 300, and no half of a character');
  for (const nothing of [{ ...SAID, rootConversationId: '22222222-2222-4222-8222-222222222222' }, { ...SAID, conversationId: undefined }, { ...SAID, conversationId: 7 }, null]) assert.deepEqual(await told(nothing as object), []);
});

// Holds brigade-service C205.
test('GRIM-863: with no service, an older one or one that hangs, the hook prints {} and ends well, and starts none', async t => {
  const { home, env } = ownHome(t);
  // runHook fails on any exit code but 0.
  assert.equal((await runHook(env, JSON.stringify(SAID))).stdout.trim(), '{}');
  assert.deepEqual(readdirSync(home), [], 'no service has made its folder');
  // An older one answers the second line with nothing.
  let isOld = true;
  await listenAt(t, home, brigade => (isOld && brigade === 'hello' ? asService('hello') : undefined));
  assert.equal((await runHook(env, JSON.stringify(SAID))).stdout.trim(), '{}');
  isOld = false;
  assert.equal((await runHook(env, JSON.stringify(SAID))).stdout.trim(), '{}');
});

test('C4: hook-burn.ts fails open with {} on missing transcriptPath or when no service listens', async t => {
  const home = realpathSync.native(mkdtempSync(join(shortTmp(), 'gh-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, GRIMOIRE_BRIGADE_MEMBER: 'm-123', HOME: home, USERPROFILE: home };

  const empty = await runHook(env, JSON.stringify({}));
  assert.equal(empty.stdout.trim(), '{}');

  const malformed = await runHook(env, '{not-json');
  assert.equal(malformed.stdout.trim(), '{}');

  const noService = await runHook(env, JSON.stringify({ transcriptPath: '/tmp/missing.jsonl' }));
  assert.equal(noService.stdout.trim(), '{}');
});

test('C4: hook-burn.ts performs hello -> burn_path -> ok handshake and exits with {}', async t => {
  const home = realpathSync.native(mkdtempSync(join(shortTmp(), 'gi-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const place = ownPlace(ROOT, home);
  mkdirSync(place.folder, { recursive: true });
  const received: any[] = [];

  const server = net.createServer(socket => {
    socket.on('error', () => {});
    onLines(socket, line => {
      const msg = parse(line);
      received.push(msg);
      if (msg?.brigade === 'hello') send(socket, { brigade: 'welcome', version: VERSION, hosts: ['codex'] });
      else if (msg?.brigade === 'burn_path') send(socket, { brigade: 'ok' });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(place.address, resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));

  const env = { ...process.env, GRIMOIRE_BRIGADE_MEMBER: 'member-abc', HOME: home, USERPROFILE: home };
  const payload = {
    conversationId: 'conv-child',
    rootConversationId: 'conv-root',
    transcriptPath: '/tmp/subagent-transcript.jsonl',
  };
  const { stdout } = await runHook(env, JSON.stringify(payload));
  assert.equal(stdout.trim(), '{}');
  assert.equal(received.length, 2);
  assert.equal(received[0].brigade, 'hello');
  assert.equal(received[0].member, 'member-abc');
  assert.deepEqual(received[1], {
    brigade: 'burn_path',
    conversationId: 'conv-child',
    rootConversationId: 'conv-root',
    transcriptPath: '/tmp/subagent-transcript.jsonl',
  });
});

test('C4: real service.ts handles burn_path frame and replies ok', async t => {
  const dir = realpathSync.native(mkdtempSync(join(shortTmp(), 'gs-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const place = ownPlace(ROOT, dir);
  mkdirSync(place.folder, { recursive: true });
  const fake = standIn();
  const service = await startService({
    place,
    version: VERSION,
    settings: DEFAULTS,
    harnesses: new Map([['fake', fake]]),
  });
  assert.ok(service);
  t.after(() => service.close());

  const repoDir = checkout(join(dir, 'repo'));
  const hook = net.connect(place.address);
  t.after(() => hook.destroy());
  const hookReplies: Message[] = [];
  onLines(hook, line => {
    const msg = parse(line);
    if (msg) hookReplies.push(msg);
  });
  send(hook, { brigade: 'hello', version: VERSION, folder: repoDir, member: 'unknown-member' });
  await until(() => hookReplies.some(m => m.brigade === 'welcome'), 'hook welcome');
  send(hook, { brigade: 'burn_path', conversationId: 'conv-1', transcriptPath: join(dir, 'hook-transcript.jsonl') });
  await until(() => hookReplies.some(m => m.brigade === 'ok'), 'service acks burn_path with ok');
});
