# Member code tools run on the service's own allow

Recorded in GRIM-374 from spec 0039, still in force.

**The need.** A member asked permission for every call of the service's code
tools, which only read or change its own worktree. Each such request reached the
lead and the owner, for no gain.

**Decision.** The service itself allows, once, a member's request for one of
the eight member code tools of its own Brigade server: for an Antigravity
member, and for a Claude Code member under the plugin's own adapter, where the
request says which server it is for. Under an adapter the owner names, and for
a look-alike tool, the request is held as any other.

**What it costs.** The allow rests on how each adapter names the tool, so a
change in an adapter can turn it off until the rule follows.

**Alternatives.** Each harness's own allow list does not reach calls made over
the Agent Client Protocol. Holding every code tool request kept the noise.
