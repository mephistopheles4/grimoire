// What each app that a lead's chat can be in is able to do (GRIM-655). Code asks here for an ability, and
// not for an app's name. What only one app does, asked in one place, stays there. The program a member runs
// on is another matter: its abilities are in service/acp.ts.
//
// This file keeps the rules of view-model.mjs, so that panel/assemble.ts can put it into a page's script: it imports
// nothing, touches no DOM and no Node, and exports only `export const` and `export function` at the start of a line.

/** An app with a `page` shows Brigade's page, which takes the lead's deliveries and wake notes into its chat. */
export const APPS = {
  'claude-code': { name: 'Claude Code' },
  antigravity: {
    name: 'Antigravity',
    page: { mustSayItDraws: false, needsCode: false, needsHints: false, opensBrowser: true, docks: false },
  },
  codex: {
    name: 'Codex',
    page: { mustSayItDraws: true, needsCode: true, needsHints: true, opensBrowser: false, docks: true },
  },
};

/** The app's row. A caller that names no app is never taken for Claude Code. */
const rowOf = app => (typeof app === 'string' && Object.hasOwn(APPS, app) ? APPS[app] : undefined);

/**
 * What an app's page can do, or undefined for Claude Code, an unknown app and none. It says nothing of one connection:
 * whether that one gets a page is `drawsPage` in service/hosts.ts, and whether its caller may have one, `hasPanel` in
 * service/leads.ts.
 */
export const pageOf = app => rowOf(app)?.page;

/** What the owner calls an app, or undefined for one that is not in the table. */
export const nameOf = app => rowOf(app)?.name;
