// Tests for Brigade's pinned runtime packages, runtime loader (./deps.ts),
// structural types (./mcp-types.ts), and BrigadeTransport / SDK Server integration.

import { appLibrary, RESOURCE_MIME_TYPE } from '../panel/app-library.ts';
import { MARKDOWN_BUNDLE, markdownLibrary } from '../panel/markdown-library.ts';
import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface, type Interface } from 'node:readline';
import { PassThrough } from 'node:stream';
import {
  DEPS_REFUSAL_NEXT,
  DEPS_REFUSALS,
  DepsRefused,
  ensureDepsDir,
  hasDepsEntries,
  loadBrigadeDeps,
  loadDepsFrom,
  lockHash16,
  SHIPPED_DEPS,
} from './deps.ts';
import { DEFAULTS } from './names.ts';
import { startService } from './service.ts';
import { installPackages } from './package-install.ts';
import { runShim } from './shim.ts';
import { connect } from './stand-in.mts';
import { openMcpConnection } from './tools.ts';
import { HANG_MS, comes } from './wait.mts';
import { BrigadeTransport } from './wire.ts';
import type { BrigadeDeps } from './mcp-types.ts';
import type { McpService } from './tools.ts';
import type { Noted } from './files.ts';

/** The shim's limits, none of which a test here may meet. */
const NO_LIMITS = { greetingMs: 10 * HANG_MS, startAgainMs: 10 * HANG_MS, patienceMs: 10 * HANG_MS, prepareMs: 10 * HANG_MS };

const ROOT = join(import.meta.dirname, '..', '..');
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbd-')));

after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

// Holds brigade-service C101.
test('brigade/deps and tests/container carry byte-for-byte identical pinned manifests and lockfiles', () => {
  const shipped = join(ROOT, 'brigade', 'deps');
  const container = join(ROOT, 'tests', 'container');
  for (const name of ['deps-package.json', 'deps-package-lock.json']) {
    const a = readFileSync(join(shipped, name));
    const b = readFileSync(join(container, name));
    assert.equal(Buffer.compare(a, b), 0, `${name} must match byte-for-byte between brigade/deps and tests/container`);
  }

  const manifest = JSON.parse(readFileSync(join(shipped, 'deps-package.json'), 'utf8'));
  assert.equal(manifest.scripts, undefined, 'deps-package.json must have no scripts');
  assert.equal(manifest.optionalDependencies, undefined, 'deps-package.json must have no optionalDependencies');
  assert.deepEqual(Object.keys(manifest.dependencies).sort(), [
    '@agentclientprotocol/sdk',
    '@modelcontextprotocol/ext-apps',
    '@modelcontextprotocol/sdk',
    '@peculiar/x509',
    'marked',
    'parse5',
    'qrcode-generator',
    'reflect-metadata',
    'smol-toml',
    'vscode-jsonrpc',
    'ws',
  ]);

  const lock = JSON.parse(readFileSync(join(shipped, 'deps-package-lock.json'), 'utf8'));
  assert.equal(lock.lockfileVersion, 3);
  for (const [pkgPath, meta] of Object.entries<any>(lock.packages)) {
    if (!pkgPath) continue;
    assert.notEqual(meta.hasInstallScript, true, `${pkgPath} must not have install scripts`);
    assert.notEqual(meta.optional, true, `${pkgPath} must not be optional`);
    assert.match(meta.integrity ?? '', /^sha512-/, `${pkgPath} must carry sha512 integrity`);
  }
});

