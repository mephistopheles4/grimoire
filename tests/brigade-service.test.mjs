// The tests of the Brigade service and of the voice server lie beside their code
// (docs/spec/0017-brigade-service.md, S8, and docs/spec/0023-incantation-page.md, S13). The check runs the files in tests/, so this one brings them in.
import '../brigade/service/service.test.mjs';
import '../brigade/service/members.test.mjs';
import '../brigade/service/acp.test.mjs';
import '../brigade/service/claude.test.mjs';
import '../brigade/service/code.test.mjs';
import '../brigade/service/codex.test.mjs';
import '../brigade/service/leads.test.mjs';
import '../brigade/service/mic.test.mjs';
import '../brigade/service/pulls.test.mjs';
import '../brigade/service/panel.test.mjs';
import '../brigade/voice/server.test.mjs';
