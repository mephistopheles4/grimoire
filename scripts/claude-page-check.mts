#!/usr/bin/env node
// Checks what grimoire's pages in Claude Desktop's chat rest on, against the Claude Code on this machine.
//
//   node scripts/claude-page-check.mts
//
// Who is asked about a page's call is described only in the types of Anthropic's Agent SDK (`check_permissions` of
// `mcp_call`), and the id on it nowhere, so an update can change both (GRIM-719). This script starts a real `claude`
// with this checkout and a throwaway probe plugin, plays the app's part, and holds each fact below. Run it after an
// update of Claude Code, and after a change to how the mod or the service treats a page's call.
//
// It asks no real model: a stand-in on 127.0.0.1 answers (lib/fake-model.mts), so it costs nothing and needs no sign-in.
// It reads none of the person's settings, and the Brigade service it starts has a home folder of its own, so the
// running one is not touched. Where there is no `claude` it says "skipped". When Brigade's runtime packages are not
// installed on this machine, the service downloads them from npm into the scratch folder. A run that is
// killed leaves that folder, gpc-*, in the temporary one.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { ownPlace } from '../brigade/service/names.ts';
import { connect } from '../brigade/service/stand-in.mts';
import { shortTmp, until } from '../brigade/service/wait.mts';
import { brigadePackages } from './lib/brigade-packages.mts';
import { startSession, type Mode, type Session } from './lib/claude-session.mts';
import { startFakeModel, type FakeModel } from './lib/fake-model.mts';
import { callsOf, MOD_COMMAND, PROBE_PREFIX, release, writeProbe } from './lib/page-probe.mts';

const PAGE_MARK = /^toolu_mcp_call_/;
const MOD_MARK = /^toolu_plugin_/;
/**
 * Pages call this many times, this far apart, while a message waits for the lead: about 2 s. Nothing outside the mod
 * shows when it has the message. It keeps a `status` call open on the lead's queue (brigade/lead-relay.ts), so that takes milliseconds.
 */
const CALLS_WHILE_WAITING = 20;
const CALL_GAP_MS = 100;

const root = join(import.meta.dirname, '..');

if (process.argv.length > 2) {
  console.error('Refused: claude-page-check takes no arguments.\nNEXT: Run node scripts/claude-page-check.mts.');
  process.exit(2);
}

const version = spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
if (version.error || version.status !== 0) {
  console.log(`skipped: no Claude Code answers on this machine${process.platform === 'win32' ? ' as claude.exe' : ''} (${version.error?.message ?? `exit ${version.status}`})`);
  process.exit(0);
}

type Bench = { session: Session; model: FakeModel; probe: string; address: string };
type Step = { fact: string; run(bench: Bench): Promise<void> };

/** Presses on the page in a mode, and gives what the page, the person and the server saw. */
async function press({ session, probe }: Bench, mode: Mode) {
  await session.setMode(mode);
  const before = callsOf(probe).length;
  const answer = await session.callAsPage(`${PROBE_PREFIX}press`, { by: 'page' });
  return { answer, questions: answer.questions.length, reached: callsOf(probe).slice(before) };
}

