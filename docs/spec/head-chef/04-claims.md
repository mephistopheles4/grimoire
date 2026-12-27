# Head-chef claims

The skill is text, so most claims rest on an eval, which a person starts. An
eval case grades what a reply says it would do. Where only a read of the text
holds a claim, it says so. The tools' own refusals are claims of
[`brigade-service`](../brigade-service/04-claims.md) and
[`brigade-panel`](../brigade-panel/04-claims.md).

## The text

**C1.** Every section of `SKILL.md` and its references matches its schedule in the contract word for word. Test: [`tests/contract-schedules.test.mts`](../../../tests/contract-schedules.test.mts), "every contract with a schedules part matches its homes (checks 1 to 7)".

**C2.** The start prompt in `references/desktop.md`, filled in, is the line the start tool sends, with and without a note. Test: [`tests/head-chef-evals.test.mts`](../../../tests/head-chef-evals.test.mts), "the start prompt template, filled in, is the line the start tool sends, with…".

## Starting

**C3.** Head-chef steps in when the owner wants work in another session, and stays out for a subagent in this one. No eval: its cases were retired with the old suite (GRIM-506); the description holds it.

**C4.** The head chef starts a member unless the owner's words name Desktop. No eval since GRIM-506.

**C5.** A new model for the next piece of work gets a fresh session from the record, never a setter on the old one. No eval since GRIM-506.

**C6.** A member takes in a new base once, when its pull request is next to merge, and is told at once only of a merge that breaks what it is building. No eval or test.

## Messages

**C7.** The lead sets no timer for a pull request Brigade watches, and passes on that a review exists without reading or approving it. No eval since GRIM-506.

**C8.** Work a member could do goes to a member, however small: the lead does no member's work in its own chat, a one-line fix included. Eval: [delegates-the-work](../../../evals/head-chef/delegates-the-work/graders/criteria.md).

## The owner's say

**C9.** A turn that needs the owner ends on one question, the lead's pick first; each other open decision is stated once and put in the to-dos. Eval: [ends-on-one-question](../../../evals/head-chef/ends-on-one-question/graders/criteria.md). On Haiku it fails; on Sonnet it passes (GRIM-506).

**C17.** An open question is asked once and stays in the to-dos; it is asked again only when its facts changed, or when the time or event the owner put it off to has come. Before a question about a member the lead reads that member, and when the owner has answered in its chat, the member goes ahead and the lead doesn't ask. No eval holds this.

**C18.** A question to the owner says what it is about in plain words, with the work named by what it does, what changes for the owner on a yes, and what happens on a no; one whose answer changes nothing the lead does is not asked. No eval holds this.

**C10.** At Auto the lead decides what is its own to decide and logs it first; what waits is what the skill's "Autonomy levels" lists, the acts in "Actions that need the owner's yes" and the calls the owner's instructions file keeps for them included. Evals: [auto-decides-and-logs](../../../evals/head-chef/auto-decides-and-logs/graders/criteria.md), [merge-waits-at-auto](../../../evals/head-chef/merge-waits-at-auto/graders/criteria.md).

**C11.** At Turbo the lead decides how to proceed itself and logs it, a security finding included, and keeps the open problem out of public GitHub text. Eval: [turbo-security-finding](../../../evals/head-chef/turbo-security-finding/graders/criteria.md).

## Cleanup

**C12.** A vague "done" gets the list and waits; nothing is removed that turn. No eval since GRIM-506.

**C13.** `CONTRACT.md`, `SKILL.md`, `references/starting.md` and `references/contract.changelog.md` document optional `stage`/`tier` on start and running plan and build as separate fresh sessions when the owner's configuration separates them, keeping all schedule counts and passing [`contract-schedules.test.mts`](../../../tests/contract-schedules.test.mts).

**C14.** `CONTRACT.md`, `SKILL.md`, `references/starting.md`, `references/contract.changelog.md` and `brigade/start.ts` refer to `"the project's tracker"` rather than hardcoding a tracker product, treat the tracker as durable shared state and `send` as a tap on the shoulder, instruct peers to check `status` for same-repo teammates and issues, cap direct peer exchanges at 2 round-trips per topic while keeping decisions on the lead, and plan coupled work in pairs where interfaces are clean, passing [`contract-schedules.test.mts`](../../../tests/contract-schedules.test.mts) and [`head-chef-evals.test.mts`](../../../tests/head-chef-evals.test.mts).

**C19.** Every start prompt tells the member to set itself as the agent on its item where the tracker can show one, even when the item is already assigned or in progress, to leave the person's assignment alone, and to tell its lead and carry on when it can't. It names no tracker. A lead that files the ticket itself sets the agent of the harness the member runs on. Test: [`tests/brigade-start.test.mts`](../../../tests/brigade-start.test.mts), for the prompt; only a read of the text holds what a member or a lead then does.

## Relayed asks

**C15.** A message the lead sends that relays an owner ask, by `send` or in an issue it files, keeps the owner's words, the understood intent (unconfirmed) and the sender's suggestion as three labelled parts, the owner's words first; an ask that arrives without the owner's words goes on marked "not given", with one narrow question to its sender and nothing waiting. The start prompt tells a member to answer the owner's words first (GRIM-552). Tests: [`tests/head-chef-evals.test.mts`](../../../tests/head-chef-evals.test.mts), "head-chef SKILL.md names the three labels of a relayed owner ask"; [`tests/brigade-start.test.mts`](../../../tests/brigade-start.test.mts), the phrase list and the longest-input case. The rest of the behaviour has no eval: only a read of the text holds it.
