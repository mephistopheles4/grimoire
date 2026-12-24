# mirari design patterns

- **Generate from terms.** `SKILL.md` is built from the [contract](../../../skills/mirari/references/CONTRACT.md). See [ADR
  0070](../../adr/0070-contract-terms-are-the-source.md).
- **One line, one entry.** The [ledger](../../../skills/mirari/references/ledger.md)
  is JSON Lines, so an entry is added without rewriting the file, and a damaged line
  harms only itself.
- **Count, never store.** Whether a move is learned is counted from the entries each
  time, so crossing one out corrects it.
- **Plain text is the fallback everywhere.** An app draws cards only where
  [`apps.md`](../../../skills/mirari/references/apps.md) says yes.
