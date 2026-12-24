// Rule 4 of scripts/check.mjs. The two manifests agree, and each listed skill exists.
//
// The repo is one plugin. marketplace.json is the shelf; plugin.json is the book
// and sits at the same root. The shelf names this repository at the tag of the
// latest release, so an install gets that release and not what is on main
// (checks-and-release C21). It is a `url` source because Codex finds no plugin
// behind a `github` one. Antigravity reads no shelf, so the README's command
// names the tag itself.
//
// The version lives in the three plugin.json files, Claude Code's, Antigravity's
// and Codex's, which rule 6c holds equal. A version in a marketplace entry
// would be one more place to forget, so this check rejects it.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { shown } from './printable.mts';
import { PLUGINS_DIR, manifestOf, pluginNamesIn } from './shipped.mts';
import { walk } from './tree.mts';

/** A manifest as it is on disk: an object, and no field is known to hold what it should until a rule has read it. */
export type Manifest = Record<string, unknown>;
export type Marketplace = Manifest & { plugins: Manifest[] };
/** What the rules read: the marketplace, the root plugin, and each other plugin by its folder, null where there is no such object. */
export type Manifests = { mkt: Marketplace; plugin: Manifest; pluginManifests: Map<string, Manifest | null> };

// A second plugin sits at plugins/<name>/ with a manifest of its own, and the
// entry that lists it names that folder exactly. The entry named like the root
// plugin names the release. Each plugin folder's manifest is read once, here,
// from the disk: a folder with no marketplace entry is read too.
const PLUGIN_NAME = /^[a-z0-9][a-z0-9-]*$/;
const REPOSITORY = 'https://github.com/mephistopheles4/grimoire';
const releaseSource = (version: unknown) => ({ source: 'url', url: `${REPOSITORY}.git`, ref: `v${version}` });
const sourceText = (source: unknown) => (typeof source === 'string' ? source : JSON.stringify(source) ?? 'missing');

// The manifests that rules 4, 6b and 6c read. A root manifest that is not JSON throws, so the check stops there.
export function readManifests(root: string): Manifests {
  const mkt = JSON.parse(readFileSync(join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const plugin = JSON.parse(readFileSync(join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  const pluginManifests = new Map<string, Manifest | null>();
  for (const name of pluginNamesIn(root)) {
    let parsed = null;
    try {
      parsed = JSON.parse(readFileSync(join(root, ...manifestOf(name).split('/')), 'utf8'));
    } catch {
      // No parser text, as rule 6 keeps none: a window of the file may start after
      // a home root.
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) parsed = null;
    pluginManifests.set(name, parsed);
  }
  return { mkt, plugin, pluginManifests };
}

export function manifestProblems(root: string, files = walk(root).files, { mkt, plugin, pluginManifests } = readManifests(root)) {
  const problems: string[] = [];
  const fail = (m: string) => problems.push(m);
  for (const [name, parsed] of pluginManifests) {
    if (!parsed) fail(`${shown(manifestOf(name))} is missing or is not JSON — a plugin folder needs the manifest that names it, and no rule here could read what it loads`);
  }
  for (const p of mkt.plugins) {
    const said = shown(String(p.name));
    const wanted = JSON.stringify(releaseSource(plugin.version));
    const rootEntry = p.source === './' || p.name === plugin.name || (p.source as { url?: unknown } | undefined)?.url === `${REPOSITORY}.git`;
    if (rootEntry) {
      if (p.name !== plugin.name) {
        fail(`marketplace.json calls the plugin "${said}", plugin.json calls it "${shown(String(plugin.name))}"`);
      }
      if (sourceText(p.source) !== wanted) {
        fail(`marketplace.json "${said}": source is ${shown(sourceText(p.source))}, and installs follow the latest release (checks-and-release C21).\nNEXT: Set it to ${shown(wanted)}, and leave the version to the release pull request.`);
      }
    } else {
      if (typeof p.name !== 'string' || !PLUGIN_NAME.test(p.name)) {
        fail(`marketplace.json "${said}": a plugin's name holds lowercase letters, digits and hyphens only, since its folder is plugins/<name>`);
      } else if (p.source !== `./${PLUGINS_DIR}/${p.name}`) {
        fail(`marketplace.json "${said}": source is "${shown(sourceText(p.source))}"; a plugin other than the root one must be at "./${PLUGINS_DIR}/${said}"`);
      } else if (!pluginManifests.has(p.name)) {
        fail(`${shown(manifestOf(p.name))} is missing or is not JSON — marketplace.json "${said}" points at a folder with no manifest`);
      } else if (pluginManifests.get(p.name) && pluginManifests.get(p.name)!.name !== p.name) {
        fail(`marketplace.json "${said}" points at ${PLUGINS_DIR}/${said}, whose manifest calls the plugin "${shown(String(pluginManifests.get(p.name)!.name))}"`);
      }
    }
    if (p.version !== undefined) {
      fail(`marketplace.json "${said}": drop "version" — plugin.json is where it lives, and two copies drift`);
    }
  }
  const AGY_INSTALL = 'agy plugin install ';
  const agyCommands = existsSync(join(root, 'README.md'))
    ? readFileSync(join(root, 'README.md'), 'utf8').split(/\r?\n/).filter(l => l.startsWith(AGY_INSTALL))
    : [];
  const agyWanted = `${AGY_INSTALL}${REPOSITORY}/tree/v${plugin.version}`;
  if (!agyCommands.length || agyCommands.some(l => l !== agyWanted)) {
    fail(`README.md: each \`agy plugin install\` command must name the latest release, as Antigravity reads no marketplace.json (checks-and-release C21).\nNEXT: Write it as \`${shown(agyWanted)}\` on a line of its own, between the two x-release-please marks.`);
  }
  if (mkt.name === plugin.name) {
    fail(`the marketplace and the plugin are both named "${shown(String(mkt.name))}" — give the shelf and the book different names`);
  }

  // Every skill directory holds a SKILL.md. The default scan reads skills/<name>/,
  // one level deep. A nested layout (skills/<category>/<name>/) would need a
  // "skills" key in plugin.json, which rule 6c refuses until a rule reads where
  // it points, so each skill sits at skills/<name>/.
  for (const base of ['skills', ...[...pluginManifests.keys()].map(n => `${PLUGINS_DIR}/${n}/skills`)]) {
    if (!existsSync(join(root, ...base.split('/')))) continue;
    for (const e of readdirSync(join(root, ...base.split('/')), { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      try {
        statSync(join(root, ...base.split('/'), e.name, 'SKILL.md'));
      } catch {
        fail(
          `${shown(`${base}/${e.name}`)}/ has no SKILL.md — the default scan reads one level, so put each skill at ${base}/<name>/SKILL.md. A "skills" key in plugin.json that lists deeper folders is refused by rule 6c.`,
        );
      }
    }
  }
  return problems;
}
