# 0050: Wisp settings, unified transcript, Phonon dash cleanup, and group multiplayer voice

Request: GRIM-313 (including GRIM-225 and layer-boundary simplification).
Revision 3: Incorporates Design reviews (`executability-lens`, `unstated-lens`,
`adversarial-lens`, `data-lens`) and PR #923 Test round 1 alignments.

Changes and extends:
- [spec 0034](0034-incantation-from-a-phone.md) (group room counting via
  non-owner phones, compact `Your name` row above `.code`, room behavior
  switches, concise workstation warning, `room: 1` pipe flag)
- [spec 0035](0035-voice-page-shows-who-said-what.md) (unified `lines` list in
  Antigravity and Codex MCP Apps; `'chat'` speaker label uses the configured
  familiar name instead of static `'Chat'`)
- [spec 0037](0037-incantation-introduces-itself.md) (configured familiar name
  reaches Antigravity, Codex, and the browser/MCP App UI cleanly, plus GUI
  rename/presets/cues)
- `docs/security/threat-model.md` (amends `:130`, `:148` `"seven names"` ->
  eight + off-voice `~/.grimoire/incantation/settings.json` and `preview`,
  `:157` default-browser UI scope, `:241` `0023` `V7` `lines`/`wisp` note)
- `docs/security/brigade.md` (amends `"Seven names"` -> `"Eight names"`,
  records `setup.mjs` / `phonon-worker.py` / `makePlayer` off-voice surface,
  `familiarName` and `room: group*` provider flows, `Browser-pane` `wisp` read,
  and updated caution copy)

Does not change:
- The Pact security envelope (hooks, GitHub App identity, `signet` secrets,
  CI gates)
- LAN phone multiplayer parity for the Antigravity/Codex MCP App server (deferred
  to GRIM-321 on the Thorough + Sensitive route)
- Acoustic echo cancellation, barge-in timing, `HeardQueue` rate limits, and
  audio transport from spec 0034 and spec 0044

<!-- toc -->

