# A snapshot is capped, and names what it left out

Proposed in GRIM-426; in force when its code merges.

**The need.** The snapshot also lands in the lead's context, through its
`view` tool, so it must stay small there. Each list already had its own cap,
but the reader could not tell a short list from a cut one: only the decisions'
`hasMoreHistory` and the pull requests' `unavailable` said that anything was
missing.

**Decision.** A snapshot is built for one of two audiences:

- `page`, for every adapter that draws, capped at 256 KiB serialized;
- `lead`, for the lead's `view` tool, capped at 24 KiB, about 6,000 tokens.

Over its cap, the service cuts in a fixed order: history entries oldest first,
then merged and closed pull requests, then done cards' member figures, then done
to-dos, then whole sections, `usage`, `decisions` and `pullRequests` in turn.
Cards, waiting requests and the level are never cut, because they answer
whether anything waits for the owner.

Each cut adds one entry to the header's `omitted`: where (`at`), how many were
kept and how many there were, and why (`cap`, `page`, `audience` or
`unavailable`). Nothing is cut without an entry.

The `lead` audience also leaves out outside text that no lead tool gave
before, which today is each pull request's title from GitHub, and lists it as
omitted for that audience. A request's whole input and a member's messages
stay reads of their own.

**What it costs.** The lead sees less of a long log than the page does, and
asks by section for more.

**Alternatives.** One cap for both audiences would flood the lead's context or
starve the page. Giving the lead pull request titles would open a new route for
outside text into its session, which the threat model's accepted classes do
not cover.
