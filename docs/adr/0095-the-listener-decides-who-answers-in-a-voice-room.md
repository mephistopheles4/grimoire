# The listener decides who answers in a voice room

Recorded in GRIM-622, from its spec. It builds on
[ADR 0025](0025-incantation-uses-one-local-speech-runtime.md) and
[ADR 0026](0026-incantation-delivers-heard-turns-through-the-chat.md), which
still hold.

**The need.** The owner wants to bring other chats into a running voice
chat, on any supported app, and talk to each by name. A request may wake one
chat only, and a yes may count for one chat only. Chats that each guess
whether a turn is theirs would all answer, or none.

**Decision.** The listener that hears the turns also places them. For each kept
turn it picks who gets it by fixed rules, in code, and never by who said it. A closing
phrase goes to the room chat, the one that runs voice. A whole turn of "wait" goes
to all. The rest of a turn cut for length follows its first part. A turn that a
name opens or closes goes to that chat. Any other goes to the room chat, with one
exception: the answer to a question that a joined chat has just asked goes to
that chat, so a plain "yes" reaches it. In a group that is only the first turn
after the question played to its end. Sounds of listening, such as "mm-hm", wake
no chat. The listener keeps the one open question, who owes an answer, and the
turn numbers. While a question is open every other chat's line waits, so a yes
can only answer the one that was heard last. It refuses a line or an act of a
joined chat that goes by an old number, and a line when that chat has no answer
to give.

- **One link for each joined chat.** The Brigade service connects to the listener's
  token channel, and each connection carries one joined chat's turns and lines. The
  room chat keeps the route it has. When a link closes, that chat alone is out, and
  nothing reconnects by itself.
- **The other chats hear later.** What a chat was not woken for goes in with its
  next turn, up to the newest 12,000 characters, so listening costs no model
  turn.
- **Words wait until they are placed.** Words that a chat got cannot be taken
  back, and what a phone and the computer both heard must come in once, under the
  phone's tag. So a turn that a phone may have heard too waits for the phone's copy,
  1.5 seconds at most. A "wait" goes to all at once all the same.
- **A voice each, and so three joined chats.** The room's voices are one line in the
  code: Everly, Preston, Pippa and Trevor. A chat that joins gets the free one that is
  furthest in pitch from every voice in the room. The pitch of each kept voice was
  measured once and is a table in the code. The number of voices less one is how many
  chats can join. With no free voice on the computer the join is refused, and nothing
  is downloaded. In an added language each chat has the voice on the computer furthest in pitch
  from the others, and shares the picked one when there is no other (GRIM-823).
- **Joining is open to all.** No setting turns it on or off. It was closed until
  the owner had tried it (GRIM-626). An invite by voice needs the owner's yes, which
  the skill's text holds. On the voice page the press on **Add** is the yes, and the list
  says above it who will hear.

**Trade-offs.** Fixed rules can be tested and cost no turn, but misread some
sentences that a model would not: "Chef merged it" and "Chef, merge it" differ
by an ending. A misheard name goes to the room chat, which can hand the turn
over. Right after a joined chat's question, it goes to that chat, and so
do words with no name that were meant for the room chat or, in a group, for a
person. A follow-up to a joined chat needs its name again. With several chats, a
finished answer more often waits for another chat's, 45 seconds at most, and is
then written in its own chat.

**What was dropped.** A model that decides who is meant: it costs a turn and a
wait each time. Waking every chat: several answers to one question. A mark guessed
from a "?" for a question that wants a yes: the chat says it itself with `ask`.
Sending a turn with no name to the chat that was named or spoke last: the owner
could not tell who would answer, and the joined chat answered words meant for the
room chat. A rule for names that sound alike: the speech model writes down one of them.

## How this was decided

- 2026-12-25 (GRIM-688, GRIM-689): a turn with no name goes to the room chat, and
  no longer to the chat that was named or spoke last. The owner, by voice: "Why is
  Chef answering everything I'm saying? Shouldn't I be talking directly to Wispy
  and then Chef answers when I address Chef?" The exception for an answer to the
  joined chat's question is the building sessions' addition.
- 2026-12-25 (GRIM-724): a turn from a phone goes by the same rules as one at the computer.
  Before it, a guest's turn went to the room chat, whatever it said.
- 2026-12-25 (GRIM-749): up to three chats can join, where one could. The owner, by voice, as the lead relayed:
  "nothing stops us from having a list of chatbots there." In a group, a joined chat's
  question now takes the first turn after it with no name, as the room chat's does, where
  it needed the chat's name. The lead decided that the rule is the same for every chat.
- 2026-12-25 (GRIM-749): the voice page lists who is in and who can join, with **Add** and
  **Remove**, for everyone who has the page, a joined phone included. The owner, by voice, as the
  lead relayed: "right now the QR code button is pretty much our multiplayer voice, and we
  already have a list of people there. So nothing stops us from having a list of chatbots there."
- 2026-12-27 (GRIM-823): a chat has a French voice as well as its English one. It shares the
  picked French voice when there is no other, since French comes with one voice and a join
  should not wait for a download. The approved spec of GRIM-823 has it.
