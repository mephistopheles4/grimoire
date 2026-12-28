# Incantation design patterns

## One listener owns speech

The listener owns turn detection, recognition, synthesis and playback
decisions. A browser page or phone captures and plays sound when asked, and
sends frames and playback results to the listener. The PC page can use the
browser's echo canceller. The listener falls back to its own capture and
output when the page hands back the mic.
[Local runtime](../../adr/0025-incantation-uses-one-local-speech-runtime.md) ·
[Browser audio](../../adr/0030-incantation-uses-browser-echo-cancellation.md)

## One route carries a heard turn into each chat

The Claude Code mod submits an idle chat's heard words in the person's role
and carries words heard during work on a tool result. In the page apps (Codex
and Antigravity), the starter page relays the delivery for its own chat. The
server checks the latest delivery mark before accepting a model's speaking or
working call. The yes to a say-back belongs to a delivered turn heard after
that say-back plays. The marks establish which delivery the call refers to.
Speaker tags name the person and the phone; the PC's own mic has none.
[Relay decision](../../adr/0026-incantation-delivers-heard-turns-through-the-chat.md) ·
[App boundary](../../adr/0028-incantation-follows-each-apps-start-boundary.md)

The voice page shows heard turns alongside spoken replies so the owner can
check what the chat hears. Its host holds the voice's list in memory and
scopes it to that voice. The local settings give the chat its familiar name
across apps.
[Transcript decision](../../adr/0034-incantation-shows-what-the-chat-heard.md) ·
[Name decision](../../adr/0033-incantation-keeps-the-familiar-name-in-local-settings.md)

## The listener places each turn in a voice room

Up to three chats can join a running voice chat, each on the owner's yes, or on a press on **Add** in the page's list of chats, which is the yes (C124). While one is in, the listener picks one chat for each kept turn, or all for a whole turn
of "wait", and the others read it with their own next one. A turn with no name
is the room chat's, unless it answers a question that a joined chat has just asked. The listener also keeps the one open question, so no
model decides whom a turn or a yes was for. A joined chat goes by the number
of its newest turn when it speaks or acts, and an old number does nothing.
Until a chat has joined, the room changes nothing that the chat gets or says.
The listener writes who is in to a run file, for the page and the band. The Brigade
service hands the page the owner's turns for the joined chats, since the room chat's
mod never gets those.
[Room decision](../../adr/0095-the-listener-decides-who-answers-in-a-voice-room.md)

## The page sets voice up

A wizard in the voice page walks hearing, download, mic and voice, and the
listener's own setup and runtime scripts do the work behind its page tools.
Its Voice step also adds, updates and removes the languages beside English, and Pocket TTS's own English.
The tools are the page's alone and refuse anything that opens the mic or the
speaker while voice is on. Wisp settings reopens one step of the wizard. While
voice is on, its first press says that voice has to stop, and only a second
press stops it and then opens the step. When
the hearing model gives a turn's language, the delivery tells the chat which
language to answer in: the one spoken when a kept voice speaks it, otherwise
the main voice's.
[Install decision](../../adr/0049-incantation-installs-on-the-owners-press-in-the-page.md) ·
[Hearing decision](../../adr/0050-incantation-hears-many-languages-and-answers-in-a-kept-voice.md)

## Audio follows a bounded channel

The listener's local control socket requires a token. A signed-in browser
page gets a short-lived sound ticket tied to that page. A joined phone uses
the room's own session and sound ticket, on a network marked Private on
Windows and on the one network the room was turned on for on macOS and
Linux. Frame
limits keep sound traffic bounded, and the page and the phone share the
frame reader. Incantation holds heard text in memory; the turn trace alone
writes it to a file, while Debug mode is on. Local run files carry control, status and, in Claude Code, a
temporary list of spoken replies for the band.
[Loopback decision](../../adr/0021-the-brigade-service-may-listen-on-127-0-0-1.md) ·
[Phone room](../../adr/0029-incantation-admits-phones-on-a-private-network.md) ·
[Phone room off Windows](../../adr/0086-off-windows-the-phone-room-holds-to-one-network.md) ·
[A name of the owner's own](../../adr/0099-the-phone-room-may-have-a-name-of-the-owners-own.md) ·
[Browser audio](../../adr/0030-incantation-uses-browser-echo-cancellation.md)

## Text goes in a body

The Claude Code say command takes a reference to a disposable file. The
page-app server sends speech through the listener's pipe. The mod gives
the nudge a progress line on stdin. The player takes audio rather than
reply text, through stdin or a private temporary file.

## Failures give a way forward

The guard, listener, page and phone room use fixed reasons for start, stop
and transport failures. Tool and socket refusals name the next step. The
listener's fixed reason gives the relay and the page a value to display
without forwarding worker exceptions or input. A failed line frees playback
for the next one, and a dip ends with playback.
[Output decision](../../adr/0032-incantation-follows-the-current-output.md) ·
[Dip decision](../../adr/0031-incantation-dips-other-sound-for-replies.md)
