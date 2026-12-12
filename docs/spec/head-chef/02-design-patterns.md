# Head-chef design patterns

## The contract holds the text

Each section of `SKILL.md` and its references is a schedule in the contract,
word for word. A change is agreed there first and then copied out. The
[contract skill](../contract/02-design-patterns.md) explains the form.
[Schedules decision](../../adr/0071-contract-schedules-keep-agreed-text.md)

## The record is on the issue

A member is started with its issue, its repository and its lead's Brigade id,
and finds the rest in the record. So a fresh session can take over from any
other, and the start prompt carries no decision that the record lacks. One
short note may add a fact the member needs at once.

## A refusal names the next step, and the rule stands without it

The mod and the service refuse a send or a start in fixed words with a next
step. They can judge only what they see, and pass a case they are unsure of,
so that a missing file never blocks a warm member. The skill says what the
lead does when nothing refuses.
[Cold members](../../adr/0053-a-cold-member-gets-a-fresh-session.md)

## Order only where work meets

Before a start, and again when it sends a member on from planning, the lead
compares what the member will change with the other members' unmerged work. It
holds the changes when both rewrite the same part of a file, or one needs the
other's result. A member keeps its base while it works and takes the new one
in once, when its pull request is next to merge.
[Meeting work](../../adr/0054-members-run-in-order-only-where-their-work-meets.md)

## Told, not polling

Messages, quiet members and pull requests come to the lead as notes. It sets a
timer only for a member that waits on something nothing else watches, and when
the mod's reads are stopped.
[No idle rule](../../adr/0019-the-brigade-mod-holds-no-idle-rule.md)

## Log, then act

A decision is logged before the lead acts on it or sends it. When the log
refuses, the lead falls back to asking the owner. A question for the owner is a
waiting entry with a to-do, and only the step that needs it waits.

## Remove through the owner's cleaner

Cleanup stops or archives the sessions the owner named. Head-chef removes no
folder or branch itself: it runs the cleaner the owner's own instructions
name, and with none it says what stays.
[Cleanup decision](../../adr/0016-cleanup-is-the-owners-yes-in-chat.md)
