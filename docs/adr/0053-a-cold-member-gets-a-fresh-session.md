# A cold member gets a fresh session, and a message only on purpose

Recorded in GRIM-376 from spec 0007 (GRIM-86 and GRIM-87), still in force.

**The need.** A member idle for over an hour has lost its prompt cache, so one
short message makes it re-read its whole history at full price. The skill used
to have the lead warn the owner first, and the lead kept sending. The owner
asked for that to stop many times. The owner then asked that a cold member can
still be woken on purpose.

**Decision.** New work on a cold member's issue goes to a fresh session that
starts from the record on the issue. A send to a cold member is refused in
fixed words, unless its first line is `COLD WAKE:` with a reason. A wake is due
when what only that session holds is worth the re-read: on the lead's judgment
at Turbo, on the owner's words below it, and logged with a flag either way.

The limit is 60 minutes, the life of the cache, with no margin. The owner's own
typing in the member's chat is never touched.

**What it costs.** A fresh start needs a new worktree and a read of the record
where a short message might have done. The owner's ask decides: the cost of a
cold wake is the larger harm, and a fresh session is easy to stop. The refusal
passes what it cannot judge, so there the rule rests on the skill's text.

**What was not chosen:**

- **Refusing every send, with no way through.** That was the first version. It
  lost work that only the idle session held.
- **Letting a second try pass.** A resend would become the habit, so only a
  stated reason passes.
- **A log entry that the tool writes or checks.** The record would be certain,
  at the price of more code in the send. The lead's own entry was taken as
  cheaper to reverse.
