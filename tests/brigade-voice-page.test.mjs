// The Incantation page's tests against a real Brigade service lie beside its code, in
// brigade/voice/browser.test.mjs. The check runs the files in tests/, so this one brings them in, in
// a process of their own: they set CLAUDE_CONFIG_DIR for the service they start. Their Chrome test
// fails rather than skips on CI when it finds no Chrome (docs/spec/0044-incantation-hears-through-the-page.md, S11).
import '../brigade/voice/browser.test.mjs';