const steps: Step[] = [
  {
    fact: "a page's call reaches the server with the page's own mark, after one question to the person, in the default and accept-edits modes",
    async run(bench) {
      for (const mode of ['default', 'acceptEdits'] as const) {
        const { answer, questions, reached } = await press(bench, mode);
        assert.equal(answer.error, undefined, mode);
        assert.equal(questions, 1, `${mode}: questions`);
        assert.equal(reached.length, 1, `${mode}: calls`);
        assert.match(String(reached[0]!.mark), PAGE_MARK, mode);
        assert.equal(answer.questions[0]!.id, reached[0]!.mark, `${mode}: the question names the call`);
      }
    },
  },
  {
    fact: 'an answer to a page keeps its text',
    async run(bench) {
      const { answer } = await press(bench, 'default');
      assert.equal(answer.text, 'answer of press');
    },
  },
  {
    // In the real app auto lets such a press through after Claude's own check of it, which the stand-in model can't make.
    fact: "plan and don't-ask mode, and auto mode where Claude can't check the call, refuse a page's press that nothing allowed: no question, and it never reaches the server",
    async run(bench) {
      for (const mode of ['auto', 'plan', 'dontAsk'] as const) {
        const { answer, questions, reached } = await press(bench, mode);
        assert.equal(typeof answer.error, 'string', mode);
        assert.deepEqual([questions, reached.length], [0, 0], mode);
      }
    },
  },
  {
    fact: "bypass mode lets a page's press through with no question",
    async run(bench) {
      const { questions, reached } = await press(bench, 'bypassPermissions');
      assert.deepEqual([questions, reached.length], [0, 1]);
    },
  },
  {
    fact: "the chat's model is not offered a tool for the page alone, and a call by its name never reaches the server",
    async run({ session, model, probe }) {
      await session.setMode('bypassPermissions');
      const before = callsOf(probe).length;
      model.replies.push({ tool: `${PROBE_PREFIX}press`, input: { by: 'model' } }, { tool: `${PROBE_PREFIX}open`, input: { by: 'model' } });
      const from = model.requests.length;
      await session.say('Press it.');
      const offered = model.requests[from]!.tools!.map(tool => tool.name);
      assert.ok(offered.includes(`${PROBE_PREFIX}open`), 'the model is offered the tool that opens the page');
      assert.ok(!offered.includes(`${PROBE_PREFIX}press`), 'the model is not offered the press');
      const reached = callsOf(probe).slice(before);
      assert.deepEqual(reached.map(call => call.tool), ['open']);
      assert.equal(reached[0]!.mark, model.toolIds.at(-1), "the call's mark is the id that the model gave it");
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
      model.replies.push({ tool: `${PROBE_PREFIX}hold`, input: { by: 'model' } });
      const from = model.requests.length;
      const turn = session.say('Hold.');
      // Awaited below. Without this, a program that ends meanwhile would end this script before it cleans up.
      turn.catch(() => {});
      await until(() => callsOf(probe).some(call => call.tool === 'hold'), 'the turn holds');
      const other = await connect({ address });
      const pages: string[] = [];
      try {
        assert.match(await other.call('send', { member: lead, message: words }), /^(?!Refused)/);
        for (let i = 0; i < CALLS_WHILE_WAITING; i++) {
          pages.push(JSON.stringify(await session.callAsPage(`${PROBE_PREFIX}press`, { by: 'page' })));
          await new Promise(resolve => setTimeout(resolve, CALL_GAP_MS));
        }
      } finally {
        release(probe);
        await turn;
        other.close();
      }
      assert.ok(!pages.some(page => page.includes(words)), 'no page got the message');
      assert.ok(JSON.stringify(model.requests[from + 1]!.messages).includes(words), 'the model got it with its next result');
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

const model = await startFakeModel(request => request.tools?.some(tool => tool.name.startsWith(PROBE_PREFIX)) === true);
const packages = brigadePackages();
const env: NodeJS.ProcessEnv = {
  // Nothing of a session around this one, nor its sign-in.
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC_|CLAUDE|GRIMOIRE_|GH_|NODE_OPTIONS$)/i.test(name))),
  HOME: home,
  USERPROFILE: home,
  // Claude Code leaves a folder in the temporary one.
  TEMP: scratch,
  TMP: scratch,
  TMPDIR: scratch,
  // The stand-ins are on this machine, so a proxy must not get their requests.
  NO_PROXY: '127.0.0.1',
  no_proxy: '127.0.0.1',
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
  ANTHROPIC_BASE_URL: model.url,
  ANTHROPIC_API_KEY: 'none',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1',
  // Every tool is in the request itself, so a step can read what the model is offered. What tool search would list is not covered.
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
