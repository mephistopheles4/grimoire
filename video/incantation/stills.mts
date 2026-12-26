#!/usr/bin/env node
// Shoots one still picture of each scene (stills.html) and puts them with the script's words into one page for a phone.
//
//   node stills.mts <tools folder> <QR folder>
//
// <tools folder> has HyperFrames, whose puppeteer-core drives the Chrome on this computer; <QR folder> has the
// qrcode-generator that the page's popup draws with. Both are installed outside this repository (README.md).
// It writes assets/page/ and out/stills/, which .gitignore keeps out of git, and starts no voice.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { appsScript, popoverScript, qrPackage, readPart, sharedStyle } from '../../brigade/panel/assemble.ts';

const here = import.meta.dirname;
const [tools, qr, ...only] = process.argv.slice(2);
if (!tools || !qr) {
  console.error('No folders were given.\nNEXT: run node stills.mts <tools folder> <QR folder>, as README.md says.');
  process.exit(2);
}
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!CHROME) {
  console.error('Chrome was not found.\nNEXT: set CHROME_PATH to the Chrome program and run this again.');
  process.exit(2);
}

const part = (name: string) => readPart(join(here, '..', '..', 'brigade', 'voice'), name);
const assets = join(here, 'assets', 'page');
const out = join(here, 'out', 'stills');
mkdirSync(assets, { recursive: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(assets, 'ui.css'), sharedStyle() + ['page.css', 'pop.css', 'wisp-settings.css', 'multiplayer.css', 'phone.css'].map(part).join('\n'));
writeFileSync(join(assets, 'ui.js'), [appsScript(), popoverScript(), readPart(join(here, '..', '..', 'brigade', 'panel'), 'draw.js'), qrPackage(qr), ...['qr.js', 'multiplayer.js', 'chat-list.js', 'wisp-settings.js', 'creature.js', 'page.js'].map(part)].join('\n'));

// SCRIPT.md is the one place for the words: `### <n>. <title> (<time>)`, what is seen, then who says what.
const scenes = readFileSync(join(here, 'SCRIPT.md'), 'utf8').split(/^### \d+\. /m).slice(1).map(text => {
  const [head = '', ...rest] = text.split(/^## /m)[0]!.split('\n');
  const [, title = '', time = ''] = /^(.*) \((.*)\)\s*$/.exec(head) ?? [];
  const lines = rest.flatMap(line => { const said = /^- \*\*(.+?):\*\* (.*)$/.exec(line.trim()); return said ? [[said[1]!, said[2]!] as const] : []; });
  return { title, time, seen: rest.filter(line => line.trim() && !line.startsWith('- ')).join(' '), lines };
});
/** The page for a phone: each scene's picture, then its words. The pictures are inside it, so it is one file. */
const board = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Incantation film: the scenes</title><style>
body { margin: 0 auto; max-width: 760px; padding-bottom: 32px; background: #0e1312; color: #e6ebe9; font: 17px/1.5 Inter, system-ui, sans-serif; }
header, .words { padding: 0 18px; } h1 { margin: 26px 0 6px; font-size: 25px; line-height: 1.2; } header p { margin: 0; color: #c9d1ce; }
section { margin-top: 34px; } img { display: block; width: 100%; } h2 { margin: 16px 0 0; font-size: 20px; line-height: 1.3; } .time { color: #a5b1ad; font-size: 15px; }
.seen { margin: 6px 0 14px; color: #c9d1ce; } dl { display: grid; grid-template-columns: max-content 1fr; gap: 7px 14px; margin: 0; } dt { color: #a5b1ad; } dd { margin: 0; }
</style></head><body><header><h1>The new Incantation film</h1><p>Eight scenes, about 85 seconds. These are still pictures; nothing is recorded yet.</p></header>
${scenes.map(({ title, time, seen, lines }, i) => `<section><img alt="Scene ${i + 1}: ${title}" src="data:image/jpeg;base64,${readFileSync(join(out, `scene-${i + 1}.jpg`)).toString('base64')}"><div class="words"><h2>${i + 1}. ${title}</h2><div class="time">${time}</div><p class="seen">${seen}</p><dl>${lines.map(([who, text]) => `<dt>${who}</dt><dd>${text}</dd>`).join('')}</dl></div></section>`).join('\n')}
</body></html>`;

// Only this folder is served, only to this computer, and only while the pictures are shot.
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const server = createServer((request, response) => {
  const file = resolve(here, `.${new URL(request.url ?? '/', 'http://localhost').pathname}`);
  if (!file.startsWith(here + sep) || !existsSync(file) || !TYPES[extname(file)]) return void response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[extname(file)] }).end(readFileSync(file));
});
await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
const address = server.address();
const port = typeof address === 'object' && address ? address.port : 0;

const puppeteer = createRequire(join(resolve(tools), 'package.json'))('puppeteer-core');
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--enable-gpu', '--force-color-profile=srgb'] });
try {
  const open = async (width: number, height: number, deviceScaleFactor: number, path: string) => {
    const tab = await browser.newPage();
    tab.on('pageerror', (error: Error) => console.error(`page error: ${error.message}`));
    await tab.setViewport({ width, height, deviceScaleFactor });
    await tab.goto(`http://127.0.0.1:${port}/${path}`, { waitUntil: 'load' });
    return tab;
  };
  for (const n of only.length ? only : scenes.map((_, i) => String(i + 1))) {
    const tab = await open(960, 540, 2, `stills.html?n=${n}`);
    // The creature grows into its state for a few seconds, and each still wants it grown.
    await new Promise(done => setTimeout(done, 4000));
    await tab.screenshot({ path: join(out, `scene-${n}.jpg`), type: 'jpeg', quality: 88 });
    await tab.close();
    console.log(`scene ${n}`);
  }
  writeFileSync(join(out, 'index.html'), board());
  const tab = await open(430, 900, 2.5, 'out/stills/index.html');
  await tab.screenshot({ path: join(out, 'all-scenes.jpg'), type: 'jpeg', quality: 82, fullPage: true });
  console.log(join(out, 'index.html'));
} finally {
  await browser.close();
  server.close();
}
