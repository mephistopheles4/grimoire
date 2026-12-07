#!/usr/bin/env node
// page-link: links a page that a skill made to the agent that opened it. One button on the page sends what
// the page holds to the agent, and the agent reads and works the page in the tab that the person looks at.
//
//   node page-link.mjs open <page.html>                       open the page, or load it again in its tab
//   node page-link.mjs wait <page.html> [--for <seconds>]     end at the next send, and print it
//   node page-link.mjs read <page.html>                       print what the page shows
//   node page-link.mjs press <page.html> '<name>'             press a button, a link or a tab
//   node page-link.mjs pick <page.html> '<name>' ['<option>'] pick an option of a list, or tick a choice
//   node page-link.mjs fill <page.html> '<name>' -            put the text from the input in a field
//   node page-link.mjs scroll <page.html> '<name>'            bring a control into view
//   node page-link.mjs close <page.html> [--drop]             end the link
//
// When more than one control has the name, --nth <number> says which.
//
// One file: the commands, the server that "open" starts, and the script that the server adds to the page.
// Each skill that has a page carries a copy, and tests/page-link.test.mjs holds the copies together. The
// design is docs/spec/0024-page-channel.md in mephistopheles4/grimoire.
//
// It has no template literal, and a quote mark in a pattern is \x22 or \x27, on purpose. The skill scanner's
// shell parser stops at a quote that it finds no end of, and would then read this file only in part.

import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const HOST = '127.0.0.1';
const MAX_BODY = 1024 * 1024;
const MAX_PRINTED = 8 * 1024;
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const ENDED = 'The link has ended.';
const ENDED_NEXT = 'Run open to start it again.';

const sleep = ms => new Promise(done => setTimeout(done, ms));
const digestOf = text => createHash('sha256').update(text).digest();
const parse = text => { try { return JSON.parse(text); } catch { return null; } };

/** Control and invisible characters as escapes. The page's script has a copy, so a name is matched as it is printed. */
export const show = text => String(text).replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, found =>
  Array.from({ length: found.length }, (_, i) => '\\u' + found.charCodeAt(i).toString(16).padStart(4, '0')).join(''));

// ---- the link's folder ----

function base() {
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'page-link');
  return join(homedir(), '.cache', 'page-link');
}

/** A page's real path, its folder and its usual port. They depend on the path alone, so every command finds them. */
function placeOf(name) {
  let page = resolve(name);
  try {
    page = realpathSync.native(page);
  } catch {
    // The file is gone. Its link can still be read and closed.
    try { page = join(realpathSync.native(dirname(page)), basename(page)); } catch { /* and so is its folder */ }
  }
  const digest = digestOf(page);
  // Under 32768, so no system gives one of these ports to a program that asked for any.
  return { page, folder: join(base(), digest.toString('hex').slice(0, 32)), port: 20000 + (digest.readUInt32BE() % 12000) };
}

/** Writes a file so that a reader finds all of it or nothing. */
function put(folder, name, text) {
  const part = join(folder, name + '.part');
  writeFileSync(part, text, { mode: 0o600 });
  renameSync(part, join(folder, name));
}

/** The numbers of the sends in a folder, and of those that no wait has printed yet. */
function kept(folder) {
  let names = [];
  try { names = readdirSync(folder); } catch { /* no link, so no sends */ }
  const all = names.map(name => Number(/^send-(\d+)\.txt$/.exec(name)?.[1])).filter(Boolean).sort((a, b) => a - b);
  let handed = 0;
  try { handed = Number(readFileSync(join(folder, 'handed'), 'utf8')); } catch { /* none was handed over */ }
  return { last: all.at(-1) ?? 0, unread: all.filter(number => number > handed) };
}

// ---- the page, as the server gives it ----

const hashOf = script => "'sha256-" + createHash('sha256').update(script).digest('base64') + "'";

