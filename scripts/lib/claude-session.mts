// Drives a real Claude Code the way Claude Desktop does: over its stream of JSON lines, with the app's part played here.
// The app's part is what matters: it draws a page, passes the page's calls on, and answers Claude's questions.

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { until } from '../../brigade/service/wait.mts';

export type Mode = 'default' | 'acceptEdits' | 'auto' | 'plan' | 'dontAsk' | 'bypassPermissions';
/** One question that Claude put to the person. */
export type Question = { tool: string; id: string };
/** What a page got back, and the questions its call raised. */
export type PageAnswer = { text?: string; data?: unknown; error?: string; questions: Question[] };
type Json = Record<string, any>;

export type Session = {
  setMode(mode: Mode): Promise<void>;
  /** A page's call, as the app passes one on. The person allows whatever Claude asks. */
  callAsPage(tool: string, input: Record<string, unknown>): Promise<PageAnswer>;
  /** Sends a prompt and settles once its turn is over, with the last text of the turn. */
  say(text: string): Promise<string>;
  close(): Promise<void>;
};

type Options = { plugins: string[]; cwd: string; env: NodeJS.ProcessEnv };

export async function startSession({ plugins, cwd, env }: Options): Promise<Session> {
  // `--setting-sources ''` keeps the person's settings out. The bypass flag only lets a step choose that mode.
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio', '--setting-sources', '', '--allow-dangerously-skip-permissions'];
  const child = spawn('claude', [...args, ...plugins.flatMap(folder => ['--plugin-dir', folder])], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let errors = '';
  child.stderr.on('data', part => (errors = (errors + part).slice(-2000)));
  child.stdin.on('error', () => {});
  let isOver = false;
  // An `until` would wait out its whole time on a program that is gone, so each wait also ends with this.
  const ended = new Promise<never>((_, reject) => {
    const over = (why: string) => {
      isOver = true;
      reject(new Error(`Claude Code ended (${why}): ${errors}`));
    };
    child.on('error', problem => over(problem.message));
    child.on('close', code => over(`exit ${code}`));
  });
  ended.catch(() => {});

  const answers = new Map<string, Json>();
  const questions: Question[] = [];
  const results: string[] = [];
  const write = (message: Json) => child.stdin.write(`${JSON.stringify(message)}\n`);
  createInterface({ input: child.stdout }).on('line', line => {
    let message: Json;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.type === 'control_response') answers.set(message.response.request_id, message.response);
    if (message.type === 'result') results.push(String(message.result ?? ''));
    if (message.type !== 'control_request') return;
    const { request, request_id } = message;
    if (request.subtype === 'can_use_tool') questions.push({ tool: request.tool_name, id: request.tool_use_id });
    write({ type: 'control_response', response: { subtype: 'success', request_id, response: { behavior: 'allow', updatedInput: request.input } } });
  });

  let count = 0;
  const ask = async (request: Json): Promise<Json> => {
    const id = `page-check-${++count}`;
    write({ type: 'control_request', request_id: id, request });
    return Promise.race([until(() => answers.get(id), `Claude Code answers ${request.subtype}`), ended]);
  };
  const close = async () => {
    child.stdin.end();
    if (isOver) return;
    const timer = setTimeout(() => child.kill(), 5000);
    await ended.catch(() => {});
    clearTimeout(timer);
  };

  try {
    await ask({ subtype: 'initialize' });
    const servers = await until(async () => {
      const all: { name: string; status: string }[] = (await ask({ subtype: 'mcp_status' })).response?.mcpServers ?? [];
      const ofPlugins = all.filter(server => server.name.startsWith('plugin:'));
      return !isOver && ofPlugins.length >= plugins.length && ofPlugins.every(server => server.status !== 'pending') && ofPlugins;
    }, 'every plugin has its server started');
    const failed = servers.find(server => server.status !== 'connected');
    if (failed) throw new Error(`the server ${failed.name} is ${failed.status}`);
  } catch (problem) {
    await close();
    throw problem;
  }

  return {
    async setMode(mode) {
      const answer = await ask({ subtype: 'set_permission_mode', mode });
      if (answer.subtype !== 'success') throw new Error(`Claude Code did not take the mode ${mode}: ${answer.error}`);
    },
    async callAsPage(tool, input) {
      const from = questions.length;
      const answer = await ask({ subtype: 'mcp_call', tool, arguments: input, check_permissions: true, result_not_for_model: true });
      const raised = questions.slice(from).filter(question => question.tool === tool);
      if (answer.subtype !== 'success') return { error: String(answer.error), questions: raised };
      return { text: answer.response?.content?.find((block: Json) => block.type === 'text')?.text, data: answer.response?.structuredContent, questions: raised };
    },
    async say(text) {
      const from = results.length;
      write({ type: 'user', message: { role: 'user', content: text } });
      await Promise.race([until(() => results.length > from, 'the turn is over'), ended]);
      return results[from]!;
    },
    close,
  };
}
