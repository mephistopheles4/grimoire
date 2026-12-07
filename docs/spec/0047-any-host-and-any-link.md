# 0047: Any host and any link

A draft, revision 2. Thorough tier, approved by the lead (pick d777, flagged as
the owner's call), with the lead's defaults for the five open questions and no
adversarial-lens: each guard this spec keeps names the threat-model entry it
answers. Revision 1 was approved by the lead (pick d779), with the spec pair
skipped. Revision 2 takes [spec 0046](0046-start-for-any-lead-and-tracker.md)'s
repository rule (GRIM-280, PR 894) as the one rule (S3). It cuts S7 to what
0046 leaves, and reorders the tickets so T2 goes first (lead's pick d783).

Request: GRIM-284, from the GRIM-281 audit's findings F21 to F26. The owner,
by voice on 2026-12-07: "we should definitely do that". The F21 build (S7,
ticket T5) waits on GRIM-280, which changes the same start tool, and on the
lead's go.

It changes [spec 0020](0020-brigade-panel-antigravity.md) and
[spec 0022](0022-brigade-panel-codex.md) where they hold links to
`https://github.com/` and `https://linear.app/` and pin `gh` to github.com, and
the to-do link rule of issues 560 and 567. What it does not name stays as it is.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. Today](#s2-today)
- [S3. Repository names (F22)](#s3-repository-names-f22)
- [S4. To-do links and the panel (F23, F24)](#s4-to-do-links-and-the-panel-f23-f24)
- [S5. Pull request state (F25)](#s5-pull-request-state-f25)
- [S6. Tracker links (F26)](#s6-tracker-links-f26)
- [S7. The start's origin (F21), held](#s7-the-starts-origin-f21-held)
- [S8. Security and data](#s8-security-and-data)
- [S9. Probes](#s9-probes)
- [S10. Trade-offs](#s10-trade-offs)
- [S11. Claims](#s11-claims)
- [S12. Tickets](#s12-tickets)
- [S13. Deferred](#s13-deferred)

<!-- /toc -->

## S1. What it is for

**Objective.** A lead on GitLab, Bitbucket, GitHub Enterprise, Jira or any
other host or tracker gets the same Brigade: its cards name its repository,
its to-dos link where the work is, its panel opens those links, its pull
request features work where `gh` can read them and say plainly when they
cannot, and its start tool takes its checkout.

**Unchanged.** Everything a github.com user sees today: a bare `owner/name`
still means github.com, a GitHub issue or pull request link still draws its
pill, a Linear key with `GRIMOIRE_LINEAR_SLUG` still links to linear.app.

## S2. Today

- `REPO` (`brigade/roster.ts`) takes `owner/name` in GitHub's character set
  only, and every reader of a card's `repo`, a lead's pinned repository, a
  member's repository and the start's `repository` checks it.
- A to-do's `link` is a github.com issue or pull request (`TODO_LINK`) or a
  Linear key (`LINEAR_ID`); anything else fails the whole `set_roster` call.
- The panel (`brigade/panel/bridge.js`, `brigade/panel/browser.js`) opens an
  address only when it starts with `https://github.com/` or
  `https://linear.app/`.
- `gh pr list` runs with `GH_REPO=github.com/<repo>` and `GH_HOST` cleared
  (`brigade/service/pulls.ts`, `brigade/roster.ts`); on any other host it
  fails and the card's pull request features go with no word.
- A Linear key links only through the undocumented `GRIMOIRE_LINEAR_SLUG`.
- The start's `originMatch` (`brigade/start.ts`) takes only a github.com
  origin, and refuses any other with "not a main checkout".

## S3. Repository names (F22)

S3.1. **One rule.** A repository is what spec 0046 S2.5's `repositoryPlace`
takes: `owner/name` (today's `REPO`), which means github.com, or `host/path`,
a host name with an optional `:port`, then two to ten path segments, each
passing `REPO`'s name rule, at most 200 characters. This spec adds no second
rule. T1 moves `repositoryPlace` from `brigade/start.ts` into
`brigade/roster.ts` beside `REPO`, unchanged, and the start imports it from
there.

S3.2. **Cards take it.** A card's `repo` is checked with `repositoryPlace`
where `checkRoster` checks it today, from the file and from the tool. The tool
schemas (`register.tsx`, `service/panel-tools.ts`) take `REPO_ANY`, a pattern
built from the same parts. A value `repositoryPlace` refuses fails with "repo
is not owner/name or host/path", which never echoes the value.

S3.3. **One spelling for github.com.** A card's `github.com/owner/name` is
stored as `owner/name`, so a card names a GitHub repository one way, and every
card, pin and roster written today reads the same.

S3.4. **`gh` keeps `REPO`.** As spec 0046 says, the `gh` runs (`ghRun`,
`ghViewRun`, `watchRun`), the cards' Merge, a lead's `pinnedRepo` and
`cardRepo`, the key `gh` answers are kept under, keep `REPO`. A card on
another host has no pull request state until S5. This ticket never hands
`gh` a repository on another host.

## S4. To-do links and the panel (F23, F24)

S4.1. **Three kinds.** A to-do's `link` is, in this order:

1. a GitHub link, `TODO_LINK` as today: it draws the issue or pull request
   pill;
2. a tracker key, `LINEAR_ID` as today (a Jira key has the same shape): it
   links through S6, or draws as plain text with no tracker set;
3. a **plain link**: any other `https:` address under S4.2. It draws as a
   link whose label is its host and the start of its path.

Anything else still fails the call, with "link: not an https address, a GitHub
link or a tracker key".

S4.2. **A plain link** (`parsePlainLink`) is at most `MAX_LINK`, now 400
characters; starts with `https://`; parses with WHATWG `URL`; has a host
under S3.2's rule, so no userinfo, no port and no IP literal; and its
`URL.href` equals the given string, or the given string with the one `/`
`URL` adds after a bare host, so the address opened is the one checked.
Its characters are printable ASCII with no space, `"`, `<`, `>`, `\`, `` ` ``,
`{`, `}` or `|`. The tool schemas take the union of the three patterns.

S4.3. **Opening.** The panel's `isLink` and the mod's Desktop opener take a
plain link the roster accepted, rebuilt from its parse, on a press alone, as
GitHub and Linear links are today. The label shows the host in full before
the press; the address is shown to copy where the app cannot open links, as
today.

S4.4. **The head chef.** `skills/head-chef/SKILL.md` (to-do `link`) and
`references/roster.md` say the three kinds, the GitHub form first. The
contract schedules that copy `roster.md` are regenerated with it.

## S5. Pull request state (F25)

S5.1. **The host** for `gh` is the repository's host under S3. `GH_REPO` is
`<host>/<owner>/<name>` and `GH_HOST` is that host; `GH_CONFIG_DIR` and the
rest stay cleared as today, so `gh` reads the owner's own logins.

S5.2. **Only hosts `gh` is signed in to.** Before the first `gh pr list` for a
host other than github.com, the service and the mod run
`gh auth status --hostname <host>` (the same fixed program path, no shell,
the same environment). A host with no login is never polled. github.com is
polled as today, with no check.

S5.3. **Said plainly.** A card whose repository `gh` cannot read (no login,
more than two path segments, or `gh` missing) shows one line in place of its
pull request features: "Pull request state needs gh signed in to <host>." The
Merge and Clean up quick actions are not drawn, as today for a card with no
known repository. The check is asked again at most once in 10 minutes.

## S6. Tracker links (F26)

S6.1. **The setting.** `GRIMOIRE_TRACKER_URL`, read where
`GRIMOIRE_LINEAR_SLUG` is today (the mod through `$.env.get`, the service
through `process.env`). It is a plain link under S4.2 holding `{id}` exactly
once, in its path or query; the check runs on the value with `{id}` put back
as `ABC-1`.

S6.2. **The link.** A tracker key under S4.1 becomes the template with `{id}`
replaced by the key, which `LINEAR_ID` limits to capitals, digits and one
hyphen.

S6.3. **The old name.** With no `GRIMOIRE_TRACKER_URL`,
`GRIMOIRE_LINEAR_SLUG=<slug>` means `https://linear.app/<slug>/issue/{id}`.
With both, `GRIMOIRE_TRACKER_URL` wins. A malformed value is no tracker, never
an error, as today.

S6.4. **Documented** in the README's Brigade setup and in
`docs/brigade-pane.md`, with a Jira and a Linear example.

## S7. The start's origin (F21), held

Spec 0046 (PR 894) takes origins on any host: https, ssh and scp forms with
any user, and https userinfo accepted, dropped and never echoed (lead's pick
d782). What is left for T5 is settled once 894 merges. This section is revised
then, and T5 waits for the lead's go. The candidates:

S7.1. **The refusal's words.** A well-read origin that names another
repository says so, never "not a main checkout", if 0046 leaves that refusal
as it is.

S7.2. **`originRepository`** (`brigade/service/checkout.ts`), which pins a
lead's repository from its folder, reads any host's origin with the same parse
as the start, if 0046 leaves it github.com-only.

## S8. Security and data

Each guard names the [threat model](../security/threat-model.md) entry it
answers.

S8.1. **A steered lead writes a link to a hostile page.** Entry: *Text into a
session*, residual *Text steers a session*. Guards (Q1's bounds, accepted by
the lead): a press only, never an open on draw; `https:` only; no userinfo,
port or IP literal; the opened address is the checked one (S4.2); the host is
shown in full before the press. Residual, new: a pressed link can reach any
https host, which `docs/security/brigade.md` names under "What a link opens".

S8.2. **A steered lead names a repository on a host it controls.** Entry:
*Text into a session*; *Data off the machine*. Guard: `gh` runs only for a
host it is signed in to (S5.2), so no token or request reaches a host the
owner never signed in to. Residual: a poll reaches a signed-in host's audit
log, as github.com's does today (*Data leaves the machine as the owner
accepted* names "the polled organisation's audit log"; it widens to "the
polled host").

S8.3. **A planted tracker template.** Entry: *Code that runs*; the setting is
the owner's environment, which the threat model's Scope puts out. No guard
beyond S6.1's parse.

S8.4. **The start (S7).** Spec 0046 carries its own guards. Kept here: no
origin text, and so no token, in a refusal.

S8.5. **Docs.** `docs/security/brigade.md`: "What a link opens", the to-do
`link` data row, the `gh` run row and the `$.env.get` row change in the
ticket that changes each. `docs/security/threat-model.md`: the *Data leaves
the machine* line, in T3.

## S9. Probes

S9.1. **P1, `gh auth status --hostname <host>` is local.** Run it for a host
with no login with the network off and on; it must exit non-zero with no
request to that host. If it reaches the network, S5.2 reads `gh`'s `hosts.yml`
list through `gh auth status --json hosts` instead, and this spec is revised.
T3 runs it first.

S9.2. **P2, GHE through `gh`.** With no GHE at hand, T3's tests stand in for
`gh`; a live GHE check is listed under S13 for the owner.

## S10. Trade-offs

- **Reach against a closed link list** (Interaction capability against
  Security): reach wins, by the owner's ask; S8.1's bounds hold the cost.
- **One spelling for github.com** (Compatibility against a uniform form):
  short `owner/name` stays canonical, so no stored roster migrates.
- **An extra `gh auth status` run per host** (Performance against Security):
  once per host per 10 minutes, so no unsigned host is polled.

## S11. Claims

1. A card takes `gitlab.com/group/sub/project`,
   `dev.azure.com/org/project/_git/repo` and `gitlab.example/my.group/app`, from
   the file and from the tool, and refuses `a/b/c`, userinfo, a scheme, `.` or
   `..` segments and eleven segments, naming the field and not the value. (T1)
2. A card's `github.com/owner/name` is stored as `owner/name`. (T1)
3. `repositoryPlace` is one function, in `roster.ts`, used by the start and
   by cards. No `gh` run is built for a repository on another host, and a
   roster that passed before passes unchanged. (T1)
4. A to-do with a Jira browse link or a GitLab issue link is accepted and
   drawn as a plain link labelled with its host; `set_roster` no longer fails
   on it. (T2)
5. A plain link with userinfo, a port, an IP host, `http:`, `javascript:`, a
   space or an `href` that differs from the given string is refused. (T2)
6. The panel and the Desktop opener open a plain link on a press, and open
   nothing else new. (T2)
7. A GitHub link still draws its pill; a Linear key still draws its key. (T2)
8. A GHE repository is polled with `GH_REPO=<host>/<owner>/<name>` and
   `GH_HOST=<host>` once `gh auth status --hostname <host>` passes. (T3)
9. A GitLab repository is never handed to `gh pr list`; its card shows S5.3's
   line and no Merge or Clean up. (T3)
10. A github.com repository is polled exactly as today, with no auth check.
    (T3)
11. `GRIMOIRE_TRACKER_URL=https://example.atlassian.net/browse/{id}` turns
    `ABC-12` into that browse link in the pane and the panel. (T4)
12. `GRIMOIRE_LINEAR_SLUG` alone links as today; with both set, the template
    wins; a template with no `{id}`, two of them or a bad host is no tracker.
    (T4)
13. Revised with S7 after PR 894 merges. (T5, held)
14. GitHub behaviour is unchanged: today's tests for the start, the roster,
    the links and the pull request poll pass with no change but S7's. (every
    ticket)

## S12. Tickets

One pull request per ticket, each its own session. T2 goes first. T1 follows once
PR 894 merges, because it moves 0046's `repositoryPlace`.

| Ticket | Findings | Claims | Depends on |
| --- | --- | --- | --- |
| T1 Repository names | F22 | 1–3, 14 | GRIM-280 (PR 894) |
| T2 To-do links and the panel | F23, F24 | 4–7, 14 | none |
| T3 Pull request state | F25 | 8–10, 14 | T1 |
| T4 Tracker links | F26 | 11, 12, 14 | T2 |
| T5 The start's origin (held) | F21 | 13, 14 | T1, GRIM-280, the lead's go |

Each ticket updates the `docs/security/brigade.md`
rows S8.5 names for it.

## S13. Deferred

- Pull request state for GitLab or Bitbucket through their own tools.
- A live check against a GitHub Enterprise host (needs the owner's access).
- F27 to F29: the head chef's `gh` requirement, merge method and start prompt
  forms, under their own items.
