// The stop tool's envelope and its fixed words (issue 516; ADR 0016), as plain
// TypeScript with no engine import. Brigade removes nothing and runs no cleaner.
// The tool stops a member through the Brigade service, by the member and not a
// job id (docs/spec/0043-brigade-claude-on-acp.md, S7.2).

// The engine's own fields on a tool call, by name. Everything else is the
// model's input.
export const ENVELOPE = ['tool', 'tool_use_id', 'agentId', 'requestMeta', 'consent']

/** What a member started before Claude Code members moved to ACP (spec 0043, S8.1) can do: the service's stop runs `claude stop` on it, by the job id it kept. */
export const BEFORE_ACP_NEXT = "Stop it with the Brigade service's stop, which ends it as claude stop does, or let it ask to rejoin as itself."
