# A confirmed restart hands the brigade's state to the next service

Built in GRIM-562, from GRIM-559 (decision D4). It covers the inbox of
[ADR 0052](0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md) and the
registration of [ADR 0085](0085-the-service-wakes-one-registered-oracle.md). The owner has yet to rule on it (GRIM-559
spec, S10 item 2); a correction sends GRIM-562 back to Design.

**The need.** On 2026-12-20 a confirmed restart lost every lead's inbox, the
messages held for members, what seven members wrote that no lead had read, and
the oracle's registration. A restart now comes with each Brigade update, so
these losses would come with each update too.

**Decision.** Once a confirmed restart has ended every member's program, the
service writes `hand-over.json` in its own folder, and the next service takes it
before any member resumes.

- **What it holds, and nothing else:** a shape number; the members to resume,
  by id alone, each with the lead key it is filed under; the registered oracle's
  lead id; each lead's waiting messages from members and leads, the oracle's as
  a lead's, with the number each had; the messages held for each member from its
  lead, another lead or a peer; whether its lead had paused it (the lead's
  decision 613); and, from GRIM-558, two whole numbers per lead: how many
  messages its inbox refused and how many oracle notes it dropped.
  The owner's held messages and a member's unread output cross as marks into
  the member's own messages record: an entry's number and a SHA-256, never the
  text. No key, secret, nonce or token, and no owner's-list entry.
  A message that a member's earlier lead sent, before another took the member
  over, names that lead by its id, so that it hears of a loss (GRIM-772). So does
  a lead's message to a helper.
  From GRIM-768, news of lost messages that a lead has not taken yet: the ids of
  the members and a count. Another lead's held message names that lead by its id.
- **Only toward a copy that reads it.** When the next copy is older than this
  one, the service writes today's `resume.json` alone. No hand-over file is
  written when the service ends by itself or crashes.
- **A member that holds messages is written down by its id alone, never with
  text** (GRIM-768): in `holding.json`, while it has ended and waits to resume or
  did not resume, and as the service ends. Beside them stands the news of lost
  messages each lead has not taken, as ids and a count. The next service reads
  the file when it has no hand-over file that it can use, tells the leads, and
  writes the file anew from its own state. From GRIM-770 the file also names the
  members that news still on its way to a sender is about, and keeps why a
  restart did not bring a member back, as one of a fixed list of words, with
  whether its lead was told, also for one that still waited its turn to resume.
  The next service takes that last part on after a restart too. From GRIM-771 the
  file says whether a message waited in a lead's inbox, and no more of it. An
  older copy does not know the file, so one it left can later name a member
  falsely, and one that knows the file without a newer part ignores all of it.
- **Read as outside input.** The next service takes the file by rename, reads it
  once and deletes it. Its shape is strict and capped. Every first line is
  rebuilt from the sender's kind: for a lead's inbox a member or a lead, and for
  a member's held messages its lead, another lead or a peer,
  and every text is quoted as a send's is. An owner's message is taken only when
  the member's record still holds that entry undelivered, by number and digest.
  The oracle is registered again only past `join_as_lead`'s own checks. A
  message goes only to a lead whose record exists, and a member is resumed only
  under the lead its own record names.
- **When it cannot be used:** a file over 10 minutes old, of a shape the reader
  does not know, or failing its shape, is deleted. The log gets a fixed word and
  the shape number, never the file's text, and the next lead that calls is told
  in a fixed sentence.
- **The first upgrade.** A service that finds no hand-over file but a
  `resume.json` of today's shape resumes from it, as before.

**What it costs.**

- Lead inbox text and peer messages are on disk for up to 10 minutes between two
  services, in the folder the [threat model](../security/threat-model.md#open-issues)
  already holds an open issue on.
- A planted or edited file can put a lead's or a peer's words in an inbox. It
  cannot speak as the owner or in the service's own words. It can make the
  service say falsely that a member it knows lost messages.
- A resume can still fail. The member then stays stopped, `status` lists it,
  and its lead is told once that it was not resumed. A carried member this
  service cannot resume at all is named to its lead once, with what it lost.

**What was not chosen:**

- **Keeping everything in memory, as before.** Each update would lose it.
- **Writing the owner's words and unread output as text.** A second copy of
  them, unsigned, and with no way to tell a planted one from the owner's.
- **Keeping a file that cannot be read** for a later version. It would hold text
  on disk with no end.

## How this was decided

- **GRIM-559, GRIM-562.** The hand-over file (decision D4).
- **GRIM-558.** The two counts per lead.
- **GRIM-768.** News of lost messages, and `holding.json` (picked by the session that led the work, not by the owner).
- **GRIM-770.** Why a member did not come back, in `holding.json` (picked by the session that did the work, not by the owner).
- **2026-12-23.** GRIM-613 moved what it changes in ADRs 0052 and 0085 into those pages.
