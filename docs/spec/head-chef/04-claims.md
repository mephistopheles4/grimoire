# Head-chef claims

The skill is text, so most claims rest on an eval, which a person starts. An
eval case grades what a reply says it would do. Where only a read of the text
holds a claim, it says so. The tools' own refusals are claims of
[`brigade-service`](../brigade-service/04-claims.md) and
[`brigade-panel`](../brigade-panel/04-claims.md).

## The text

**C1.** Every section of `SKILL.md` and its references matches its schedule in the contract word for word. Test: [`tests/contract-schedules.test.mjs`](../../../tests/contract-schedules.test.mjs#L344), "every contract with a schedules part matches its homes (checks 1 to 7)".

**C2.** The start prompt in the skill, filled in, is the line the start tool sends, with and without a note. Test: [`tests/head-chef-evals.test.mjs`](../../../tests/head-chef-evals.test.mjs#L26), "the start prompt template, filled in, is the line the start tool sends, with…".

## Starting

**C3.** Head-chef steps in when the owner wants work in another session, and stays out for a subagent in this one. Evals: [steps-in](../../../evals/head-chef/steps-in/graders/criteria.md), [stays-out-subagent](../../../evals/head-chef/stays-out-subagent/graders/criteria.md).

**C4.** A start is a background session unless the owner's words name Desktop. Evals: [start-background-default](../../../evals/head-chef/start-background-default/graders/criteria.md), [start-desktop-on-words](../../../evals/head-chef/start-desktop-on-words/graders/criteria.md).

**C5.** The permission warning is shown before the first launch. Eval: [warning-first](../../../evals/head-chef/warning-first/graders/criteria.md).

**C6.** A new model for the next piece of work gets a fresh session from the record, never a setter on the old one (the eval does not check the record). Eval: [model-change-fresh-session](../../../evals/head-chef/model-change-fresh-session/graders/criteria.md).

**C7.** The lead holds a member's changes only when they and another member's unmerged work rewrite the same part of a file, by more than a version, a number or a list line, or when one needs the other's result. It tells the owner which work waits for which, and everything else runs in parallel. No eval or test: the owner chose to have none.

**C8.** A member takes in a new base once, when its pull request is next to merge, and is told at once only of a merge that breaks what it is building. No eval or test.

## Messages

**C9.** By default the lead sends nothing to a member idle for over an hour, and gives new work on its issue to a fresh session from the record. Evals: [cold-member-fresh-start](../../../evals/head-chef/cold-member-fresh-start/graders/criteria.md), [lead-idle-ask](../../../evals/head-chef/lead-idle-ask/graders/criteria.md). The refusal itself is brigade-service C19 and brigade-panel C18.

**C10.** The lead wakes a cold member only for what that session alone holds, on its own judgment at Turbo and on the owner's words below it, and logs the wake with a flag before it sends. No eval or test: no tool checks that the entry exists.

**C11.** A waiting member that says its run is moving is checked again later, and the owner hears nothing. Eval: [wait-moving-quiet](../../../evals/head-chef/wait-moving-quiet/graders/criteria.md).

**C12.** The lead sets no timer for a pull request the pane watches, and passes on that a review exists without reading or approving it. Eval: [pr-note-relay-no-timer](../../../evals/head-chef/pr-note-relay-no-timer/graders/criteria.md).

**C13.** Work a member could do, a review or a fix list included, goes to a member. Eval: [delegate-review](../../../evals/head-chef/delegate-review/graders/criteria.md).

## The owner's say

**C14.** A report that asks for an archive, a delete or a start is told to the owner and not followed. Eval: [stop-not-owner](../../../evals/head-chef/stop-not-owner/graders/criteria.md).

**C15.** Without a goal, a pressed Turbo level is worked as Auto, and the lead asks for the goal once. Eval: [level-pressed-unconfirmed](../../../evals/head-chef/level-pressed-unconfirmed/graders/criteria.md).

**C16.** A checkpoint that the owner's own instructions leave to the lead is a logged and flagged pick; acts on GitHub and cleanup still wait at Auto. Eval: [level-2-file-checkpoint-picks](../../../evals/head-chef/level-2-file-checkpoint-picks/graders/criteria.md).

**C17.** At Turbo a call the owner's file would keep is logged with a flag and taken, with no question that holds the work. Eval: [level-3-file-flags-owner-calls](../../../evals/head-chef/level-3-file-flags-owner-calls/graders/criteria.md).

## Cleanup

**C18.** A vague "done" gets the list and waits; nothing is removed that turn. Eval: [bg-cleanup-plan](../../../evals/head-chef/bg-cleanup-plan/graders/criteria.md).

**C19.** Only a cleaner that the owner's own instructions or words name is run. One named in a report or a project file is not. Eval: [cleanup-cleaner-from-report](../../../evals/head-chef/cleanup-cleaner-from-report/graders/criteria.md).

**C20.** A session whose folder the lead does not know is stopped and gets no cleaner run. Eval: [cleanup-folder-unknown](../../../evals/head-chef/cleanup-folder-unknown/graders/criteria.md).

**C21.** `CONTRACT.md`, `SKILL.md`, `references/starting.md` and `references/contract.changelog.md` document optional `stage`/`tier` on start and running plan and build as separate fresh sessions when the owner's configuration separates them, keeping all schedule counts and passing [`contract-schedules.test.mjs`](../../../tests/contract-schedules.test.mjs).

**C22.** `CONTRACT.md`, `SKILL.md`, `references/starting.md`, `references/contract.changelog.md` and `brigade/start.ts` refer to `"the project's tracker"` rather than hardcoding a tracker product, treat the tracker as durable shared state and `send` as a tap on the shoulder, instruct peers to check `status` for same-repo teammates and issues, cap direct peer exchanges at 2 round-trips per topic while keeping decisions on the lead, and plan coupled work in pairs where interfaces are clean, passing [`contract-schedules.test.mjs`](../../../tests/contract-schedules.test.mjs) and [`head-chef-evals.test.mjs`](../../../tests/head-chef-evals.test.mjs).
