// A stand-in for what `tailscale serve` does with a request, for phone-tailscale.test.mts and phone.test.mts: it takes HTTPS,
// over HTTP/2 or HTTP/1.1, and hands each request to a plain listener on 127.0.0.1 on a connection of its own. What it sets
// and takes off is that of `addProxyForwardedHeaders` and `addTailscaleIdentityHeaders` in Tailscale's source at v1.106.7.

import { once } from 'node:events';
import http from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import http2 from 'node:http2';
import type { Http2ServerRequest, Http2ServerResponse } from 'node:http2';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import type { Away, openTailscale } from './tailscale.ts';

/** Of one connection alone, so a proxy passes none of them on. */
const OF_ONE_CONNECTION = ['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'http2-settings', 'proxy-connection', 'te'];
const without = (headers: IncomingHttpHeaders, names: readonly string[]) => Object.fromEntries(Object.entries(headers).filter(([name, value]) => !name.startsWith(':') && !names.includes(name) && value !== undefined)) as Record<string, string | string[]>;

export type Serving = {
  /** The port on 127.0.0.1 that each request goes to. */
  inside: () => number;
  pair: { cert: string; key: string };
  /** The Tailscale address of the one device that comes this way. */
  from?: string;
  /** A visit from the internet. */
  isFunnel?: boolean;
  /** Hears of each request handed on, and gives what hears that its answer went out whole. */
  handed?(path: string, version: string): () => void;
};

/** A stand-in for ./tailscale.ts: Tailscale runs with the name in `held`, and a route that is asked for is up at once. `visit` is the path of its own visit. */
export function routeStandIn(name: string, visit?: string) {
  const held = { name, inside: 0, starts: [] as string[], stops: 0, looks: 0, /** What a stop waits for, as for a command that takes its time to end. */ leaving: undefined as Promise<void> | undefined };
  const open: typeof openTailscale = ({ changed }) => {
    let want: { inside: number; name: string } | undefined;
    let isLooked = false;
    const away = (): Away | undefined => (want?.name === held.name ? { state: 'up', name: held.name } : want || isLooked ? { state: 'ask', name: held.name } : undefined);
    return {
      async look() {
        held.looks++;
        isLooked = true;
        return away()!;
      },
      start(next) {
        if (want?.inside === next.inside && want.name === next.name) return;
        want = next;
        held.inside = next.inside;
        held.starts.push(next.name);
        changed();
      },
      async stop() {
        if (want) held.stops++;
        want = undefined;
        isLooked = false;
        await held.leaving;
      },
      away,
      arrives: path => path !== undefined && path === visit,
    };
  };
  return { held, open };
}

/** Listens on 127.0.0.1 for one device of the network. */
export async function openServe({ inside, pair, from = '100.64.0.7', isFunnel = false, handed = () => () => {} }: Serving) {
  const sent = (headers: IncomingHttpHeaders, host: string): Record<string, string | string[]> => ({
    ...without(headers, [...OF_ONE_CONNECTION, 'tailscale-funnel-request']),
    host,
    'x-forwarded-for': from,
    'x-forwarded-host': host,
    'x-forwarded-proto': 'https',
    ...(isFunnel ? { 'tailscale-funnel-request': '?1' } : { 'tailscale-user-login': 'maya@example.com', 'tailscale-user-name': 'Maya' }),
  });
  const hostOf = (headers: IncomingHttpHeaders) => String(headers[':authority'] ?? headers.host ?? '');
  const ends = new Set<Duplex>();
  const server = http2.createSecureServer({ ...pair, allowHTTP1: true }, (request: Http2ServerRequest, response: Http2ServerResponse) => {
    const done = handed(request.url, request.httpVersion);
    const onward = http.request({ host: '127.0.0.1', port: inside(), path: request.url, method: request.method, headers: sent(request.headers, hostOf(request.headers)), agent: false }, answer => {
      response.writeHead(answer.statusCode!, without(answer.headers, OF_ONE_CONNECTION));
      answer.pipe(response);
      answer.once('close', done);
    });
    onward.on('error', () => {
      done();
      if (!response.headersSent) response.writeHead(502).end();
    });
    response.once('close', () => onward.destroy());
    request.pipe(onward);
  });
  server.on('upgrade', (request: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const onward = net.connect(inside(), '127.0.0.1', () => {
      const headers = { ...sent(request.headers, hostOf(request.headers)), connection: 'Upgrade', upgrade: 'websocket' };
      onward.write([`${request.method} ${request.url} HTTP/1.1`, ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`), '', ''].join('\r\n'));
      onward.write(head);
      socket.pipe(onward).pipe(socket);
    });
    for (const [end, other] of [[socket, onward], [onward, socket]]) {
      end.on('error', () => {});
      end.once('close', () => other.destroy());
    }
  });
  server.on('sessionError', () => {});
  server.on('connection', (socket: Duplex) => {
    ends.add(socket);
    socket.once('close', () => ends.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    port: (server.address() as AddressInfo).port,
    close() {
      server.close();
      for (const socket of ends) socket.destroy();
    },
  };
}
