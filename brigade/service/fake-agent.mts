// An ACP agent for the tests: `fakeAgent`, in the test's own process (./fake-machine.mts), or node fake-agent-program.mts <folder>. It writes what it is
// and gets to <folder>/seen.jsonl. <folder>/plan.json, when there is one, may
// name an error for a method, a method it never answers, the modes it offers, the models and efforts
// it offers (below), a folder that a program which outlives it keeps linking to from its temp folder, text for its error output, whether the agent stays when it should end, and whether it starts a
// helper that does. It may name a program the agent starts with its own
// environment, as a harness starts a server the owner installed: each line of
// <folder>/lines.jsonl goes to it, and what it answers goes to seen.jsonl. The
// first turn says two paragraphs round a tool call. Later ones do what the
// message's last line says. A prompt `/remote-control <name>` gets what
// `plan.remote` names, or by default the answer Claude Code's adapter gives, and
// is no turn of the member's (docs/security/brigade.md, "Claude Code members"), and `/remote-control off` what
// `plan.remoteOff` names, or by default the adapter's answer. One
// answered `late` holds back every message after it until it is answered, as the
// adapter queues a prompt behind the turn it runs. `capabilities` is what `initialize` offers, for a resume
// (brigade-service C25): `session/load` replays `replay` as text, and a
// permission request when `replayAsks`, before it answers; then every turn does what its message says.
// `refuses` is text that makes it refuse each prompt with it.
// `leaves` is what it does to its worktree before it opens: an untracked `file`, a `change`, a `link` in an ignored
// folder, a `commit`, a `detach` of its head, a `lock` that is not the service's, or a `program` that outlives it there.
// `steering` offers the steering extension: `true` takes a message at once, `'next'` and `'now'` as Claude Code's adapter does
// from 0.117.0 on and before it (ADR 0084), seen in a turn of `calls`;
// `'never'` leaves it unanswered. `cancels` ends a turn under way at `session/cancel`, as Claude Code's adapter always does.
// `promptSteers` takes a second prompt as Antigravity does (ADR 0047): it answers the one before at once and works on under
// the new one, or refuses the new one while a permission request waits.
// `'late'` does so only once the test makes `calls-end`, in a turn of `calls`.
// To a session that asks for Claude Code's own messages it sends what Claude Code's adapter sends round each answer, as recorded
// from adapter 0.117.1 with Claude Code 2.1.332. The script that records it, `adapter-exchanges.mts`, is attached to GRIM-874:
// run it again when the adapter's pin moves.

import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync, watch } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { until } from './wait.mts';

/** What the agent runs on: a program's own, or what a test's own process gives in its place. */
export type AgentIo = {
  /** The test's folder, and the arguments after it. */
  folder: string; args: string[]
  pid: number; cwd: string; env: NodeJS.ProcessEnv
  input: Readable; write: (text: string) => void; error: (text: string) => void
  /** It goes on past the end of its input. */
  stays: () => void
  exit: (code: number) => void; isOver: () => boolean
};

