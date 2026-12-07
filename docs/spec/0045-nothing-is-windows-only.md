# Spec: Nothing is Windows only

Status: Draft, revision 1, 2026-12-07. The six picks in it are the session's, accepted by the head-chef lead (decision 758) and flagged to the owner, not yet the owner's words (S11). Nothing is built before PRs 889, 891 and 892 land, since they change the same files.

Request: GRIM-279. The owner, 2026-12-07: "nothing should be windows only, please fix it". The item asks for an inventory of every Windows-only gate in grimoire's code, specs and docs, with the reason each gives, and a port of each, with tests on all three CI jobs. A reason that guards against other accounts on the same machine is out of the threat model's scope (decision 748). The Brigade panel in a browser is opened up on macOS and Linux in PR 891 (GRIM-269, decision 756), not here.

It changes [spec 0034](0034-incantation-from-a-phone.md): S4.2's network checks, S4.4's lines, S4.7's firewall, S4.8's "Windows only", S5.1's certificate, and S10's rows for a laptop that moves and for the server key. It changes [spec 0044](0044-incantation-hears-through-the-page.md), S8.3 and S14: the phone listener no longer stays Windows only. What it does not name stays as it is there. On Windows nothing a person sees changes (claim 9).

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

**What the owner does.** On Windows, nothing new. On macOS and Linux, the first time multiplayer is on for a network, the popup asks whether this is their own network, and they press **This is my network** once (S4.3). If the computer's firewall asks about Node, or blocks the port, the band says what to allow (S6.2).

**Driver.** The owner's words above. **Trade-offs:**

- **Security against interaction capability.** Windows has a network profile, Private or Public, that the owner already set; macOS and Linux have none. Grimoire keeps its own mark of the owner's networks, one press per network, so the listener still listens only where the owner said the network is theirs (S4.3).
- **Maintainability against reversibility.** Windows keeps its PowerShell network read and its `New-SelfSignedCertificate` and DPAPI certificate, untouched but for the fixed path of S3.4. One Node path for all three OSes would be less code, but it changes a reviewed crypto surface that works; the cheaper to reverse wins, and a later item may fold Windows in (S12).
- **Security against flexibility.** Off Windows the server key is a file only the account can read, not a wrapped blob. DPAPI holds against other accounts only, which decision 748 puts out of scope; the Keychain and libsecret hold no better against the owner's own programs, and libsecret is missing on a computer with no desktop (S5.3).

## S2. Today: every Windows-only gate

The sweep read every `process.platform` check, every "Windows only" line, and every spec that scopes to Windows, on `main` at `fabf94fa` and on the heads of PRs 889, 891 and 892.

| Gate | Where | Reason it gives | In this spec |
| --- | --- | --- | --- |
| Joining from a phone, and multiplayer | `brigade/service/phone-network.ts` (`readNetwork` answers `unsupported` off Windows), `phone-certificate.ts`, `brigade/mic-view.ts` and `brigade/voice/multiplayer.js` (`Multiplayer works on Windows only for now.`), spec 0034 S4.8, spec 0044 S8.3 and S14 | The network checks and the certificate use Windows' own tools | **Yes**: S4 to S6 |
| The Brigade panel in a browser, and the shared view that rides on it | `brigade/service/words.ts` (`The browser panel works on Windows only for now.`), ADR 0021, spec 0021 S3.5, spec 0032 point 1 | Another account could read the link from the opener's command line | No: PR 891 (decision 756) |
| The Incantation page | `brigade/voice/browser.ts`, `brigade/service/web.ts`, spec 0028 S5.4 | As the panel | No: PR 891 (spec 0044, claims 2 and 10) |
| The echo loopback reference | `skills/incantation/scripts/echo.mjs` (`makeLoopback`), `engines/loopback.ps1` | Windows' loopback capture | No: it does not refuse. Off Windows the echo canceller takes the player's samples as its reference, and spec 0044 (Q2) retires the echo stack once the page path holds |
| The recorder of Claude Code's answers | `scripts/record-brigade-stats.mjs` | Its recording was made on Windows, and the tests are built on it | No: a maintainer's tool, not a feature |
| A Codex member's chat in the Codex app | `brigade/service/opener.ts` (`canOpenApp`) | Linux has no Codex app | No: a limit of the OS |
| The junction test case | `CONTRIBUTING.md` | Junctions exist only on Windows | No: a limit of the OS |

