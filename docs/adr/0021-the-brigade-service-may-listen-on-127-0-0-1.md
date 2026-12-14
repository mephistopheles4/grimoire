# The Brigade service may listen on 127.0.0.1 for one page that the owner opens

Accepted when the owner merges it, from GRIM-120 and
[spec 0021](https://github.com/mephistopheles4/grimoire/blob/e43976a9/docs/spec/0021-brigade-panel-browser.md), S9. The owner approved that
spec with its answers as drafted. It narrows the line "Never: open a localhost
HTTP port" in [spec 0020](https://github.com/mephistopheles4/grimoire/blob/e43976a9/docs/spec/0020-brigade-panel-antigravity.md), S9, which
now stands for the panel inside the Antigravity app only.

**What held before.** The service answered on a local pipe and never on a
network port. `docs/security/threat-model.md` and `SECURITY.md` both said so.
A website that the owner visits could not send it anything, because a browser
cannot reach a pipe.

**What changes.** The service may listen on `127.0.0.1`, on a port the system
picks, from the owner's press until the page is signed out, and 12 hours at
most. It serves the Brigade panel to one page at a time, in the owner's
ordinary browser. Only on Windows, because on macOS and Linux another account
could read the link from the command line of the program that opens it.

**What holds in place of the pipe.** A link that works once, for 60 seconds,
and that the service itself hands to the browser, so that no model and no
transcript has it. A token in the page's memory alone, sent in a header, and no
cookie. Exact checks of `Host` and `Origin`, and no answer that lets another
site read it. [The Brigade page](../security/brigade.md#the-brigade-panel-in-a-browser)
has each with what it stops.

**What the page may not do.** It cannot raise an autonomy level, set a goal,
write into a lead's chat or switch the microphone. Raising a level is what no
model can do, and a model that drives the owner's browser could do it there.
Most of the rest a lead can do with its own tools already. A member cannot: the
service refuses it an answer to its own permission request, and through the
owner's browser it could give one.

**Why a port at all.** A browser reaches nothing else. The other ways were a
window of Claude Desktop, which shows one lead's pane and no other app's, and a
hosted page, which would send what the panel shows off the machine.

## Consequences

Whoever can act in the owner's browser can read and press in the page, for
every live lead, while it is signed in: an extension with access to every site,
and a model that drives the browser. No accepted class of the threat model
covers that. The owner approved the spec with this risk as drafted (S14, question
4; PR #763), and it is an open issue there until the merge.

Anything else that wants a page of its own on this machine needs the owner's
word for its own port, and can take `brigade/service/web.ts`, which knows
nothing of the panel.

## Changed since

The owner approved rows 2 to 6 of the audit on GRIM-164 on 2026-12-04, and
GRIM-165 built them. The end after 12 hours is gone, the token is kept for the
tab so that a page goes on when it is loaded again, and the page sets a level
and a goal as the panel in the Antigravity app does. That another account could
read the link is no longer the reason for Windows alone: on the other systems it
has not been built and tried yet. GRIM-269 then built the opener for macOS and
Linux, each by its full path with a fixed environment, so the panel now opens
in a browser on Windows, macOS and Linux. A program, an account or an extension on the owner's machine is
outside the threat model's scope, so the consequence above is no open issue.
The checks on a website stay as they were.

The owner asked for a second page in GRIM-176 and said yes to
[spec 0028](https://github.com/mephistopheles4/grimoire/blob/90aed2d0/docs/spec/0028-voice-page-in-a-browser.md) as drafted: Incantation's
page for a Claude Code chat, with a port and a sign-in of its own. That page can
switch the microphone, and its link passes through the mod when it opens beside
the chat. What this record says of both then holds for the Brigade panel alone.

GRIM-479 lets several pages of the panel be signed in at once, one for each chat
and at most 8, because the owner leads from several chats and each new page
ended the last. One page had been the rule for two reasons: it was simpler, and
a new link ended the old page, so whoever held that could not keep the new one
out. The second still holds another way. Each page has its own port, sign-in and
connections, and a new one is never refused. No page says that others are open
or can end them, since the owner wants no such line or button. What is lost is
that a new link ended the sign-ins of other chats by itself. The owner accepted
that on 2026-12-14, through the oracle session (GRIM-479).
The Incantation page stays one at a time.
