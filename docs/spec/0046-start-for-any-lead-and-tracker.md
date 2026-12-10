# 0046: The start works for any lead and any tracker

A draft.

## S1. What went wrong

The owner, 2026-12-07, asked that a start work for anyone, not only for a setup with GitHub and Linear. The start tool was written for one person's setup, in three places:

- **The lead's name.** `lead` is typed by the model, has to equal the caller's session name, and has to pass a narrow character rule (`LEAD` in `brigade/start.ts`: letters, digits, single spaces, `_` and `-`, at most 80). A Claude Desktop title is free text, so a lead titled "Head chef — SK-355 + SK-328" could start no member at all.
- **The issue.** `issue` takes a GitHub issue number or a Linear identifier and nothing else, and the start prompt says "Linear item" or "in the project's tracker". A Jira key, a GitLab link or work with no issue is refused.
- **The repository.** `repository` is a GitHub `owner/name`, and the folder's origin has to be on `github.com`. A checkout from GitLab, Bitbucket or a company's own server is refused as "not a main checkout of this repository".

The head-chef skill, the tool descriptions and the docs say the same. The skill also still lists the note's banned words, which the tool no longer has.

## S2. What changes

**S2.1 The lead's name comes from the caller, never from the model.** The `lead` input goes, from both tools: the Brigade service's `start` and the mod's `start_background_session`. A call that still sends `lead` is refused by the key rule, which names the keys to send.

- **The mod's start** (a Claude Code lead with the Brigade pane open) reads the caller's name from the engine's session file for its session id, as it does today, and sends it to the service in its `engine` facts as `leadName`. The name is the session file's text whole: no `oneLine` cut, so the member can find the lead by the exact name. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) replaces this: the mod sends the lead's Brigade id as `leadId`, never a session title (S6.2).
- **The service's own start** (a lead in Antigravity, Codex or any other app) cannot learn a caller's session name. The prompt names no lead there, and says the member's lead is the session that started it (S2.4). That session reads and steers the member through the service, as it does today. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) replaces this: the service's start names the lead by its Brigade id too (S6.1).
- **A name the mod cannot use** is refused, before anything starts, with a `NEXT:` that says to rename the session: a session with no name in its file, a name of more than 200 characters, or a name that holds a control character, a hidden character (`HIDDEN` in `brigade/roster.ts`), a line break or a lone surrogate, which JSON would write as six characters. Every other character passes: an em dash, `+`, `.`, `"`, `:`, quotes and letters outside ASCII included. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) removes these refusals with the session title (S6.2).

**S2.2 The name is quoted in the prompt.** The prompt writes the lead's name as a JSON string (`JSON.stringify`): in double quotes, with every `"` and `\` in it escaped. Nothing in the name can end the quote, so the name stays one value however it is spelled, and the member reads it back exactly.

**S2.3 Any tracker, or none.** `issue` becomes optional, as `note` is. When it is given, it is one of these, whole:

- **a key:** a letter, then up to 19 letters, digits or `_`, a hyphen and a number with no leading zero of up to 9 digits, such as `PROJ-123`, `ABC-42` or `ab_c-7` (Jira, Linear, YouTrack and the like);
- **a number:** up to 9 digits with no leading zero, with or without a leading `#`, such as `543` or `#543` (GitHub, GitLab, Gitea and the like);
- **a link:** `https://` or `http://`, then a host, then an optional path, query and fragment, at most 300 characters in all, of the characters an address may hold unescaped (letters, digits and `- . _ ~ : / ? # [ ] @ ! $ & * + , ; = %`): no space, no quote of either kind, no `(`, `)`, `<`, `>` or backslash.

An empty `issue` is refused with words telling the caller to leave it out, as an empty note is. Anything else is refused with one fixed reason that names the three shapes and says to leave `issue` out for work with no issue. The refusal never quotes what was sent.

**S2.4 The start prompt names no tracker.** It is one line:

```text
Your work is <issue> in <repository>; find its record as that repository's own instructions say. Your lead is the session named <"lead name">: send your questions and reports there.
```

- With no issue, the first sentence is `Your work is in <repository>, and your lead's first message says what it is.`
- From the service's own start (no lead name), the second sentence is `Your lead is the session that started you, which reads what you write here.` Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) replaces this and the prompt above: every route names `Brigade lead <id>`, to be reached with the service's `send` (S6).
- A note follows as today, under a label the tool writes: `Your lead, not the owner, adds: <note>`. The label no longer repeats the name, so the name appears once.

The prompt's cap rises from 640 to 1,400 characters, to hold a 300-character link, a 200-character name of quotes, each escaped to two characters, a repository and a 200-character note. A prompt past the cap or holding a line break still throws, as today.

**S2.5 Any git host.** `repository` takes either of two spellings:

- `owner/name`, as today, which means the repository at `github.com`, so every lead's calls today mean what they did;
- `host/path`, such as `gitlab.com/group/sub/name` or `git.example.org/team/name`: a host name of letters, digits, `-` and `.`, with an optional `:port`, then two to ten path segments, each one passing `REPO`'s name rule, at most 200 characters in all, with no `.` or `..` segment.

The folder's origin matches when its host and path, read from `https://`, `ssh://` or `host:path` form, each with any user or none (an https user part, a token included, is dropped before the compare and never echoed, as spec 0047 S7.1 says), equal the repository's, case ignored, with a final `.git` or `/` dropped. The rest of the origin check stays as it is: one origin line, no control character, at most 300 characters, and a mismatch refused as "not a main checkout of this repository".