// Holds brigade-service C101.
test('deps loader enforces GRIMOIRE_DEPS_DIR, GRIMOIRE_NO_INSTALL=1 refusal NEXT:, and atomic install', async () => {
  const emptyDir = join(work, 'empty');
  mkdirSync(emptyDir, { recursive: true });

  await assert.rejects(
    () => ensureDepsDir({ folder: emptyDir, env: { GRIMOIRE_DEPS_DIR: emptyDir }, containerDir: '' }),
    err => err instanceof DepsRefused && err.message.includes(DEPS_REFUSALS.invalidDir) && err.message.includes(`NEXT: ${DEPS_REFUSAL_NEXT}`),
  );

  await assert.rejects(
    () => ensureDepsDir({ folder: emptyDir, env: { GRIMOIRE_NO_INSTALL: '1' }, containerDir: emptyDir }),
    err => err instanceof DepsRefused && err.message.includes(DEPS_REFUSALS.missing) && err.message.includes(`NEXT: ${DEPS_REFUSAL_NEXT}`),
  );

  // Simulate atomic install into <data>/deps/<lockSha256_16>/ using a fake ci runner.
  const dataDir = join(work, 'data-atomic');
  const hash = lockHash16(SHIPPED_DEPS);
  let ciCalls = 0;
  // GRIM-518: a process that only reads, as the voice server, refuses where it would install, and runs no npm.
  await assert.rejects(
    ensureDepsDir({ folder: join(work, 'read-only'), env: {}, containerDir: '', canInstall: false, ci: async () => assert.fail('no install') }),
    error => error instanceof DepsRefused && /\nNEXT: /.test(error.message),
  );
  assert.equal(existsSync(join(work, 'read-only', 'deps')), false);
  const fakeEntryParts = [
    ['@modelcontextprotocol', 'sdk', 'dist', 'esm', 'server', 'index.js'],
    ['@modelcontextprotocol', 'sdk', 'dist', 'esm', 'types.js'],
    ['@modelcontextprotocol', 'sdk', 'dist', 'esm', 'validation', 'ajv-provider.js'],
    ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'server', 'index.js'],
    ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'app.js'],
    ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'app-with-deps.js'],
    ['ws', 'wrapper.mjs'],
    ['@agentclientprotocol', 'sdk', 'dist', 'v1', 'stable', 'acp.js'],
    ['vscode-jsonrpc', 'lib', 'node', 'main.js'],
    ['qrcode-generator', 'dist', 'qrcode.js'],
    ['reflect-metadata', 'Reflect.js'],
    ['@peculiar', 'x509', 'build', 'index.js'],
    ['smol-toml', 'dist', 'index.js'],
    ['parse5', 'dist', 'index.js'],
    ['marked', 'lib', 'marked.esm.js'],
    ['marked', 'lib', 'marked.umd.js'],
  ];
  const fakeCi = async (folder: string) => {
    ciCalls++;
    assert.equal(existsSync(join(folder, 'package.json')), true);
    assert.equal(existsSync(join(folder, 'package-lock.json')), true);
    for (const parts of fakeEntryParts) {
      const target = join(folder, 'node_modules', ...parts);
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, 'export {};\n');
    }
    return { end: 'done' as const };
  };
  // GRIM-518: an install without the App class's browser build, which each MCP App page carries, is not whole.
  const noBundle = join(work, 'no-bundle');
  for (const parts of fakeEntryParts.filter(parts => parts.at(-1) !== 'app-with-deps.js')) {
    mkdirSync(join(noBundle, 'node_modules', ...parts, '..'), { recursive: true });
    writeFileSync(join(noBundle, 'node_modules', ...parts), 'export {};\n');
  }
  assert.equal(hasDepsEntries(noBundle), false);
  // Nor is one without the SDK's validator, which checks each voice call's arguments.
  const noValidator = join(work, 'no-validator');
  for (const parts of fakeEntryParts.filter(parts => parts.at(-1) !== 'ajv-provider.js')) {
    mkdirSync(join(noValidator, 'node_modules', ...parts, '..'), { recursive: true });
    writeFileSync(join(noValidator, 'node_modules', ...parts), 'export {};\n');
  }
  assert.equal(hasDepsEntries(noValidator), false);

  // Concurrent calls deduplicate into one atomic install.
  const [dirA, dirB] = await Promise.all([
    ensureDepsDir({ folder: dataDir, env: {}, ci: fakeCi, containerDir: '' }),
    ensureDepsDir({ folder: dataDir, env: {}, ci: fakeCi, containerDir: '' }),
  ]);
  assert.equal(ciCalls, 1);
  assert.equal(dirA, join(dataDir, 'deps', hash));
  assert.equal(dirB, dirA);
  assert.equal(hasDepsEntries(dirA), true);

  // Subsequent call hits the installed lockfile with zero ci calls.
  const dirC = await ensureDepsDir({ folder: dataDir, env: {}, ci: fakeCi, containerDir: '' });
  assert.equal(ciCalls, 1);
  assert.equal(dirC, dirA);

  // A failed install cleans up `.new` and throws DepsRefused with NEXT:.
  const failData = join(work, 'data-fail');
  const noted: Noted[] = [];
  await assert.rejects(
    () =>
      ensureDepsDir({
        folder: failData,
        env: {},
        containerDir: '',
        noted: line => noted.push(line),
        ci: async () => ({ end: 'failed', problem: new Error('offline'), isIntegrity: false }),
      }),
    err => err instanceof DepsRefused && err.message.includes(DEPS_REFUSALS.failed) && err.message.includes(`NEXT: ${DEPS_REFUSAL_NEXT}`),
  );
  assert.equal(existsSync(join(failData, 'deps', hash)), false);
  assert.equal(existsSync(join(failData, 'deps', `${hash}.new`)), false);
  assert.deepEqual(noted, [{ what: 'deps install', end: 'failed', integrity: 'no' }]);

  // GRIMOIRE_DEPS_DIR overrides everything when valid.
  const customDir = join(work, 'custom-deps');
  cpSync(dirA, customDir, { recursive: true });
  const chosen = await ensureDepsDir({ folder: failData, env: { GRIMOIRE_DEPS_DIR: customDir, GRIMOIRE_NO_INSTALL: '1' }, containerDir: '' });
  assert.equal(chosen, customDir);
});

