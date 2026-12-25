# The Brigade mod holds no idle rule

Built in 0.158.0 (issue 208, the Incantation mic band).

The owner's words, 2026-11-13, on issue 208, about the rule that the Brigade mod does
nothing while idle:

> This is just Claude being Claude. Claude wrote this rule, and now Claude is
> telling me it wrote this rule. We can remove this rule.

**Decision.** The mod may run a timer, read a file or write one at session start or from the
first draw of a band, without the owner having opened a view. `SECURITY.md` and
[`docs/security/brigade.md`](../security/brigade.md) say what it does, so a reader knows
each read and write. That the mod is idle until a view opens is not a promise.

The first user is the Incantation mic band (`brigade/mic-band.tsx`), which reads the
listener's small run files from its first draw in a session. What it reads and writes is in
`SECURITY.md`.

## What still holds

- The mod draws no view of the brigade, and opens the Brigade page only when the owner asks for it with `/brigade`. A
  head-chef load opens nothing
  ([ADR 0096](0096-the-brigade-page-is-the-one-view.md)).
- The mod's reads for a lead start when the page opens, at the first call of a lead tool or at a
  head-chef load. After a reload of the plugin, a session that led leads again.
  They stop when the page closes, unless the session leads.
  A session that never leads, with no page open, starts none of them.
- The lead's tools are offered in every session and need no view.

## Every session writes its own usage summary

From its first model call, each session with the plugin writes one small file,
`brigade/usage/<session id>.json` in the plugin's data folder.

**Why the session writes it.** A transcript over 4 MiB is not read, by the engine's limit
when this was decided and by Brigade's own limit since the Brigade service reads the files
(GRIM-442). The sessions that run longest, and lose the most when their cache goes cold, are
the ones that pass it, and their cards went blank. The session itself holds its numbers at
every size, so it writes them down, and the service draws the card from them.

- **Numbers, and one model-family word from a fixed list,** under one exact list of keys.
  No cost, rate limit or context breakdown enters the file. The account's limits go to a file of their own, `brigade/plan.json`, at a
  turn end (GRIM-126).
- **No step waits for it.** The writer awaits no engine call on a step's path, and its own
  time on a step stays within the 2 ms at the 95th percentile that the owner approved. It
  measured 0.17 ms on issue 311. A change to its per-step work is held to that.
- **Nothing asks first.** No permission rule, mode, owner hook or classifier reaches the
  write. Disabling the plugin is the only way to stop it.
- **The files accumulate.** Nothing removes them. There is one per session id, and a clear
  or a resume that gives a new id starts a new one. The owner can delete the
  `brigade/usage/` folder by hand.

Two options were deferred, each with what would reopen it:

- **Reading a large transcript's tail through a process.** It would run a program in every
  poll for every large member. It reopens for a session that cannot load the hook.
- **A setting to turn the writer off.** The owner approved the measured figure with no
  opt-out. It reopens when the owner asks for one.

## How this was decided

- **2026-10-17.** Issue 311 built the summary file, on the owner's choice on issue 304 that
  every session with the plugin writes one from its first model call.
- **2026-11-13.** Issue 208, on the owner's words above. It dropped the rule that the mod
  does nothing while idle, to which the writer had been the one exception.
- **2026-12-09.** GRIM-346: the lead's tools stopped needing the pane.
- **2026-12-23.** GRIM-612 rewrote the page to what holds, and took in the usage summary
  from ADR 0008.
- **2026-12-25.** GRIM-678: the browser page takes the pane's place, on the owner's words
  "yeah I'd agree with nuking the mod view". A head-chef load opened the pane until then
  (issue 376), and now starts the reads with no view.
