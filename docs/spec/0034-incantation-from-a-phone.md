# Spec: Incantation from a phone on the same network

Status: Draft, revision 1. Nothing is built until the owner approves this spec.

Request: GRIM-213. An idea from the owner, said by voice on 2026-12-06, as the item that the head-chef lead wrote for them says: open the Incantation page on a phone on the same Wi-Fi and talk to the chat from there. The voice keeps running on the PC, and the phone brings only the microphone and the speaker. The owner's premise, from the same item: the private network is trusted, as for a printer, a media server or a game server at home. The lead option is PIN pairing, as Moonlight pairs with Sunshine. "Multiplayer", where several paired people talk to the same agent, is an open question.

It changes [spec 0028](0028-voice-page-in-a-browser.md): S2's "the page opens no mic", S8's "Never: a mic that the page opens", and S10's "a phone". It uses the sign-in of [spec 0021](0021-brigade-panel-browser.md), S3, with a second kind of sign-in (S5). What it does not name stays as it is there.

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

**Objective.** The owner switches on phone access at the PC, pairs a phone once with a PIN, and from then on opens the Incantation page on that phone, talks to the chat, and hears it answer. Recognition and speech stay on the PC.

**What the owner does.**

1. Types `/incantation phone on` at the PC. The mic band shows the address to open on the phone, and **Pair a phone**.
2. On the phone, installs the PC's certificate once (S5), then opens the address.
3. Presses **Pair a phone** in the band. The band shows a PIN for 2 minutes. The owner types it on the phone, with a name for the phone.
4. From then on: opens the page on the phone, presses **Use this phone**, and talks. The chat's lines play on the phone.
5. Types `/incantation phone off`, or forgets a phone with `/incantation phones`.

**Driver.** The owner's premise, a trusted home network, with the least new code that keeps the owner's words the owner's. **Trade-offs:** interaction capability against security, on two points. The certificate is installed by hand once per phone (S5), because a phone opens its mic only on a secure page. A guest's words count less than the owner's (S9), because only the owner's words are instructions today.

## S2. What the spike found

**Today.** Everything that hears and speaks runs on the PC:

- The listener (`skills/incantation/scripts/listen.mjs`) reads the mic through ffmpeg as 16 kHz mono 16-bit samples on a pipe. Parakeet hears them in the same Node process, a Python worker finds the end of a turn, and Phonon speaks in a second Python worker. The player plays a WAV on the PC's own output. An echo stack takes what the speaker plays out of what the mic hears.
- The Incantation page (spec 0028) is served by the Brigade service on `127.0.0.1`, on a new port for each link, over plain HTTP. It answers five calls and opens no mic.
- No code or doc in the repo has a LAN listener, TLS, a certificate or a pairing.

**The two seams.** The mic is a child process's output pipe, and the player is an object with `play(wav)` that the listener already takes as an option. A phone can stand in at both places without a change to recognition or speech.

**What a phone needs.** A phone's browser opens the mic only on a secure page. `localhost` is secure, but the PC's address on the network is not, so the page needs HTTPS with a certificate the phone trusts.

