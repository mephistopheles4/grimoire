// "Start a new head chef" on the Brigade page (./new-lead.ts, and its program in ./acp.ts; GRIM-859). No window and no Claude Code is started here.

import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import { claudeWindow } from './acp.ts';
import { BELL_FILE, openLeadAsks } from './lead-asks.ts';
import type { Caller } from './members.ts';
import { isInApp, isInClaudeCode, MEMBER_VARIABLE, testRoot } from './names.ts';
import { folderNames } from './chat-names.ts';
import { until } from './wait.mts';
import { openNewLeads } from './new-lead.ts';
import type { LeadApp, NewLeadsOptions } from './new-lead.ts';
import { openOpenChats } from './open-chats.ts';
import { TICKET_MS } from './terminal.ts';
import type { ToHolder } from './terminal.ts';
import { guestPressed, NEW_LEAD_REFUSAL_NEXTS, NEW_LEAD_REFUSALS, NEW_LEAD_SAYS, NEXT_LINE, PANEL_REFUSALS } from './words.ts';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gnl-')));
after(() => rmSync(work, { recursive: true, force: true }));
const GUEST = '"Ada" on "Pixel" (phone 0a1b)';
const LINE = 'Get the open pull requests ready';
const LATE = 2 * 60 * 1000;
const SHOWN = 10 * 60 * 1000;
let count = 0;

/** Two trusted folders and one that is not, and windows that the test opens by hand. */
function kitchen(t: TestContext, more: Partial<NewLeadsOptions> = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const root = join(work, String(count++));
  const own = join(root, 'own');
  const folders = ['lantern', 'harbor', 'stranger'].map(name => join(root, name));
  for (const folder of [root, own, ...folders]) mkdirSync(folder);
  const [lantern, harbor, stranger] = folders;
  const trusted = new Set([lantern, harbor]);
  const chats = openOpenChats();
  const leading = new Set<string>();
  const isLeading = (chat: string) => leading.has(chat);
  const failed: unknown[] = [];
  const asks = openLeadAsks({ folder: own, chats, isLeading, failed: (...given) => failed.push(given) });
  const looked: string[] = [];
  const looks: string[] = [];
  const used = [{ folder: harbor, at: 1 }, { folder: stranger, at: 3 }, { folder: lantern, at: 2 }, { folder: join(root, 'gone'), at: 4 }, { folder: harbor, at: 0 }];
  const opened: string[] = [];
  const links: string[] = [];
  /** The apps with no grimoire in them. */
  const without = new Set<LeadApp>();
  const says: { refusal?: string; run?: string; slow?: number; problem?: Error; more?: string[] } = {};
  const leads = openNewLeads({
    folder: own, home: join(root, 'home'), asks, isLeading, failed: (...given) => failed.push(given), hasGrimoire: app => !without.has(app),
    opener: { canOpen: () => true, canOpenApp: () => true, open: async link => void links.push(link) },
    claude: {
      refusal: async folder => {
        looked.push(folder);
        t.mock.timers.tick(says.slow ?? 0);
        if (says.problem) throw says.problem;
        return says.refusal;
      },
      trusts: folder => (looks.push(folder), trusted.has(folder)),
      run: (cwd, session) => (says.run === undefined ? { program: 'claude', args: ['--session-id', session, ...(says.more ?? [])], cwd, env: {} } : { refused: says.run }),
    },
    used: () => [...used],
    terminals: { open: async (_, ticket) => (opened.push(ticket), true), command: ticket => ['node', 'main.ts', 'terminal', ticket] },
    ...more,
  });
  t.after(() => (leads.close(), asks.close()));
  /** A window's holder: what it was told. */
  const claim = (ticket: unknown = opened.at(-1)) => {
    const told: ToHolder[] = [];
    const holder = leads.claim(ticket, { tell: line => told.push(line), isOpen: () => true });
    return { told, holder };
  };
  const page = {};
  const keys = async (of: object = page) => {
    const found = await leads.folders(of);
    return found.folders;
  };
  /** Presses Start, for the newest folder. */
  const press = async (given: { line?: string; key?: string } = {}, from: Parameters<typeof leads.start>[2] = {}, of: object = page) => {
    const folder = given.key ?? (await keys(of))[0].key;
    return leads.start(of, { folder, ...(given.line !== undefined && { line: given.line }) }, from);
  };
  const rung = () => {
    try {
      return readFileSync(join(own, BELL_FILE), 'utf8').trim();
    } catch {
      return undefined;
    }
  };
  const chatOf = (told: ToHolder[]) => (told[0].brigade === 'run' ? told[0].args[1] : assert.fail('nothing to run'));
  return { leads, asks, chats, leading, links, without, trusted, looked, looks, used, opened, says, failed, claim, page, keys, press, rung, chatOf, lantern, harbor, pass: (ms: number) => t.mock.timers.tick(ms) };
}
const windowOf = (connection: string) => ({ connection }) as Caller;
/** One press whose window comes at once. */
async function started(k: ReturnType<typeof kitchen>, ...given: Parameters<ReturnType<typeof kitchen>['press']>) {
  const before = k.opened.length;
  const answer = k.press(...given);
  await until(() => k.opened.length > before, 'a window is asked for');
  const window = k.claim();
  assert.deepEqual(await answer, { state: 'open' });
  return { ...window, chat: k.chatOf(window.told) };
}