/** The page with the script added, and its policy for the header. The policy leaves the text, or both would hold. */
export function linked(html) {
  // A browser hashes a script after it made every line end a line feed, so this does too.
  let text = html.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const own = ('(' + pageSide + ')(' + show + ');').replace(/\r\n?/g, '\n');
  const inFile = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script(?:[\s/][^>]*)?>/gi)].map(found => hashOf(found[1]));

  const head = text.slice(0, text.search(/<script\b|<\/head\b|<body\b/i) >>> 0);
  const meta = /<meta\b[^>]*\bhttp-equiv\s*=\s*[\x22\x27]?content-security-policy\b[^>]*>/i.exec(head)?.[0];
  const rules = new Map();
  if (meta) {
    text = text.replace(meta, () => '');
    const content = /\bcontent\s*=\s*(?:\x22([^\x22]*)\x22|\x27([^\x27]*)\x27)/i.exec(meta);
    const policy = (content?.[1] ?? content?.[2] ?? '').replace(/&#39;|&apos;/g, '\x27').replace(/&quot;/g, '\x22').replace(/&amp;/g, '&');
    for (const [name, ...values] of policy.split(';').map(rule => rule.trim().split(/\s+/))) if (name && !rules.has(name.toLowerCase())) rules.set(name.toLowerCase(), values);
    // A page cannot set these in its text, so they do not start to count in a header.
    for (const name of ['report-uri', 'report-to', 'sandbox']) rules.delete(name);
  } else {
    const own = { 'default-src': "'none'", 'script-src': "'none'", 'style-src': "'unsafe-inline'", 'img-src': 'data: blob:', 'font-src': 'data:', 'base-uri': "'none'", 'form-action': "'none'" };
    for (const [name, value] of Object.entries(own)) rules.set(name, value.split(' '));
  }
  const scripts = rules.has('script-src-elem') ? 'script-src-elem' : 'script-src';
  const allowed = rules.get(scripts) ?? rules.get('default-src');
  if (allowed) {
    // One hash switches 'unsafe-inline' off, so the file's own scripts get theirs.
    const theirs = !meta || allowed.includes("'unsafe-inline'") ? inFile : [];
    rules.set(scripts, [...allowed.filter(value => !["'none'", "'unsafe-inline'"].includes(value)), ...theirs, hashOf(own)]);
  }
  rules.set('connect-src', ["'self'"]);
  rules.set('frame-ancestors', ["'none'"]);

  const at = /<head(?:\s[^>]*)?>/i.exec(text) ?? /^\s*<!doctype[^>]*>/i.exec(text);
  const start = at ? at.index + at[0].length : 0;
  return {
    text: text.slice(0, start) + '<script>' + own + '</script>' + text.slice(start),
    policy: [...rules].map(([name, values]) => [name, ...values].join(' ')).join('; '),
  };
}

