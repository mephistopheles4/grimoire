# One service per account, and one per test copy

Recorded in GRIM-374 from spec 0017, still in force.

**The need.** Every chat on every harness should see the same members and the
same language servers. A developer also needs to try a new version while their
sessions use the installed one.

**Decision.** Each harness starts a shim, and the shims of every installed copy
share one service per account, with its data folder at
`.grimoire/brigade-service/` in the home folder. A copy with a `.git` at its
root, outside the apps' plugin folders, is a test copy and gets its own service
and data folder. The pipe is named for the account and the data folder, and the
service does not authenticate callers on it.

**What it costs.** Any process of the account can reach the service. That is
inside the threat model's boundary.

**Alternatives.** A service per session would lose members across sessions and
start language servers many times. One service for test copies too would let a
test version steer real members.