// Holds brigade-service C16, C101.
test('an install outlives the plugin folder it came from, starts clean, and puts the old copy back when the new one cannot take its place', async () => {
  const root = join(work, 'package-install');
  const [from, to] = [join(root, 'plugin'), join(root, 'packages')];
  const ship = (lock: string) => {
    mkdirSync(from, { recursive: true });
    writeFileSync(join(from, 'one.json'), '{}');
    writeFileSync(join(from, 'one-lock.json'), lock);
  };
  const noted: Noted[] = [];
  const install = {
    from, shipped: { manifest: 'one.json', lock: 'one-lock.json' }, to, what: 'one install', ms: 1000, signal: new AbortController().signal,
    noted: (line: Noted) => void noted.push(line),
    hasEntries: (folder: string) => existsSync(join(folder, 'entry.js')),
    ci: async (folder: string) => {
      assert.deepEqual(readdirSync(folder).sort(), ['package-lock.json', 'package.json'], 'nothing of a run cut short');
      writeFileSync(join(folder, 'entry.js'), readFileSync(join(folder, 'package-lock.json')));
      rmSync(from, { recursive: true });
      return { end: 'done' as const };
    },
  };
  for (const left of ['new', 'old']) {
    mkdirSync(`${to}.${left}`, { recursive: true });
    writeFileSync(join(`${to}.${left}`, 'entry.js'), 'left');
  }
  ship('{"v":1}');
  await installPackages(install);
  assert.equal(readFileSync(join(to, 'entry.js'), 'utf8'), '{"v":1}');
  assert.deepEqual([existsSync(`${to}.new`), existsSync(`${to}.old`), noted], [false, false, []]);

  ship('{"v":2}');
  // The new copy is gone by the time it is to take its place.
  const hasEntries = (folder: string) => install.hasEntries(folder) && (rmSync(folder, { recursive: true }), true);
  await assert.rejects(installPackages({ ...install, hasEntries }));
  assert.equal(readFileSync(join(to, 'entry.js'), 'utf8'), '{"v":1}');
  assert.deepEqual([existsSync(`${to}.old`), noted], [false, [{ what: 'one install', end: 'replace', integrity: 'no' }]]);
});

