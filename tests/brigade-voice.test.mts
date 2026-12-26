// The voice server's tests lie beside its code (docs/spec/incantation/03-modules.md). The
// check runs the files in tests/, so this one brings them in. They are not among the service's,
// because they stop the clock of the whole process. The test below needs a file of this folder,
// which nothing in brigade/ may import.
import '../brigade/voice/server.test.mts';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { readMic, stopMic, writeMicCommand } from '../brigade/service/mic.ts';
import { bodies, connection, relay } from '../brigade/voice/stand-in.mts';
import { heldRig, texts, until } from './incantation-listen-fixture.mts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';

test('the skill\'s own listener, with a made-up mic, hears, speaks and ends through the server', async () => {
  mock.timers.reset();
  const rig = heldRig({ engineOptions: { text: texts('rename the file', 'stop') } });
  // As over a real pipe, an ask never comes in the same turn of the loop as the answer before it.
  const stdin = new Transform({ transform: (chunk, _, done) => setImmediate(done, null, chunk) });
  stdin.pipe(rig.pipe.input);
  const program = Object.assign(new EventEmitter(), { stdin, stdout: rig.pipe.output, kill() {} });
  const app = await connection({ listen: () => program });
  const started = rig.start();
  try {
    await app.model(A).open();
    const page = await app.page(A);
    await page.start();
    const relayed = relay(page);
    const { done } = await started!;
    await until(() => relayed.lines.length === 1, 'the ready line');
    assert.match(bodies(relayed)[0], /^ready \d+ voice everly · name Wisp$/);
    rig.turn();
    await until(() => relayed.lines.length === 2, 'the heard line');
    assert.equal(bodies(relayed)[1], 'Heard: "rename the file" · plays 0');
    const said = app.model(A).say('Renaming it.', relayed.lines[1].id, { goOn: true });
    await until(() => rig.player.plays.length === 1, 'the line to play');
    rig.player.plays[0].end();
    assert.equal(await said, 'go on');
    rig.turn();
    await until(() => rig.player.plays.length === 2, 'the goodbye to play');
    const goodbye = rig.engine.synthesized.at(-1);
    assert.ok(typeof goodbye === 'string' && goodbye !== '' && !rig.engine.synthesized.slice(0, -1).includes(goodbye), 'a goodbye of its own is spoken');
    rig.player.plays[1].end();
    assert.equal(await done, 'stopped');
    await until(() => relayed.ended, 'the end at the page');
    assert.match(bodies(relayed)[2], /^Heard(?: \(after reply\))?: "stop" · plays 1 · voice ended: the owner said so$/);
  } finally {
    app.close();
    rig.cleanup();
  }
});

// Holds incantation C4.
test('the Brigade panel mutes and stops the skill\'s own listener, the voice page shows it, and the chat gets its last line, with nothing said aloud', async () => {
  mock.timers.reset();
  const rig = heldRig();
  const program = Object.assign(new EventEmitter(), { stdin: rig.pipe.input, stdout: rig.pipe.output, kill() {} });
  let started: ReturnType<typeof rig.start> | undefined;
  const listen = () => {
    started = rig.start();
    return program;
  };
  const app = await connection({ listen, readMic: () => readMic(rig.home) });
  try {
    await app.model(A).open();
    const page = await app.page(A);
    await page.start();
    const relayed = relay(page);
    const { done } = await started!;
    await until(() => relayed.lines.length === 1, 'the ready line');
    for (const [word, isMuted] of [['mute', true], ['unmute', false]] satisfies [string, boolean][]) {
      assert.deepEqual(writeMicCommand(word, rig.home), { written: word });
      await until(() => (readMic(rig.home)?.word === 'muted') === isMuted, word);
      const { mic } = await page.view();
      assert.deepEqual([mic.word === 'muted', mic.voice, mic.digits.length], [isMuted, 'on', 24]);
    }
    assert.deepEqual(await stopMic(rig.home), { stopped: true });
    assert.equal(rig.recorder.exited, true, 'the mic is closed when the answer comes');
    assert.equal(readMic(rig.home), null);
    assert.equal(await done, 'stopped');
    await until(() => relayed.ended, 'the end at the page');
    assert.match(bodies(relayed).at(-1)!, /voice ended: Stop was pressed$/);
    assert.deepEqual(rig.engine.synthesized, []);
    assert.match((await stopMic(rig.home) as { refused: string }).refused, /did not answer/);
  } finally {
    app.close();
    rig.cleanup();
  }
});

// Rule 6c compares each registration as text, so this is what says that the text starts the server.
const root = fileURLToPath(new URL('..', import.meta.url));
const REGISTERED = {
  Antigravity: { file: 'mcp_config.json', time: 'timeoutSeconds', cwdOf: () => tmpdir(), more: {}, client: { capabilities: { extensions: { 'com.google.antigravity/ui': {} } }, clientInfo: { name: 'antigravity', version: '2' } } },
  Codex: { file: '.codex-plugin/mcp.json', time: 'tool_timeout_sec', cwdOf: (cwd: string) => join(root, cwd), more: { env_vars: ['GRIMOIRE_BRIGADE_MEMBER'] }, client: { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'codex-mcp-client', version: '0.173.0' } } },
};
for (const [app, { file, time, cwdOf, more, client }] of Object.entries(REGISTERED)) {
  test(`claims 4 and 18: the line that registers the server with ${app} starts it, and a member of a brigade gets nothing from it`, () => {
    const { command, args, [time]: seconds, cwd, ...rest } = JSON.parse(readFileSync(join(root, file), 'utf8')).mcpServers.incantation;
    assert.ok(seconds > 280, 'the app gives a call longer than the longest say takes');
    assert.deepEqual(rest, more);
    const asks = [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', ...client } }, { id: 2, method: 'tools/list' }];
    const { GRIMOIRE_BRIGADE_MEMBER: _, ...env } = process.env;
    const toolsWith = (added: NodeJS.ProcessEnv|undefined) => {
      const run = spawnSync(command === 'node' ? process.execPath : command, args.map((arg: string) => arg.replace('${PLUGIN_ROOT}', root)), {
        cwd: cwdOf(cwd), env: { ...env, ...added }, encoding: 'utf8', timeout: 90_000,
        input: asks.map(ask => `${JSON.stringify({ jsonrpc: '2.0', ...ask })}\n`).join(''),
      });
      return JSON.parse(run.stdout.trim().split('\n').at(-1)!).result.tools.map(({ name }: { name: string }) => name);
    };
    assert.deepEqual(toolsWith({}).slice(0, 3), ['open_voice', 'say', 'voice_control']);
    assert.deepEqual(toolsWith({ GRIMOIRE_BRIGADE_MEMBER: 'm' }), []);
  });
}