// Holds brigade-panel C212.
test('GRIM-859: a page is offered the trusted folders in use, the newest first, by name and a key of its own', async t => {
  const k = kitchen(t);
  const own = await k.keys();
  assert.deepEqual(own.map(({ name }) => name), ['lantern', 'harbor']);
  assert.ok(!JSON.stringify(own).includes(basename(work)), 'no path');
  assert.equal(k.looked.length, 1, 'the version is asked once');
  const refused = { refused: NEW_LEAD_REFUSALS.folder };
  assert.deepEqual(await k.leads.start({}, { folder: own[0].key }, {}), refused, 'a key of another page');
  for (const folder of ['lantern', k.lantern, undefined, 7]) assert.deepEqual(await k.leads.start(k.page, { folder }, {}), refused);
  k.trusted.delete(k.lantern);
  assert.deepEqual(await k.leads.start(k.page, { folder: own[0].key }, {}), refused, 'trusted no longer');
  assert.deepEqual([k.opened, k.leads.standing()], [[], undefined]);
});

// Holds brigade-panel C212.
test('GRIM-859: a folder goes by its name, the home folder never by its own, and two alike with as many above as tell them apart', () => {
  const home = join(work, 'maria');
  const at = (...path: string[]) => join(work, ...path);
  assert.deepEqual(folderNames([at('a', 'x', 'api'), at('b', 'x', 'api')], home), ['a/x/api', 'b/x/api']);
  assert.deepEqual(folderNames([home, at('acme', 'site'), at('borealis', 'Site'), at('maria', 'site'), at('lantern')], home), ['home', 'acme/site', 'borealis/Site', 'home/site', 'lantern']);
  assert.deepEqual(folderNames([home, at('acme', 'home')], home), ['home', 'acme/home'], 'another folder named home');
});

// Holds brigade-panel C212.
test('GRIM-859: a worktree in use stands for its main checkout, and no folder for a checkout that does not name it back', async t => {
  const k = kitchen(t);
  const [tree, unpacked] = ['tree', 'unpacked'].map(name => join(k.lantern, '..', name));
  for (const folder of [tree, unpacked]) {
    mkdirSync(folder);
    writeFileSync(join(folder, '.git'), `gitdir: ${join(k.harbor, '.git', 'worktrees', 'tree')}\n`);
  }
  mkdirSync(join(k.harbor, '.git', 'worktrees', 'tree'), { recursive: true });
  writeFileSync(join(k.harbor, '.git', 'worktrees', 'tree', 'gitdir'), `${join(tree, '.git')}\n`);
  k.trusted.add(tree);
  k.used.splice(0, Infinity, { folder: unpacked, at: 9 });
  assert.deepEqual(await k.keys(), [], 'the checkout that its file names is not in use');
  k.trusted.add(unpacked);
  assert.deepEqual((await k.keys()).map(({ name }) => name), ['unpacked'], 'nor when the person trusts the folder');
  k.used.splice(0, Infinity, { folder: tree, at: 3 }, { folder: tree, at: 2 }, { folder: k.harbor, at: 1 });
  k.looks.length = 0;
  assert.deepEqual((await k.keys()).map(({ name }) => name), ['harbor']);
  assert.equal(new Set(k.looks).size, k.looks.length, 'no folder is looked at twice');
  k.used.splice(0, Infinity, { folder: tree, at: 3 });
  k.trusted.delete(k.harbor);
  assert.deepEqual((await k.keys()).map(({ name }) => name), ['tree'], 'its main checkout is trusted no longer');
});

