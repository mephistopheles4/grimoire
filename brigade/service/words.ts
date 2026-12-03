// The fixed words of the Brigade service (docs/spec/0017-brigade-service.md,
// S3.9): every refusal and every reason a member failed for comes from here or
// from the mod's own lists in ../start.ts and ../send.ts. Nothing here quotes an
// input, a path or an error.

export const REFUSALS = {
  stranger: 'this connection gave the id of a member the service does not know',
  leadOnly: "only a lead may call this, never a member's connection",
  member: 'member: not the id or the name of a member',
  notYours: 'you did not start that member and did not take it over',
  message: 'message: not text, or empty',
  decision: 'decision: allow or deny',
  harness: 'harness: not one this service can start',
  input: 'input: exactly harness, name, repository, issue, model, effort, lead and folder, and optionally note',
  depth: 'members are nested as deep as the limit allows',
  full: 'as many members are live as the limit allows',
  name: 'name: a live member already has this name',
  record: 'the dispatch record could not be written',
  start: 'the harness did not start it',
  ended: 'that member has ended',
  notHeld: 'an earlier run of the service started that member, and this one cannot reach it',
  held: 'as many messages are held for that member as the limit allows',
  request: 'request: no held request has this id',
  noOption: 'the request offers no option that gives this answer once, so it stays held',
  leadConnected: "that member's lead is still connected",
  service: 'the service failed on this call, which may have run in part',
} as const

/** Why a member failed. */
export const FAILED = {
  start: 'the harness did not start it',
  send: 'a message could not be handed to it',
  stop: 'it could not be stopped cleanly',
  ended: 'its program ended by itself',
} as const

export type FailedReason = keyof typeof FAILED
