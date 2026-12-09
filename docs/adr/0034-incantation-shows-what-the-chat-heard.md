# Incantation shows what the chat heard

The owner wants to see what the chat actually hears, including who speaks
and which mic carries their words. One ordered list keeps the heard turn
beside the chat's reply, so the owner can check the request even after
the reply begins. That choice gives the page host access to heard words,
which a view of spoken replies alone would not need.

The host keeps the list in memory, bounds its length and ties its view to
the voice that owns it. In Claude Code the relay hands the service a copy
when the chat takes the delivery. Page apps keep the list with the voice
that sends the delivery, where a missing reply can be shown as such.
The chat's own transcript follows the app's retention rules.
