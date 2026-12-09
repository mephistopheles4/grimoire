# Incantation follows the current output

The owner expects the next reply to follow a switch from speakers to a
headset. The steady player changes output at a line boundary, leaving
an in-flight line on its output while that output works. A dead or stalled
output fails its line and the next one can play. The listener leaves
any replay to the chat so an interrupted reply does not repeat by itself.

Changing outputs costs the echo canceller a fresh delay search. A restart
after every silence would pay that cost even when the output stays the
same. The player follows a detected change and recovers on failure when
the output watcher is unavailable. The first open has room for a slow
Bluetooth device before the player gives up.