// Holds brigade-panel C218.
test('GRIM-859: grimoire is in Claude Code when it is installed there with its manifest, or is a test copy', () => {
  const home = join(work, 'installs');
  const [plugins, copy] = [join(home, '.claude', 'plugins'), join(home, 'copy')];
  for (const made of [plugins, join(copy, '.claude-plugin'), join(home, 'checkout', '.git')]) mkdirSync(made, { recursive: true });
  const config = process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    assert.equal(isInClaudeCode(home, copy), false, 'none');
    writeFileSync(join(plugins, 'installed_plugins.json'), JSON.stringify({ plugins: { 'grimoire@mephistopheles4': [{ installPath: copy }] } }));
    assert.equal(isInClaudeCode(home, copy), false, 'a listed folder with nothing in it');
    writeFileSync(join(copy, '.claude-plugin', 'plugin.json'), '{"name":"grimoire","version":"0.0.1"}');
    assert.equal(isInClaudeCode(home, copy), true);
    rmSync(join(plugins, 'installed_plugins.json'));
    assert.equal(isInClaudeCode(home, join(home, 'checkout')), true, 'a test copy');
  } finally {
    if (config !== undefined) process.env.CLAUDE_CONFIG_DIR = config;
  }
});

// Holds brigade-panel C218.
test('GRIM-859: with no Claude Code or no grimoire in it, the form gets the reason, and a start opens no window', async t => {
  const k = kitchen(t);
  const refusedOf = async () => (await k.leads.folders(k.page)).apps.map(({ app, refused }) => [app, refused]);
  const [{ key: early }] = await k.keys();
  k.without.add('claude-code');
  assert.deepEqual(await k.leads.start(k.page, { folder: early }, {}), { refused: NEW_LEAD_REFUSALS.noGrimoire }, 'looked for again at the press');
  assert.deepEqual([k.opened, k.leads.standing()], [[], undefined]);
  assert.deepEqual(await refusedOf(), [['claude-code', `${NEW_LEAD_REFUSALS.noGrimoire}${NEXT_LINE}${NEW_LEAD_REFUSAL_NEXTS.noGrimoire}`], ['codex', undefined], ['antigravity', undefined]]);
  k.says.refusal = NEW_LEAD_REFUSALS.claudeOld;
  assert.deepEqual((await refusedOf())[0], ['claude-code', `${NEW_LEAD_REFUSALS.claudeOld}${NEXT_LINE}${NEW_LEAD_REFUSAL_NEXTS.claudeOld}`]);
  t.mock.timers.reset();
  const other = kitchen(t);
  const [{ key }] = await other.keys();
  other.says.refusal = NEW_LEAD_REFUSALS.claudeProgram;
  assert.deepEqual(await other.leads.start(other.page, { folder: key }, {}), { refused: NEW_LEAD_REFUSALS.claudeProgram }, 'looked for again with the picked folder');
  assert.equal(other.looked.at(-1), other.lantern);
  delete other.says.refusal;
  other.says.run = NEW_LEAD_REFUSALS.terminalServers;
  assert.deepEqual(await other.leads.start(other.page, { folder: key }, {}), { refused: NEW_LEAD_REFUSALS.terminalServers });
  assert.deepEqual([other.opened, other.leads.standing()], [[], undefined]);
});

