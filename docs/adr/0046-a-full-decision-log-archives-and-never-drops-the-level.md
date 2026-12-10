# A full decision log archives, and never drops the level

Recorded in GRIM-374 from spec 0036, still in force.

**The need.** A decision log has caps of 500 entries and 256 KiB. When it was
full of entries the owner had not read, the lead could not log, and a lead that
cannot log acts at Manual.

**Decision.** A full log drops read, unflagged entries first. Unread and
flagged entries move to an archive of parts, each capped at 2,000 entries and
1 MiB, with no cap on the number of parts. The Decisions tab draws the log and
its archive as one session's. Owner, Pane and alarm entries never drop.

**What it costs.** The archive grows until the owner reads it.

**Alternatives.** Dropping unread entries would lose decisions the owner never
saw. Dropping to Manual on a full log let a size limit take the owner's level.
