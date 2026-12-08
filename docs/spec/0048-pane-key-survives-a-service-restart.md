# 0048: The pane's key survives a restart of the Brigade service

Revision 5, on the sensitive route. The owner approved revision 2. Revision 2
takes in the first round of the spec pair and the security pair, revision 3 the
security pair's second and final round, revision 4 the first Test round of
the security pair and the QA pair on the build, and revision 5 the owner's
decisions on the second and final Test round (claim 2's contested case, and the
closed pane in S9). The lead took revisions 3 and 4
over the approved revision 2 as its own pick, flagged for the owner. Each
finding and what was done with it is on GRIM-309. S9 holds the points for the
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
held the key before is asking. The proof is an HMAC under a renewal secret that
the mod works out from its first key and that the lead's shim was given with
that key; after each proof the shim says yes to, the shim and the mod each move
the secret on (S3.7). The shim checks the proof itself, so the secret crosses
the pipe once, on the shim's first connection, and never travels as a tool
call's argument. Nobody writes it
anywhere. A connection where anyone but the mod may hold the key renews nothing
(S4).

## S3. The renewal

1. **The secret.** The renewal secret is HMAC-SHA-256 under the key of the text
   `renew-secret`, as 64 lower-case hex characters. Whoever holds the key can
   work it out, and no one else, so it adds no new value to anything a model
   could see: in spec 0033's open case the model already holds the key.
2. **Given with the first key.** When the service gives a connection a key on a
   plain ask, it first writes the shim a control line on the same connection,
   `{ brigade: 'renew', secret }`, and only then the key's answer, `{ key }`, as
   today. The mod works out the secret from the key (S6.1). The service writes
   the control line only to a shim whose hello said `renews: 1` (S5.1), and
   writes none for a key a renewal gives (S3.7). The shim takes it only on its
   first connection (S5.2).
3. **On a reconnect.** A shim that holds a secret says so in its hello:
   `again: true, renews: 1, canRenew: true`. The hello holds no secret. The
   service keeps `canRenew` on the caller. `mayKeyPane` stays false on a
   reconnect, as today.
4. **The nonce.** While a connection has `canRenew`, no key, no renewal tried,
   and is not contested, the waiting list's answer carries `renewNonce`: 16
   random bytes, hex, fresh at each list and good only until the next one. A
   nonce is no secret. While the connection holds a key, the list carries
   `keyTag`: the first 16 hex characters of HMAC-SHA-256 under the key of
   `key-tag`, so the mod can tell whether the key it holds is this connection's
   (S4.2). The tag gives no one the key.
5. **The ask.** The mod asks `{ key: true, renew: { nonce, mac } }`, where `mac`
   is the HMAC-SHA-256 under the secret of `renew\n<nonce>`. No press or view
   message starts with `renew`, so none can stand in for it. The service marks
   the renewal as tried before it checks anything. When the connection has
   `canRenew`, no key, is not contested, `nonce` is the last `renewNonce` it
   listed, and `mac` is 64 hex characters, it writes the shim
   `{ brigade: 'check', nonce, mac }`. The shim answers
   `{ brigade: 'checked', ok }` (S5.3). On `ok: true` the service makes a new
   key and gives it as S3.2 says. Anything else, or no answer within 5 seconds,
   is a refusal.
6. **One try.** The first renewal ask on a connection uses the try, whether it
   holds or not. A renewal ask that fails, or comes after the try, is refused
   with a new refusal, `PANE_KEY_REFUSALS.renew`, whose `NEXT:` line says to
   start the session again for Allow. Its words are fixed and never echo what
   was sent. A plain `{ key: true }` on a reconnected connection is refused with
   `given`, as today, and so is a renewal ask on a connection that holds a key,
   as a contested one always does (S4.1).
7. **Each secret counts once.** After the shim answers a check yes, it replaces
   its secret with HMAC-SHA-256 under the old secret of `next\n<nonce>`, in hex,
   and the mod does the same when its renewal gives a key (S6.1). Nobody sends
   the next secret, so a program that saw the nonce and the proof on the pipe
   cannot know it.
