# Spec: Incantation from a phone on the same network

Status: Draft, revision 4. Nothing is built until the owner approves this spec. Revisions 2 and 3 take in the two review rounds of the spec pair and the security pair; revision 4 replaces S5 after the owner ruled out installing a CA; each finding and what was done with it are on GRIM-213.

Request: GRIM-213. An idea from the owner, said by voice on 2026-12-06, as the item that the head-chef lead wrote for them says: open the Incantation page on a phone on the same Wi-Fi and talk to the chat from there. The voice keeps running on the PC, and the phone brings only the microphone and the speaker. The owner's premise, from the same item: the private network is trusted, as for a printer, a media server or a game server at home. The lead option is PIN pairing, as Moonlight pairs with Sunshine; open access on the trusted network is to be compared. "Multiplayer", where several paired people talk to the same agent, is an open question.

It changes [spec 0028](0028-voice-page-in-a-browser.md): S2's "the page opens no mic", S8's "Never: a mic that the page opens", and S10's "a phone". It uses the sign-in of [spec 0021](0021-brigade-panel-browser.md), S3, with a second kind of sign-in (S6). What it does not name stays as it is there. With phone access off, nothing of spec 0028 changes (claim 11).

Route: Thorough, on the sensitive route. Pairing decides which device can talk to a chat, and that matches the label "auth" of the owner's sensitive list. The spec pair and the security pair read this spec. The decisions that change each other are also laid out as an eagle-eye box (S12).

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What the spike found](#s2-what-the-spike-found)
- [S3. The shape](#s3-the-shape)
- [S4. The LAN switch and the listener](#s4-the-lan-switch-and-the-listener)
- [S5. The certificate](#s5-the-certificate)
- [S6. Pairing, and forgetting a phone](#s6-pairing-and-forgetting-a-phone)
- [S7. Checks on every request](#s7-checks-on-every-request)
- [S8. Sound](#s8-sound)
- [S9. Whose words count, and multiplayer](#s9-whose-words-count-and-multiplayer)
- [S10. Security and data](#s10-security-and-data)
- [S11. Probes, tickets and rollback](#s11-probes-tickets-and-rollback)
- [S12. The coupled decisions](#s12-the-coupled-decisions)
- [S13. Claims](#s13-claims)
- [S14. For the owner](#s14-for-the-owner)
- [S15. Not in this version](#s15-not-in-this-version)

<!-- /toc -->

## S1. What it is for

**Objective.** The owner switches on phone access at the PC, pairs a phone once with a PIN and a press at the PC, and from then on opens the Incantation page on that phone, talks to the chat that has voice on, and hears it answer there. Recognition and speech stay on the PC.

**What the owner does.**

1. Types `/incantation phone on` at the PC. The mic band shows the address to open on the phone, and **Pair a phone**.
2. Opens the address on the phone and goes past the browser's certificate warning (S5.2). Nothing is installed on the phone. Chrome asks again about once a week, and after a `renew`.
3. Presses **Pair** on the page. The band shows a PIN for 2 minutes. The owner types it on the phone, with a name for the phone, then presses **Allow** in the band when it shows that name (S6).
4. From then on: opens the page on the phone, presses **Use this phone**, and talks to the chat that has voice on. The chat's lines play on the phone.
5. Types `/incantation phone off`, forgets a phone with `/incantation phones`, or erases everything with `/incantation phone erase`.

**Driver.** The owner's premise, a trusted home network, with the least new code that keeps the owner's words the owner's. **Trade-offs:** interaction capability against security, on three points. The phone goes past a certificate warning once (S5), because a phone opens its mic only on a secure page and nothing may be installed on it; the cost is trust on first use (S5.3). Pairing takes a PIN and a press at the PC, where open access would take none (S6.8). A guest's words count less than the owner's (S9), because only the owner's words are instructions today.

## S2. What the spike found

**Today.** Everything that hears and speaks runs on the PC:

- The listener (`skills/incantation/scripts/listen.mjs`) reads the mic through ffmpeg as 16 kHz mono 16-bit samples on a pipe. Parakeet hears them in the same Node process, a Python worker finds the end of a turn, and Phonon speaks in a second Python worker. The player plays a WAV on the PC's own output. An echo stack takes what the speaker plays out of what the mic hears. One listener runs on this computer at a time, in one chat (spec 0028 S2).
- The Incantation page (spec 0028) is served by the Brigade service on `127.0.0.1`, on a new port for each link, over plain HTTP. It answers five calls and opens no mic.
- No code or doc in the repo has a LAN listener, TLS, a certificate or a pairing.

**The seams.** The player is an object with `play(wav)` that the listener already takes as an option (`listen.mjs`, `options.player`). The mic is not an option: the listener spawns ffmpeg itself, and the pump that reads its output also paces the player and the echo reference. A phone source must take over that pump (S8.3). Recognition and speech do not change.

**What a phone needs.** A phone's browser opens the mic only on a secure page. `localhost` is secure, but the PC's address on the network is not, so the page needs HTTPS. Version 1 serves a self-signed certificate that the phone goes past (S5).

| | Question | Result |
| --- | --- | --- |
| M1 | Can Windows make a CA with name constraints, and a server certificate signed by it, with no new dependency? Can Node serve that certificate? | **Yes, measured on 2026-12-06** on Windows 11 with Node 24.22. `New-SelfSignedCertificate` made an ECDSA P-256 CA limited to one `.local` name and one IP address, and a server certificate signed by it. The CA was then removed from the store with its key. Node's `https` served the certificate from a PFX, and a client that trusted only the CA accepted the chain. The probe left no certificate in the store. The storage of S5.1 was not measured (P5). Revision 4 drops the CA (S5) |
| M2 | Is a page that the owner opened past a certificate warning a secure page, with a mic, on iPhone Safari and on Android Chrome? | Android Chrome: yes, measured by P1. iPhone: untested (S5.2) |
| M3 | Do iPhone and Android trust a root the owner installs? | No longer asked: revision 4 installs nothing on a phone (S5) |

## S3. The shape

```mermaid
flowchart LR
  phone["Phone browser<br/>page, mic, speaker"]
  svc["Brigade service<br/>phone.ts, HTTPS"]
  lis["The listener<br/>Parakeet, Phonon"]
  chat["The chat with voice on"]
  phone -- "samples up, WAV down<br/>one WebSocket, TLS" --> svc
  svc -- "named pipe, S8.2" --> lis
  lis -- "the relay, as today" --> chat
```

1. **The Brigade service serves the phone**, on a second listener beside the page of spec 0028, in a new file `brigade/service/phone.ts`. It holds the certificate, the pairings and the checks.
2. **The listener stays the only thing that hears.** It gets a new mic source, `phone`, and a new player that sends each WAV back. Both run over a named pipe (S8.2).
3. **The chat.** A phone talks to the one listener of this computer, so its words go to the chat that has voice on, and to no other. With voice off in every chat, the page says `Voice is off. Start it in a chat at the PC.` and **Use this phone** is off. The phone cannot start voice (S7.6).
4. **The page is the same page** as in spec 0028 (`page.js`, `page.css`), with one more part for a phone: **Pair**, **Use this phone**, and the code that takes the mic and plays the WAVs.
5. **Words stay where they are.** Samples and WAVs pass through the service's memory and are never written. Heard words are made in the listener alone, as today. Spec 0028's rule "no heard word in the service" stands. Its rule "no mic that the page opens" changes: a phone page may open the phone's mic, and only after a press on that phone.

## S4. The LAN switch and the listener

1. **Off by default.** `/incantation phone on`, `off`, `pair`, `phones`, `erase` and `renew` are answered by the mod itself, and the model gets no turn, as spec 0028 S5 does for `/incantation browser`. Each counts only with the origin kind `composer`, an Enter at this computer, and not `sdk`, `bridge` or any other kind (P6 measures a phone and Remote Control). `$.store` keeps the switch.
2. **One interface.** The service picks the interface of the default route (`Get-NetRoute 0.0.0.0/0`, the lowest metric), and in the same PowerShell call reads its IPv4 address, its adapter's media type and its network profile. It listens only when that adapter is Ethernet or Wi-Fi (`Get-NetAdapter`, not virtual, not a VPN or tunnel) and its profile is **Private**. With more than one default route of the same metric, an answer after 5 seconds, or any error, it does not listen. The PowerShell call takes no secret and no argument from the network.
3. **Checked again.** The service checks again every 30 seconds and at every change of address (`os.networkInterfaces()`). When the interface, its address or its profile changes, it closes the listener and every open socket at once, and checks anew. So a laptop that moves to a café closes the port within 30 seconds.
4. **The band says when it does not listen:** on a Public or Domain profile, `This network is not marked Private in Windows. Nothing listens.`; on a virtual adapter or with two routes, `Phone access needs one Wi-Fi or Ethernet network.`; with the port in use, `Port 47613 is in use. Nothing listens.`
5. **One address, one port.** It listens on that interface's address, never on `0.0.0.0`, on a fixed port that the owner can change (default `47613`), so a phone keeps a bookmark. A fixed port listens all day while the switch is on, which spec 0028 S6 left out. The service runs only while an app with grimoire is open.
6. **Visible when on.** While the switch is on, every chat's mic band shows `Phone access on` with the address, and Brigade's pane shows the same line. With the switch on and nothing listening (point 4), they say why. No tool of the lead reads the pane's line; ticket 3 adds its row to `docs/security/brigade.md`.
7. **The firewall is the owner's.** The first time Node listens on the network, Windows may ask whether to allow it. The service never adds or changes a firewall rule. The band says which box to tick, **Private networks** only, and that an earlier allow for Node may already cover Public networks: point 3 is the check that holds there.
8. **Windows only**, as for the page today.

## S5. The certificate

The owner's ruling, in their own words, after P2's first step: "I'm not going to have people install custom certs in their phone just to use my app." So nothing is installed on a phone. The route below is the lead's pick (decision 434), narrowed by the owner: "I agree with clicking through the warning for now and we're going to see how things go and adjust."

1. **Default: a self-signed certificate.** At the first `on`, and at `renew`, the service runs one PowerShell child, with no secret on its command line:
   - `New-SelfSignedCertificate` makes an ECDSA P-256 certificate for this PC's `.local` name and its current address, for 397 days.
   - It is exported as a PFX with a random passphrase that Node gives on the child's standard input. The child passes it to .NET calls (`X509Certificate2.Export`), never as a cmdlet parameter, so Module Logging does not record it (P5). The PFX and the passphrase are each wrapped with DPAPI (`ProtectedData`, CurrentUser) into the service's state folder, and the store copy is removed with its key. No PFX or passphrase is ever written in the clear, to a temp file or to a log.
   - At each start of the listener, one PowerShell child, run with `-NoProfile`, reads the two blobs and writes the PFX and passphrase as raw bytes to its standard output stream (`[Console]::OpenStandardOutput()`), and Node reads them into memory. P5 passed this, with a PowerShell transcript running.
   - Residual: any program of the owner's account can unwrap the key, a steered model with a shell included (S10).
2. **The phone goes past the warning.** On Android in Chrome, past the warning, the page is a secure context and the mic opens (P1). Chrome forgets that exception after about a week, so the genuine certificate warns again ([Chromium](https://chromium.googlesource.com/chromium/src/+/7a66b24/chrome/browser/ssl/chrome_ssl_host_state_delegate.cc), [SOUPS 2016](https://research.google.com/pubs/archive/45374.pdf)); P1b measures how long each phone keeps it. On an iPhone in Safari it is **untested**: if Safari does not keep the exception for the page, the mic or the WebSocket, the iPhone is not served, and the build checks this first (a known risk). The page gives no steps about the certificate, because a page served past a warning may be an attacker's. `/incantation phones` shows the certificate's SHA-256 for an owner who checks it in the browser's own certificate view; a step that asks for that check is later work (S15).
3. **Trust on first use: what holds and what does not.** An unverified certificate is trusted the way a first SSH connection is, at every warning, not only the first.
   - A device that only listens learns nothing: the traffic is TLS.
   - **The PIN does not authenticate the connection.** On a certificate the phone cannot check, whoever answers serves the page and its script, and so reads the PIN as it is typed. No check in the page can stop that, and no browser API gives a page the certificate it was served with.
   - **A paired phone at a later warning.** Whoever answers in the PC's place gets both halves of the key: the browser sends the cookie, and the script reads `localStorage`. No PIN or **Allow** is involved. What holds: `renew` forgets every paired phone (point 4), so the warning the band tells the owner to expect hands over a dead key; and when a key is used from an address other than the one `phones.json` holds for it, the band says `"<name>" was used from a new address <address>.`, and `phones.json` then holds the new one.
   - **Allow** shows the address the pairing came from, and the band says `Check this is your phone's address: Settings › Wi-Fi › your network › IP address.` That holds only against an answerer off the path, such as a device that answers for the `.local` name and relays from its own address. One in the path, by ARP spoofing or a rogue access point, keeps the phone's address.
   - **No warning means stop, on a phone that never opened the page.** A fake on plain `http://` shows no warning. The band says `The phone page starts with https:// and a certificate warning the first time. No warning, or http://, means stop.`
   - Residual, for the owner (question 2): a device in the path at any warning (the first visit, the weekly one, or after an address change) can read the PIN or take a paired phone's key, and speak to the chat as the owner, which an agent with a shell takes as the owner's words, until the phone is forgotten. Comparing the certificate's SHA-256 in the browser's own view closes it; that is later work (S15).
4. **A new address.** By the `.local` name the page still works when the address changes, if the phone finds the name (P3). When it does not, `/incantation phone renew` makes a new certificate and forgets every paired phone; each phone goes past the warning and pairs again with a PIN and **Allow**. The band says so first.
5. **Expiry.** From 30 days before the certificate ends, the band says `The phone certificate ends on <date>. Type /incantation phone renew.` When it has ended, nothing listens, and the band says so.
6. **Rejected:**
   - a CA installed on each phone, by the owner's ruling above;
   - the PIN, or a code shown on the page, as proof of the connection: script served past a warning fakes it (S5.3);
   - a certificate on a name that a vendor runs, as Plex does, because grimoire runs nothing on a server;
   - Tailscale Funnel, because it opens the PC to the internet;
   - shared certificates for private addresses, as local-ip.co hands out, because their private key is public.

## S6. Pairing, and forgetting a phone

1. **Pairing opens only at the PC.** **Pair** on the phone shows `Press Pair a phone in the mic band at the PC.` The band's **Pair a phone**, or `/incantation pair` typed at this computer, opens a window of 2 minutes. Outside that window the page's PIN form is refused.
2. **The PIN** is 6 digits from `randomInt`. The service gives it to the mod only in the answer to the mod's seat-keyed call: the `status` call whose `engine.voice` input carries a live seat key, for the seat whose band opened pairing (spec 0028 S5.2). The band draws it. Any other `status` call gets no PIN, and the PIN is never in a run file, a log, the model's context or a transcript. The band's presses, **Pair a phone**, **Allow**, **Refuse** and **Forget**, reach the service the same way, in that seat-keyed call. The phone sends it once with a name of up to 32 letters, digits, spaces or hyphens. The service compares it in constant time. Five wrong tries close the window, and the band says `5 wrong tries from <address>. Pairing closed.` One right try closes it too, so a second device cannot raise a second prompt.
3. **Allow at the PC.** A right PIN does not pair yet. Its answer carries a pending ticket of 256 bits, the only thing that can collect the key, once. The phone asks with that ticket every 2 seconds, each call short. The band shows `Pair "<name>" from <address>?` with **Allow** and **Refuse**, for 2 minutes. Only **Allow** pairs, and the key then goes to the next call with the ticket and to no other. **Refuse**, or 2 minutes with no press, discards the ticket.
   - What Allow guards: a PIN that someone read pairs nothing the owner does not allow. What it does not guard: a fake page that relays the PIN copies the name too, and copies the phone's address when it is in the path (S5.3). Version 1 has no control there; it is the residual of question 2.
4. **No role in version 1.** Every paired phone is the owner's (S9). The band asks no role.
5. **What the phone keeps.** A device key of 256 bits in two halves: one in a cookie named `__Host-grimoire-phone` with `Secure`, `HttpOnly`, `SameSite=Strict` and `Path=/`; the other in the page's `localStorage`, which is kept per origin, port included, and sent as a header. A request needs both. So another server on the PC, which gets the cookie because cookies are not kept apart by port, gets only half.
   - **On the WebSocket,** where a page cannot set a header, the page first makes a call signed in with both halves and gets a socket ticket, single-use and good for 30 seconds. It sends that ticket in `Sec-WebSocket-Protocol`, never in the address. The upgrade needs the cookie and the ticket.
   - **Costs, for P1 to measure:** Safari on an iPhone may clear a page's `localStorage` after 7 days of use with no visit to it; the phone must then pair again. Both halves are kept per name, so a phone paired at the address is not paired at the `.local` name; the band gives one address to pair at, the `.local` name when P3 passes.
6. **What the PC keeps.** `phones.json` in the service's state folder: for each phone its name, the SHA-256 of its key, the address it paired from, when it was paired and when it was last seen. No key and no PIN. A key not used for 90 days is refused, and the server checks it, not the cookie's own date. A `phones.json` that does not read is set aside as `phones.json.bad`, no phone is paired, and the band says `The list of phones could not be read. Pair your phones again.`
7. **Forgetting and erasing.** `/incantation phones` lists the paired phones in the band, each with its address, when it was last seen, and **Forget**. `/incantation phone off` keeps the pairings and closes the port. `/incantation phone erase` closes the port and deletes `phones.json`, any `phones.json.bad`, the two blobs of S5.1 and the switch, so nothing of the feature stays on the PC. A forgotten phone's open socket closes at once.
8. **Why a PIN, and not open access.** The item asks to compare open access on the trusted network, where anyone on it joins with no PIN. On a home network that is truly the owner's, the two differ only in one step. They differ much more when the premise fails: a guest on the Wi-Fi, a television or a broken camera would then speak as the owner (S9) and hear what the chat says, with nothing to see at the PC. Pairing costs the owner a PIN and a press, once per phone. The driver, the owner's words staying the owner's, decides it. S14 question 5 asks the owner.
9. **One phone at a time holds the mic** (S8). The page of a second paired phone shows which phone holds it, and **Use this phone** takes it over.

## S7. Checks on every request

Spec 0021's checks, made for a network:

1. **Host:** exactly `<.local name>:<port>` or `<address>:<port>`, the two names in the certificate. Anything else gets 403. This stops a website that rebinds its own name to the PC's address.
2. **Origin:** exactly `https://` and one of those two. On every call, also `Sec-Fetch-Site: same-origin`, and a missing header is refused, if P1c finds that calls past a warning carry it. On the WebSocket's upgrade, Android Chrome sends no `Sec-Fetch-Site` (P1), so the upgrade is held by the exact Origin, the `SameSite=Strict` cookie half and the one-time socket ticket. This stops a page of another site, in any browser on the network, from driving it.
3. **Sign-in:** every call and the upgrade need both halves of a paired phone's key. The PIN call needs an open window.
4. **Limits before sign-in.** At most 8 open connections, and 2 for each address. A TLS handshake must end within 10 seconds, the headers within 10 seconds, and a call within 30 seconds. Every socket and TLS error is caught in `phone.ts`, so no request can stop the service.
5. **Limits after sign-in.** JSON alone, at most 64 KiB, for calls. On the socket: masked frames only, no fragments, a frame's length read from its header and refused over 64 KiB before it is read, and a phone that sends more than 64 KiB of samples a second is cut off.
6. **The calls.** A phone may call `voice_view`, `voice_next`, `voice_mute`, `voice_stop`, `phone_pair`, `phone_take` and `phone_leave`. It may not call `voice_start`. Its unmute and its **Use this phone** use the phone's mic only, and never open the PC's mic. Every other name is refused.
7. **The page** keeps its policy: only its own script and style by hash, plus one fixed path, `/worklet.js`, for the sound worklet (S8.1), and here also `frame-ancestors 'none'`. Every answer has `web.ts`'s headers: `no-store`, `no-referrer`, `nosniff`, and `translate="no"` on the page. The PIN and name fields have `autocomplete="off"`.
8. **Logs.** `phone.ts` logs counts only: refused requests by reason, pairings, forgets. No address, phone name, network name, cookie, PIN, passphrase or PowerShell output. A phone gets fixed error lines only.

## S8. Sound

1. **The mic opens on the phone only on the owner's press** of **Use this phone**, with the browser's own echo canceller and noise suppression on. An `AudioWorklet` from `/worklet.js` turns the sound into 16 kHz mono 16-bit samples, as ffmpeg does today, and the page sends them in frames of 100 ms.
2. **The pipe between the service and the listener:**

   | | |
   | --- | --- |
   | Name | `\\.\pipe\grimoire-phone-<32 random hex>`, made new at each start of the listener |
   | Made by | The listener, which writes the name and a 256-bit token to `run/phone` in its run folder |
   | Joined by | The service, which reads `run/phone` and sends the token first; the listener writes nothing to a client before its token matches, and drops one whose token does not |
   | Up, service to listener | `take` (a phone holds the mic), `samples` (one frame), `leave` |
   | Down, listener to service | `wav` (one line to play), `stop` (stop what plays) |
   | Up, after a `wav` | `played` (to the end) or `failed` |

   The token is the one secret this feature keeps in a run file: it is made new at each start of the listener, opens only this pipe, and is deleted with `run/phone` when the listener ends. The run folder is the owner's account's, as the other run files are.

   Each message is a type byte, a 4-byte length, and its bytes. Residual: Node's pipes do not refuse remote clients by themselves. A remote client needs an account on the PC, the name and the token (S10).
3. **The listener.** Ticket 2 adds an option `source` beside `player`. On `take`, the listener stops ffmpeg, and the phone's frames drive the pump that paces the player. Its phone player sends each WAV down and finishes its handle on `played` or `failed`, so replies, the spinner and the dip go on as today. On `leave`, on a closed socket, or when no frame came for 5 seconds (the page sends a frame of silence when its own mute is on), the listener **mutes**, and the band says: `The phone left. Unmute here to use this PC's mic.` The PC's mic never opens by itself, and never from the phone.
4. **The echo stack** of the PC is off while the phone holds the mic. The phone's browser takes out what the phone plays.
5. **A restart of the service** while a phone holds the mic closes the pipe, and the listener mutes as in point 3. **A crash of the listener** closes the socket, and the page says `Voice ended at the PC.`
6. **Speed.** From the end of what the owner says to the first sound of the answer on the phone, the phone path adds no more than 300 ms to the PC path on the same chat (P4).

## S9. Whose words count, and multiplayer

**Today** only the owner's words are instructions, in the pact and in Incantation's rules. Heard speech comes into the chat through the relay as a `[voice]` message, in the person's role. The listener cannot tell one voice from another: whoever speaks into the PC's mic counts as the owner, as room talk does today.

**Version 1: only the owner's phones.** A paired phone is a second mic of the owner. Its speech comes in as `[voice]`, as from the PC. This adds no new person: it moves the owner's mic.

**Multiplayer, drafted for a later version, and built only after its own security review and a spec revision:**

1. A phone paired as a guest sends its speech as `[voice guest <n>]`, where `<n>` is a number the service gives, never a name the guest typed. The skill's rules say it is another person's words, and never the owner's.
2. The agent may answer a guest, explain, and take a step that the owner's own rules already allow with no yes. A step that needs a yes is asked of the owner, and a guest's "yes" never counts.
3. A guest cannot switch phone access, pair, forget, or change a setting.
4. One person talks at a time, as in S6.9.
5. That review must also cover: these limits are held by the skill's text alone, which is a new route for outside text into a session; a guest's phone hears every spoken line and reads the newest 20 lines; other phones see which phone holds the mic.

Whoever speaks into the owner's own phone counts as the owner, as at the PC today. A friend who borrows it is the owner's choice.

## S10. Security and data

**A new boundary, for the owner (S14, question 1).** Today every request to the local web server comes from this computer (threat model, "A request to the local web server"). This adds **a device on the local network**, which the scope today does not hold. The threat model gets a sixth boundary, with these attackers and controls:

| From the In side | What they want | What stops them |
| --- | --- | --- |
| A device on the network that is not paired: a guest on the Wi-Fi, a television, a broken camera | Talk to the chat, hear what it says, guess a PIN, stop the service | No call but the PIN form answers without a paired key. The PIN form answers only in a 2-minute window that the owner opened at the PC; five wrong tries close it, and a right one still needs **Allow** (S6). Limits and timeouts before sign-in (S7.4) |
| A website in any browser on the network, the phone's own included | Drive the page, read the chat's lines, open the mic | Exact Host and Origin, `SameSite=Strict`, both halves of the key, JSON alone, no framing (S7). The mic opens only on a press on the page itself |
| Someone on the network who reads or changes traffic | Hear the owner, put words in, catch the PIN on a fake page, take a paired key | TLS, with trust on first use at every warning (S5.3). Holds: `renew` forgets every phone; a key used from a new address shows in the band; **Allow** shows the address, which catches an answerer off the path; a PIN read in passing pairs nothing without **Allow**; the key goes only to the holder of the pending ticket. Residual for question 2: a device in the path at any warning reads the PIN or takes a paired key, and speaks as the owner |
| A laptop that moves to another network | Listen where the premise does not hold | The checks of S4.2 and S4.3, again every 30 seconds and at each change of address |
| A model in the chat, steered by text it read | Switch phone access on, open pairing, see the PIN, pair a client of its own | The commands count only typed at this computer, with no model turn (S4.1), and the PIN is only in the seat-keyed answer (S6.2). **Residual, for the owner (question 1):** a model whose `status` call Claude Code lets through, or one with a shell, can pass for the mod and do all of this, as the threat model already says of the service's pipe. It still needs **Allow** in the band, which a model with a shell can also press. The gain over today is a key that lasts 90 days and can be carried off the machine. `/incantation phones` shows every pairing with its address |
| A stolen or lost paired phone | Talk as the owner, hear every spoken line, read the newest 20 lines | **Forget** at the PC; a key unused for 90 days is refused. It cannot start voice or open the PC's mic (S7.6). Until it is forgotten, on the home network, it can talk, hear and read. For the owner, with question 1 |
| A program of the owner's account, a steered model with a shell included | Unwrap the server key and send it off the machine | DPAPI holds against other accounts only. Residual, on the machine, as for the service's other files |

**Data that leaves the machine, for the owner (S14, question 1).** A phone is past the threat model's boundary "Data off the machine". New outward flows, all to a paired phone, over TLS:

- the chat's spoken lines as sound, heard by the phone and anyone in its room;
- the newest 20 lines Claude said, as text on the page, which the phone's browser may keep in its tab snapshots;
- the page's address and the PC's `.local` name, in the phone's history and bookmarks, which the phone's maker may sync;
- the PIN and the phone's name, typed on the phone's keyboard;
- the PC's `.local` name, in the certificate, which any device on the network can read (mDNS already shows it);
- the PIN, phone names, and the PC's and phones' addresses, drawn in the mic band, which Claude Code also draws on Remote Control devices through its own relay (`brigade.md` lists the band's flow as open). A PIN there pairs nothing without **Allow**. P6 also measures whether a press in the band works from Remote Control; if it does, **Allow** counts only from this computer, or the spec comes back.

Inward: the phone's sound, passing through the service's memory to the listener, never to a file. `phones.json` holds names, addresses, times and key hashes. The server key is wrapped by DPAPI. Nothing is sent past the local network, and nothing new goes into the files sessions load.

**Docs.** `docs/security/threat-model.md` gets the boundary above with its residuals, and the flows above under "Data off the machine". `docs/security/brigade.md` gets a section for the phone listener. `SECURITY.md` gets one line. A new ADR beside ADR 0021 says the Brigade service may listen on one private interface, only while the owner's switch is on.

**Notes, not built** (a guard names its attacker): a pipe that refuses remote clients by its own flags; an Origin that must equal the request's own Host rather than either of the two names. Each sits past a control that holds.

## S11. Probes, tickets and rollback

**Probes, with the owner, on their own phones, in a throwaway folder, with no code kept.** P1 and the transcription half of P5 ran on 2026-12-06 (Android only); P1b, P1c, the rest of P5, P3 and P6 run before ticket 1, and P4 before ticket 2. The session that runs them records each result on GRIM-213. An iPhone, if one is at hand, repeats P1 first.

| | Question | If not |
| --- | --- | --- |
| P1 | Past the warning of a self-signed certificate, is `isSecureContext` true and does `getUserMedia` give sound? Does the phone send `Sec-Fetch-Site` on a WebSocket upgrade? **P1b:** is the exception still kept after 8 days, a browser restart and a phone restart? **P1c:** do ordinary calls past the warning carry `Sec-Fetch-Site`? | **Android, Chrome, 2026-12-06: secure, mic at 48 kHz; the upgrade carried `Origin` but no `Sec-Fetch-Site`** (S7.2). P1b and P1c not run. iPhone: untested (S5.2) |
| P3 | Does the phone find `<pc>.local`? | The address alone, and `renew` after each change of address |
| P4 | Does the phone's sound, at 16 kHz, give Parakeet text as good as the PC's mic for ten sentences in a quiet room, and does the answer start within S8.6's 300 ms? | A higher rate up, resampled on the PC. If the budget fails, measure 20 ms frames first; WebRTC in the listener is the fallback, with its own security-pair round. Otherwise the budget comes back to the owner |
| P5 | Does the storage of S5.1 work: a PFX and passphrase wrapped by DPAPI, unwrapped by a PowerShell child to its raw standard output, served by Node, with no secret on a command line, in a temp file, in a transcript when PowerShell transcription is on, or in events 4103 or 4104 with Module Logging `*` and Script Block Logging on? | **Passed for transcription, 2026-12-06.** The event-log half is not run; the probe passed the passphrase to a cmdlet, which S5.1 now forbids |
| P6 | Which origin kind does `/incantation phone on` have when sent from a phone and through Remote Control? Does a press in the band work from Remote Control? | If either is `composer`, the commands are moved to a press in the band alone. If a press works from Remote Control, **Allow** must be told apart there, or the spec comes back to Design |

**Tickets, in order,** each its own session, each with the standard review route and the security pair on its diff:

1. **The phone listener** (`brigade/service/phone.ts`, the mod's commands and band lines): the switch, the interface and Private checks, the certificate and its storage, the checks of S7, pairing with **Allow**, forgetting and erasing, `phones.json`, the WebSocket. No sound yet: a paired phone sees the page as the PC does. **Done when** claims 1 to 5, 8, 9 and 11 pass in `phone.test.mjs` and `web.test.mjs`, with the interface reader, the profile reader and the origin injected.
2. **Sound**: the listener's `source` option and phone player, the pipe, the page's worklet and player, the mute when the phone is lost. **Done when** claims 6 and 7 pass, with a fake phone on the socket, and a fake-phone test times the pipe's part of claim 12 so a later change cannot slow it unseen. Claim 12 itself is measured on the owner's phone, in P4 and in ticket 3's live check.
3. **The docs of S10**, the skill's contract with the files made from it, and the live check with the owner. **Done when** claim 10 passes with the owner.
4. **Multiplayer**, only after the owner's ruling on question 3 and its own security review, with a spec revision.

**Rollback.** `/incantation phone off` closes the port and changes nothing else. `/incantation phone erase` removes everything the feature keeps on the PC. A phone keeps its exception, the two halves of a key that no longer works, its history and bookmarks of the address, and a tab snapshot of up to 20 lines; the band at `erase` says `Clear this site's data in the phone's browser.`

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, `athanor run scan -- skills/incantation`, and the tests of `brigade/service/web.test.mjs` and a new `brigade/service/phone.test.mjs`.

**Never:** a listener on `0.0.0.0`; a firewall rule that the service writes; a mic that opens with no press on its own device; the PC's mic opened from a phone; a heard word in the service or in a file; a PIN, key or passphrase in a file in the clear, an answer, a log, a command line or a transcript, but for the PIN in the mod's seat-keyed answer (S6.2) and the pipe's token in `run/phone` while one listener runs (S8.2).

## S12. The coupled decisions

The decisions above change each other: who serves the phone, the switch, the certificate, the address, pairing, where the key lives, the transport, the port and whose words count. They are laid out as an eagle-eye box, with this spec's set as chosen, presets for the main other routes, and an edge with a reason for each link. The box is attached to GRIM-213. It is a working surface: the decisions are kept here.

## S13. Claims

1. With the switch off, nothing listens on any address but `127.0.0.1`. With it on, the service listens on one Ethernet or Wi-Fi interface only, and only while Windows marks its network Private. When the profile, the interface or the address changes, the listener and its sockets close within 30 seconds. On a Public network, a virtual adapter or a port in use, nothing listens and the band says why.
2. Only a command with origin `composer`, or a press in the band, switches phone access, opens pairing, allows a pairing, forgets or erases. The same command with origin `sdk` or `bridge`, or with a model turn, does nothing, and the model gets no turn for it. (A model that passes for the mod is the residual of S10.)
3. The certificate names this PC's `.local` name and address, and no other name, and no copy or key container of it is left in the store. No PFX or passphrase is in the state folder in the clear, on a PowerShell command line, or in a cmdlet's parameters. **Allow** shows the address the pairing came from, with the line that tells the owner to compare it with the phone's own. After `renew`, every key paired before it is refused. A key used from a new address shows in the band. The page gives no steps about the certificate.
4. Without both halves of a paired key, every call is refused but the PIN in an open window. A PIN with no open window is refused; five wrong tries close the window, and so does one right try; a right PIN pairs nothing until **Allow**, and the key then goes only to the call with its pending ticket, once. A WebSocket upgrade with the cookie alone, or a socket ticket used twice or after 30 seconds, is refused. A key unused for 90 days is refused.
5. A call with a wrong Host or Origin, or a wrong or missing `Sec-Fetch-Site` (if P1c holds), an upgrade with a wrong Host or Origin or without the cookie half or the socket ticket, a body that is not JSON, a frame that is unmasked, fragmented or over 64 KiB, or a call name that S7.6 does not list, is refused. A ninth connection, or a third from one address, is refused. A handshake or header that does not end in 10 seconds is closed. No malformed request stops the service.
6. A paired phone talks to the chat that has voice on, and to no other, and the chat's lines play on the phone. One listener runs on the PC, before and after.
7. When the phone leaves, closes, sends nothing for 5 seconds, or the service restarts, the listener mutes, and the PC's mic stays closed until the owner unmutes it at the PC. No call from a phone opens the PC's mic or starts voice.
8. No sound, PIN, key, passphrase, heard word, phone name, address or network name is in a file, an answer to `status`, a log or a run file, with three exceptions: the PIN is in the answer to the mod's seat-keyed call alone, and any other `status` call gets none; the pipe's token is in `run/phone` while its listener runs, and is gone when it ends; `phones.json` holds names and addresses, and only what S6.6 names.
9. A forgotten phone is refused at once, and its open socket closes. After `erase`, none of `phones.json`, `phones.json.bad`, the two blobs or the switch is on the PC.
10. Live, with the owner: they switch it on, go past the warning, pair a phone with **Allow**, talk from it in another room, hear the answers there, and forget it.
11. With the switch off, the PC page and the PC mic do what spec 0028 says: its tests pass unchanged.
12. From the end of what the owner says to the first sound of the answer, the phone path adds no more than 300 ms to the PC path on the same chat (S8.6), measured on the owner's phone (P4, claim 10).
13. Off the path: a test device that answers for the `.local` name with its own certificate and relays a right PIN from its own address pairs nothing until **Allow**, and **Allow** shows its address, not the phone's. A test client with a key stolen from a paired phone, used from another address, is named in the band. An answerer in the path is the residual of question 2, which no test here can pass.

## S14. For the owner

1. **Is it all right to add the local network as a boundary, and to send the chat's speech and lines to a paired phone,** and to draw the PIN, phone names and addresses in the mic band, which Remote Control devices also draw, on these terms: off by default; only on one Wi-Fi or Ethernet network that Windows marks Private, checked every 30 seconds; only phones you allowed at the PC; a phone you lose can talk, hear and read until you forget it at the PC, and never opens the PC's mic? And do you accept that a misled Claude with a shell, or whose `status` call is let through, could pair a client of its own, as it can already do much at this computer? Drafted: yes. The other way is a phone through a tunnel to `127.0.0.1`, which needs an app on the phone.
2. **The certificate.** Ruled by you: nothing is installed on a phone, and version 1 goes past a self-signed warning. Do you accept the residual of S5.3: a device in the path on your Wi-Fi, at any warning (the first, the one Chrome shows about once a week, or after an address change), can read the PIN or take a paired phone's key and speak to your chats as you, until you forget that phone? The one control that closes it is comparing the certificate's SHA-256 in the browser's own view at each warning, drafted as later work (S15). The other choice is to take that step into version 1.
3. **Multiplayer: whose words count.** Drafted: version 1 has only your phones. A later version adds guests, whose words the agent answers but never takes as yours; a step that needs a yes is asked of you. The other ways: a guest's words count as yours, or no guests at all.
4. **A fixed port, all day while the switch is on.** Drafted: yes, so a phone keeps a bookmark. The other way is a new port and a new address at each start, with the address shown in the band.
5. **A PIN and a press at the PC, or open access on the trusted network.** Drafted: the PIN and **Allow** (S6.8), because open access lets any device on the Wi-Fi speak as you. The other way: any device on a Private network joins with no PIN.

## S15. Not in this version

macOS and Linux; a phone over the internet or a tunnel; a phone app; two phones heard at once; telling voices apart; starting voice from the phone; guests (S9, a later version); a QR code for the address; the phone as the speaker while the PC keeps the mic.

**Later, after version 1 shows how the click-through goes:** an opt-in public certificate for an owner with a domain, from Let's Encrypt by DNS-01 through Cloudflare, so the phone sees no warning. It needs its own spec revision and security-pair round: a Cloudflare token on the PC, a send off the machine every 60 days, a router's DNS-rebind exception, the host name published for good in Certificate Transparency logs, and a public DNS record that shows the PC's private address.

**Later, the certificate check:** at each warning, the owner compares the first and last 8 groups of the certificate's SHA-256 in the browser's own certificate view with the band, before typing the PIN, with the steps for each browser in the band, not the page. It is the one control that closes the residual of question 2 (S5.3).

Signed: voice-213