// Holds brigade-service C101.
test('real pinned @modelcontextprotocol/sdk, @modelcontextprotocol/ext-apps, @agentclientprotocol/sdk, and ws match mcp-types contracts', async () => {
  const deps = await loadBrigadeDeps({ folder: join(work, 'real-deps') });
  assert.equal(hasDepsEntries(deps.dir), true);

  // smol-toml: a quoted table name as Codex writes it, and a throw on text that is not TOML.
  assert.deepEqual(JSON.parse(JSON.stringify(deps.toml.parse("[projects.'C:\\\\a b']\ntrust_level = \"trusted\"\n"))), { projects: { 'C:\\\\a b': { trust_level: 'trusted' } } });
  assert.throws(() => deps.toml.parse('[a]\n[a]\n'));

  // marked: its lexer and tokenizer, whose tokens ../message-markdown.mjs reads.
  assert.deepEqual([Object.keys(deps.markdown), deps.markdown.lexer('# a')[0].type], [['lexer', 'Tokenizer'], 'heading']);

  // @modelcontextprotocol/sdk
  assert.equal(typeof deps.sdk.Server, 'function');
  assert.equal(typeof deps.sdk.McpError, 'function');
  assert.equal(deps.sdk.ErrorCode.MethodNotFound, -32601);
  assert.equal(deps.sdk.ErrorCode.InvalidParams, -32602);
  assert.equal(deps.sdk.ErrorCode.ParseError, -32700);
  const loadedAgain = await loadDepsFrom(deps.dir);
  assert.equal(loadedAgain.sdk.Server, deps.sdk.Server);

  // @modelcontextprotocol/ext-apps
  const { extApps } = deps;
  assert.equal(extApps.EXTENSION_ID, 'io.modelcontextprotocol/ui');
  assert.equal(extApps.RESOURCE_MIME_TYPE, 'text/html;profile=mcp-app');
  // The pages' own constant (GRIM-518) is the package's.
  assert.equal(RESOURCE_MIME_TYPE, extApps.RESOURCE_MIME_TYPE);
  // The App class's browser build goes inline into each page, as one script that sets McpApps; a build that cannot stand inline makes none.
  const BUNDLE = ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'app-with-deps.js'];
  for (const [name, text] of [['no-exports', 'var a=1;'], ['script-end', 'var a="</script>";export{a as App,a as PostMessageTransport};'], ['comment', 'var a="<!--";export{a as App,a as PostMessageTransport};'], ['import-left', 'import{x}from"y";var a=1;export{a as App,a as PostMessageTransport};'], ['no-app', 'var a=1;export{a as PostMessageTransport};']]) {
    const dir = join(work, `bundle-${name}`);
    mkdirSync(join(dir, 'node_modules', ...BUNDLE, '..'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', ...BUNDLE), text);
    assert.throws(() => appLibrary(dir), /ext-apps browser build[^\n]*\nNEXT: /, name);
  }
  for (const [name, text] of [['no-exports', 'var a=1;'], ['script-end', 'module.exports={a:"</script>"};'], ['hole', 'module.exports={a:"{{style}}"};']]) {
    const dir = join(work, `markdown-${name}`);
    mkdirSync(join(dir, 'node_modules', ...MARKDOWN_BUNDLE, '..'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', ...MARKDOWN_BUNDLE), text);
    assert.throws(() => markdownLibrary(dir), /marked browser build[^\n]*\nNEXT: /, name);
  }
  assert.match(appLibrary(deps.dir), /^const McpApps = \(\(\) => \{\n'use strict';\n[\s\S]*\nreturn \{ App: [\w$]+, PostMessageTransport: [\w$]+ \};\n\}\)\(\);\n$/);
  assert.equal(extApps.RESOURCE_URI_META_KEY, 'ui/resourceUri');
  assert.deepEqual(
    extApps.getUiCapability({ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }),
    { mimeTypes: ['text/html;profile=mcp-app'] },
  );
  assert.equal(extApps.schemas.McpUiResourceCspSchema.safeParse({ connectDomains: [], resourceDomains: [] }).success, true);
  assert.equal(extApps.schemas.McpUiToolMetaSchema.safeParse({ resourceUri: 'ui://brigade/pages/skill-page.html', visibility: ['model', 'app'] }).success, true);
  assert.equal(
    extApps.schemas.McpUiInitializeRequestSchema.safeParse({
      jsonrpc: '2.0',
      id: 1,
      method: 'ui/initialize',
      params: { appInfo: { name: 'skill-page', version: '1.0.0' }, appCapabilities: {}, protocolVersion: '2026-01-26' },
    }).success,
    true,
  );
  assert.equal(
    extApps.schemas.McpUiMessageRequestSchema.safeParse({
      jsonrpc: '2.0',
      id: 2,
      method: 'ui/message',
      params: { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    }).success,
    true,
  );
  assert.equal(
    extApps.schemas.McpUiOpenLinkRequestSchema.safeParse({
      jsonrpc: '2.0',
      id: 3,
      method: 'ui/open-link',
      params: { url: 'http://127.0.0.1:45123/pages/p1#sec' },
    }).success,
    true,
  );
  assert.equal(
    extApps.schemas.McpUiSizeChangedNotificationSchema.safeParse({
      jsonrpc: '2.0',
      method: 'ui/notifications/size-changed',
      params: { width: 400, height: 300 },
    }).success,
    true,
  );
  assert.equal(
    extApps.schemas.McpUiToolResultNotificationSchema.safeParse({
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: 'opened' }], structuredContent: { pageId: 'p1' } },
    }).success,
    true,
  );

  // @agentclientprotocol/sdk: the client app, the line stream and the error class acp.ts uses
  assert.equal(typeof deps.acp.client, 'function');
  assert.equal(typeof deps.acp.client().onRequest, 'function');
  assert.equal(typeof deps.acp.ndJsonStream, 'function');
  assert.equal(new deps.acp.RequestError(-32601, 'x').code, -32601);

  // vscode-jsonrpc: the stream reader and writer, the connection and the error class lsp.ts uses
  for (const name of ['createMessageConnection', 'StreamMessageReader', 'StreamMessageWriter']) assert.equal(typeof deps.jsonrpc[name as keyof typeof deps.jsonrpc], 'function', name);
  assert.equal(new deps.jsonrpc.ResponseError(-32601, 'x').code, -32601);
  assert.equal(deps.jsonrpc.ErrorCodes.MessageWriteError, -32099);

  // ws WebSocketServer + WebSocket loopback round-trip
  const { WebSocket, WebSocketServer } = deps.ws;
  const httpServer = createServer();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 }) as any;
  httpServer.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws: unknown) => wss.emit('connection', ws, req));
  });
  await new Promise<void>(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as net.AddressInfo;
  try {
    const echo = await new Promise((resolve, reject) => {
      wss.once('connection', (serverWs: any) => {
        serverWs.on('message', (data: any) => serverWs.send(`echo:${data.toString()}`));
      });
      const clientWs = new WebSocket(`ws://127.0.0.1:${port}`);
      clientWs.on('error', reject);
      clientWs.on('open', () => clientWs.send('ping'));
      clientWs.on('message', (data: any) => {
        clientWs.close();
        resolve(data.toString());
      });
    });
    assert.equal(echo, 'echo:ping');
  } finally {
    wss.close();
    await new Promise(resolve => httpServer.close(resolve));
  }
});

