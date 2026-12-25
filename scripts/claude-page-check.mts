#!/usr/bin/env node
// Checks what grimoire's pages in Claude Desktop's chat rest on, against the Claude Code on this machine.
//
//   node scripts/claude-page-check.mts
//
// Anthropic documents neither the id on a page's call nor who is asked about it, so an update can change both
// (GRIM-719). This script starts a real `claude` with this checkout and a throwaway probe plugin, plays the app's part,
// and holds each fact below. Run it after an update of Claude Code, and after a change to how the mod or the service
// treats a page's call.
//
// It asks no real model: a stand-in on 127.0.0.1 answers (lib/fake-model.mts), so it costs nothing and needs no sign-in.
// It reads none of the person's settings, and the Brigade service it starts has a home folder of its own, so the
// running one is not touched. Where there is no `claude` it says "skipped". With no install of Brigade's runtime
// packages to read, the service installs its own from npm.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import net from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { serviceFolder } from '../brigade/dispatch.ts';
import { ownPlace } from '../brigade/service/names.ts';
import { connect } from '../brigade/service/stand-in.mts';
import { shortTmp, until } from '../brigade/service/wait.mts';
import { startSession, type Mode, type Session } from './lib/claude-session.mts';
import { startFakeModel, type FakeModel } from './lib/fake-model.mts';
import { callsOf, MOD_COMMAND, PROBE, release, writeProbe } from './lib/page-probe.mts';

const PAGE_MARK = /^toolu_mcp_call_/;
const MOD_MARK = /^toolu_plugin_/;
/** How long pages keep calling while a message waits for the lead. The mod holds a call for its queue, so it has the message within milliseconds. */
const CALLS_WHILE_WAITING = 20;
const CALL_GAP_MS = 100;

const root = join(import.meta.dirname, '..');

if (process.argv.length > 2) {
  console.error('Refused: claude-page-check takes no arguments.\nNEXT: Run node scripts/claude-page-check.mts.');
  process.exit(2);
}

const version = spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
if (version.error || version.status !== 0) {
  console.log(`skipped: no Claude Code answers on this machine (${version.error?.message ?? `exit ${version.status}`})`);
  process.exit(0);
}

/** Brigade's runtime packages, from the environment or the installed plugin's own folder. Undefined makes the service install them. */
function packagesFolder(): string | undefined {
  if (process.env.GRIMOIRE_DEPS_DIR) return process.env.GRIMOIRE_DEPS_DIR;
  const lock = createHash('sha256').update(readFileSync(join(root, 'brigade', 'deps', 'deps-package-lock.json'))).digest('hex');
  const folder = join(serviceFolder(homedir(), process.platform === 'win32' ? '\\' : '/'), 'deps', lock.slice(0, 16));
  return existsSync(join(folder, 'node_modules')) ? folder : undefined;
}

type Bench = { session: Session; model: FakeModel; probe: string; address: string };
type Step = { fact: string; run(bench: Bench): Promise<void> };

/** Presses on the page in a mode, and gives what the page, the person and the server saw. */
async function press({ session, probe }: Bench, mode: Mode) {
  await session.setMode(mode);
  const before = callsOf(probe).length;
  const answer = await session.callAsPage(`${PROBE}press`, { by: 'page' });
  return { answer, asked: answer.questions.length, reached: callsOf(probe).slice(before) };
}

