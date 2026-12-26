# A snapshot is capped, and names what it left out

Decided in GRIM-426, and built in GRIM-437 and GRIM-440.

**The need.** The snapshot also lands in the lead's context, through its
`view` tool, so it must stay small there. Each list already had its own cap,
but the reader could not tell a short list from a cut one: only the decisions'
`hasMoreHistory` and the pull requests' `unavailable` said that anything was
missing.

**Decision.** A snapshot is built for one of two audiences:

- `page`, for every adapter that draws, capped at 256 KiB serialized;
- `lead`, for the lead's `view` tool, capped at 24 KiB, about 6,000 tokens.

A Claude Code lead's mod gets a third form, named below.

Over its cap, the service cuts in a fixed order: history entries oldest first,
then closed and then merged pull requests, then done cards' member figures, then
the inputs of what waits past 200 characters, which the page reads whole before it
offers an Allow (GRIM-441), then done to-dos, then the flagged decisions, the
oldest first (GRIM-444), then the worktrees left behind, the first to end first
(GRIM-441), then whole sections, `usage`, `decisions` and `pullRequests` in turn,
the last with each card's own pull requests. Of what is left by then only the
flagged decisions grow with the lead's log, so they go before the small parts: at
first they went after `usage`, and a long log took the plan usage off the panel
(GRIM-598). Cards, waiting requests and the level are never cut, because they
answer whether anything waits for the owner, but for the last step below. Two
lists stop at 50 whatever the size, and say so: the members with no roster card,
and the worktrees left behind.

When that is not enough, the last cuts take from what is said of them, and leave
each card, request and open to-do in its place: the other cards' member figures,
the cards' settings, their members' repositories, then those members' current step
and stage, the labels of to-dos whose link has an address, and last a card's work,
the title of a request or of an entry on the owner's list, and a to-do's text,
each past 60 characters, then the notes on the owner's list, and for a page the
inputs of what waits, past 60 too (GRIM-441). Measured on 50 cards with three pull
requests each, 50 to-dos and 20 waiting requests, the lead's snapshot needs all of
them to stay under its cap (GRIM-437).

A lead can still be over its 24 KiB then, with a long owner's list, a hundred
cards or long links. For the `lead` audience alone, the cards' pull requests go,
and then rows go from whichever list is the longest: cards (finished ones
first), to-dos, requests and requests to rejoin (from the end of the list), or
the owner's list (oldest first). The cap always holds, and the kept and total
counts still say that something waits (GRIM-440). A page loses no card,
to-do, request or entry of the owner's list, as the owner answers from it.

Each cut adds one entry to the header's `omitted`: where (`at`), how many were
kept and how many there were, and why (`cap`, `page`, `audience` or
`unavailable`). Nothing is cut without an entry, but for one count that the
`lead` audience never gets, named below.

The `lead` audience also leaves out outside text that no lead tool gave
before, which today is each pull request's title from GitHub, and lists it as
omitted for that audience. So are the input of what waits, and what only a
drawing needs: the burn of each session, all figures of a card's session that is no member, a card's quick action, status, session,
model, cache, meter, report and whether it can open, and its member's current
step and stage. How many archived decisions a report left out goes from the
lead's snapshot with no entry, since only the page draws it. A request's
whole input and a member's messages stay reads of their own.

**The mod.** A Claude Code lead's mod gets a snapshot of its own, with only what
the mod reads: the cards with their members and pull requests, each member's last
context figure, the watch's reading and the level. Like a section asked for alone,
it does not list the rest as left out. It is capped at 48 KiB with all that stands
in its answer, because Claude Code, where the settings have a tool hook that
matches the call, saves an answer of over 50,000 characters to a file, and past
100,000 hands the mod an error in its place (measured on 2.1.358). Over that cap
go, in order: reviews past the newest five, finished cards' figures, draft and
open pull requests, the other figures, closed and merged pull requests, and
finished cards with nothing open. The open ones go before those that ended, as the
mod takes a pull request that it has no row of for an open one. Then watched pull requests are counted as unread,
so that the lead is told to look itself, and cards go last. Its header says `page`,
as a mod's check takes no third audience. A new reader in the mod adds its field
here.

**By section.** The lead may ask for one section. It gets the header, the level
and that section, with the whole cap for it, and `omitted` tells of it and the
level alone. Where the whole view would leave the section out, this answer cuts
more rows instead: the oldest flagged decisions first, then the answer beside the
decision to review, or draft and then open pull requests, from the end of each
list. `decisions` starts from the whole log, not its first page.

**What it costs.** The lead sees less of a long log than the page does, and
asks by section for more.

**Alternatives.** One cap for both audiences would flood the lead's context or
starve the page. Giving the lead pull request titles would open a new route for
outside text into its session, which the threat model's accepted classes do
not cover.

## How this was decided

- **GRIM-426.** The two caps and the order of the cuts. GRIM-437, GRIM-440,
  GRIM-441, GRIM-444 and GRIM-598 changed the cuts, as marked above. GRIM-443 gave
  the pane the snapshot without the inputs, and GRIM-252 put the requests to
  rejoin in the last cuts.
- **2026-12-23.** GRIM-613 added the member's step and stage to the cuts, the
  card's fields that the lead's snapshot leaves out, and the two lists that stop
  at 50.
- **2026-12-25.** GRIM-756 gave the mod its own snapshot. It had the page's, whose
  decision log no mod read any more, and a long log took it past what Claude Code
  hands on: the lead got no pull request note, and each ask left a file.
- **2026-12-25.** GRIM-678 added the figures of a session that is no member, and the count of
  archived decisions, to what the lead's snapshot leaves out.
