# Page-link design patterns

## One file, copied, never forked

The commands, the server and the script the server adds to a page are one file
of Node built-ins. Each skill ships its own copy, because an installed skill
can count on nothing beside it, and a test keeps the copies the same bytes.
Edit one and copy it over the others.

The file holds no template literal, and a quote mark in a pattern is written
as `\x22` or `\x27`. The skill scanner's shell parser stops at a quote that it
finds no end of, and would then read the file only in part.

## Every command finds the link by the page's path

The link's folder and its usual port come from the page's real path alone. So
`wait`, `read` or `close` finds the link that `open` started with no id to
carry, and a page that is opened again keeps its address and so what the
browser saved for it.

## A send outlives the moment

A send is written to the link's folder before anyone reads it, and leaves it
only once a `wait` has printed it. A `wait` that ended early, or a server that
stopped, loses nothing, and `close` refuses to drop a send nobody took unless
it is told to.

## The agent works what the person sees

`read` prints each control's kind, name and state, and the other commands take
those names. None of them runs script in the page. Invisible characters are
printed as escapes, and a name is matched as it was printed.

## The address is the key

The server listens on loopback. The page's address holds a secret made new at
each start, and no command prints it. Pages and the agent use separate routes
with separate checks, so a browser cannot use the agent's.
[The page link](../../security/rendering.md#the-page-link)

## A refusal names the next step

A command that fails says what failed and then, on a `NEXT:` line, what to do.
When no browser can be reached, that step is to give the person the file.
