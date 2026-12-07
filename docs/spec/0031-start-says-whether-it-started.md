# 0031: The start says whether it started

A draft.

Note: [spec 0043](0043-brigade-claude-on-acp.md) replaces this spec. A Claude Code member now starts over ACP, and an ACP start knows whether it started, so the look for a session that may have started is gone. A start the Brigade service never answered still says it may have started, and the lead looks for its name in the service's `status`.

## S1. What went wrong

On 2026-12-05 the lead's `start_background_session` for one member answered
"Not started: claude did not run, did not exit 0, or printed no job id. It may
have started." The rule then held the lead: no card and no retry until the owner
read `claude agents`. The owner was away, and the work stalled.

The service's own files explain it. The member's dispatch record was written,
then the Brigade service ended while the start was under way: its last heartbeat
came about a minute after the call began, and the next service found the record
still starting, with no job, and marked it `crash`. The lead's connection was
cut off, and the mod turns a call the service never answered into "Not started".
No session, worktree folder or branch with the member's name exists, so `claude`
made nothing. The three starts in the same minute had already answered: the mod
runs one lead's starts one at a time, so they did not race this one. The worktree
add was never reached or made nothing. Whether the fetch ended, or `claude` had
begun, is not on record: the service died during the start, before either result
was kept. The service writes no line when it ends, so why it ended stays open
until S2.3's line shows it the next time.

## S2. What changes

**S2.1 The service looks before it says "may have started".** When `claude --bg`
gives no job id, the service runs `claude agents --json --all` and looks for one
row with the member's name, kind `background`, a job id of eight hex digits, a
working folder that is the checkout or the member's worktree, and a start time no
earlier than a second before `claude` ran. It also looks for the worktree folder
and the branch `-w` makes, as the name check does.

- **One row found:** the member started. The answer is the usual `Started`
  answer, with that row's job id, and the install goes on.
- **No row, no worktree folder, no branch, the listing read whole, and `claude`
  exited by itself with a code other than 0, at a first look and again a second
  later:** nothing started, for sure. The
  start is refused in fixed words, `claude did not start it: no session,
  worktree or branch with its name exists`, so the mod adds "Nothing was
  started." and frees the name for another try.
- **Anything else** (the listing could not be read, a worktree or branch
  exists, `claude` ran out of time, or it exited 0): it may have started.

`claude` exiting 0 never counts as "nothing started": it said it worked, and its
row may not be listed yet.

**S2.2 "May have started" names its cause and one check.** The answer begins
"Not started", as before, then says which of three things happened, then what the
owner can check without reading every row:

- `claude did not run, did not exit 0, or printed no job id, and no check could tell whether it made a session`
- `the Brigade service did not answer`
- `the tool failed after its run began`

followed by `It may have started: tell the owner, who can look for the name <name> in \`claude agents\`, and retry nothing.`

**S2.3 The service writes why it ended.** A signal that ends the service, an
error nothing caught, and a promise rejection nothing handled each write one line
to `service.log` before the service ends, from before the service starts. A service killed outright still writes
nothing, and the missing line then says so.

## S3. Not changed

The lead's rule for "Not started" in the head-chef contract stays as it is: the
answer still begins "Not started", and a refusal that ends "Nothing was started."
already lets the lead go on. The engine's own time limit on the tool call still
answers in fixed words with no name in them.

## S4. Claims

1. A run that exits other than 0, with nothing listed and no worktree or branch,
   is refused with "Nothing was started.", and the name can be tried again.
2. A run that prints no job id while the listing shows one fresh row of the
   member's name in its folder answers `Started` with that row's job id.
3. A row of the same name in another folder, or started before this run, does
   not count.
4. A run that exits 0 with no id, one that runs out of time, an unreadable
   listing, or a worktree or branch left behind answers "may have started" with
   the name to look for, and holds the name.
5. A call the service never answered says the service did not answer, and names
   the name to look for.
6. A signal, an uncaught error or an unhandled rejection in the service writes a
   line to `service.log`.