/** The script that the server adds. It runs in the page, so it uses nothing of this file but what it is given. */
function pageSide(show) {
  const here = location.pathname;
  const line = document.createElement('div');
  line.setAttribute('role', 'status');
  line.setAttribute('data-page-link', '');
  line.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:min(420px,calc(100vw - 24px));padding:6px 10px;'
    + 'font:13px/1.4 system-ui,sans-serif;color:#fff;background:#1c1c1c;border:1px solid #8a8a8a;pointer-events:none';
  let on = true, waits = null;
  const say = text => { line.textContent = text; };
  const post = (what, body) => fetch(here + what, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  window.pageLink = {
    get on() { return on; },
    async send(text) {
      if (!on) return false;
      try {
        const answer = await post('send', { text: String(text) });
        if (!answer.ok) return false;
        const { heard } = await answer.json();
        say(heard ? 'Sent to your agent.' : 'Kept for your agent. Tell it "sent" in the chat.');
        return true;
      } catch {
        return false;
      }
    },
  };

  // ---- what the page shows, as lines ----

  const CONTROLS = 'button,a[href],input:not([type=hidden]),select,textarea,summary,[contenteditable]:not([contenteditable=false]),'
    + '[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch]';
  const USES = { press: ['button', 'link', 'tab', 'fold', 'menuitem', 'option'], pick: ['list', 'checkbox', 'radio', 'switch'], fill: ['field'], scroll: null };
  const seen = el => el !== line && el.getAttribute('aria-hidden') !== 'true' && !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)
    && (getComputedStyle(el).display === 'contents' || el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true }));
  const tidy = text => show(text.replace(/\s+/g, ' ').trim());
  const quote = text => '\u201c' + text + '\u201d';

  function words(el, skipControls) {
    let text = '';
    for (const child of el.childNodes) {
      if (child.nodeType === 3) text += child.data;
      else if (child.nodeType === 1 && seen(child) && !(skipControls && child.matches(CONTROLS))) {
        const gap = getComputedStyle(child).display === 'inline' ? '' : ' ';
        text += gap + words(child, skipControls) + gap;
      }
    }
    return text;
  }
  function kindOf(el) {
    const role = el.getAttribute('role'), tag = el.tagName, type = tag === 'INPUT' ? el.type : '';
    if (tag === 'SELECT') return 'list';
    if (type === 'checkbox' || type === 'radio') return type;
    if (type === 'file') return 'file';
    if (/^(button|submit|reset|image)$/.test(type)) return 'button';
    if (type || tag === 'TEXTAREA' || el.isContentEditable) return 'field';
    if (/^(button|link|tab|menuitem|option|checkbox|radio|switch)$/.test(role)) return role;
    return tag === 'A' ? 'link' : tag === 'SUMMARY' ? 'fold' : 'button';
  }
  function nameOf(el, kind) {
    const byId = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
    const labels = [...(el.labels || [])].map(label => words(label, true)).join(' ');
    const on = kind === 'button' && el.tagName === 'INPUT' ? el.value : ['field', 'list'].includes(kind) ? '' : words(el);
    return [byId, el.getAttribute('aria-label'), labels, on, el.getAttribute('alt'), el.title, el.placeholder, el.getAttribute('name')].map(text => tidy(text || '')).find(Boolean) || '(no name)';
  }
  const isOff = el => el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true';
  const isTicked = el => (el.tagName === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true');
  function control(el) {
    const kind = kindOf(el), name = nameOf(el, kind), state = [kind];
    if (['checkbox', 'radio', 'switch'].includes(kind)) state.push(isTicked(el) ? 'ticked' : 'not ticked');
    if (el.getAttribute('aria-selected') === 'true') state.push('selected');
    if (el.getAttribute('aria-pressed') === 'true') state.push('pressed');
    if (![null, 'false'].includes(el.getAttribute('aria-current'))) state.push('current');
    if (kind === 'fold') state.push(el.parentNode.open ? 'open' : 'closed');
    else if (el.hasAttribute('aria-expanded')) state.push(el.getAttribute('aria-expanded') === 'true' ? 'open' : 'closed');
    if (isOff(el)) state.push('disabled');
    if (el.readOnly) state.push('read only');
    if (el.closest('[data-send]')) state.push('only for the person');
    let value = '';
    if (kind === 'field') value = ': ' + (el.type === 'password' ? '(hidden)' : show(el.value ?? el.textContent) || '(empty)');
    if (kind === 'list') value = ': ' + ([...el.selectedOptions].map(option => tidy(option.label)).join(', ') || '(none)') + ' (of: ' + [...el.options].map(option => tidy(option.label)).join(' | ') + ')';
    return { el, kind, name, start: '[' + state.join(', ') + '] ' + name, value };
  }
  function shown() {
    const items = [];
    let text = '';
    const flush = () => { const said = tidy(text); text = ''; if (said) items.push({ said }); };
    const inside = el => { for (const inner of el.querySelectorAll(CONTROLS)) if (seen(inner)) items.push(control(inner)); };
    const walk = el => {
      for (const child of el.childNodes) {
        if (child.nodeType === 3) { if (!(el.tagName === 'DETAILS' && !el.open)) text += child.data; continue; }
        if (child.nodeType !== 1 || !seen(child)) continue;
        if (child.matches(CONTROLS)) { flush(); items.push(control(child)); inside(child); continue; }
        // A label is in its control's line already.
        if (child.tagName === 'LABEL' && child.control && seen(child.control)) {
          flush();
          inside(child);
          continue;
        }
        const heading = /^H([1-6])$/.exec(child.tagName);
        if (heading) { flush(); const said = tidy(words(child, true)) || tidy(words(child)); if (said) items.push({ said: '#'.repeat(heading[1]) + ' ' + said }); inside(child); continue; }
        const inline = getComputedStyle(child).display === 'inline';
        if (!inline) flush();
        walk(child);
        if (!inline) flush();
      }
    };
    walk(document.body);
    flush();
    // Controls of one use and one name get numbers, the ones that --nth takes.
    const useOf = item => Object.keys(USES).find(use => USES[use]?.includes(item.kind)) + ' ' + item.name.toLowerCase();
    const same = new Map();
    for (const item of items) if (item.el) same.set(useOf(item), [...(same.get(useOf(item)) || []), item]);
    for (const list of same.values()) if (list.length > 1) list.forEach((item, i) => { item.number = ' #' + (i + 1); });
    return items;
  }
  const lineOf = item => item.said ?? item.start + (item.number ?? '') + item.value;

  // ---- what the agent does ----

  /** The things with this name: those whose whole name it is, or else those that have it as a part. */
  function named(list, name, nameIn) {
    const want = tidy(name).toLowerCase(), whole = list.filter(item => nameIn(item).toLowerCase() === want);
    return whole.length ? whole : list.filter(item => want && nameIn(item).toLowerCase().includes(want));
  }
  const numbered = lines => lines.map((text, i) => i + 1 + '. ' + text);
  const tell = (el, ...types) => types.forEach(type => el.dispatchEvent(new Event(type, { bubbles: true })));

  /** Does one action. Answers what it did, or why it did not. */
  function act({ use, name, option, nth, text }) {
    const usable = shown().filter(item => item.el && (!USES[use] || USES[use].includes(item.kind)));
    const found = named(usable, name, item => item.name), asked = quote(tidy(name));
    if (!found.length) return { problem: 'Nothing that ' + use + ' can take has the name ' + asked + '.', next: 'Run read to see the names.' };
    if (nth && !found[nth - 1]) return { problem: 'Only ' + found.length + ' match ' + asked + '.', next: 'Give --nth a number from 1 to ' + found.length + '.' };
    if (!nth && found.length > 1) return { problem: found.length + ' controls match ' + asked + '. Nothing was done. They are:', lines: numbered(found.map(item => item.start + item.value)), next: 'Say which with --nth and its number.' };
    const { el, kind, name: whole } = found[(nth || 1) - 1], it = quote(whole);
    if (use === 'scroll') { el.scrollIntoView({ block: 'center' }); return { did: 'scrolled to ' + it }; }
    if (el.closest('[data-send]')) return { problem: it + ' is their own button. Only the person presses it.', next: 'Ask the person to press it, then run wait.' };
    if (isOff(el) || el.readOnly) return { problem: it + ' is ' + (el.readOnly ? 'read only' : 'disabled') + ' now.', next: 'Run read to see what the page asks first.' };
    if (use === 'press') { el.click(); return { did: 'pressed ' + it }; }
    if (use === 'fill') {
      if (el.maxLength >= 0 && text.length > el.maxLength) return { problem: it + ' takes ' + el.maxLength + ' characters at most.', next: 'Fill it with a shorter text.' };
      // The setter of the element itself, so a page that watches the value sees it as typed.
      if (el.isContentEditable) el.textContent = text;
      else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text);
      // A field for a number or a date drops a text that is none. Seen before the page is told, for a page may
      // take the text and empty the field itself.
      const dropped = text && el.value === '';
      tell(el, 'input', 'change');
      if (dropped) { say('Your agent emptied ' + it + '.'); return { problem: it + ' did not take this text, and is empty now.', next: 'Fill it with a text of the kind the field asks for.' }; }
      return { did: (text ? 'filled in ' : 'emptied ') + it };
    }
    if (kind !== 'list') {
      if (option !== undefined) return { problem: it + ' is not a list, so it has no options.', next: 'Pick it with no option.' };
      if (kind === 'radio' && isTicked(el)) return { problem: it + ' is picked already.', next: 'Nothing to do; pick another one to change it.' };
      el.click();
      return { did: (isTicked(el) ? 'ticked ' : 'unticked ') + it };
    }
    const options = [...el.options].filter(one => !one.disabled), label = one => tidy(one.label);
    const wanted = option === undefined ? options : named(options, option, label);
    if (option === undefined) return { problem: it + ' is a list. Its options are:', lines: numbered(options.map(label)), next: 'Pick it again with one of these options.' };
    if (!wanted.length) return { problem: 'No option of ' + it + ' has the name ' + quote(tidy(option)) + '. Its options are:', lines: numbered(options.map(label)), next: 'Pick it again with one of these options.' };
    if (wanted.length > 1) return { problem: wanted.length + ' options match ' + quote(tidy(option)) + '. Nothing was done. They are:', lines: numbered(wanted.map(label)), next: 'Pick it again with more of the name.' };
    wanted[0].selected = true;
    tell(el, 'input', 'change');
    return { did: 'picked ' + quote(label(wanted[0])) + ' in ' + it };
  }

  async function answer({ id, use, ...asked }) {
    let result;
    try {
      const before = shown().map(lineOf);
      result = use === 'read' ? { lines: before } : act({ use, ...asked });
      if (result.did) {
        say('Your agent ' + result.did + '.');
        await new Promise(done => setTimeout(done, 250));
        result.lines = shown().map(lineOf).filter(text => { const at = before.indexOf(text); if (at >= 0) before.splice(at, 1); return at < 0; });
      }
    } catch (error) {
      result = { problem: 'The page could not do it: ' + error, next: 'Run read to see the page as it is now, then try again.' };
    }
    // The link may have ended meanwhile.
    if (!on) return;
    const taken = await post('did', { id, ...result });
    if (taken.status === 413) await post('did', { id, did: result.did, problem: 'The page shows more than 1 MiB, so it was not read.', next: 'Ask the person to close the parts of the page they do not need, then run read.' });
  }

  // ---- the stream ----

  function listen() {
    document.body.append(line);
    const stream = new EventSource(here + 'stream');
    const end = () => {
      stream.close();
      on = false;
      say('The link to your agent has ended. Press the button to copy what you have before you close or reload this page.');
    };
    // The browser connects again by itself, until a server answers that this link is not its own.
    stream.onerror = () => {
      if (stream.readyState === EventSource.CLOSED) return end();
      waits = null;
      say('The connection to your agent broke. The page tries again by itself.');
    };
    stream.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.end) end();
      else if (message.reload) location.reload();
      else if (message.id) answer(message);
      else {
        // That nobody waits any more does not take away what the line says of a send or an action.
        if (message.listening) say('Your agent is listening.');
        else if (waits !== false && (waits === null || line.textContent === 'Your agent is listening.')) say('Your agent is not waiting right now. What you send is kept for it.');
        waits = message.listening;
      }
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', listen);
  else listen();
}

