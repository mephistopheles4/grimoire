# Spec: Incantation is set up in the voice page, and hears every language Cohere knows

Status: a draft, revision 2, for the owner's review. Not in force until the owner merges it. The owner signed off on the design ("I like where the wizard landed so far. I'm ready to build this.", relayed by the lead), which is [`brigade/voice/setup-design.md`](../../brigade/voice/setup-design.md), revision 4, with its comps in [`setup.html`](../../brigade/voice/setup.html). The lead cut the build into four tickets and asked for the first one alone in this pull request (S8). Revision 2 answers the spec pair (executability and unstated lenses); their findings and what became of each are in the record of GRIM-345.

Request: GRIM-345. It builds on [Incantation](incantation/01-philosophy.md) (the local runtime in [ADR 0025](../adr/0025-incantation-uses-one-local-speech-runtime.md), the page in Codex and Antigravity in [ADR 0028](../adr/0028-incantation-follows-each-apps-start-boundary.md), Wisp settings in [ADR 0033](../adr/0033-incantation-keeps-the-familiar-name-in-local-settings.md), and the shared page in [Incantation modules](incantation/03-modules.md)).

Tier: Thorough, cut into four tickets, each its own session. It matches no label on the sensitive-work list: no sign-in, no token, no secret and no access control is added or changed. It does add a download from a new Hugging Face repository, which S7 covers.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. The wizard](#s2-the-wizard)
- [S3. Install is the yes](#s3-install-is-the-yes)
- [S4. Cohere hears](#s4-cohere-hears)
- [S5. The language of a turn](#s5-the-language-of-a-turn)
- [S6. Wisp settings](#s6-wisp-settings)
- [S7. What leaves the machine](#s7-what-leaves-the-machine)
- [S8. How it is built](#s8-how-it-is-built)
- [S9. Claims](#s9-claims)
- [S10. Not in this version](#s10-not-in-this-version)
- [S11. Open](#s11-open)
- [S12. T2: the wizard as built](#s12-t2-the-wizard-as-built)
- [S13. T3: Wisp settings as built](#s13-t3-wisp-settings-as-built)
- [S14. T4: install opens the page](#s14-t4-install-opens-the-page)
- [S15. Every English voice (GRIM-388)](#s15-every-english-voice-grim-388)

<!-- /toc -->

## S1. What it is for

**Objective.** A newcomer gets from `/incantation install` to a first heard turn without typing a command or reading the README: the voice page walks them through hearing, the download, the mic and the voice. The owner changes one of those later without downloading the rest again. Hearing understands any of the 14 languages Cohere Transcribe 2.0 nano knows, and finds which one each turn was spoken in, while Wisp answers in the language of its voice.

**The owner's rules,** relayed by the lead, which every part of this spec keeps:

- No sign-in, no token anywhere, no gated model and no redistribution: "I especially do not want people to be putting their token in my app."
- English voices only, from Phonon's ungated English model.
- Nothing on screen is worded as a temporary limit ("for now", "yet", "coming soon").
- No list of hosts on screen.
- The Voice step is built so that more voice languages can slot in, with nothing on screen about it.

**Trade-offs.**

- *Interaction capability against compatibility.* Cohere becomes the default for a new install in the wizard (T2), but a setup with no `hearing` setting keeps hearing with Parakeet. Nobody who has Incantation today downloads anything new or loses a working setup when this lands. The driver is what is cheaper to reverse: the default changes in one place, in the wizard.
- *Flexibility against size.* Cohere runs in the runtime's own Python, as Phonon does, from a pinned ONNX build. That adds no new Python package (numpy and onnxruntime are pinned already), at the cost of one more worker process while voice is on.

## S2. The wizard

The wizard is the design in [`setup-design.md`](../../brigade/voice/setup-design.md), revision 4, as signed off. In short:

1. `/incantation install` checks Node and uv in the chat and opens the voice page. A missing uv stops in the chat with its next step.
2. **Welcome**, then **Hearing** (Cohere, chosen by default, or Parakeet; no language to choose), **Download** (the parts, their sizes, the total and the time beside **Install**; no hosts), **Mic** (by name, with a live level and **Say a line**), **Voice** (Phonon's English voices, each with **Play**; Everly by default), and **Done** (a summary with **Change** on each line, and **Start listening**).
3. The mic and the voice are set up while the download runs. The voice part downloads before the hearing model, so **Play** works early.
4. A later visit opens on the summary, titled `Voice setup`. A change that needs a new part shows that part alone on the Download step, with its own **Install**.
5. In Codex and Antigravity the page is the MCP app, so the same wizard runs there. Codex's small form says `Voice is not set up` and `Press Expand to set it up.`

The page talks to the voice server through new page tools for the plan, an install with progress per part, the mic list and its level, a test line, and the voice list with a preview. T2 names and specifies those tools against the page's present API (`voice_view`, `voice_settings` and the rest), keeping Incantation's rules ([Incantation modules](incantation/03-modules.md)) for what a page tool may answer.

## S3. Install is the yes

Today `SKILL.md`'s Install section has the person type a yes in the chat before anything downloads, because on a first install no mic is open. With the wizard, the page shows the same plan, and **the press of Install on the page is that yes.** A part needed later gets its own plan and its own press. A heard turn never starts a download. One press besides Install fetches: **Play** on a voice not on this computer brings that voice's one file, and the press is the yes for it (S15).

`SKILL.md`'s Install section then shrinks to checking Node and uv and opening the page (T4). Until T4 lands, the typed yes stays as it is, and `setup.mjs runtime plan` and `runtime install` keep working from the chat.

## S4. Cohere hears

**The part.** Hearing is one runtime part, `hearing`, which holds the chosen model: Parakeet (today's, in `parakeet/`) or Cohere (new, in `cohere-nano/`). `pins.mjs` gains one `FILES` group, and each hearing group names its model:

| Model | Repository and commit | Files | Size |
| --- | --- | --- | --- |
| `parakeet` | `csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8` at `84b478d5…` (unchanged) | 4 | 662 MB |
| `cohere` | `onnx-community/cohere-transcribe-2.0-nano-ONNX` at `772ddbc4c50b683b944afd58dc48e1bbc9040797` | 5, below | 546 MB |

A hearing group in `FILES` carries `model: 'parakeet'` or `model: 'cohere'`; a group with none is Parakeet's. Cohere's rows, each pinned by size and sha256 as every other file is:

| File | Bytes | sha256 |
| --- | --- | --- |
| `tokenizer.json` | 1816684 | `e1d0e811976d86979b8d4320d26b52c626b45588b1d9bb39846613bdb054fee5` |
| `onnx/encoder_model_q4.onnx` | 963817 | `785079b9d128be0c60875457f9d532d54a3877f9872a508618951c5806341030` |
| `onnx/encoder_model_q4.onnx_data` | 423022036 | `455bd3e0856f847048a851f46bdbd1ae1b4e270ba2b1f0e9268bfc94a5e4cfaa` |
| `onnx/decoder_model_merged_q4.onnx` | 231730 | `4cfefda868de8c21a6dc61f1b02866fa9a6a2a6adc665f3fa2ed7d7d4aae2a87` |
| `onnx/decoder_model_merged_q4.onnx_data` | 119590912 | `f16753ba8f7be5743b85430768d2f956aee6cf88bd16ca858e2234488a385a67` |

The model is Apache-2.0 and ungated. The four ONNX files' sha256 values equal the ones Hugging Face lists for that commit. `tokenizer.json`'s was computed from a downloaded copy whose git blob id equals the one Hugging Face lists. The worker loads only files the guard found at their pinned sizes, and the install keeps only files that passed their sha256 (the threat model's pinning control).

**The choice.** The settings file gains one key, `hearing`, whose value is `cohere`. It is written only when it is `cohere`, as `dip` is written only when false, so a settings file without it reads the same on an older grimoire. An older grimoire refuses a settings file that holds it, as it refuses any key it does not know, with the guard's `settings` line; the way back is `setup.mjs choose … parakeet` on this version before going back, and the README says so. With no `hearing` key the model is Parakeet. Every reader of the runtime takes the model as a value, never from the environment:

- `checkRuntime`, `partState`, `planRuntime`, `installRuntime` and `verifyRuntime` take `hearing` (`parakeet` by default) and treat the `hearing` part as that model's files. The other model, if it is on disk, is left alone: it is not checked, counted or deleted, so switching back downloads nothing.
- `setup.mjs runtime plan | install | verify [parakeet | cohere]`: the model named, or else the settings' model, read as `kept()` reads its keys (a missing or unreadable file, or a value out of range, means Parakeet), or else Parakeet. The plan's lines keep their shape (`hearing missing 546 MB`). Any other word is the usage refusal, whose text names the new arguments and keeps its `NEXT:` line.
- `setup.mjs choose <index> <stamp> <profile id> [parakeet | cohere]` writes the model named, or keeps the one the settings held. It loads the engine with that model, so on a computer with Cohere's files alone the voices are offered and `choose` succeeds.
- The guard checks the runtime for the settings' model, so a setup set to Cohere with Cohere's files missing or short stops with today's `runtime` line (`Run /incantation install.`). A settings file whose `hearing` is out of range stops with today's `settings` line.

**The engine.** `makeEngine` takes `hearing` from the settings, as it takes `profile`. With `hearing: 'cohere'`, the sherpa engine hears through `engines/cohere-worker.py <runtime>/cohere-nano`, run like Phonon's worker: the runtime's own interpreter with `-I`, no shell, stdin and stdout pipes only, stderr discarded, the state folder as its working folder and the named environment of `workerEnv`. It loads the q4 encoder and decoder once on the CPU and keeps them warm. One JSON line goes in per turn (`{"pcm": <base64 16-bit mono 16 kHz>}`) and one comes out (`{"ok": true, "text": …, "lang": …}` or `{"ok": false}`); `{"ready": true}` follows its warm-up. Turns go to it one at a time, in order. It exits when its stdin closes, and writes nothing. A worker that never sends `ready` makes `warm()` fail within the listener's `warmMs`, as a Parakeet worker that fails to load does today; a worker that dies makes each later turn `null`, which the listener's existing count of failed turns turns into its `stt` stop. It is not restarted in this version. The addon still loads, for the speech detector. Parakeet runs as today.

The worker keeps its decode loop in a function that takes the decoder as a callable and the token ids as values, and loads numpy, onnxruntime and the model only when run as a program, so a test drives the loop with a fake decoder from a plain Python.

## S5. The language of a turn

**Where Cohere says it.** Cohere's prompt is `▁<|startofcontext|><|startoftranscript|><|pnc|><|verbatim|><|xx|>`, with the language token last. The worker runs the decoder on the prompt up to that slot, takes the highest score among the model's 14 language tokens, feeds that token, and decodes greedily from there. The language it took is the turn's `lang`. (The prompt that forced `<|unklang|>` never got a language back, because the model never emits one after the prompt.)

**How it rides with the turn.** An engine's `transcribe(pcm)` may now resolve to a string, as before, or to `{ text, lang }`. The listener reads both in one place, so Parakeet and the test engines need no change. A `lang` is two lower-case letters or is dropped. A queued item carries `langs`, the languages of its turns; when the joiner joins two turns into one, the joined item's `langs` is the union of both.

**The rule of a turn.** Wisp answers:

1. in the language just spoken, when a kept voice speaks it, with that voice;
2. otherwise with the main voice, in the main voice's language.

It is one function, `answerLanguage(spoken, voiceLanguages, mainLanguage)`. The kept voice is the settings' `profile`, and the main voice is that same one: there is one kept voice today. A voice's language comes from one table beside `VOICES`, where every Phonon voice offered is `en`. So today every answer is in English.

**What the model is told.** When a delivery's turns carry a language that is not the answer language, the delivery gets one more line after its heard lines: `spoken <codes> answer <code>`, for example `spoken fr answer en`, the codes being the distinct languages of its turns. `SKILL.md` says what it means: write the spoken reply in the answer language. A turn in English, or one heard by Parakeet, adds no line. Without that line a French turn would get a French reply, read aloud by an English voice. The chat's relay passes the line on as it passes every delivery line but `timing:`.

## S6. Wisp settings

Decision 109, the lead's pick, flagged for the owner. Wisp settings gets three rows built from the wizard's own components, so there is one copy of each step:

- **Mic** and **Voice** open those steps in place: no download is needed for either.
- **Hearing** opens the wizard at Hearing and goes on through Download, where the new model is its own part with its own **Install** (S3).

`/incantation install` opens the full wizard. Wisp's preset cues are not part of this.

## S7. What leaves the machine

- **The download.** Cohere's files come from `huggingface.co` and redirect to `us.aws.cdn.hf.co` (the ONNX files) or to `huggingface.co` itself (`tokenizer.json`), the two Hugging Face hosts the installer already names in `SOURCES` and `HOSTS`; this was checked against the pinned commit before revision 2. No host is added. If a Cohere file ever redirects elsewhere, the installer refuses it as it refuses any host the table does not name, and the host list changes only by the owner's decision. The plan line `hosts …` stays for the chat's plan; the page shows no hosts (S2).
- **No sign-in and no token.** The installer sends no cookie, token or credential to any host (incantation C43), and the worker runs with `HF_HUB_OFFLINE=1`. Nothing asks for or stores a Hugging Face account.
- **The voices.** Phonon's English voices come from `gradium/phonon-voices` at `da6c9ec0d47be8df5c87c730a3aa97187f3229c3`, Apache-2.0 and ungated, from the same Hugging Face hosts. No host is added (S15).
- **No redistribution.** Grimoire ships no model file and no voice sample: every model is fetched from its own repository, at its pinned commit, by the person's own install.
- **Audio and text.** The worker reads a turn's audio from its stdin and answers on its stdout. It writes no file, opens no socket and keeps nothing between turns. The written-out words reach the chat, as Parakeet's do.

## S8. How it is built

Each ticket is its own pull request. They land as one GitHub stack, T1 at the bottom, merged in one step (the owner's words, relayed by the lead as decision 124). T2's part is S12, with its claims 11 to 19, which carry the on-screen rules of S1 (no hosts, no wording of a temporary limit, nothing about other voice languages).

| Ticket | What | Needs |
| --- | --- | --- |
| T1 | Hearing: the Cohere part pinned (S4); the `hearing` setting through setup, the guard and the engine; the worker; the language of a turn and the rule of a turn (S5); README and `SKILL.md` lines for them | — |
| T2 (GRIM-347) | The wizard in the voice page and its page tools (S2), in every app | T1 |
| T3 (GRIM-348) | Wisp settings' Mic, Voice and Hearing rows (S6) | T2 |
| T4 (GRIM-349) | `SKILL.md`'s Install section shrinks to Node, uv and the page (S3) | T2 |

## S9. Claims

T1's claims. Each of 1 to 9 has a test that can fail; 7 also has a manual check, and 10 is checked in review.

1. The pins hold one `hearing` group per model, each at a 40-hex commit, and Cohere's group names the five files of S4 with their sizes and sha256 values.
2. With no `hearing` setting, every runtime function and command acts on Parakeet exactly as before: the same parts, plan lines, install and verify.
3. With `hearing: 'cohere'`, the `hearing` part is Cohere's files alone: the plan counts 546 MB for it, the install fetches them into `cohere-nano/`, verify checks them, and Parakeet's files, on disk or not, are neither needed nor touched.
4. `hearing` is a known settings key whose only value is `cohere`; `choose` writes it when named or kept and removes it on `parakeet`; `choose … cohere` succeeds on a computer with Cohere's files alone; a setup with any other value is refused as settings out of range; `runtime` and `choose` refuse any other model word with the usage line and its `NEXT:` line.
5. The guard and `health()` check the runtime for the settings' model, and `runtime plan` with no settings file plans Parakeet.
6. With `hearing: 'cohere'`, the engine starts `cohere-worker.py` with no shell, `-I`, the runtime interpreter, the state folder and the named environment, sends one `pcm` line per turn, and resolves `transcribe` to `{ text, lang }`; a failed or dead worker resolves it to `null`, as a failed Parakeet turn does.
7. The worker detects the language at the language slot. The unit test drives its decode loop with a fake decoder whose scores at the slot favour `<|fr|>`, and gets `fr` and the decoded words back; with a fixed language it feeds that one. A manual check with the real model, recorded in the pull request with the machine, the time per turn and the worker's warm-up time: a recorded English line answers `en` and a French one `fr`, each with the right words. Its budget: a 5-second line is heard in under 2 seconds on that machine; past it, T2 keeps Parakeet the default and brings the numbers to the owner.
8. `answerLanguage` returns the spoken language when a kept voice speaks it, and the main voice's language otherwise.
9. A delivery with a turn in another language than the answer's carries `spoken <codes> answer <code>`, its codes sorted; two joined turns carry both their languages; a delivery of English turns, or of turns with no language, carries none.
10. The README and `SKILL.md` lines T1 adds name no host and word nothing as a temporary limit.

## S10. Not in this version

- Voices in other languages than English. Phonon's other models are gated, and the owner keeps English alone until they are not.
- A choice of hearing language. Cohere finds it by itself; the worker's fixed-language argument exists for tests only.
- Wisp's preset cues.
- Cohere on a GPU. The provider is `cpu` everywhere (incantation C44, [ADR 0025](../adr/0025-incantation-uses-one-local-speech-runtime.md)).

## S11. Open

- **Cohere on each platform.** The pinned onnxruntime is 1.32.0 on every lock but Intel macOS (1.23.2). Cohere's q4 graph was loaded and run on Windows x64 only. The others are checked when T2 makes Cohere the default: where it cannot load, that platform's wizard keeps Parakeet as its default, with no wording of a limit.
- **Phonon's English catalog**: the real voice names and the line each says on **Play** (T2). Answered in S15.
- **Where `phonon-31m-en` downloads from,** and whether its size differs from today's 104 MB Phonon part (T2). Answered in S15.
- **The mic level before the runtime is on disk** in Codex and Antigravity, where the level comes from the voice server's meter (T2).
- **Whether a line said in the mic test is kept.** The design keeps none (T2).

## S12. T2: the wizard as built

**One page tool, `voice_setup`,** answers the wizard on the voice server (Codex and Antigravity) and on the Brigade service's page for a Claude Code chat, from one module, `brigade/voice/setup.ts`. It is for the page alone, as every page tool is (incantation C1, C30), and takes `act` and the inputs that act needs:

| `act` | Inputs | Answers the page |
| --- | --- | --- |
| `state` | — | whether setup is done, the kept hearing model, voice and mic name, and the install under way |
| `plan` | `hearing` | each part with its state and size, the total and the minutes; no host |
| `install` | `hearing` | starts the runtime install for that model, one at a time |
| `progress` | — | each part's state as the install's own lines say it, and whether it ended |
| `verify` | `hearing` | each part's state after a re-hash |
| `devices` | — | the mics by name and index, the list's stamp, and the kept mic |
| `level` | `mic`, `stamp`, and `after` if the page likes | the newest digits of that mic's level, 0 to 8, one per 30 ms frame; how many have come (`seq`); and whether the mic is live yet (`live`). With `after`, the answer waits until `seq` passes it, at most 1 second, so the page's meter moves as the mic is measured (GRIM-386) |
| `hear` | `mic`, `stamp`, `hearing` | the words and language of one line said into that mic |
| `voices` | — | the voices offered, with their language |
| `play` | `voice` | plays that voice saying its own short line |
| `choose` | `mic`, `stamp`, `voice`, `hearing` | writes them, as `setup.mjs choose` does |

Each runs `setup.mjs` as the settings tool does today: the runtime's own Node, no shell, a fixed working folder, a time limit, and JSON on stdout from a new `setup.mjs wizard <act>` command, so the person's terminal commands keep their words. Nothing a person typed reaches a command line: a mic is its index and the list's stamp, a voice and a model are words from fixed tables.

**What stays with the page.** A mic's name and a heard line go to the page's data alone, never to an answer's text, a log or a file, as heard lines are kept today (incantation C39, C48). A phone's page gets none of it. The page in Claude Desktop's Browser pane runs every act, as a page in any browser does (the owner, 2026-12-09).

**The mic while voice is on.** `level`, `hear` and `play` are refused while voice is on in any chat, with a next step: stop voice first. `level` keeps one capture open while the page asks at least every 2 seconds, and every ask reads that capture, each capture for at most 60 seconds; `hear` records at most 6 seconds.

**The install.** The page's press of Install calls `install` (S3). It runs `setup.mjs runtime install <model>` as a child of the server, which goes on when the page closes; a second `install` while one runs is refused. The installer now fetches the voice before the hearing model (`addon`, `detector`, `python`, `phonon`, `turn`, `hearing`), so Play works early; the plan's lines keep their order. A failed part shows its own state, and **Try again** runs the install again, which fetches only the parts that are not ok.

**The page.** The wizard opens when `state` says setup is not done: no usable settings, or the runtime of the kept model missing. A later visit opens on the summary, from Wisp settings (T3) and from `/incantation install` (T4). Cohere is chosen by default. In Codex's small form, a page with setup not done says `Voice is not set up` and `Press Expand to set it up.` The voice list draws one list for one language: the first six voices, Everly first, and **Show all 37** for the rest (S15).

**Answers to S11 for T2.** Phonon's English catalog is the 37 voices of S15, each saying `Hi, I'm <name>. This is how I sound.` on Play; a voice added to the table in `lib.mjs` shows up with no change to the page. `phonon-31m-en` is today's Phonon part, unchanged, and the voices are S15's. The mic level comes from the voice server's own capture in every app, since no app frame holds the mic. A line said in the mic test is kept nowhere. Cohere on macOS and Linux: CI installs it and hears an English and a French line on both (decision 127); Cohere stays the default on every platform where that passes.

**T2's claims.** Each has a test that can fail; 18 also has a manual check, recorded in the pull request.

11. `setup.mjs wizard plan <model>` answers each part, its state and size, the total and the minutes as JSON, with no host, and the plan's failure line when the plan is not ok.
12. The install fetches `phonon` before `hearing`; the plan's lines keep their order.
13. `voice_setup` is a page tool on the voice server and on the Brigade page: refused from the model and from a phone's page, every act answered in the Browser pane as in any browser, and no answer's text holds a mic's name or a heard word.
14. `install` starts at most one install per server with the model named; `progress` gives each part's state from the installer's lines, and its end.
15. `devices` lists the mics by name with the kept one marked; `level` answers digits alone and ends its capture when the page stops asking; `hear` answers one line's words and language; `level`, `hear` and `play` are refused while voice is on.
16. `play` speaks the named voice's own line, and refuses a voice that is not offered.
17. `choose` writes the mic, the voice and the model through `setup.mjs choose`, and the summary then shows them.
18. The page walks Welcome, Hearing, Download, Mic, Voice and Done, with Cohere chosen, the parts, total and minutes beside Install, and no host on any screen; a later visit opens on the summary.
19. No text the wizard draws holds a host, `for now`, `yet` or `coming soon`, or any word about other voice languages.

## S13. T3: Wisp settings as built

**Voice setup in Wisp settings.** Wisp settings opens with a **Voice setup** section once setup is done: the summary's own rows, `Hears`, `Voice` and `Mic`, in the summary's words, each with **Change**. The rows come from the wizard (`summary()`), and each **Change** closes the popover and opens that step of the wizard on the page (`openAt`), so each step has one copy (S6).

- **Mic** and **Voice** open their step with what is on disk and the mics already known: **Play**, **Say a line** and **Finish** work at once, **Finish** keeps the other two settings as they are, and nothing downloads.
- On a later visit, **Back** from Hearing, Mic or Voice goes to the summary and drops what was changed there: a model picked and backed out of is not kept.
- **Hears** opens Hearing and goes on through Download, where a new model is its own part with its own **Install** (S3).
- **While voice is on**, the three **Change** buttons are held, and the section says `Stop voice to change these: it holds the mic and the speaker.` The wizard is not drawn while voice is on, and its sound acts are refused then (S12).

The pre-install line of Wisp settings drops its `yet`: `Incantation is not set up. Run /incantation install before saving changes.`

**T3's claims.** Each has a test that can fail.

20. Wisp settings shows the kept hearing model, voice and mic in the summary's words, with no host, `for now`, `yet` or `coming soon`.
21. **Change** opens that step of the wizard: Mic and Voice download nothing and **Finish** writes the kept settings with the one changed; **Back** from Hearing, Mic or Voice goes to the summary with the kept model; Hearing goes on through Download, where the new model is one part and nothing downloads before its **Install**.
22. While voice is on, each **Change** is held and the section says why; a press opens no step.

## S14. T4: install opens the page

**The chat checks, the page sets up.** `SKILL.md`'s Install section shrinks to four steps: Node, the listener's stop, `setup.mjs wizard plan cohere` for `uv` (its `why` and the README's line when `ok` is false), and a line that setup is on the voice page and that the press of **Install** there is the yes (S3). No mic number, voice id or yes is asked in the chat, and the mic's name stays on the page. `setup.mjs runtime plan`, `runtime install`, `devices`, `profiles` and `choose` keep working from a terminal, as the README's "Install in a terminal" says.

**How the page opens on the setup.**

- **Claude Code.** The mod takes `/incantation install` typed at this computer: it opens the page as `/incantation browser` does, with `setup` in the service's `open`, and then hands the command on to the skill. From a phone or another client it opens no page, as `browser` does not. The Brigade page whose `open` had `setup` says `setup: true` in its `voice_view` while it is in the ready state; the next open without it does not.
- **Codex and Antigravity.** `open_voice` takes one optional input, `setup`, a boolean. With `setup: true` the server runs the guard, answers that the page is on the setup, and its page's `voice_view` says `setup: true` until an `open_voice` without it. While voice is on, it answers that voice holds the mic and the speaker, and to stop voice first. `references/apps.md` has the model call it for `/incantation install` and run no script.
- **The page.** A first look whose view says `setup: true` opens the summary (`openSummary`), which is Welcome when setup is not done. Any other first look asks `state` as before (S12).

`setup` opens a page and nothing else: it starts no download, opens no mic and plays nothing, and every act behind it stays the page's alone (S12).

**T4's claims.** Each has a test that can fail.

23. `SKILL.md`'s Install runs only `listen.mjs stop` and `setup.mjs wizard plan cohere` in the chat, stops with the plan's `why` when `uv` is missing, says the press of Install on the page is the yes, and asks no yes in the chat.
24. `/incantation install` typed at this computer opens the page with `setup` and goes on to the skill, and from elsewhere opens none; `open_voice` with `setup: true` answers that setup is on the page, refuses a `setup` that is not a boolean, and is held while voice is on; on both, the page's view says `setup: true` until an open without it.
25. A page whose first view says `setup: true` opens on the summary when setup is done and on Welcome when it is not; a plain page with setup done opens as before.

## S15. Every English voice (GRIM-388)

The Voice step offers all of Phonon's English voices, as the design's step 5 draws it. The owner asked for every English voice. The lead chose to keep the 36 beyond Everly optional and to let Play fetch one; the rest are this build's picks, flagged in GRIM-388.

**The catalog.** `gradium/phonon-voices` at `da6c9ec0d47be8df5c87c730a3aa97187f3229c3`, the revision ptts 0.7.1 itself defaults to, is Apache-2.0 and ungated, and needs no sign-in. Its `voices.jsonl` holds 37 voices whose language is `en`: 12 American, 13 British and 12 characters. All 37 are offered. Each is one 256,136-byte file under `voices/`, pinned by size and sha256 in the Phonon part's group. The voices come from `huggingface.co` and its CDN, hosts the installer names already. `phonon-31m-en` is unchanged: same repository, commit and 104 MB.

**Everly is required, the rest optional.** Everly's file and the catalog are required, as today. The other 36 files are optional: a fourth element, `true`, on their rows. An install that holds Everly alone keeps working, unchanged:

- The guard, a part's state and `checkRuntime` read the required files alone. `verify` checks an optional file that is on disk and passes over one that is not.
- The engine offers a voice, and `choose` keeps it, only when its own file is on disk. `health()` asks for the kept voice's file.
- The plan says what the optional files would add on a present part, as `phonon optional missing <n> MB` (10 MB today), and counts it in the total. The page reads parts alone, so it does not show that line.
- An install fetches every file not on disk, optional ones included, so a fresh install brings all 37 inside the Phonon part, about 113 MB. A pinned file already on disk is kept, copied into the stage and hashed again, and never fetched twice.

**The worker** names its voice by the catalog's `voice_id`, so no voice name can match two voices.

**Ids.** A voice's id is its name in lower case, with its words joined by hyphens: `everly`, `elodie-rose`, `captain-silas-blackwater`. `voice_setup` takes one up to 32 characters long. `brigade/voice/settings.ts` keeps the same ids, and a test holds the two copies equal.

**The Voice step.** Six voices, Everly first and chosen by default, then **Show all 37**, which opens the rest. A kept voice past the first six opens the whole list. One constant in `wizard.js`, `FIRST_VOICES`, sets the six; the owner decides on the six after trying the step. `voices` answers each voice with `here`, whether its file is on this computer.

- **Before Phonon is on disk,** every Play is dashed, and the line under the heading says how far the download has to go: `The voices play once Phonon is on this computer: <n> of <m> MB.`, counting the parts up to Phonon in the order they download. With no install running, it says the line alone.
- **Once Phonon is on disk,** every Play works. **Play on a voice not on this computer fetches that voice's one file first**, from its pin and checked as any download, renamed into place beside Everly; the press is the yes for that 256 KB. A fetch that fails plays nothing and gives `play`'s refusal, with its next step.
- **Finish** keeps only a voice that is on this computer. While the chosen voice is not, Finish waits and says `Press Play to bring this voice here.`
- **The line on Play** is Wisp saying hello in that voice, by the name the person gave it in Wisp settings: `<greeting>, I'm <name>.` and one short ask, each picked at random, the greeting from `PLAY_GREETINGS` (`Hello there`, `Hi`, `Hey there` and others) and the ask from `PLAY_ASKS` in `wizard.mjs`, such as `Do you want to pair up?` (the owner, through the lead).
- **Loading.** From the press until the sound starts (the voice's file, the model's warm-up and the line's synthesis), the pressed Play shows a turning ring, labelled `Loading <voice>` and busy; then it is **Stop**, labelled `Stop <voice>`, with the stop sign, for the line's length. Stop, or the spinner, pressed stops the line at once, or before it starts: the page sends `stop`, the voice server ends the run's stdin (`wizard play <voice> held` reads it; a terminal run does not), the run stops its player and ends, and a run still there a second later is stopped. Every other Play is held, dimmed, meanwhile. `play` answers `{ sounding: true, ms }` the moment the sound starts, from a line the run writes then, and the run plays the line out. One Play runs at a time: every other Play is held, and a second `play` is refused with its next step until the line has played. With reduced motion the ring stands still.

**S15's claims.** Each has a test that can fail.

26. The pins hold the file of every English voice offered, at the catalog's full commit: Everly's required with `voices.jsonl`, the 36 others optional, and the Phonon part is 113 MB.
27. An install with no optional voice passes the guard, `checkRuntime` and `verify`; its plan says `phonon optional missing <n> MB`; an install then fetches the optional files alone; a part that gained a file fetches that file alone and keeps the rest after hashing them again.
28. `fetchOptional` brings one optional file of a part on disk, checked against its pin, and leaves nothing else; it refuses a required file, a path that leaves the folder, a part not on disk and bytes that miss the pin.
29. The engine offers a voice only when its file is on disk, and names it to the worker by its `voice_id`; `voices` lists all 37, Everly first, each with `here`; `play` on a voice not on disk fetches it first, and a failed fetch plays nothing.
30. The Voice step shows six voices, Everly first and chosen, and **Show all 37** opens the rest; a kept voice past six opens the list; Play is dashed with how far the download has to go until Phonon arrives; Finish keeps a voice not on disk only once its Play brought it.
31. `play` says `<greeting>, I'm <name>.` with one of `PLAY_GREETINGS` and one of `PLAY_ASKS`, the name from Wisp settings; it answers `{ sounding: true, ms }` when the sound starts, refuses a second `play` until the line has played, and gives the run's refusal when it ends with no sound; the page's Play shows the ring labelled Loading until then, then Playing for `ms`.
32. `stop` ends the Play under way: the run stops its player at once mid-line, or plays nothing when stopped while it loads, and the voice server stops a run still there a second later; the page's Stop, the playing voice's own button, brings Play back at once, and the other Plays are held, dimmed.
