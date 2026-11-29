# log_decision says what it changed

Status: Draft — in force when the owner merges it. Revision 3, after the
Design round 2 lens review.

Tier: Thorough, on the sensitive route (the lead's pick, not yet the owner's):
the decision log is the owner's record of what the lead decided under the
autonomy level, which is authorization. The security pair reviews this spec and
the diff. Base: commit `c1dcf73b`. Checks run through athanor only; no new CI
job or workflow. Shipped files change, so the plugin version is bumped.

**Two builds.** Two sessions on two models build this spec, each on its own
branch and in its own draft pull request, and neither closes the item: the
owner picks one at Deploy and closes the other. The lead keeps the item's
claim; each build comments on it, signed with its own label. Each build
commits this spec at `0009`, or the next free number if `0009` is taken by
then, with its line in `docs/spec/README.md`, and bumps the plugin's minor
version from the base. If main moves before the merge, the picked build
rebases and bumps again, as `scripts/check.mjs` asks. The work is one ticket:
each build is one session, in the order S3, S4, S5, S6, S7, testing first.

**Environment.** The mod runs in the Claude Code engine on the owner's Windows
host. The tests run in athanor against the repo's stand-in engine, which does
not send every field the real engine adds to a tool call (S4 names the one that
matters).

**Stop and tell the lead** if a log the new `appendEntry` writes fails
`checkLog`, if a base test outside S7's list has to change, or if athanor
reports a sha512 mismatch in the image build.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What stands at the base](#s2-what-stands-at-the-base)
- [S3. A missing pick is not given](#s3-a-missing-pick-is-not-given)
- [S4. The notes](#s4-the-notes)
- [S5. An answer to no open wait is logged unpaired](#s5-an-answer-to-no-open-wait-is-logged-unpaired)
- [S6. The answer](#s6-the-answer)
- [S7. Text that changes with it](#s7-text-that-changes-with-it)
- [S8. Claims](#s8-claims)
- [S9. Out of scope](#s9-out-of-scope)
- [S10. Revisions](#s10-revisions)

<!-- /toc -->

## S1. Objective, driver and trade-offs

The item asks for two things: that the tool's answer name the fields it
expects, and that a lead resumed from its own hand-off can log as lead. Issue
630's work in PR 647 made `log_decision` map each call before it checks it, so
the two refusals the item reports (an unknown source, and an unused field named
`decision`) no longer happen. The source check the owner agreed to keep still
holds there: a subagent's call is refused, and a source other than `relayed`
is logged as `lead`, never as `owner`, `pane` or `alarm` (S2). Three gaps are
left, and this spec closes them:

1. **The mapping is silent.** A call the mod changes is logged and answered
   `Logged decision <id> ...` with no word of what changed. The lead never
   learns the fields the tool takes, which is what the item asked for.
2. **The mapping can write a pick the lead never sent.** A call that sends its
   pick under another name (the item's `decision`) loses that field, and
   `mapInput` then takes the first option as the pick. The owner's Decisions
   tab shows a choice the lead did not make.
3. **A relayed answer to a wait this log lacks is held with the wrong
   advice.** A lead resumed from its own hand-off writes a new log, under its
   new session id. The head-chef skill tells it to relay the owner's answer to
   an earlier session's wait with no `answers`, naming that wait's writer and
   id in its question. A lead that sends `answers` anyway, naming a missing
   id, is refused with `answers no waiting entry in this log`, followed by the
   shape tail "shorten it and log it again". Shortening does not help, so the
   step stays held and the owner's answer is never logged.

What stays as it is: a resume, a clear or a reload still ends level 3 and
leaves the lead at level 1 until the owner sets the level again (S9). The
item's level-3 complaint is met for a lead that keeps its session, as after a
compaction; a lead resumed under a new session id logs as lead at level 1.

**Driver.** `AGENTS.md` names no business driver. PR 647, which the owner
merged, set the direction for this tool: the log is a record of what the lead
decided, not a gate on how it asks, and only a field over its limit is refused.
Where that leaves a choice open, lean to what is cheaper to reverse.

**Trade-offs.**

- *Functional suitability against Interaction capability.* Refusing a call
  with no pick would keep the record true but holds the step, against PR 647's
  direction. Logging the first option keeps the lead moving but writes a false
  record. The spec logs `not given` as the pick (S3) and says so in the answer
  (S4). A lead that logs again leaves the first entry in the owner's To review
  beside the second; the second names the first's id in its question, and that
  is accepted.
- *Security against Functional suitability.* An `answers` link that names no
  open wait is dropped, not refused (S5). An entry that answers none closes no
  wait, so the to-do gate (`openWaitIds`) and the waiting card stay as they
  are. The id the lead sent is kept at the end of the entry's question (S5),
  so the owner's card names the id the lead sent, as the lead's claim like the
  rest of the entry: a lead can type the same words itself.
- *Maintainability against Interaction capability.* The notes are fixed words
  and counts, never the call's own text or field names. The lead learns what
  changed and the fields the tool takes, but not which of its own field names
  were unused; the list of fields gives it that.

**Residual from the base, for the owner.** Entry ids count from 1 in each log.
A `relayed` entry whose `answers` names an id that is an open wait in this log
pairs with that wait, whether or not the lead meant it, as at the base: a
resumed lead that sends an earlier log's id can close a wait of the same number
in its new log, and the to-do gate then treats it as answered. No mod control
stops this; the head-chef skill's rule (never `answers` for a wait you did not
write) is the only guard, and this spec repeats that rule in the tool's
description (S7) and in the unpaired answer (S6). The security page names the
residual (S7).

**A removed control, for the owner's sign-off.** The Brigade security page
names "an answer to a wait it lacks" among `log_decision`'s refusals. S5
removes that refusal. What still holds its purpose: an entry naming no open
wait is written with no `answers`, so it closes no wait, opens none and answers
none twice (`openWaitIds`, `checkLog` unchanged). What is given up: a relayed
answer to a missing or already answered wait, which the base refused, is now
written as a card of its own. That includes a second answer to a wait already
answered, the shape a conflicting or forged relay takes: at the base it held
the step; now it is logged, the lead is told the log keeps the earlier entry
as that wait's answer and to tell the owner before it acts if the two differ
(S6), and the lead goes on. Until the owner accepts this in words, the spec
stays a draft and the pull request stays unmerged.

## S2. What stands at the base

At `c1dcf73b`, `logDecision` (`brigade/register.tsx`) runs, in order: the
subagent refusal; the offer refusal; the engine-fields filter (`ENVELOPE`,
`register.tsx`) and the rules refusal; `mapInput(input)`, which logs any source
but `relayed` as `lead`; `checkInput(mapped)`, which refuses only a field over
its limit or more than six options, with `SHAPE_TAIL`; then, in the log's queue,
`checkAsk(mapped, level)` and `appendToLog`. `appendToLog` calls `appendEntry`
(`brigade/decisions.ts`), whose errors other than the full log come back as
`held` and are answered with `SHAPE_TAIL`: `answers no waiting entry in this
log`, `answers a waiting entry already answered`, the clock error, `the
decision log has no id left`, and `appendEntry`'s own `checkInput` errors.

Nothing in this spec changes the refusals before `mapInput`, `checkInput`'s
two refusals, `checkAsk`, `LOG_SCHEMA`, the stamped fields, the log's file
format, `checkLog`, `openWaitIds`, the caps or the drop rule.

## S3. A missing pick is not given

In `mapInput`, for an entry that does not wait, a pick that is missing or
empty after cleaning becomes `not given` (the existing `NOT_GIVEN`), not the
first option. It then joins the options as any pick outside them does today,
so a call with six options and no pick is refused for more than six options,
as a call with six options and a pick outside them is at the base.

Everything else `mapInput` does is unchanged.

## S4. The notes

`mapInput(v, notes?)` gains an optional second argument, a list it appends
notes to; with none, it behaves as S3 says and returns the same value. The
notes come from `MAP_NOTES`, exported from `brigade/decisions.ts`: an object
whose `unused` and `given` members are functions of a count or a list of fixed
field names, and whose other members are fixed strings. Each note is appended
at most once per call, in this order:

| Note | Appended when | Text |
| --- | --- | --- |
| `unused` | an own key of the call is not taken into the entry: a name not in `KNOWN_KEYS` once trimmed and lower-cased (the stamped `id`, `at` and `level` included), or a second spelling of a known key that lost. `mapInput` never counts an own key equal, as sent and before any trimming or case folding, to a member of the list `brigade/stop.ts` exports as `ENVELOPE` (`tool`, `tool_use_id`, `agentId`, `requestMeta`, `consent`), which `decisions.ts` imports | `<n> of the call's fields are not ones this tool uses and were left out`, `<n>` the count; for one, `1 of the call's fields is not one this tool uses and was left out` |
| `source` | the entry's source is `lead`, and the sent source, cleaned and case-folded, is not `lead` (missing, another word, or `relayed` on a waiting entry) | `source was taken as lead` |
| `waiting` | `waiting` is an own key, `mapInput` read it as false, its value is neither `null` nor `undefined`, and `folded(String(value).trim())` is none of `false`, `no`, `0` and the empty string | `waiting was read as false` |
| `given` | any of `work`, `question`, `why` and `undo` became `not given`, or a waiting entry's options became `["not given"]` | `not given: <names>`, the names of those fields in the order `work`, `question`, `options`, `why`, `undo`, joined by `, ` |
| `pick` | the entry does not wait and its pick became `not given` by S3 | `pick was missing, so the entry's pick is not given` |
| `joined` | the entry does not wait and its pick was not among the cleaned options, so it joined them | `the pick was added to the options` |
| `cleared` | the entry waits and the sent pick, cleaned, was not empty | `a waiting entry's pick was cleared` |
| `merged` | an item of the sent options list was left out for being empty after cleaning, not text, or a repeat once case is folded | `empty or repeated options were left out` |
| `cleaned` | a text value the entry keeps (`work`, `question`, `why`, `undo`, `revisit`, `pick`, `flag` or an option) differs, after `plain`, from the sent string trimmed, or a flag's line breaks became spaces | `control or hidden characters were taken out, or a flag's line breaks made spaces` |
| `answers` | `answers` was sent, not empty after cleaning, and the entry's `answers` is empty | `answers was left out: only a relayed entry that does not wait answers one, by an entry id` |
| `flag` | `flag` was sent, not empty after cleaning, and the entry holds no flag | `flag was left out: only a lead entry that does not wait carries one` |

No note holds a value, a key or any other text from the call; `<n>` is a
whole number and `<names>` are the fixed field names. A call `mapInput` takes
as it is, with every key known or the engine's and every value already clean,
gets no note. Converting a number or boolean to text, reading `waiting` as true
from `"yes"` or `1`, and taking a known key in another case where no lower-case
copy was sent are not notes.

## S5. An answer to no open wait is logged unpaired

In `appendEntry`, an entry whose `answers` names no entry of the log that is
waiting and that no other entry answers (a missing id, an entry that does not
wait, a wait dropped by the caps, or a wait already answered) is written with
`answers` empty, and its `question` gains, at its end, the fixed text
` [named entry <id>, which is no open wait in this log]`, `<id>` the sent id
(an entry id, so digits only). When the question with that text would pass
1,000 characters, counted by code point as `checkLog` counts them
(`[...v].length`), the text is left off. Its other fields are unchanged, and it
counts toward the caps like any entry. The log it writes still passes
`checkLog`.

`appendEntry`'s value gains `unpaired` for such an entry: `'answered'` when the
id names a waiting entry another entry already answers, else `'none'`; and
`suffixed: false` when the text was left off. `appendToLog`'s `Appended` entry
branch carries both to `logDecision`:
`{ entry: DecisionEntry; unpaired?: 'none' | 'answered'; suffixed?: false }`.

Of `appendEntry`'s errors, the full log (`FULL`) is answered as at the base.
Every other error that reaches `appendToLog` (the clock error, `the decision
log has no id left`, and `appendEntry`'s own `checkInput` or `checkFixed`
errors, which a call already checked cannot reach) becomes `refused`, which
`logDecision` answers with `refuseLog`, ending "act at level 1": the lead cannot
fix it, so the `SHAPE_TAIL` advice does not fit. `appendToLog`'s `held` branch
goes.

## S6. The answer

The answer keeps the base answer whole (`Logged decision <id> at <time>, at
level <level words>.`, with what `levelWords` adds at level 3) and may gain up
to three more parts:

`<base>[ <unpaired>][ <changed> <fields>]`

| Part | When | Text |
| --- | --- | --- |
| `<unpaired>` | `unpaired` is `'none'` | `It answers no open waiting entry in this session's log, so it was logged unpaired: it answers none and shows as a card of its own.` |
| | `unpaired` is `'answered'` | `The wait it names was already answered, so it was logged unpaired: it answers none, shows as a card of its own, and the log keeps the earlier entry as that wait's answer. If the two answers differ, tell the owner before you act.` |
| | then, when `suffixed` is not `false` | ` Its question ends with the id you sent.` |
| | or, when `suffixed` is `false` | ` Its question was too long to hold the id you sent; name it in a new entry's question.` |
| | then, always | ` Ids count from 1 in each log: an answer to a wait in another session's log, your own earlier session's included, takes no answers, and names that wait's writer and id in its question.` |
| `<changed>` | `mapInput` gave at least one note | `The mod changed the call: <notes>. If the entry does not say what you decided, log it again before you act, naming this entry's id in its question.` with the notes in S4's order, joined by `; ` |
| `<fields>` | with `<changed>` | `This tool takes ` then the names in `KNOWN_KEYS` order, joined by `, ` with `and` before the last, then `.`, built from `KNOWN_KEYS` and not typed out |

The answer is built by one exported pure function in `brigade/decisions.ts`,
`logAnswer(base: string, notes: readonly string[], appended: { unpaired?:
'none' | 'answered'; suffixed?: false }): string`, and `logDecision` returns
what it gives. A call with no note and a paired or empty `answers` gets the
answer of the base, word for word. Every refusal's words are unchanged, except
that the errors S5 names now end as `refuseLog` does.

## S7. Text that changes with it

- `LOG_DESCRIPTION` in `brigade/register.tsx`: after "A field over its limit,
  or more than 6 options, is refused in fixed words, and the step stays held.",
  add: "A call the mod has to change is still logged, and the answer says what
  changed and the fields this tool takes; a missing pick is logged as not
  given. `answers` names only a waiting entry this session logged: ids count
  from 1 in each log, so relay an answer to an earlier session's wait with no
  `answers`, naming that wait's writer and id in its question. An `answers`
  that names no open waiting entry here is logged unpaired, and the answer
  says so."
- `docs/security/brigade.md`, the `tool.call` for `log_decision` row: drop
  "and an answer to a wait it lacks" from what it refuses, marked as a removed
  control and a candidate for the owner's merge decision (S1), a second answer
  to an answered wait included; add that a relayed entry naming no open wait is
  logged with no `answers` and the sent id at its question's end, closes no
  wait, and is answered in fixed words; that the bracket is the lead's claim
  like the rest of the entry, since a lead can write the same words (accepted
  class "A forged or misled session can speak for the lead"); that no lead tool
  reads an entry's text back, so the lead learns of the bracket and the `not
  given` pick only from the tool's answer; that the answer, its notes and the
  unpaired sentence included, reaches the lead's transcript under the open
  lead-transcript flow, which this change does not accept, and carries no
  input; and, as a residual from the base, that an `answers` naming an open
  wait of the same number pairs with it (S1).
- `docs/brigade-pane.md`: one sentence where it describes `log_decision`, that
  the tool logs a call it had to change and tells the lead what changed, and
  that a relayed answer naming no open wait shows as a card of its own, with
  the id the lead sent in brackets at its question's end.
- `.claude-plugin/plugin.json`: bump `version` (see the header on two builds).
- `docs/spec/README.md`: this spec's line, at the top of "All specs".
- Tests in `tests/brigade-decisions.test.mjs`: in the 630 block,
  `mapped({ pick: '' }).value.pick` becomes `not given`, and
  `mapped({ options: 'Solo', pick: undefined }).value.options` becomes
  `['Solo', 'not given']`; the `appendEntry` `answers` refusals in the test
  named `claim 10: answers names a waiting entry ...` become unpaired writes.
  `checkLog`'s own `answers` checks do not change.
- Tests in `brigade/set-roster.test.ts`: the tool's answers, and its copy of
  `LOG_DESCRIPTION`.

The head-chef `SKILL.md` and its contract do not change: their "Log, then act"
and "Waiting entries" rules already say to log the answer to a wait the lead
did not write without `answers`, and the tool's description and answer now say
it too.

**Rollback.** A revert commit with a new plugin version bump restores the
base's behaviour. A log written under this change holds only fields and values
the base also accepts, so the base reads it.

## S8. Claims

1. A call with every field known and clean, a pick among its options and a
   paired or empty `answers`, sent through the tool with the engine's
   `requestMeta` and `tool_use_id` beside it, is logged and answered exactly as
   at the base.
2. A call with no pick that does not wait logs pick `not given`, with `not
   given` among its options, and the answer holds the `pick` and `joined`
   notes; it never takes the first option.
3. A call that sends `decision: 'merge'`, `id: '7'`, `source: 'owner'` and no
   pick, beside otherwise clean fields, logs source `lead` and pick `not
   given`, and its answer equals `logAnswer` of the base answer and the notes
   `unused` (2), `source`, `pick` and `joined`, built from `MAP_NOTES` and
   `KNOWN_KEYS`.
4. Each S4 note is appended for its own case alone, once, in S4's order. A test
   drives each case alone, then two calls that together give all eleven: one
   that waits (`unused`, `source`, `given`, `cleared`, `merged`, `cleaned`,
   `answers`, `flag`) and one that does not (`unused`, `waiting`, `pick`,
   `joined`), each with its notes in S4's order.
5. No answer holds any text from the call: the two calls of claim 4, with a
   marker string in every field, in an unused key's name and in its value,
   sent through the tool, give answers in which the marker never appears; and
   `logAnswer` with every note and each `unpaired` and `suffixed` case gives
   only `MAP_NOTES`, `KNOWN_KEYS` and S6 text.
6. A relayed entry whose `answers` names a missing id, an entry that does not
   wait, or a wait already answered is written with `answers` empty and S5's
   text at its question's end, the log passes `checkLog`, `openWaitIds` is the
   same before and after, and the answer holds the matching `<unpaired>`
   (`'answered'` only for the wait already answered). A question one code
   point short of the room for the text, ending in an astral character, gets
   no text, a log that passes `checkLog`, and the left-off clause.
7. A relayed entry that answers an open wait in the log is paired as at the
   base, and its answer holds no `<unpaired>`.
8. The clock and no-id errors are answered with `refuseLog`'s words; no
   `log_decision` answer ends with `SHAPE_TAIL` but `checkInput`'s two
   refusals.
9. `mapInput(v)` with no second argument returns the same value as
   `mapInput(v, [])`.
10. A lead's log holds an open wait `1`; the engine then answers a new session
    id, as after a resume (the stand-in engine's clear in
    `brigade/set-roster.test.ts`), and the tool is offered again. A call with
    `source: 'lead'`, and one with no source, is logged as `lead` in the new
    log, the first with the base answer; a relayed entry with no `answers` is
    logged as a card of its own, with the base answer; one with `answers: '1'`
    is logged unpaired, with `<unpaired>`; the old log is unchanged.
11. `LOG_DESCRIPTION`, `docs/security/brigade.md` and `docs/brigade-pane.md`
    say what S7 says, and `<fields>` lists exactly `KNOWN_KEYS`.
12. `athanor run check` and `athanor run plugin-test` pass.

Claims 1 to 9 are tested in `tests/brigade-decisions.test.mjs` on the pure
rules (`mapInput`, `appendEntry`, `logAnswer`) and, for 1, 3, 5, 6 and 8, also
in `brigade/set-roster.test.ts` through the tool; 10 through the tool; 11 on
the text.

**A note for after release, not a claim.** On the owner's host, the lead
records on the item, with no field's text: whether its first plain
`log_decision` call after release was answered with no "The mod changed the
call" sentence; and, the first time a lead resumed under a new session id
relays the owner's answer to an earlier wait, the names it sent that are in
`KNOWN_KEYS` and the count of the rest, whether `answers` was set, and the
tool's answer, which is fixed words.

## S9. Out of scope

- A resume, a clear or a reload ending level 3. It is the autonomy level's own
  control (`read_autonomy`'s description); carrying a 3 across sessions would
  weaken it and needs the owner's words.
- Answering a wait in another session's log, or drawing it on this lead's
  Decisions tab: ADR 0017, and `AGENTS.md` asks for the owner's own words.
- Telling a deliberate `answers` from one that collides with an open wait of
  the same number: the mod cannot know what the lead meant (S1's residual).
- Aliases for unused field names, such as reading `decision` as `pick`: a guess
  at the lead's meaning that a wrong guess makes a false record.
- `LOG_SCHEMA`: PR 647 left it as it is, and this spec does too.
- The offer refusal after a resume while the pane is closed: the owner's
  `/brigade` offers the tool, as today.
- A pane marker for unpaired entries: an accepted-risk candidate (Hardening
  limit 0); the question's fixed text carries the sent id instead.

## S10. Revisions

- **Revision 3,** after Design round 2 (final): `logAnswer` builds the answer
  and is tested on the pure rules and through the tool; claim 10 also logs a
  lead entry after the id change; the after-release note records no field's
  text, and also checks the main path on the real engine; the unpaired answer
  has a variant for a wait already answered and one for a left-off id, and the
  "another session's log, your own earlier session's included" wording; the
  bracket is the lead's claim; the lead reads no entry text back; the
  code-point count; the comparison for the `waiting` note and the as-sent
  match for the engine's fields; "keeps the base answer whole"; claim 3's exact
  answer; one ticket; the two-builds wording. After the security pair's further
  read: the already-answered variant states what the log keeps and asks the
  lead to tell the owner when two answers differ; the after-release note names
  only known field names and a count of the rest.
- **Revision 2,** after Design round 1 (spec pair and security pair): the
  engine's fields are never counted as unused; claims 4 and 5 use two calls;
  the after-merge hand check became claim 10, a tool test, with a note for
  after release; the skill's "no `answers` for a wait you did not write" rule
  is in the description and the unpaired answer; the id collision is named as
  a residual from the base; the removed refusal is marked for the owner's
  sign-off; an unpaired entry keeps the sent id in its question; a new
  `waiting` note; the `unpaired` route and every other error's route are named;
  `<fields>` is built from `KNOWN_KEYS`; two builds, the environment, stop
  conditions, a second test line and the rollback's bump are stated.
- **Revision 1,** the first draft.