// ---- the server ----

/** Serves one page until its link ends. "open" starts it as a process of its own. */
export async function serve(name) {
  const { page, folder, port: usual } = placeOf(name);
  const secret = randomBytes(32).toString('hex');
  const tabs = [], actions = new Map(), arrivals = new Set();
  let address = '', connected = 0, lastAction = 0, waiter = null;
  let usedAt = Date.now(), attachedAt = Date.now();

  const reply = (res, status, body = '', type = 'text/plain; charset=utf-8', more = {}) => {
    res.writeHead(status, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      ...more,
    });
    if (body !== null) res.end(body);
  };
  const json = (res, value) => reply(res, 200, JSON.stringify(value), 'application/json');
  const tell = (tab, message) => tab.write('data: ' + JSON.stringify(message) + '\n\n');
  const setWaiter = res => {
    waiter = res;
    attachedAt = Date.now();
    for (const tab of tabs) tell(tab, { listening: res !== null });
  };

  function end(remove) {
    for (const tab of tabs.splice(0)) { tell(tab, { end: true }); tab.end(); }
    if (waiter) json(waiter, { ended: true });
    waiter = null;
    server.close();
    clearInterval(watch);
    if (remove) rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    else rmSync(join(folder, 'link.json'), { force: true });
    setTimeout(() => server.closeAllConnections(), 500);
  }

  /** What the agent's commands ask. */
  const asks = {
    reload(res) {
      json(res, { tab: tabs.length > 0, connected, usual: server.address().port === usual });
      if (tabs.length) tell(tabs.at(-1), { reload: true });
    },
    arrived(res, { after }) {
      if (connected > after) return json(res, {});
      const check = () => { if (connected > after) { arrivals.delete(check); json(res, {}); } };
      arrivals.add(check);
      res.on('close', () => arrivals.delete(check));
    },
    wait(res) {
      if (kept(folder).unread.length) return json(res, {});
      if (waiter) json(waiter, { replaced: true });
      setWaiter(res);
      res.on('close', () => { if (waiter === res) setWaiter(null); });
    },
    act(res, { action }) {
      const tab = tabs.at(-1);
      if (!tab) return json(res, { problem: 'The page is not open in a browser.', next: 'Run open to open it again.' });
      const id = ++lastAction;
      const finish = result => { clearTimeout(timer); actions.delete(id); json(res, result); };
      const timer = setTimeout(finish, 10_000, { problem: 'The page did not answer. Its tab may be asleep, or a dialog is open in it. It may still have been done.', next: 'Run read before you try again.' });
      actions.set(id, { tab, finish });
      tell(tab, { ...action, id });
    },
    close(res, { drop }) {
      const { length } = kept(folder).unread;
      if (length && !drop) return json(res, { unread: length });
      end(true);
      json(res, {});
    },
  };

  /** A request's body, or null when it is too big. The rest of one that is too big is read and thrown away. */
  async function bodyOf(req) {
    const parts = [];
    let size = 0;
    for await (const part of req) if ((size += part.length) <= MAX_BODY) parts.push(part);
    return size > MAX_BODY ? null : parse(Buffer.concat(parts).toString('utf8')) ?? {};
  }

  async function answer(req, res) {
    // A browser may still have a connection from before the end. It asks again on a new one, which the next server has.
    if (!server.listening) return req.socket.destroy();
    const { host, origin, authorization, 'content-type': type } = req.headers;
    if (host !== address) return reply(res, 403);
    if (req.url === '/agent') {
      // A browser puts an Origin on every POST, so this route is never a page's.
      if (req.method !== 'POST' || origin !== undefined || authorization !== 'Bearer ' + secret) return reply(res, 403);
      const body = await bodyOf(req);
      if (!body) return reply(res, 413);
      usedAt = Date.now();
      try { utimesSync(folder, new Date(), new Date()); } catch { /* only its age */ }
      return Object.hasOwn(asks, body.do) ? asks[body.do](res, body) : reply(res, 400);
    }
    const [, given, what, ...rest] = req.url.split('/');
    if (given !== secret) return reply(res, 403);
    const asked = req.method + ' ' + [what, ...rest].join('/');
    if (asked === 'GET ') {
      let html;
      try { html = readFileSync(page, 'utf8'); } catch { return reply(res, 404, 'The file of this page is gone.'); }
      const { text, policy } = linked(html);
      return reply(res, 200, text, 'text/html; charset=utf-8', { 'Content-Security-Policy': policy });
    }
    if (asked === 'GET stream') {
      if (req.headers['sec-fetch-site'] !== 'same-origin') return reply(res, 403);
      reply(res, 200, null, 'text/event-stream');
      tabs.push(res);
      connected++;
      tell(res, { listening: waiter !== null });
      res.on('close', () => {
        if (tabs.includes(res)) tabs.splice(tabs.indexOf(res), 1);
        attachedAt = Date.now();
        for (const { tab, finish } of [...actions.values()]) if (tab === res) finish({ problem: 'The page was closed or loaded again before it answered.', next: 'Run read to see whether it was done.' });
      });
      for (const check of [...arrivals]) check();
      return;
    }
    if (asked !== 'POST send' && asked !== 'POST did') return reply(res, 404);
    if (origin !== 'http://' + address || !/^application\/json\s*(;|$)/i.test(type ?? '')) return reply(res, 403);
    const body = await bodyOf(req);
    if (!body) return reply(res, 413);
    if (what === 'did') {
      actions.get(body.id)?.finish({ did: body.did, problem: body.problem, lines: body.lines, next: body.next });
      return json(res, {});
    }
    if (typeof body.text !== 'string') return reply(res, 400);
    put(folder, 'send-' + (kept(folder).last + 1) + '.txt', body.text);
    usedAt = Date.now();
    const heard = waiter;
    if (heard) { setWaiter(null); json(heard, {}); }
    json(res, { heard: heard !== null });
  }

  const server = createServer((req, res) => answer(req, res).catch(() => (res.headersSent ? res.destroy() : reply(res, 500))));
  const listen = port => new Promise((done, failed) => server.once('error', failed).listen(port, HOST, () => done(server.off('error', failed))));
  const watch = setInterval(() => {
    const now = Date.now();
    if (tabs.length || waiter) attachedAt = now;
    if (now - attachedAt > 30 * MINUTE || now - usedAt > DAY / 2) end(false);
  }, MINUTE / 2);

  mkdirSync(folder, { recursive: true, mode: 0o700 });
  try {
    await listen(usual);
  } catch {
    // Two commands may have started a server at once. The first one has the port and this page's link.
    await sleep(500);
    const first = await call(folder, { do: 'arrived', after: -1 }, 2000);
    if (first && !first.late) return clearInterval(watch);
    await listen(0);
  }
  const { port } = server.address();
  address = HOST + ':' + port;
  put(folder, 'link.json', JSON.stringify({ page, port, pid: process.pid, secret }));
}

