// The throwaway plugin of scripts/claude-page-check.mts: an MCP server with a page's tools, which notes each call it
// gets, and a mod that calls it by a slash command. Run with a folder, this file is that server.
//
//   node page-probe.mts <folder>

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

/** A call as the server got it. */
export type Call = { tool: string; by: unknown; mark: unknown };
/** What Claude Code puts before each of the probe's tool names. */
export const PROBE_PREFIX = 'mcp__plugin_page-probe_app__';
export const MOD_COMMAND = 'page-check-mod';

const callsFile = (folder: string) => join(folder, 'calls.jsonl');
const releaseFile = (folder: string) => join(folder, 'release');

export const callsOf = (folder: string): Call[] =>
  existsSync(callsFile(folder)) ? readFileSync(callsFile(folder), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];

/** Lets the tool `hold` answer. */
export const release = (folder: string) => writeFileSync(releaseFile(folder), '');

/** Writes the plugin into `folder`, which must be new. */
export function writeProbe(folder: string): void {
  mkdirSync(join(folder, '.claude-plugin'), { recursive: true });
  mkdirSync(join(folder, 'hooks'));
  const mcpServers = { app: { command: process.execPath, args: [import.meta.filename, folder] } };
  writeFileSync(join(folder, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'page-probe', version: '0.0.1', description: 'Plays a page.', mcpServers }));
  writeFileSync(join(folder, 'hooks', 'hooks.json'), JSON.stringify({ modules: ['./register.ts'] }));
  writeFileSync(
    join(folder, 'hooks', 'register.ts'),
    `export const register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: '${MOD_COMMAND}', description: 'Calls the probe.' })
    return next(e)
  })
  on('command.run', { command: '${MOD_COMMAND}' }, async $ => {
    const { server } = await $.mcp.connect('app')
    await $.mcp.call(server, 'plain', { by: 'mod' })
    return { text: 'called' }
  })
}
`,
  );
}

const inputSchema = { type: 'object', properties: { by: { type: 'string' } } };
const forPage = { ui: { visibility: ['app'] } };
const TOOLS = [
  { name: 'press', description: 'A press on the page.', inputSchema, _meta: forPage },
  { name: 'plain', description: 'A tool for anyone.', inputSchema },
  { name: 'open', description: 'Opens the page.', inputSchema, _meta: { ui: { resourceUri: 'ui://page-probe/page.html' } } },
  { name: 'hold', description: 'Answers once it is let go.', inputSchema },
];

function serve(folder: string): void {
  const send = (message: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  createInterface({ input: process.stdin })
    .on('line', line => {
      const { id, method, params } = JSON.parse(line);
      if (method === 'initialize') {
        send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'page-probe', version: '0.0.1' } } });
      } else if (method === 'tools/list') {
        send({ id, result: { tools: TOOLS } });
      } else if (method === 'tools/call') {
        const { name, arguments: input, _meta } = params;
        appendFileSync(callsFile(folder), `${JSON.stringify({ tool: name, by: input?.by, mark: _meta?.['claudecode/toolUseId'] })}\n`);
        const answer = () => send({ id, result: { content: [{ type: 'text', text: `answer of ${name}` }], structuredContent: { answered: name } } });
        if (name !== 'hold') return answer();
        const timer = setInterval(() => {
          if (!existsSync(releaseFile(folder))) return;
          clearInterval(timer);
          answer();
        }, 25);
      } else if (id !== undefined) {
        send({ id, error: { code: -32601, message: 'no such method' } });
      }
    })
    .on('close', () => process.exit(0));
}

if (process.argv[1] === import.meta.filename && process.argv[2]) serve(process.argv[2]);
