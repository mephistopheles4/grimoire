# GRIM-189: grimoire's help site, set-up spec

Status: draft for the owner's approval, from the owner's accepted set
(6 December 2026). Revised after the spec pair (executability-lens,
unstated-lens) and then the security pair (adversarial-lens, data-lens) on S3
and S5. It covers how the site is set up; the composition is recorded in S7.

## S1. The set the owner accepted

From the eagle-eye box "How grimoire's help site is set up", by voice through
the lead: "Yeah, I agree with that set. Go for it."

| Decision | Chosen |
| --- | --- |
| Where the site source lives | A branch in this repository, `site`, holding only the Astro project |
| What builds the pages | Astro, built to plain static pages |
| How the site goes live | This repository's `pages` workflow, with the GitHub Pages actions, as today |
| The site's address | Stays `mephistopheles4.github.io/grimoire/` |
| The old gallery addresses | May break. The in-repository links are fixed in the same change |
| Where the help text is written | In the site source, written for the site |
| Which site version a deploy uses | A commit of `site` pinned on `main`, moved by a pull request |
| What a grimoire install may carry | Nothing new |

## S2. Why a branch, and what that rests on

Measured on this machine, 6 December: Claude Code's marketplace copy of
grimoire is a shallow clone that fetches only `main`, and each version's cache
copy holds the whole `main` tree (0.280.0: 15 MB). So a folder on `main` ships
with every plugin install, and a `site` branch does not.

Not measured: how Codex and Antigravity plugin installs clone. Measure that
before the first deploy (acceptance claim 7).
## S3. Shape

- **`site` branch.** An orphan branch. It holds the Astro project at its root:
  `package.json`, the lock file, `astro.config.mjs`, `src/`, `public/`, a
  `.gitignore` (at least `node_modules/`, `dist/`, `.astro/`, `.env*`,
  `.npmrc`), and one workflow (S5). It holds no grimoire skill or doc, no
  `.npmrc` and no `.env`. Its look follows the composition the owner locked
  (S7) and Vellum, pinned to one version as the pact's site pins it. Vellum and
  its faces ship inside the built site; no page loads anything from another
  host.
- **Astro config.** `site: 'https://mephistopheles4.github.io'`,
  `base: '/grimoire'`, `output: 'static'`, `outDir: 'dist'`. Every internal
  link and asset goes through `base`. No analytics or font integration.
- **The pin.** One file on `main`, `.github/site.ref`, holds one full 40-hex
  commit SHA of `site`. Nothing else names the site version.
- **Paths.** Fixed so nothing collides and nothing walks into the other:
  - `main` is checked out at `main/`, `site` at `site-src/`, as sibling
    folders of the workspace.
  - `main/site/` stays the gallery output of `scripts/build-pages.mjs`.
  - `site-src/dist/` is the Astro output and the Pages artifact; the gallery
    is copied into `site-src/dist/gallery/`.
  - `main`'s `.gitignore` gains `site-src/`, so a local site checkout never
    lands in a commit on `main`.
