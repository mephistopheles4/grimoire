// The stop tool's envelope and its fixed words (issue 516; ADR 0016), as plain
// TypeScript with no engine import. Brigade removes nothing and runs no cleaner.
// The tool stops a member through the Brigade service, by the member and not a
// job id (docs/spec/0043-brigade-claude-on-acp.md, S7.2).

// The engine's own fields on a tool call, by name. Everything else is the
// model's input.
export const ENVELOPE = ['tool', 'tool_use_id', 'agentId', 'requestMeta', 'consent']

/** A session started before Claude Code members moved to ACP (spec 0043, S8): the service never runs `claude` on it, so the owner stops it. */
export const BEFORE_ACP = 'stop: this session started before Claude Code members moved to ACP, and may still run outside the brigade'
export const BEFORE_ACP_NEXT = 'Ask the owner to stop it with claude stop, or let it ask to rejoin as itself.'
