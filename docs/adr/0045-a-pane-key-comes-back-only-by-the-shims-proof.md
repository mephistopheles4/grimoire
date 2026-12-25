# A pane key comes back only by the shim's proof

Recorded in GRIM-374 from specs 0033 and 0048. The key has its name from the
Brigade pane, which used it first.

**The need.** A Claude Code lead's mod signs its report of the lead's state, its
asks for the snapshot and the owner's phone commands with a key that the service
gave its connection. A service restart loses the key. Giving a new key to whoever
asks would let a model in the lead's session ask for it, and report as the mod.

**Decision.** A connection gets one key, on its first ask, and only from a
copy whose mod asks as it loads. With the first key the shim gets a renewal
secret. After a restart the mod gets a new key only by a proof the lead's own
shim checks with that secret, and each renewal moves the secret on. A second key
ask on a connection contests the key, and the shim forgets its secret.

**What it costs.** When the shim's secret is lost, by the shim's end or a
renewal whose answer went missing, that lead's page and phone commands stay off
until the session starts again.

**Alternatives.** Re-issuing on ask made the key a model's to take. Asking the
owner to act after every restart added upkeep for every update.

Handing the keys from the old service to the new one would put a live key on
disk. A digest of the secret in the data folder would have the new service trust
a file that a lead's model with a shell can write. Sending the secret itself,
from the mod or in the shim's hello, would show it to the owner's telemetry or to
a program that answers on the pipe while the service restarts.

## How this was decided

- **2026-12-25.** GRIM-678 took the Brigade pane out, and with it the owner's presses
  that the key signed ([ADR 0096](0096-the-brigade-page-is-the-one-view.md)).