8. **Lifetime.** The secret lives in the shim's process memory, and the key it
   comes from in the mod's module memory. A reload of the mod loses the key. The
   end of the session's shim loses the secret. A renewal whose answer is lost
   after the shim said yes leaves the shim and the mod with different secrets. In each case the pane is as it is today: Allow is
   off until the session starts again.

## S4. A contested connection renews nothing

A key goes to the first ask on a connection, whoever sends it. When a model
asks before the mod (spec 0033, S11.9, open), the model holds the key, and so
could work out the secret. Without this section, the model could renew that key
after every restart.

1. **A second key ask contests a connection.** When `{ key: true }`, renewal or
   not, comes to a connection that has given a key, the service marks it
   contested and writes the shim `{ brigade: 'renew', secret: null }`, and the
   shim forgets its secret. A contested connection lists no `renewNonce` and
   renews nothing.
2. **The mod always asks.** It asks as it loads, and again at each poll until an
   ask reaches the service (spec 0033, S5.2). And whenever the waiting list says
   the connection has a key while the mod holds none, it asks once more (S6.2).
   So a key the model holds on a connection where the mod's ask also lands is
   contested, and that key ends at the next restart, as it does today. A restart
   between the model's ask and the mod's does not split them: on the new
   connection the model's renewal gives a key the mod does not hold, the list's
   `keyTag` then differs from the mod's key's, and the mod's ask contests it.
   The same holds after a restart of the lead's shim, where a model may ask
   first on a first connection while the mod still holds the old key.
3. **The cost.** A model that asks second on a connection whose key is the
   mod's also contests it. The mod keeps its key for this connection, but after
   the next restart it has no Allow, as today. That is a denial of service no
   worse than the base. So is a model that lists the waiting items between the
   mod's list and its renewal, which spends the mod's nonce and its one try.

## S5. The shim

1. **Its hello says it takes a secret:** `renews: 1`, a number, as `paneKey`
   is. A service writes `renew` and `check` control lines only to a shim that
   said so, since an older shim would pass an unknown line on to Claude Code.
2. **The `renew` line.** The shim handles it before any line is passed on, at
   every point of a connection's life, settled or not, and never writes it to
   Claude Code. On its first connection only, a `secret` of 64 lower-case hex
   characters replaces the one it holds. `null` clears it at any time. Anything
   else, and any secret on a reconnect, is dropped and changes nothing. So a
   program that answers on the pipe at a restart cannot plant a secret, even
   by replaying a proof it saw.
3. **The `check` line.** The shim works out the HMAC under its secret of
   `renew\n<nonce>`, compares it with `mac` in constant time, and answers
   `{ brigade: 'checked', ok }` on the same connection. It answers one check per
   connection; a second gets `ok: false`. With no secret, it answers
   `ok: false`. After `ok: true` it moves its secret on (S3.7).
4. **On a reconnect** it sends `canRenew: true` with `again: true` when it holds
   a secret.
5. It writes nothing of a `renew` or `check` line, or of its hello, to standard
   output or standard error, and keeps the secret out of any error it raises.

## S6. The mod

1. It works out the first secret from its first key (S3.1), and moves it on
   after each renewal that gives a key (S3.7). It holds the secret in module
   memory only, and never sends it. A key a contest ask gets renews nothing.
2. **When it asks.** Whenever it would ask for a key again (`keyGone` today,
   from the poll, a Show input or a press), it first reads the waiting list.
   When the list offers a `renewNonce` and the mod holds a key, it sends the
   renewal ask (S3.5); otherwise today's plain ask. And when the list says the
   connection has a key while the mod holds none, it sends one plain ask each
   time the list turns from no key to a key; when the list's `keyTag` differs
   from its own key's, it asks again as for a lost key. One such run goes at a
   time: a second caller waits for it, and the poll leaves the key alone while
   one is under way.
