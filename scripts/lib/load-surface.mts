// Rule 6c of scripts/check.mjs. Nothing else the engine loads.
//
// The engine loads components from more places than skills/ and the mod: the
// default folders and files at the plugin root, a manifest key that adds a
// component location, runs a command or changes what installs, and a
// marketplace entry key that appends components or replaces hooks. A file in
// any of them ships and runs on an installer's machine, and no rule above
// reads it. So a root entry named like one, in any case, fails; and each
// manifest and marketplace key must be on a short list of metadata and the two
// pointers 6b reads. A key off the list fails as an unknown key in a hooks
// file does, whatever the engine does with it today, so a key the engine adds
// later fails until someone reads what it does.
//
// Two gaps are accepted in the threat model's class “Review is the guard for scanner gaps”: a duplicate key is read as
// JSON.parse reads it, the last one kept, and a root name is compared across
// case only, not across the other ways a file system can equate two names.
//
// The places are the plugin manifest reference's "Standard layout" as fetched
// on 2026-10-18, beyond skills/ and hooks/hooks.json, which the rules above
// read, and then what Antigravity's plugin docs and validator name as of
// 2026-12-03, since it loads the same root. Of Codex's, read in openai/codex at
// 8e5955eb, .app.json names apps that a plugin brings, and
// .agents/plugins/marketplace.json would take the place of the marketplace that
// the rules here read. Unlike the keys, the places are a list of what is refused, so a
// default place the engine adds later passes until it is named here: read the
// reference again when the engine adds one. The root is read
// from the disk, not the walk, as the case rule above reads it: a local
// .mcp.json that git does not track fails too, because the engine loads one
// when it loads this folder as a plugin directory, as `claude --plugin-dir .`
// does. It reads names only and never opens the file.
//
// The lists read names, never values. LOAD_ROOTS lists what is refused, and
// the four key sets list what is allowed. To use a place, take it off
// LOAD_ROOTS and hold what it loads to the rules: add it to isShipped and rule
// 5's pathspec, as MOD_DIRS is. To use a key, add it to its set with a reason:
// a key that loads or runs nothing needs only the reason, and a key that does
// needs a rule that reads where it points, as 6b reads "hooks".

import { existsSync, readdirSync, readFileSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { caseTwin } from './case.mts';
import { readManifests } from './manifests.mts';
import { shown } from './printable.mts';
import { ANTIGRAVITY_DIR, ANTIGRAVITY_HOOKS, ANTIGRAVITY_MCP, CODEX_DIR, PLUGINS_DIR, manifestOf, pathsIn } from './shipped.mts';
import { walk } from './tree.mts';

const LOAD_ROOTS = ['commands', 'agents', 'output-styles', 'workflows', 'themes', 'monitors', 'bin', '.mcp.json', '.lsp.json', 'settings.json', 'SKILL.md', 'plugin.json', '.gemini-plugin', 'rules', 'sidecars', '.app.json', '.agents'];
const PLUGIN_KEYS = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'types', 'hooks', 'mcpServers']);
const MARKET_KEYS = new Set(['$schema', 'name', 'owner', 'description', 'plugins']);

// version stays on the entry's list so rule 4's message to drop it still fires.
// author is a name and a link to show, as in plugin.json, and loads nothing (GRIM-760).
const MARKET_ENTRY_KEYS = new Set(['name', 'source', 'description', 'author', 'category', 'keywords', 'version']);
const UNREAD = 'the engine loads components, runs commands or changes what installs from keys like it, and no rule here reads where they point. Remove it, or add it to that list in scripts/lib/load-surface.mts with a reason, and with a rule that reads where it points if it loads or runs anything.';

// The one MCP server (docs/spec/brigade-service/03-modules.md): the Brigade
// service's shim, which Claude Code starts in every session of an installer. The
// manifest names the file that registers it, and the file is compared as text, so
// another server, command, argument or variable fails. It is no root .mcp.json:
// Claude Code would offer that one to every session opened in this repository.
const MCP_FILE = './brigade/mcp.json';
const MCP_TEXT = '{ "mcpServers": { "brigade": { "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/brigade/service/main.ts"] } } }';