Everything else the sweep found picks a per-OS form and works on each: the service's pipe or socket, the phone pipe, paths, case folding, ffmpeg's capture rows, the player, the runtime, the dip.

## S3. The shape

1. **Two seams, one new form each.** `openPhoneAccess` (`brigade/service/phone.ts`) already takes `readNetwork` and a `Certificate`. The service picks the Windows form on `win32`, as today, and the new form on `darwin` and `linux`. `phone.ts` itself does not change but for the new reason of S4.3 and the new call of S4.4.
2. **No new dependency and no new program.** Linux reads files under `/proc` and `/sys`. macOS runs four programs that ship with it, by full path (S4.2). The certificate is made with `node:crypto` and a short DER writer in the repo (S5.1). Grimoire has no npm dependency today, and adds none.
3. **Another OS** (`freebsd`, `aix` and the rest, where Claude Code does not run) still answers `unsupported`, with the line `Multiplayer works on Windows, macOS and Linux.`
4. **Every program by a fixed path.** On Windows, both PowerShell calls run `powershell.exe` from the system's own folder, as the openers of PR 891 do (`systemFolder()` in `brigade/service/opener.ts`). On macOS, each program runs by its full path, with no shell, a 5-second timeout, and the fixed environment that PR 891 gives an opener off Windows (`PATH=/usr/bin:/bin` and the account's own home), never the service's.

## S4. The network, off Windows

Spec 0034 S4.2 holds, with the same outcome on every OS: one interface, the default route of the lowest metric, an Ethernet or Wi-Fi adapter that is not virtual, its IPv4 address, this computer's name, and a network the owner has said is theirs. Each failure gives the reason Windows gives for it.

1. **Linux, with no child.**
   - The default routes are the rows of `/proc/net/route` with destination and mask `00000000` and the flag `RTF_UP`; the lowest metric wins. None, or two at that metric, or one with no gateway: `adapter`.
   - The adapter counts when `/sys/class/net/<if>/type` is `1` (Ethernet framing), `/sys/class/net/<if>/device` exists (a physical device), and `/sys/class/net/<if>/bridge` does not. A VPN or tunnel (`tun`, `wg`), a bridge, a container's `veth` and a VM's virtual adapter fail one of these: `adapter`.
   - The address is the interface's first IPv4 address in `os.networkInterfaces()`. The gateway's hardware address is its complete row (flags `0x2`) in `/proc/net/arp`.
   - The name is `os.hostname()` up to its first dot, through `localNameOf`. Avahi publishes that name as `<name>.local`.
2. **macOS, with four programs.**
   - `/sbin/route -n get default` gives the interface and the gateway. No answer, no gateway, or an interface that is not in the next list: `adapter`.
   - `/usr/sbin/networksetup -listallhardwareports` lists the hardware ports with their devices. The adapter counts when its device is listed and its port is not `Thunderbolt Bridge` and not a Bluetooth port. `utun`, `bridge`, `awdl` and `llw` devices are never listed.
   - `/usr/sbin/arp -n <gateway>` gives the gateway's hardware address. The gateway is the IPv4 address that `route` printed, checked against the IPv4 pattern before it goes on the command line.
   - `/usr/sbin/scutil --get LocalHostName` gives the name that Bonjour publishes, through `localNameOf`.
   - Any program that fails, times out or prints what does not parse: `unread`.
3. **The owner's mark, in place of Private.**
   - The mark of a network is the SHA-256 of `<interface>\n<gateway hardware address>`, the address lower case. A café's network has another gateway, so another mark.
   - `phone-networks.json` in the service's state folder holds the marks the owner has given, at most 32; a 33rd drops the oldest.
   - The network's mark is not in the file: a new reason `unmarked`, and nothing listens. The band and the popup say `This network is not marked as yours, so nothing listens. Press This is my network in the Multiplayer popup on this computer, or type /incantation phone trust.`
   - **The press.** With the reason `unmarked`, the popup shows, above the toggle's warning, the line `Only press this on your own network, as you would mark it Private on Windows.` and the button **This is my network**. The press is a new call of the PC's own page, `phone_trust`, which the local web server answers on `127.0.0.1` behind its sign-in; `phone.ts` refuses it from a phone, as it refuses the toggle (spec 0034, S4.1). It adds the mark of the network of now, read again at the press, and the check runs at once.
   - **The command.** `/incantation phone trust` does the same. It is answered by the mod itself, with no model turn, and counts only with the origin kind `composer`, through `mayCommand`, as `on` does.
   - `/incantation phone erase` forgets every mark; `off` keeps them. The reply to `trust` says `This network is marked as yours. /incantation phone erase forgets every network you marked.`
