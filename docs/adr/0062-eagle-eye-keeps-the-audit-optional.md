# Eagle-eye keeps the edge audit optional

A wrong edge can make a sound set look broken. A decision model can point
to edges worth rereading, with weaker or stronger separation depending on
the model. The audit's robustness is still an open question in the
[contract](../../skills/eagle-eye/CONTRACT.md#19-open-questions).

**Decision.** The skill checks edges itself and offers the model audit as a
separate run. It discloses the receiver, text, request count and size, and
cost before confirmation. Scores rank the argued edges for rereading. An
edge's tier continues to describe the evidence behind it.

The paid routes serve people who have one of the supported keys. An
explicit opt-in gives a person with Clef already set up a route on this
machine that charges no key. Auto-discovery would let whatever happens to
be running change the model without a choice by the person. Clef can be
unavailable, in which case the audit stops. A fallback would change the
receiver and cost of the run the person confirmed.

The skill uses the installed Pact tool to start Clef and accepts a loopback
address from it. This keeps Clef setup outside eagle-eye and trades a
self-contained audit for reuse of the existing local runtime. See the
[local route boundary](../security/edge-audit.md#the-local-route) and the
[retired proposal](https://github.com/mephistopheles4/grimoire/blob/d9b0deafd4ff9f5b5a4b44fbcb3afe94339f05ad/docs/spec/0005-eagle-eye-clef-audit.md).
