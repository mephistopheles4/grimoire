# Spec: Incantation from a phone on the same network

Status: Revision 9, after ticket 2's review on 2026-12-07: the head-chef lead's pick (decision 596), not yet the owner's, takes the reading of S7.4 that ticket 2 built: a live socket has its own cap of 2 for each address, so one address holds at most 4; claim 5 now says so. Revision 8, after ticket 1's second review round on 2026-12-06: the owner said yes to S14 questions 1 and 2 (decision 538, through the head-chef lead); Join limits wrong codes per address and refuses names that only look like the owner's (S6.1); **Copy** copies the address without the code (S4.6); S10 names where the code can still go. Revision 7, by the owner's ruling (decision 521, through the head-chef lead) on 2026-12-06: a phone joins with a join code, which the QR code carries and a person can type, in place of open access (S6.1); with it, the lead's rulings on ticket 1's first review round (decisions 512, 518) and the probes' results (P1b, P6). Revision 6 was approved by the head-chef lead (decision 466) on 2026-12-06, with no further spec lens round: the owner's design for turning multiplayer on, a QR button on the PC's voice page with a popup, a toggle, a warning and the QR code, and the lead's picks on it (decisions 465 and the message before it), which the owner agreed with by voice. Revision 5 was approved by the head-chef lead (decision 443) on 2026-12-06, with questions 1, 3 and 4 as drafted; question 3's **This is me** is the lead's pick, flagged to the owner. Revisions 2 and 3 take in the two review rounds of the spec pair and the security pair; revision 4 replaces S5 after the owner ruled out installing a CA; revision 5 makes it multiplayer, open to anyone on the network, with each phone's speaker named, by the owner's rulings; each finding and what was done with it are on GRIM-213.

Request: GRIM-213. An idea from the owner, said by voice on 2026-12-06, as the item that the head-chef lead wrote for them says: open the Incantation page on a phone on the same Wi-Fi and talk to the chat from there. The voice keeps running on the PC, and the phone brings only the microphone and the speaker. The owner's premise, from the same item: the private network is trusted, as for a printer, a media server or a game server at home. The lead option is PIN pairing, as Moonlight pairs with Sunshine; open access on the trusted network is to be compared. "Multiplayer", where several paired people talk to the same agent, is an open question.

It changes [spec 0028](0028-voice-page-in-a-browser.md): S2's "the page opens no mic", S8's "Never: a mic that the page opens", and S10's "a phone". It uses the sign-in of [spec 0021](0021-brigade-panel-browser.md), S3, with a second kind of sign-in (S6). What it does not name stays as it is there. With multiplayer off, nothing of spec 0028 changes (claim 11).

