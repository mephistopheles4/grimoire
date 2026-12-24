# mirari design patterns

- **Generate from terms.** `SKILL.md` is built from the [contract](../../../skills/mirari/references/CONTRACT.md). See [ADR
  0070](../../adr/0070-contract-terms-are-the-source.md).
- **One line, one entry.** The [ledger](../../../skills/mirari/references/ledger.md)
  is JSON Lines, so an entry is added without rewriting the file, and a damaged line
  harms only itself.
- **One file for each app.** An app can show its model any part of a file it has
  touched: Claude Code sends a snippet of a changed file unasked. So a shared file
  would carry one app's words to another's provider, whatever the skill says.
- **Count, never store.** Whether a move is learned is counted from the entries each
  time, so crossing one out corrects it.
- **Plain text is the fallback everywhere.** An app draws cards only where
  [`apps.md`](../../../skills/mirari/references/apps.md) says yes.
