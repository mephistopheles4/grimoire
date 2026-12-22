// Makes the prototype from the panel's own files, with a few named changes, each of which must be found exactly once.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [repo] = process.argv.slice(2);
const here = import.meta.dirname;
const load = path => import(pathToFileURL(join(repo, path)).href);
const { readPart, slim, viewModelScript, viewShapeScript, wrapModule } = await load('brigade/panel/assemble.ts');
const { markdownLibrary } = await load('brigade/panel/markdown-library.ts');
const { loadBrigadeDeps } = await load('brigade/service/deps.ts');
const deps = await loadBrigadeDeps();
const own = name => readFileSync(join(here, name), 'utf8').replaceAll('\r\n', '\n');
const part = name => readPart(join(repo, 'brigade/panel'), name);

function changed(text, name, swaps) {
  for (const [from, to, times = 1] of swaps) {
    const found = text.split(from).length - 1;
    if (found !== times) throw new Error(`${name}: found ${found} times, not ${times}: ${from}`);
    text = text.replaceAll(from, to);
  }
  return text;
}

const css = changed(part('panel.css'), 'panel.css', [
  ['min-height: 100vh', 'min-height: var(--vh)'],
  ['calc(100vh - var(--head)', 'calc(var(--vh) - var(--head)'],
  ['38vh', 'calc(var(--vh) * 0.38)'],
  ['footer { position: sticky; bottom: 0;', 'footer { position: sticky; bottom: var(--dock);'],
  ['position: sticky; bottom: var(--foot, 0px);', 'position: sticky; bottom: calc(var(--foot, 0px) + var(--dock));', 2],
  ['@media (max-width: 639px)', '@container stage (max-width: 639px)'],
  ['@media (max-width: 899px)', '@container stage (max-width: 899px)'],
  ['@media (max-width: 379px), (min-width: 900px)', '@container stage ((max-width: 379px) or (min-width: 900px))'],
  ['@media (max-width: 339px)', '@container stage (max-width: 339px)'],
  ['@media (min-width: 900px)', '@container stage (min-width: 900px)'],
  ['@media (min-width: 1300px)', '@container stage (min-width: 1300px)'],
  ['  body { --side: 24px; }', '  #panel { --side: 24px; }'],
]);

const draw = changed(part('draw.js'), 'draw.js', [
  ["      else if (value === undefined || value === false) node.removeAttribute(name);", "      else if (name === 'data-state' && was[name] !== undefined && value !== undefined) { node.setAttribute(name, value); motion.state(node); }\n      else if (value === undefined || value === false) node.removeAttribute(name);"],
  ["    if (typeof now === 'string') node.data = now;", "    if (typeof now === 'string') { motion.text(node); node.data = now; }"],
  ['    const old = new Map(', '    const isOld = drawn.has(parent);\n    const old = new Map('],
  ['node: known ? renew(known.node, known.kid, kid) : make(kid) };\n    });', "node: known ? renew(known.node, known.kid, kid) : make(kid), isMade: !known };\n    });\n    if (isOld) for (const one of now) if (one.isMade) motion.enter(one.node, parent, one.name);"],
  ['    for (const { node } of old.values()) node.remove();\n    let at = parent.firstChild;', '    for (const { node, name } of old.values()) if (!motion.leave(node, parent, name)) node.remove();\n    let at = motion.next(parent.firstChild);'],
  ['at = at.nextSibling;', 'at = motion.next(at.nextSibling);'],
]);

const panel = changed(part('panel.js'), 'panel.js', [
  ['    const before = standing();\n    draw();', '    const before = standing();\n    motion.before(root);\n    draw();'],
  ['    if (wakeAt < Infinity) alarm = setTimeout(render,', '    motion.after(root);\n    if (wakeAt < Infinity) alarm = setTimeout(render,'],
  ['focused !== document.body && !focused.isConnected', "focused !== document.body && (!focused.isConnected || focused.closest('[data-ghost]'))"],
  ["(root.querySelector('.chat') ? root.querySelector('.chat-view') ?? document.scrollingElement : undefined)", "(root.querySelector('.chat:not([data-ghost], [data-ghost] *)') ? root.querySelector('.chat-view:not([data-ghost])') ?? document.scrollingElement : undefined)"],
  ["return h('li', { key: uid, class: isPicked ? 'card picked' : 'card' },", "return h('li', { key: uid, 'data-state': look.word, class: isPicked ? 'card picked' : 'card' },"],
  ["  window.addEventListener('resize', render);", "  window.addEventListener('resize', render);\n  motion.panel = { render, go, open: openChatOf, close: closeChat, ui: () => ui, isNarrow: () => !medium.matches };"],
]);

const stage = `const stageMedia = query => { const from = Number(/\\d+/.exec(query)[0]); return { get matches() { return document.getElementById('stage').clientWidth >= from; } }; };\n`;
const markdown = wrapModule(readPart(join(repo, 'brigade'), 'message-markdown.mjs'), 'messageMarkdown');
const code = [
  '(() => {', own('motion.js'), own('mock.js'), stage, markdownLibrary(deps.dir), viewModelScript(), viewShapeScript(), markdown, draw,
  '(() => {\nconst matchMedia = stageMedia;', panel, '})();', own('controls.js'), '})();',
].join('\n');
if (/<\/(script|style)/i.test(css + code)) throw new Error('A part would end its own element.');
const html = own('page.html').replace('{{style}}', () => slim(css + own('page.css'), 'style')).replace('{{script}}', () => code);
writeFileSync(join(here, 'panel-motion.html'), html);
// The page as it is published, for a look on this machine.
writeFileSync(join(here, 'local.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>body{margin:0}</style></head><body>${html}</body></html>`);
console.log(html.length);