// ---- the commands ----

/** What a page's server wrote of itself, or null when there is no link. */
function linkOf(folder) {
  try { return parse(readFileSync(join(folder, 'link.json'), 'utf8')); } catch { return null; }
}

/** Asks a page's server. Answers null when there is none, and { late: true } when it took too long. */
function call(folder, body, ms) {
  return new Promise(done => {
    const link = linkOf(folder);
    if (!link) return done(null);
    const sent = Buffer.from(JSON.stringify(body));
    const headers = { Authorization: 'Bearer ' + link.secret, 'Content-Type': 'application/json', 'Content-Length': sent.length };
    let timer;
    const finish = value => { clearTimeout(timer); done(value); };
    const req = request({ host: HOST, port: link.port, path: '/agent', method: 'POST', headers, agent: false }, async res => {
      try {
        let text = '';
        for await (const part of res.setEncoding('utf8')) text += part;
        finish(res.statusCode === 200 ? parse(text) : res.statusCode === 413 ? { problem: 'That is more than 1 MiB.', next: 'Send a shorter text.' } : null);
      } catch {
        finish(null);
      }
    });
    req.on('error', () => finish(null));
    if (ms !== undefined) timer = setTimeout(() => { done({ late: true }); req.destroy(); }, ms);
    req.end(sent);
  });
}