3. **When it lets go.** It drops the old key once a renewal ask reaches the
   service, whatever the answer, and keeps the new key when one comes back. An
   ask that does not reach the service (`askPane` gives nothing), the list's
   included, keeps the old key for the next poll.
4. When the renewal is refused, the pane says Allow is off and why, with the
   words it uses today for a lost key. Those words are the pane's, not a tool's
   refusal.

## S7. What stays as it is

- A first connection gets its key as today, on its first ask, and the mod asks
  before the session takes a prompt. The key's answer is `{ key }` as today.
- A press carries no key, only the HMAC of spec 0033, S5.2. Keys and nonces
  live in memory for as long as the connection lasts.
- An older shim, which says no `renews`, gets no control line and no key on a
  reconnect, as today. A new shim with an older service gets no `renew` line and
  says no `canRenew`: the older service ignores `renews`, and the pane is as it
  is today. A new mod with an older shim or service sees no `renewNonce` and
  renews nothing.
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
   the secret would leave the machine.
4. **The shim sends the secret in its hello, and the service checks the
   HMAC.** This was revision 2. Any program can ask the service to restart, and
   one with a shell could answer on the pipe in the gap and read the secret from
   the lead's shim's hello. Revision 3 keeps the secret in the shim, which
   checks the proof itself.
5. **A separate random secret, given to the mod in the key's answer.** This
   was revision 2 too. In spec 0033's open case it put a second secret in the
   model's transcript. A secret worked out from the key adds no new value there.
6. **Give a key on a reconnect to the first ask, as on a first connection.**
   After a restart the model has had turns, so the first ask may be the
   model's.

## S9. Security notes

- **The attacker** is the lead's own model, or a member's model, with the
  tools of its session, a shell among them. This is spec 0033's S8.1 attacker.
  A process that reads another process's memory is out of scope, as it is in
  spec 0033.
- **Where the secret goes.** Service → shim, once per key, in a control line
  the shim never passes on. It is in no hello, no tool call's argument or
  answer, no file and no log. What crosses the pipe at a renewal is a nonce and
  an HMAC, and the shim's yes or no. The service builds no error message, and
  no log line, from the hello, the caller or a renewal's values, and that is
  what keeps them out of `service.log`.
- **What reaches OpenTelemetry.** Under tool details, a renewal ask's `nonce`
  and `mac` reach it, as a press's do. They are one-time and give nothing away.
- **A model on the lead's reconnected connection** cannot make the proof
  without the key, and a key it won by asking first is voided by S4. It can use
  up the one try, which leaves the pane as it is today.
