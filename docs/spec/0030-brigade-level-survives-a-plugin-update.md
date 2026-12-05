# Spec: the lead's level and goal survive a plugin update

Status: Draft, built in GRIM-186. Q1 and Q2 answered A (S7). The S2 trade-off on a rewritten 3 waits for the owner's word with the merge. In force when the owner merges it.

Request: GRIM-186. It changes what a module reload does to the autonomy level, which spec 402 (GitHub issue 402, rev 5) and issue 504 set: "A reload still resets to 1, since module memory is gone."

Tier: Standard. No label of the sensitive list matches: the level is not auth, crypto or a data migration. It loosens a rule that ends level 3, so the owner decides the trade-off (S2).

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. Trade-off](#s2-trade-off)
- [S3. What a reload keeps](#s3-what-a-reload-keeps)
- [S4. What still ends the level](#s4-what-still-ends-the-level)
- [S5. How it is built](#s5-how-it-is-built)
- [S6. Claims](#s6-claims)
- [S7. Questions for the owner](#s7-questions-for-the-owner)
- [S8. Not in this version](#s8-not-in-this-version)

<!-- /toc -->

## S1. What it is for

**Objective.** A plugin update reloads the Brigade mod. Today that reload ends the lead's level: a stored 2 or 3 goes back to 1, with a Pane entry, and the goal a `/brigade turbo <goal>` or `/brigade auto <goal>` gave is gone. The owner presses the slider and types the goal again.

The owner's words: "How do I make sure you stay on turbo after a plugin update? I don't think it's necessary to put you back on manual."

After this change, a reload of the mod in a running session keeps the level the owner set, how it was set (a press or a mode command), the time it was set and a command's goal. The lead reads the same `read_autonomy` answer before and after the reload.

**Why a reload ended the level.** Two reasons, both from spec 402 and issue 504:

1. **Memory.** A 3 counted only with a press time held in module memory, and a command's goal lived only there. A reload empties module memory, so the mod could not tell a 3 the owner set from a 3 written into plugin state by something else.
2. **A point of return.** Every reload put the owner back in control at level 1. Nobody wrote down that a reload was chosen as such a point; it came with reason 1.

The plugin update is the case the owner hit. A `/reload-plugins` with no update reloads the mod the same way, and the mod cannot tell the two apart, so both keep the level.

**One last reset.** The update that brings this change still resets the level once: the version before it keeps no time or goal in plugin state, so the new module finds nothing to restore. Every update after it keeps the level. The release note says so.

## S2. Trade-off

**Interaction capability against safety.** Keeping the level spares the owner a press and a retyped goal after every update. It costs the reload as a point where level 3 ends by itself: a 3 the owner forgot about now lasts through updates until a press, a mode command, a clear, a resume or a new lead.

**Data.** A command's goal (the owner's typed words, cleaned and held to 300 characters, not screened for secrets) moves from module memory into plugin state. The threat model's row for the voice binding says plugin state is in the session's memory, not on disk; the older row for the old folder list calls it lasting. Either way, other plugins can read it; that is outside the threat model's scope, as for every other key the mod keeps there. The goal is already in the lead's transcript, as the command's reply and as `read_autonomy`'s answer, so it reaches no new reader outside other plugins.

**A rewritten 3.** Today a 3 written into plugin state by another plugin never counts, because the press time is in module memory. After this change, a 3 with its press time written into plugin state counts after the next reload. Other plugins are outside the threat model's scope, so no guard is added against them ("A guard names its attacker"); this is noted, not built.

**Driver.** The owner's words above. No business driver in AGENTS.md covers it. The side taken is the owner's: keep the level. Q1 asks the owner to confirm it.

## S3. What a reload keeps

1. **The level in force**, 1, 2 or 3, for this session's id.
2. **How it was set:** a press (slider, footer popover or a browser panel's lowering) or a mode command.
3. **Its time:** a 3's press time, or a command's time.
4. **A command's goal**, as it landed: the same cleaned text, at most 300 characters.
5. **No log entry.** A reload that keeps the level writes nothing. A Pane entry ("The Brigade mod was reloaded") is still read and drawn in old logs.
6. **What still resets at a reload:** the band's Dismiss (the level-3 line shows again), the footer popover (closed), a raise still being logged (voided, as today, with its Pane entry), and the tools' offer: `read_autonomy` answers 1 until the mod offers it again, which it does at once when the pane is still open after the reload, as today.
7. **The level-3 note** goes on at each lead turn while the kept 3 holds, and the ended form follows once after it ends.

## S4. What still ends the level

| Event | Ends the level? | Why |
| --- | --- | --- |
| A slider press or footer pick | Yes, to the level pressed | The owner's own move |
| Another mode command | Yes, to that command's level and goal | The owner's own move |
| A compaction | No, as today | The same chat goes on; the goal in it is summarised, and the command's goal is kept |
| A reload of the mod (plugin update or `/reload-plugins`) | **No, after this change** | The same chat and the same process go on, and nothing the owner said is lost |
| A `/clear` | Yes, to 1, as today | The chat is gone, and with it a pressed 3's goal, which lives only in the owner's chat words. The owner may also clear to start other work |
| A resume (`--resume`, `--continue`, `/resume`) | Yes, to 1, as today | It can come long after, in a new process, when the owner may not remember the level. A level that ends at a resume is the cheaper side to undo: one press |
| A new lead (a new session id) | Yes: it reads 1, as today | The level is the owner's word to one lead session |
| A new process (Claude Code started again) | Yes: it reads 1 | Covered by a resume or a new id. When the engine skips the resume's start hook and the id stays the same, nothing ends it if plugin state outlives the process (S5.3) |
| A failed or refused read | Reads 1, as today | A fixed refusal means level 1 |

## S5. How it is built

1. **One record per session in plugin state.** The `autonomy` atom keeps, for this session's checked id, the level, how it was set (`press` or `command`), the time, and the goal for a command. A press of 3 stores its press time there as well as in module memory; a mode command stores its time and goal. Any level but 3 clears the press time; any level clears a command's goal, as today. A stored value of any other shape reads as 1, as today.
2. **A reload restores, then checks.** At `session.start`, in place of `resetLevel($, 'reload')`, the mod reads the session id first and sets `lastLevelSid` to it, so the first `levelSid` read does not drop the restored command. It then reads the record for this id and puts the press time and the command (time and goal) back into module memory, but only when every field passes the same checks the press and the command apply on the way in: the level is 1, 2 or 3; a time, when present, is a whole number of milliseconds inside the Date range, and one is required for a 3 and for a command; the goal is a string of at most 300 characters that the command's cleaning leaves as it is. A pressed 2 has no time and passes. A restored 3 sets `levelNoted`, so the ended form of the level-3 note follows once it ends. A record that fails any check resets the level to 1 with a Pane entry, as a reload does today. Every write to `autonomy` (a press, a command, a reset) writes the whole record, so no path drops a field.
3. **The process mark, dropped.** The draft had a value that stays the same through a reload of the mod in one process and differs in a new process, such as `performance.timeOrigin`. The build found `performance.timeOrigin` undefined in the mod's runtime (the engine's plugin test runner), so it took this item's fallback: no mark is kept, and a resume's start hook (S5.4) and a new session id are the only ends of a level across processes. A record an older version wrote has no `by` field and resets.
4. **A clear and a resume** go on emptying the record (`resetPressed`), and a new id goes on dropping other ids' records (`forgetOtherLevels`).
5. **The words that say a reload ends the level** change: `read_autonomy`'s description ("a reload, a clear and a resume end it"), its command answer ("ends at a slider press, another mode command, a reload, a clear or a resume"), the head-chef skill and contract where they say so, the pane's doc (`docs/brigade-pane.md`, the paragraph on the level), and the threat model rows in `docs/security/brigade.md` for plugin state `autonomy`, `read_autonomy`, the slider's entries, the band's Dismiss and the mode commands. CONTEXT.md's "Pane" source becomes "a level reset at a reload of the mod that could not keep it".

## S6. Claims

- **C1.** With the pane open, a press of 3, then a reload: `read_autonomy` answers the same 3 with the same press time, and the log gains no entry. A pressed 2, then a reload, answers 2, with no entry.
- **C2.** With the pane open, `/brigade turbo <goal>`, then a reload: `read_autonomy` answers the same 3, the same command time and the same goal. The same holds for `/brigade auto <goal>` and a 2.
- **C3.** A 3, then a `/clear` keeping the id, then a reload: `read_autonomy` answers 1. A 3, then a resume, answers 1. A new id reads 1.
- **C4.** A record whose time, goal or `by` fails its check, or one an older version wrote, seeded in the test, resets to 1 at a reload with a Pane entry; a seeded record that passes is put back.
- **C5.** With the pane open, after a reload that kept a 3, the level-3 note is added at the next lead turn and carries a command's goal, and the band's line shows again if it was dismissed.
- **C6.** With the pane closed at the reload, `read_autonomy` answers 1, as today; once `/brigade` opens the pane, it answers the kept level.
- **C7.** The tests of claims 10 and 11 (spec 402) that expect a reload to reset are changed to C1 and C4. The claim 11 tests of a Pane entry that cannot be written seed a record that fails its check before the reload, so they still check the warning line and the order of the Pane and Owner entries. No other test of the level changes its expectation.

C1 and C2 are the issue's "a plugin update keeps the level"; C3 is its "a clear still ends it". The build adds an end-to-end step in the running CLI and reports each result: `/brigade turbo <goal>`, then a real plugin update (a version bump of the local plugin, installed and reloaded), then read the level; `/reload-plugins`, read it again; `/clear`, read it again; and a restart of Claude Code that resumes the same id, then read it again (expect 1).

## S7. Questions for the owner

- **Q1. Keep the level at every reload?** Answered A, the owner's ask, relayed by the lead. The mod cannot tell a plugin update from a `/reload-plugins`, so both keep it. **A (recommended):** yes, both. **B:** neither; keep today's rule.
- **Q2. A resume.** Answered A, the lead's pick under level 3. **A (recommended):** a resume still ends the level, as today (S4). **B:** a resume of the same session id keeps it too.

## S8. Not in this version

- The Brigade service's leads (spec 0020: Antigravity, Codex, a browser panel's lead): a starting service still puts every level above 1 back. A Claude Code lead's level is the mod's, so a plugin update that restarts the service does not touch it.
- A log entry that says a reload kept the level.

**Rollback.** Going back to an older version is cheap: its module reads only the level from the record, ignores the other fields and resets at its reload, as today.
