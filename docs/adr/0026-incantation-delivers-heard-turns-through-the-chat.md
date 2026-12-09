# Incantation delivers heard turns through the chat

The owner wants a spoken request to reach the same chat and prompt hooks as
a typed request, with a label that shows how it arrived. In Claude Code the
mod submits heard words in the person's role between turns. When the chat
is busy, words can ride on the next tool result so the chat can react while
it works. A yes in that mid-turn context does not take the place of an answer
to a say-back.

A model polling the listener through its own tools would put spoken asks
in tool output, where prompt hooks can miss them. The mod owns delivery
instead, so the Claude Code skill depends on that relay. Page apps deliver
through their starter page, inside the boundary described in
[Starting voice](0028-incantation-follows-each-apps-start-boundary.md).