- **The workflow.** `.github/workflows/pages.yml` on `main`. Every job keeps
  `contents: read`; only `deploy` holds `pages: write` and `id-token: write`.
  `setup-node` takes no `cache:`. `ASTRO_TELEMETRY_DISABLED=1` is set on every
  job that runs Astro.
  - **`gallery` job:** checks out `main` into `main/`
    (`persist-credentials: false`), runs `node scripts/build-pages.mjs` before
    any site code is on the runner, and uploads `main/site/` as a build
    artifact.
  - **`build` job:**
    1. Check out `main` into `main/` (`persist-credentials: false`).
    2. Read `.github/site.ref`: refuse a file over 64 bytes, and refuse unless
       the whole content, one trailing newline allowed, matches
       `^[0-9a-f]{40}$`. Only then write it to a step output. No `${{ }}` of
       file content inside a `run:` line.
    3. Check out `site` into `site-src/` with full history of `site`
       (`persist-credentials: false`), then refuse unless
       `git merge-base --is-ancestor "$SHA" origin/site` holds, and check out
       that SHA. A commit that is not on `site` (for example an unmerged pull
       request's head) never builds.
    4. Refuse if `site-src/.npmrc` or any `site-src/.env*` exists. Refuse any
       lock entry whose `resolved` is not under
       `https://registry.npmjs.org/`, that lacks a `sha512` integrity, or that
       is a `git`, `file` or `link` dependency. This check is a script on
       `main`, run before `npm ci`.
    5. `npm ci --ignore-scripts`, `npm audit signatures`,
       `npm audit --audit-level=high`, then `npm run build`, with Node 24. If
       the build needs an install script, the build ticket names the package
       and the owner decides before it is allowed.
    6. Download the gallery artifact into `site-src/dist/gallery/` and upload
       `site-src/dist` as the Pages artifact.
  - **`verify` job:** needs `build`. Checks out `main` at `github.sha`, downloads
    the Pages artifact, and runs over every HTML, CSS and JS file:
    - the same "no outside request" assertions `tests/build-pages.test.mjs`
      applies to the gallery today (`docs/security/rendering.md`);
    - `main`'s home-path rule (`scripts/check.mjs` rule 2).
    It is a separate job so package code in `build` cannot rewrite the check.
  - **`deploy` job:** needs `verify`; deploys with the pinned Pages actions, as
    today.
  It runs on pushes to `main` and by hand. A push to `site` alone does not
  deploy; moving the pin does.
- **Moving the pin.** A site change is a pull request into `site`, then a pull
  request on `main` that changes `.github/site.ref`. The reviewer builds the
  compare view from the old and new values in the file's diff, not from a link
  in the body, and reads it before merging. Merging a pin pull request is a
  public publish: at level 3 it is a checkpoint for the lead, logged and
  flagged.
- **Links.** The README and skill README links to the gallery move to the new
  addresses in the same pull request that first deploys the new site. The
  plugin manifests' `homepage` stays the site root.
- **Failure and rollback.** A failed build, verify or deploy leaves the last
  deploy live. Rollback of the first deploy is reverting its pull request on
  `main`, which restores today's `pages.yml`, gallery and links. Rollback after
  that is a pull request moving `.github/site.ref` back.
- **Building locally.** The site's npm tree never runs on the owner's machine
  outside a container: build-time code is not stopped by `--ignore-scripts`.
  A local build runs in a container with no home folder and no credentials
  mounted (athanor or plain Docker), with `ASTRO_TELEMETRY_DISABLED=1`.
  Otherwise CI's check on the `site` pull request is the only build.
- **Threat model.** The first deploy's pull request updates
  `docs/security/threat-model.md`:
  - "Code that runs": the `site` npm tree and its build in CI; build-time
    package code is held by the lock file, the host check, signature audit and
    review of Dependabot pull requests, not by `--ignore-scripts`.
  - "Data off the machine": npm registry requests from CI and from a
    containerised local build. Astro telemetry is off.
  - "Merges and acts": a merge into `site`, and a pin move as a public publish.
  - Dependabot on `site` gives version updates only; alerts, security updates
    and malware alerts cover the default branch only, which is why
    `pages.yml` runs `npm audit`.
  - The site shares the `mephistopheles4.github.io` origin with the owner's
    other project sites; the verify job and the host check are what keep a
    script from reaching their storage.

## S4. Acceptance claims

1. The live site serves the new home page at
   `mephistopheles4.github.io/grimoire/`, with every asset loading (no 404 in
   the browser's network log on the home page and each skill page).
2. Every box, flightpath and interview that `scripts/build-pages.mjs` renders
   from `main` is reachable from the site's gallery index, and nothing from
   `site` is in the gallery.
3. Every link in this repository to `mephistopheles4.github.io/grimoire/`
   resolves after deploy. A script lists each link and its HTTP status in the
   record; all are 200.
4. A deploy builds exactly the `site` commit in `.github/site.ref`. A push to
   `site` without a pin change leaves the live site as it was. The workflow
   fails before `npm ci` on each of: a pin that is not exactly 40 hex
   characters, a multi-line pin, and a well-formed SHA that is not an ancestor
   of `site` (tested with an unmerged pull request's head).
5. `main` gains no `package.json`, lock file or Astro source, and `site-src/` is
   in `main`'s `.gitignore`.
6. A fresh Claude Code plugin install of the merged `main` holds no file from
   `site`. Method: install, then search the marketplace and cache copies for
   `astro.config.mjs` and `package.json`; the record lists both folders.
7. The same check on a fresh Codex and Antigravity plugin install, with the
   search covering their git data. The first deploy waits until this is in the
   record; if a `site` file is found, the owner decides before it goes on.
8. `pages.yml` and `site`'s `check.yml` pass zizmor with no finding; `deploy`
   alone holds `pages: write` and `id-token: write`; every checkout keeps no
   credentials; the npm install runs with `--ignore-scripts`, refuses an
   `.npmrc` or `.env`, and refuses a lock entry from another host.
9. Each install command on the site is run, as printed, in the agent it names
   on a clean install; the record lists each command with pass or fail.
10. On the home page and each skill page, the browser's network log shows
    requests to `mephistopheles4.github.io` only, and the `verify` job fails on
    a page that names another host (tested by planting one).
11. A build sends nothing to Astro's telemetry endpoint: every job that runs
    Astro sets `ASTRO_TELEMETRY_DISABLED=1`.

## S5. Branch upkeep

- **Who creates `site`.** This session, at the start of the build, after the
  owner's side approves this spec. That approval is the sign-off for this
  public act; the creation is logged as a checkpoint. The first commit carries
  the `.gitignore` before any `package.json`.
- **Protection.** The owner applies it, as a repository ruleset with no bypass
  like `main`'s, right after `site` is created and before the first pull
  request into `site` merges: pull requests only, no force push, no deletion,
  and the check below required. No merge into `site` until the protection
  shows on.
- **The check on `site` pull requests.** A pull request's workflows come from
  its own merge commit, so a workflow on `main` cannot check it. `site` carries
  one workflow, `.github/workflows/check.yml`: on `pull_request`,
  `contents: read` only, `persist-credentials: false`, actions pinned by SHA,
  `ASTRO_TELEMETRY_DISABLED=1`. It refuses `.npmrc` and `.env*`, runs the same
  lock-host check (copied from `main`, pinned in a comment to its source
  commit), `npm ci --ignore-scripts`, `npm run build`, and a pinned zizmor step
  over its own workflow. It guards against mistakes; a hostile pull request
  can change it, so the pin review and `pages.yml`'s own checks are what stand
  against one.
- **The repository check.** `scripts/check.mjs` and `athanor run check` do not
  run on `site`; `check.yml` is its check, and `pages.yml`'s `verify` job
  applies `main`'s rules to what is published.
- **Dependabot.** An `npm` entry with `target-branch: site` and a 7-day
  `cooldown`. A second `github-actions` entry with `target-branch: site`
  covers `check.yml`. The header comment of `.github/dependabot.yml` changes
  from "no package manifest" to say the manifest lives on `site`.

## S6. Trade-offs

- **Install size against one-pull-request changes.** A folder on `main` would
  let a skill and its help page change together. The owner raised install size,
  so the site lives on a branch and a site change takes two pull requests.
- **Old links against a free gallery path.** The owner chose to let old
  gallery addresses break. Copies of READMEs already installed keep the old
  links until the user updates grimoire.
- **One text against text written for the web.** Help text written for the
  site is a second copy of each skill's README; keeping them the same is by
  hand.
- **A workflow on `site` against no check.** `site` carries one small
  workflow, so its pull requests have a required check.

## S7. Decided, and open

- **Composition:** the owner locked direction D on Impeccable's decision page,
  6 December: B's install banner over C's plates (`design/grim-189/`,
  `d-home`). The plate number sits inside each plate's heading.
- **Pages in the first deploy:** the full site: home, install, all five skill
  pages and the gallery (the lead, decision 366).
- **Security review:** the security pair (adversarial-lens, data-lens) runs on
  S3 and S5 before approval (the lead, decision 366, taking the third pair).
