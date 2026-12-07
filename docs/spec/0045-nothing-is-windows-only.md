# Spec: Nothing is Windows only

Status: Draft, revision 3, 2026-12-07. Revision 2 took in the first round of the spec pair and the security pair; each finding and what was done with it are on GRIM-279. Revision 1's six picks are the session's, accepted by the head-chef lead (decision 758). Revision 3 records the lead's level-3 picks on S11 questions 1, 2 and 3, accepted as written (decision 762). Both decisions are flagged to the owner, not yet the owner's words. Every ticket waits for PRs 889, 891 and 892 to land, since they change the same files (S9).

Request: GRIM-279. The owner, 2026-12-07: "nothing should be windows only, please fix it". The item asks for an inventory of every Windows-only gate in grimoire's code, specs and docs, with the reason each gives, and a port of each, with tests on all three CI jobs. A reason that guards against other accounts on the same machine is out of the threat model's scope (decision 748). The Brigade panel in a browser is opened up on macOS and Linux in PR 891 (GRIM-269, decision 756), not here.

It changes [spec 0034](0034-incantation-from-a-phone.md): S4.2's network checks, S4.4's lines, S4.7's firewall, S4.8's "Windows only", S5.1's certificate, S7.8's list of what stays out of the log, and S10's rows for a laptop that moves and for the server key. It changes [spec 0044](0044-incantation-hears-through-the-page.md), S8.3 and S14: the phone listener no longer stays Windows only. What it does not name stays as it is there. On Windows nothing a person sees changes (claim 9).

