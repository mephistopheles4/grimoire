// A stand-in for the Messages API on 127.0.0.1, so that a real Claude Code can take turns with no model, no sign-in
// and no cost. It answers each request of the main chat with the next reply it was given, and any other with "ok".

import http from 'node:http';
import type { AddressInfo } from 'node:net';

export type Reply = { text: string } | { tool: string; input?: Record<string, unknown> };
export type ModelRequest = { model: string; stream?: boolean; tools?: { name: string }[]; messages: unknown[] };
export type FakeModel = {
  url: string;
  /** The chat's requests, oldest first. */
  requests: ModelRequest[];
  /** The ids it gave its tool calls, oldest first. */
  toolIds: string[];
  /** What the next requests get, in order. With none left the answer is "done". */
  replies: Reply[];
  close(): void;
};

/** `isOfChat` tells the chat's own requests from the engine's side requests, such as one for a title. */
export async function startFakeModel(isOfChat: (request: ModelRequest) => boolean): Promise<FakeModel> {
  const requests: ModelRequest[] = [];
  const toolIds: string[] = [];
  const replies: Reply[] = [];
  let count = 0;

  const server = http.createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    if (new URL(request.url ?? '/', 'http://fake').pathname !== '/v1/messages') return void response.writeHead(404).end('{}');
    const body = JSON.parse(Buffer.concat(parts).toString('utf8')) as ModelRequest;
    let reply: Reply = { text: 'ok' };
    if (isOfChat(body)) {
      requests.push(body);
      reply = replies.shift() ?? { text: 'done' };
    }

    const id = String(++count).padStart(22, '0');
    const isTool = 'tool' in reply;
    const block = 'tool' in reply ? { type: 'tool_use', id: `toolu_01${id}`, name: reply.tool, input: reply.input ?? {} } : { type: 'text', text: reply.text };
    if ('input' in block) toolIds.push(block.id);
    const usage = { input_tokens: 1, output_tokens: 1 };
    const end = { stop_reason: isTool ? 'tool_use' : 'end_turn', stop_sequence: null };
    const message = { id: `msg_${id}`, type: 'message', role: 'assistant', model: body.model, content: [block], ...end, usage };
    if (!body.stream) return void response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(message));

    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (type: string, data: Record<string, unknown> = {}) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    event('message_start', { message: { ...message, content: [], stop_reason: null } });
    event('content_block_start', { index: 0, content_block: 'input' in block ? { ...block, input: {} } : { ...block, text: '' } });
    event('content_block_delta', { index: 0, delta: 'input' in block ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } : { type: 'text_delta', text: block.text } });
    event('content_block_stop', { index: 0 });
    event('message_delta', { delta: end, usage });
    event('message_stop');
    response.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    toolIds,
    replies,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
