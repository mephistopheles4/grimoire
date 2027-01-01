// The proof of S7 (GRIM-877): what a process that a mod starts outlives, and what the owner's rules say of it. Opens no mic.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { startFakeModel } from '../lib/fake-model.mts';
import { writeProbe, PROBE_PREFIX } from '../lib/page-probe.mts';

const here = import.meta.dirname;
const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 's7-')));
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));
async function until<T>(look: () => T, what: string, ms = 30_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const seen = look(); if (seen) return seen as NonNullable<T>; }
  throw new Error(`never: ${what}`);
}
const isAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const linesOf = (file: string): any[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
const model = await startFakeModel(request => request.tools?.some(tool => tool.name.startsWith(PROBE_PREFIX)) === true);
const say = (what: string, value: unknown) => console.log(`${what}: ${JSON.stringify(value)}`);
const START = `node "${join(here, 'skills/incantation/scripts/listen.mjs')}" start`;

let count = 0;
async function chat(settings: object = {}) {
  const home = join(scratch, `chat-${++count}`);
  const [probe, work, seenAt] = ['probe', 'work', 'seen'].map(name => join(home, name)) as [string, string, string];
  for (const one of [work, seenAt]) mkdirSync(one, { recursive: true });
  writeProbe(probe);
  const askAt = join(home, 'ask.json');
  const out = join(home, 'out.jsonl');
  const beat = join(home, 'beat.jsonl');
  const register = join(probe, 'hooks', 'register.ts');
  writeFileSync(register, `const ASK = ${JSON.stringify(askAt)}
const SEEN = ${JSON.stringify(seenAt)}
export const register = on => {
  on('session.end', async ($, e, next) => { await $.fs.write(SEEN + '/1.json', JSON.stringify([{ at: 'session.end', reason: e.reason }])); return next(e) })
  on('session.start', async ($, e, next) => {
    const load = await $.clock.now()
    const all = []
    const note = async one => { all.push(one); await $.fs.write(SEEN + '/' + load + '.json', JSON.stringify(all)) }
    await note({ at: 'load' })
    let last = ''
    $.clock.every(100, async () => {
      const text = await $.fs.read(ASK).then(String, () => '')
      if (text === '' || text === last) return
      last = text
      const ask = JSON.parse(text)
      if (ask.load !== undefined && ask.load >= load) return
      try {
        if (ask.do === 'start') await note({ n: ask.n, r: await $.process.run(ask.argv, { env: await $.process.hookEnv() }) })
        if (ask.do === 'check') await note({ n: ask.n, r: await $.tool.check({ tool: ask.tool, input: { command: ask.command } }) })
        if (ask.do === 'call') await note({ n: ask.n, r: await $.tool.call({ tool: ask.tool, command: ask.command }) })
        if (ask.do === 'hold') { void (async () => { for await (const piece of $.process.spawn({ argv: ask.argv })) void piece })().catch(() => undefined); await note({ n: ask.n }) }
      } catch (error) { await note({ n: ask.n, error: String(error?.message ?? error) }) }
    })
    return next(e)
  })
}
`);
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC_|CLAUDE|GRIMOIRE_|GH_|GITHUB_TOKEN|NODE_OPTIONS$)/i.test(name))),
    HOME: home, USERPROFILE: home, TEMP: scratch, TMP: scratch, TMPDIR: scratch, NO_PROXY: '127.0.0.1', CLAUDE_CONFIG_DIR: join(home, '.claude'), ANTHROPIC_BASE_URL: model.url, ANTHROPIC_API_KEY: 'none',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', ENABLE_TOOL_SEARCH: 'false', ...(process.getuid?.() === 0 ? { IS_SANDBOX: '1' } : {}) };
  const child = spawn('claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio', '--setting-sources', '', '--settings', JSON.stringify(settings), '--plugin-dir', probe], { cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let errors = '', turns = 0;
  const questions: string[] = [];
  child.stderr.on('data', part => (errors += part));
  child.stdin.on('error', () => {});
  const write = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
  createInterface({ input: child.stdout }).on('line', line => {
    let m: any; try { m = JSON.parse(line); } catch { return; }
    if (m.type === 'result') turns++;
    if (m.type !== 'control_request') return;
    if (m.request.subtype === 'can_use_tool') questions.push(m.request.tool_name);
    write({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { behavior: 'deny', message: 'no' } } });
  });
  write({ type: 'control_request', request_id: 'i', request: { subtype: 'initialize' } });
  const loads = () => readdirSync(seenAt).map(name => Number(name.split('.')[0])).sort((a, b) => a - b);
  const seen = () => loads().flatMap(load => { try { return JSON.parse(readFileSync(join(seenAt, `${load}.json`), 'utf8')) as any[]; } catch { return []; } });
  let n = 0;
  const ask = async (what: object) => {
    const mine = ++n;
    writeFileSync(`${askAt}.new`, JSON.stringify({ n: mine, ...what })); renameSync(`${askAt}.new`, askAt);
    return until(() => seen().find(one => one.n === mine), `an answer to ${JSON.stringify(what)}; ${errors.slice(-500)}`);
  };
  const turn = async (text: string) => { const from = turns; write({ type: 'user', message: { role: 'user', content: text } }); await until(() => turns > from, `the turn of ${text}; ${errors.slice(-500)}`, 60_000); };
  await until(() => loads().length || child.exitCode !== null, `the mod loads; ${errors.slice(-500)}`, 60_000);
  return { child, ask, turn, loads, seen, questions, out, beat, work, register, home };
}
const starter = (out: string) => [process.execPath, join(here, 'starter.mjs'), out];
const standIn = (pid: number, out: string) => [process.execPath, join(here, 'stand-in.mjs'), String(pid), out];
const gone = async (pid: number, ms = 8000) => { const from = Date.now(); try { await until(() => !isAlive(pid), 'gone', ms); return `gone after ${Date.now() - from} ms`; } catch { return 'STILL THERE'; } };

