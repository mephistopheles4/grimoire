# The service restarts on the owner's word

Recorded in GRIM-374 from spec 0017, still in force.

**The need.** A plugin update brings a newer shim while members still run on
the older service. A restart ends every live member and drops what they wrote
that nobody has read.

**Decision.** A newer shim's restart waits until no member is live, and the
older service goes on serving older shims meanwhile. A lead can restart sooner
with `restart`, which first says what a restart now would end and acts only
with `confirm`, given on the owner's own words after they have seen that. A
member cannot restart the service.

**What it costs.** A fix in a new version can wait behind a long-running
member.

**Alternatives.** An automatic restart would end members without anyone
deciding. Never restarting would leave a lead on an old service until every
member ends.