// Antigravity installs the same root as a plugin of its own, so that the skills
// and the service are one copy (docs/spec/brigade-service/03-modules.md). It reads
// its manifest first in .antigravity-plugin/, and its servers only in
// mcp_config.json at the root, which Claude Code does not load. Both manifests
// carry one name and one version, because the service tells an older copy from a
// newer one by that version, whichever plugin it came from. The registration is
// compared as text, as Claude Code's is. Its working folder is the plugin's data
// folder: in the plugin's own, an open session would stop an update on Windows.
// The service's time limit is longer than the longest start, which Antigravity's own is not.
// The second server is Incantation's (docs/spec/incantation/03-modules.md, incantation C30), which Claude
// Code does not get. Its longest call, a spoken line, ends itself after 280 seconds.
// The manifest's displayName and logo are what Antigravity shows for the plugin;
// they load and run nothing.
const ANTIGRAVITY_MANIFEST = `${ANTIGRAVITY_DIR}/plugin.json`;
const ANTIGRAVITY_KEYS = new Set(['$schema', 'name', 'displayName', 'version', 'description', 'logo', 'author', 'homepage', 'repository', 'license', 'keywords']);
const ANTIGRAVITY_TEXT = '{ "mcpServers": { "brigade": { "command": "node", "args": ["${PLUGIN_ROOT}/brigade/service/main.ts"], "cwd": "${PLUGIN_DATA}", "timeoutSeconds": 600 }, "incantation": { "command": "node", "args": ["${PLUGIN_ROOT}/brigade/voice/main.ts"], "cwd": "${PLUGIN_DATA}", "timeoutSeconds": 300 } } }';

// Antigravity reads its hooks in hooks.json at the root, which Claude Code and Codex do not
// load, and runs the command in the plugin's folder. PostToolUse asks the service for the
// errors that an edit brought (brigade-service C46); SessionStart and Stop hand a member's
// transcript path to the service for burn counting (GRIM-578). Antigravity takes a flat
// handler list for SessionStart and Stop, and a wrapper with matcher for PostToolUse. It never
// gets a hook before an edit: Antigravity refuses the edit when such a hook fails or answers {}.
const ANTIGRAVITY_HOOKS_TEXT = '{ "grimoire": { "PostToolUse": [{ "matcher": "write_file|edit_file", "hooks": [{ "type": "command", "command": "node ./brigade/service/main.ts edited", "timeout": 3 }] }], "SessionStart": [{ "type": "command", "command": "node ./brigade/service/hook-burn.ts", "timeout": 2 }], "Stop": [{ "type": "command", "command": "node ./brigade/service/hook-burn.ts", "timeout": 2 }] } }';