- **A model with a shell** that opens its own connection can get a key on it.
  At the base it can already do so, and take back a member whose lead has gone
  (spec 0033, S8.1 and S11.9, and the threat model's open issues). The renewal
  adds nothing to that.
- **A stand-in on the pipe** during a restart sees the hello, which holds no
  secret. It can send the shim `check` lines, but without the secret it learns
  only no. It cannot plant a secret (S5.2), even by replaying the mod's proof
  as a check, and the next secret is never sent (S3.7). It can clear one, which
  only leaves Allow off. A stand-in that relays between the shim and the real service sees
  the new key's answer, as a stand-in at a session's start sees the first key
  at the base: the same open class.
- **Nothing new is written to disk.**
- **For the owner (checkpoint).** This changes a named control, the pane's key,
  so it comes to the owner beside spec 0033's S11.9:
  1. After a restart, the key comes back only to whoever can make the proof,
     the holder of the old key. S4 voids S11.9's case whenever the mod's ask
     reaches the service. The case S4 does not cover is a model that asks first
     when every ask of the mod's fails to reach the service for the rest of the
     session. The mod's next ask comes from its poll, which runs only while the
     pane is open, so until the pane opens a key a model asked first for renews
     at each restart; at the base it ended at the first. No code guard is built
     for it (the owner, relayed: a Hardening note only).
  2. A stand-in that relays a whole renewal sees the new key, in the same open
     class as a stand-in at a session's start.
  3. `docs/security/brigade.md`'s pane-key row and the threat model's Brigade
     open-issue line ("a reconnect … gets no key") change with the build, to
     say where the secret is kept and flows, as above, and that no tool of the
     lead's reads it. The head-chef contract and `SKILL.md` do not change: no
     lead tool's answer holds the secret, and the key's answer is as today.

## S10. Trade-offs

- **Security against Functional suitability.** The renewal brings back Allow
  only through the mod that held the key, so a reload of the mod still leaves
  Allow off until the session restarts. Side taken: security. Driver: spec
  0033's intent, "an allow comes only from the owner", and its trade-off "an
  allow no model can make".
- **Reliability against Security.** One try per connection (S3.6), and a
  contested connection that renews nothing (S4), let a model leave the pane
  without Allow after the next restart. Side taken: security. Driver: no
  business driver is written in AGENTS.md or CLAUDE.md, so the side that is
  cheaper to reverse. A later change can allow more tries.
- **Simplicity against Security.** The shim checks the proof (S5.3), which adds
  a round trip on the pipe and a five-second wait at most. Side taken: security.
  Driver: S8.4.

## S11. Claims

Each claim names the test that fails without it.

1. After a restart, a lead whose shim and mod come from this version gets a new
   key at the mod's next poll, and Show input and Allow work for the members it
   starts or takes back on the new service, with no restart of the lead
   session, and again after a second restart. *A test through a real shim and
   real services in `brigade/service/service.test.mjs`, `pane-keys.test.mjs`,
   and S12's live run.*
2. On a reconnected connection, a renewal ask with a wrong `mac`, a stale
   `nonce`, a second try, or a shim that answers no or does not answer gives no
   key and is refused with `renew`'s words and `NEXT:` line; a plain key ask, and
   a renewal ask on a contested connection (S4.1), is refused with `given`'s. *`pane-keys.test.mjs`;
   `tests/refusal-next.test.mjs` for the new refusal.*
3. The shim takes its first secret before the key's answer reaches the mod,
   takes none on a reconnect, and after a `check` it answered yes moves its
   secret on as the mod does; the old secret then proves nothing. *The shim's
   tests, by the order of lines on the socket, and `pane-keys.test.mjs`.*
4. A second key ask on a connection that gave a key clears the shim's secret,
   and that connection renews nothing after a restart. A model that renewed on
   a new connection is contested by the mod's next ask. *`pane-keys.test.mjs`,
   a mod test, and the shim's tests.*
5. Each mixed pairing (older shim, older service, older mod) behaves as today
   and fails no call. *`pane-keys.test.mjs` and the shim's tests.*
6. The shim never writes a `renew` or `check` line, its hello or its secret to
   standard output or standard error, and drops a `secret` that is neither 64
   lower-case hex characters nor `null`. *The shim's tests, over both streams.*
7. No hello and no `status` argument holds the secret. No file the service,
   the shim or the mod writes, the mod's plugin state and `service.log`
   included, holds a key or a secret. *A mod test over its calls and its state
   writes, and a service test that searches the data folder and `service.log`
   for the hex after a run that renewed, refused, and threw in the hello and
   the renewal paths.*
8. A mod whose renewal ask, or whose list in a renewal, never reached the
   service keeps its key and renews at the next poll. Two callers that find the
   key gone at once renew once. *Mod tests.*
9. A mod whose key's tag differs from the list's `keyTag` asks once, which
   contests the connection, and says Allow is off. *A mod test.*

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
  usually reaches the new service before the mod's renewal, so that S3.6's
  single try is the common outcome, stop and bring it to the owner.

## S13. Open questions

1. **The pane follows the newest plugin version.** The owner's words, relayed
   by the lead: "Can we have the panel continuously follow the latest version?
   It seems we're having a lot of problems from that." What stays old after an
   update is not known yet: the mod, the service, or both. The lead is asking
   the owner. This spec takes no design for it until the answer comes.
