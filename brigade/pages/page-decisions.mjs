// What a hosted skill page decides, apart from how it shows it, so that a test can ask with no browser (GRIM-748).
// This file keeps the rules of view-model.mjs, so that assemble.ts can put it into the page's script: it imports
// nothing, touches no DOM and no Node, and exports only `export const` and `export function` at the start of a line.

/** What the bar says for as long as the page shows the answers that were sent. */
export const SENT = 'Sent to chat.';

/**
 * What became of a send, once the service or the app has answered it. `isKept` says that the submission waits for the
 * agent, so the page doesn't offer its own copy as well (GRIM-716).
 * @param {{ ok?: boolean, error?: string, next?: string, isKept?: boolean }} answer
 * @returns {{ notice: string, isTaken: boolean, isKept: boolean }}
 */
export function afterSend(answer) {
  if (answer.ok !== false) return { notice: SENT, isTaken: true, isKept: false };
  const notice = answer.error ? answer.error + (answer.next ? ' NEXT: ' + answer.next : '') : 'The send was refused, and no reason was given. NEXT: Send it again. If that fails too, tell the agent in the chat.';
  return { notice, isTaken: false, isKept: answer.isKept === true };
}

/**
 * The scheme a page takes: the app's, or else the system's (GRIM-717). It is undefined where the page keeps the one it
 * has: the person chose it, or the page has a look of its own.
 * @param {{ isChosen: boolean, hasOwnLook: boolean, appTheme: string, isSystemDark: boolean }} from
 * @returns {'dark' | 'light' | undefined}
 */
export function schemeOf({ isChosen, hasOwnLook, appTheme, isSystemDark }) {
  if (isChosen || hasOwnLook) return undefined;
  if (appTheme === 'dark' || appTheme === 'light') return appTheme;
  return isSystemDark ? 'dark' : 'light';
}
