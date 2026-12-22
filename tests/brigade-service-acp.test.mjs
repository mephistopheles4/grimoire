// Brigade ACP adapter tests run in their own process so they do not serialize
// behind the rest of the service suite (GRIM-373).
import '../brigade/service/acp.test.mjs';
import '../brigade/service/antigravity-remote.test.mjs';
