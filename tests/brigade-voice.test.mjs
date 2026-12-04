// The voice server's tests lie beside its code (docs/spec/0023-incantation-page.md, S13). The
// check runs the files in tests/, so this one brings them in. They are not among the service's,
// because they stop the clock of the whole process.
import '../brigade/voice/server.test.mjs';
