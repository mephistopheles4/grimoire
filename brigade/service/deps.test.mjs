// Tests for Brigade's pinned runtime packages, runtime loader (./deps.ts),
// structural types (./mcp-types.ts), and BrigadeTransport / SDK Server integration.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
import { connect } from './stand-in.mjs';
import { openMcpConnection } from './tools.ts';
import { BrigadeTransport } from './wire.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbd-')));

after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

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
    '@modelcontextprotocol/ext-apps',
    '@modelcontextprotocol/sdk',
    'ws',
  ]);

  const lock = JSON.parse(readFileSync(join(shipped, 'deps-package-lock.json'), 'utf8'));
  assert.equal(lock.lockfileVersion, 3);
  for (const [pkgPath, meta] of Object.entries(lock.packages)) {
    if (!pkgPath) continue;
    assert.notEqual(meta.hasInstallScript, true, `${pkgPath} must not have install scripts`);
    assert.notEqual(meta.optional, true, `${pkgPath} must not be optional`);
    assert.match(meta.integrity ?? '', /^sha512-/, `${pkgPath} must carry sha512 integrity`);
  }
});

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
  const fakeEntryParts = [
    ['@modelcontextprotocol', 'sdk', 'dist', 'esm', 'server', 'index.js'],
    ['@modelcontextprotocol', 'sdk', 'dist', 'esm', 'types.js'],
    ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'server', 'index.js'],
    ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'app.js'],
    ['ws', 'wrapper.mjs'],
  ];
  const fakeCi = async (folder) => {
    ciCalls++;
    assert.equal(existsSync(join(folder, 'package.json')), true);
    assert.equal(existsSync(join(folder, 'package-lock.json')), true);
    for (const parts of fakeEntryParts) {
      const target = join(folder, 'node_modules', ...parts);
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, 'export {};\n');
    }
    return { end: 'done' };
  };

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
  const noted = [];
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

test('real pinned @modelcontextprotocol/sdk, @modelcontextprotocol/ext-apps, and ws match mcp-types contracts', async () => {
  const deps = await loadBrigadeDeps({ folder: join(work, 'real-deps') });
  assert.equal(hasDepsEntries(deps.dir), true);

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

  // ws WebSocketServer + WebSocket loopback round-trip
  const { WebSocket, WebSocketServer } = deps.ws;
  const httpServer = createServer();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  httpServer.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  try {
    const echo = await new Promise((resolve, reject) => {
      wss.once('connection', serverWs => {
        serverWs.on('message', data => serverWs.send(`echo:${data.toString()}`));
      });
      const clientWs = new WebSocket(`ws://127.0.0.1:${port}`);
      clientWs.on('error', reject);
      clientWs.on('open', () => clientWs.send('ping'));
      clientWs.on('message', data => {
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

test('BrigadeTransport preserves write-flush callback, raw _meta, pre-init, error codes, and extension hooks', async () => {
  const deps = await loadBrigadeDeps({ folder: join(work, 'transport-deps') });
  const writes = [];
  const flushes = [];
  const fakeSocket = {
    write(chunk, cb) {
      writes.push(JSON.parse(chunk.trim()));
      cb?.(undefined);
      return true;
    },
  };
  let mcp;
  const transport = new BrigadeTransport(fakeSocket, {
    onWritten: (msg, ok) => {
      flushes.push({ id: msg.id, ok });
      mcp?.notifyWritten(msg, ok);
    },
  });
  const inboxWritten = [];
  const seenMeta = [];
  let starts = 0;
  let ends = 0;
  const who = { connection: 'c1', isStranger: false, isOpen: true };
  const ext = {
    tools: () => [{ name: 'ext_echo', description: 'Echo', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }],
    handlesTool: name => name === 'ext_echo',
    callTool: async (_name, _who, args, _signal, meta) => {
      seenMeta.push(meta);
      return { content: [{ type: 'text', text: `ext:${JSON.stringify(args)}` }], structuredContent: { ok: true } };
    },
    resources: () => [{ uri: 'ui://brigade/ext.html', name: 'Ext', mimeType: 'text/html;profile=mcp-app' }],
    readResource: (_who, uri) => (uri === 'ui://brigade/ext.html' ? [{ uri, mimeType: 'text/html;profile=mcp-app', text: '<p>ok</p>' }] : undefined),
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
      written: (_sig, ok) => inboxWritten.push(ok),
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
    service,
    who,
    onRequestStart: () => starts++,
    onRequestEnd: () => ends++,
  });

  // Pre-initialize tool call + non-object _meta (codex.test.mjs:149 invariant).
  await mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ext_echo', arguments: { x: 1 }, _meta: ['bad'] } });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 2, method: 'initialize', params: {} });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 3, method: 'resources/list', params: {} });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://brigade/missing.html' } });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'no_such_tool', arguments: {} } });
  await mcp.handleMessage({ jsonrpc: '2.0', id: 6, method: 'unknown/method', params: {} });
  await mcp.handleMessage(undefined);

  // Wait a microtask tick for async SDK handlers.
  await new Promise(resolve => setTimeout(resolve, 20));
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
  await mcp.close();
});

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
  await service.close();
  assert.equal(closed, 1);
});