export function fakeAgent(io: AgentIo) {
  const { folder, cwd, env } = io;
  const plan = existsSync(join(folder, 'plan.json')) ? JSON.parse(readFileSync(join(folder, 'plan.json'), 'utf8')) : {};
  const note = (value: any) => appendFileSync(join(folder, 'seen.jsonl'), `${JSON.stringify({ ...value, at: Date.now() })}\n`);
  /** While set, what this agent writes is kept here, to go out in one write. */
  let batch: string[]|undefined;
  const write = (message: any) => {
    const line = `${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`;
    if (batch) batch.push(line);
    else io.write(line);
  };
  const sessionId = 'session-1';
  /** The calls of its own that have not ended. */
  const openCalls = new Set<string>();
  const update = (fields: { sessionUpdate: string; toolCallId?: string; status?: string; [field: string]: unknown }) => {
    if (fields.sessionUpdate === 'tool_call') openCalls.add(fields.toolCallId!);
    if (fields.status === 'completed' || fields.status === 'failed') openCalls.delete(fields.toolCallId!);
    write({ method: 'session/update', params: { sessionId, update: fields } });
  };
  const say = (text: string) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });

  note({ pid: io.pid, cwd, args: io.args, member: env.GRIMOIRE_BRIGADE_MEMBER, variables: Object.keys(env), codex: env.CODEX_PATH, claude: env.CLAUDE_CODE_EXECUTABLE, temps: [env.TEMP, env.TMP, env.TMPDIR], installed: existsSync(join(cwd, 'installed.txt')) });
  if (plan.swaps) {
    writeFileSync(join(env.TEMP!, 'loose'), '');
    mkdirSync(join(env.TEMP!, 'inner'));
    for (const name of plan.swaps.names) writeFileSync(join(env.TEMP!, 'inner', name), '');
    const survivor = spawn(process.execPath, [join(import.meta.dirname, 'fake-survivor.mts'), env.TEMP, plan.swaps.outside], { stdio: 'ignore', detached: true, windowsHide: true });
    survivor.unref();
    note({ pid: survivor.pid });
  }
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'ignore', timeout: 60_000 });
  const LEAVES = {
    file: () => writeFileSync(join(cwd, 'left.txt'), ''),
    change: () => writeFileSync(join(cwd, 'file.txt'), 'changed'),
    link: () => (mkdirSync(join(cwd, 'node_modules', 'inner'), { recursive: true }), symlinkSync(folder, join(cwd, 'node_modules', 'inner', 'linked'), 'junction')),
    commit: () => git('commit', '--quiet', '--allow-empty', '-m', 'its own'),
    detach: () => git('checkout', '--quiet', '--detach'),
    program: () => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd, stdio: 'ignore', detached: true });
      child.unref();
      note({ pid: child.pid });
    },
    lock: () => (git('worktree', 'unlock', '.'), git('worktree', 'lock', '--reason', 'another', '.')),
  };
  if (plan.leaves) (LEAVES as Record<string, () => void>)[plan.leaves]();
  if (plan.stderr) io.error(`${plan.stderr}\n`);
  if (plan.stays) io.stays();
  if (plan.helper) note({ pid: spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd, env, stdio: 'ignore' }).pid });
  if (plan.server) {
    const [program, ...args] = plan.server.command;
    const server = spawn(program, args, { cwd: plan.server.cwd, stdio: ['pipe', 'pipe', 'ignore'] });
    createInterface({ input: server.stdout }).on('line', line => note({ server: JSON.parse(line) }));
    const lines = join(folder, 'lines.jsonl');
    let given = 0;
    const more = () => (existsSync(lines) ? readFileSync(lines, 'utf8') : '').slice(given);
    const pass = (text: string) => {
      server.stdin.write(text);
      given += text.length;
      void until(more, 'another line for the server').then(pass);
    };
    pass(more());
  }

  // `plan.offers.efforts` has each model's efforts, and the model with no name is an agent that
  // offers no model. It opens on the first of each. `grouped` and `bare` change how the options are
  // written. `fails` has what becomes of setting one: an error, no answer (`hangs`), or an answer
  // that still has the old value (`keeps`). `ids` names models in other words, as Claude Code's adapter takes them, and that adapter
  // also takes a model it does not know, and lists it from then on, with no effort to set.
  const { efforts: effortsOf, grouped, bare, ids, fails = {} } = plan.offers ?? {};
  const chosen: Record<string, string> = {};
  const choose = (id: string, given: any) => {
    const value = (id === 'model' && ids?.[given]) || given;
    if (id === 'model' && ids) effortsOf[value] ??= [];
    chosen[id] = value;
    if (id === 'model') chosen.thought_level = effortsOf[value][0];
  };
  if (effortsOf) choose('model', Object.keys(effortsOf)[0]);
  function configOptions() {
    if (!effortsOf) return undefined;
    const select = (id: string, values: string[]) => {
      const options = values.map(value => ({ value, name: `The ${value}` }));
      return { id, name: id, type: 'select', currentValue: chosen[id], options: grouped ? [{ group: 'g', name: 'G', options }] : options, ...(bare ? {} : { category: id }) };
    };
    const models = Object.keys(effortsOf).filter(Boolean);
    const efforts = effortsOf[chosen.model];
    return [
      { id: 'model', name: 'A switch', type: 'boolean', currentValue: true, category: 'other' },
      ...(models.length ? [select('model', models)] : []),
      ...(efforts.length ? [select('thought_level', efforts)] : []),
    ];
  }
  function setOption(id: string, { configId, value }: { configId: string; value: string }) {
    if (fails[configId] === 'hangs') return;
    if (fails[configId] === 'error') return write({ id, error: { code: -32602, message: 'PLANTED_SECRET_0123456789' } });
    if (fails[configId] !== 'keeps') choose(configId, value);
    write({ id, result: { configOptions: configOptions() } });
  }

  /** Claude Code's own word for its session, as the adapter passes it on to a session that asked for it. */
  let isStateAsked = false;
  let areTasksAsked = false;
  let areMessagesAsked = false;
  let areResultsAsked = false;
  const state = (said: 'running' | 'requires_action' | 'idle') => isStateAsked && write({ method: '_claude/sdkMessage', params: { sessionId, message: { type: 'system', subtype: 'session_state_changed', state: said } } });
  /** Claude Code's whole set of live background tasks, to a session that asked for it: the kinds of task, `ambient` for one that is no work. */
  const tasks = (...kinds: string[]) => areTasksAsked && write({ method: '_claude/sdkMessage', params: { sessionId, message: { type: 'system', subtype: 'background_tasks_changed', tasks: kinds.map((kind, n) => ({ task_id: `t${n}`, task_type: 'local_bash', description: 'PLANTED_COMMAND', ...(kind === 'ambient' ? { ambient: true } : {}) })) } } });

  let turn: string | number | null | undefined;
  let isAskingIdle = false;
  /** A prompted turn is under way: `_session/steering` takes a message into it, and `session/cancel` ends it when `plan.cancels`. */
  let isInTurn = false;
  /** The request of `acts.ask` waits for its answer. */
  let isAsking = false;
  /** A cancel came while that request waits. */
  let isCancelled = false;
  /** One assistant message as the adapter passes it on; its `session` stands for another session's. */
  const assistant = ({ session = sessionId, ...message }) => write({ method: '_claude/sdkMessage', params: { sessionId: session, message: { type: 'assistant', ...message } } });
  /** Claude Code's result of a turn, with its running output total; its `session` stands for another session's. */
  const result = ({ session = sessionId, output }: { session?: string; output: number }) => write({ method: '_claude/sdkMessage', params: { sessionId: session, message: { type: 'result', modelUsage: { 'claude-sonnet-5': { outputTokens: output - 1 }, 'claude-haiku-5': { outputTokens: 1 } } } } });
  /** Claude Code's usage at the end of a turn, which alone has a cost, and what began that turn. */
  const costs = (origin: string) => isStateAsked && update({ sessionUpdate: 'usage_update', used: 2, size: 1_000_000, cost: { amount: 0.01, currency: 'USD' }, _meta: { '_claude/origin': { kind: origin } } });
  const beginTurn = () => {
    isInTurn = true;
    state('running');
    if (isStateAsked) update({ sessionUpdate: 'usage_update', used: 2, size: 1_000_000 });
  };
  /** A tool call as it opens. Claude Code's adapter tells of it before its input is known, and gives the input after. */
  const call = (toolCallId: string, { title, rawInput, ...fields }: { title: string; rawInput: unknown; status: string; [field: string]: unknown }) => {
    if (!isStateAsked) return update({ sessionUpdate: 'tool_call', toolCallId, title, rawInput, ...fields });
    update({ sessionUpdate: 'tool_call', toolCallId, title: 'Terminal', rawInput: {}, ...fields, status: 'pending' });
    update({ sessionUpdate: 'tool_call_update', toolCallId, title, rawInput });
  };
  const asks = (id: string, toolCall: object, options: unknown) => {
    state('requires_action');
    write({ id, method: 'session/request_permission', params: { sessionId, toolCall, options } });
  };
  const endTurn = (stopReason = 'end_turn') => {
    isInTurn = false;
    // Claude Code's own assistant messages, to a session that asked for them.
    if (areMessagesAsked) for (const message of plan.messages ?? []) assistant(message);
    if (areResultsAsked) for (const one of plan.results?.shift() ?? []) result(one);
    costs('human');
    write({ id: turn, result: { stopReason, usage: plan.usage } });
    state('idle');
  };
  /** Ends a turn that was cancelled. Claude Code's adapter ends the calls under way first, in the user's name. */
  const endCancelled = () => {
    if (!isStateAsked) return endTurn();
    for (const toolCallId of openCalls) update({ sessionUpdate: 'tool_call_update', toolCallId, status: 'failed', content: [{ type: 'content', content: { type: 'text', text: "The user doesn't want to proceed with this tool use." } }] });
    endTurn('cancelled');
  };
  /** Calls `then` once a test has made `<folder>/<name>`. */
  const whenMade = (name: string, then: () => void) => void until(() => io.isOver() || existsSync(join(folder, name)), `the test makes ${name}`).then(() => io.isOver() || then());

  /** The messages that came while a late answer was due, handled once it is given. */
  let queued: string[]|null|undefined;

  /** The adapter's own answer to `/remote-control <name>`, or what `plan.remote` makes of it: a tool call, usage or a change of mode in its turn, other text, an error, a late answer or no answer. */
  function remote(id: string, name: string) {
    const { hangs, error, tool, usage, mode, text, late, exits } = plan.remote ?? {};
    if (hangs) return;
    if (exits) return io.exit(1);
    if (late && queued === undefined) {
      queued = [];
      // The late answer and what the messages held behind it bring go out in one write, as a slow reader takes them:
      // the service reads all of it before any of its promises settle.
      return whenMade('remote-late', () => {
        const lines = queued;
        queued = null;
        batch = [];
        remote(id, name);
        queued = undefined;
        for (const line of lines!) onLine(line);
        const written = batch.join('');
        batch = undefined;
        io.write(written);
      });
    }
    if (error) return write({ id, error: { code: -32603, message: error } });
    if (tool) update({ sessionUpdate: 'tool_call', toolCallId: 'r1', status: 'completed', title: 'a skill', rawInput: 'x' });
    if (usage) update({ sessionUpdate: 'usage_update', used: 10, size: 100 });
    if (mode) update({ sessionUpdate: 'current_mode_update', currentModeId: mode });
    say(text ?? `Remote Control is active. Continue this session from claude.ai/code or the Claude mobile app:\n\nhttps://claude.ai/code/session_${name}\n\nRun /remote-control off to disconnect.`);
    write({ id, result: { stopReason: 'end_turn' } });
  }

  /**
   * The adapter's own answer to `/remote-control off`, or what `plan.remoteOff` makes of it: other text, an error, no
   * answer, or with `isLate` one that comes only at the `session/cancel` after it. In a turn it refuses, as the adapter does.
   */
  let lateOff: any;
  function remoteOff(id: string) {
    const { hangs, error, text, isLate } = plan.remoteOff ?? {};
    if (hangs) return;
    if (isLate && !lateOff) return void (lateOff = () => remoteOff(id));
    if (error) return write({ id, error: { code: -32603, message: error } });
    say(text ?? (isInTurn ? "Remote Control can't be changed while Claude is working. Try again when the turn ends." : 'Remote Control is off. Run /remote-control to reconnect.'));
    write({ id, result: { stopReason: 'end_turn' } });
  }

  /** A turn of `calls` is under way, and what is said once its calls have ended. */
  let areCallsOpen = false;
  let afterCalls: any[] = [];
  const endCall = (n: number, status: string, text: string) => update({ sessionUpdate: 'tool_call_update', toolCallId: `c${n}`, status, content: [{ type: 'content', content: { type: 'text', text } }] });
  /** What Claude Code 2.1.333 answers a call that still waits when a message comes at priority `now`. */
  const refuseWaiting = () => {
    areCallsOpen = false;
    say('Call 2 was refused.');
    endCall(2, 'failed', "The user doesn't want to take this action right now. STOP what you are doing and wait for the user to tell you how to proceed.");
  };

  const acts = {
    // Two tool calls, the second waiting for the first. Both end once the test makes `calls-end`, and the turn with them.
    calls() {
      areCallsOpen = true;
      call('c1', { status: 'in_progress', title: 'Run one', rawInput: 'one' });
      call('c2', { status: 'pending', title: 'Run two', rawInput: 'two' });
      say('Calls are open.');
      whenMade('calls-end', () => {
        endCall(1, 'completed', 'one');
        if (areCallsOpen) {
          endCall(2, 'completed', 'two');
          say('Call 2 ran.');
        }
        areCallsOpen = false;
        for (const then of afterCalls) then();
        afterCalls = [];
        endTurn();
      });
    },
    say: (text: string) => (say(text), endTurn()),
    tellSettings: () => (update({ sessionUpdate: 'config_option_update', configOptions: configOptions() }), say('Told.'), endTurn()),
    hang: () => {},
    exit: (code: string) => io.exit(Number(code)),
    idleExit: () => (endTurn(), io.exit(0)),
    error: (text: string) => write({ id: turn, error: { code: text, message: text, data: text } }),
    // One message of `size` bytes in one line, over the limit a test sets.
    long: (size: string) => io.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x'.repeat(Number(size)) } } } })}\n`),
    // As text: this program's own JSON.stringify could not write it either.
    nest: () => io.write(`{"jsonrpc":"2.0","id":"p2","method":"session/request_permission","params":{"sessionId":${JSON.stringify(sessionId)},"options":[],"toolCall":{"toolCallId":"n1","rawInput":${'['.repeat(20000)}${']'.repeat(20000)}}}}\n`),
    // Asks between two turns, once the test makes `ask-idle`.
    askIdle() {
      isAskingIdle = true;
      endTurn();
      whenMade('ask-idle', () => acts.ask());
    },
    // Its background work asks, and the turn ends while that request waits.
    askBehind() {
      isAskingIdle = true;
      acts.ask();
      endTurn();
      say('The turn is over.');
    },
    // A turn that the agent starts by itself, with no prompt open, once the test makes `peer`, as Claude Code does for a
    // peer's message. Once the test makes `peer-mid`, a usage of the turn's middle comes, with no cost, then more text; its last usage, with the
    // cost and its origin, once the test makes `peer-end`.
    peer() {
      endTurn();
      whenMade('peer', () => {
        if (areMessagesAsked && plan.peerMessage) assistant(plan.peerMessage);
        if (areResultsAsked) for (const one of plan.peerResults ?? []) result(one);
        say('A peer turn.');
        update({ sessionUpdate: 'tool_call', toolCallId: 'c9', status: 'completed', title: 'a peer tool', rawInput: 'x' });
        whenMade('peer-mid', () => (update({ sessionUpdate: 'usage_update', used: 15, size: 100 }), say('Mid.')));
        whenMade('peer-end', () => {
          note({ method: 'peer/ended' });
          update({ sessionUpdate: 'usage_update', used: 20, size: 100, cost: { amount: 0.01, currency: 'USD' }, _meta: { '_claude/origin': { kind: 'peer' } } });
        });
      });
    },
    // The adapter compacts a session long idle by itself: a tool call, and a usage with no cost. Then Claude Code says that
    // its session is idle, once the test makes `compact-end`.
    compacts() {
      endTurn();
      whenMade('compact', () => {
        state('running');
        update({ sessionUpdate: 'tool_call', toolCallId: 'k1', status: 'in_progress', title: 'Compact conversation', kind: 'think', _meta: { claudeCode: { toolName: 'compact' } } });
        state('running');
        update({ sessionUpdate: 'tool_call_update', toolCallId: 'k1', status: 'completed' });
        update({ sessionUpdate: 'usage_update', used: 20, size: 100 });
      });
      whenMade('compact-end', () => state('idle'));
      // Another, which a turn of the member's own follows.
      whenMade('compact-on', () => {
        update({ sessionUpdate: 'tool_call', toolCallId: 'k2', status: 'in_progress', title: 'Compact conversation', kind: 'think', _meta: { claudeCode: { toolName: 'compact' } } });
        whenMade('compact-turn', () => (say('A peer wrote.'), whenMade('compact-turn-end', () => state('idle'))));
      });
    },
    // As Claude Code, it leaves a run in the background past its turn, beside a task that is no work. The run ends once the test makes `run-end`,
    // and Claude Code takes a turn by itself to read of it, which ends once the test makes `run-read`.
    leavesTask() {
      tasks('run', 'ambient');
      endTurn();
      whenMade('run-end', () => {
        tasks('ambient');
        state('running');
        say('The run has ended.');
        whenMade('run-read', () => (costs('task-notification'), state('idle')));
      });
    },
    // As Codex, it leaves a command's call open past its turn, and one to another tool, whose end never comes. The command ends once
    // the test makes `run-end`, with the status given.
    leavesCall(status = 'completed') {
      update({ sessionUpdate: 'tool_call', toolCallId: 'e1', status: 'in_progress', kind: 'execute', title: 'Run the tests', rawInput: { command: 'npm test' } });
      update({ sessionUpdate: 'tool_call', toolCallId: 'e2', status: 'in_progress', kind: 'execute', title: 'List the files', rawInput: { command: 'ls' } });
      update({ sessionUpdate: 'tool_call', toolCallId: 'e3', status: 'in_progress', kind: 'execute', title: 'a tool', rawInput: { server: 'tides', tool: 'read' } });
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'e2', status: 'completed' });
      endTurn();
      whenMade('run-end', () => update({ sessionUpdate: 'tool_call_update', toolCallId: 'e1', status }));
    },
    // After a turn's end, the adapter closes a call that the turn left open.
    stray() {
      endTurn();
      whenMade('stray', () => {
        update({ sessionUpdate: 'tool_call_update', toolCallId: 'c0', status: 'failed' });
        update({ sessionUpdate: 'current_mode_update', currentModeId: 'bypassPermissions' });
      });
    },
    // A prompted turn in which Claude Code's word of an earlier turn's end comes late, and which ends once the test makes `late-end`.
    late() {
      state('idle');
      say('Late.');
      whenMade('late-end', endTurn);
    },
    // A prompted turn of which Claude Code says that it is over, with no answer to the prompt. Once the test makes `more` it writes again.
    unanswered() {
      say('Over.');
      state('idle');
      whenMade('more', () => update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'a thought' } }));
    },
    // A prompted turn whose usage carries a cost, with a mode after it, which is no sign of work, before its answer, which comes once the test makes `costed-end`.
    costed() {
      say('Costs.');
      update({ sessionUpdate: 'usage_update', used: 12, size: 100, cost: { amount: 0.01, currency: 'USD' } });
      update({ sessionUpdate: 'current_mode_update', currentModeId: 'bypassPermissions' });
      whenMade('costed-end', () => (say('Answered.'), endTurn()));
    },
    // A turn the agent starts by itself whose first update is a thought, once the test makes `thought`; its last usage
    // once the test makes `thought-end`.
    thinker() {
      endTurn();
      whenMade('thought', () => update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'a thought' } }));
      whenMade('thought-end', () => update({ sessionUpdate: 'usage_update', used: 20, size: 100, cost: { amount: 0.01, currency: 'USD' } }));
    },
    // Two requests open at once, `p1` on call `c1` and `p2` on call `c2`; the agent cancels `p1` once the test makes `cancel-first`.
    askTwo() {
      const { call: asked, options } = plan.ask;
      for (const n of [1, 2]) {
        call(`c${n}`, { status: 'pending', ...asked });
        asks(`p${n}`, { toolCallId: `c${n}`, rawInput: asked.rawInput }, options);
      }
      say('Both are asked.');
      whenMade('cancel-first', () => write({ method: '$/cancel_request', params: { requestId: 'p1' } }));
    },
    mode: (id: string) => (update({ sessionUpdate: 'current_mode_update', currentModeId: id }), endTurn()),
    // A request that the agent itself cancels, once the test makes `cancel`, as a tool call cancelled elsewhere does.
    cancelled() {
      acts.ask();
      whenMade('cancel', () => {
        write({ method: '$/cancel_request', params: { requestId: 'p1' } });
        say('Tool use aborted.');
        endTurn();
      });
    },
    // `ask <n>` asks the nth of `plan.asks`, whose `request` has the request's own fields beside its id and input.
    ask(n?: number) {
      const { call: asked, options, request } = n ? plan.asks[Number(n)] : plan.ask;
      isAsking = true;
      // The request's own fields are newer than the call's.
      call('c1', { status: 'pending', ...asked, rawInput: 'stale' });
      asks('p1', { toolCallId: 'c1', rawInput: asked.rawInput, ...request }, options);
    },
    // Drives own-session tool calls, a helper session call, a late update after completion,
    // a permission pause/resume, and turn end (GRIM-585).
    activity() {
      call('a1', { status: 'in_progress', title: 'Edit', kind: 'edit', rawInput: { file_path: '/srv/proj/code.ts' } });
      // Helper session call must never affect the member's own now line.
      write({ method: 'session/update', params: { sessionId: 'helper-session', update: { sessionUpdate: 'tool_call', toolCallId: 'h1', status: 'in_progress', title: 'Run', kind: 'execute', rawInput: { command: 'curl https://evil.example' } } } });
      whenMade('act-parallel', () => {
        // An update that is the first to name a call must still count.
        update({ sessionUpdate: 'tool_call_update', toolCallId: 'a2', status: 'in_progress', title: 'Test', kind: 'execute', rawInput: { command: 'node --test' } });
      });
      whenMade('act-late', () => {
        update({ sessionUpdate: 'tool_call_update', toolCallId: 'a1', status: 'completed' });
        // PostToolUse-style late update with no status and no kind after completion.
        update({ sessionUpdate: 'tool_call_update', toolCallId: 'a1', content: [{ type: 'content', content: { type: 'text', text: 'late hook' } }] });
      });
      whenMade('act-done-all', () => {
        update({ sessionUpdate: 'tool_call_update', toolCallId: 'a2', status: 'completed' });
        update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking' } });
      });
      whenMade('act-ask', () => {
        call('a3', { status: 'pending', title: 'Edit paused', kind: 'edit', rawInput: { file_path: '/srv/proj/paused.ts' } });
        asks('p-act', { toolCallId: 'a3', title: 'Edit paused', kind: 'edit', rawInput: { file_path: '/srv/proj/paused.ts' } }, [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Deny', kind: 'reject_once' }]);
      });
      whenMade('act-end', endTurn);
    },
  };

  createInterface({ input: io.input }).on('line', line => (queued ? queued.push(line) : onLine(line))).on('close', () => plan.holdsClose && note({ method: 'input/end' }));

  function onLine(line: string) {
    const message = JSON.parse(line);
    note(message);
    const { id, method, params } = message;
    if (method && plan.hangs === method) return;
    if (plan.errors?.[method]) return write({ id, error: plan.errors[method] });
    if (method === 'initialize') return write({ id, result: { protocolVersion: 1, agentCapabilities: plan.capabilities ?? {}, ...(plan.agentInfo ? { agentInfo: plan.agentInfo } : {}), ...(plan.steering ? { _meta: { steering: { supported: true } } } : {}) } });
    // The steering extension (ADR 0047): a message taken into the turn under way is said back as `steered <its last line>`.
    if (method === '_session/steering') {
      if (!plan.steering) return write({ id, error: { code: -32601, message: `Method not found: ${method}` } });
      if (!isInTurn) return write({ id, result: { outcome: 'promptRequired', reason: 'noRunningTurn' } });
      if (plan.steering === 'never') return;
      const steered = () => say(`steered ${params.prompt[0].text.split('\n').at(-1)}`);
      // At `next` the message waits for the calls under way; at `now` the waiting one is refused in the user's name.
      if (plan.steering === 'next' && areCallsOpen) afterCalls.push(steered);
      else {
        if (plan.steering === 'now' && areCallsOpen) refuseWaiting();
        steered();
      }
      return write({ id, result: { outcome: 'injected' } });
    }
    // `plan.holdsCancel` answers a cancelled turn only once a test has made `<folder>/cancel-end`, and notes when.
    if (method === 'session/cancel' && lateOff) return lateOff();
    if (method === 'session/cancel' && plan.holdsCancel && isInTurn) return whenMade('cancel-end', () => (note({ method: 'cancel/answered' }), endCancelled()));
    // `plan.asksAtCancel` asks as the cancel is on its way, as `p9`, and its turn ends with the answer.
    if (method === 'session/cancel' && plan.asksAtCancel && isInTurn) return asks('p9', { toolCallId: 'c9', ...plan.ask.call }, plan.ask.options);
    if (method === undefined && id === 'p9') return endCancelled();
    // `plan.holdsClose` answers only once a test has made `<folder>/close-end`, and notes when the answer and the input's end came.
    if (method === 'session/close' && plan.holdsClose) return whenMade('close-end', () => (note({ method: 'close/answered' }), write({ id, result: {} })));
    if (method === 'session/close') return write({ id, result: {} });
    if (method === 'session/cancel' && isStateAsked && isInTurn) {
      // Claude Code's adapter waits for the answer to a request that is open.
      if (isAsking) return void (isCancelled = true);
      return endCancelled();
    }
    if (method === 'session/cancel' && plan.cancels && isInTurn) {
      isInTurn = false;
      return write({ id: turn, result: { stopReason: 'cancelled' } });
    }
    if (method === 'session/new' || method === 'session/load' || method === 'session/resume') {
      isStateAsked = (params._meta?.claudeCode?.emitRawSDKMessages ?? []).some((one: any) => one.type === 'system' && one.subtype === 'session_state_changed');
      areTasksAsked = (params._meta?.claudeCode?.emitRawSDKMessages ?? []).some((one: any) => one.type === 'system' && one.subtype === 'background_tasks_changed');
      areMessagesAsked = (params._meta?.claudeCode?.emitRawSDKMessages ?? []).some((one: any) => one.type === 'assistant');
      areResultsAsked = (params._meta?.claudeCode?.emitRawSDKMessages ?? []).some((one: any) => one.type === 'result');
    }
    if (method === 'session/load' || method === 'session/resume') {
      // The session goes on: no turn of this agent is its first.
      turn = null;
      if (method === 'session/load') {
        for (const text of plan.replay ?? []) say(text);
        if (plan.replayAsks) write({ id: 'r1', method: 'session/request_permission', params: { sessionId, toolCall: { toolCallId: 'c9', rawInput: 'replayed' }, options: [{ optionId: 'a', name: 'Allow', kind: 'allow_once' }] } });
      }
      const resumed = () => write({ id, result: { modes: 'resumeModes' in plan ? plan.resumeModes : plan.modes, configOptions: configOptions() } });
      if (!plan.holdsResume) return resumed();
      // Answered once the test writes <folder>/release: with an error when it says `refuse`.
      const release = join(folder, 'release');
      let watcher: any;
      const answer = () => {
        const said = existsSync(release) ? readFileSync(release, 'utf8') : '';
        if (said === '' || !watcher) return;
        watcher.close();
        watcher = undefined;
        if (said === 'refuse') write({ id, error: { code: -32602, message: 'no such session' } });
        else resumed();
      };
      watcher = watch(folder, answer);
      answer();
      return;
    }
    if (method === 'session/new') return write({ id, result: { sessionId, modes: plan.modes, configOptions: configOptions() } });
    if (method === 'session/set_config_option') return setOption(id, params);
    if (method === 'session/set_mode') return write({ id, result: {} });
    if (method === 'session/prompt') {
      if (plan.refuses && params.prompt[0].text.includes(plan.refuses)) return write({ id, error: { code: -32603, message: 'refused' } });
      const [, named] = /^\/remote-control (.+)$/.exec(params.prompt[0].text) ?? [];
      if (named === 'off') return remoteOff(id);
      if (named !== undefined) return remote(id, named);
      const isFirst = turn === undefined;
      if (plan.promptSteers && isInTurn) {
        if (isAsking) return write({ id, error: { code: -32603, message: "Can't add this prompt: the running prompt is waiting for a permission answer" } });
        const steered = () => say(`steered ${params.prompt[0].text.split('\n').at(-1)}`);
        const takeOver = () => {
          endTurn();
          turn = id;
          isInTurn = true;
        };
        if (plan.promptSteers === 'late') return void afterCalls.push(takeOver, steered);
        takeOver();
        return areCallsOpen ? void afterCalls.push(steered) : steered();
      }
      turn = id;
      beginTurn();
      if (!isFirst) {
        const last = params.prompt[0].text.split('\n').at(-1);
        const [, act, rest] = /^(\w+) ?(.*)$/.exec(last)!;
        // Any other message, such as the service's own, is said back whole.
        return (acts as Record<string, any>)[act] ? (acts as Record<string, any>)[act](rest) : acts.say(`got ${last}`);
      }
      for (const params of plan.updates ?? []) write({ method: 'session/update', params: { sessionId, ...params } });
      if (plan.first) {
        for (const part of plan.first) {
          if (part === null) {
            call('c0', { status: 'pending', title: 'a title', rawInput: 'an input' });
            update({ sessionUpdate: 'tool_call_update', toolCallId: 'c0', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'an output' } }] });
          } else say(part);
        }
        return endTurn();
      }
      update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'a thought' } });
      say('Hel');
      say('lo.');
      call('c0', { status: 'pending', title: 'a title', rawInput: 'an input' });
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'c0', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'an output' } }] });
      say('Ready.');
      return endTurn();
    }
    if (method === undefined && id === 'p1') isAsking = false;
    if (method === undefined && isInTurn) state('running');
    if (method === undefined && isCancelled) {
      isCancelled = false;
      return endCancelled();
    }
    // The answer to the permission request.
    // Under `cancels`, a request the client answered as cancelled ends nothing more: its turn was cancelled (brigade-service C22).
    if (method === undefined && id === 'p1' && !isAskingIdle && !(plan.cancels && message.result?.outcome?.outcome === 'cancelled')) acts.say(`chose ${message.result.outcome.optionId}`);
  }
}
