# 0048: The pane's key survives a restart of the Brigade service

A draft, revision 2, on the sensitive route. Its approval is the owner's.
Revision 2 takes in the first round of the spec pair and the security pair; each
finding and what was done with it is on GRIM-309. S9 holds two points for the
owner.

Request: GRIM-309. The lead's words: "the Brigade pane keeps its Allow button
after a service restart, and the pane loads the newest plugin version after an
update." Only the first half is designed here. The second waits on the owner's
words (S13).

It changes [spec 0033](0033-brigade-permission-policy.md) S5.2, the paragraph
"The pane's key", and the line of S8.1 that says a connection gets the key once,
as its mod loads. Nothing else in spec 0033 changes.

<!-- toc -->

- [S1. What is wrong](#s1-what-is-wrong)
- [S2. The rule](#s2-the-rule)
- [S3. The renewal](#s3-the-renewal)
- [S4. A contested connection renews nothing](#s4-a-contested-connection-renews-nothing)
- [S5. The shim](#s5-the-shim)
- [S6. The mod](#s6-the-mod)
- [S7. What stays as it is](#s7-what-stays-as-it-is)
- [S8. Rejected designs](#s8-rejected-designs)
- [S9. Security notes](#s9-security-notes)
- [S10. Trade-offs](#s10-trade-offs)
- [S11. Claims](#s11-claims)
- [S12. Verification, rollback and stop](#s12-verification-rollback-and-stop)
- [S13. Open questions](#s13-open-questions)

<!-- /toc -->

## S1. What is wrong

A Claude Code lead's pane signs the owner's presses with the pane's key (spec
0033, S5.2). The service gives that key once per connection, on the
connection's first ask. The mod asks before the session takes a prompt, so no
model can ask first.

When the service restarts, as it does after a plugin update (GRIM-222), the
lead's shim reconnects with `again: true` in its hello, at the next message
Claude Code sends it. The mod's own three-second poll is one such message. On
that connection the service gives no key, because the mod's ask no longer comes
first: the model has had turns since the session started. The pane then says
Allow is off until the session starts again. The owner has to restart the lead
session to allow a member's request, and that also ends the lead's context.

## S2. The rule

A reconnected connection gets a key only through a proof that the mod which
held the key before is asking. The proof is an HMAC under a renewal secret held
by two parties only: the mod and the lead's shim. Neither passes it to a model
or writes it anywhere. It never travels as a tool call's argument. A connection
where anyone but the mod may have the secret renews nothing (S4).

## S3. The renewal

1. **The secret.** When the service gives a connection its first key (spec
   0033, S5.2, unchanged), it makes a renewal secret: 32 random bytes, as 64
   lower-case hex characters. It first writes the shim a control line on the
   same connection, `{ brigade: 'renew', secret }`, and only then the key's
   answer, `{ key, renew: secret }`. That answer goes to the mod's own call and
   reaches no model. It writes the control line only to a shim whose hello said
   `renews: 1` (S5.1). To any other shim it gives no secret, and the answer is
   `{ key }` as today.
2. **On a reconnect.** A shim that holds a secret puts it in its hello:
   `again: true, renews: 1, renew: <secret>`. The hello goes over the local
   pipe, not through Claude Code. The service keeps it on the caller as
   `renewSecret` only when it is 64 lower-case hex characters, and treats
   anything else as absent. `mayKeyPane` stays false on a reconnect, as today.
3. **The nonce.** While a connection has a `renewSecret`, no key and no
   renewal tried, the waiting list's answer carries `renewNonce`: 16 random
   bytes, hex, fresh at each list and good only until the next one. A nonce is
   no secret.
4. **The ask.** The mod asks `{ key: true, renew: { nonce, mac } }`, where `mac`
   is the HMAC-SHA-256 under the secret's bytes of `renew\n<nonce>`. No press
   or view message starts with `renew`, so none can stand in for it. The
   service marks the renewal as tried before it checks anything, then gives a
   key only when all of these hold:
   - the connection has a `renewSecret`, no key, and is not contested (S4);
   - `nonce` is the last `renewNonce` it listed on this connection;
   - `mac` is 64 hex characters and equals its own HMAC, compared in constant
     time.
   Then it makes a new key and a new secret, writes the shim the new secret
   (S3.1), and then answers `{ key, renew: <new secret> }`.
5. **One try.** The first renewal ask on a connection uses the try, whether it
   holds or not. A renewal ask that fails, or comes after the try, is refused
   with a new refusal, `PANE_KEY_REFUSALS.renew`, whose `NEXT:` line says to
   start the session again for Allow. Its words are fixed and never echo what
   was sent. A plain `{ key: true }` on a reconnected connection is refused with
   `given`, as today.
6. **Each secret counts once.** A secret that renewed a key is replaced in the
   shim before the answer is written, so the shim never sends it again. The
   service keeps no list of spent secrets: the claim rests on the shim (S11.3).
7. **Lifetime.** The secret lives in the mod's module memory and in the shim's
   process memory. A reload of the mod loses it in the mod. The end of the
   session's shim loses it in the shim. A restart of the service between the
   new secret's control line and its answer leaves the shim and the mod with
   different secrets. In each case the pane is as it is today: Allow is off
   until the session starts again.

## S4. A contested connection renews nothing

A key goes to the first ask on a connection, whoever sends it. When a model
asks before the mod (spec 0033, S11.9, open), the model's answer holds the
renewal secret too. Without this section, the model could renew that key after
every restart.

1. **A second key ask contests a connection.** When `{ key: true }`, renewal or
   not, comes to a connection that has already given a key, the service marks
   it contested. It writes the shim `{ brigade: 'renew', secret: null }`, and
   the shim forgets its secret. A contested connection lists no `renewNonce`
   and renews nothing.
2. **The mod always asks.** It asks as it loads, and again at each poll until
   an ask reaches the service. So when a model has asked first, the mod's ask
   comes second, the connection is contested, and the key the model holds ends
   at the next restart, as it does today.
3. **The cost.** A model that asks second on a connection whose key is the
   mod's also contests it. The mod keeps its key for this connection, but after
   the next restart it has no Allow, as today. That is a denial of service no
   worse than the base.

## S5. The shim

1. **Its hello says it takes a secret:** `renews: 1`, a number, as `paneKey`
   is. A service writes `renew` control lines only to a shim that said so, since
   an older shim would pass an unknown line on to Claude Code.
2. **The `renew` line.** The shim handles it before any line is passed on, at
   every point of a connection's life, settled or not, and never writes it to
   Claude Code. A `secret` of 64 lower-case hex characters replaces the one it
   holds. `null` clears it. Anything else is dropped and changes nothing.
3. **On a reconnect** it sends `renew: <secret>` with `again: true`. With no
   secret it sends no `renew`.

## S6. The mod

1. It keeps the secret from the key's answer beside the key, in module memory
   only, and never sends it.
2. **When it renews.** Whenever it would ask for a key again (`keyGone` today,
   from the poll, a Show input or a press), it first reads the waiting list. When
   the list offers a `renewNonce` and the mod holds a secret, it sends the
   renewal ask (S3.4). Otherwise it sends today's plain ask.
3. **When it forgets.** It forgets the old secret once a renewal ask reaches
   the service, whatever the answer, and keeps the new one when a key comes
   back. An ask that does not reach the service (`askPane` gives nothing)
   keeps the secret for the next poll.
4. When the renewal is refused, the pane says Allow is off and why, with the
   words it uses today for a lost key. Those words are the pane's, not a tool's
   refusal.

## S7. What stays as it is

- A first connection gets its key as today, on its first ask, and the mod asks
  before the session takes a prompt.
- A press carries no key, only the HMAC of spec 0033, S5.2. Keys and nonces
  live in memory for as long as the connection lasts.
- An older shim, which says no `renews`, gets no secret and no key on a
  reconnect, as today. A new shim with an older service gets no `renew` line
  and so sends no `renew`: the older service ignores `renews`, and the pane is
  as it is today. A new mod with an older shim gets no secret in the key's
  answer and renews nothing.
- A restart still drops every pass (spec 0033, S5.3) and ends the old service's
  members with their held requests (spec 0033, S3, item 6). Allow after a
  restart is for the members the lead starts or takes back on the new service.

## S8. Rejected designs

1. **The old service hands its keys to the new one.** The old service ends
   before the new one starts, so the keys would have to be written to disk. A
   live key on disk can be read by any process of the owner's, a lead's model
   with a shell among them, and S2's rule would then mean nothing.
2. **The secret's digest in a file in the service's data folder.** This was
   the first proposal. The new service would trust a digest it reads from the
   folder, and a lead's model with a shell can write that folder. It could
   write the digest of a secret of its own and ask for a key with that secret
   on its lead's reconnected connection, which today it cannot do. The data
   folder holds nothing the service reads as an allow (spec 0033, S5.1).
3. **The mod sends the secret itself, checked against a digest in the shim.**
   This was revision 1. A mod's call arguments reach OpenTelemetry when the
   owner turns on tool details (spec 0033, P5; `docs/security/brigade.md`), so
   the secret would leave the machine. The HMAC over a nonce (S3.4) sends only
   a one-time proof, as presses do.
4. **Give a key on a reconnect to the first ask, as on a first connection.**
   After a restart the model has had turns, so the first ask may be the
   model's.

## S9. Security notes

- **The attacker** is the lead's own model, or a member's model, with the
  tools of its session, a shell among them. This is spec 0033's S8.1 attacker.
  A process that reads another process's memory is out of scope, as it is in
  spec 0033.
- **Where the secret goes.** Service → shim in a control line, never passed
  on. Service → mod in the key's answer, which reaches no model unless a model
  asked first (S4). Shim → service in the hello, over the local pipe. It is in
  no tool call's argument, no file and no log. The service's catch-all log
  never sees it, since the hello is checked for shape and a mismatch refuses
  with fixed words.
- **A model on the lead's reconnected connection** has no secret unless it
  asked first at the start, and S4 voids that case. It can use up the one try
  (S3.5), which leaves the pane as it is today.
- **A model with a shell** that opens its own connection, with a hello holding
  a secret it made up, can renew a key there. At the base it can already get a
  key on its own new connection, and take back a member whose lead has gone
  (spec 0033, S8.1 and S11.9, and the threat model's open issues). The renewal
  adds nothing to that.
- **A fake service** that a shell binds on the pipe during a restart could send
  the lead's shim a secret of its own. That reaches nothing the open issue
  above does not already reach more cheaply.
- **Nothing new is written to disk.**
- **For the owner (checkpoint).** This changes a named control, the pane's key,
  so it comes to the owner beside spec 0033's S11.9:
  1. After a restart, the key comes back to whoever holds the renewal secret,
     which is the mod, except in S11.9's case, which S4 voids. The one case S4
     does not cover: a model asks first, and every ask of the mod's fails to
     reach the service for the rest of that connection. The pane then says
     Allow is off.
  2. `docs/security/brigade.md`'s pane-key row and the threat model's Brigade
     open-issue line ("a reconnect … gets no key") change with the build, to
     say where the secret is kept and flows, as above, and that no tool of the
     lead's reads it back. The head-chef contract and `SKILL.md` do not change:
     no lead tool's answer holds the secret, except the key's answer in S4's
     case.

## S10. Trade-offs

- **Security against Functional suitability.** The renewal brings back Allow
  only through the mod that held the key, so a reload of the mod still leaves
  Allow off until the session restarts. Side taken: security. Driver: spec
  0033's intent, "an allow comes only from the owner", and its trade-off "an
  allow no model can make".
- **Reliability against Security.** One try per connection (S3.5), and a
  contested connection that renews nothing (S4), let a model leave the pane
  without Allow after the next restart. Side taken: security. Driver: no
  business driver is written in AGENTS.md or CLAUDE.md, so the side that is
  cheaper to reverse. A later change can allow more tries.

## S11. Claims

Each claim names the test that fails without it.

1. After a restart, a lead whose shim and mod come from this version gets a new
   key at the mod's next poll, and Show input and Allow work for the members it
   starts or takes back on the new service, with no restart of the lead
   session. *A two-service test through a real shim in
   `brigade/service/pane-keys.test.mjs`, and S12's live run.*
2. On a reconnected connection, a renewal ask with a wrong `mac`, a stale
   `nonce`, a second try, or on a contested connection gives no key and is
   refused with `renew`'s words and `NEXT:` line; a plain key ask is refused
   with `given`'s. *`pane-keys.test.mjs`; `tests/refusal-next.test.mjs` for the
   new refusal.*
3. A secret that renewed a key renews none again through the shim, and the
   shim holds the new secret before the key's answer reaches the mod. *The
   shim's tests, by the order of lines on the socket.*
4. A second key ask on a connection that gave a key clears the shim's secret,
   and that connection renews nothing after a restart. *`pane-keys.test.mjs`
   and the shim's tests.*
5. Each mixed pairing (older shim, older service, older mod) behaves as today
   and fails no call. *`pane-keys.test.mjs` and the shim's tests.*
6. The shim never writes a `renew` line to Claude Code, and drops one whose
   `secret` is neither 64 lower-case hex characters nor `null`. *The shim's
   tests.*
7. No `status` argument the mod sends holds the secret, and no file the
   service, the shim or the mod writes holds a key or a secret. *A mod test
   over the calls it makes, and a service test that searches the data folder
   for the hex after a run that renewed, refused and threw.*
8. A mod whose renewal ask never reached the service keeps its secret and
   renews at the next poll. *A mod test.*

## S12. Verification, rollback and stop

- **Checks:** `athanor run check` clean, and `athanor run scan` if the change
  touches `skills/`.
- **Live run, on the owner's Windows host:** start a lead in Claude Code, have
  a newer copy restart the service, start a member that asks for a permission,
  and press Show input and Allow in the pane without restarting the lead. The
  pull request records the result.
- **Rollback:** revert the pull request. Nothing was written to disk, so
  nothing else needs undoing.
- **Stop:** if the live run or the two-service test shows that a model's call
  usually reaches the new service before the mod's renewal, so that S3.5's
  single try is the common outcome, stop and bring it to the owner.

## S13. Open questions

1. **The pane follows the newest plugin version.** The owner's words, relayed
   by the lead: "Can we have the panel continuously follow the latest version?
   It seems we're having a lot of problems from that." What stays old after an
   update is not known yet: the mod, the service, or both. The lead is asking
   the owner. This spec takes no design for it until the answer comes.