Route: Thorough, on the sensitive route. Connecting decides which device can talk to a chat, and that matches the label "auth" of the owner's sensitive list; by the owner's ruling, every device on the network may, and each line says who spoke. The spec pair and the security pair read this spec. The decisions that change each other are also laid out as an eagle-eye box (S12).

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What the spike found](#s2-what-the-spike-found)
- [S3. The shape](#s3-the-shape)
- [S4. The LAN switch and the listener](#s4-the-lan-switch-and-the-listener)
- [S5. The certificate](#s5-the-certificate)
- [S6. Connecting, and who is connected](#s6-connecting-and-who-is-connected)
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

**A multiplayer AI session.** While multiplayer is on, other people on the same Wi-Fi scan its QR code, or open its address and type its join code, join the session, and collaborate in it by voice: they talk to the chat that has voice on, hear it answer, and steer the work with the owner. No app. Each line they say reaches the session with who said it (S9). The up-front notice is the warning in the popup where the owner turns it on, and once it is on, by any route, the conversation and the band say so (S4.6). For reviewers: joining needs only the code that the PC shows, so anyone on the network who sees it can join, and the agent in that chat can run commands on this PC (S10).

**Objective.** The owner turns multiplayer on at the PC. Then people on the same network open the Incantation page on their phones, join with their name, talk to the chat that has voice on, and hear it answer there. Recognition and speech stay on the PC.

**What the owner does.**

1. On the Incantation page at the PC, presses the QR button beside **Stop voice**. A popup opens with the toggle **Multiplayer voice** and a warning of what it means (S4.6). The owner turns it on, and the popup shows the QR code of the address to open on the phone, the address itself, and who has joined. Typing `/incantation phone on` at the PC does the same. Either way the conversation and the mic band then say that multiplayer is on.
2. Scans the QR code with the phone's camera, or opens the address, and goes past the browser's certificate warning (S5.2). Nothing is installed on the phone. Chrome asks again about once a week, and after a `renew`.
3. Presses **Join** on the page, with their own name and a name for the phone; the code came with the QR code, or they type the one the PC shows. The band shows `<person> joined on "<phone>"`. There is no press at the PC (S6).
4. From then on: opens the page on the phone, presses **Use this phone**, and talks to the chat that has voice on. The chat's lines play on the phone.
5. Types `/incantation phone off`, which disconnects everyone, disconnects one phone with `/incantation phones`, or erases everything with `/incantation phone erase`.

**Driver.** The owner's ruling: multiplayer is a multiplayer session for the people on the network, and that is what is offered. **Trade-offs:** interaction capability against security, on two points, both decided for interaction by the owner. The phone goes past a certificate warning (S5), because a phone opens its mic only on a secure page and nothing may be installed on it; the cost is trust on first use (S5.3). Anyone on the network who has the join code joins (S6); what is left is the switch at this computer, the Private-network check, the band's list of who has joined, and each line naming who spoke, so the session never takes a phone's words as the owner's by default (S9).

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

1. **The Brigade service serves the phone**, on a second listener beside the page of spec 0028, in a new file `brigade/service/phone.ts`. It holds the certificate, the joined phones and the checks.
2. **The listener stays the only thing that hears.** It gets a new mic source, `phone`, and a new player that sends each WAV back. Both run over a named pipe (S8.2).
3. **The chat.** A phone talks to the one listener of this computer, so its words go to the chat that has voice on, and to no other. With voice off in every chat, the page says `Voice is off. Start it in a chat at the computer.` and **Use this phone** is off. The phone cannot start voice (S7.6).
4. **The page is the same page** as in spec 0028 (`page.js`, `page.css`), with one more part for a phone: **Join**, with the person's name and the phone's, **Use this phone**, and the code that takes the mic and plays the WAVs.
5. **Words stay where they are.** Samples and WAVs pass through the service's memory and are never written. Heard words are made in the listener alone, as today. Spec 0028's rule "no heard word in the service" stands. Its rule "no mic that the page opens" changes: a phone page may open the phone's mic, and only after a press on that phone.

## S4. The LAN switch and the listener

The switch is what a person reads as **Multiplayer** (decision 518); this spec calls it that, and the code's comments call it the switch.

1. **Off by default.** `/incantation phone on`, `off`, `phones`, `erase` and `renew` are answered by the mod itself, and the model gets no turn, as spec 0028 S5 does for `/incantation browser`. Each counts only with the origin kind `composer`, an Enter at this computer, and not `sdk`, `bridge` or any other kind. P6 measured it: a command typed at the PC comes as `composer`, one sent from a phone through Remote Control as `bridge`, and Remote Control does not draw the band. The file `phone.on` in the service's state folder keeps the switch. One function, `mayCommand`, holds this gate.
   - **The popup's toggle** (S4.6) is the other route. It is a call of the PC's own Incantation page, which the local web server of spec 0028 answers on `127.0.0.1` behind its one-time sign-in. `phone.ts` refuses it, and a phone's copy of the page has no QR button. Only one press turns it on: the owner's design.
   - **Residual:** in Claude Desktop that page can be in the Browser pane, which the model of that chat can drive, so a steered model can press the toggle (S10).
2. **One interface.** The service picks the interface of the default route (`Get-NetRoute 0.0.0.0/0`, the lowest metric), and in the same PowerShell call reads its IPv4 address, its adapter's media type and its network profile. It listens only when that adapter is Ethernet or Wi-Fi (`Get-NetAdapter`, not virtual, not a VPN or tunnel) and its profile is **Private**. With more than one default route of the same metric, an answer after 5 seconds, or any error, it does not listen. The PowerShell call takes no secret and no argument from the network.
3. **Checked again.** The service checks again every 30 seconds and at every change of address (`os.networkInterfaces()`). When the interface, its address or its profile changes, it closes the listener and every open socket at once, and checks anew. So a laptop that moves to a café closes the port within 30 seconds.
4. **The band says when it does not listen:** one line for each reason, from the one table `PHONE_WHY_SAYS` (brigade/mic-view.ts), which the popup copies; for example, on a Public or Domain profile, `This network is not marked Private in Windows, so nothing listens. Mark it Private in Windows settings, or use another network.` The other reasons are a virtual adapter or two routes, the port in use (the owner's setting `phonePort`), a certificate that is missing, ended or for another network, and a network that could not be read. The band starts each of these with `Multiplayer is on.`
5. **One address, one port.** It listens on that interface's address, never on `0.0.0.0`, on a fixed port that the owner can change (default `47613`), so a phone keeps a bookmark. A fixed port listens all day while the switch is on, which spec 0028 S6 left out. The service runs only while an app with grimoire is open.
6. **Visible before and when on.**
   - **Before:** the popup, opened by the QR button beside **Stop voice** on the PC's page, shows the toggle **Multiplayer voice** and a warning above it: anyone on this Wi-Fi who has the code can join while it is on, and the code is new each time it is turned on; their words steer the chat, and the chat can run commands on this PC; each line comes in with their name, and only a phone the owner marks as theirs speaks as the owner. Under it, why someone turns it on: to talk to the chat from a phone in another room, or to work on it together. This warning is the up-front notice, in place of revision 5's banner (the owner's design).
   - **On:** the popup shows the QR code, the address with **Copy**, which copies the address alone, since a clipboard can be synced off this computer (S10), the join code as text, the line `The phone warns about the certificate about once a week: go past it to join.` (P1b: Chrome keeps a click past the warning for 7 days), and who has joined, with a line that points to `/incantation phones` to disconnect one or mark the owner's phone. The QR code holds `https://<address>:<port>/#join=<code>`: the address, since Android Chrome does not find the `.local` name (P3), and the code after `#` (S6.1). With the switch on and nothing listening (point 4), the toggle is off and the popup says why.
   - **When on, by any route** (the toggle, the command, or a model that passed for the mod), the conversation where it was turned on shows `Multiplayer is on. People on this Wi-Fi who have the code can join this session at <address> and talk to it; the QR code and the code are on this computer's Incantation page.`, in the chat that holds voice, and the QR button shows that it is on; it shows again when nothing listened and then something does. While the switch is on, every chat's mic band shows `Multiplayer is on` with the address and who has joined, and is the sign in every chat, and Brigade's pane shows the same line. With the switch on and nothing listening (point 4), they say why. No tool of the lead reads the pane's line; ticket 3 adds its row to `docs/security/brigade.md`.
7. **The firewall is the owner's.** The first time Node listens on the network, Windows may ask whether to allow it. The service never adds or changes a firewall rule. Until a phone has joined, the band says which box to tick: **Private networks** only. An earlier allow for Node may already cover Public networks; point 3 is the check that holds there.
8. **Windows only**, as for the page today.

## S5. The certificate

The owner's ruling, in their own words, after P2's first step: "I'm not going to have people install custom certs in their phone just to use my app." So nothing is installed on a phone. The route below is the lead's pick (decision 434), narrowed by the owner: "I agree with clicking through the warning for now and we're going to see how things go and adjust."

1. **Default: a self-signed certificate.** At the first `on`, and at `renew`, the service runs one PowerShell child, with no secret on its command line:
   - `New-SelfSignedCertificate` makes an ECDSA P-256 certificate for this PC's `.local` name and its current address, for 397 days.
   - It is exported as a PFX with a random passphrase that Node gives on the child's standard input. The child passes it to .NET calls (`X509Certificate2.Export`), never as a cmdlet parameter, so Module Logging does not record it (P5). The PFX and the passphrase are each wrapped with DPAPI (`ProtectedData`, CurrentUser) into the service's state folder, and the store copy is removed with its key. No PFX or passphrase is ever written in the clear, to a temp file or to a log.
   - At each start of the listener, one PowerShell child, run with `-NoProfile`, reads the two blobs and writes the PFX and passphrase as raw bytes to its standard output stream (`[Console]::OpenStandardOutput()`), and Node reads them into memory. P5 passed this, with a PowerShell transcript running.
   - Residual: any program of the owner's account can unwrap the key, a steered model with a shell included (S10).
2. **The phone goes past the warning.** On Android in Chrome, past the warning, the page is a secure context and the mic opens (P1). Chrome forgets that exception after about a week, so the genuine certificate warns again ([Chromium](https://chromium.googlesource.com/chromium/src/+/7a66b24/chrome/browser/ssl/chrome_ssl_host_state_delegate.cc), [SOUPS 2016](https://research.google.com/pubs/archive/45374.pdf)); P1b measures how long each phone keeps it. On an iPhone in Safari it is **untested**: if Safari does not keep the exception for the page, the mic or the WebSocket, the iPhone is not served, and the build checks this first (a known risk). The page gives no steps about the certificate, because a page served past a warning may be an attacker's. `/incantation phones` shows the certificate's SHA-256 for an owner who checks it in the browser's own certificate view; a step that asks for that check is later work (S15).
3. **Trust on first use.** An unverified certificate is trusted the way a first SSH connection is, at every warning, not only the first.
   - A device that only listens learns nothing: the traffic is TLS.
   - A device in the path can answer as the PC: hear what one person says and change it, or change what that device hears. It can also take the join code, by serving a page of its own that reads the address's `#` or the typed code, and a phone's key at a warning the person clicks past (S10, S14 question 2). No check in the page can stop it, and no browser API gives a page the certificate it was served with.
   - A fake on plain `http://` shows no warning, and the page gives no line about it, by the owner's ruling of one up-front notice (S4.6). It gains what a device in the path gains.
4. **A new address.** By the `.local` name the page still works when the address changes, if the phone finds the name (P3). When it does not, `/incantation phone renew` makes a new certificate, and each phone goes past the warning once more. The band says so first.
5. **Expiry.** From 30 days before the certificate ends, the band says `The phone certificate ends on <date>. Type /incantation phone renew.` When it has ended, nothing listens, and the band says so.
6. **Rejected:**
   - a CA installed on each phone, by the owner's ruling above;
   - the PIN, or a code shown on the page, as proof of the connection: script served past a warning fakes it (S5.3);
   - a certificate on a name that a vendor runs, as Plex does, because grimoire runs nothing on a server;
   - Tailscale Funnel, because it opens the PC to the internet;
   - shared certificates for private addresses, as local-ip.co hands out, because their private key is public.

## S6. Connecting, and who is connected

1. **Anyone on the network with the join code joins.** At each `on`, and at each start of the service with the switch on, the service makes a join code of 40 random bits, written `ABCD-EFGH` in letters and digits that are not easily taken for one another, and keeps it in memory alone. The QR code's link carries it after `#`, which no request and no Referer holds; the phone's page takes it off the address at once. With no code in the address, **Join** asks for it as `The code on the computer`. Only this computer's own page gets the code, to show as text beside the QR code; the band, the conversation's note, the replies of `/incantation phones` and the mod's `engine.phone` answer leave it out, as they reach the model's provider. **Join** also asks `Your name` and `This phone's name`, each up to 32 characters of letters, digits, spaces or hyphens, and not `the owner`, `owner` or `you` in any case, and joins at once with the right code: no press at the PC. A wrong or missing code is refused. An address that sends 10 wrong codes in a minute is refused before its code is checked, with `Too many wrong codes from this phone. Wait a minute, then scan the QR code on the computer again.`, until a minute after its first wrong code; refusals are counted, never logged with an address. A name is read in one form (NFKC, so wide letters read as plain ones), and is refused when it mixes Latin with Cyrillic or Greek letters or when its letters alone, with look-alike letters read as Latin, spell `theowner`, `owner` or `you`. This is the owner's ruling (decision 521), in place of revision 5's open access (S1, question 5). A person who leaves their name empty joins as `Guest <n>`, a number the service gives, and the page asks `Who's speaking?` again when they press **Use this phone**, so a speaker is saved as a name, not an ID, whenever they give one.
2. **The band shows who has joined.** Each join shows `<person> joined on "<phone>"` in the band. `/incantation phones` lists every joined phone by number with its person, its name and when it was last seen, but not its address, since the reply goes to the model's provider; `phone disconnect <number>`, `phone me <number>` and `phone not-me <number>` act on one (S9). A name is what was typed; it proves nothing.
3. **What the phone keeps.** **Join** gives a device key of 256 bits in two halves: one in a cookie named `__Host-grimoire-phone` with `Secure`, `HttpOnly`, `SameSite=Strict` and `Path=/`; the other in the page's `localStorage`, which is kept per origin, port included, and sent as a header. A request needs both, so another server on the PC, which gets the cookie because cookies are not kept apart by port, gets only half. The key ties each line heard to its phone and person (S9), and gives each phone its own line in the band and its own place in S8's one mic.
   - **On the WebSocket,** where a page cannot set a header, the page first makes a call signed in with both halves and gets a socket ticket, single-use and good for 30 seconds. It sends that ticket in `Sec-WebSocket-Protocol`, never in the address. The upgrade needs the cookie and the ticket.
   - **Costs:** Safari on an iPhone may clear a page's `localStorage` after 7 days with no visit; the person then joins again. Both halves are kept per name, so the band gives one address to open, the `.local` name when P3 passes.
4. **What the PC keeps.** `phones.json` in the service's state folder: for each phone a random id, its name, its person's name, whether it joined as a guest, whether the owner marked it **This is me**, the SHA-256 of its key, the address it joined from, when it joined and when it was last seen. No key. A key not used for 90 days is refused, and the server checks it, not the cookie's own date. A `phones.json` that does not read is set aside as `phones.json.bad`, and everyone joins again.
5. **Disconnecting and erasing.** **Disconnect** refuses that phone's key and closes its socket at once; the person can join again while the switch is on. The control that keeps everyone out is `/incantation phone off`, which closes the port and every socket, forgets every joined phone and any `phones.json.bad`, and ends the join code. `/incantation phone erase` closes the port and deletes `phones.json`, any `phones.json.bad`, the two blobs of S5.1 and the switch, so nothing of the feature stays on the PC.
6. **Why a join code, and not a PIN and Allow.** The item asked to compare open access with PIN pairing. The owner ruled, by voice through the lead: "I literally told you this is a feature. We will allow anybody to connect to the same address and everyone connected could literally steer the AI. We should put this up front as we are literally selling this." Then: "whenever we send something from voice from a phone, we literally have to send the identity of the phone with it. And perhaps we should ask people to identify themselves if they don't want to be saved as just an ID or if we are not sure who they are." Revisions 1 to 4 drafted a PIN and **Allow**; they are later work, as a locked mode (S15). Revision 5 opened it to anyone on the network. In revision 7 the owner asked for the code: "we are going to give them a QR code and a pin. That way they could scan their QR code with the phone and land on the [page] with the pin preregistered", and that the code be shown in the app and typed at the address when it is missing. Anyone with the code still joins with no press at the PC.
7. **One device at a time holds the mic** (S8). The page of every other phone shows who holds it, and **Use this phone** takes it over.

## S7. Checks on every request

Spec 0021's checks, made for a network:

1. **Host:** exactly `<.local name>:<port>` or `<address>:<port>`, the two names in the certificate. Anything else gets 403. This stops a website that rebinds its own name to the PC's address.
2. **Origin:** exactly `https://` and one of those two. On every call, also `Sec-Fetch-Site: same-origin`, and a missing header is refused, if P1c finds that calls past a warning carry it. On the WebSocket's upgrade, Android Chrome sends no `Sec-Fetch-Site` (P1), so the upgrade is held by the exact Origin, the `SameSite=Strict` cookie half and the one-time socket ticket. This stops a page of another site, in any browser on the network, from driving it.
3. **Sign-in:** every call and the upgrade need both halves of a joined phone's key, but **Join**, which answers only while the switch is on.
4. **Limits before sign-in.** At most 8 open connections, and 2 for each address. A connection that becomes a live socket leaves its address's count of 2 and counts toward a cap of its own, 2 live sockets for each address; both stay within the 8. One address can so hold 4: 2 connections and 2 sockets. A TLS handshake must end within 10 seconds, the headers within 10 seconds, and a call within 30 seconds. Every socket and TLS error is caught in `phone.ts`, so no request can stop the service.
5. **Limits after sign-in.** JSON alone, at most 64 KiB, for calls. On the socket: masked frames only, no fragments, a frame's length read from its header and refused over 64 KiB before it is read, and a phone that sends more than 64 KiB of samples a second is cut off.
6. **The calls.** A phone may call `voice_view`, `voice_next`, `voice_mute`, `voice_stop`, `phone_join`, `phone_take` and `phone_leave`. It may not call `voice_start`. Its unmute and its **Use this phone** use the phone's mic only, and never open the PC's mic. Every other name is refused.
7. **The page** keeps its policy: only its own script and style by hash, plus one fixed path, `/worklet.js`, for the sound worklet (S8.1), and here also `frame-ancestors 'none'`. Every answer has `web.ts`'s headers: `no-store`, `no-referrer`, `nosniff`, and `translate="no"` on the page. The name field has `autocomplete="off"`.
8. **Logs.** `phone.ts` logs counts only: refused requests by reason, connections, disconnections. No address, phone name, network name, cookie, passphrase or PowerShell output. A phone gets fixed error lines only.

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

**Version 1: multiplayer, and every phone line says who spoke,** by the owner's rulings (S6.6). The PC's own mic is unchanged: `[voice]`, the owner's words.

1. **Who spoke.** A line from a phone comes in as `[voice from <person> on "<phone>"]`, with the names of S6.1, or `Guest <n>` when no name was given. The service builds the tag; the listener puts it before the words. Names hold only letters, digits, spaces and hyphens, so a name cannot close the tag or pass as an instruction of its own.
2. **Never the owner's by default.** The skill's rules say a phone line is that person's words, not the owner's. The agent answers them and works with them as the owner's session rules allow with no yes. A step that needs the owner's yes is asked of the owner, and a "yes" from a phone counts only from a phone the owner marked **This is me** at the PC.
3. **This is me.** In `/incantation phones`, at this computer, the owner marks their own phones. A line from such a phone comes in as `[voice from the owner on "<phone>"]` and counts as the owner's words. Only a command typed at this computer sets it: `/incantation phone me <number>`, and `not-me` to undo it (S4.1).
4. **Limits a phone cannot pass:** it cannot switch multiplayer, disconnect, mark **This is me**, or change a setting (S7.6).
5. **For the security pair at ticket 3:** these limits are held by the skill's text alone, which is a route for outside text into a session; names are typed by others; every phone hears every spoken line and reads the newest 20 lines.

One phone at a time holds the mic (S6.7).

**Later:** the locked mode of S15.

## S10. Security and data

**A new boundary, for the owner (S14, question 1).** Today every request to the local web server comes from this computer (threat model, "A request to the local web server"). This adds **a device on the local network**, which the scope today does not hold. The threat model gets a sixth boundary, with these attackers and controls:

| From the In side | What they want | What stops them |
| --- | --- | --- |
| Any device on the network: a guest on the Wi-Fi, a television, a broken camera | Join and steer the chat, pass as the owner by a name, hear what it says, stop the service | **The join code** (S6.1): a device must have it, from the QR code or the PC's screen, and it is new at each `on`; anyone who has it joins with no press at the PC (S6.6). Names that would read as the owner's are refused (S6.1). What is left: the switch is off by default and turns on only at this computer (S4.1); it listens only on a Private network, checked every 30 seconds (S4.3); the band shows every join; each line names its phone and person, and only a phone the owner marked **This is me** speaks as the owner (S9); `off` disconnects everyone. Limits and timeouts (S7.4) hold against floods: one live socket ticket per phone, control frames of 125 bytes at most, pings counted in the rate |
| A website in any browser on the network, the phone's own included | Drive the page, read the chat's lines, open the mic | Exact Host and Origin, `SameSite=Strict`, both halves of the key, JSON alone, no framing (S7). The mic opens only on a press on the page itself |
| Someone on the network who reads or changes traffic | Hear one person, change what one device says or hears | TLS, with trust on first use at every warning (S5.3). A device in the path could take the join code, by serving a page that reads the address's `#` or the typed code, and, at a warning the person clicks past, both halves of a phone's key; with the key of a phone marked **This is me** it would speak as the owner. **Residual, for the owner (S14, question 2).** |
| A laptop that moves to another network | Listen where the premise does not hold | The checks of S4.2 and S4.3, again every 30 seconds and at each change of address |
| A model in the chat, steered by text it read | Switch multiplayer on, so that a client of its own joins | The commands count only typed at this computer, with no model turn (S4.1). **Residual, for the owner (question 1):** a model whose `status` call Claude Code lets through, or one with a shell, can pass for the mod: it can switch it on, read each phone's id and address, and mark a phone **This is me** (decision 518). It never gets the join code through the mod, so a client of its own still needs the code from the PC's page; a model that can read Claude Desktop's Browser pane while the popup is open there can read the code, as the residual below. **Residual, revision 6:** a model that can drive Claude Desktop's Browser pane, where the PC's page may be, can press the popup's toggle (S4.1), and read the join code while the popup is open. It adds little: a model that drives the pane already has stronger tools, as the shell above. Either way the conversation shows `Multiplayer is on` (S4.6), and the band shows `Multiplayer is on` in every chat |
| A lost phone, or one that has left | Talk as the owner, hear every spoken line, read the newest 20 lines | Off the network it reaches nothing. On it, it is any device (first row). It cannot start voice or open the PC's mic (S7.6) |
| A program of the owner's account, a steered model with a shell included | Unwrap the server key and send it off the machine | DPAPI holds against other accounts only. Residual, on the machine, as for the service's other files |

**Data that leaves the machine, for the owner (S14, question 1).** A phone is past the threat model's boundary "Data off the machine". New outward flows, to every joined phone, over TLS:

- the chat's spoken lines as sound, heard by the phone and anyone in its room;
- the newest 20 lines Claude said, as text on the page, which the phone's browser may keep in its tab snapshots;
- the page's address and the PC's `.local` name, in the phone's history and bookmarks, which the phone's maker may sync; the phone's page takes the join code off the address at once, but the browser and a camera or scanner app may already have kept the address with it, so the history may hold a code until the next `off` ends it;
- the PC's `.local` name, in the certificate, which any device on the network can read (mDNS already shows it);
- the join address and people's and phones' names, drawn in the mic band (P6: Remote Control does not draw it), in the `Multiplayer is on` note and in the replies of `/incantation phones`, which go to the model's provider; no phone's address and no join code goes there.

Inward: the phone's sound, passing through the service's memory to the listener, never to a file. `phones.json` holds people's and phones' names, addresses, times and key hashes. `phone-cert.json` holds when the certificate ends, its SHA-256, and a hash of the address and name it was made for, not the address or the name. The server key is wrapped by DPAPI. Nothing is sent past the local network, and nothing new goes into the files sessions load.

**Docs.** `docs/security/threat-model.md` gets the boundary above with its residuals, and the flows above under "Data off the machine". `docs/security/brigade.md` gets a section for the phone listener. `SECURITY.md` gets one line. A new ADR beside ADR 0021 says the Brigade service may listen on one private interface, only while the owner's switch is on.

**Notes, not built** (a guard names its attacker): a pipe that refuses remote clients by its own flags; an Origin that must equal the request's own Host rather than either of the two names. Each sits past a control that holds.

## S11. Probes, tickets and rollback

**Probes, with the owner, on their own phones, in a throwaway folder, with no code kept.** P1 and the transcription half of P5 ran on 2026-12-06 (Android only); P1b, P1c, the rest of P5, P3 and P6 were closed before ticket 1's review, and P4 runs before ticket 2. Their results are on GRIM-213. The session that runs them records each result on GRIM-213. An iPhone, if one is at hand, repeats P1 first.

| | Question | If not |
| --- | --- | --- |
| P1 | Past the warning of a self-signed certificate, is `isSecureContext` true and does `getUserMedia` give sound? Does the phone send `Sec-Fetch-Site` on a WebSocket upgrade? **P1b:** is the exception still kept after 8 days, a browser restart and a phone restart? **P1c:** do ordinary calls past the warning carry `Sec-Fetch-Site`? | **Android, Chrome, 2026-12-06: secure, mic at 48 kHz; the upgrade carried `Origin` but no `Sec-Fetch-Site`** (S7.2). **P1b:** Chrome keeps a click past the warning for 7 days (its source), so the warning comes back about weekly. iPhone: untested (S5.2) |
| P3 | Does the phone find `<pc>.local`? | The address alone, and `renew` after each change of address |
| P4 | Does the phone's sound, at 16 kHz, give Parakeet text as good as the PC's mic for ten sentences in a quiet room, and does the answer start within S8.6's 300 ms? | A higher rate up, resampled on the PC. If the budget fails, measure 20 ms frames first; WebRTC in the listener is the fallback, with its own security-pair round. Otherwise the budget comes back to the owner |
| P5 | Does the storage of S5.1 work: a PFX and passphrase wrapped by DPAPI, unwrapped by a PowerShell child to its raw standard output, served by Node, with no secret on a command line, in a temp file, in a transcript when PowerShell transcription is on, or in events 4103 or 4104 with Module Logging `*` and Script Block Logging on? | **Passed for transcription, 2026-12-06.** The event-log half is not run; the probe passed the passphrase to a cmdlet, which S5.1 now forbids |
| P6 | Which origin kind does `/incantation phone on` have when sent from a phone and through Remote Control? Does a press in the band work from Remote Control? | **2026-12-06:** typed at the PC, `composer`; from a phone through Remote Control, `bridge`; Remote Control does not draw the band. The gate of S4.1 holds as written |

**Tickets, in order,** each its own session, each with the standard review route and the security pair on its diff:

1. **The phone listener** (`brigade/service/phone.ts`, the mod's commands and band lines): the switch, the interface and Private checks, the certificate and its storage, the checks of S7, **Join** with its code and its names, the tag of S9.1, **This is me**, disconnecting and erasing, `phones.json`, the WebSocket, the QR button with its popup and an in-repo QR encoder in `brigade/voice/qr.js` with known-value tests. The popup goes on the PC's page only after GRIM-214's change to that page merges; the rest does not wait for it. No sound yet: a joined phone sees the page as the PC does. **Done when** claims 1 to 5, 8, 9, 11 and 13 (the parts with no sound) pass in `phone.test.mjs`, `phone-commands.test.ts`, `phone-band.test.tsx`, `qr.test.mjs` and `incantation-page.test.mjs`, with the interface reader, the profile reader and the origin injected. Claim 2 closes on P6's result.
2. **Sound**: the listener's `source` option and phone player, the pipe, the page's worklet and player, the mute when the phone is lost. **Done when** claims 6 and 7 pass, with a fake phone on the socket, and a fake-phone test times the pipe's part of claim 12 so a later change cannot slow it unseen. Claim 12 itself is measured on the owner's phone, in P4 and in ticket 3's live check.
3. **The docs of S10**, the skill's contract with the files made from it, and the live check with the owner. **Done when** claim 10 passes with the owner.

**Rollback.** `/incantation phone off` closes the port and changes nothing else. `/incantation phone erase` removes everything the feature keeps on the PC. A phone keeps its exception, the two halves of a key that no longer works, its history and bookmarks of the address, and a tab snapshot of up to 20 lines; the reply to `erase` says `Clear this site's data in each phone's browser.`

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, `athanor run scan -- skills/incantation`, and the tests of `brigade/service/web.test.mjs` and a new `brigade/service/phone.test.mjs`, which the check and CI run.

**Never:** a listener on `0.0.0.0`; the join code in a file, a log, the band, the note or a reply to the mod; a firewall rule that the service writes; a mic that opens with no press on its own device; the PC's mic opened from a phone; a heard word in the service or in a file; a key or passphrase in a file in the clear, an answer, a log, a command line or a transcript, but for the pipe's token in `run/phone` while one listener runs (S8.2).

## S12. The coupled decisions

The decisions above change each other: who serves the phone, the switch, the certificate, the address, connecting, where the key lives, the transport, the port and whose words count. They are laid out as an eagle-eye box, with this spec's set as chosen, presets for the main other routes, and an edge with a reason for each link. The box is attached to GRIM-213. It is a working surface: the decisions are kept here.

## S13. Claims

1. With the switch off, nothing listens on any address but `127.0.0.1`. With it on, the service listens on one Ethernet or Wi-Fi interface only, and only while Windows marks its network Private. When the profile, the interface or the address changes, the listener and its sockets close within 30 seconds. On a Public network, a virtual adapter or a port in use, nothing listens and the band says why.
2. Only a command with origin `composer`, or, to turn multiplayer on or off, the popup's toggle on the PC's own page (S4.1), switches multiplayer, disconnects, marks **This is me** or erases. The same command with origin `sdk` or `bridge`, or with a model turn, does nothing, and the model gets no turn for it. (A model that passes for the mod is the residual of S10.)
3. The certificate names this PC's `.local` name and address, and no other name, and no copy or key container of it is left in the store. No PFX or passphrase is in the state folder in the clear, on a PowerShell command line, or in a cmdlet's parameters. The page gives no steps about the certificate.
4. Without both halves of a joined phone's key, every call is refused but **Join**, which needs the join code of this `on` and no press at the PC, and answers only while the switch is on. A wrong or missing code is refused, and a new `on` ends the code before it. A WebSocket upgrade with the cookie alone, or a socket ticket used twice or after 30 seconds, is refused. A key unused for 90 days is refused.
5. A call with a wrong Host or Origin, or a wrong or missing `Sec-Fetch-Site` (if P1c holds), an upgrade with a wrong Host or Origin or without the cookie half or the socket ticket, a body that is not JSON, a frame that is unmasked, fragmented or over 64 KiB, or a call name that S7.6 does not list, is refused. A ninth connection, a third connection from one address before sign-in, or a third live socket from one address, is refused, so one address holds at most 4 (S7.4). A handshake or header that does not end in 10 seconds is closed. A control frame over 125 bytes is refused, and pings count toward the 64 KiB a second. No malformed request stops the service.
6. A joined phone talks to the chat that has voice on, and to no other, each line tagged as S9.1 says, and the chat's lines play on the phone. One listener runs on the PC, before and after.
7. When the phone leaves, closes, sends nothing for 5 seconds, or the service restarts, the listener mutes, and the PC's mic stays closed until the owner unmutes it at the PC. No call from a phone opens the PC's mic or starts voice.
8. No sound, key, passphrase, join code, heard word, device name, address or network name is in a file, an answer to `status`, a log or a run file, with four exceptions: the pipe's token is in `run/phone` while its listener runs, and is gone when it ends; `phones.json` holds people's and phones' names and addresses, and only what S6.4 names (`phone-cert.json` keeps only a hash of the address and name its certificate was made for); while the switch is on, `run/network` holds what every chat's band draws (S4.6): the join address, why nothing listens, when the certificate ends, and people's and phones' names, but no phone's address, id or key, and it is gone when the switch is off; and the answer to the Brigade mod's own `engine.phone` call, which only a Claude Code session's own mod gets and no lead tool reads, holds what `/incantation phones` needs (S6.2), and no join code. The last two exceptions are the lead's (decision 512). A joined phone's answers never hold the owner's heard lines of spec 0035.
9. A disconnected phone's key is refused at once, and its open socket closes; its person can join again while the switch is on. After `off`, no phone is joined. After `erase`, none of `phones.json`, `phones.json.bad`, the two blobs or the switch is on the PC.
10. Live, with the owner: they turn multiplayer on, scan the QR code, go past the warning, join from a phone, talk from it in another room, hear the answers there, and disconnect it. A second person joins with the code and no step at the PC, shows in the band, and their lines reach the session under their name.
11. With the switch off, the PC page and the PC mic do what spec 0028 says: its tests pass with only the **Multiplayer voice** button added to what the page shows.
12. From the end of what the owner says to the first sound of the answer, the phone path adds no more than 300 ms to the PC path on the same chat (S8.6), measured on the owner's phone (P4, claim 10).
13. The popup shows the warning of S4.6 before its toggle is turned on, and the QR code with the join code, and the join code as text, once it is on; the QR code reads back as the address with the code. The phone's page joins with the code from the address and takes it off the address, and asks for the code when the address has none. Turning multiplayer on by any route shows `Multiplayer is on` in every chat's band, and in the conversation of the chat that holds voice, as S4.6 says. `phone.ts` refuses the toggle's call, and a phone's page has no QR button. A line from a phone reaches the session as `[voice from <person> on "<phone>"]`, or with `Guest <n>`, never as plain `[voice]`; a name with any character outside letters, digits, spaces and hyphens, or `the owner`, `owner` or `you`, is refused; a "yes" from a phone not marked **This is me** is not taken as the owner's; a person with no name is asked `Who's speaking?` at **Use this phone**.

## S14. For the owner

1. **The local network as a boundary.** Is it all right to add it, and to send the chat's speech and lines to every joined phone, on these terms: off by default; only on one Wi-Fi or Ethernet network that Windows marks Private, checked every 30 seconds; anyone on it with the join code, which is new at each `on`, joins and works in the session, each line named, and only phones you mark **This is me** speak as you, by your rulings; the address and people's and phones' names in the band, the `Multiplayer is on` note and the replies of `/incantation phones`, which go to the model's provider, with no phone's address and no code; no device ever opens the PC's mic? And do you accept that a misled Claude with a shell, or whose `status` call is let through, could switch multiplayer on, read each phone's address and mark a phone as yours, but never get the code? Asked of you through the lead on 2026-12-06; your answer brought the join code (decision 521). **Ruled by you, yes, on these terms (decision 538):** "Yeah, I think that's pretty well secure enough and it follows standards like sunlight and moonshine."
2. **The certificate.** Ruled by you: nothing is installed on a phone, and version 1 goes past a self-signed warning, with trust on first use (S5.3), about once a week (P1b). A device in the network path, at a warning a person clicks past, could take the join code and a phone's key; with the key of a phone you marked **This is me**, it would speak as you. **Ruled by you, accepted for version 1 (decision 538):** "But either way, I accepted for version 1." A stronger check waits for later (S15).
3. **Multiplayer: whose words count.** Ruled by you: everyone who joins works in the session, and each line says who spoke (S9). Drafted: a phone line is never yours unless you marked that phone **This is me** at the PC, and a step that needs your yes waits for yours.
4. **A fixed port, all day while the switch is on.** Drafted: yes, so a phone keeps a bookmark. The other way is a new port and a new address at each start, with the address shown in the band.
5. **A PIN and a press at the PC, or open access.** Ruled by you: open access (S6.6), then in revision 7 a join code in the QR code, typed when the address has none, with no press at the PC (decision 521). **Allow** at the PC is later work, as a locked mode (S15).

## S15. Not in this version

macOS and Linux; a phone over the internet or a tunnel; a phone app; two phones heard at once; telling voices apart; starting voice from the phone; guests whose words count less (S9); the phone as the speaker while the PC keeps the mic.

**Later, after version 1 shows how the click-through goes:** an opt-in public certificate for an owner with a domain, from Let's Encrypt by DNS-01 through Cloudflare, so the phone sees no warning. It needs its own spec revision and security-pair round: a Cloudflare token on the PC, a send off the machine every 60 days, a router's DNS-rebind exception, the host name published for good in Certificate Transparency logs, and a public DNS record that shows the PC's private address.

**Later, the certificate pinned after pairing:** as Moonlight does, a phone keeps the certificate's SHA-256 when it joins and refuses another one afterwards, so a device in the path can act only at the first join (the owner, decision 538). A page cannot do it, since no browser API gives a page the certificate it was served with (S5.3); it needs its own spec revision.

**Later, a locked mode:** a PIN shown at the PC and a press of **Allow** for each device, as revisions 1 to 4 drafted, for an owner who wants only their own phones. With it, the certificate check: at each warning, the owner compares the first and last 8 groups of the certificate's SHA-256 in the browser's own certificate view with the band, before typing the PIN, with the steps for each browser in the band, not the page; without it, a device in the path at a warning can read the PIN.

Signed: voice-213
