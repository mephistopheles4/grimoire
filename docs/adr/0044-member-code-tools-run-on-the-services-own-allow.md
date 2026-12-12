# Member code tools run on the service's own allow

Recorded in GRIM-374 from spec 0039, still in force.

**The need.** A member asked permission for every call of the service's code
tools, which change only its own worktree. Each such request reached the lead
and the owner, for no gain.

**Decision.** The service itself allows, once, a member's request for one of
the eight member code tools of its own Brigade server: for an Antigravity
member, and for a Claude Code member under the plugin's own adapter, where the
request says which server it is for. Under an adapter the owner names, and for
a look-alike tool, the request is held as any other.

**What it costs.** The allow rests on how each adapter names the tool, so a
change in an adapter can turn it off until the rule follows.

The eight tools also read any checkout on the machine, install the latest
language server from npm with no version pinned, and, for a Claude Code member,
run the TypeScript and plugins of any checkout Claude Code trusts, all with
nobody asked. That holds too for a member whose session loads a checkout as its
plugin. The owner accepted this: an editor reads a project's settings and
goes with them, and a guard would cost more friction than it saves.

**Alternatives.** Each harness's own allow list does not reach calls made over
the Agent Client Protocol. Holding every code tool request kept the noise.
