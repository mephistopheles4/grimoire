// The stop tool (issue 516; ADR 0016). brigade/stop.ts holds its envelope and its
// words with no engine import. The tool stops a member through the Brigade service,
// by the member and not a job id (docs/spec/0043-brigade-claude-on-acp.md, S7.2).
// brigade/register.tsx wires the tool to the engine, and the later tests here
// read its text for that wiring, and for what the mod must no longer hold: a
// removal command (but for ADR 0078's one), a window, the typed cleanup commands, or the other package's name.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { ENVELOPE } = await import('../brigade/stop.ts');

test('C2: the engine\'s own fields are left out of a tool\'s input', () => {
  assert.ok(ENVELOPE.includes('requestMeta') && ENVELOPE.includes('agentId'));
});

const register = fs.readFileSync(new URL('../brigade/register.tsx', import.meta.url), 'utf8');
const between = (from, to) => {
  const a = register.indexOf(from);
  const b = register.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `${from} .. ${to}`);
  return register.slice(a, b);
};
// The statements of a slice: each line trimmed, comments and blank lines left out.
const live = text => text.split('\n').map(l => l.trim()).filter(l => l !== '' && !l.startsWith('//'));

test("C2, 0043 S7.2: the stop tool refuses a subagent, keeps its guards, and past them stops the card's member through the service's stop, by its id: it reads no session file and runs nothing", () => {
  const stop = between('async function stopBackground', '// end stopBackground');
  // Every live line, in order, up to each refusal's fixed rule: no guard can be commented out and no exit added.
  const lines = live(stop).map(l => l.replace(/return refuseStop\(.*\)$/, 'return refuseStop(…)'));
  assert.deepEqual(lines, [
    'async function stopBackground($: EngineInterface, e: Record<string, unknown>) {',
    'if (e.agentId !== undefined) return refuseStop(…)',
    'const input = Object.fromEntries(Object.entries(e).filter(([k]) => !STOP_ENVELOPE.includes(k)))',
    'if (!rulesAllowTool(await $.tool.check({ tool: STOP_NAME, input }))) return refuseStop(…)',
    'if (!(await offered($))) return refuseStop(…)',
    'leads($)',
    'const { title } = input',
    "if (Object.keys(input).some(k => k !== 'title') || typeof title !== 'string') return refuseStop(…)",
    'const card = (await read($, roster)).cards.find(c => c.title === oneLine(title, 80))',
    'if (card === undefined) return refuseStop(…)',
    'if (membersUnread) return refuseStop(…)',
    'const member = memberOf(card, members, await $.clock.now())',
    'if (member === undefined && card.bgId !== undefined && !isMemberId(card.bgId)) return refuseStop(…)',
    'if (member === undefined) return refuseStop(…)',
    'if (!(await hostTold($))) return refuseStop(…)',
    "const server = await $.mcp.connect('brigade').catch(() => undefined)",
    'if (server === undefined || !server.isConnected) return refuseStop(…)',
    "const answer = await Promise.resolve($.mcp.call(server.server, 'stop', { member: member.id })).catch(() => undefined)",
    'const text = (answer?.content as { text?: unknown }[] | undefined)?.[0]?.text',
    "if (answer === undefined || typeof text !== 'string') return { ...STOP_UNKNOWN }",
    'if (answer.isError !== true) return { result: oneLine(text, 200) }',
    'const refused = engineAnswer(answer)',
    "if (refused === undefined || !('refused' in refused)) return { ...STOP_UNKNOWN }",
    'return refuseStop(…)',
    '}',
  ]);
  // Each refusal's rule is a fixed string, or the service's own, and so is its next step: no typed value reaches either.
  for (const l of live(stop)) if (l.includes('refuseStop(')) assert.match(l, /return refuseStop\((?:'[^'$]*'|"[^"$]*"|PANE_CLOSED|RULES_RULE|OFFER_RULE|BG_ONLY|NOT_CONNECTED\.refused|refused\.refused), (?:[A-Z_]+|'[^'$]*'|"[^"$]*"|NOT_CONNECTED\.next|refused\.next \?\? [A-Z_]+)\)$/, l);
  assert.ok(!/["'`]rm["'`]/.test(stop), 'no claude rm');
  assert.doesNotMatch(stop, /askService|readSessions|\.run\(/);
  const handler = between("on('tool.call', { tool: STOP_NAME }", "on('tool.call', { tool: CONTEXT_NAME }");
  assert.match(handler, /return await stopBackground\(\$, e as unknown as Record<string, unknown>\)/);
  assert.match(handler, /\}\)\.catch\(\(\) => \(\{ deny: 'stop_background_session refused: /);
});

test('543 C8: the start tool refuses a subagent before anything, runs every other guard in its own turn', () => {
  const start = between('async function startBackground', '// end startBackground');
  const lines = live(start.slice(0, start.indexOf('async function startRun'))).map(l => l.replace(/return refuseStart\(.*\)$/, 'return refuseStart(…)'));
  // Every live line, in order: the cheap refusal, then one queued turn that holds each guard.
  assert.deepEqual(lines, [
    'async function startBackground($: EngineInterface, e: Record<string, unknown>, signal: AbortSignal, progress: StartProgress) {',
    'if (e.agentId !== undefined) return refuseStart(…)',
    'const input = Object.fromEntries(Object.entries(e).filter(([k]) => !STOP_ENVELOPE.includes(k)))',
    'const done = await startTurn(async () => {',
    'if (signal.aborted) return refuseStart(…)',
    'if (!rulesAllowTool(await $.tool.check({ tool: START_NAME, input }))) return refuseStart(…)',
    'if (!(await offered($))) return refuseStart(…)',
    'leads($)',
    'const checked = checkInputs(input)',
    "if ('why' in checked) return refuseStart(…)",
    'const leadId = await askLeadId($)',
    "if (typeof leadId === 'object') return refuseStart(…)",
    'if (leadId === undefined) return refuseStart(…)',
    'const at = await where($)',
    "const sessions = 'error' in at ? undefined : await readSessions(at.config, sessionIo($))",
    "return startRun($, checked.value, leadId, 'error' in at ? '' : at.config, sessions, progress)",
    '})',
    "return 'answered' in done ? await done.answered : done",
    '}',
  ]);
  for (const l of live(start.slice(0, start.indexOf('async function startRun')))) if (l.includes('refuseStart(')) assert.match(l, /return refuseStart\((?:'[^'$]*'|"[^"$]*"|PANE_CLOSED|RULES_RULE|OFFER_RULE|NOT_CONNECTED\.refused|checked\.why), (?:[A-Z_]+|'[^'$]*'|NOT_CONNECTED\.next|answer\.next \?\? [A-Z_]+)\)$/, l);
  const handler = between("on('tool.call', { tool: START_NAME }", "on('tool.call', { tool: CONTEXT_NAME }");
  assert.match(handler, /startBackground\(\$, e as unknown as Record<string, unknown>, next\.signal, progress\)/, "the handler passes the call's own signal");
  // The service checks and starts the member; its order is tested in brigade/service/acp.test.mjs.
  const run = start.slice(start.indexOf('async function startRun'));
  const order = ['tried: [...attempted]', 'hostTold($)', 'attempted.add(', 'progress.ran = true', "askService($, 'start'"];
  const at = order.map(s => run.indexOf(s));
  assert.ok(at.every(n => n >= 0), `a step is missing: ${order.filter((s, k) => at[k] < 0)}`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), 'the steps are out of order');
  // Issue 579: the start reads no store and holds no list check.
  assert.doesNotMatch(run, /\$\.store\.get|listed\(/);
});

test('C1, C2: the mod holds no window, no cleaner, no archive hook and no typed cleanup command', () => {
  for (const gone of ['doneWindow', 'pinnedCleaner', 'cleanupTargets', 'ARCHIVE_TOOL', 'archive_session', 'clean_up', 'CLEAN_TOOL', 'isDoneCommand', 'isCleanerCommand', 'cleaner-path', 'CLEANER_KEY', 'bindJoined']) {
    assert.ok(!register.includes(gone), `register.tsx still holds ${gone}`);
  }
  assert.ok(!fs.existsSync(new URL('../brigade/cleanup.ts', import.meta.url)));
  assert.ok(!fs.existsSync(new URL('../brigade/gate.ts', import.meta.url)));
  // The cleaner's home read is gone, and so is the folders list's (issue 579): the one
  // home-folder read left finds the Brigade service's records (spec 0017, S5.7); the other
  // finds the owner's own gh folder for the pane's gh runs (GRIM-204).
  const reads = register.split('\n').filter(line => /\$\.env\.get\('(?:HOME|USERPROFILE)'\)/.test(line));
  assert.deepEqual(reads.map(line => line.trim().split('(')[0]), ['const folder = recordsFolder', 'const home = windows ? await $.env.get']);
});

test('C2: brigade/ holds no removal command text, but for the one a failed start takes its worktree back with', () => {
  const dir = new URL('../brigade/', import.meta.url);
  const files = fs.readdirSync(dir, { recursive: true }).filter(f => /\.(?:ts|tsx)$/.test(f) && !/\.test\./.test(f) && !f.startsWith('types'));
  assert.ok(files.length > 5);
  // ADR 0078: the one removal, unforced, of the worktree of a start that failed before any prompt, and of its branch while that has not moved. Each stands once, in this file alone.
  const TAKE_BACK = ["const removed = await git(folder, ['-c', 'status.showUntrackedFiles=all', 'worktree', 'remove', worktree], FILES_MS)", "(await git(folder, ['update-ref', '-d', branch, base]))"];
  for (const f of files) {
    let text = fs.readFileSync(new URL(f.replace(/\\/g, '/'), dir), 'utf8');
    if (f.replace(/\\/g, '/') === 'service/worktree.ts') {
      for (const allowed of TAKE_BACK) {
        assert.equal(text.split(allowed).length, 2, `the removal ADR 0078 allows, as it was reviewed: ${allowed}`);
        text = text.replace(allowed, '');
      }
    }
    for (const bad of ['worktree remove', 'branch -d', 'branch -D', "'-D'", '--force', 'claude rm', "'rm'", 'read_cleanup', 'brigade done', 'brigade cleaner']) assert.ok(!text.includes(bad), `${f}: ${bad}`);
    assert.doesNotMatch(text, /'worktree',\s*'remove'|'branch',\s*'-[dD]'|'update-ref',\s*'-d'/, `${f}: a removal as an argument list`);
  }
});

test('579 C3, C4: register.tsx holds none of the folder list\'s names, and its only startFolders mentions are the two in the guarded clear', () => {
  for (const gone of ['FOLDERS_KEY', 'FOLDERS_REPLIES', 'foldersCommand', 'isFoldersCommand', 'folderTurn', 'foldering', 'parseFolders', 'NOT_LISTED', 'brigade folders']) {
    assert.ok(!register.includes(gone), `register.tsx still holds ${gone}`);
  }
  assert.equal([...register.matchAll(/startFolders/g)].length, 2);
});