// Holds brigade-panel C242, brigade-panel C243.
test('GRIM-864: a press for Codex opens one link with the folder and the fixed line, and one for Antigravity the line alone', async t => {
  const k = kitchen(t);
  // Windows allows each of these in a folder's name.
  const odd = join(k.lantern, '..', "Ünï, köd & 100% #1 (it's+new=日本)");
  mkdirSync(odd);
  k.trusted.add(odd);
  k.used.push({ folder: odd, at: 9 });
  const [{ key, name }] = await k.keys();
  assert.equal(name, basename(odd));
  assert.deepEqual(await k.leads.openApp(k.page, { app: 'codex', folder: key }), { asked: 'codex', says: NEW_LEAD_SAYS.codex.saysAfter });
  assert.deepEqual(await k.leads.openApp(k.page, { app: 'codex' }), { asked: 'codex', says: NEW_LEAD_SAYS.codex.saysAfter });
  assert.deepEqual(await k.leads.openApp(k.page, { app: 'antigravity' }), { asked: 'antigravity', says: NEW_LEAD_SAYS.antigravity.saysAfter });
  const [withFolder, ...others] = k.links;
  assert.deepEqual(others, ['codex://new?prompt=%24grimoire%3Ahead-chef%20', 'antigravity://open?prompt=%2Fgrimoire%3Ahead-chef%20']);
  assert.match(withFolder, /^codex:\/\/new\?path=[^&#\s",]+&prompt=%24grimoire%3Ahead-chef%20$/);
  assert.deepEqual([...new URL(withFolder).searchParams], [['path', odd], ['prompt', '$grimoire:head-chef ']]);
  assert.deepEqual([k.opened, k.leads.standing(), k.leads.hidden(), k.rung(), k.failed], [[], undefined, undefined, undefined, []], 'no window, and nothing is tracked');
});

// Holds brigade-panel C241, brigade-panel C244, brigade-panel C246.
test('GRIM-864: a press for an app that the form does not offer, or with what that app does not take, opens nothing', async t => {
  const k = kitchen(t);
  const [{ key }] = await k.keys();
  const wrong = { refused: PANEL_REFUSALS.input };
  for (const given of [{ app: 'claude-code' }, { app: 'cursor' }, { app: 7 }, { app: null }, { app: 'toString' }, { app: 'antigravity', folder: key }]) assert.deepEqual(await k.leads.openApp(k.page, given), wrong, JSON.stringify(given));
  const gone = { refused: NEW_LEAD_REFUSALS.folder };
  for (const folder of ['lantern', k.lantern, 7, null]) assert.deepEqual(await k.leads.openApp(k.page, { app: 'codex', folder }), gone);
  assert.deepEqual(await k.leads.openApp({}, { app: 'codex', folder: key }), gone, 'a key of another page');
  k.trusted.delete(k.lantern);
  assert.deepEqual(await k.leads.openApp(k.page, { app: 'codex', folder: key }), gone, 'Claude Code trusts it no longer');
  assert.deepEqual(k.links, []);
  t.mock.timers.reset();

  const links: string[] = [];
  const onLinux = kitchen(t, { opener: { canOpen: () => true, canOpenApp: () => false, open: async link => void links.push(link) } });
  assert.deepEqual((await onLinux.leads.folders(onLinux.page)).apps.map(({ app }) => app), ['claude-code', 'antigravity'], 'Linux has no Codex app');
  assert.deepEqual(await onLinux.leads.openApp(onLinux.page, { app: 'codex' }), wrong);
  assert.deepEqual(links, []);
});

// Holds brigade-panel C245, brigade-panel C246, brigade-panel C247.
test('GRIM-864: each app says what it does before the press, one with no grimoire says so and opens nothing, and the others still start', async t => {
  const k = kitchen(t);
  const { apps } = await k.leads.folders(k.page);
  assert.deepEqual(apps, [
    { app: 'claude-code', name: 'Claude Code', says: NEW_LEAD_SAYS['claude-code'].says, saysNoFolder: NEW_LEAD_SAYS['claude-code'].saysNoFolder },
    { app: 'codex', name: 'Codex', says: NEW_LEAD_SAYS.codex.says, saysNoFolder: NEW_LEAD_SAYS.codex.saysNoFolder },
    { app: 'antigravity', name: 'Antigravity', says: NEW_LEAD_SAYS.antigravity.says },
  ]);
  const { 'claude-code': claude, codex, antigravity } = NEW_LEAD_SAYS;
  const facts: [string, RegExp[]][] = [
    [claude.says, [/on the computer that runs Brigade/, /Closing that window ends it/, /goes to claude\.ai/, /any device signed in to your account can read it and type to it/]],
    ...[codex.says, codex.saysNoFolder].map((says): [string, RegExp[]] => [says, [/on the computer that runs Brigade/, /Have the app open first/, /text you had not sent in a new chat may be replaced/, /Nothing starts until someone .*presses Send there/]]),
    [antigravity.says, [/on the computer that runs Brigade/, /Have the app open first/, /Nothing starts until someone checks the project, .*presses Send there/]],
    ...[codex.saysAfter, antigravity.saysAfter].map((says): [string, RegExp[]] => [says, [/press Send there/, /If nothing opened, check that the app and its grimoire plugin are installed/]]),
    [antigravity.saysAfter, [/If head-chef stands in the box twice, delete one/]],
  ];
  for (const [says, held] of facts) for (const fact of held) assert.match(says, fact);
  for (const [app, key] of [['codex', 'noCodexGrimoire'], ['antigravity', 'noAntigravityGrimoire']] as const) {
    k.without.clear();
    await k.leads.folders(k.page);
    k.without.add(app);
    const before = k.links.length;
    assert.deepEqual(await k.leads.openApp(k.page, { app }), { refused: NEW_LEAD_REFUSALS[key] }, 'looked for again at the press');
    assert.equal(k.links.length, before);
    const refusals = (await k.leads.folders(k.page)).apps.filter(one => one.refused !== undefined);
    assert.deepEqual(refusals.map(one => [one.app, one.refused]), [[app, `${NEW_LEAD_REFUSALS[key]}${NEXT_LINE}${NEW_LEAD_REFUSAL_NEXTS[key]}`]]);
    assert.ok('asked' in (await k.leads.openApp(k.page, { app: app === 'codex' ? 'antigravity' : 'codex' })));
  }
  k.without.clear();
  k.says.refusal = NEW_LEAD_REFUSALS.claudeProgram;
  assert.ok('asked' in (await k.leads.openApp(k.page, { app: 'codex', folder: (await k.keys())[0].key })), 'with no Claude Code too');
  k.without.add('codex');
  assert.deepEqual((await k.leads.folders(k.page)).folders, [], 'no name of a folder goes out when no app that takes one can start');
});

// Holds brigade-panel C249.
test('GRIM-864: an opener that fails is told of by its code alone, and the page gets the next step', async t => {
  const open = async (link: string) => {
    throw Object.assign(new Error(link), { code: 'ENOENT' });
  };
  const k = kitchen(t, { opener: { canOpen: () => true, canOpenApp: () => true, open } });
  assert.deepEqual(await k.leads.openApp(k.page, { app: 'codex', folder: (await k.keys())[0].key }), { refused: NEW_LEAD_REFUSALS.appUnopened });
  const [[what, problem]] = k.failed as [string, NodeJS.ErrnoException][];
  assert.deepEqual([what, problem.code, /codex|lantern/.test(String(problem))], ['new lead app', 'ENOENT', false]);
});

// Holds brigade-panel C241.
test('GRIM-864: a window on its way holds off no app, nor an app a window', async t => {
  const k = kitchen(t);
  const first = k.press();
  await until(() => k.opened.length === 1, 'a window is asked for');
  assert.ok('asked' in (await k.leads.openApp(k.page, { app: 'antigravity' })));
  assert.ok(k.claim().holder);
  assert.deepEqual(await first, { state: 'open' });
  assert.ok('asked' in (await k.leads.openApp(k.page, { app: 'codex' })));
  await started(k);
  assert.equal(k.leads.windows(), 2);
});

// Holds brigade-panel C245.
test('GRIM-864: grimoire is in Codex or Antigravity when a folder where that app keeps it holds its manifest', () => {
  const home = join(work, 'apps');
  const codexHome = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  const at = { codex: join(home, '.codex', 'plugins', 'cache', 'mephistopheles4', 'grimoire', '1.2.3'), antigravity: join(home, '.gemini', 'config', 'plugins', 'grimoire') };
  const seen = () => [isInApp('codex', home), isInApp('antigravity', home)];
  const put = (root: string) => {
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin', 'plugin.json'), '{"name":"grimoire","version":"1.2.3"}');
  };
  try {
    assert.deepEqual(seen(), [false, false], 'also from a test copy, as this one can be');
    mkdirSync(at.codex, { recursive: true });
    assert.deepEqual(seen(), [false, false], 'an empty folder');
    put(at.codex);
    assert.deepEqual(seen(), [true, false]);
    rmSync(at.codex, { recursive: true });
    put(at.antigravity);
    assert.deepEqual(seen(), [false, true]);
    process.env.CODEX_HOME = join(home, 'elsewhere');
    put(join(home, 'elsewhere', 'plugins', 'cache', 'mephistopheles4', 'grimoire', '1.2.4'));
    assert.deepEqual(seen(), [true, true]);
  } finally {
    if (codexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = codexHome;
  }
});

// Holds brigade-panel C210, brigade-panel C211.
test('GRIM-859: the claimed window runs Claude Code in the picked folder, and that chat alone is told to lead, with the line', async t => {
  const k = kitchen(t);
  const { told, chat, holder } = await started(k, { line: LINE });
  assert.deepEqual(told, [{ brigade: 'run', name: 'the head chef', isMember: false, program: 'claude', args: ['--session-id', chat], cwd: k.lantern, env: {} }]);
  assert.deepEqual([k.leads.standing(), k.leads.hidden(), k.rung()], [{ state: 'open' }, chat, chat]);
  holder!.started(7);
  assert.deepEqual(told.at(-1), { brigade: 'kept' }, 'the window may outlive the service');
  const [other, mine] = [windowOf('1'), windowOf('2')];
  const ask = (session: string) => ({ session, canLead: true, asks: true }) as const;
  k.chats.note(other, 'another', { canLead: true });
  assert.equal(k.rung(), chat, 'the chat may come later than any other');
  assert.deepEqual(k.asks.here(other, 'another', ask('another')), {});
  k.chats.note(mine, chat, { canLead: true });
  assert.deepEqual(k.asks.here(mine, chat, ask(chat)), { lead: true, args: LINE });
  k.leading.add(chat);
  assert.deepEqual([k.leads.standing(), k.leads.hidden()], [{ state: 'leads', lead: chat }, undefined]);
  k.pass(SHOWN);
  assert.equal(k.leads.standing(), undefined);
});

// Holds brigade-panel C217.
test("GRIM-859: a guest's start reaches the chat as the guest's, with a line and with none", async t => {
  for (const [line, args] of [[LINE, `${guestPressed(GUEST)}${LINE}`], [undefined, `${guestPressed(GUEST)}start a head chef`]] as const) {
    const k = kitchen(t);
    const { chat } = await started(k, { line }, { guest: GUEST, signal: new AbortController().signal });
    k.chats.note(windowOf('1'), chat, { canLead: true });
    assert.deepEqual(k.asks.here(windowOf('1'), chat, { session: chat, canLead: true, asks: true }), { lead: true, args });
    t.mock.timers.reset();
  }
});

// Holds brigade-panel C213, brigade-panel C219.
test('GRIM-859: until the window is claimed no page starts another, and a ticket is good once', async t => {
  const k = kitchen(t);
  const [{ key }] = await k.keys();
  const [first, second] = [k.leads.start(k.page, { folder: key }, {}), k.leads.start(k.page, { folder: key }, {})];
  const other = {};
  const [theirs] = await k.keys(other);
  assert.deepEqual([await second, await k.leads.start(other, { folder: theirs.key }, {})], [{ refused: NEW_LEAD_REFUSALS.opening }, { refused: NEW_LEAD_REFUSALS.opening }]);
  assert.equal(k.opened.length, 1);
  for (const ticket of [undefined, '', 'x', 7]) assert.equal(k.claim(ticket === undefined ? null : ticket).holder, undefined);
  assert.ok(k.claim().holder);
  assert.deepEqual(await first, { state: 'open' });
  assert.equal(k.claim().holder, undefined, 'used');
  const again = k.leads.start(k.page, { folder: key }, {});
  await until(() => k.opened.length === 2, 'the next window is asked for');
  assert.deepEqual(k.leads.standing(), { state: 'open' }, 'the window before is told of until the next one is there');
  assert.ok(k.claim().holder, 'a press after that is a new wish');
  assert.deepEqual(await again, { state: 'open' });
});

// Holds brigade-panel C214, brigade-panel C219.
test('GRIM-859: with no window in time this computer gets the command for 10 minutes, and a phone gets none and its ticket is dropped', async t => {
  const k = kitchen(t);
  const tried = async (from: Parameters<typeof k.press>[1]) => {
    const before = k.opened.length;
    const answer = k.press({}, from);
    await until(() => k.opened.length > before, 'a window is asked for');
    k.pass(20_000);
    return answer;
  };
  const given = await tried({});
  assert.ok('command' in given && given.command.includes(k.opened[0]));
  assert.equal(k.leads.standing(), undefined, 'no page is told of the command');
  k.pass(TICKET_MS - 20_001);
  assert.ok(k.claim().holder, 'pasted in time');
  assert.deepEqual(k.leads.standing(), { state: 'open' });

  await tried({});
  k.pass(TICKET_MS);
  assert.equal(k.claim().holder, undefined, 'run out');
  await tried({});
  await tried({});
  assert.equal(k.claim(k.opened.at(-2)).holder, undefined, 'only the newest ticket is good');
  assert.deepEqual(await tried({ guest: GUEST, signal: new AbortController().signal }), { refused: NEW_LEAD_REFUSALS.noWindow });
  assert.equal(k.claim().holder, undefined);
});

// Holds brigade-panel C214, brigade-panel C220.
test('GRIM-859: a window that comes is looked at again, so what changed since the press counts', async t => {
  const k = kitchen(t);
  const answer = k.press();
  await until(() => k.opened.length === 1, 'a window is asked for');
  k.pass(20_000);
  assert.ok('command' in (await answer));
  k.says.run = NEW_LEAD_REFUSALS.terminalServers;
  assert.deepEqual(k.claim().told, [{ brigade: 'refused', message: `${NEW_LEAD_REFUSALS.terminalServers}${NEXT_LINE}${NEW_LEAD_REFUSAL_NEXTS.terminalServers}` }]);
  delete k.says.run;
  assert.equal(k.claim().holder, undefined, 'its ticket is used');
  const later = k.press();
  await until(() => k.opened.length === 2, 'another window is asked for');
  k.says.more = ['--settings', 'off'];
  const [run] = k.claim().told;
  assert.deepEqual(run.brigade === 'run' && run.args.slice(2), k.says.more, 'it runs what the second look says');
  assert.deepEqual(await later, { state: 'open' });
  const second = k.press();
  await until(() => k.opened.length === 3, 'the next window is asked for');
  k.trusted.delete(k.lantern);
  k.claim();
  assert.deepEqual(await second, { refused: NEW_LEAD_REFUSALS.untrusted });
  assert.equal(k.leads.windows(), 1, 'the refused ones count for none');
});

// Holds brigade-panel C208, brigade-panel C214.
test('GRIM-859: an opener that fails gives the command, is told of by its code alone, and holds up no later start', async t => {
  let fails = true;
  const opened: string[] = [];
  const open = async (_: readonly string[], ticket: string) => {
    opened.push(ticket);
    if (fails) throw Object.assign(new Error(join(work, 'maria')), { code: 'EACCES' });
    return true;
  };
  const k = kitchen(t, { terminals: { open, command: ticket => ['node', ticket] } });
  assert.ok('command' in (await k.press()));
  const [[what, problem]] = k.failed as [string, NodeJS.ErrnoException][];
  assert.deepEqual([what, problem.code, String(problem).includes('maria')], ['new lead window', 'EACCES', false]);
  fails = false;
  const next = k.press();
  await until(() => opened.length === 2, 'the next window is asked for');
  assert.ok(k.claim(opened[1]).holder);
  assert.deepEqual(await next, { state: 'open' });
});

// Holds brigade-panel C218.
test('GRIM-859: a look at Claude Code that breaks holds up no later start', async t => {
  const k = kitchen(t);
  const [{ key }] = await k.keys();
  k.says.problem = new Error('broken');
  await assert.rejects(k.leads.start(k.page, { folder: key }, {}), k.says.problem);
  delete k.says.problem;
  await started(k);
});

// Holds brigade-panel C214.
test('GRIM-859: the 20 seconds count from the press, so a slow look at the version still leaves the page its answer', async t => {
  const k = kitchen(t);
  const [{ key }] = await k.keys();
  k.says.slow = 15_000;
  const answer = k.leads.start(k.page, { folder: key }, {});
  await until(() => k.opened.length === 1, 'a window is asked for');
  k.pass(5_000);
  assert.ok('command' in (await answer));
});

// Holds brigade-panel C215.
test('GRIM-859: the end of an older window says nothing of the newer one', async t => {
  const k = kitchen(t);
  const first = await started(k);
  k.leading.add(first.chat);
  assert.deepEqual(k.leads.standing(), { state: 'leads', lead: first.chat });
  const second = await started(k);
  first.holder!.ended();
  assert.equal(k.leads.windows(), 2);
  assert.deepEqual([k.leads.standing(), k.leads.hidden(), k.rung()], [{ state: 'open' }, second.chat, second.chat]);
});

// Holds brigade-panel C217.
test('GRIM-859: a phone that goes takes its ticket along, and the ask that no chat has fetched', async t => {
  const k = kitchen(t);
  const [early, late] = [new AbortController(), new AbortController()];
  const answer = k.press({}, { guest: GUEST, signal: early.signal });
  await until(() => k.opened.length === 1, 'a window is asked for');
  early.abort();
  assert.equal(k.claim().holder, undefined);
  assert.deepEqual(await answer, { refused: NEW_LEAD_REFUSALS.noWindow });
  const { chat } = await started(k, {}, { guest: GUEST, signal: late.signal });
  assert.equal(k.rung(), chat);
  late.abort();
  assert.equal(k.rung(), undefined);
});

// Holds brigade-panel C215.
test('GRIM-859: a window that does not lead in 2 minutes, or closes first, is told of for 10 minutes', async t => {
  const k = kitchen(t);
  const { chat, holder } = await started(k);
  k.pass(LATE - 1);
  assert.deepEqual([k.leads.standing(), k.rung()], [{ state: 'open' }, chat], 'its chat is asked for as long');
  k.pass(1);
  assert.deepEqual([k.leads.standing(), k.leads.hidden(), k.rung()], [{ state: 'late' }, undefined, undefined], 'and its chat is on the list by now');
  k.pass(SHOWN - 1);
  assert.deepEqual(k.leads.standing(), { state: 'late' });
  k.leading.add(chat);
  assert.deepEqual(k.leads.standing(), { state: 'leads', lead: chat });
  holder!.left();
  assert.equal(k.leads.standing(), undefined, 'it led');

  const second = await started(k);
  second.holder!.ended();
  assert.deepEqual([k.leads.standing(), k.rung()], [{ state: 'closed' }, undefined]);
  k.pass(SHOWN);
  assert.equal(k.leads.standing(), undefined);
});

// Holds brigade-panel C216.
test('GRIM-859: the end of the service ends no window, and leaves no ticket', async t => {
  const opening = kitchen(t);
  const coming = opening.press();
  await until(() => opening.opened.length === 1, 'a window is asked for');
  opening.leads.close();
  assert.equal(opening.claim().holder, undefined, 'its ticket went too');
  await coming;
  t.mock.timers.reset();
  const k = kitchen(t);
  const { told, holder } = await started(k);
  holder!.started(7);
  k.leads.close();
  assert.deepEqual(told.map(({ brigade }) => brigade), ['run', 'kept']);
  assert.equal(k.leads.standing(), undefined);
});

// Holds brigade-panel C210, brigade-panel C218, brigade-panel C220.
test('GRIM-859: the program, arguments, folder and environment of the window', async t => {
  const root = join(work, 'window');
  const [home, bin, folder] = ['home', join('home', 'bin'), 'lantern'].map(name => join(root, name));
  for (const made of [root, home, bin, folder]) mkdirSync(made);
  // The service's own folder, which the program is not in.
  const own = join(root, 'own');
  const isWindows = process.platform === 'win32';
  const put = (at: string) => {
    const file = join(at, isWindows ? 'claude.exe' : 'claude');
    if (isWindows) copyFileSync(process.execPath, file);
    else writeFileSync(file, '#!/bin/sh\n');
    chmodSync(file, 0o755);
    return file;
  };
  const program = put(bin);
  const kept = { PATH: process.env.PATH, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, [MEMBER_VARIABLE]: process.env[MEMBER_VARIABLE] };
  t.after(() => {
    for (const [name, value] of Object.entries(kept)) value === undefined ? delete process.env[name] : (process.env[name] = value);
  });
  process.env.PATH = bin;
  delete process.env.CLAUDE_CONFIG_DIR;
  process.env[MEMBER_VARIABLE] = 'someone';
  const trust = (entry: object) => writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: true, ...entry } } }));
  trust({ enabledMcpjsonServers: ['approved'] });
  let version = '2.1.332 (Claude Code)';
  const claude = claudeWindow(home, async () => ({ exitCode: 0, stdout: version, stderr: '' }) as never);
  assert.deepEqual([claude.trusts(folder), claude.trusts(home)], [true, false]);
  assert.equal(await claude.refusal(own), undefined, 'one below the home folder is found');
  const run = () => {
    const given = claude.run(folder, 'the-id');
    return 'refused' in given ? assert.fail(given.refused) : given;
  };
  const copy = testRoot(home);
  const ends = [...(copy === undefined ? [] : ['--plugin-dir', copy]), '--remote-control', 'head chef', '--name', 'head chef'];
  const { env, ...rest } = run();
  assert.deepEqual(rest, { program, args: ['--session-id', 'the-id', ...ends], cwd: folder });
  assert.deepEqual([env[MEMBER_VARIABLE], env.CLAUDE_CODE_DISABLE_AGENT_VIEW, env.PATH], [undefined, '1', bin]);

  // The branch's own settings approve one too, which counts for nothing.
  writeFileSync(join(folder, '.mcp.json'), JSON.stringify({ mcpServers: { approved: {}, other: {} } }));
  mkdirSync(join(folder, '.claude'));
  writeFileSync(join(folder, '.claude', 'settings.json'), JSON.stringify({ enableAllProjectMcpServers: true }));
  assert.deepEqual(run().args, ['--session-id', 'the-id', '--settings', '{"disabledMcpjsonServers":["other"]}', ...ends]);
  writeFileSync(join(folder, '.mcp.json'), 'no JSON');
  assert.deepEqual(claude.run(folder, 'the-id'), { refused: NEW_LEAD_REFUSALS.terminalServers });

  version = '2.0.0 (Claude Code)';
  assert.equal(await claude.refusal(own), NEW_LEAD_REFUSALS.claudeOld);
  rmSync(program);
  process.env.PATH = [folder, bin].join(delimiter);
  put(folder);
  assert.equal(await claude.refusal(folder), NEW_LEAD_REFUSALS.claudeProgram, 'one inside the picked folder is none');
});