// Holds brigade-service C51, brigade-service C102.
test('BrigadeTransport preserves write-flush callback, raw _meta, pre-init, error codes, and extension hooks', async () => {
  const deps = await loadBrigadeDeps({ folder: join(work, 'transport-deps') });
  const writes: any[] = [];
  const flushes: { id: unknown; ok: boolean }[] = [];
  const allWritten = Promise.withResolvers<void>();
  let problem: any;
  const fakeSocket = {
    write(chunk: string, cb?: (problem?: Error) => void) {
      writes.push(JSON.parse(chunk.trim()));
      cb?.(problem);
      if (writes.length >= 7) allWritten.resolve();
      return true;
    },
  };
  let mcp: any;
  const transport = new BrigadeTransport(fakeSocket as unknown as net.Socket, {
    onWritten: (msg, ok) => {
      flushes.push({ id: msg.id, ok });
      mcp?.notifyWritten(msg, ok);
    },
  });
  const inboxWritten: unknown[] = [];
  const seenMeta: unknown[] = [];
  let starts = 0;
  let ends = 0;
  const who = { connection: 'c1', isStranger: false, isOpen: true };
  const ext = {
    tools: () => [{ name: 'ext_echo', description: 'Echo', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }],
    handlesTool: (name: string) => name === 'ext_echo',
    callTool: async (_name: string, _who: unknown, args: Record<string, unknown>, _signal: unknown, meta: unknown) => {
      seenMeta.push(meta);
      return { content: [{ type: 'text', text: `ext:${JSON.stringify(args)}` }], structuredContent: { ok: true } };
    },
    resources: () => [{ uri: 'ui://brigade/ext.html', name: 'Ext', mimeType: 'text/html;profile=mcp-app' }],
    readResource: (_who: unknown, uri: string) => (uri === 'ui://brigade/ext.html' ? [{ uri, mimeType: 'text/html;profile=mcp-app', text: '<p>ok</p>' }] : undefined),
  };
  const service = {
    version: '1.0.0',
    restart: { waits: false, open: () => 0, now: () => {} },
    members: {
      leadOf: () => ({}),
      reset: () => {},
      untold: () => [],
      rejoinNotes: () => [],
      resumeNotes: () => [],
      inbox: () => [],
      written: (_sig: unknown, ok: boolean): unknown => inboxWritten.push(ok),
    },
    code: { call: async () => ({ text: 'code' }) },
    edits: { call: async () => [] },
    leads: { release: () => {}, seen: () => {} },
    panel: { read: () => undefined, call: async () => ({ text: 'panel' }), view: () => ({ text: 'view' }) },
    seats: { release: () => {} },
    paneKeys: { release: () => {} },
    voice: { call: async () => ({ text: 'voice' }) },
    phone: { call: async () => ({ text: 'phone' }) },
    wakes: { release: () => {}, activity: () => {}, opened: () => {}, ping: () => {} },
    newerCopy: () => undefined,
    extensions: [ext],
  };

  mcp = openMcpConnection({
    sdk: deps.sdk,
    transport,
    service: service as unknown as McpService,
    who,
    onRequestStart: () => starts++,
    onRequestEnd: () => ends++,
  });

  // Pre-initialize tool call + non-object _meta (codex.test.mts:149 invariant).
  await mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ext_echo', arguments: { x: 1 }, _meta: ['bad'] } });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 2, method: 'initialize', params: {} });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 3, method: 'resources/list', params: {} });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://brigade/missing.html' } });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'no_such_tool', arguments: {} } });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 6, method: 'unknown/method', params: {} });
  await mcp.handleMessage(undefined);

  await allWritten.promise;
  assert.deepEqual(seenMeta, [['bad']]);
  assert.equal(writes.find(m => m.id === 1).result.content[0].text, 'ext:{"x":1}');
  assert.equal(writes.find(m => m.id === 2).result.protocolVersion, '2025-11-25');
  assert.equal(writes.find(m => m.id === 3).result.resources[0].uri, 'ui://brigade/ext.html');
  assert.equal(writes.find(m => m.id === 4).error.code, -32002);
  assert.equal(writes.find(m => m.id === 5).error.code, -32602);
  assert.equal(writes.find(m => m.id === 6).error.code, -32601);
  assert.equal(writes.find(m => m.id === null).error.code, -32700);
  assert.deepEqual(inboxWritten, [true, false]);
  assert.equal(starts, 6);
  assert.equal(ends, 6);
  assert.equal(flushes.some(f => f.id === 1 && f.ok), true);

  // brigade-service C51: a good answer whose write fails counts as not written, so what it carried goes again.
  const failedWrite = Promise.withResolvers();
  service.members.written = (_sig, ok) => failedWrite.resolve(ok);
  problem = new Error('EPIPE');
  await mcp.handleMessage({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'ext_echo', arguments: { x: 2 } } });
  assert.equal(await failedWrite.promise, false);
  assert.equal(writes.at(-1).result.content[0].text, 'ext:{"x":2}');
  assert.deepEqual(flushes.at(-1), { id: 10, ok: false });
  problem = undefined;

  // Malformed JSON-RPC frames are rejected/ignored before SDK dispatch and never leak request counts.
  const malformedReady = Promise.withResolvers<void>();
  const prevWrites = writes.length;
  const checkMalformed = () => {
    if (writes.length >= prevWrites + 3) malformedReady.resolve();
  };
  const origWrite = fakeSocket.write;
  fakeSocket.write = (chunk, cb) => {
    const ok = origWrite(chunk, cb);
    checkMalformed();
    return ok;
  };
  await mcp.handleMessage({ id: 7, method: 'ping', params: {} });
  await mcp.handleMessage({ jsonrpc: '2.0', id: null, method: 'ping', params: {} });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 8, method: 'ping', params: ['bad'] });
  await mcp.handleMessage({ method: 'notifications/ignored' });
  await malformedReady.promise;
  assert.equal(writes[prevWrites].error.code, -32600);
  assert.equal(writes[prevWrites].id, 7);
  assert.equal(writes[prevWrites + 1].error.code, -32600);
  assert.equal(writes[prevWrites + 1].id, null);
  assert.equal(writes[prevWrites + 2].error.code, -32600);
  assert.equal(writes[prevWrites + 2].id, 8);
  assert.equal(starts, 7);
  assert.equal(ends, 7);

  // transport.onerror settles any in-flight tracking so answering never leaks.
  const hold = Promise.withResolvers<void>();
  const slowService = {
    ...service,
    extensions: [
      {
        ...ext,
        handlesTool: (name: string) => name === 'ext_hold',
        callTool: async () => {
          await hold.promise;
          return { content: [{ type: 'text', text: 'late' }] };
        },
      },
    ],
  };
  let slowStarts = 0;
  let slowEnds = 0;
  const slowTransport = new BrigadeTransport(fakeSocket as unknown as net.Socket);
  const errMcp = openMcpConnection({
    sdk: deps.sdk,
    transport: slowTransport,
    service: slowService as unknown as McpService,
    who,
    onRequestStart: () => slowStarts++,
    onRequestEnd: () => slowEnds++,
  });
  await errMcp.handleMessage({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'ext_hold', arguments: {} } });
  assert.equal(slowStarts, 1);
  assert.equal(slowEnds, 0);
  slowTransport.onerror!(new Error('boom'));
  assert.equal(slowEnds, 1);
  hold.resolve();
  await errMcp.close();
  await mcp.close();
});