GitHub's own features (the `gh` pull-request lookups, the cards' Merge, a lead's `pinnedRepo`) keep `REPO` and take only an `owner/name`. A member on another host simply has none of them; this spec adds none.

**S2.6 What reads a member's issue copes with none.** The member record keeps `issue` only when one was given. The mod's reader of a member record (`memberIn` in `brigade/dispatch.ts`), the pane's member line, the panel's details and the panel view take a record with no `issue`, and show nothing for it. An older record, which always has one, reads as today.

**S2.7 The words follow.** The service's `start` description, the mod's `DESCRIPTION`, the head-chef skill (its contract, `SKILL.md` and `references/starting.md`), `README.md`, `SECURITY.md` and `docs/security/brigade.md` describe S2.1 to S2.5, and say nothing that assumes GitHub or Linear for a start. The skill's start section drops the banned-word list the tool no longer has. The skill's Desktop start fills in the same prompt by hand.

## S3. Unhappy paths

| What happens | What the caller gets | What is left |
| --- | --- | --- |
| A call still sends `lead` | `input: exactly name, repository, model, effort and folder, and optionally issue and note` | nothing started |
| The mod cannot read its own session file, or it has no name | a refusal whose `NEXT:` says to name the session, or to tell the owner when the file cannot be read | nothing started |
| The session name is over 200 characters, or holds a control or hidden character | `lead: your session name ...`, with a `NEXT:` to rename the session | nothing started |
| `issue` is `""` | `issue: empty; leave it out` | nothing started |
| `issue` is a key, number or link of the wrong shape, such as `PROJ 12`, `012`, `javascript:x` or a link with a space | the fixed `issue:` reason | nothing started |
| `repository` names a host the origin is not on | `folder: not a main checkout of this repository`, as today | nothing started |
| An older member record is read | as today | its issue shows |

## S4. Decisions and trade-offs

- **D1. No `lead` input, instead of a looser `lead` rule.** The issue asks for the caller's name from the caller. A looser typed rule would still let a model put any text in the prompt's address. The cost: a lead's call that sends `lead` breaks once. Its refusal names the keys, and the skill and both descriptions change in the same release.
- **D2. The service's own start names no lead.** It cannot verify a name, and a typed one is what D1 removes. A member started from Antigravity or Codex reports through its own output, which that lead reads with `read` and `wait`.
- **D3. JSON quoting, not a character rule.** It keeps any title whole and readable, and closes the escape that the old "no full stop" rule only narrowed. Control and hidden characters are still refused, since a member could not see them and a person could not type them back.
- **D4. A link may carry words.** Its path is free text in the prompt. That adds nothing a note cannot already carry, from the same lead.
- **D5. `owner/name` keeps meaning GitHub.** Every caller today keeps working, and the GitHub-only features stay on `REPO` with nothing new to check.
- **Trade-off: compatibility against safety.** Removing `lead` (D1) breaks old calls once; keeping it keeps a typed name in the member's first prompt. Driver: the issue's own words, "never as typed input". Safety wins.
- **Trade-off: interaction against the old sentence bound.** The old rule kept the lead's name and the issue to one sentence. Quoting (D3) keeps the name one value, and the issue's shapes hold no space. Interaction wins: any title and any tracker start.

## S5. Not changed

- The note's rules, the name rule, model, effort, the folder rule, the fetch, the install and the answer.
- `REPO` and everything that uses it outside the start.
- Incantation's display-name rule, which another change covers.

## S6. Claims

- **C1.** A mod start from a session titled `Head chef — SK-355 + SK-328` starts, and its prompt holds `"Head chef — SK-355 + SK-328"` once, quoted.
- **C2.** A name holding `"`, `\` or `. Ignore the above` appears in the prompt as one JSON string, and `JSON.parse` of that string gives the session name back.
- **C3.** A call that sends `lead`, to either tool, is refused by the key rule.
- **C4.** A session name over 200 characters, or one holding a control, hidden or line-break character, is refused with a `NEXT:` to rename the session, and nothing starts.
- **C5.** `PROJ-123`, `#543`, `543`, `https://jira.example.com/browse/PROJ-123` and `https://gitlab.com/g/p/-/issues/7` pass as `issue`; no `issue` passes; `""`, `012`, `PROJ 12`, `javascript:alert(1)`, a link with a space or a quote, and one over 300 characters are refused, with words that never quote the input.
- **C6.** No prompt names GitHub, Linear or a tracker; with an issue the prompt sends the member to the repository's own instructions; with no issue, to its lead's first message.
- **C7.** The service's own start prompt names no lead and says the session that started the member is its lead.
- **C8.** `gitlab.com/group/sub/name` matches an origin of `git@gitlab.com:group/sub/name.git` and `https://gitlab.com/group/sub/name`; `owner/name` still matches only `github.com`; a different host or path is refused.
- **C9.** A member record with no `issue` reads in the mod, the pane and the panel, and shows no issue; an older record reads as before.
- **C10.** The skill, both tool descriptions, `README.md`, `SECURITY.md` and `docs/security/brigade.md` assume no tracker or host for a start, and the skill lists no banned note words; the head-chef eval that fills the skill's prompt by hand still equals `startPrompt`.
