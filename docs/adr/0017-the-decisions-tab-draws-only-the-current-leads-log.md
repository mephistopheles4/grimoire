# The Decisions tab draws only the current lead's log

Built in 0.121.0 (issue 509, ticket T2).

The owner's words, 2026-11-07, on issue 509:

> The brigade pane is supposed to track what the current head chef is doing. I
> don't care if I close the previous head chef or completely forgot about it
> with a million decision logs in it. That stays in its own brigade pane. So I
> want mark all as read to simply mark all as read and the brigade pane to only
> contain the current head chef decisions. I don't know why we keep drifting
> from that. I've asked for that multiple times and we kept getting something
> else.

**The rule.** The Decisions tab draws this lead's own decision log and nothing from any
other log: no card, line, flagged row or count of another log's entries. In Claude Code the
current lead is the session whose id the mod reads as its own. Whatever keeps that id
keeps its log in view; whatever gives a new id starts a new lead with an empty tab. An
earlier lead's log stays on disk, untouched, and shows again only by resuming that session
in its own chat.

**The pin.** Drawing anything from another session's decision log needs the owner's own
words. A lead's pick, at any level, does not count. A test seeds another session's log with
every kind of entry and asserts that none is drawn, counted or taken by Mark all as read,
and that the tab never reads that log or its marks file.

**What is read.** The tab reads this session's own log, its marks file and its own archive
([ADR 0046](0046-a-full-decision-log-archives-and-never-drops-the-level.md)), and draws the
archived entries as this log's own.

**A question and its answer are one card.** While both are unread, a waiting entry and the
Relayed entry that answers it draw in To review as one card, at the waiting entry's place,
with one set of fields. The headline is the answer's pick and the Why is the answer's why,
which is where a relayed entry carries the owner's words. One Read, next marks both.
History and Flagged list the two as two rows. The owner's words, 2026-11-08: "One card, no
nesting".

**Mark all as read** takes every card under To review in one write: every kind of entry,
this session's own unanswered questions included, whatever is typed in the search. A press
takes up to 500 entries, and the heading draws again for the rest. A press on a set that has
changed writes nothing. A mark leaves the log as it is, so an unanswered question marked
read stays in History as "Waits for you", and an answer logged later still pairs with it.

**The marks file** holds at most 2,000 marks and 256 KiB. The byte cap is that high so the
500 marks of one press fit beside the 2,000-mark count: a mark is about 115 to 122 bytes.

**A full log drops entries by this session's own marks alone.** When that marks file is
missing, dated ahead, over its cap or fails its check, no mark counts and nothing drops:
every entry stays, as unread. A mark for this log's
entries in another session's file counts for nothing (the lead's decision 120, on the
owner's direction above).

## What it costs

An earlier lead's waiting entries, Relayed entries, alarms and flags no longer reach the
owner's view. The owner chose that.

Neither does any entry in a member's log, a claim about the owner's words included (issue
451, which the owner widened on 2026-11-05: "i dont want to see other sessions in there").
A member's act on the owner's words reaches the owner only through the lead, and only when
the member reports it. The lead tells the owner at once when the report names a decision
the lead never sent. A decision the lead takes on the report is logged as the lead's own,
with the member's account quoted as the member's and never as Relayed. A member that acts
and does not report leaves no card.

## How this was decided

- **2026-11-07.** Issue 509, on the owner's words above. It dropped the entries carried from
  other sessions' logs, with their lines and fold.
- **2026-11-22.** GRIM-44 took out the lead hand-off, which carried an open question to the
  next lead. The question now stays in the log it was asked in.
- **2026-12-23.** GRIM-612 rewrote the page to what holds, and took in the card, the marks
  cap and the marks rule from ADR 0011.
- **2026-12-25.** GRIM-678 took the Brigade pane out, and its words here with it.