| | Question | Result |
| --- | --- | --- |
| M1 | Can Windows make a CA with name constraints, and a server certificate signed by it, with no new dependency? Can Node serve that certificate? | **Yes, measured on 2026-12-06** on Windows 11 with Node 24.22. `New-SelfSignedCertificate` made an ECDSA P-256 CA limited to one `.local` name and one IP address, and a server certificate signed by it. The CA's key was then deleted. Node's `https` served the certificate from a PFX, and a client that trusted only the CA accepted the chain. The probe left no certificate in the store |
| M2 | Is a page that the owner opened past a certificate warning a secure page, with a mic, on iPhone Safari and on Android Chrome? | Not measured: it needs the owner's phones (P1). The sources found do not agree |
| M3 | Do iPhone and Android trust a root the owner installs, and do they honour its name constraints? | Partly sourced. iPhone: a root in a profile is trusted only after **Settings › General › About › Certificate Trust Settings**, and iOS 18 had a bug that hid it ([Apple](https://support.apple.com/102390)). Android: Chrome trusts a user-installed root, by user reports. Name constraints on a user root: not settled for either. P2 measures it |

## S3. The shape

```mermaid
flowchart LR
  phone["Phone browser<br/>page, mic, speaker"]
  svc["Brigade service<br/>phone listener, HTTPS"]
  lis["Listener in the chat<br/>Parakeet, Phonon"]
  chat["Claude Code chat"]
  phone -- "samples up, WAV down<br/>one WebSocket, TLS" --> svc
  svc -- "named pipe" --> lis
  lis -- "the relay, as today" --> chat
```

1. **The Brigade service serves the phone**, on a second listener beside the page of spec 0028, in a new file `brigade/service/phone.ts`. It holds the certificate, the pairings and the checks. One place signs in and checks every request, for the PC page and the phone page alike.
2. **The listener stays the only thing that hears.** It gets a new mic source, `phone`, which reads samples from a named pipe that it opens itself, in place of ffmpeg. It gets a new player that sends each WAV back the same way. Recognition, turn ends, speech and the relay do not change.
3. **The page is the same page** as in spec 0028 (`page.js`, `page.css`), with one more part for a phone: **Use this phone**, the PIN form, and the code that takes the mic.
4. **Words stay where they are.** Samples and WAVs pass through the service's memory and are never written. Heard words are made in the listener alone, as today. Spec 0028's rule "no heard word in the service" stands. Its rule "no mic that the page opens" changes: a phone page may open the phone's mic, and only after the owner's press on that phone.

## S4. The LAN switch and the listener

1. **Off by default.** `/incantation phone on` and `off`, typed at this computer, switch it. A typed command counts only with the origin that spec 0028 S5 names for a command typed here, never from a phone, Remote Control or a hosting app's other device. The model cannot switch it. `$.store` keeps the switch.
2. **Only on a private network.** At `on`, and each time the service starts with the switch on, the service reads the network profile of the interface it would listen on (`Get-NetConnectionProfile`). It listens only when that profile is **Private**. On a Public or Domain profile, or when the profile cannot be read, it does not listen, and the band says: `Phone access is on, but this network is not marked Private in Windows. Nothing listens.` This turns the owner's premise, "a network the person has secured", into a check that Windows already has.
3. **One address, one port.** It listens on the address of that one interface, never on `0.0.0.0`, and on a fixed port that the owner can change (default `47613`), so a phone can keep a bookmark. A fixed port listens all day while the switch is on, which spec 0028 S6 left out. Here it is the price of a phone that finds the page again.
4. **The firewall is the owner's.** The first time Node listens on the network, Windows asks the owner whether to allow it. The service never adds or changes a firewall rule. The band says which box to tick: **Private networks** only.
5. **Windows only**, as for the page today.

## S5. The certificate

1. **A one-time CA.** At the first `on`, the service runs `New-SelfSignedCertificate` (M1) twice: a CA with name constraints that allow only this PC's `.local` name and its current address, then a server certificate signed by it with those two names, for 397 days. It then **deletes the CA's private key.** The CA can then vouch for this one certificate and for no other site, even if the PC is later broken into. The server certificate and its key are kept in the service's state folder, the key protected by Windows (DPAPI), never in a file that sessions read.
2. **Installed once per phone.** The band offers the CA file and its short fingerprint. The phone downloads it from `http://<address>:<port>/ca` (the one plain-HTTP answer, which serves only that file), and the owner installs it: on iPhone a profile, then full trust in Certificate Trust Settings; on Android **Install a certificate › CA certificate**. The owner compares the fingerprint on the phone with the one in the band before trusting it. The band and the page give the steps for each phone.
3. **A new address means a new certificate.** When the PC's address changes, the page still works by the `.local` name if the phone finds it (P3). When it does not, the owner runs `/incantation phone renew`, which makes a new CA and certificate as in point 1, and installs the new CA on each phone. The band says so when the address in use is not in the certificate.
4. **Rejected: a click past the warning** with a plain self-signed certificate. It may not give a secure page on every phone (M2), it asks the owner to click past a warning each time, and it teaches that a warning is to be clicked past. If P1 shows that it works on both phones, S14 question 2 asks the owner whether to offer it as a quick way to try the feature.
5. **Rejected: a public certificate** for a domain that points at the PC. It needs a domain, an account with a certificate authority and a send off the machine. grimoire runs nothing on a server.

## S6. Pairing, and forgetting a phone

1. **Pairing opens only from the PC.** **Pair a phone** in the band, or `/incantation pair` typed at this computer, opens a window of 2 minutes. Outside that window the page's PIN form is refused, so a device that is only on the network can never try a PIN.
2. **The PIN** is 6 digits from `randomInt`, shown in the band and never given to the model or written to a file. The phone sends it once with a name of up to 32 characters. The service compares it in constant time. Five wrong tries close the window. One right try closes it too.
3. **The role.** Before the PIN shows, the band asks: **Mine** or **A guest**. Version 1 builds **Mine** alone (S9).
4. **What the phone keeps.** A device key of 256 bits, in a cookie with `Secure`, `HttpOnly`, `SameSite=Strict` and `Path=/`, for 90 days from its last use. No script on the page can read it.
5. **What the PC keeps.** `phones.json` in the service's state folder: for each phone its name, role, the SHA-256 of its key, when it was paired and when it was last seen. No key and no PIN.
6. **Forgetting.** `/incantation phones` lists the paired phones in the band, each with **Forget**. `/incantation phone off` keeps the pairings and closes the port. `/incantation phone forget-all` forgets every phone. A forgotten phone's open socket closes at once.
7. **One phone at a time holds the mic** (S8). The page of a second paired phone shows who holds it, and **Use this phone** takes it over.

## S7. Checks on every request

Spec 0021's checks, made for a network:

1. **Host:** exactly `<.local name>:<port>` or `<address>:<port>`, the two names in the certificate. Anything else gets 403. This stops a website that rebinds its own name to the PC's address.
2. **Origin:** exactly `https://` and one of those two, and `Sec-Fetch-Site: same-origin`, on every call and on the WebSocket's upgrade. This stops a page of another site, in any browser on the network, from driving it.
3. **Sign-in:** every call and the upgrade need a paired phone's cookie. The PIN call needs an open window. The CA file needs nothing, and is the only answer on plain HTTP.
4. **JSON alone**, at most 64 KiB, for calls. On the socket, one frame at most 64 KiB, and a phone that sends more than 64 KiB of samples a second is cut off.
5. **The page** keeps its policy: only its own script and style by hash, and here also `frame-ancestors 'none'`.
6. **The calls** are spec 0028's five, `phone_pair`, `phone_take` and `phone_leave`. Every other name is refused.

## S8. Sound

1. **The mic opens on the phone only on the owner's press** of **Use this phone**, with the browser's own echo canceller and noise suppression on. The page turns the sound into 16 kHz mono 16-bit samples, as ffmpeg does today, and sends them in frames of 100 ms.
2. **One WebSocket** carries samples up and WAVs down. Node has no WebSocket server, so `phone.ts` gets a small one on `node:http`'s upgrade, for binary frames and close alone, with no dependency. The service checks the upgrade as in S7 before it reads a single frame.
3. **The listener switches source.** When a phone takes the mic, the listener stops ffmpeg and reads the pipe, and its player sends WAVs back. When the phone leaves, closes or is lost for 5 seconds, the listener **mutes**, and the band says: `The phone left. Unmute here to use this PC's mic.` The PC's mic never opens by itself.
4. **The echo stack** of the PC is off while the phone holds the mic. The phone's browser takes out what the phone plays.
5. **Mute, Mute voice and Stop** on the phone do what they do on the PC page.

## S9. Whose words count, and multiplayer

**Today** only the owner's words are instructions, in the pact and in Incantation's rules. Heard speech comes into the chat through the relay as a `[voice]` message, in the person's role. The listener cannot tell one voice from another: whoever speaks into the PC's mic counts as the owner, as room talk does today.

**Version 1: only the owner's phones.** A phone paired as **Mine** is a second mic of the owner. Its speech comes in as `[voice]`, as from the PC. This adds no new person: it moves the owner's mic.

**Multiplayer, drafted for a later version, and built only after its own security review:**

1. A phone paired as **A guest** sends its speech as `[voice guest <name>]`. The skill's rules say it is another person's words, and never the owner's.
2. The agent may answer a guest, explain, and take a step that the owner's own rules already allow with no yes. A step that needs a yes is asked of the owner, by name, and a guest's "yes" never counts.
3. A guest cannot switch phone access, pair, forget, or change a setting.
4. One person talks at a time. The listener holds one recognizer, so the phone that holds the mic is the one heard, and another phone takes it with **Use this phone**.

Whoever speaks into the owner's own phone counts as the owner, as at the PC today. A friend who borrows it is the owner's choice.

## S10. Security and data

**A new boundary, for the owner (S14, question 1).** Today every request to the local web server comes from this computer (threat model, "A request to the local web server"). This adds **a device on the local network**, which the scope today does not hold. The threat model gets a sixth boundary, with these attackers and controls:

| From the In side | What they want | What stops them |
| --- | --- | --- |
| A device on the network that is not paired: a guest on the Wi-Fi, a television, a broken camera | Talk to the chat, hear what it says, or guess a PIN | No call but the CA file and the PIN form answers without a paired cookie. The PIN form answers only in a 2-minute window that the owner opened at the PC, and five wrong tries close it (S6) |
| A website in any browser on the network, the phone's own included | Drive the page, read the chat's lines, open the mic | Exact Host and Origin, `SameSite=Strict`, JSON alone, no framing (S7). The mic opens only on a press on the page itself |
| Someone on the network who reads or changes traffic | Hear the owner, or put words in | TLS with a certificate the phone trusts, from a CA whose key is gone (S5) |
| Someone who swaps the CA file on its plain-HTTP download | Have the phone trust their CA | The owner compares the fingerprint in the band before trusting it (S5.2). The residual is an owner who does not compare |
| A model in the chat | Pair a phone, switch the port on, see the PIN | The switch and pairing count only typed at this computer or pressed in the band. The PIN is in the band only, never in an answer, a file or a transcript |
| A stolen or lost paired phone | Talk as the owner | **Forget** at the PC. Until then it can talk, on the home network only. Accepted with question 1 |

**Data.** New: the phone's sound and the chat's spoken WAVs cross the network, over TLS, and pass through the service's memory, never to a file. `phones.json` holds names, roles, times and key hashes. The server key is protected by Windows. Nothing is sent off the network, and nothing new goes into the files sessions load.

**Docs.** `docs/security/threat-model.md` gets the boundary above and its residual. `docs/security/brigade.md` gets a section for the phone listener. `SECURITY.md` gets one line. ADR 0021 gets a new ADR beside it: the Brigade service may listen on one private interface, only while the owner's switch is on.

## S11. Probes, tickets and rollback

**Probes with the owner, before ticket 1,** on their own phones, in a throwaway folder, with no code kept:

| | Question | If not |
| --- | --- | --- |
| P1 | Past the warning of a plain self-signed certificate, is `isSecureContext` true and does `getUserMedia` give sound, on the owner's iPhone in Safari and Android in Chrome? | Point 4 of S5 stays rejected, and question 2 falls away |
| P2 | With the probe CA of M1 installed and trusted, does the phone accept the server certificate by address and by `.local` name? Does it refuse a certificate for another name signed by the same CA? | Without the first, S5 fails and the spec goes back to Design. Without the second, name constraints are not relied on; deleting the CA's key still holds |
| P3 | Does the phone find `<pc>.local`? | The address alone, and `renew` after each change of address |
| P4 | Does the phone's sound, at 16 kHz, give Parakeet text as good as the PC's mic, in a quiet room, for ten sentences? | A higher rate up, resampled on the PC |

**Tickets, in order,** each its own session, each with the standard review route and the security pair on its diff:

1. **The phone listener** (`brigade/service/phone.ts`): the switch, the Private check, the certificate, the CA download, the checks of S7, pairing and forgetting, `phones.json`, the WebSocket. No sound yet: a paired phone sees the page as the PC does.
2. **Sound**: the listener's `phone` source and player, the named pipe, the page's mic and player, the mute when the phone is lost.
3. **The docs of S10**, the skill's contract with the files made from it, and the live check with the owner (claim 10).
4. **Multiplayer**, only after the owner's ruling on question 3 and its own security review, with a spec revision.

**Rollback.** `/incantation phone off` closes the port and changes nothing else. Removing the feature leaves `phones.json` and the certificate in the state folder; `forget-all` and `renew` cover them, and the CA stays on a phone until the owner removes it there.

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, `athanor run scan -- skills/incantation`, and the tests of `brigade/service/web.test.mjs` and a new `phone.test.mjs`.

**Never:** a listener on `0.0.0.0`; a firewall rule that the service writes; a mic that opens with no press on its own device; a heard word in the service or in a file; a PIN or a key in a file, an answer or a transcript; a CA key kept after it signed.

## S12. The coupled decisions

The decisions above change each other: who serves the phone, the certificate, the address, pairing, where the key lives, the transport, the LAN switch and whose words count. They are laid out as an eagle-eye box, with this spec's set as chosen, presets for the main other routes, and an edge with a reason for each link. The box is in the record on GRIM-213. It is a working surface: the decisions are kept here.

## S13. Claims

1. With the switch off, nothing listens on any address but `127.0.0.1`. With it on, the service listens on one interface only, and only when Windows marks its network Private; on a Public network nothing listens and the band says why.
2. Only a command typed at this computer, or a press in the band, switches phone access, opens pairing or forgets a phone. The same command from a phone, from Remote Control or from the model does nothing.
3. The CA's private key is gone after the certificate is made. The certificate names this PC's `.local` name and address, and no other name.
4. Without a paired cookie, every call but the CA file and an in-window PIN is refused. A PIN sent with no open window is refused, and five wrong tries close the window.
5. A request with a wrong Host, a wrong Origin, a wrong `Sec-Fetch-Site`, a body that is not JSON, or a frame over 64 KiB is refused, and so is every call name that S7 does not list.
6. A paired phone talks to the chat, and the chat's lines play on the phone, with one listener on the PC, before and after.
7. When the phone leaves or is lost for 5 seconds, the listener mutes, and the PC's mic stays closed until the owner unmutes it.
8. No sound, PIN, key or heard word is in a file, an answer or a log. `phones.json` holds only what S6.5 names.
9. A forgotten phone is refused at once, and its open socket closes.
10. Live, with the owner: they switch it on, pair a phone, talk from it in another room, hear the answers there, and forget it.

## S14. For the owner

1. **Is it all right to add the local network as a boundary,** on these terms: off by default, only on a network Windows marks Private, only paired phones, a phone you lose can talk until you forget it at the PC? Drafted: yes. The other way is a phone through a tunnel to `127.0.0.1`, which needs an app on the phone.
2. **Installing the certificate once per phone,** with about six taps on an iPhone. Drafted: yes, the one-time CA of S5. If P1 passes, a quick try past the warning can be offered too, with a warning about the warning.
3. **Multiplayer: whose words count.** Drafted: version 1 has only your phones. A later version adds guests, whose words the agent answers but never takes as yours; a step that needs a yes is asked of you. The other ways: a guest's words count as yours, or no guests at all.
4. **A fixed port, all day while the switch is on.** Drafted: yes, so a phone keeps a bookmark. The other way is a new port and a new address at each start, with the address shown in the band.

## S15. Not in this version

macOS and Linux; a phone over the internet or a tunnel; a phone app; two phones heard at once; telling voices apart; starting voice from the phone with no chat open; guests (S9, a later version); a QR code for the address; the phone as the speaker while the PC keeps the mic.

Signed: voice-213