// Holds brigade-service C102.
test('startService wires extensions cleanly and closes them on shutdown', async () => {
  const data = join(work, 'service-ext');
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-deps-test-${process.pid}` : join(data, 's');
  let closed = 0;
  const service = await startService({
    place: { folder: data, address },
    version: '0.0.1',
    settings: DEFAULTS,
    extensions: [
      {
        tools: who => (who.member || who.isStranger ? [] : [{ name: 'ext_ping', description: 'Ping', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }]),
        handlesTool: (name, who) => name === 'ext_ping' && !who.member && !who.isStranger,
        callTool: async () => ({ content: [{ type: 'text', text: 'pong' }] }),
        close: () => closed++,
      },
    ],
  });
  const client = await connect({ address }, { folder: work });
  assert.ok((await client.tools()).includes('ext_ping'));
  assert.equal(await client.call('ext_ping'), 'pong');
  await client.close();
  await service!.close();
  assert.equal(closed, 1);
});

async function probeUntilPreparing(t: TestContext, address: string, servicePromise: Promise<unknown>, { sendHello = false } = {}) {
  const done = Promise.withResolvers<void>();
  let stopped = false;
  let activeProbe: net.Socket|null = null;
  let activeRl: Interface|null = null;
  const stop = () => {
    stopped = true;
    activeRl?.close();
    activeRl = null;
    activeProbe?.destroy();
    activeProbe = null;
  };
  t.after(stop);
  servicePromise.catch((err: unknown) => {
    if (stopped) return;
    stop();
    done.reject(err);
  });

  // It tries again until the pipe answers, or the shared hang deadline ends the wait (GRIM-528).
  const attempt = () => {
    if (stopped) return;
    const probe = net.connect(address);
    activeProbe = probe;
    probe.on('error', () => {
      activeRl?.close();
      activeRl = null;
      probe.destroy();
      if (!stopped) setImmediate(attempt);
    });
    probe.on('connect', () => {
      if (stopped) {
        probe.destroy();
        return;
      }
      const rl = createInterface({ input: probe });
      activeRl = rl;
      rl.on('error', () => {});
      rl.once('line', line => {
        if (stopped) return;
        stopped = true;
        try {
          assert.equal(JSON.parse(line).brigade, 'preparing');
          if (sendHello) {
            probe.write(`${JSON.stringify({ brigade: 'hello', version: '0.0.1', folder: work })}\n`, err => {
              stop();
              if (err) done.reject(err);
              else done.resolve();
            });
            return;
          }
          stop();
          done.resolve();
        } catch (err) {
          stop();
          done.reject(err);
        }
      });
    });
  };
  attempt();
  try {
    await comes(done.promise, `the pipe ${address} says it is preparing`);
  } finally {
    stop();
  }
}

test('cold-start preparing handshake prevents duplicate launches, ignores closed sockets, and completes initialize', async t => {
  const realDeps = await loadBrigadeDeps({ folder: join(work, 'cold-deps') });
  const data = join(work, 'cold-start-ok');
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-cold-ok-${process.pid}` : join(data, 's');
  const deferred = Promise.withResolvers<BrigadeDeps>();
  const servicePromise = startService({ place: { folder: data, address }, version: '0.0.1', settings: DEFAULTS, deps: deferred.promise });

  // Wait for pipe to bind via a probe socket, receive `preparing`, send `hello`, and destroy before ready.
  await probeUntilPreparing(t, address, servicePromise, { sendHello: true });

  const input = new PassThrough();
  const output = new PassThrough();
  const replies = [];
  const initReply = Promise.withResolvers();
  const outputRl = createInterface({ input: output });
  t.after(() => outputRl.close());
  outputRl.on('line', line => {
    const parsed = JSON.parse(line);
    replies.push(parsed);
    if (parsed.id === 1) initReply.resolve(parsed);
  });

  const preparingSeen = Promise.withResolvers<void>();
  let launches = 0;
  const shimDone = runShim({
    place: { folder: data, address },
    version: '0.0.1',
    input,
    output,
    ...NO_LIMITS,
    launch: () => launches++,
    onPreparing: () => preparingSeen.resolve(),
  });

  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
  await preparingSeen.promise;
  assert.equal(launches, 0);

  deferred.resolve(realDeps);
  const service = await servicePromise;
  const reply: any = await initReply.promise;
  assert.equal(reply.result.serverInfo.name, 'grimoire-brigade');
  assert.equal(launches, 0);
  assert.equal(replies.length, 1);

  input.end();
  await shimDone;
  await service!.close();
});