Route: Thorough, on the sensitive route. The phone listener's network check decides where a device may join with the join code, which matches the label "auth" of the owner's sensitive list, and its certificate and key match "crypto". The spec pair and the security pair read this spec, and the security pair reads each ticket's diff.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. Today: every Windows-only gate](#s2-today-every-windows-only-gate)
- [S3. The shape](#s3-the-shape)
- [S4. The network, off Windows](#s4-the-network-off-windows)
- [S5. The certificate, off Windows](#s5-the-certificate-off-windows)
- [S6. Words, the firewall and the docs](#s6-words-the-firewall-and-the-docs)
- [S7. Security and data](#s7-security-and-data)
- [S8. The live check](#s8-the-live-check)
- [S9. Tickets, checks and rollback](#s9-tickets-checks-and-rollback)
- [S10. Claims](#s10-claims)
- [S11. For the owner](#s11-for-the-owner)
- [S12. Not in this version](#s12-not-in-this-version)

<!-- /toc -->

## S1. What it is for

**Objective.** No grimoire feature refuses on macOS or Linux. After PR 891, one still does: joining from a phone, and with it multiplayer (spec 0034). On a Mac or a Linux computer, the owner turns on **Multiplayer voice** in the popup, as on Windows, and a phone on the same Wi-Fi joins with the QR code.

**What the owner does.** On Windows, nothing new. On macOS and Linux, the first time multiplayer is on for a network, the popup shows that network and asks whether it is their own, and they press **This is my network** once (S4.4). If the computer's firewall asks about Node, or blocks the port, the band says what to allow and what that allow covers (S6.2).

**Driver.** The owner's words above. **Trade-offs:**

- **Security against interaction capability.** Windows has a network profile, Private or Public, that the owner already set; macOS and Linux have none. Grimoire keeps its own mark of the owner's networks, one press per network, so the listener still listens only where the owner said the network is theirs (S4.4).
- **Maintainability against reversibility.** Windows keeps its PowerShell network read and its `New-SelfSignedCertificate` and DPAPI certificate, untouched but for the fixed path and environment of S3.4. One Node path for all three OSes would be less code, but it changes a reviewed crypto surface that works; the cheaper to reverse wins, and a later item may fold Windows in (S12).
- **Security against flexibility.** Off Windows the server key is a file only the account can read, not a wrapped blob. DPAPI holds against other accounts only, which decision 748 puts out of scope; the Keychain and libsecret hold no better against the owner's own programs, and libsecret is missing on a computer with no desktop (S5.3). What a plain file adds is the key in a backup, which S5.3 narrows on the Mac and S11 puts to the owner.

## S2. Today: every Windows-only gate

The sweep read every `process.platform` check, every "Windows only" line, and every spec that scopes to Windows, on `main` at `fabf94fa` and on the heads of PRs 889, 891 and 892.

| Gate | Where | Reason it gives | In this spec |
| --- | --- | --- | --- |
| Joining from a phone, and multiplayer | `brigade/service/phone-network.ts` (`readNetwork` answers `unsupported` off Windows), `phone-certificate.ts`, `brigade/mic-view.ts` and `brigade/voice/multiplayer.js` (`Multiplayer works on Windows only for now.`), spec 0034 S4.8, spec 0044 S8.3 and S14 | The network checks and the certificate use Windows' own tools | **Yes**: S4 to S6 |
| The Brigade panel in a browser, and the shared view that rides on it | `brigade/service/words.ts` (`The browser panel works on Windows only for now.`), ADR 0021, spec 0021 S3.5, spec 0032 point 1; and in the docs, `README.md` (the panel's sections), `docs/security/brigade.md` ("drawn on Windows alone") | Another account could read the link from the opener's command line | No: PR 891 (decision 756) updates each. Ticket 3 checks, once PR 891 has landed, that no doc still scopes the panel to Windows (claim 11) |
| The Incantation page | `brigade/voice/browser.ts`, `brigade/service/web.ts`, spec 0028 S5.4; `skills/incantation/README.md` (`/incantation browser`, "Claude Code on Windows") | As the panel | No: PR 891 (spec 0044, claims 2 and 10), checked by claim 11 as above |
| The echo loopback reference | `skills/incantation/scripts/echo.mjs` (`makeLoopback`), `engines/loopback.ps1` | Windows' loopback capture | No: it does not refuse. Off Windows the echo canceller takes the player's samples as its reference, and spec 0044 (Q2) retires the echo stack once the page path holds |
| The recorder of Claude Code's answers | `scripts/record-brigade-stats.mjs` | Its recording was made on Windows, and the tests are built on it | No: a maintainer's tool, not a feature |
| A Codex member's chat in the Codex app | `brigade/service/opener.ts` (`canOpenApp`) | Linux has no Codex app | No: a limit of the OS |
| The junction test case | `CONTRIBUTING.md` | Junctions exist only on Windows | No: a limit of the OS |

Everything else the sweep found picks a per-OS form and works on each: the service's pipe or socket, the phone pipe, paths, case folding, ffmpeg's capture rows, the player, the runtime, the dip. Lines that say a thing was **tested** or **measured** on Windows only, such as the `"monitor of"` skip in `skills/incantation/README.md` and the recorder's row in `docs/security/brigade.md`, report coverage, not a gate, and stay as they are.

## S3. The shape

1. **Two seams, one new form each.** `openPhoneAccess` (`brigade/service/phone.ts`) already takes `readNetwork` and a `Certificate`. The service (`service.ts`) picks the Windows form on `win32`, as today, and the new form on `darwin` and `linux`.
2. **What the reader answers.** `readNetwork` gains a second form of answer off Windows: `{ address, name, prefix, mark }` for a network that may be listened on, or a refusal, where `unmarked` carries the `mark` of the network that was read. `mark` is computed in `phone-network.ts` from the raw read (S4.3) and is checked there against the marks that `phone-networks.json` holds, which the reader is handed as a function, `isMarked(mark)`, by `service.ts`. The mark goes into no answer, log or line (S7); `phone.ts` uses it only to compare one read with the next and to keep a new one at the press (S4.4). On Windows the answer stays `{ address, name }` and the Private profile decides, as today.
3. **What `phone.ts` changes.** The `Why` type gains `unmarked` and `shared` (S4.3). The recheck closes the listener when the mark or the prefix changes, not only the address and the name. Off Windows, a connection whose remote address is outside the interface's own subnet (`address/prefix`) is closed before TLS, so the listener answers only devices on the marked network itself (S7). `voice_multiplayer` gains one act, `{ trust: true }` (S4.4), answered in `brigade/voice/browser.ts` beside the toggle; the phone's copy of the page is already refused `voice_multiplayer`, so the PC page's names stay as many as they are.
4. **No new dependency and no new program.** Linux reads files under `/proc` and `/sys` and sends one UDP datagram. macOS runs four programs that ship with it, by full path (S4.2), and one more for the backup (S5.3). The certificate is made with `node:crypto` and a short DER writer in the repo (S5.1). Grimoire has no npm dependency today, and adds none.
5. **Another OS** (`freebsd`, `aix` and the rest, where Claude Code does not run) still answers `unsupported`, with the line `Multiplayer works on Windows, macOS and Linux.`
6. **Every program by a fixed path and a fixed environment.** On Windows, both PowerShell calls run `powershell.exe` from the system's own folder, `systemFolder()`, with the environment `windowsEnv()` gives, as the openers of PR 891 do (`brigade/service/opener.ts`). On macOS, each program runs by its full path, with no shell, a 5-second timeout and the environment `unixEnv()` gives (PR 891), never the service's.

## S4. The network, off Windows

Spec 0034 S4.2 holds, with the same outcome on every OS: one interface, the default route of the lowest metric, an Ethernet or Wi-Fi adapter that is not virtual, its IPv4 address, this computer's name, and a network the owner has said is theirs. Each failure gives the reason Windows gives for it. Each reader catches every error itself and answers a reason; no program's output or error text, gateway address, hardware address, interface name, host name or mark goes into a log, an answer or a refusal (spec 0034, S7.8, which this extends to the network read on every OS).

1. **Linux, with no child.**
   - The default routes are the rows of `/proc/net/route` with destination and mask `00000000` and the flag `RTF_UP`; the lowest metric wins. None, or two at that metric, or one with no gateway: `adapter`.
   - The adapter counts when `/sys/class/net/<if>/type` is `1` (Ethernet framing), `/sys/class/net/<if>/device` exists (a physical device), and `/sys/class/net/<if>/bridge` does not. A VPN or tunnel (`tun`, `wg`), a bridge, a container's `veth` and a VM's virtual adapter fail one of these: `adapter`.
   - **One physical link.** Any other interface that passes the test above and is up with an IPv4 address: `adapter`. A second network on another cable or radio could reach the listener's address through that link (S7).
   - The address and its prefix are the interface's first IPv4 address in `os.networkInterfaces()` and its netmask.
   - **The gateway's hardware address.** The reader first sends one empty UDP datagram to the gateway's port 9, which makes the system resolve the gateway's hardware address, then reads its complete row (flags `0x2`) in `/proc/net/arp`. No complete row within 1 second: `unread`, and no mark is computed.
   - The name is `os.hostname()` up to its first dot, through `localNameOf`. Avahi publishes that name as `<name>.local`.
2. **macOS, with four programs.**
   - `/sbin/route -n get default` gives the interface and the gateway. No answer, or no gateway: `adapter`.
   - `/usr/sbin/networksetup -listallhardwareports` lists the hardware ports with their devices. The adapter counts when its device is listed and named `en` and a number; `bridge`, `utun`, `awdl`, `llw` and every other device name fail. The decision reads device names only, never a port's display name, which macOS translates. A second listed `en` device that is up with an IPv4 address (`os.networkInterfaces()`): `adapter`, as on Linux.
   - `/usr/sbin/arp -n <gateway>` gives the gateway's hardware address, after the same UDP datagram as on Linux. The gateway is the IPv4 address that `route` printed, checked against the IPv4 pattern before it goes on the command line. `(incomplete)`, `no entry` or no address: `unread`, and no mark is computed.
   - `/usr/sbin/scutil --get LocalHostName` gives the name that Bonjour publishes, through `localNameOf`.
   - Any program that fails, times out or prints what does not parse: `unread`.
3. **The mark.**
   - The mark of a network is `scrypt` of `<interface>\n<gateway hardware address>\n<gateway address>\n<prefix>`, the hardware address lower case, with the salt that `phone-networks.json` keeps: 16 random bytes, made with the file. A café's network has another gateway, so another mark.
   - **A shared gateway address cannot be marked.** A gateway hardware address that many networks share by design gives the reason `shared`, and nothing listens: a multicast address, VRRP's `00:00:5e:00:01:xx` and `00:00:5e:00:02:xx`, HSRP's `00:00:0c:07:ac:xx` and `00:00:0c:9f:fx:xx`, and GLBP's `00:07:b4:xx:xx:xx`. The line: `This network's router uses an address that many networks share, so it cannot be marked as yours, and nothing listens.`
   - `phone-networks.json` holds the salt and the marks the owner has given, newest last, at most 32, with no times; a 33rd drops the oldest.
   - The network's mark is not kept: the reason `unmarked`, and nothing listens. The band says `This network is not marked as yours, so nothing listens. Press This is my network in the Multiplayer popup on this computer, or type /incantation phone trust.`
4. **The press.**
   - With the reason `unmarked`, the popup shows, above the toggle's warning, the network it would mark, as `<interface>, router <gateway address>`, the line `Only press this on your own network, as you would mark it Private on Windows.`, and the button **This is my network**. That network's interface and gateway address are drawn on the PC's page alone; they go into no band line, reply or answer a model is sent.
   - The press is `voice_multiplayer` with `{ trust: true }`, from the PC's own page on `127.0.0.1` behind its sign-in. The phone's copy of the page is refused `voice_multiplayer`, as today (spec 0034, S4.1). The service reads the network again at the press; when that read is `unmarked`, it keeps that read's mark and runs the check at once; any other answer is refused with its reason's line, and no mark is kept.
   - `/incantation phone trust` does the same. It is answered by the mod itself, with no model turn, and counts only with the origin kind `composer`, through `mayCommand`, as `on` does. Its reply says `This network is marked as yours. /incantation phone erase forgets every network you marked.`
   - The answer to the press and the reply carry the reason alone, never the mark, the interface, an address or a count of marks; so do `status` and the band.
   - `/incantation phone erase` removes `phone-networks.json`; `off` keeps it.
5. **Checked again.** S4.3 of spec 0034 holds: every 30 seconds and at each change of address, the service reads the network again, and when the interface, its address, its prefix or its mark changes, it closes the listener and every socket at once (S3.3). A laptop that moves to another network closes the port within 30 seconds, and nothing listens there until the owner presses **This is my network** on that network.

## S5. The certificate, off Windows

Spec 0034 S5 holds: a self-signed certificate, nothing installed on a phone, trust on first use at each warning, `renew` for a new address, the band's line from 30 days before it ends.

1. **Made in Node.** At the first `on`, and at `renew`, the service makes an ECDSA P-256 key with `crypto.generateKeyPairSync`, and writes the certificate's DER itself: version 3; a random 16-byte serial with its top bit cleared, so the INTEGER is positive with no leading zero; subject and issuer `CN=<name>.local`; from one hour before now for 397 days; the key's SPKI as Node exports it; and the extensions the Windows one has: Subject Alternative Name (`DNS:<name>.local`, `IP:<address>`), Extended Key Usage `serverAuth`, and Key Usage `digitalSignature`, marked critical. It is signed with `crypto.sign('sha256', …)`. The DER writer is one module, `brigade/service/x509.ts`, that writes only these fields.
2. **Checked before it is kept.** `new X509Certificate(der)` parses it, `verify` passes with its own public key, `checkHost` and `checkIP` pass for the name and the address, `serialNumber`'s first hex digit is below 8, and `validTo` is 397 days on. Any other result: no file is kept, and the reason is `certificate`.
3. **Kept.**
   - `phone-key.pem` (PKCS#8): written to `phone-key.pem.new` with mode `0600` and the flag `wx`, then renamed into place. When the write or the rename fails, `phone-key.pem.new` is removed, and the reason is `certificate`.
   - `phone-cert.pem`, and `phone-cert.json` with the same facts as on Windows: when it ends, its SHA-256, and the hash of the address and name it was made for.
   - **Out of Time Machine.** On macOS, after the rename, `/usr/bin/tmutil addexclusion <phone-key.pem>` (the sticky form, by full path, with S3.6's environment) keeps the key out of later backups. When it fails, the key is still served, and `/incantation phones` says `The phone key may be in your backups.` Linux has no one backup tool; there it is S11's question 2.
   - At each start of the listener the service reads the two PEM files into memory and serves them as the `{ cert, key }` form of `Tls`, which the tests already use. A key file whose mode lets another account read it is still served: decision 748 puts other accounts out of scope.
4. **Erased.** `erase` removes `phone-key.pem`, `phone-key.pem.new` and `phone-cert.pem` with the other files of the feature.
5. **No secret anywhere else.** The key is never on a command line, in a log, in a temp file but `phone-key.pem.new` for that moment, or in an answer that a model or a phone is sent.

## S6. Words, the firewall and the docs

1. **The lines.** `PHONE_WHY_SAYS` (`brigade/mic-view.ts`) and its copy in `brigade/voice/multiplayer.js` gain `unmarked` (S4.3) and `shared` (S4.3). On macOS and Linux, `unread` says `This computer did not say which network this is, so nothing listens.`, `adapter` says, after its line, `Multiplayer needs one network at a time: disconnect the other cable or Wi-Fi.` when a second link is the reason, and `public` is never given. On Windows each line stays as it is. `unsupported` says `Multiplayer works on Windows, macOS and Linux.`
2. **The firewall is the owner's** (spec 0034, S4.7). Until a phone has joined, the band says, on macOS: `If macOS asks whether Node may accept incoming connections: allowing it lets every Node program on this Mac accept them, on every network.`; on Linux: `If a phone cannot reach this computer, allow TCP port <port> from your home network's addresses only, for example: ufw allow from <subnet> to any port <port>.` Grimoire never adds or changes a rule.
3. **The docs.**
   - Specs: spec 0034's S4.2, S4.4, S4.7, S4.8, S5.1, S7.8 and S10 point here; spec 0044's S8.3 and S14 drop "the phone listener stays Windows only".
   - `docs/security/threat-model.md`: the boundary "a device on the local network" of spec 0034 S10 is not there at the base. Ticket 3 adds it, unless an earlier change has, with spec 0034's rows and this spec's (S7), and its outward flows under "Data off the machine", the key in a backup among them.
   - `docs/security/brigade.md`: a section for the phone listener, unless an earlier change has added one, with the key file, its Time Machine exclusion, the marks and their salt.
   - `SECURITY.md`: spec 0034's one line names macOS and Linux.
   - `skills/incantation/README.md`: the place table gains a row for multiplayer, and the commands `/incantation phone trust` and `erase` are documented there.
   - `brigade/voice/DESIGN.md`, I36: the popup's network line, its caution line, **This is my network**, and where the firewall line sits.

## S7. Security and data

**The boundary is the same**, a device on the local network (spec 0034, S10); what changes is which controls stand for Private off Windows. Spec 0034 S10's other rows hold as they are.

| From the In side | What they want | What stops them |
| --- | --- | --- |
| A laptop that moves to another network | Listen where the premise does not hold | Off Windows, the owner's mark (S4.3): another gateway, gateway address or prefix is another network, and nothing listens until the owner presses at this computer, on a popup that names the network. A gateway address many networks share cannot be marked. Checked every 30 seconds and at each change of address (S4.5). **Residual, for the owner (S11, question 1):** a device on another network that answers with the owner's router's hardware address, at the same gateway address and prefix, on an interface of the same name, passes the mark. Anyone who has been on the owner's network, or is in radio range of it, can usually learn that hardware address, and can claim it on any shared network. The join code (spec 0034, S6.1) still stands between it and the chat |
| A device on a second network the computer is also on | Reach the listener through the other link: Linux, and maybe macOS, accept traffic for any of the computer's addresses on any interface | Two physical links up at once: nothing listens (S4.1, S4.2). A connection from outside the interface's own subnet is closed before TLS (S3.3), so a device on a VPN or another link is refused. Its replies would leave by its own route, so it cannot pass as a local address either |
| A model in the chat, steered by text it read | Mark a network as the owner's, so that the listener listens where it should not | The command counts only typed at this computer (S4.4). **Residual,** as for the toggle (spec 0034, S10): a model that passes for the mod, or that drives Claude Desktop's Browser pane while the popup is open, can press **This is my network**; with a shell it can write a mark into `phone-networks.json`. It adds little to switching multiplayer on, which it can already do there |
| A session's settings that set the service's environment | Choose the program that reads the network or makes the certificate | Each runs by its full path in a system folder, with the fixed environment of S3.6; the service's environment chooses none of them |
| A program of the owner's account, a steered model with a shell included | Read the server key and send it off the machine | Nothing new: on Windows DPAPI holds against other accounts only, and off Windows the file's mode does the same. Residual, on the machine, as for the service's other files |
| A backup of the state folder | The server key, off the machine | On macOS, Time Machine's exclusion (S5.3). **Residual, for the owner (S11, question 2):** on Linux, and in any other backup or sync of the home folder, the key is in the clear. With it, a device in the path on the owner's network serves the genuine certificate: the phone shows no new warning, and the SHA-256 that `/incantation phones` shows for the owner's own check (spec 0034, S5.2) matches. It is bound to one address and name, and lasts 397 days; `renew` makes a new one |

**Data.**

- New in a file: `phone-networks.json`, a salt and up to 32 marks, with no times. Each mark is `scrypt` with that salt, so working a router's hardware address back from a mark costs a slow hash for every guess; the salt sits beside it, so a reader of the file can still try the addresses of one router maker at a time. Its readers: a backup, and a Codex member's sandbox that reads the service's folder (an open issue of the threat model).
- **The name in the certificate.** Off Windows the computer's name is often the owner's own: macOS names a Mac `<First name>s-MacBook-Pro` unless changed. It goes in the certificate, which any device on the network that connects can read, and in joined phones' history. On Windows the default name means nothing; spec 0034 S10 accepted this flow there. On Linux without Avahi, the certificate is the only place the LAN learns the name.
- New flows off the machine: the key in a backup (above). Nothing else. The network read takes no secret and no argument from the network but the gateway's address, checked first (S4.2).

**Guards left out** (a guard names its attacker): checking the key file's mode, and a key in the Keychain or libsecret, would each stand against another account of the same computer, which decision 748 puts out of scope.

## S8. The live check

With the owner, after tickets 1 and 2 merge, on the Mac: multiplayer on, the popup's network line and **This is my network**, the firewall's question, an Android phone and, if the owner has one, an iPhone joining with the QR code, and one spoken turn each way. The live check also tells whether macOS 15's Local Network permission stands in the way of a listener started by Claude Desktop; if it does, the band names it as S6.2 names the firewall, and the result is recorded on GRIM-279.

**If it fails,** ticket 3 does not merge its "works on macOS" words: the README, the threat model and the lines keep saying it is untried on macOS, and the result and the options go to the owner on GRIM-279.

On Linux, nobody has a computer with a desktop to try it on; CI covers what it can (claims 1 to 8), and `skills/incantation/README.md` says it is untried on a real Linux desktop.

## S9. Tickets, checks and rollback

**Before any ticket:** PRs 889, 891 and 892 have landed. **Before tickets 1 and 2:** S11 questions 1 and 2 have an answer on GRIM-279. The lead's level-3 picks (decision 762) are that answer until the owner gives theirs; an owner's change before ticket 1 or 2 merges sends that ticket back to this spec.

**Tickets,** each its own session, each with the Thorough route and the security pair on its diff. Ticket 1 owns `phone.ts`, `service.ts`'s wiring and `phone.test.mjs`'s shared setup; ticket 2 may start alongside it, and rebases on ticket 1 before it merges. Ticket 3 waits for both.

1. **The network off Windows, and the mark.** `phone-network.ts` gains the Linux and macOS readers, the mark and its file; `phone.ts` gains S3.3; `voice_multiplayer`'s `trust`, `/incantation phone trust`, and `erase` removing the marks; Windows' PowerShell by the fixed path and environment. **Done when** claims 1, 2, 3, 4 and 9 pass in `brigade/service/phone.test.mjs`, `brigade/voice/browser.test.mjs` and a new `brigade/service/phone-network.test.mjs`, on all three CI jobs.
2. **The certificate off Windows.** `x509.ts`, the Node form of `Certificate` in `phone-certificate.ts`, the Time Machine exclusion, Windows' PowerShell by the fixed path and environment. **Done when** claims 5, 6, 7 and 9 pass in a new `brigade/service/x509.test.mjs` and in `phone.test.mjs`, on all three CI jobs.
3. **The words, the docs, the live check.** S6 and S8. **Done when** claims 8, 10 and 11 pass, 10 with the owner.

Each new test file goes into the macOS and Windows jobs' lists in `.github/workflows/check.yml`; the Linux job runs every test.

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, and `athanor run scan -- skills/incantation` before a push under `skills/`.

**Rollback.** Multiplayer is off by default and stays off until the owner turns it on (spec 0034, S4.1). To roll back, first type `/incantation phone erase` on each Mac or Linux computer that used it, which removes `phone-key.pem`, `phone-key.pem.new`, `phone-cert.pem` and `phone-networks.json`; then revert the tickets, which brings back `unsupported` off Windows. The old code does not know these files, so after a revert they stay until removed by hand.

**Never:** a listener off Windows on a network the owner has not marked, or with two physical links up; a mark from a phone, from a model's turn or from a command not typed at this computer; a mark of a shared gateway address; a rule added to a firewall; the server key on a command line, in a log or an answer, or in a temp file but for the moment of S5.3; a program of S4.2 found through `PATH` or run with the service's environment; a network's details in a log, an answer or a line a model is sent; a change to what Windows does, but for the fixed path and environment.

## S10. Claims

1. On Linux and on macOS, `readNetwork` answers the interface's address, prefix and this computer's name for a fixture of one Ethernet or one Wi-Fi default route on a network that is marked; `adapter` for none, for two at the lowest metric, for a route with no gateway, for a second physical link that is up, and for a `tun`, `wg`, bridge, `veth`, `utun`, `bridge`, `awdl` or `llw` interface; `unread` for a program that fails, times out or prints what does not parse, for a gateway with no complete hardware address (no row, `(incomplete)`, `no entry`), and for an unusable name; `shared` for each shared gateway address of S4.3; and `unmarked` for a network whose mark is not kept. On each CI job, a live read of that OS's own network answers a network or one of those reasons, never `unsupported`, and never throws. No reader's failure puts a program's output, an address, a name or a mark in the log.
2. After **This is my network** in the PC's page, or `/incantation phone trust` with the origin kind `composer`, the network's mark is in `phone-networks.json` and the listener listens within 2 seconds. `voice_multiplayer` from a phone's page, and the command with any other origin kind, are refused with a line and its `NEXT:` step, and add no mark; so is a press on a network that reads `shared` or `unread`. A 33rd mark drops the oldest. `erase` leaves no `phone-networks.json`; `off` keeps it. No answer, reply, band line or `status` field carries a mark, an interface name, an address of the gateway or a count of marks.
3. With the listener open on a marked network, a change of gateway hardware address, gateway address, prefix, interface or address closes the listener and every socket within 30 seconds, and a move between two marked networks with the same address closes and opens it again. Off Windows a connection from an address outside the interface's subnet is closed before TLS.
4. Every program of S4.2 and S5.3 runs by its full path, with no shell, a 5-second timeout and the fixed environment of S3.6: with false values set in the service's environment, the same programs run, with the same environment as without them, as claim 10 of spec 0044 tests for the openers.
5. The certificate made off Windows parses with `X509Certificate`, verifies with its own key, passes `checkHost` for `<name>.local` and `checkIP` for the address, has Extended Key Usage `serverAuth`, a critical Key Usage `digitalSignature`, a positive serial for a random source whose first byte is `0xff`, and ends 397 days on, within a minute. A TLS client that trusts it alone completes a handshake with the listener, on all three CI jobs.
6. Off Windows, `phone-key.pem` is created with mode `0600`; after `make`, no other file in the state folder, the temp folder or the log holds the key's bytes; when the rename fails, no `phone-key.pem.new` stays; after `erase`, none of the three files is there. On macOS, `tmutil isexcluded` says the key is excluded.
7. `load` answers `none` with no files, `other` for a certificate made for another address or name, and `failed` for a key file that does not parse or does not match the certificate; the band then says `certificate` or `renew` as on Windows.
8. On macOS and Linux no line of the band, the popup or a reply says `Windows only`; the band shows the firewall line of S6.2 until a phone has joined; `unsupported` is given only on another OS, with `Multiplayer works on Windows, macOS and Linux.`
9. On Windows, spec 0034's tests pass unchanged but for the fixed path and environment, and no line of the band or the popup changes.
10. Live with the owner on the Mac (S8): after **This is my network**, a phone joins with the QR code and one spoken turn goes each way; the result, and what macOS asked, are on GRIM-279.
11. The docs of S6.3 carry what it lists: a search of `README.md`, `SECURITY.md`, `docs/`, `brigade/` and `skills/` for "Windows only" and "on Windows alone" finds no line that scopes multiplayer, the Incantation page or the Brigade panel to Windows, once PR 891 has landed; the threat model has the boundary "a device on the local network" with S7's rows; `docs/security/brigade.md` has the phone listener's section.

## S11. For the owner

Questions 1, 2 and 3 are answered for now by the head-chef lead's level-3 picks, each accepted as written (decision 762), and flagged to the owner; 4 and 5 are notes.

1. **The mark in place of Private** (decision 758, the session's pick). Off Windows, you press **This is my network** once for each network you use multiplayer on; the popup shows which network that is. Another network does not listen until you press there, and an office or hotel network whose router shares a standard address cannot be marked at all. A device that copies your router's hardware address on another network, at the same router address, passes the mark, and still needs the join code; that address can usually be learned from within radio range of your home. The other ways were a check for a private address range, which a café passes too, a firewall zone, which not every Linux has, and no check, which is weaker than Windows. This replaces, off Windows, the Private profile that your yes to spec 0034's question 1 named.
2. **The key in a file off Windows.** It is readable by your account's programs, as it is on Windows through DPAPI. On the Mac it is kept out of Time Machine. On Linux, and in any other backup or sync of your home folder, it is in the clear, and whoever has that backup and is on your network can stand between a phone and the computer with no new warning, and the fingerprint you could check would match. Your yes, or a key in the Keychain on the Mac, which adds a prompt and holds no better against your own programs.
3. **The firewall on the Mac.** Allowing Node in the Mac's firewall lets every Node program accept connections on every network, more than Windows' "Private networks only". The band says so; the choice is yours each time the Mac asks.
4. **Your computer's name.** On a Mac it is often your first name, and it goes in the certificate and in guests' phone history. Change it in System Settings, General, Sharing, Local hostname, if you would rather it did not.
5. **Linux is untried live.** CI covers the network read and the certificate there; nobody has joined a phone to a Linux computer. The README says so.

## S12. Not in this version

One Node path for the certificate on Windows too; forgetting one marked network, which `erase` does for all; a backup exclusion on Linux; the echo loopback reference on macOS and Linux, which spec 0044 retires; the recorder of Claude Code's answers on macOS and Linux; IPv6; a network with no gateway; two physical links up at once.

Signed: cross-os-279
