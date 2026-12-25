# The listener decides who answers in a voice room

Recorded in GRIM-622, from its spec. It builds on
[ADR 0025](0025-incantation-uses-one-local-speech-runtime.md) and
[ADR 0026](0026-incantation-delivers-heard-turns-through-the-chat.md), which
still hold.

**The need.** The owner wants to bring a second chat into a running voice
chat, on any supported app, and talk to either by name. A request may wake one
chat only, and a yes may count for one chat only. Two chats that each guess
whether a turn is theirs would both answer, or neither.

**Decision.** The listener that hears the turns also places them. For each kept
turn it picks who gets it by fixed rules, in code. A guest's turn and a closing
phrase go to the room chat, the one that runs voice. A whole turn of "wait" goes
to both. The rest of a turn cut for length follows its first part. A turn that a
name opens or closes goes to that chat. Any other goes to the room chat, with one
exception: outside a group, the answer to a question that the joined chat has
just asked goes to the joined chat, so a plain "yes" reaches it. Sounds of
listening, such as "mm-hm", wake neither. The listener keeps the one open
question, who owes an answer, and the turn numbers. It refuses a line or an act
of the joined chat that goes by an old number, and a line when that chat has no
answer to give.

- **One link.** The Brigade service connects to the listener's token channel
  and carries the joined chat's turns and lines. The room chat keeps the route
  it has. When the link closes, the chat is out, and nothing
  reconnects by itself.
- **The other chat hears later.** What it was not woken for goes in with its
  next turn, up to the newest 12,000 characters, so listening costs no model
  turn.
- **Words wait until they are placed.** Words that a chat got cannot be taken
  back, and a guest's must not reach the joined chat as the owner's. So a turn
  that a phone may have heard too waits for the phone's copy. When a guest's
  phone is still busy after 1.5 seconds, the turn goes to the room chat alone,
  which can't hand it over. A "wait" goes to both at once all the same,
  but answers nothing of the joined chat's.
- **Two voices.** The joined chat speaks with Everly or Preston, whichever is
  further in pitch from the room chat's voice. The pitch of each kept voice was
  measured once and is a table in the code. A voice that is not on the computer
  refuses the join, and nothing is downloaded.
- **Joining is open to all.** No setting turns it on or off. It was closed until
  the owner had tried it (GRIM-626). An invite needs the owner's yes, which the
  skill's text holds.

**Trade-offs.** Fixed rules can be tested and cost no turn, but misread some
sentences that a model would not: "Chef merged it" and "Chef, merge it" differ
by an ending. A misheard name goes to the room chat, which can hand the turn
over. Right after the joined chat's question, it goes to the joined chat, and so
do words with no name that were meant for the room chat. A follow-up to the
joined chat needs its name again. While a
guest talks into a phone, the owner's words for the joined chat can go to the
room chat.

**What was dropped.** A model that decides who is meant: it costs a turn and a
wait each time. Waking both chats: two answers to one question. A mark guessed
from a "?" for a question that wants a yes: the chat says it itself with `ask`.
Sending a turn with no name to the chat that was named or spoke last: the owner
could not tell who would answer, and the joined chat answered words meant for the
room chat.

## How this was decided

- 2026-12-25 (GRIM-688, GRIM-689): a turn with no name goes to the room chat, and
  no longer to the chat that was named or spoke last. The owner, by voice: "Why is
  Chef answering everything I'm saying? Shouldn't I be talking directly to Wispy
  and then Chef answers when I address Chef?" The exception for an answer to the
  joined chat's question is the building sessions' addition.
