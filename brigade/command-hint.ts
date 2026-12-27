// What the prompt box shows after `/brigade` (GRIM-172): the gray hint, and the
// rows offered while the owner types its first word. Taking a row only writes
// the word. The owner still sends the command, and `command.run` reads it.

/** The gray text after the command's name. */
export const HINT = '[manual | auto [goal] | turbo <goal> | browser | allow]'

/** One row for each word the command reads. */
export const ROWS = [
  { text: 'manual', description: 'The lead asks you on every decision' },
  { text: 'auto', description: 'The lead decides, and what your instructions keep for you waits' },
  { text: 'turbo', description: 'The lead decides everything, toward the goal you type next' },
  { text: 'browser', description: 'Open the Brigade panel in a browser on this computer' },
  { text: 'allow', description: "Show the command that stops the questions before Brigade's tools" },
] as const

/** The rows for the word at the cursor, when it is the first one after
 *  `/brigade` and not yet whole. With more of the word behind the cursor there
 *  are none, because a taken row replaces only what stands before it. */
export function brigadeRows(e: { text: string; cursor: number; token: string; start: number }): { text: string; description: string }[] {
  if (!/^\/brigade\s+$/.test(e.text.slice(0, e.start)) || /^\S/.test(e.text.slice(e.cursor))) return []
  const typed = e.token.toLowerCase()
  return ROWS.filter(row => row.text !== typed && row.text.startsWith(typed))
}
