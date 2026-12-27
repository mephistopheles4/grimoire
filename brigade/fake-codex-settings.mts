// A stand-in for `codex app-server` in the tests of brigade/allow.mts (GRIM-818): the settings part of its protocol, as
// codex-cli 0.180.0's own schema gives it. It keeps the settings in `.codex/state.json` below the folder it runs in:
// `version`, `config`, and `fails: 'read'` for an error whose text must reach nobody. It leaves `.codex/started`.
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

if (process.argv.slice(2).join(' ') !== 'app-server') process.exit(3);
writeFileSync('.codex/started', '');
const PATH = '.codex/state.json';
const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
let isInitialized = false;
createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') return write({ id, result: { userAgent: 'fake' } });
  if (method === 'initialized') return void (isInitialized = true);
  if (!isInitialized) process.exit(4);
  const state = JSON.parse(readFileSync(PATH, 'utf8'));
  if (state.fails === 'read') return write({ id, error: { code: -32603, message: 'a secret of the file' } });
  const user = { type: 'user', file: PATH };
  if (method === 'config/read' && params.includeLayers) {
    return write({ id, result: { config: {}, origins: {}, layers: [{ name: { ...user, profile: 'p' }, version: 'p1', config: {} }, { name: user, version: state.version, config: state.config }] } });
  }
  if (method !== 'config/batchWrite') process.exit(5);
  if (params.expectedVersion !== null && params.expectedVersion !== state.version) return write({ id, error: { code: -32600, message: 'a secret conflict' } });
  for (const { keyPath, value } of params.edits) {
    const keys = [...keyPath.matchAll(/"([^"]+)"|([^."]+)/g)].map(found => found[1] ?? found[2]);
    const last = keys.pop();
    let at = state.config;
    for (const key of keys) at = at[key] ??= {};
    if (value === null) delete at[last];
    else at[last] = value;
  }
  writeFileSync(PATH, JSON.stringify(state));
  write({ id, result: { status: 'ok', version: 'v9', filePath: PATH } });
});
