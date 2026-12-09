# Incantation uses browser echo cancellation

The owner chose the browser route for speakerphone use. An eligible
loopback page can handle PC capture and playback together so the browser
cancels the echo of what it plays. The listener still recognizes speech
and owns the turn. It starts on ffmpeg and falls back to ffmpeg and its
own echo stack when the page leaves, so voice works without a page and a
hand-back preserves the person’s mute.

The voice page opens a ticketed socket because requests for individual
frames would repeat the sign-in and make playback wait on polling. The
Desktop Browser pane can show the page, but the capture route stays outside
that pane. Its host tools are not cleared for access to a live sound stream.
The [loopback decision](0021-the-brigade-service-may-listen-on-127-0-0-1.md)
records why a browser page needs a local port at all.