const steps: Step[] = [
  {
    fact: "a page's call reaches the server with the page's own mark, after one question to the person, in the default and accept-edits modes",
    async run(bench) {
      for (const mode of ['default', 'acceptEdits'] as const) {
        const { answer, asked, reached } = await press(bench, mode);
        assert.equal(answer.error, undefined, mode);
        assert.equal(asked, 1, `${mode}: questions`);
        assert.equal(reached.length, 1, `${mode}: calls`);
        assert.match(String(reached[0]!.mark), PAGE_MARK, mode);
        assert.equal(answer.questions[0]!.id, reached[0]!.mark, `${mode}: the question names the call`);
      }
    },
  },
  {
    fact: "with grimoire's mod loaded, an answer to a page keeps its text",
    async run(bench) {
      const { answer } = await press(bench, 'default');
      assert.equal(answer.text, 'answer of press');
    },
  },
  {
    fact: "auto mode puts no question to the person about a page's call",
    async run(bench) {
      assert.equal((await press(bench, 'auto')).asked, 0);
    },
  },
  {
    fact: "plan mode and don't-ask mode refuse a page's press, and it never reaches the server",
    async run(bench) {
      for (const mode of ['plan', 'dontAsk'] as const) {
        const { answer, asked, reached } = await press(bench, mode);
        assert.equal(typeof answer.error, 'string', mode);
        assert.deepEqual([asked, reached.length], [0, 0], mode);
      }
    },
  },
  {
    fact: "bypass mode lets a page's press through with no question",
    async run(bench) {
      const { asked, reached } = await press(bench, 'bypassPermissions');
      assert.deepEqual([asked, reached.length], [0, 1]);
    },
  },
  {
    fact: "the chat's model is not offered a tool for the page alone, and a call by its name never reaches the server",
    async run({ session, model, probe }) {
      await session.setMode('bypassPermissions');
      const before = callsOf(probe).length;
      model.replies.push({ tool: `${PROBE}press`, input: { by: 'model' } }, { tool: `${PROBE}open`, input: { by: 'model' } });
      const from = model.asked.length;
      await session.say('Press it.');
      const offered = model.asked[from]!.tools!.map(tool => tool.name);
      assert.ok(offered.includes(`${PROBE}open`), 'the model is offered the tool that opens the page');
      assert.ok(!offered.includes(`${PROBE}press`), 'the model is not offered the press');
      const reached = callsOf(probe).slice(before);
      assert.deepEqual(reached.map(call => call.tool), ['open']);
      assert.match(String(reached[0]!.mark), /^toolu_/);
      assert.doesNotMatch(String(reached[0]!.mark), PAGE_MARK);
      assert.doesNotMatch(String(reached[0]!.mark), MOD_MARK);
      assert.match(JSON.stringify(model.asked[from + 1]!.messages.at(-1)), /No such tool available/);
    },
  },
  {
    fact: "a mod's call carries a mark of its own",
    async run({ session, probe }) {
      const before = callsOf(probe).length;
      await session.say(`/${MOD_COMMAND}`);
      const reached = callsOf(probe).slice(before);
      assert.deepEqual(reached.map(call => call.by), ['mod']);
      assert.match(String(reached[0]!.mark), MOD_MARK);
    },
  },
  {
    fact: "a message that waits for the lead is not lost to a page's call: the model's next call brings it (GRIM-723)",
    async run({ session, model, probe, address }) {
      await session.setMode('bypassPermissions');
      const lead = 'page-check-lead';
      model.replies.push({ tool: 'mcp__plugin_grimoire_brigade__join_as_lead', input: { name: lead } });
      await session.say('Lead.');

      const words = 'the words that wait';
      model.replies.push({ tool: `${PROBE}hold`, input: { by: 'model' } });
      const turn = session.say('Hold.');
      await until(() => callsOf(probe).some(call => call.tool === 'hold'), 'the turn holds');
      const other = await connect({ address });
      const pages: string[] = [];
      try {
        assert.match(await other.call('send', { member: lead, message: words }), /^(?!Refused)/);
        for (let i = 0; i < CALLS_WHILE_WAITING; i++) {
          pages.push(JSON.stringify(await session.callAsPage(`${PROBE}press`, { by: 'page' })));
          await new Promise(resolve => setTimeout(resolve, CALL_GAP_MS));
        }
      } finally {
        release(probe);
        await turn;
        other.close();
      }
      assert.ok(!pages.some(page => page.includes(words)), 'no page got the message');
      assert.ok(JSON.stringify(model.asked.at(-1)!.messages).includes(words), 'the model got it with its next result');
    },
  },
];

const scratch = realpathSync.native(mkdtempSync(join(shortTmp(), 'gpc-')));
const home = join(scratch, 'home');
const work = join(scratch, 'work');
const probe = join(scratch, 'probe');
const place = ownPlace(root, home);
mkdirSync(place.folder, { recursive: true });
mkdirSync(work);
writeProbe(probe);

const model = await startFakeModel(request => request.tools?.some(tool => tool.name.startsWith(PROBE)) === true);
const packages = packagesFolder();
const env: NodeJS.ProcessEnv = {
  // Nothing of a session around this one, nor its sign-in.
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC_|CLAUDE|GRIMOIRE_|GH_|NODE_OPTIONS$)/i.test(name))),
  HOME: home,
  USERPROFILE: home,
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
  ANTHROPIC_BASE_URL: model.url,
  ANTHROPIC_API_KEY: 'none',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1',
  // Every tool is in the request itself, so a step can read what the model is offered.
  ENABLE_TOOL_SEARCH: 'false',
  ...(packages ? { GRIMOIRE_DEPS_DIR: packages } : {}),
  // As root, which a container's user is, Claude Code offers bypass mode only in a sandbox. Nothing here runs a model's words.
  ...(process.getuid?.() === 0 ? { IS_SANDBOX: '1' } : {}),
};

// Started here and not by the session, so that it ends with this script.
const service = spawn(process.execPath, [join(root, 'brigade', 'service', 'main.ts'), 'service', place.folder, place.address], { cwd: place.folder, env, stdio: 'ignore', windowsHide: true });
const answers = () =>
  new Promise<boolean>(resolve => {
    const socket = net.connect(place.address, () => resolve(true)).on('error', () => resolve(false));
    socket.on('connect', () => socket.destroy());
  });

let failed = 0;
let session: Session | undefined;
try {
  await until(async () => service.exitCode !== null || answers(), 'the Brigade service answers');
  if (service.exitCode !== null) throw new Error(`the Brigade service ended with exit ${service.exitCode}`);
  session = await startSession({ plugins: [probe, root], cwd: work, env });
  for (const { fact, run } of steps) {
    try {
      await run({ session, model, probe, address: place.address });
      console.log(`ok    ${fact}`);
    } catch (problem) {
      failed++;
      console.log(`FAIL  ${fact}\n      ${(problem as Error).message.replace(/\n/g, '\n      ')}`);
    }
  }
} finally {
  await session?.close();
  const ended = new Promise<void>(resolve => (service.exitCode === null ? service.once('exit', () => resolve()) : resolve()));
  service.kill();
  await ended;
  model.close();
  rmSync(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
console.log(`${steps.length - failed} of ${steps.length} facts hold on Claude Code ${version.stdout.trim().split(/\s/)[0]}, ${process.platform}`);
process.exit(failed === 0 ? 0 : 1);
