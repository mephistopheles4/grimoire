# Incantation follows each app’s start boundary

The owner wants to ask for voice in their own words and use it without
opening Brigade. In Claude Code the command counts anywhere in the owner’s
typed request. The skill marks itself unavailable for model invocation.
The mod binds a matching listener start and leaves permission for that
command to Claude Code. An extra denial based on where the invocation
appears would reject valid requests, and a shell capable of starting a
recorder sits outside what that denial can enforce.

Antigravity and Codex use one voice server and page design with app-specific
delivery. The voice server lives with the app connection and holds its
listener, so a shared Brigade service does not have to map unrelated
app connections to a voice. Opening the app page prepares the controls.
Its start press opens listening. The starter page brings back marked turns
so a call based on an older delivery can be held when newer words arrive.
Codex uses the owner’s message to vouch for the chat’s voice code.

The [local web server decision](0021-the-brigade-service-may-listen-on-127-0-0-1.md)
records the precedent for a separate signed-in loopback page. The
[desktop voice boundary](../security/brigade.md#voice-in-the-antigravity-and-codex-apps)
records what the app connections carry.