// Codex installs the same root too (CONTRIBUTING.md).
// Without its manifest it reads .claude-plugin/plugin.json, which is not made for
// it. The empty "hooks" is there because Codex else reads hooks/hooks.json, which
// is Claude Code's. The registration is compared as text, as the two others are.
// GRIMOIRE_BRIGADE_MEMBER in it is a security part: Codex gives a server a short
// environment, and without that variable a member's shim would pass for a lead's,
// and a member would be offered voice.
// --host=codex turns the rules for Codex on, whatever name the app gives itself.
// The interface is what Codex shows for the plugin, and loads and runs nothing. Its
// keys are those that https://developers.openai.com/plugins/deploy/submission
// required of a Codex plugin on 2026-12-03, without the four addresses that only a
// review for OpenAI's own directory asks for.
const CODEX_MANIFEST = `${CODEX_DIR}/plugin.json`;
const CODEX_MCP = `${CODEX_DIR}/mcp.json`;
const CODEX_VALUES = { skills: './skills/', mcpServers: `./${CODEX_MCP}`, hooks: {} };
const CODEX_KEYS = new Set(['name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'interface', ...Object.keys(CODEX_VALUES)]);
const CODEX_INTERFACE = ['displayName', 'shortDescription', 'longDescription', 'developerName', 'category', 'capabilities', 'composerIcon', 'logo'];
const CODEX_TEXT = '{ "mcpServers": { "brigade-lead": { "command": "node", "args": ["./brigade/service/main.ts", "--host=codex"], "cwd": ".", "env_vars": ["GRIMOIRE_BRIGADE_MEMBER", "GRIMOIRE_LINEAR_SLUG", "CLAUDE_CONFIG_DIR", "GH_CONFIG_DIR"], "startup_timeout_sec": 30, "tool_timeout_sec": 600 }, "incantation": { "command": "node", "args": ["./brigade/voice/main.ts", "--host=codex"], "cwd": ".", "env_vars": ["GRIMOIRE_BRIGADE_MEMBER"], "tool_timeout_sec": 300 } } }';
// The whole text a skill's agents/openai.yaml may hold (GRIM-5). It stops Codex starting the skill on its own, and names no server.
const CODEX_POLICY = 'policy:\n  allow_implicit_invocation: false\n';

// The same for each plugin under plugins/<name>/ (S5 of the Incantation spec):
// the engine loads the same default places at its root, and its manifest keys
// are held to the same list. A second plugin has no mod and no MCP server, so `hooks`,
// `types` and `mcpServers` are off its key list, and its hooks/ folder is a place the engine loads, not
// the mod's folder it is at the repository root. What Antigravity and Codex read is refused in it too. Its manifest must carry a
// version, because rule 5 reads it, and the skills/ and .claude-plugin/ names
// are read by exact spelling, as the root's are.
const PLUGIN_ONLY_KEYS = new Set([...PLUGIN_KEYS].filter(k => !['types', 'hooks', 'mcpServers'].includes(k)));
const PLUGIN_LOAD_ROOTS = [...LOAD_ROOTS, 'hooks', ANTIGRAVITY_DIR, ANTIGRAVITY_MCP, ANTIGRAVITY_HOOKS, CODEX_DIR];

export function loadSurfaceProblems(root: string, files = walk(root).files, { mkt, plugin, pluginManifests } = readManifests(root)) {
  const problems: string[] = [];
  const fail = (m: string) => problems.push(m);
  const { relRaw } = pathsIn(root);
  // The file, the entry and the key are masked as one string, so an account
  // name found in one is masked wherever it repeats on the line.
  const keyFail = (where: string, key: string, set: Set<string>) => fail(`${shown(`${where} holds "${key}"`)}, which is not one of ${[...set].join(', ')} — ${UNREAD}`);
  for (const key of Object.keys(plugin)) if (!PLUGIN_KEYS.has(key)) keyFail('.claude-plugin/plugin.json', key, PLUGIN_KEYS);
  for (const key of Object.keys(mkt)) if (!MARKET_KEYS.has(key)) keyFail('.claude-plugin/marketplace.json', key, MARKET_KEYS);
  for (const p of mkt.plugins) for (const key of Object.keys(p)) if (!MARKET_ENTRY_KEYS.has(key)) keyFail(`.claude-plugin/marketplace.json "${String(p.name)}"`, key, MARKET_ENTRY_KEYS);
  if (plugin.mcpServers !== undefined) {
    const registered = join(root, 'brigade', 'mcp.json');
    if (plugin.mcpServers !== MCP_FILE) fail(`.claude-plugin/plugin.json "mcpServers" is not "${MCP_FILE}", the one file rule 6c of the check reads`);
    else if (!existsSync(registered) || readFileSync(registered, 'utf8').trim() !== MCP_TEXT) fail('brigade/mcp.json is not the one line that registers the Brigade service — Claude Code runs what it names in every session. To change it, change MCP_TEXT in scripts/lib/load-surface.mts.');
  }
  let antigravity = null;
  try {
    antigravity = JSON.parse(readFileSync(join(root, ANTIGRAVITY_DIR, 'plugin.json'), 'utf8'));
  } catch {
    // No parser text, as for a second plugin's manifest.
  }
  if (antigravity === null || typeof antigravity !== 'object' || Array.isArray(antigravity)) {
    fail(`${ANTIGRAVITY_MANIFEST} is missing or is not a JSON object — Antigravity installs this repository by it`);
  } else {
    for (const key of Object.keys(antigravity)) if (!ANTIGRAVITY_KEYS.has(key)) keyFail(ANTIGRAVITY_MANIFEST, key, ANTIGRAVITY_KEYS);
    if (antigravity.name !== plugin.name) fail(`${ANTIGRAVITY_MANIFEST} calls the plugin "${shown(String(antigravity.name))}", .claude-plugin/plugin.json calls it "${shown(String(plugin.name))}"`);
    if (antigravity.version !== plugin.version) fail(`${ANTIGRAVITY_MANIFEST} is at version ${shown(String(antigravity.version))} and .claude-plugin/plugin.json at ${shown(String(plugin.version))} — one service runs for both plugins, so set one version in both`);
  }
  for (const e of existsSync(join(root, ANTIGRAVITY_DIR)) ? readdirSync(join(root, ANTIGRAVITY_DIR)) : []) {
    if (e !== 'plugin.json') fail(`${shown(`${ANTIGRAVITY_DIR}/${e}`)} is in a folder that holds plugin.json alone — no rule here reads it. Remove it.`);
  }
  if (!existsSync(join(root, ANTIGRAVITY_MCP)) || readFileSync(join(root, ANTIGRAVITY_MCP), 'utf8').trim() !== ANTIGRAVITY_TEXT) {
    fail(`${ANTIGRAVITY_MCP} is not the one line that registers the Brigade service and the voice server with Antigravity, which runs what it names in every session. To change it, change ANTIGRAVITY_TEXT in scripts/lib/load-surface.mts.`);
  }
  if (!existsSync(join(root, ANTIGRAVITY_HOOKS)) || readFileSync(join(root, ANTIGRAVITY_HOOKS), 'utf8').trim() !== ANTIGRAVITY_HOOKS_TEXT) {
    fail(`${ANTIGRAVITY_HOOKS} is not the one line that has Antigravity ask for the errors after an edit, and Antigravity runs what it names. To change it, change ANTIGRAVITY_HOOKS_TEXT in scripts/lib/load-surface.mts.`);
  }
  for (const e of readdirSync(root)) {
    const twin = [ANTIGRAVITY_MCP, ANTIGRAVITY_HOOKS].find(file => caseTwin(e, file));
    if (twin) fail(`${shown(e)} at the root is ${twin} in another case — an install that folds case loads it, and the check reads only ${twin}. Rename it.`);
  }
  let codex = null;
  try {
    codex = JSON.parse(readFileSync(join(root, CODEX_DIR, 'plugin.json'), 'utf8'));
  } catch {
    // No parser text, as for a second plugin's manifest.
  }
  if (codex === null || typeof codex !== 'object' || Array.isArray(codex)) {
    fail(`${CODEX_MANIFEST} is missing or is not a JSON object — without it Codex reads Claude Code's manifest`);
  } else {
    for (const key of Object.keys(codex)) if (!CODEX_KEYS.has(key)) keyFail(CODEX_MANIFEST, key, CODEX_KEYS);
    if (codex.name !== plugin.name) fail(`${CODEX_MANIFEST} calls the plugin "${shown(String(codex.name))}", .claude-plugin/plugin.json calls it "${shown(String(plugin.name))}"`);
    if (codex.version !== plugin.version) fail(`${CODEX_MANIFEST} is at version ${shown(String(codex.version))} and .claude-plugin/plugin.json at ${shown(String(plugin.version))} — set one version in all three manifests`);
    for (const [key, value] of Object.entries(CODEX_VALUES)) {
      if (!isDeepStrictEqual(codex[key], value)) fail(`${CODEX_MANIFEST} "${key}" is not ${JSON.stringify(value)} — Codex would load or run what no rule here reads`);
    }
    if (!isDeepStrictEqual(Object.keys(codex.interface ?? {}).sort(), [...CODEX_INTERFACE].sort())) fail(`${CODEX_MANIFEST} "interface" does not hold exactly ${CODEX_INTERFACE.join(', ')} — the fields Codex requires, which load and run nothing. To change them, change CODEX_INTERFACE in scripts/lib/load-surface.mts.`);
  }
  for (const e of existsSync(join(root, CODEX_DIR)) ? readdirSync(join(root, CODEX_DIR)) : []) {
    if (e !== 'plugin.json' && e !== 'mcp.json') fail(`${shown(`${CODEX_DIR}/${e}`)} is in a folder that holds plugin.json and mcp.json alone — no rule here reads it. Remove it.`);
  }
  if (!existsSync(join(root, CODEX_DIR, 'mcp.json')) || readFileSync(join(root, CODEX_DIR, 'mcp.json'), 'utf8').trim() !== CODEX_TEXT) {
    fail(`${CODEX_MCP} is not the one line that registers the Brigade service and the voice server with Codex, which runs what it names in every chat. To change it, change CODEX_TEXT in scripts/lib/load-surface.mts.`);
  }
  // Codex also reads agents/openai.yaml in a skill's own folder, which can name an
  // MCP server to install in the person's global settings, with nobody asked where
  // Codex approves by itself (core/src/mcp_skill_dependencies.rs at 8e5955eb).
  // One whole text is let through, CODEX_POLICY, which names no server.
  for (const abs of files) {
    const f = relRaw(abs);
    if (!/^(plugins\/[^/]+\/)?skills\/(.*\/)?agents\/openai\.yaml$/i.test(f)) continue;
    if (/^skills\/[^/]+\/agents\/openai\.yaml$/.test(f) && readFileSync(abs, 'utf8').replaceAll('\r\n', '\n') === CODEX_POLICY) continue;
    fail(`${shown(f)} is a file Codex reads with the skill, and it can name a server to install — no rule here reads it.\nNEXT: Remove it, or give it the one text allowed at skills/<name>/agents/openai.yaml, CODEX_POLICY in scripts/lib/load-surface.mts.`);
  }
  // Antigravity reads a repository's hooks from .agents/hooks.json (GRIM-410). A
  // root .agents folder that holds that one file and nothing else is rule 6d's,
  // which pins the file; anything else in it is a place the engine loads.
  const isGuardHooksDir = (e: Dirent) => e.name === '.agents' && e.isDirectory() && readdirSync(join(root, '.agents')).join('/') === 'hooks.json';
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (isGuardHooksDir(e)) continue;
    const hit = LOAD_ROOTS.find(d => e.name === d || caseTwin(e.name, d));
    if (hit) fail(`${shown(e.name)}${e.isDirectory() ? '/' : ''} at the root is a place the engine loads (${hit}) — it would load what no rule here reads. Remove it, or take it off LOAD_ROOTS in scripts/lib/load-surface.mts and hold it to the rules the mod's folders are held to (isShipped and rule 5).`);
  }
  for (const [name, m] of pluginManifests) {
    const dir = `${PLUGINS_DIR}/${name}`;
    if (m) {
      for (const key of Object.keys(m)) if (!PLUGIN_ONLY_KEYS.has(key)) keyFail(manifestOf(name), key, PLUGIN_ONLY_KEYS);
      if (typeof m.version !== 'string' || !m.version) {
        fail(`${shown(manifestOf(name))} has no version — rule 5 reads it, and plugin users receive an update only when it moves`);
      }
    }
    for (const e of readdirSync(join(root, ...dir.split('/')), { withFileTypes: true })) {
      const at = shown(`${dir}/${e.name}`) + (e.isDirectory() ? '/' : '');
      const hit = PLUGIN_LOAD_ROOTS.find(d => e.name === d || caseTwin(e.name, d));
      if (hit) fail(`${at} in the plugin is a place the engine loads (${hit}) — it would load what no rule here reads. Remove it, or take it off PLUGIN_LOAD_ROOTS in scripts/lib/load-surface.mts and hold it to the rules the plugin's skills are held to.`);
      const twin = ['skills', '.claude-plugin'].find(d => caseTwin(e.name, d));
      if (twin) fail(`${at} in the plugin is ${twin}/ in another case — an install that folds case loads it, and the check reads only ${twin}/. Rename it ${twin}/.`);
    }
    // A plugin's manifest twin, as at the root: the rules read plugin.json by its
    // exact name, and a checkout that folds case keeps one of the two.
    const meta = join(root, ...dir.split('/'), '.claude-plugin');
    for (const e of existsSync(meta) ? readdirSync(meta) : []) {
      if (caseTwin(e, 'plugin.json')) fail(`${shown(`${dir}/.claude-plugin/${e}`)} is .claude-plugin/plugin.json in another case — a checkout that folds case keeps one of the two, and the check reads only .claude-plugin/plugin.json. Remove it.`);
    }
  }
  return problems;
}
