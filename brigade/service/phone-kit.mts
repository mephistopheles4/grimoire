// A phone in the tests: the certificate, the requests its page makes, the join, and a guest on the Brigade page of a whole
// service (phone.test.mts, members.test.mts, codex.test.mts, terminal.test.mts).

import assert from 'node:assert/strict';
import type { IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { fakeCertificate } from './fake-certificate.mts';
import type { PhoneOptions } from './phone.ts';
import { COOKIE, KEY_HEADER } from './room-door.ts';
import { sideClosed } from './stand-in.mts';

export const ADDRESS = '127.0.0.1';
export const NAME = 'testpc';
export const CODE = 'ABCD-EFGH';
export const CERT = fakeCertificate([`${NAME}.local`, ADDRESS]);

/** A free port, which the next listener takes. */
export async function freePort() {
  const probe = net.createServer().listen(0, ADDRESS);
  await new Promise(done => probe.once('listening', done));
  const { port } = probe.address() as net.AddressInfo;
  await new Promise(done => probe.close(done));
  return port;
}

export type Asking = { method?: string; headers?: Record<string, string | undefined>; body?: string; key?: string; cookie?: string };
export type Asked = { status: number | undefined; headers: IncomingHttpHeaders; text: string; json: any };
/** One HTTPS request as the phone page makes it, but for what is given. */
export function ask(port: number, path: string, { method = 'POST', headers = {}, body = '{}', key, cookie }: Asking = {}) {
  const host = `${ADDRESS}:${port}`;
  const all: Record<string, string | number | undefined> = {
    Host: host,
    Origin: `https://${host}`,
    'Sec-Fetch-Site': 'same-origin',
    'Content-Type': 'application/json',
    ...(method === 'POST' ? { 'Content-Length': Buffer.byteLength(body) } : {}),
    ...(key ? { [KEY_HEADER]: key } : {}),
    ...(cookie ? { Cookie: `${COOKIE}=${cookie}` } : {}),
    ...headers,
  };
  for (const name of Object.keys(all)) if (all[name] === undefined) delete all[name];
  return new Promise<Asked>((done, failed) => {
    const request = https.request({ host: ADDRESS, port, path, method, headers: all, ca: CERT.cert, servername: `${NAME}.local`, agent: false }, response => {
      const { localPort } = response.socket;
      const parts: Buffer[] = [];
      response.on('data', part => parts.push(part));
      response.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        let json: any;
        try {
          json = JSON.parse(text);
        } catch {}
        // The listener allows three connections from one address, so this one is over there before the next.
        sideClosed(port, localPort!).then(() => done({ status: response.statusCode, headers: response.headers, text, json }), failed);
      });
    });
    request.on('error', failed);
    request.end(method === 'POST' ? body : undefined);
  });
}

/** Joins, and answers both halves of the key. */
export async function joined(port: number, person = 'Maya', phone = 'Pixel') {
  const answer = await ask(port, '/join', { body: JSON.stringify({ person, phone, code: CODE }) });
  assert.equal(answer.status, 200);
  const cookie = /__Host-grimoire-phone=([^;]+)/.exec(answer.headers['set-cookie']![0]!)![1]!;
  return { cookie, key: answer.json.key, answer };
}

/** What a service gets to open a room in a test: a Private network on this computer, and no certificate of the system's. */
export const roomOptions: Partial<PhoneOptions> & { newCode: () => string } = {
  oneNetwork: false,
  readNetwork: async () => ({ address: ADDRESS, name: NAME }),
  interfaces: () => 'a',
  newCode: () => CODE,
  certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }) as never, make: async () => true, erase: () => {} },
};

/** Turns the room on from a signed-in page of this computer and joins Maya's phone: her name as the lead hears it, and her calls. */
export async function guestThrough(page: { call(tool: string, inputs?: object): Promise<any> }, port: number) {
  assert.equal((await page.call('panel_room', { isOn: true })).data.isOn, true);
  const phone = await joined(port);
  const { mark } = (await page.call('panel_room')).data.joined[0];
  return { guest: `"Maya" on "Pixel" (phone ${mark})`, call: async (tool: string, inputs = {}) => (await ask(port, '/brigade/call', { ...phone, body: JSON.stringify({ tool, inputs }) })).json };
}
