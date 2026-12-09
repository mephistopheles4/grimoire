# Incantation dips other sound for replies

The owner wants to hear a reply over other sound and leave that sound
playing. The dip lowers it around spoken lines, then restores the levels.
The choice can be turned off and persists across setup. A single worker
owns the save and restore logic across platforms, so volume changes the
person makes during a dip can be kept and interrupted dips can be repaired.

On macOS the available route lowers the output and lifts the reply to
compensate. Separate app control would require replacing the playback and
echo route or requesting a system audio tap. The worker keeps recovery
state so it can repair interrupted volume changes. If the listener and
worker both die during a dip, repair can wait for the next voice start.
