# The Brigade page is the one view

Decided in GRIM-678. It takes the place of the parts of
[ADR 0048](0048-the-view-rules-stand-in-one-file.md) and
[ADR 0074](0074-every-brigade-adapter-reads-one-snapshot.md) that told of a pane.

**The need.** A Claude Code lead had two views: the Brigade pane, which the mod
drew beside the chat, and the Brigade page, which the service serves to every
app. Each change to what the owner sees was built, tested and reviewed twice, and
the pane could show only what a mod may draw. The owner uses the page. Their
words: "yeah I'd agree with nuking the mod view".

**Decision.** The Brigade page is the one view of a lead, on every app. For a
Claude Code lead `/brigade` opens it, in Claude Desktop's Browser pane or in the
default browser. The mod draws no view of the brigade.

The mod keeps what is no view:

- the lead's tools, the roster, the decision log with its marks and archive, and
  the level;
- the report of that state to the service, signed with the mod's key, and the
  presses that the page sends back for it;
- the notes to the lead, and the members' messages into its chat;
- `/brigade manual`, `/brigade auto` and `/brigade turbo`, also from a phone, and
  the phone commands of Incantation that need the key;
- two lines above the prompt: Turbo while it is in force, and the permission
  warning.

The service takes no press signed with the mod's key any more. A press of a
member's request, a message to a member, Open, Open in terminal and Take back come
from the page alone.

**What it costs.**

- Beside a chat in a terminal there is no view. The page is in a browser window.
- The level's chip under the prompt in Claude Desktop is gone. `/brigade manual`,
  `auto` and `turbo` set the level from the prompt.
- A mod from before this change that runs with a newer service still draws its
  pane. Its presses for a member are refused, and its list of what waits is empty,
  until that chat starts again on the newer copy.

A phone loses nothing: the pane could not be seen there. The page opens there through
the phone room ([ADR 0097](0097-the-brigade-page-goes-through-the-phone-room.md)).

**Alternatives.** Keeping the pane as it was, with new work on the page alone,
leaves two views that drift apart, and a key that allows a request in a second way.
A small pane that only links to the page does no more than the command does.
