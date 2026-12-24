# A message waits for a working Claude member's tool calls

Built in GRIM-489. It says when a Claude Code member reads a message that
[ADR 0047](0047-a-message-reaches-a-working-member-at-its-next-tool-call.md)
puts into its turn.

**The need.** A lead's message to a working Claude Code member could stop its
work. Up to 0.116.0, Claude Code's adapter put a steered message in at priority
`now`. A tool call that still waited was then refused with "The user doesn't
want to take this action right now. STOP what you are doing and wait for the
user", and a running command went to the background. So the member stopped for an
owner who had done nothing.

**Decision.** The plugin installs adapter 0.117.1. From 0.117.0 on, the adapter
steers at priority `next`: the tool calls under way finish, and the member reads
the message beside their results. The service steers no Claude Code member
through an older adapter, or one whose version it can't read, which an owner can
name in the service's `settings.json`. It holds the message until the member is
idle, and tells the sender so.

It was tried with the real adapter and Claude Code 2.1.328, 2.1.341 and 2.1.345,
in a container with no network and a stand-in for the model's API.

**What it costs.**

- A message waits for a long command to end, where before it moved that command
  to the background.
- A pause or an interrupt drops a message that the member has taken but not yet
  read. It did before too, but a longer wait makes it likelier. The service can't
  see whether a message was read, so the sender's answer says it can be dropped.
- An interrupt or a pause still ends the calls under way in Claude Code's words
  for a person's interrupt. An interrupt's message follows at once as the next
  prompt.

**What was not chosen:**

- **Telling members to doubt a refusal.** The owner's own refusal uses the same
  words, so a member would pass over that too.
- **Holding every message to a Claude Code member.** It keeps a member on a
  wrong path, which ADR 0047 set out to end.

## How this was decided

- **GRIM-489.** The adapter version and the rule for older ones.
- **2026-12-23.** GRIM-613 reworded the opening: ADR 0047 now says this too.
