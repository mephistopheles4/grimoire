// One of the phone room's pages in a real Chrome at a phone's size, for incantation-page.test.mts.
// The page is the one the room serves, but for its policy, which would stop the probe at its end.

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { comes } from '../brigade/service/wait.mts';

/** An iPhone upright, with Safari's bar. */
const [WIDTH, HEIGHT] = [390, 660];

/** What a probe can call. */
export type Kit = { until(isSo: () => unknown): Promise<void>; press(label: string): void };

/** Runs in the page before its probe. */
const KIT = `{
  until: async isSo => {
    for (let i = 0; !isSo(); i++) {
      if (i > 1000) throw new Error('It never came: ' + isSo + ' in: ' + document.body.innerText);
      await new Promise(requestAnimationFrame);
    }
  },
  press: label => {
    const button = [...document.querySelectorAll('button')].find(node => (node.textContent === label || node.getAttribute('aria-label') === label) && node.getClientRects().length > 0);
    if (!button) throw new Error('No button ' + label + ' in: ' + document.body.innerText);
    button.click();
  },
}`;

/** What `probe` answers in the page `html`, whose calls get `answer`'s bodies. */
export async function inPhone<Answer>(chrome: string, html: string, answer: (path: string, body: any) => unknown, probe: (kit: Kit) => Promise<Answer>): Promise<Answer> {
  const told = Promise.withResolvers<any>();
  const page = `${html}<script>(${probe})(${KIT}).then(is => ({ is }), ({ stack }) => ({ failed: stack })).then(said => fetch('/told', { method: 'POST', body: JSON.stringify(said) }));</script>`;
  const server = createServer(async (request, response) => {
    const body = Buffer.concat(await request.toArray()).toString();
    if (request.method !== 'POST') return response.setHeader('Content-Type', 'text/html; charset=utf-8').end(request.url === '/' ? `<!doctype html><body style="margin:0"><iframe src="/page" style="border:0;width:${WIDTH}px;height:${HEIGHT}px"></iframe>` : page);
    if (request.url === '/told') told.resolve(JSON.parse(body));
    response.setHeader('Content-Type', 'application/json').end(JSON.stringify(request.url === '/told' ? {} : answer(request.url!, JSON.parse(body))));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const folder = mkdtempSync(join(tmpdir(), 'phone-page-'));
  const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', `--user-data-dir=${folder}`, '--window-size=1000,900', `http://127.0.0.1:${(server.address() as AddressInfo).port}/`], { stdio: 'ignore' });
  const isOver = once(browser, 'exit');
  isOver.then(() => told.reject(new Error('Chrome ended before the page was done')));
  try {
    const { is, failed } = await comes(told.promise, 'the page is done');
    if (failed) throw new Error(failed);
    return is;
  } finally {
    browser.kill();
    server.close();
    server.closeAllConnections();
    await isOver;
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
