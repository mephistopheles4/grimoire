// "Open in terminal" (docs/adr/0094) on real programs, where the program itself is what a test asks about: that no two run
// one session, what goes on when a holder or the service ends, a harness that the system cannot start, and a real shell and
// window. ./terminal.test.mts holds what the service decides of it. The claim numbers in the titles are those of GRIM-427's
// spec. The window's opener is a stand-in that starts the holder with no window, and a stand-in takes the harness's place in
// it. The last test opens a real window, in CI alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, delimiter, join } from 'node:path';
import { freePort } from './free-port.mts';
import { DEFAULTS } from './names.ts';
import { pasted } from './opener.ts';
import { guestThrough, roomOptions } from './phone-kit.mts';
import { endRecorded, isEnded, runningAs } from './processes.ts';
import { connect, endNoted } from './stand-in.mts';
import { A, agents, app, at, cameBack, close, folder, harness, inWindow, LIMIT, linesOf, OF_PAGE, open, opened, prompts, recordOf, refusedAs, seat, serve, setUp, startHolder, windows, WINDOWS, withWorker, work } from './terminal-kit.mts';
import { readTerminals } from './terminal.ts';
import { HANG_MS, isRunning, until, untilEnded } from './wait.mts';
import { guestPressed, NEXT_LINE, REFUSALS, TERMINAL_SAYS } from './words.ts';
import type { ChildProcess, ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import type { Running } from './processes.ts';
import type { ServiceOptions } from './service.ts';
import type { KeptTerminal } from './terminal.ts';

const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'maintenance.auto=false', ...args], { timeout: HANG_MS, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const programs = new Set<ChildProcess>();
/** The holder of the last window that a stand-in opened. */
let holder: ChildProcess | undefined;

setUp({
  makeFolder(name) {
    const upstream = join(work, `${name}-upstream`);
    mkdirSync(upstream);
    git('init', '--quiet', '--bare', '--initial-branch=trunk', join(upstream, 'repo.git'));
    git('clone', '--quiet', join(upstream, 'repo.git'), folder);
    git('-C', folder, 'commit', '--quiet', '--allow-empty', '-m', 'first');
    git('-C', folder, 'push', '--quiet', 'origin', 'HEAD:trunk');
    git('-C', folder, 'remote', 'set-head', 'origin', 'trunk');
    git('-C', folder, 'remote', 'set-url', 'origin', 'https://github.com/owner/repo.git');
    appendFileSync(join(folder, '.git', 'config'), `[url "${upstream.replaceAll('\\', '/')}/"]\n\tinsteadOf = https://github.com/owner/\n`);
  },
  /** Starts the holder as the window would, and keeps what it says in `windows.said`. */
  startHolder(words) {
    const started = spawn(words[0], words.slice(1), { stdio: ['pipe', 'pipe', 'ignore'] });
    programs.add(started);
    holder = started;
    started.stdout.on('data', (text: Buffer) => (windows.said! += text));
  },
  close: () => writeFileSync(join(seat, 'close'), ''),
  async cleanUp() {
    for (const program of programs) program.kill('SIGKILL');
    programs.clear();
    // What a failed test left.
    await endNoted([...linesOf('seen.jsonl'), ...linesOf('terminal.jsonl')]);
  },
});

const isLocked = () => /worker\n(?:(?!\n\n)[^])*\nlocked/.test(git('-C', folder, 'worktree', 'list', '--porcelain'));
const temp = () => join(at.folder, 'tmp', recordOf().id);
/** Take back ended this very program. Its number alone does not say so: Windows gives it to the next program at once (GRIM-854). */
const hasEnded = async (program: Running) => assert.equal(await isEnded(program), true, `${program.program} has ended`);

// Holds brigade-service C154, brigade-service C156, brigade-service C157, brigade-service C162.
test('claims 1, 7, 8, 9 and 14: the member ends before its session runs in the terminal, is held there, and goes on once it has closed', LIMIT, async () => {
  // An agent that stays when it should end, so a harness that did not wait for its end would run beside it.
  const { lead } = await withWorker({}, { stays: true });
  const before = recordOf();
  const shown = await opened(lead);
  assert.equal(shown.isBeside, false, 'its own program had ended before the harness started');
  assert.deepEqual([shown.words, realpathSync.native(shown.cwd), shown.member], [['session-1'], realpathSync.native(before.worktree), before.id]);
  assert.equal(recordOf().state, 'stopped');
  assert.deepEqual([isLocked(), existsSync(temp())], [true, true], 'it keeps its worktree and its temp folder');
  const view = await lead.view();
  assert.equal(view.state, 'in terminal');
  assert.ok(view.inTerminal);
  for (const held of [(await lead.tool('panel_snapshot', {}, OF_PAGE)).structuredContent, JSON.parse((await lead.call('view')).split('\n').at(-1)!)]) {
    const [{ member, word, group, since }] = held.cards;
    const at_ = Date.parse(view.inTerminal);
    assert.deepEqual([member.inTerminal, member.state, member.isLive, member.acts], [at_, 'in terminal', true, ['take_back']]);
    assert.deepEqual([word, group, since], ['in terminal', 'working', at_], 'its card stays with the working ones');
  }

  for (const tool of ['stop', 'resume', 'interrupt', 'pause', 'take_over']) assert.equal(await lead.call(tool, { member: 'worker' }), refusedAs(REFUSALS.terminalHeld), tool);
  const again = (await lead.tool('panel_open_terminal', { member: before.id }, OF_PAGE)).content[0].text;
  assert.ok(again.startsWith(refusedAs(REFUSALS.terminalHeld)) && again.includes('Take back'), again);
  assert.match(await lead.call('send', { member: 'worker', message: 'say one' }), /^held: the owner has worker open in a terminal/);
  assert.match(await lead.call('send', { member: 'worker', message: 'say two' }), /^held/);
  assert.equal(agents().length, 1);

  const count = prompts().length;
  close();
  await until(() => prompts().length === count + 3, 'the line and both messages went out');
  assert.equal(agents().length, 2);
  assert.ok(agents()[1].at >= linesOf('closed.jsonl')[0].at, 'the harness had ended before the member was resumed');
  const [goOn, one, two] = prompts().slice(count);
  assert.ok(goOn.endsWith(TERMINAL_SAYS.goOn()));
  assert.ok(one.endsWith('say one') && two.endsWith('say two'));
  assert.equal(recordOf().id, before.id);
  await until(() => recordOf().state === 'idle' && readTerminals(at.folder).length === 0, 'it is idle again');
  await lead.call('read');
  // The first note rides with the lead's next answer, whichever that is.
  for (const told of ['The owner opened worker in a terminal', 'worker is back:']) assert.equal(lead.heard.join('\n').split(told).length, 2, `its lead is told once: ${told}`);
});

// Holds brigade-panel C208, brigade-panel C210, brigade-panel C211, brigade-panel C212, brigade-panel C216, brigade-panel C217, brigade-panel C219.
test('GRIM-859: the page starts a head chef in a window, which goes on when the service ends', { ...LIMIT, skip: WINDOWS && 'a stand-in for claude would have to be an .exe there. The parts are held in new-lead.test.mts' }, async t => {
  // A member that has ended leaves its folder on the list. The chat that is open is in another one.
  const { service: before } = await withWorker();
  await before!.close();
  open.length = 0;
  const site = join(seat, 'site');
  mkdirSync(site);
  const kept = { PATH: process.env.PATH, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
  t.after(() => {
    for (const [name, value] of Object.entries(kept)) value === undefined ? delete process.env[name] : (process.env[name] = value);
  });
  const [bin, config, copy] = ['bin', 'config', 'copy'].map(name => join(seat, name));
  for (const made of [bin, join(config, 'plugins'), join(copy, '.claude-plugin')]) mkdirSync(made, { recursive: true });
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec '${process.execPath}' '${join(import.meta.dirname, 'fake-terminal.mts')}' '${seat}' "$@"\n`, { mode: 0o755 });
  writeFileSync(join(seat, 'seen.jsonl'), '');
  writeFileSync(join(config, '.claude.json'), JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: true }, [site]: { hasTrustDialogAccepted: true } } }));
  writeFileSync(join(copy, '.claude-plugin', 'plugin.json'), '{"name":"grimoire","version":"0.0.1"}');
  writeFileSync(join(config, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'grimoire@mephistopheles4': [{ installPath: copy }] } }));
  Object.assign(process.env, { PATH: `${bin}${delimiter}${process.env.PATH}`, CLAUDE_CONFIG_DIR: config });
  const port = await freePort();
  const { service, web } = await serve({ settings: { ...DEFAULTS, phonePort: port }, phone: roomOptions, runs: (async () => ({ exitCode: 0, stdout: '2.1.354 (Claude Code)', stderr: '' })) as unknown as ServiceOptions['runs'], newLeadWait: { windowMs: 60_000 } });
  const chat = await connect(at, { folder: site });
  await chat.ask('initialize', {});
  /** What the mod of a chat in that window is answered. */
  const here = async (session: string, more = {}) => (await chat.ask('tools/call', { _meta: { 'claudecode/toolUseId': 'toolu_plugin_1' }, name: 'status', arguments: { engine: { config, voice: { here: { session, canLead: true, ...more } } } } })).content[0].text;
  assert.equal(await here(A), '{}');
  await service!.web.open('');
  const page = await web.signIn();
  const { folders } = (await page.call('panel_lead_folders')).data;
  assert.deepEqual(folders.map(({ name }: { name: string }) => name), ['site', basename(folder)]);
  const line = 'Get the open pull requests ready';
  assert.deepEqual(await page.call('panel_start_lead', { folder: folders[1].key, line }), { data: { state: 'open' } });
  assert.deepEqual(windows.words!.slice(2), ['terminal', windows.tickets[0], at.folder, at.address], 'nothing of the page is on the command line');
  await until(() => inWindow().length > 0, 'the session runs in the window');
  const [{ pid, words, cwd, member }] = inWindow();
  assert.deepEqual([words[0], words.slice(-4).join(' '), cwd, member], ['--session-id', '--remote-control head chef --name head chef', folder, undefined]);
  const [, session] = words;
  const seen = await page.snapshot();
  assert.deepEqual([seen.startingLead, seen.otherChats.map((one: { chat: string }) => one.chat)], [{ state: 'open', window: 1 }, [A]]);
  // The chat that is there already can't take it, and the new one has it once.
  assert.equal(await here(A, { asks: true }), '{}');
  assert.deepEqual(JSON.parse(await here(session, { asks: true })), { lead: true, args: line });
  assert.equal(await here(session, { asks: true }), '{}');
  const log = readFileSync(join(at.folder, 'service.log'), 'utf8');
  const noted = () => readFileSync(join(at.folder, 'service.log'), 'utf8').split('\n').filter(one => one.includes('panel_start_lead')).map(one => JSON.parse(one)).map(({ at, ...one }) => one);
  assert.deepEqual(noted(), [{ what: 'panel_start_lead' }]);
  for (const text of [line, folder, windows.tickets[0], session]) assert.ok(!log.includes(text), text);
  // A used ticket starts nothing.
  startHolder(windows.words!);
  await until(() => windows.said!.includes(REFUSALS.terminalTicket), 'the second window is refused');
  assert.ok(windows.said!.includes('Open it again from the Brigade page.'));
  holder!.stdin!.end();

  // A phone starts two, and is removed before the second one is asked.
  const { guest, call } = await guestThrough(page, port);
  const byGuest = async () => {
    const before = inWindow().length;
    const [{ key }] = (await call('panel_lead_folders')).data.folders;
    assert.deepEqual(await call('panel_start_lead', { folder: key, line }), { data: { state: 'open' } });
    await until(() => inWindow().length > before, 'its session runs');
    return inWindow().at(-1).words[1];
  };
  assert.deepEqual(JSON.parse(await here(await byGuest(), { asks: true })), { lead: true, args: `${guestPressed(guest)}${line}` });
  const last = await byGuest();
  assert.deepEqual(noted(), [{ what: 'panel_start_lead' }, ...Array(2).fill({ what: 'panel_start_lead', by: 'guest' })]);
  assert.deepEqual((await page.call('panel_room', { remove: (await page.call('panel_room')).data.joined[0].ref })).data.joined, []);
  assert.equal(await here(last, { asks: true }), '{}');

  // One that cannot start, and one that ends at once: its window has no member to speak of.
  for (const [script, says] of [['#!/none', TERMINAL_SAYS.notStarted(false)], ['#!/bin/sh\nexit 3', TERMINAL_SAYS.early(3, false)]]) {
    writeFileSync(join(bin, 'claude'), `${script}\n`);
    assert.deepEqual(await page.call('panel_start_lead', { folder: folders[1].key }), { data: { state: 'open' } });
    await until(() => windows.said!.includes(says), says);
    holder!.stdin!.end();
  }

  const pids = inWindow().map(one => one.pid);
  await service!.close();
  assert.ok(pids.includes(pid) && pids.every(isRunning));
  await until(() => (close(), !pids.some(isRunning)), 'each ends with its window');
  assert.equal(linesOf('closed.jsonl').length, pids.length, 'by the window, and by nobody before');
});

// Holds brigade-service C154, brigade-service C156, brigade-service C173.
test('claim 1: a window whose holder has gone keeps the member while its harness runs', LIMIT, async () => {
  const { lead } = await withWorker({ harnesses: harness({ remoteMs: 5000 }) });
  const shown = await opened(lead);
  assert.ok(windows.said!.includes(TERMINAL_SAYS.remote), 'the window says where the conversation goes later');
  assert.ok(!linesOf('seen.jsonl').some(({ params }) => params?.prompt?.[0].text === '/remote-control off'), 'the member keeps its entry in the list (GRIM-669)');
  holder!.kill('SIGKILL');
  await untilEnded(holder!.pid);
  if (WINDOWS) {
    // Node has Windows end what a program started along with it, so no harness outlives its holder there.
    await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
    return hasEnded(shown.child);
  }
  assert.equal(await lead.call('resume', { member: 'worker' }), refusedAs(REFUSALS.terminalHeld));
  assert.deepEqual([(await lead.view()).state, isRunning(shown.pid), agents().length], ['in terminal', true, 1]);
  assert.deepEqual(await lead.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  await hasEnded(shown.child);
  await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
});

// Holds brigade-service C157.
test('a harness that cannot be started gives the member back, and the window says why, as it does for a used ticket', LIMIT, async () => {
  const { lead } = await withWorker();
  windows.program = join(seat, 'none');
  await lead.press('panel_open_terminal');
  await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
  await until(() => windows.said!.includes(TERMINAL_SAYS.notStarted(true)), 'the window says so');
  holder!.stdin!.end();
  await untilEnded(holder!.pid);

  // A used ticket is good for no other window, and that window says so until a key is pressed.
  startHolder(windows.words!);
  await until(() => windows.said!.includes(REFUSALS.terminalTicket), 'the late window is refused');
  assert.ok(windows.said!.includes(NEXT_LINE.trim()));
  holder!.stdin!.end();
  await untilEnded(holder!.pid);
});

// Holds brigade-service C159.
test('claims 11 and 12: a service that ends leaves the terminal open, and the next one holds the member with its messages', LIMIT, async () => {
  const { lead, service } = await withWorker();
  const shown = await opened(lead);
  await lead.call('send', { member: 'worker', message: 'say later' });
  await service!.close();
  open.length = 0;
  assert.equal(isRunning(shown.pid), true);
  assert.equal(recordOf().state, 'stopped', 'an older copy reads an ordinary stopped member');

  await serve();
  const next = await app(cameBack());
  assert.equal((await next.view()).state, 'in terminal');
  assert.equal(await next.call('resume', { member: 'worker' }), refusedAs(REFUSALS.terminalHeld));
  assert.equal(agents().length, 1);
  const count = prompts().length;
  assert.deepEqual(await next.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  await until(() => prompts().length === count + 2, 'the line and the message went out');
  assert.ok(prompts().at(-1).endsWith('say later'));
  await hasEnded(shown.child);
});

// On Linux the system names no program in its last moment, which is where a harness is that its holder has just ended.
test('a recorded program that is ending already is known to have ended', LIMIT, async () => {
  for (let n = 0; n < 5; n++) {
    const program = spawn(process.execPath, ['-e', "setInterval(() => {}, 1000); console.log('runs')"], { stdio: ['ignore', 'pipe', 'ignore'], timeout: HANG_MS });
    await once(program.stdout, 'data');
    const recorded = await runningAs(program.pid!) as Running;
    program.kill('SIGKILL');
    assert.equal(await endRecorded(recorded), true);
  }
});

test('GRIM-666: the clean-up after a test ends the program a line names, and no later one with its id', LIMIT, async t => {
  const program = spawn(process.execPath, ['-e', "setInterval(() => {}, 1000); console.log('runs')"], { stdio: ['ignore', 'pipe', 'ignore'], timeout: HANG_MS });
  t.after(() => program.kill('SIGKILL'));
  const ended = once(program, 'exit');
  await once(program.stdout, 'data');
  const { pid, startedAt } = await runningAs(program.pid!) as Running;
  const { mock } = t.mock.method(process, 'kill');
  const killed = () => mock.calls.map(call => call.arguments).filter(([, signal]) => signal === 'SIGKILL');
  // As when the line's own program ended before this one got its id. Off Windows a start is known to the second only.
  await endNoted([{ pid, at: startedAt - (WINDOWS ? 1 : 10_000) }]);
  assert.deepEqual(killed(), []);
  await endNoted([{ pid, at: Date.now() }]);
  assert.deepEqual(killed(), [[pid, 'SIGKILL']]);
  await ended;
});

// Holds brigade-service C155.
test('the pasted command runs as it stands in a shell of this system', () => {
  const command = pasted([process.execPath, '-p', '1 + 1']);
  const shells: [string, string[]][] = WINDOWS ? [['cmd.exe', ['/d', '/s', '/c', `"${command}"`]], ['powershell.exe', ['-NoProfile', '-Command', command]]] : [['/bin/sh', ['-c', command]]];
  for (const [shell, args] of shells) assert.equal(execFileSync(shell, args, { encoding: 'utf8', timeout: HANG_MS, windowsVerbatimArguments: shell === 'cmd.exe' } as ExecFileSyncOptionsWithStringEncoding).trim(), '2', shell);
});

// --- a real window, in CI's window steps alone (.github/workflows/check.yml) ---

const CLOSE_WINDOW = `param([string]$title)
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class W {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static int Close(string title) {
    int closed = 0;
    EnumWindows((h, l) => { var s = new StringBuilder(512); GetWindowText(h, s, 512);
      if (s.ToString().Contains(title) && IsWindowVisible(h) && PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero)) closed++;
      return true; }, IntPtr.Zero);
    return closed; } }
'@
[W]::Close($title)`;

/** Closes the window as its owner would. On macOS a script may not press the button, so Terminal's own hang-up stands for it. */
async function closeWindow() {
  const title = basename(seat);
  if (WINDOWS) {
    const script = join(seat, 'close-window.ps1');
    writeFileSync(script, CLOSE_WINDOW);
    await until(() => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, title], { encoding: 'utf8', timeout: HANG_MS }).trim() === '1', 'the window has its title, and is closed');
  } else if (process.platform === 'darwin') execFileSync('/usr/bin/killall', ['-HUP', 'Terminal'], { timeout: HANG_MS });
  else {
    await until(() => execFileSync('/usr/bin/wmctrl', ['-l'], { encoding: 'utf8', timeout: HANG_MS }).includes(title), 'the window has its title');
    execFileSync('/usr/bin/wmctrl', ['-c', title], { timeout: HANG_MS });
  }
}

// Holds brigade-service C161.
test('claim 16: a real terminal window opens on this system, and the member comes back once it is closed in the middle of a turn', { ...LIMIT, skip: !process.env.GRIMOIRE_TERMINAL_WINDOW && 'it opens a window on the desktop: set GRIMOIRE_TERMINAL_WINDOW=1' }, async () => {
  windows.areReal = true;
  const { lead } = await withWorker();
  const shown = await opened(lead);
  assert.deepEqual([shown.isTty, shown.words, isRunning(agents()[0].pid)], [true, ['session-1'], false]);
  const [{ holder }] = readTerminals(at.folder) as KeptTerminal[];
  const count = prompts().length;
  await closeWindow();
  await untilEnded([shown.pid, holder!.pid], 'the harness and the holder have ended');
  await until(() => prompts().length === count + 1 && recordOf().state === 'idle', 'the member goes on');
  assert.deepEqual([agents().length, readTerminals(at.folder)], [2, []]);
});