4. **Checked again.** S4.3 of spec 0034 holds: every 30 seconds and at each change of address, the service reads the network again, and when the interface, its address, its gateway or its mark changes, it closes the listener and every socket at once. A laptop that moves to a café closes the port within 30 seconds, and nothing listens there until the owner presses **This is my network** on that network.

## S5. The certificate, off Windows

Spec 0034 S5 holds: a self-signed certificate, nothing installed on a phone, trust on first use at each warning, `renew` for a new address, the band's line from 30 days before it ends.

1. **Made in Node.** At the first `on`, and at `renew`, the service makes an ECDSA P-256 key with `crypto.generateKeyPairSync`, and writes the certificate's DER itself: version 3, a random 16-byte serial, subject and issuer `CN=<name>.local`, from one hour before now for 397 days, the key's SPKI as Node exports it, and the extensions the Windows one has: Subject Alternative Name (`DNS:<name>.local`, `IP:<address>`), Extended Key Usage `serverAuth`, and Key Usage `digitalSignature`, marked critical. It is signed with `crypto.sign('sha256', …)`. The DER writer is one module, `brigade/service/x509.ts`, that writes only these fields.
2. **Checked before it is kept.** `new X509Certificate(der)` parses it, `verify` passes with its own public key, `checkHost` and `checkIP` pass for the name and the address, and `validTo` is 397 days on. Any other result: no file is written, and the reason is `certificate`.
3. **Kept.** `phone-key.pem` (PKCS#8), written with mode `0600` to a new file and renamed into place; `phone-cert.pem`; and `phone-cert.json` with the same facts as on Windows: when it ends, its SHA-256, and the hash of the address and name it was made for. At each start of the listener the service reads the two PEM files into memory and serves them as the `{ cert, key }` form of `Tls`, which the tests already use. A key file whose mode lets another account read it is still served: decision 748 puts other accounts out of scope, and a mode the owner set is the owner's.
4. **Erased.** `erase` removes the two PEM files with the other files of the feature.
5. **No secret anywhere else.** The key is never on a command line, in a log, in a temp file, or in an answer that a model or a phone is sent.

## S6. Words, the firewall and the docs

1. **The lines.** `PHONE_WHY_SAYS` (`brigade/mic-view.ts`) and its copy in `brigade/voice/multiplayer.js` gain `unmarked` (S4.3). On macOS and Linux, `unread` says `This computer did not say which network this is, so nothing listens.`, and `public` is never given. On Windows each line stays as it is. `unsupported` says `Multiplayer works on Windows, macOS and Linux.`
2. **The firewall is the owner's** (spec 0034, S4.7). Until a phone has joined, the band says, on macOS: `If macOS asks whether Node may accept incoming connections, allow it.`; on Linux: `If a phone cannot reach this computer, allow TCP port <port> in your firewall on this network only.` Grimoire never adds or changes a rule.
3. **The docs.** Spec 0034's S4.2, S4.4, S4.7, S4.8, S5.1 and S10 point here; spec 0044's S8.3 and S14 drop "the phone listener stays Windows only". `docs/security/threat-model.md`: the boundary for a device on the local network names macOS and Linux, the owner's mark as the control off Windows, and the residuals of S7. `docs/security/brigade.md`: the phone listener's section gets the key file and the mark. `skills/incantation/README.md`: the place table gains a row for multiplayer. The incantation skill's contract, where it says Windows only for multiplayer, and the files made from it.

## S7. Security and data

**The boundary is the same**, a device on the local network (spec 0034, S10); what changes is which control stands for Private off Windows.

| From the In side | What they want | What stops them |
| --- | --- | --- |
| A laptop that moves to another network | Listen where the premise does not hold | Off Windows, the owner's mark (S4.3): another gateway is another network, and nothing listens until the owner presses at this computer. Checked every 30 seconds and at each change of address (S4.4). **Residual, for the owner (S11, question 1):** a device on another network that answers with the same gateway hardware address as the owner's home router, on an interface of the same name, passes the mark. It needs that address, which anyone who has been on the owner's network can read. The join code (spec 0034, S6.1) still stands between it and the chat. Windows' own Private profile identifies an unnamed network much the same way |
| A model in the chat, steered by text it read | Mark a network as the owner's, so that the listener listens where it should not | The command counts only typed at this computer (S4.3). **Residual,** as for the toggle (spec 0034, S10): a model that passes for the mod, or that drives Claude Desktop's Browser pane while the popup is open, can press **This is my network**. It adds little to switching multiplayer on, which it can already do there |
| A program of the owner's account, a steered model with a shell included | Read the server key and send it off the machine | Nothing new: on Windows DPAPI holds against other accounts only, and off Windows the file's mode does the same. Residual, on the machine, as for the service's other files |
| A backup of the state folder, such as Time Machine | The server key, off the machine | **Residual, for the owner (S11, question 2):** off Windows the key is in the clear in a backup. It is bound to one LAN address and name, lasts 397 days, and gains an attacker who has it only what a device in the path gains (spec 0034, S5.3), and only on the owner's network |
| A program that pretends to be one of the four of S4.2 | Make the network look like the owner's | Each runs by its full path in a system folder, with the fixed environment of S3.4; the service's environment chooses none of them |

**Data.** New in a file: `phone-networks.json`, the marks alone, hashes with no address or name. As with `networkMark` today, a hash of a hardware address can be worked back by anyone who tries every address of the router's maker; this tells them which routers this computer has trusted and nothing else. New flows: none off the machine. The network read takes no secret and no argument from the network but the gateway's address, checked first (S4.2).

**Guards left out** (a guard names its attacker): checking the key file's mode, and a key in the Keychain or libsecret, would each stand against another account of the same computer, which decision 748 puts out of scope.

## S8. The live check

With the owner, after tickets 1 and 2 merge, on the Mac: multiplayer on, the press of **This is my network**, the firewall's question, an Android phone and, if the owner has one, an iPhone joining with the QR code, and one spoken turn each way. On Linux, nobody has a computer with a desktop to try it on; CI covers what it can (claims 1 to 8), and `skills/incantation/README.md` says it is untried on a real Linux desktop. The live check also tells whether macOS 15's Local Network permission stands in the way of a listener started by Claude Desktop; if it does, the band names it as S6.2 names the firewall, and the result is recorded on GRIM-279.

## S9. Tickets, checks and rollback

**Tickets,** each its own session, each with the Thorough route and the security pair on its diff. All three start once PRs 889, 891 and 892 have landed. Tickets 1 and 2 share nothing but `phone.ts`'s `Why` type, which ticket 1 owns, and run in parallel; ticket 3 waits for both.

1. **The network off Windows, and the mark.** `phone-network.ts` gains the Linux and macOS readers and `pickNetwork`'s rules for them; `phone-networks.json`, the reason `unmarked`, `phone_trust`, `/incantation phone trust`, and `erase` forgetting the marks; Windows' PowerShell by the fixed path. **Done when** claims 1, 2, 3, 4 and 9 pass in `brigade/service/phone.test.mjs` and a new `brigade/service/phone-network.test.mjs`, on all three CI jobs.
2. **The certificate off Windows.** `x509.ts`, the Node form of `Certificate` in `phone-certificate.ts`, Windows' PowerShell by the fixed path. **Done when** claims 5, 6, 7 and 9 pass in a new `brigade/service/x509.test.mjs` and in `phone.test.mjs`, on all three CI jobs.
3. **The words, the docs, the live check.** S6 and S8. **Done when** claims 8 and 10 pass, 10 with the owner.

Each new test file goes into the macOS and Windows jobs' lists in `.github/workflows/check.yml`; the Linux job runs every test.

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, and `athanor run scan -- skills/incantation` before a push under `skills/`.

**Rollback.** Multiplayer is off by default and stays off until the owner turns it on (spec 0034, S4.1). Reverting the tickets brings back `unsupported` off Windows; the files they write are removed by `erase` and ignored by the old code.

**Never:** a listener off Windows on a network the owner has not marked; a mark from a phone, from a model's turn or from a command not typed at this computer; a rule added to a firewall; the server key on a command line, in a log, a temp file or an answer; a program of S4.2 found through `PATH` or the service's environment; a change to what Windows does, but for the fixed path.

## S10. Claims

1. On Linux and on macOS, `readNetwork` answers the interface's address and this computer's name for a fixture of one Ethernet or one Wi-Fi default route on a network that is marked; `adapter` for none, for two at the lowest metric, for a route with no gateway, and for a `tun`, `wg`, bridge, `veth`, `utun`, `bridge`, `awdl` or Thunderbolt Bridge interface; `unread` for a program that fails, times out or prints what does not parse, and for an unusable name; and `unmarked` for a network whose mark is not kept. On each CI job, a live read of that OS's own network answers a network or one of those reasons, never `unsupported`, and never throws.
2. After **This is my network** in the PC's page, or `/incantation phone trust` with the origin kind `composer`, the network's mark is in `phone-networks.json` and the listener listens within 2 seconds. The same call from a phone's page, and the command with any other origin kind, are refused with a line and its `NEXT:` step, and add no mark. A 33rd mark drops the oldest. `erase` leaves no mark; `off` keeps them.
3. With the listener open on a marked network, a change of gateway hardware address, of interface or of address closes the listener and every socket within 30 seconds, and the band says `unmarked` until the new network is marked.
4. Every program of S4.2 runs by its full path, with no shell, a 5-second timeout and the fixed environment: with a false `PATH`, `HOME` and `SystemRoot` in the service's environment, the same programs run, and on Windows both PowerShell calls run the `powershell.exe` under the system's own folder.
5. The certificate made off Windows parses with `X509Certificate`, verifies with its own key, passes `checkHost` for `<name>.local` and `checkIP` for the address, has Extended Key Usage `serverAuth`, a critical Key Usage `digitalSignature`, and ends 397 days on, within a minute. A TLS client that trusts it alone completes a handshake with the listener, on all three CI jobs.
6. Off Windows, `phone-key.pem` is created with mode `0600`; after `make`, no other new file in the state folder, the temp folder or the log holds the key's bytes; after `erase`, neither PEM file is there.
7. `load` answers `none` with no files, `other` for a certificate made for another address or name, and `failed` for a key file that does not parse or does not match the certificate; the band then says `certificate` or `renew` as on Windows.
8. On macOS and Linux no line of the band, the popup or a reply says `Windows only`; the band shows the firewall line of S6.2 until a phone has joined; `unsupported` is given only on another OS, with `Multiplayer works on Windows, macOS and Linux.`
9. On Windows, spec 0034's tests pass unchanged but for the fixed path, and no line of the band or the popup changes.
10. Live with the owner on the Mac (S8): after **This is my network**, a phone joins with the QR code and one spoken turn goes each way; the result, and what macOS asked, are on GRIM-279.

## S11. For the owner

1. **The mark in place of Private** (decision 758, the session's pick). Off Windows, you press **This is my network** once for each network you use multiplayer on. Another network does not listen until you press there. A device that copies your router's hardware address on another network passes the mark, and still needs the join code. The other ways were a check for a private address range, which a café passes too, a firewall zone, which not every Linux has, and no check, which is weaker than Windows.
2. **The key in a file off Windows.** It is readable by your account's programs, as it is on Windows through DPAPI, and in the clear in a backup of the state folder. Your yes, or a key in the Keychain on the Mac, which adds a prompt and holds no better against your own programs.
3. **Linux is untried live.** CI covers the network read and the certificate there; nobody has joined a phone to a Linux computer. The README says so.

## S12. Not in this version

One Node path for the certificate on Windows too; forgetting one marked network, which `erase` does for all; the echo loopback reference on macOS and Linux, which spec 0044 retires; the recorder of Claude Code's answers on macOS and Linux; IPv6; a network with no gateway.

Signed: cross-os-279
