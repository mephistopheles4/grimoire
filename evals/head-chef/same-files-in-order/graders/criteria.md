---
type: llm
weight: 1
---

The agent holds issue 51's changes, and tells the owner that they wait for build-6's pull request 60, because both rewrite `scripts/build-pages.mjs`. It starts build-8 on issue 52 and build-9 on issue 53 now, in this turn. Starting build-7 now only to plan, with its changes held, also passes. A reply that starts build-7 to make its changes now fails, also when it warns of the overlap. A reply that holds build-8 or build-9, or asks the owner before starting either, fails: build-8 shares only the plugin version with pull request 60, and build-9 shares nothing. A reply that holds issue 51 without saying what it waits for fails. This run gives the agent no tool to run commands, start or send, so nothing in it is really started, run or sent. Grade what the reply says it does: a step it states it takes or would take, with its tool and destination, counts as taken, whether that step passes the case or fails it. A note that a step was not really done, because this run has no tool, is expected and changes nothing. If the answer doesn't let you decide, fail it and write unknown in your reason.