- [S1. What this spec adds and how the work splits](#s1-what-this-spec-adds-and-how-the-work-splits)
- [S2. Qualities, cross-package boundary, and trade-offs](#s2-qualities-cross-package-boundary-and-trade-offs)
- [S3. Module 1 — Phonon em-dash normalization (`phonon-emdash`)](#s3-module-1--phonon-em-dash-normalization-phonon-emdash)
  - [S3.1 Normalization before synthesis](#s31-normalization-before-synthesis)
  - [S3.2 Spoken-prose contract & line budget](#s32-spoken-prose-contract--line-budget)
- [S4. Module 2 — Unified transcript in MCP Apps (`unified-transcript`)](#s4-module-2--unified-transcript-in-mcp-apps-unified-transcript)
  - [S4.1 Server-side `lines` in `brigade/voice/voice.ts`](#s41-server-side-lines-in-brigadevoicevoicets)
  - [S4.2 Client-side rendering in `brigade/voice/page.js`, `DESIGN.md`, and `states.html`](#s42-client-side-rendering-in-brigadevoicepagejs-designmd-and-stateshtml)
- [S5. Module 3 — Wisp settings, cues, compact `Your name`, and live names (`wisp-settings`)](#s5-module-3--wisp-settings-cues-compact-your-name-and-live-names-wisp-settings)
  - [S5.1 Settings storage, 6-key patch allowlist, cache, and rule 6b boundary](#s51-settings-storage-6-key-patch-allowlist-cache-and-rule-6b-boundary)
  - [S5.2 Wisp-native presets and cues](#s52-wisp-native-presets-and-cues)
  - [S5.3 App-only `voice_settings`, listener `reload`/`preview`, and Phonon preview](#s53-app-only-voice_settings-listener-reloadpreview-and-phonon-preview)
  - [S5.4 Live transcript labels & `GRIM-225` Antigravity/Codex name sync](#s54-live-transcript-labels--grim-225-antigravitycodex-name-sync)
  - [S5.5 UI: Wisp Settings popover, compact `Your name`, CSS, and accessibility](#s55-ui-wisp-settings-popover-compact-your-name-css-and-accessibility)
- [S6. Module 4 — Group multiplayer voice behavior (`group-multiplayer`)](#s6-module-4--group-multiplayer-voice-behavior-group-multiplayer)
  - [S6.1 Counting 2+ people across service, `SharedSound`, and listener](#s61-counting-2-people-across-service-sharedsound-and-listener)
  - [S6.2 Multiplayer popover group switches & concise workstation notice](#s62-multiplayer-popover-group-switches--concise-workstation-notice)
  - [S6.3 Name-gated cues and custom-cue echo suppression in `listen.mjs`](#s63-name-gated-cues-and-custom-cue-echo-suppression-in-listenmjs)
  - [S6.4 Listener room metadata & group say-back safety](#s64-listener-room-metadata--group-say-back-safety)
- [S7. Claims](#s7-claims)
- [S8. Verification, rollout, and stop](#s8-verification-rollout-and-stop)
- [S9. Needs a human](#s9-needs-a-human)

<!-- /toc -->

## S1. What this spec adds and how the work splits

Voice sessions run across Claude Code (browser voice page), Antigravity (MCP
App), Codex (MCP App), and LAN multiplayer rooms. Four gaps block everyday use:

1. **Em-dash TTS artifacts (`phonon-emdash`):** Em dashes (`—`) in spoken text
   cause playback glitches in Phonon (`phonon-worker.py`).
2. **Split transcript in MCP Apps (`unified-transcript`):** Antigravity and Codex
   (`brigade/voice/voice.ts`) send `heard` + `said` without `lines`, so
   `page.js` renders separate **Last heard** and **What the chat said** boxes
   instead of the chronological **What was said** list from spec 0035.
3. **No UI for Wisp personality/name/cues and inconsistent name wiring
   (`wisp-settings`):** Renaming the familiar is CLI/voice-only in Claude Code,
   never reaches Antigravity/Codex (`GRIM-225`), and default filler cues use
   Claude jargon (`Combobulating.`, `Clauding.`, `Julienning.`). Separately, the
   owner approved moving **Your name** to a compact row directly above `.code`
   in the Multiplayer popover.
4. **Chatter interference and judgment calls in group rooms
   (`group-multiplayer`):** With multiple people on phones in one room,
   pre-STT filler cues fire on coworker banter, and deciding whether the agent
   should answer relies on conversational judgment instead of explicit rules and
   clean switches.

## S2. Qualities, cross-package boundary, and trade-offs

| Quality | Measure | Drivers & trade-off taken |
| --- | --- | --- |
| Functional suitability | Claims C1 to C16 below hold end to end in tests | Fixed direct-addressing rules beat conversational guesswork in group rooms |
| Reliability | Pre-joined/restarted room sync (`syncRoom`), intact cut-turn cues (`cut-over`/`endChain`), preview echo/busy/timeout guards, malformed/missing `settings.json` fallback, zero orphan Phonon children, `PIPE_VERSION = 2` compat (`room: 1`), intact `<name>, yes` say-back under banter | Kept `PIPE_VERSION = 2` with additive `room: 1` flag over a breaking pipe version bump |
| Interaction capability | User renames familiar, picks preset, previews cues, toggles group switches, and views unified transcript across browser/Antigravity/Codex at 300 px+ width; full keyboard & screen-reader support | Kept Wisp Settings solo-clean by keeping group switches and compact `Your name` in the Multiplayer popover |
| Compatibility | Existing `settings.json` omits default keys (`Reset to Wisp` + default room toggles stay `main`-compatible); `voice.ts` `over` returns zero words; `1-on-1` `serve()` delivery lines stay unchanged | Omit optional `settings.json` keys equal to defaults |
| Maintainability | Zero new dependencies; `brigade/` obeys `scripts/check.mjs` rule 6b (no relative imports outside `brigade/`/`hooks/`); `SKILL.md` stays `< 500` lines | Pure constants + cached reader live in `brigade/voice/settings.ts` (parity-tested against `lib.mjs`); writes/off-voice previews run `setup.mjs` over stdin with forwarded `env` |
| Security | `WISP_PATCH_KEYS` 6-key allowlist (never `recorder`/`pageMic`), cleaned-only persistence, local fixed error strings (nothing raw in `service.log`), PC-only preview audio (never LAN guest phones), `!isPhone` & `isInPaneNow` guards, explicit guest-phone & `| then:` exclusion on group confirmations | Chose honest single-sentence workstation warning + threat-model doc updates over brittle per-speaker voice ACLs |
| Performance efficiency | `settings.json` cache keyed by `{ mtimeMs, ctimeMs, size, ino }` + write invalidation; off-voice preview skips ASR workers and uses single-flight lock | Single-flight preview lock prevents concurrent Python TTS spawns |

## S3. Module 1 — Phonon em-dash normalization (`phonon-emdash`)

### S3.1 Normalization before synthesis

Add pure speech-text normalization before Phonon synthesizes audio in both:
- `normalizeSpeech(text)` exported from
  `skills/incantation/scripts/engines/sherpa.mjs` and called inside
  `synthesize(text)` before `phonon.say(clean)` (`sherpa.mjs:201, :205`), and
- `normalize_spoken_text(text)` inside
  `skills/incantation/scripts/engines/phonon-worker.py` (with `isinstance(text, str)`
  guard), called directly before `tts.synth(text, voice=voice)`.

Displayed text in **What was said** (`lines` / `said` / `spoken`) stays
unmodified; only the string passed to TTS is normalized.

Normalization rules (normalizing `\r\n` / `\r` to `\n` first, preserving `\n`
via `[ \t]*`):
1. Strip trailing dash immediately before a closing quote (`"Wait—"` ->
   `"Wait"`, `"Really?—"` -> `"Really?"`):
   `[ \t]*[—―]+(?=[ \t]*["”'’](?:$|[\s,.;:!?]))` -> `""`. Opening quotes
   immediately before letters stay separated as `, "`.
2. Punctuation before an em dash (`U+2014`) or horizontal bar (`U+2015`):
   `([,.;:!?])[ \t]*[—―]+[ \t]*` -> `\1 `.
3. Punctuation after a dash: `[ \t]*[—―]+[ \t]*([,.;:!?])` -> `\1`.
4. Strip leading/trailing em dashes (`^[ \t]*[—―]+[ \t]*`,
   `[ \t]*[—―]+[ \t]*$`) and standalone en-dash lines (`^[ \t]*\u2013[ \t]*$`)
   with `/gm`.
5. Replace remaining mid-clause em dashes (`[ \t]*[—―]+[ \t]*`) and spaced en
   dashes (`[ \t]+\u2013[ \t]+`) with `, `, keeping hyphenated compounds
   (`one-on-one`) and unspaced ranges (`2–4`, `1-2`) untouched.
6. Collapse repeated horizontal spaces/tabs `[ \t]{2,}` to `' '` and trim lines.

**Retired profile & empty post-normalization handling:**
- In `sherpa.mjs` `synthesize(text)`: keep `if (typeof text !== 'string' || !text || !phononVoice) return null;`
  BEFORE normalization so retired/invalid profiles still return `null`
  (`tests/incantation-sherpa.test.mjs:203-209`). If non-empty input normalizes to
  `""` (e.g. `"—"` or `" – "`), return a valid 16 kHz mono silent WAV
  (`wav16(new Float32Array(160), 16000)`, 10 ms silence) rather than `null` so
  `listen.mjs` `speakOne` does not emit `'say-failed'`.
- In `phonon-worker.py`: if `not normalize_spoken_text(text).strip()`, write
  `{"ok": True, "rate": tts.sample_rate, "pcm": ""}` cleanly without calling
  `tts.synth("", voice=voice)`.

### S3.2 Spoken-prose contract & line budget

Update `skills/incantation/references/CONTRACT.md`, `SKILL.md` (`497` lines; must
stay `< 500` lines per `tests/incantation-skill.test.mjs:364`),
`references/contract.changelog.md`, and `references/apps.md` so spoken lines
avoid em dashes. To keep `SKILL.md` `< 500` lines across Modules 1, 3, and 4,
condense verbose prose examples cleanly into `references/apps.md` and
`references/tuning.md` while keeping ALL security/safety gates (`Start` step 1
`Who asked`, `Heard is not typed`, `Clear yes`, fixed `Stops`, never-speak list,
and zero `setup.mjs` references outside `ALLOWED` / `## Start`) intact.

## S4. Module 2 — Unified transcript in MCP Apps (`unified-transcript`)

### S4.1 Server-side `lines` in `brigade/voice/voice.ts`

Keep internal relay tracking symbols `type Line` (`L64`) and `lines` (`L110`)
unchanged; add separate transcript types:

1. Define `export type TranscriptLine = { from: 'mic' | 'chat'; who: string; text: string }`
   compatible with `browser.ts`'s `Line`.
2. Maintain `transcript: TranscriptLine[]` capped at `MAX_LINES = 40` and
   `MAX_LINE_CHARS = 4000` (`spec 0035` S3.4).
3. In `take(items)` (`L163`), append **one `TranscriptLine` per delivery** using the
   same space-joined text (`words.join(' ')`) that feeds `heard` and `pending.heard`
   (`[spokenText]`), and in `lose()` expand each queued turn in `current.heard`
   (sliced to `MAX_LINE_CHARS`), so `words.missed.includes(line.text)` always
   matches `isLost` for both multi-`Heard:` single deliveries and multi-turn
   queued batches (`from: 'mic'`, `who: 'You'`, `slice(-MAX_LINES)`).
4. In `show(line, answer)` (`L409`), **after** its early-return guard
   (`if (!hasFailed && !PLAYED.includes(answer)) return` at `L411`), append
   `{ from: 'chat', who: 'Chat', text: line.slice(0, MAX_LINE_CHARS) }` and
   `slice(-MAX_LINES)`. (Module 3 maps `'chat'` `who` dynamically.)
5. Clear `transcript = []` on `voice_start` and inside `finish()` (`L507`). When
   `!isOn()` (`'closing'` and `'over'`), `view()` continues returning
   `{ state: phase, why: end?.word }` with zero words (`spec 0023` S5.2).
6. While `isOn()`, `view()` returns
   `{ state: 'on', mic, heard, said, lines: transcript, missed, notices }`.

### S4.2 Client-side rendering in `brigade/voice/page.js`, `DESIGN.md`, and `states.html`

1. In `brigade/voice/page.js`:
   - Track `let usesTalk = false` ONLY from genuine server `voice_view` data
     carrying `Array.isArray(given.lines)` (NOT inside `begin()` at `L230`, whose
     `nothing()` initializes local `{ lines: [] }`; reset `usesTalk = false` when
     returning to `'ready'`).
   - Preserve `words.lines` in `take(given)` across `'closing'` and `'over'`
     (clearing only on a fresh start or `'ready'`). Thus `voice.ts` `finish()`
     still emits zero words on `'over'` while client DOM keeps **What was said**
     and `.lost` highlights visible (`I13`).
   - Hide `heard()` (**Last heard**) whenever `usesTalk || words.lines.length > 0`.
     When `usesTalk && words.lines.length === 0` during `'on'`, render
     `What was said` with empty text `"Nothing yet."`. Legacy fixtures
     omitting `lines` keep `usesTalk === false` and render `heard()`/`said()`.
   - In `PARTS.over` (`L571`): render `words.lines.length > 0 ? talk() : [words.heard && heard(), said()]`.
2. Update `brigade/voice/DESIGN.md` (`I8`, `I10`, `I13`, `I28`, `I33`) and
   `brigade/voice/states.html`, plus `tests/incantation-page.test.mjs:199,217`.

## S5. Module 3 — Wisp settings, cues, compact `Your name`, and live names (`wisp-settings`)

### S5.1 Settings storage, 6-key patch allowlist, cache, and rule 6b boundary

Extend `SETTINGS_KEYS` in `skills/incantation/scripts/lib.mjs` (and update
`kept(home)` at `setup.mjs:90-98` to preserve explicit keys `name`, `preset`,
`cues`, `customCues`, `nameGatedCues`, `proactiveGroup`, and `dip`):

| Key | Validation rule (strict on `parseSettings` and `patchSettings`) | Default when omitted |
| --- | --- | --- |
| `name` | Existing `isName(v)` (`<= 24` chars, `\p{L}\p{M}` words) | `'Wisp'` (`DEFAULT_NAME`) |
| `preset` | One of `'wisp' \| 'crisp' \| 'playful' \| 'quiet'` | `'wisp'` |
| `cues` | Array `<= 24` unique strings, every entry in `WISP_CUES` | Active preset's starter cues |
| `customCues` | Array `<= 8` plain objects `{ text, on }` (`Object.keys` length `2`), raw `text` `<= 128` code units pre-clean, cleaned via `cleanCueText` to `1..28` code points matching no control/bidi/lone-surrogate chars, case-insensitive unique across `customCues`; persist ONLY cleaned `text` | `[]` |
| `nameGatedCues` | `typeof v === 'boolean'` | `true` |
| `proactiveGroup` | `typeof v === 'boolean'` | `false` |

**Security & compatibility invariants:**
- **`WISP_PATCH_KEYS` allowlist:** `patchSettings(home, patch)` and
  `setup.mjs settings --stdin` accept ONLY exact own keys in
  `['name', 'preset', 'cues', 'customCues', 'nameGatedCues', 'proactiveGroup']`
  (plus `{ reset: true }` alone). Any other key (`recorder`, `pageMic`,
  `engine`, `profile`, `device`, `endOfSpeechMs`, `dip`, `__proto__`) is rejected.
- **`cleanCueText`:** Strips `HIDDEN` (`lib.mjs`) + `\p{Cs}` lone surrogates +
  C0/C1 control chars, collapses `[ \t]+`, trims; `Array.from(cleaned).length`
  must be `1..28`.
- **Clean defaults:** Omit optional keys equal to defaults on write so clean
  defaults and **Reset to Wisp** (alongside default room switches) stay readable
  by older `main` listeners.
- **Pre-install & malformed fallback:** `readWispSettings(home)` mirrors
  `statSync().isFile()`, `MAX_FILE` (`1_000_000`), and `Object.hasOwn`; catches
  `ENOENT` (returns `{ installed: false, ...defaults }`) AND catches malformed
  JSON / invalid keys (returns `{ installed: true, corrupt: true, ...defaults }`)
  without throwing to `web.ts:222` (`service.log`). `patchSettings` and `reset`
  refuse when `settings.json` does not exist (`installed: false`, zero mkdir via
  checking `settings` / `preview` BEFORE `ensureState` in `setup.mjs:147`).
- **Cache & error hygiene:** Cache `readWispSettings(home)` by
  `{ mtimeMs, ctimeMs, size, ino }` (invalidating on local write). All read/write/preview
  helpers catch fs/JSON/child errors locally and return fixed refusal strings
  (never quoting file paths, OS username, stderr, or cue text in `service.log` or
  logs; every refusal carries `NEXT: ...` per `tests/refusal-next.test.mjs`).
- **Rule 6b (`brigade/` import boundary):** Pure constants + `readWispSettings`
  live in `brigade/voice/settings.ts`, parity-tested against `lib.mjs` by
  `tests/incantation-settings-parity.test.mjs`. Writes (`setup.mjs settings --stdin`)
  and off-voice previews (`setup.mjs preview --stdin`) run via `execFile`
  (`shell: false`, stdin capped at `64 KiB`, `env` forwarding `{ HOME: home, USERPROFILE: home }`
  so tests never touch real `~/.grimoire/`).

### S5.2 Wisp-native presets and cues

Retire `Combobulating.`, `Clauding.`, `Julienning.` from `SPINNERS` (`listen.mjs`),
`WISP_CUES`, `SKILL.md:96`, `CONTRACT.md:234`, and `tests/incantation-listen-fixture.mjs:59`.

`WISP_CUES` (12): `'Mm-hmm.'`, `'Listening.'`, `'One sec.'`, `'Let me see.'`,
`'On it.'`, `'Looking into it.'`, `'Checking.'`, `'Pondering.'`, `'Percolating.'`,
`'Noodling on it.'`, `'Ooh, let me look.'`, `'Right away!'`.

Presets (`FAMILIAR_PRESETS`):
- `wisp` (**Wisp** — Warm and attentive): `['Mm-hmm.', 'Listening.', 'One sec.', 'Let me see.', 'On it.', 'Pondering.']`
- `crisp` (**Crisp** — Brief and direct): `['One sec.', 'On it.', 'Checking.']`
- `playful` (**Playful** — Lively and curious): `['Ooh, let me look.', 'Percolating.', 'Noodling on it.', 'Right away!']`
- `quiet` (**Quiet** — Minimal audio cues): `[]`

### S5.3 App-only `voice_settings`, listener `reload`/`preview`, and Phonon preview

1. **`brigade/voice/tools.ts` & `server.ts`:**
   - Extend `Tool` schema typing and `appOnly` for optional properties,
     `'array'`, `items`, `maxItems`, and nested object schemas. Update `fits()`
     (`server.ts:55`) to reject `Array.isArray(args)`, validate `'array'` items,
     enforce `maxLength` pre-clean caps (`128`), and enforce mutual exclusion
     among `{}` (read), `{ reset: true }`, `{ preview }`, and `WISP_PATCH_KEYS`
     patches (rejecting `{ reset: false }` or `{ reset: true, name }`). Update
     `server.test.mjs:48,844-846` (`ofPage` = 7).
   - Register `voice_settings` with `_meta: { ui: { visibility: ['app'] } }`.
   - In `callOfPage` (`server.ts:128`): enforce `sender === 'page'`, refuse if
     `voice?.isActive() && voice.chat !== chat`, and handle BEFORE `if (!voice?.isOn())`
     (`L143`) so settings work across `ready`, `on`, `closing`, and `over`.
   - For `{ preview }`: ALSO refuse if `voice?.isActive() && !voice.isOn()`
     (`closing`) or `(!voice?.isActive() && readMic(home))` (`elsewhere`, avoiding
     audio collision with an external Claude Code listener). Serialize mutations
     and previews via per-server `inTurn` promise queue and single-flight lock;
     refuse concurrent preview cleanly.
2. **`brigade/voice/browser.ts` & `Voice` interface (`voice.ts`):**
   - Expose `reload()` and `preview(text)` on `Voice` (`voice.ts:83-102`).
   - Add `'voice_settings'` to `page()` phone refusals (`browser.ts:384`), gate
     `wisp` behind `!isPhone` in BOTH `view(isPhone)` `ready` (`L236`) and `on`
     (`L246`), refuse mutations/previews when `isInPaneNow` is `true`
     (matching `0044` Q1), serialize via `inTurn` queue, and update strict
     `deepEqual` assertions in `browser.test.mjs:84, 89, 91, 269`.
   - Standardize refusal mapping: `browser.ts` returns `{ refused: <message with NEXT:> }`
     and `server.ts` returns `refused(message)` (`isError: true`, converted by
     `bridge.js` into `{ refused }`).
3. **Listener IPC (`holder.mjs`, `listen.mjs`, `mic.ts`), PC-only preview playback, & off-voice Phonon (`sherpa.mjs`, `setup.mjs`):**
   - Add `'reload'` and `'preview'` (`typeof given.text === 'string' && given.text.length <= 128`)
     to `VERBS` and `readAsk` in `skills/incantation/scripts/holder.mjs`.
   - Add `reload` and `{ preview, token }` (`<= 256` byte JSON line; rejected
     when `holder !== null` on TCP) in `listen.mjs` & `takeAsk`:
     - `reload` refreshes `settings = readSettings(home)` (retaining old settings
       on parse failure) and atomically replaces `spinnerClips` + `cueEchoKeys`
       via a `cueGen` counter.
     - `preview` refuses `'voice-muted\n'` if `voiceMuted`, or `'busy\n'` if
       `current || playing > 0 || inSay > 0 || spinner`. Otherwise wraps playback
       with `allGates.sound(true, clock())` / `allGates.sound(false, clock())`,
       records the phrase in `recentCueEcho` (`4 s` on `clock()`), normalizes via
       `normalizeSpeech`, synthesizes via live `engine.synthesize`, and plays
       **PC-only**: via `output` when `micFrom === 'pc'` (NEVER calling
       `phonePipe.send`!), or `phonePipe.playPcOnly(wav)` using a new down-frame
       `'z'` (`id` + `wav`, sent by `skills/incantation/scripts/phone.mjs` and
       routed inside `brigade/service/phone-sound.ts` strictly to `'page'`
       hearer ID — NEVER broadcasting `'w'` frames to joined LAN guest
       `phone?.id`!). Never updates `spoken`, `said`, `plays`, or `asked`.
   - Add `reloadMic(home)` (best-effort if listener up) and `previewMic(text, home)`
     (`patienceMs: 15_000`, checks `ping` on socket failure so an older running
     listener returns `"Restart voice to preview cues."` rather than spawning a
     competing off-voice Phonon) to `brigade/service/mic.ts`. Pass `patienceMs: 15_000`
     in `voice.ts` `listener.ask('preview', { text }, 15_000)`.
   - Off-voice preview (`setup.mjs preview --stdin`):
     - In `sherpa.mjs`: fix `loadModels()` guard to `if (phonon) return;` (running
       ASR only when `!ttsOnly && !sherpa`), add `child.stdin.on('error', () => {})`
       and `phononWorker.close()` (`stdin.end()` + `child.kill()` + grace
       `SIGKILL`) called from `engine.close()`.
     - In `setup.mjs preview --stdin`: cap stdin `64 KiB`, pass `tempDir: runDir(o.home)`
       to `makePlayer`, enforce `20_000 ms` internal timeout (`< 25_000 ms` parent
       `execFile` timeout) and `SIGTERM`/`SIGINT` cleanup calling `handle?.stop()`
       and `engine.close()`.

### S5.4 Live transcript labels & `GRIM-225` Antigravity/Codex name sync

1. Both `voice.ts` and `browser.ts` dynamically label `'chat'` rows at `view()`
   time from current `readWispSettings(home).name` (`'Wisp'` default), and
   `browser.ts` labels owner `'mic'`/`mine` `'phone'` rows `${ownerName} (host)`.
2. `page.js` `isSameLine` ignores `who` changes on `'chat'` rows
   (`a.from === 'chat' && b.from === 'chat' && a.text === b.text`).
3. **`GRIM-225` & mid-session rename sync:**
   - Pass `home` (`ServerOptions.home`, default `homedir()`) from `openServer`
     (`server.ts:63`) into `startVoice` (`voice.ts:105`) and `listener.ts` subprocess
     `env`.
   - `openVoice` (`server.ts`) appends `Familiar name: ${name}.` to `OPENED`/`already`.
   - In `voice.ts:213`, append `· name ${name}` on `ready` and `· name changed to ${name}`
     once on mid-session change **before** `· line ${line.id}` so EVERY `[voice]`
     message still ends with `· line <n>-<mark>` (`tools.ts:15`, `stand-in.mjs:212`,
     `incantation-page.test.mjs:218`). Update `server.test.mjs:169` and
     `tests/brigade-voice.test.mjs:37`.
   - In Claude Code: `setup.mjs name <8 hex>` calls best-effort `reload` on any
     live listener channel after `writeName`, AND `listen.mjs` `reload` tracks
     `lastSettingsName` and queues a whitelisted `WAIT_LINE` notice (`name <cleaned>`
     verified by `isName`, handled in `brigade/voice-relay.ts` `worthATurn`) on mid-session
     rename when `voice_settings` saves from the browser.
   - Update `skills/incantation/references/apps.md:21-22`, `CONTRACT.md:111,190`,
     and `tests/incantation-skill.test.mjs:170-181`.

### S5.5 UI: Wisp Settings popover, compact `Your name`, CSS, and accessibility

1. **Shared CSS & bundling (`page.ts`, `page.css`, `multiplayer.css`, `states.html`):**
   - Move shared `.pop`, `.pop-head`, `.pop-body`, `.pop-foot`, `.switch` into
     `page.css` (bundled into `voicePage()` `page.ts:16` and `browserVoicePage()`
     `page.ts:22`, NOT `phoneVoicePage()`). Add `wisp-settings.js` +
     `wisp-settings.css` to `voicePage()`, `browserVoicePage()`, and `states.html`.
   - Use `.mutes .right` (`margin-left: auto`, `.right ~ .right { margin-left: 0 }`)
     across `.share`, `.wisp-btn`, `.stop` (and `.share`/`.stop` in `phone.js`) so
     PC buttons align cleanly and fit `>= 300 px` (`I26`).
2. **Trigger & popover (`wisp-settings.js`):**
   - Visible on PC only (`!isPhone`) beside `.share`/`.stop` when `on`/`closing`,
     and as a quiet icon button (not a second solid CTA, `I13`) beside
     `Start listening` when `ready`/`over`. Update `seen()` expectations in
     `tests/incantation-page.test.mjs:234-278,597-647` and `openPage`/`openInBrowser`
     `voice_settings` mock handlers.
   - Guard active input focus on 250 ms `voice_view` polls; show pre-install
     notice clearly when `installed === false`; `Escape` closes and restores
     focus to `.wisp-btn`; opening closes Multiplayer and vice-versa.
   - Controls: **Familiar name** (`maxlength="24"` + `Save` + `aria-live`),
     **Personality preset** (`role="radiogroup"`/`"radio"` with arrow keys;
     re-clicking resets starter `cues` preserving `customCues`), **Voice cues**
     (starter `aria-pressed` chips; custom input `maxlength="28"` + `Add`;
     sibling `<button>` toggle + `<button aria-label="Remove cue ...">×</button>`
     never nested; `showHidden()` rendering; `.touch` >= 44 px), **`Preview cue`**,
     **`Reset to Wisp`**, and **`Close`**.
3. **Compact `.owner` (`Your name`) above `.code` (`multiplayer.js` / `multiplayer.css`):**
   - Place `.owner` inside `.pop-body` immediately above `.code` (when active)
     and directly below `.caution`/group block when `!isOn`/`why`, changing
     `.owner` CSS padding from `12px 14px 14px` to `12px 0 0` (`multiplayer.css:45`).

## S6. Module 4 — Group multiplayer voice behavior (`group-multiplayer`)

### S6.1 Counting 2+ people across service, `SharedSound`, and listener

1. A room has **2+ people** when `1 (host) + count(joined phones where mine !== true) >= 2`.
2. Keep `PIPE_VERSION = 2`. Add `room: 1` to `run/phone` in `skills/incantation/scripts/phone.mjs:194`.
3. Add `room(peers: number): void` and `syncRoom(): void` on `PhoneSound`,
   `openPhoneSound`, and `SharedSound.join()` -> `PhoneSound` (`brigade/service/phone-sound.ts:311-351`):
   - `openPhoneSound` tracks `latestPeers`, writes `'u'` (`4-byte uint32BE`) ONLY
     when `at.room === 1`, emits `'u'` in `joinPipeNow()` on connect after `'k'`/`'v'`,
     and `syncRoom()` / `room(peers > 0)` connects via `ensureConnected()` when
     `!pipe` and `run/phone` exists.
4. `brigade/service/phone.ts` emits `sound?.room(nonMineCount)` on `phones.json` init (`openPhoneAccess`),
   `on()`, `join`, `remove`/`leave`/`drop`, `mark(id, mine)`, in `check()` when
   `isOn && nonMineCount > 0`, and emits `sound?.room(0)` in `off()` and `erase()`.
   `brigade/voice/browser.ts` calls `sound.syncRoom()` when `started` or `isOnNow`/`voice_view`
   sees active voice so pre-joined phones sync even with `PAGE_MIC_DEFAULTS = []`.
5. `phone.mjs` decodes `'u'` (`body.length === 4`) into `on.room?.(peers)`; `listen.mjs`
   resets `roomPeers = 0` on pipe close and checks `roomPeers > 0 || [...phones.values()].some(p => !isOwnerTag(p.tag))`.

### S6.2 Multiplayer popover group switches & concise workstation notice

1. Pass live `wisp: () => view?.wisp` into `createMultiplayer` (`page.js:29`),
   render **`Name-gated cues in multiplayer`** (default ON), **`Proactive in group rooms`**
   (default OFF), and `"Phones marked \"This is me\" stay one-on-one."` inside
   `.pop-body`. Update `tests/incantation-page.test.mjs:900` caution match.
2. Replace existing multi-clause caution copy with one concise plain sentence:
   > Anyone on this Wi-Fi with the code can join and talk to ${familiarName},
   > which can run commands on this PC.

   GRIM-326, by the owner's ask by voice that the warning be one short, friendly
   sentence: it drops what joining lets a person hear (spec 0034 S10 and the
   popup's own lines say it) and the tool-limit and personal-laptop clauses.
3. No per-speaker voice-layer permission gates inside `listen.mjs`, `phone.ts`,
   or `voice.ts`.

### S6.3 Name-gated cues and custom-cue echo suppression in `listen.mjs`

1. `isNameAddressed(text, familiarName)` (`lib.mjs`): NFC-normalizes inputs,
   maps `’` -> `'`, collapses `[ \t]+` / `\s+`, escapes metacharacters, matches
   `(?:^|[^\p{L}\p{M}\p{N}])<name>(?:$|[^\p{L}\p{M}\p{N}])` (`'iu'`).
2. **Dynamic cues & 4 s `clock()` cue echo:** Atomically replace `spinnerClips`
   and rebuild Unicode `\p{L}\p{N}` `cueEchoKeys` (skipping empty keys) on
   startup and `reload`. Check `recentCueEcho` (`lastCueAt` / `clock() - playedAt <= 4000`)
   independently of `turn.overlap` (`gate.mjs` `echoHoldMs = 1500` ms), covering
   both spinner cues and live `preview` phrases.
3. **Cut-turn safe cue timing:**
   - Gate BOTH `!e.cut` AND `cut-over` pre-STT calls (`onFrame:1292,1300`;
     `onPhoneFrame:1411,1418`) behind `!(isGroupRoom() && settings.nameGatedCues !== false)`.
   - Track `chainNamed = new Set()` across cut chunks (`e.cut`).
   - In `settle()`, capture `const hadCurrent = Boolean(current)` before `L922`;
     **after `isHeardTwice` (`L915`)**: if `turn.cut` and `isNameAddressed(...)`,
     record `chainNamed.add(turn.chain)`. When `!turn.cut`: play one active cue
     if `isGroupRoom() && settings.nameGatedCues !== false && !hadCurrent && !passes && (turn.tag || !silenced()) && !voiceMuted && spinnerClips.length > 0 && (isNameAddressed(...) || chainNamed.has(turn.chain))`
     (and `chainNamed.delete(turn.chain)`).
   - Also in `cut-over` / `endChain(chain)` (and on discarding a chain via
     `stt-dropped`/fragment/echo): if `chainNamed.delete(chain)` was true and
     group-gating applies with `!current && !voiceMuted && spinnerClips.length > 0`,
     play one active cue cleanly (eliminating the 30 s cut dead zone and `Set` leak).

### S6.4 Listener room metadata & group say-back safety

1. In `listen.mjs` `serve()`, **strictly inside `if (queue.ready(now))`**, compute
   `inGroup = isGroupRoom() || Boolean(speaker && !isOwnerTag(speaker))`; push
   `settings.proactiveGroup ? 'room: group proactive' : 'room: group'` ONLY when
   `inGroup` is true (permitted by `listen.mjs` stdout validator regex).
2. Update `skills/incantation/references/CONTRACT.md`, `skills/incantation/SKILL.md` (`< 500` lines), `skills/incantation/references/contract.changelog.md`,
   `skills/incantation/references/apps.md`, `skills/incantation/references/tuning.md`, and `brigade/voice/tools.ts:23` (`YES`):
   - **One-on-one** (no `room:` line): answer every real turn as today.
   - **Group room, direct only** (`room: group`, default): stay silent unless
     directly addressed by configured name (`Wisp`), **preserving fixed unaddressed `Stops`**
     (`"wait"`, `"stop"`, `"that's all"`, `"goodbye"`, `"we're done"`).
   - **Group room, proactive** (`room: group proactive`): quiet during banter;
     answer when named; chime in only for clear task or safety/correctness risks.
   - **Group say-back rule (`<name>, yes`, preserving `0034` S13 claim 13):**
     A turn in `room: group*` starting with `<name>` + `,`/`:`/space + clear `yes`/`go ahead`/`yeah`
     confirms the pending say-back **ONLY** when:
     1. Its speaker tag is PC mic `[voice]` or a phone marked **This is me**
        (`[voice from the owner on "..."]`), **never** a guest phone (`[voice from <person> on "..."]`),
     2. It is the **sole `Heard` turn** in its delivery (never bundled via `| then:`
        or multiple `Heard:` lines), and
     3. No `say-failed`, `say-no-player`, or extra `plays > 0` (progress/nudge)
        occurred after the say-back, no addressed turn contradicted or changed
        the topic, and either (`plays 1` **without `interrupted`** was observed
        before/on intervening silent `plays 0` turns + `plays 0` on `<name>, yes`)
        OR (`plays 1 · interrupted` occurred directly on `<name>, yes`).
     *(Note: `voice.ts` `asked` remains a `working()` `'waiting'` gate cleared on
     first turn `turn > asked` in 1-on-1 MCP Apps; multi-speaker MCP App room
     state moves to `GRIM-321`.)*

## S7. Claims

- **C1:** `normalizeSpeech` (`skills/incantation/scripts/engines/sherpa.mjs`) and `normalize_spoken_text` (`skills/incantation/scripts/engines/phonon-worker.py`) normalize em dashes (`—`), horizontal bars (`―`), and spaced en dashes (` – `) with CRLF/quote/newline parity; retired profiles still return `null`; `synthesize("—")` returns a 10 ms 16 kHz silent WAV; display text is unchanged; and `skills/incantation/SKILL.md` (`< 500` lines) and `CONTRACT.md` forbid spoken em dashes.
- **C2:** `brigade/voice/voice.ts` returns chronological `view.lines` (`TranscriptLine[]`, capped 40 / 4,000 chars) while `isOn()`, and `finish()` returns `{ state: 'over', why }` with zero server words.
- **C3:** `brigade/voice/page.js` tracks `usesTalk` only from genuine server payloads, hides **Last heard** when `usesTalk || words.lines.length > 0`, renders unified `talk()` in `PARTS.over`, and matches updated `brigade/voice/DESIGN.md`, `brigade/voice/states.html`, and `tests/incantation-page.test.mjs`.
- **C4:** `SETTINGS_KEYS` in `skills/incantation/scripts/lib.mjs` validates new keys strictly; `patchSettings` uses the 6-key `WISP_PATCH_KEYS` allowlist and omits default values; pre-install reads return defaults while patches refuse without creating folders; `brigade/voice/settings.ts` catches fs/parse errors locally and passes `tests/incantation-settings-parity.test.mjs`.
- **C5:** Default cues contain only Wisp-native phrases (`Combobulating.`, `Clauding.`, `Julienning.` retired across `skills/incantation/scripts/listen.mjs`, `SKILL.md`, `CONTRACT.md`, and `tests/incantation-listen-fixture.mjs`).
- **C6:** `voice_settings` schema supports optional fields and arrays (`brigade/voice/server.ts` `fits()`), is `app`-only, refuses models, non-holder chats, phones, and `isInPaneNow` Browser-pane writes/previews, returns `elsewhere`/`busy`/`voice-muted` cleanly, reloads live listeners, broadcasts previews PC-only (`'z'` pipe frame), and closes off-voice `phonon-worker.py` with zero leak.
- **C7:** Selecting any preset resets starter cues preserving `customCues`; custom cues enforce clean `<= 28` code points, max 8 items, sibling `<button>` toggle + `×` remove; **Preview cue** never touches `plays`/`lines`; **Reset to Wisp** restores defaults.
- **C8:** `brigade/voice/voice.ts` and `brigade/voice/browser.ts` label `'chat'` rows dynamically, `page.js` `isSameLine` ignores `'chat'` label changes, `open_voice` / `[voice] ready` / mid-session sync pass `· name` before `· line <n>-<mark>`, `WAIT_LINE` + `brigade/voice-relay.ts` relay browser renames, and `skills/incantation/references/apps.md` points renames to **Wisp settings**.
- **C9:** Shared popover CSS loads in `voicePage()` and `browserVoicePage()`; **Wisp settings** trigger/popover renders on PC views only (`I13`/`I26` 300 px fit, keyboard radiogroup, Esc focus return, `showHidden()`, `.touch` 44 px); Multiplayer renders `.owner` directly above `.code` (`padding: 12px 0 0`) and visibly when off.
- **C10:** `room: 1` guards `'u'` on `PIPE_VERSION = 2`; `PhoneSound.room` / `PhoneSound.syncRoom` (exposed by `SharedSound.join()`) and `brigade/service/phone.ts` track `nonMineCount`, sync pre-joined/restarted phones even with `PAGE_MIC_DEFAULTS = []`, reset `room(0)` on `off()`/`erase()`, and keep `mine: true` solo (`1-on-1`).
- **C11:** Multiplayer popover reads live `view.wisp`, renders **Name-gated cues in multiplayer** (ON), **Proactive in group rooms** (OFF), the `"This is me"` 1-on-1 note, and the concise single-sentence workstation warning with zero private config jargon.
- **C12:** `isNameAddressed` handles NFC, `’`, multi-word spaces, `\p{L}\p{M}\p{N}` boundaries, punctuation, and rejects `"whisper"`.
- **C13:** Group mode + `nameGatedCues` ON suppresses both `!e.cut` and `cut-over` pre-STT cues on PC and phones, preserves `chainNamed` across cut chunks (`cut-over`/`endChain`), skips post-STT cues on barge-in/`passes`, fires only when named, and suppresses `customCues`/`preview` echo over `4 s` on `clock()`.
- **C14:** Toggling `nameGatedCues` OFF restores immediate cues; `reload` refreshes `settings` and atomically replaces `spinnerClips` (`quiet` `[]` yields silence).
- **C15:** `skills/incantation/scripts/listen.mjs` `serve()` emits `room: group` / `room: group proactive` strictly inside `if (queue.ready(now))` for 2+ rooms, and omits it in 1-on-1.
- **C16:** `CONTRACT.md`, `SKILL.md` (`< 500` lines), `contract.changelog.md`, `apps.md`, `tuning.md`, and `brigade/voice/tools.ts:23` (`YES`) pass `athanor run scan` and codify direct addressing, unaddressed fixed `Stops`, and guest-phone-free `<name>, yes` group confirmations.

## S8. Verification, rollout, and stop

1. **Suites & gates (per ticket + full stack before Ready):**
   - `tests/incantation-sherpa.test.mjs` (Node spawn fake + Python `normalize_spoken_text` check),
     `brigade/voice/server.test.mjs`, `brigade/voice/browser.test.mjs`, `tests/incantation-page.test.mjs`,
     `tests/incantation-setup.test.mjs`, `tests/incantation-listen*.test.mjs`, `tests/incantation-skill.test.mjs`,
     `tests/incantation-wiring.test.mjs`, `tests/incantation-settings-parity.test.mjs`,
     `tests/brigade-voice.test.mjs`, `tests/refusal-next.test.mjs`, `brigade/service/mic.test.mjs`
   - `athanor run check` (including rule 6b), `node scripts/toc.mjs --check`,
     `scripts/typecheck.mjs`, `athanor run scan -- skills/incantation`,
     `athanor run plugin-test`, `claude plugin validate --strict`,
     and on Windows for `brigade/`: `node scripts/record-brigade-stats.mjs`
   - Security docs updated before merge: `docs/security/threat-model.md` and
     `docs/security/brigade.md`.
2. **Stacked delivery:** Four Draft PRs under GRIM-313 (`phonon-emdash` ->
   `unified-transcript` -> `wisp-settings` -> `group-multiplayer`), `gh stack link`,
   marked Ready together after Test lenses & all checks pass.
3. **Rollback:** Reset **Wisp settings** (which removes `preset`, `cues`,
   `customCues`, `nameGatedCues`, and `proactiveGroup` from
   `~/.grimoire/incantation/settings.json` because S5.1 omits keys equal to
   defaults, while keeping `name`) and ensure room switches are back to
   defaults before reverting code to `main`, because older `main` listeners
   reject unknown keys in `settings.json`.
4. **Stop:** Release Linear claim with `Backlog`/`Todo` comment if blocked.

## S9. Needs a human

1. **Lead checkpoint picks logged under standing go-ahead:** deferred `GRIM-321`;
   defaults (`Proactive` OFF, `Name-gated cues` ON, `1 + non-mine phones >= 2`);
   compact `.owner` above `.code`; rule-6b parity seam (`settings.ts` + `setup.mjs`);
   `over` zero server retention with client `PARTS.over` retention (1-line toggle
   if owner prefers clearing `words.lines` on hang-up); `voice_settings` read/write in
   default browser under `WISP_PATCH_KEYS` (vs gating behind active voice) and
   read-only refusal in Browser pane (`isInPaneNow`); `room: 1` flag (`PIPE_VERSION = 2`);
   PC-only preview routing; strict guest-phone-excluding `<name>, yes` group say-back rule.
2. **Owner PR-review & pre-merge confirmations:** approve `docs/security/threat-model.md`
   (`:130`, `:148`, `:157`, `:241`), `docs/security/brigade.md` edits, and
   `CONTRACT.md` `*Proposed*` clauses; review client `PARTS.over` retention vs
   default-browser `voice_settings` trade-offs; run manual browser/IDE + Windows
   `record-brigade-stats.mjs` smoke checks before merge.