/** Starts the default browser with an address. Answers what went wrong, if anything. */
function startBrowser(address) {
  // By their whole paths, so a file of that name in the working folder is not run.
  const program = { win32: join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), darwin: '/usr/bin/open' }[process.platform] ?? '/usr/bin/xdg-open';
  return new Promise(done => {
    const child = spawn(program, [address], { detached: true, stdio: 'ignore' });
    child.once('error', () => done('no browser could be started here'));
    child.once('spawn', () => { child.unref(); done(); });
  });
}

async function readInput() {
  let text = '';
  for await (const part of process.stdin.setEncoding('utf8')) text += part;
  return text;
}

/** Waits until the text has left this process, so a wait notes a send only after it printed it. */
const printOut = text => new Promise((done, failed) => process.stdout.write(text, error => (error ? failed(error) : done())));

const USAGE = 'usage: node page-link.mjs open|wait|read|press|pick|fill|scroll|close <page.html> [name] [option or -] [--for seconds] [--nth number] [--drop]\n'
  + 'NEXT: Run it again with a command and the arguments it takes, in that order.\n';

/** Runs one command and answers its exit code. A test brings its own output, input and start of the browser. */
export async function run(args, { out = printOut, start = startBrowser, input = readInput } = {}) {
  const flags = {}, plain = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--drop') flags.drop = true;
    else if (args[i] === '--for' || args[i] === '--nth') flags[args[i].slice(2)] = Number(args[++i]);
    else plain.push(args[i]);
  }
  const [command, file, name, option] = plain;
  const say = text => out(show(text) + '\n');
  // A refusal says what failed, then on a NEXT line what to do instead (AGENTS.md, "Refusals").
  const fails = async (text, next) => { await say(text); await say('NEXT: ' + next); return 1; };
  const counts = { open: 2, wait: 2, read: 2, close: 2, press: 3, scroll: 3, fill: 4, pick: option === undefined ? 3 : 4 };
  const badFlag = (flags.for !== undefined && !(flags.for >= 0)) || (flags.nth !== undefined && !(Number.isInteger(flags.nth) && flags.nth > 0));
  if (!Object.hasOwn(counts, command ?? '') || plain.length !== counts[command] || badFlag || (command === 'fill' && option !== '-')) { await out(USAGE); return 2; }
  const { page, folder } = placeOf(file);

  if (command === 'open') {
    if (!existsSync(page)) return fails('not opened: there is no file ' + page, 'Name the page file that render.mjs wrote.');
    try {
      for (const old of readdirSync(base())) {
        const path = join(base(), old);
        if (/^[0-9a-f]{32}$/.test(old) && path !== folder && Date.now() - statSync(path).mtimeMs > 7 * DAY) rmSync(path, { recursive: true, force: true });
      }
    } catch { /* there are no links yet, or another command deletes the same folder */ }
    let link = await call(folder, { do: 'reload' }, 5000);
    if (!link || link.late) {
      mkdirSync(base(), { recursive: true, mode: 0o700 });
      const server = spawn(process.execPath, [SELF, 'serve', page], { cwd: base(), detached: true, stdio: 'ignore', windowsHide: true });
      server.on('error', () => {});
      server.unref();
      for (const until = Date.now() + 10_000; (!link || link.late) && Date.now() < until; await sleep(50)) link = await call(folder, { do: 'reload' }, 5000);
    }
    if (!link || link.late) return fails('not opened: the server did not start', 'Run open again; if it fails the same way, tell the person the link cannot start here.');
    // From the link's own file: what answers on the port does not choose what is opened.
    const { port, secret } = linkOf(folder) ?? {};
    const problem = link.tab ? undefined : await start('http://' + HOST + ':' + port + '/' + secret + '/');
    if (problem) return fails('not opened: ' + problem, 'Give the person the page file to open in their browser, then run wait.');
    const arrived = await call(folder, { do: 'arrived', after: link.connected }, 20_000);
    if (!arrived || arrived.late) return fails('not opened: no tab connected in 20 seconds', 'Run open again; if no tab connects, give the person the page file to open.');
    await say(link.tab ? 'The page was loaded again in its tab.' : 'The page is open in the browser.');
    if (!link.usual) await say('Another program has the port that this page had before, so what the page kept in the browser is not there this time.');
    return 0;
  }

  if (command === 'wait') {
    const until = flags.for === undefined ? Infinity : Date.now() + flags.for * 1000;
    for (let ended = false; ;) {
      const { unread: [number, ...more] } = kept(folder);
      if (number) {
        const path = join(folder, 'send-' + number + '.txt');
        const text = readFileSync(path, 'utf8'), size = Buffer.byteLength(text), short = size <= MAX_PRINTED;
        // One line first and the text last, so nothing in the text can pass for another send.
        await out(show('Send ' + number + ', ' + size + ' bytes, ' + more.length + ' more waiting' + (short ? '' : ', too long to print') + ': ' + path) + '\n'
          + (short ? text.split('\n').map(show).join('\n') + '\n' : ''));
        put(folder, 'handed', String(number));
        return 0;
      }
      if (ended) return fails(ENDED, ENDED_NEXT);
      if (Date.now() >= until) { await say('nothing yet'); return 0; }
      const answer = await call(folder, { do: 'wait' }, until === Infinity ? undefined : until - Date.now());
      if (answer?.replaced) { await say('Another wait for this page took over.'); return 0; }
      // One more look at the folder: a send may have come just before the end.
      ended = !answer || answer.ended === true;
    }
  }

  if (command === 'close') {
    let answer = await call(folder, { do: 'close', drop: flags.drop }, 10_000);
    if (!answer || answer.late) {
      const { length } = kept(folder).unread;
      answer = length && !flags.drop ? { unread: length } : {};
      if (!answer.unread) rmSync(folder, { recursive: true, force: true });
    }
    if (answer.unread) return fails('Not closed: ' + answer.unread + (answer.unread === 1 ? ' send was' : ' sends were') + ' not handed over.', 'Run wait to get it, or close with --drop to lose it.');
    await say('The link is closed.');
    return 0;
  }

  const action = { use: command, name, option, nth: flags.nth };
  // One line end at the end is the shell's, and not a part of the text.
  if (command === 'fill') action.text = (await input()).replace(/^\ufeff/, '').replace(/\r\n/g, '\n').replace(/\n$/, '');
  const result = await call(folder, { do: 'act', action });
  if (!result) return fails(ENDED, ENDED_NEXT);
  const { did, problem, lines = [], next } = result;
  if (did) await say(did[0].toUpperCase() + did.slice(1) + '.');
  if (problem) await say(problem);
  if (lines.length) await out(lines.map(text => show(text) + '\n').join(''));
  if (!problem) return 0;
  await say('NEXT: ' + (typeof next === 'string' && next ? next : 'Run read to see the page as it is now.'));
  return 1;
}

/** True when this file was started, and not read by another one. */
function started() {
  try { return realpathSync.native(process.argv[1]) === realpathSync.native(SELF); } catch { return false; }
}
if (started()) {
  if (process.argv[2] === 'serve') await serve(process.argv[3]);
  else process.exitCode = await run(process.argv.slice(2));
}