async function part(name: string, run: () => Promise<void>) { console.log(`\n## ${name}`); try { await run(); } catch (e) { console.log(`PROBLEM ${(e as Error).message}`); } }

for (const way of ['reload', 'clear', 'closed', 'killed'] as const) await part(`1. ${way}`, async () => {
  const c = await chat();
  await c.turn('Hello.');
  const t0 = Date.now();
  const started = await c.ask({ do: 'start', argv: starter(c.out) });
  say('the starter', { ...JSON.parse(started.r?.stdout || '{}'), error: started.error, code: started.r?.exitCode, stderr: started.r?.stderr, claude_here: c.child.pid, ms: Date.now() - t0 });
  const up = await until(() => linesOf(c.out)[0], 'the stand-in is up');
  say('the stand-in', { ...up, isInChatsFolder: up.cwd === realpathSync.native(c.work) });
  await c.ask({ do: 'hold', argv: standIn(c.child.pid!, c.beat) });
  const control = await until(() => linesOf(c.beat)[0], 'the control is up');
  if (way === 'reload') {
    const before = c.loads().length;
    appendFileSync(c.register, '\n// changed\n');
    await sleep(3000);
    say('loads after a save', [before, c.loads().length]);
    if (isAlive(control.pid)) { await c.turn('/reload-plugins'); await sleep(2000); say('loads after /reload-plugins', [before, c.loads().length]); }
    say('after the reload', { control: await gone(control.pid), standIn: isAlive(up.pid) ? 'alive' : 'GONE' });
    c.child.stdin.end();
  }
  if (way === 'clear') {
    await c.turn('/clear');
    await sleep(2000);
    say('after /clear', { told: c.seen().filter(one => one.at === 'session.end'), standIn: isAlive(up.pid) ? 'alive' : 'gone', control: isAlive(control.pid) ? 'alive' : 'gone' });
    c.child.stdin.end();
  }
  if (way === 'closed') c.child.stdin.end();
  if (way === 'killed') c.child.kill('SIGKILL');
  await until(() => c.child.exitCode !== null || c.child.signalCode !== null, 'the chat ends', 20_000);
  say('after the chat ended', { standIn: await gone(up.pid), control: await gone(control.pid), last: linesOf(c.out).at(-1)?.at });
  for (const pid of [up.pid, control.pid]) if (isAlive(pid)) process.kill(pid);
});

await part('2. another process with the same id', async () => {
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const out = join(scratch, 'reused.jsonl');
  const child = spawn(process.execPath, standIn(other.pid!, out).slice(1), { stdio: 'ignore' });
  await until(() => linesOf(out)[0], 'up');
  await sleep(2500);
  say('the id alone keeps the stand-in', isAlive(child.pid!));
  other.kill(); child.kill();
});

const rules: [string, object][] = [
  ['no rule', {}],
  ['deny', { permissions: { deny: ['Bash(node:*)', 'PowerShell(node:*)'] } }],
  ['ask', { permissions: { ask: ['Bash(node:*)', 'PowerShell(node:*)'] } }],
  ['deny the whole tool', { permissions: { deny: ['Bash', 'PowerShell'] } }],
  ['allow', { permissions: { allow: ['Bash(node:*)', 'PowerShell(node:*)'] } }],
  ['ask, in bypass mode', { permissions: { ask: ['Bash(node:*)', 'PowerShell(node:*)'], defaultMode: 'bypassPermissions' } }],
];
await Promise.all(rules.map(([name, settings]) => (async () => {
  const c = await chat(settings);
  try {
    await c.turn('Hello.');
    const lines = [`\n## 3. rule: ${name}`];
    for (const tool of ['Bash', 'PowerShell']) { const a = await c.ask({ do: 'check', tool, command: START }); lines.push(`${tool} check: ${JSON.stringify(a.r ?? a.error)}`); }
    const ran = await c.ask({ do: 'start', argv: starter(c.out) });
    lines.push(`the mod's own run: ${ran.error ?? `exit ${ran.r.exitCode}`}; questions ${JSON.stringify(c.questions)}`);
    console.log(lines.join('\n'));
  } catch (e) { console.log(`\n## 3. rule: ${name}\nPROBLEM ${(e as Error).message}`); }
  c.child.stdin.end();
})()));
await sleep(3000);
model.close();
rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(0);
