# Incantation uses browser echo cancellation

The owner chose the browser route for speakerphone use. An eligible
loopback page can handle PC capture and playback together so the browser
cancels the echo of what it plays. The listener still recognizes speech
and owns the turn. It starts on ffmpeg and falls back to ffmpeg and its
own echo stack when the page leaves, so voice works without a page and a
hand-back preserves the person's mute.

The page's mic is on by default on Windows, macOS and Linux, in each browser
that can open one; `/incantation page-mic off` turns it off. The page asks the
browser to cancel everything the speakers play, not only its own sound
(`echoCancellation: "all"`), and reads from the track what the browser applied:
where that is no canceller, or one for a call's far side alone, it asks again
for the usual one. It does not go by a browser's name or version.

On a Mac the page asks for the usual canceller at once, so only the page's own
sound is removed there. On CI's macOS, one request for `"all"` broke that whole
Chrome's audio: no later request for the mic got an answer, and its sound output
stood still, so a second request can't make up for the first. No real Mac was
tried.

The voice page opens a ticketed socket because requests for individual
frames would repeat the sign-in and make playback wait on polling. The
Desktop Browser pane takes the capture route as any browser does (the
owner, 2026-12-09, "stop protecting me against yourself"): where the pane
cannot open a mic, the take fails there as in any browser without one. This
replaces the earlier rule that kept capture out of the pane until its host
tools were cleared.
The [loopback decision](0021-the-brigade-service-may-listen-on-127-0-0-1.md)
records why a browser page needs a local port at all.

Claude Desktop gives its Browser pane no mic: seen on Windows on 2026-12-14,
the pane's permission reads `denied`. So while the page's mic is on, the page
opens in the default browser, unless the owner typed `/incantation browser`
to have it in the pane. A page in the pane that is denied the mic asks for
none and keeps its pop-out sign; the line that said so went at the owner's
ask on 2026-12-23. The pane stays allowed to take
the mic, should the app come to give it one.

## How this was decided

- **2026-12-24.** A Mac's page no longer asks for `"all"`, after trials on CI's macOS (GRIM-664). The lead's pick; the
  owner has not ruled on it.
