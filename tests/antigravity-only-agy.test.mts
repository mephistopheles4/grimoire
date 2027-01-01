// grimoire reaches Antigravity only by running the unmodified `agy` program
// through its supported interfaces, or in a terminal window of the owner's, never by reading its sign-in/OAuth tokens
// or calling Antigravity's local or Google's model/cloud servers directly
// (AGENTS.md, "Antigravity: only through agy"; https://antigravity.google/terms, Section 6).
// The one exception is a link that opens its desktop app for a new head chef (docs/adr/0073).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk } from '../scripts/lib/tree.mts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts',
  '.py', '.sh', '.ps1', '.cmd', '.bat',
]);

// The only non-test code files permitted to name `.gemini`:
// - brigade/service/trust.ts reads the owner's local trust lists (folder paths alone)
// - brigade/service/names.ts checks whether grimoire is installed under `.gemini/config/plugins`
// - brigade/allow-rules.ts writes Brigade's own rules to the two permission lists, when a person runs brigade/allow.mts
// - scripts/lib/load-surface.mts, rule 6c of the check, refuses `.gemini-plugin` at the repository root
const ALLOWED_GEMINI_FILES = new Set([
  'brigade/service/trust.ts',
  'brigade/service/names.ts',
  'brigade/allow-rules.ts',
  'scripts/lib/load-surface.mts',
]);

const BANNED_RULES = [
  {
    name: 'Google or Antigravity backend API host',
    pattern: /\b(?:googleapis\.com|accounts\.google\.com|cloudcode-pa)\b/i,
  },
  {
    name: 'Antigravity internal RPC or Cloud Code endpoint',
    pattern: /\b(?:loadCodeAssist|retrieveUserQuota|fetchAvailableModels|GetUserStatus|GetCommandModelConfigs|exa\.language_server_pb|google\.internal\.cloud\.code|cloud_code_endpoint)\b/i,
  },
  {
    name: 'Antigravity local server binary or CSRF/port probe',
    pattern: /\b(?:language_server_(?:windows|macos|linux)\w*|x-codeium-csrf-token|csrf_token|extension_server_port)\b/i,
  },
  {
    name: 'Antigravity sign-in token or state store',
    pattern: /\b(?:oauth_creds\.json|google_accounts\.json|state\.vscdb|antigravityAuthStatus|jetskiStateSync|antigravityUnifiedStateSync)\b/i,
  },
];

const GEMINI_DIR = /(?:^|[\s'"`/\\])\.gemini(?=$|[\s'"`/\\$-])/i;

const isTestPath = (rel: string) =>
  rel.startsWith('tests/') ||
  rel.startsWith('evals/') ||
  /\.test\.[^/]+$/.test(rel);

const isScannedCodeFile = (rel: string) =>
  !isTestPath(rel) && CODE_EXTENSIONS.has(extname(rel).toLowerCase());

/** Report violations of the Antigravity-only-through-agy rule in one file. */
function faultsIn(relPath: string, text: string) {
  const out = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const { name, pattern } of BANNED_RULES) {
      const m = pattern.exec(line);
      if (m) out.push(`${relPath}:${i + 1}: references ${name} (${m[0]})`);
    }
    if (!ALLOWED_GEMINI_FILES.has(relPath) && GEMINI_DIR.test(line)) {
      out.push(`${relPath}:${i + 1}: references .gemini outside the allowed trust/install files`);
    }
  }
  return out;
}

