// The stop tool's envelope (issue 516; ADR 0016), as plain TypeScript with no
// engine import. Brigade removes nothing and runs no cleaner. The stop by a
// background session's job id is gone (docs/spec/0043-brigade-claude-on-acp.md, S6).

// The engine's own fields on a tool call, by name. Everything else is the
// model's input.
export const ENVELOPE = ['tool', 'tool_use_id', 'agentId', 'requestMeta', 'consent']