test('cold-start DepsRefused surfaces NEXT: refusal immediately through shim without waiting for PATIENCE_MS', async t => {
  const data = join(work, 'cold-start-fail');
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-cold-fail-${process.pid}` : join(data, 's');
  const deferred = Promise.withResolvers<BrigadeDeps>();
  const servicePromise = startService({ place: { folder: data, address }, version: '0.0.1', settings: DEFAULTS, deps: deferred.promise });

  // Wait until pipe is bound by connecting a probe socket until it sees `preparing`.
  await probeUntilPreparing(t, address, servicePromise);

  const input = new PassThrough();
  const output = new PassThrough();
  const firstReply = Promise.withResolvers();
  const outputRl = createInterface({ input: output });
  t.after(() => outputRl.close());
  outputRl.on('line', line => {
    const parsed = JSON.parse(line);
    if (parsed.id === 1) firstReply.resolve(parsed);
  });

  const preparingSeen = Promise.withResolvers<void>();
  let launches = 0;
  const shimDone = runShim({
    place: { folder: data, address },
    version: '0.0.1',
    input,
    output,
    ...NO_LIMITS,
    launch: () => launches++,
    onPreparing: () => preparingSeen.resolve(),
  });

  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
  await preparingSeen.promise;

  deferred.reject(new DepsRefused(DEPS_REFUSALS.missing));
  await assert.rejects(servicePromise, err => err instanceof DepsRefused);

  const errReply: any = await firstReply.promise;
  assert.equal(errReply.error.code, -32000);
  assert.ok(errReply.error.message.includes(DEPS_REFUSALS.missing));
  assert.ok(errReply.error.message.includes(`NEXT: ${DEPS_REFUSAL_NEXT}`));
  assert.equal(launches, 0);

  input.end();
  await shimDone;
});