/** The links into Antigravity's desktop app in one file, one that is put together from its scheme included. */
const appLinksIn = (relPath: string, text: string) => [...text.matchAll(/antigravity:(?:\/|%2f|['"`])/gi)].map(() => relPath);

// Holds brigade-panel C248. What that link holds is C243's, in brigade/service/new-lead.test.mts.
test("the code has one link into Antigravity's desktop app, the one of a new head chef (GRIM-864)", () => {
  const found = walk(root).files.flatMap(abs => {
    const rel = relative(root, abs).split(sep).join('/');
    return isScannedCodeFile(rel) ? appLinksIn(rel, readFileSync(abs, 'utf8')) : [];
  });
  assert.deepEqual(found, ['brigade/service/new-lead.ts']);
  for (const line of ["open('antigravity://open?prompt=x')", 'const scheme = "antigravity:"', '`Antigravity://${host}`']) assert.equal(appLinksIn('x.ts', line).length, 1, line);
  assert.deepEqual(appLinksIn('x.ts', "const names = { antigravity: 'Antigravity' }"), []);
});

test('no non-test code file reaches Antigravity tokens, state stores, or servers directly', () => {
  const { files } = walk(root);
  const found = [];
  const scanned = new Set<string>();
  for (const abs of files) {
    const rel = relative(root, abs).split(sep).join('/');
    if (!isScannedCodeFile(rel)) continue;
    scanned.add(rel);
    found.push(...faultsIn(rel, readFileSync(abs, 'utf8')));
  }
  assert.ok(scanned.has('brigade/service/acp.ts'), 'expected brigade/service/acp.ts to be scanned');
  assert.ok(scanned.has('brigade/service/usage.ts'), 'expected brigade/service/usage.ts to be scanned');
  assert.ok(scanned.has('brigade/service/trust.ts'), 'expected brigade/service/trust.ts to be scanned');
  assert.ok([...scanned].some(rel => rel.startsWith('skills/')), 'expected skills/ code files to be scanned');
  assert.equal(scanned.has('tests/antigravity-only-agy.test.mts'), false, 'expected test files to be excluded');
  assert.deepEqual(found, []);
});

test('faultsIn catches Antigravity servers, internal RPCs, local server probes, token files, and unapproved .gemini reads', () => {
  const cases = [
    ['brigade/service/usage.ts', "fetch('https://generativelanguage.googleapis.com/v1beta/models')", /backend API host/],
    ['brigade/service/usage.ts', "const host = 'daily-cloudcode-pa.example.invalid'", /backend API host/],
    ['brigade/service/usage.ts', "const auth = 'https://accounts.google.com/o/oauth2/auth'", /backend API host/],
    ['brigade/service/usage.ts', "const body = { method: 'GetUserStatus' }", /internal RPC/],
    ['brigade/service/usage.ts', "const rpc = 'exa.language_server_pb.LanguageServerService/Ping'", /internal RPC/],
    ['brigade/service/usage.ts', "const bin = 'language_server_windows_x64.exe'", /local server binary/],
    ['brigade/service/usage.ts', "headers['x-codeium-csrf-token'] = token", /local server binary/],
    ['brigade/service/usage.ts', "const arg = '--extension_server_port'", /local server binary/],
    ['brigade/service/usage.ts', "readFileSync(join(home, 'oauth_creds.json'), 'utf8')", /sign-in token or state store/],
    ['skills/head-chef/scripts/x.mjs', "readFileSync(join(home, 'google_accounts.json'), 'utf8')", /sign-in token or state store/],
    ['brigade/service/usage.ts', "openDatabase(join(appData, 'state.vscdb'))", /sign-in token or state store/],
    ['brigade/service/usage.ts', "const key = 'antigravityAuthStatus'", /sign-in token or state store/],
    ['brigade/service/usage.ts', "readFileSync(join(home, '.gemini', 'antigravity', 'token'), 'utf8')", /outside the allowed trust\/install files/],
    ['skills/head-chef/scripts/x.mjs', "readFileSync(join(home, '.gemini', 'antigravity-cli', 'settings.json'), 'utf8')", /outside the allowed trust\/install files/],
    ['skills/head-chef/scripts/x.sh', 'cd .gemini && ls', /outside the allowed trust\/install files/],
    ['brigade/service/usage.ts', 'const p = `${home}/.gemini${suffix}`', /outside the allowed trust\/install files/],
  ] satisfies [string, string, RegExp][];
  for (const [file, line, expected] of cases) {
    const faults = faultsIn(file, line);
    assert.ok(faults.length >= 1, `expected a fault for: ${line}`);
    assert.ok(faults.some(f => expected.test(f)), `expected ${expected} in ${JSON.stringify(faults)}`);
  }
});
