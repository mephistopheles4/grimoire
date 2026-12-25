// Fixed words and shapes that several of the lead's tools share: the refusal
// rules and their next steps, and the fields the engine adds to a call.

// A text field of a tool's input.
export const field = (max: number) => ({ type: 'string', maxLength: max })

// The engine's own fields on a tool call. Everything else is the model's
// input and goes to the shared check whole, so an unknown key is refused.
export const ENVELOPE = ['tool', 'tool_use_id', 'agentId', 'consent']

// What a call has done so far, so a failure says the right thing about the file.
export type Progress = { written: boolean }

// Refused until the mod has offered the tools to this session id since its
// last reload: one that it never offered them to has none of them (#430's C9, from the build's q1).
export const OFFER_RULE = 'offer: the Brigade mod has not offered this tool to this session since it last loaded'
export const RULES_RULE = "the owner's rules: a deny verdict, an ask rule or an organisation ceiling covers this tool"
// The next steps the mod's own tools give after a refusal (AGENTS.md, "Every refusal names its way out").
export const OFFER_NEXT = 'Ask the owner to type /brigade, which offers it, then call again.'
export const RULES_NEXT = 'Ask the owner, whose rules cover this tool, and do not call it again unasked.'
export const SUBAGENT_NEXT = 'Leave this call to the lead session, and say in your report what you needed.'
export const AGAIN_NEXT = 'Call again, and tell the owner when it fails again.'
export const NO_INPUT_NEXT = 'Call it with no input.'
export const OWNER_NEXT = 'Tell the owner.'
export const TELL_OWNER_NEXT = 'Tell the owner what was refused.'

// Whether a tool's hook answered with no refusal.
export const landed = (r: unknown) => !(typeof r === 'object' && r !== null && 'deny' in r)
