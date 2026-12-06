# GRIM-189: grimoire's help site, set-up spec

Status: draft for the owner's approval, from the owner's accepted set
(6 December 2026). Revised after the spec pair's first round
(executability-lens, unstated-lens). It covers how the site is set up; the
composition is recorded in S7.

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
  `package.json`, the lock file, `astro.config.mjs`, `src/`, `public/`, and one
  workflow (S5). It holds no grimoire skill or doc and no `.npmrc`. Its look
  follows the composition the owner locked (S7) and Vellum, pinned to one
  version as the pact's site pins it.
- **Astro config.** `site: 'https://mephistopheles4.github.io'`,
  `base: '/grimoire'`, `output: 'static'`, `outDir: 'dist'`. Every internal
  link and asset goes through `base`.
- **The pin.** One file on `main`, `.github/site.ref`, holds one full 40-hex
  commit SHA of `site`. Nothing else names the site version.
- **Paths.** Three names, fixed so nothing collides:
  - `site/` at the repository root stays the gallery output of
    `scripts/build-pages.mjs`, as today (`scripts/build-pages.mjs:28`).
  - `site-src/` is where the workflow checks out the `site` branch.
  - `site-src/dist/` is the Astro output and the Pages artifact. The gallery is
    copied into `site-src/dist/gallery/`.
- **The workflow.** `.github/workflows/pages.yml` on `main`. The build job
  keeps `contents: read` and `pages: read` only; the deploy job alone keeps
  `pages: write` and `id-token: write`, as today.
  1. Check out `main` with `persist-credentials: false`, as today.
  2. Read `.github/site.ref` in a step, refuse anything that is not exactly 40
     hex characters, and pass it on as a step output. No `${{ }}` of file
     content inside a `run:` line.
  3. Check out `site` at that SHA into `site-src/`, with
     `persist-credentials: false`.
  4. Refuse the run if `site-src/.npmrc` exists. Run `npm ci --ignore-scripts`
     and `npm run build` in `site-src/` with Node 24. If the Astro build needs
     an install script, the build ticket names the package and the owner
     decides before it is allowed.
  5. Run `node scripts/build-pages.mjs` and copy `site/` into
     `site-src/dist/gallery/`.
  6. Upload `site-src/dist` with the pinned upload action; deploy as today.
  It runs on pushes to `main` and by hand. A push to `site` alone does not
  deploy; moving the pin does.
- **Moving the pin.** A site change is a pull request into `site`, then a pull
  request on `main` that changes `.github/site.ref`. The pin pull request's body
  links the compare view from the old SHA to the new one, and its reviewer reads
  that diff; it is the review before the change goes live.
- **Links.** The README and skill README links to the gallery move to the new
  addresses in the same pull request that first deploys the new site. The
  plugin manifests' `homepage` stays the site root.
- **Failure and rollback.** A failed build or deploy leaves the last deploy
  live. Rollback of the first deploy is reverting its pull request on `main`,
  which restores today's `pages.yml`, gallery and links. Rollback after that is
  a pull request moving `.github/site.ref` back.
- **Local build.** Before each `site` pull request: Node 24,
  `npm ci --ignore-scripts && npm run build`. CI on ubuntu is the evidence;
  file names keep the gallery's case rule (CONTRIBUTING.md).
- **Threat model.** The first deploy's pull request updates
  `docs/security/threat-model.md`: the `site` npm tree and the Pages build
  under "Code that runs", and Dependabot now covering npm on `site`.

## S4. Acceptance claims

1. The live site serves the new home page at
   `mephistopheles4.github.io/grimoire/`, with every asset loading (no 404 in
   the browser's network log on the home page and each skill page).
2. Every box, flightpath and interview that `scripts/build-pages.mjs` renders
   is reachable from the site's gallery index.
3. Every link in this repository to `mephistopheles4.github.io/grimoire/`
   resolves after deploy. A script lists each link and its HTTP status in the
   record; all are 200.
4. A deploy builds exactly the `site` commit in `.github/site.ref`. A push to
   `site` without a pin change leaves the live site as it was. A pin that is not
   40 hex characters fails the workflow before any checkout of `site`.
5. `main` gains no `package.json`, lock file or Astro source.
6. A fresh Claude Code plugin install of the merged `main` holds no file from
   `site`. Method: install, then search the marketplace and cache copies for
   `astro.config.mjs` and `package.json`; the record lists both folders.
7. The same check on a fresh Codex and Antigravity plugin install, with the
   search covering their git data. The first deploy waits until this is in the
   record; if a `site` file is found, the owner decides before it goes on.
8. `pages.yml` passes zizmor with no finding; the deploy job alone holds
   `pages: write` and `id-token: write`; both checkouts keep no credentials;
   the npm install runs with `--ignore-scripts` and refuses an `.npmrc`.
9. Each install command on the site is run, as printed, in the agent it names
   on a clean install; the record lists each command with pass or fail.

## S5. Branch upkeep

- **Who creates `site`.** This session, at the start of the build, after the
  owner approves this spec. That approval is the sign-off for this public act;
  the creation is logged as a checkpoint.
- **Protection.** The owner applies it, as a repository setting, right after
  `site` is created and before the first pull request into `site` merges: pull
  requests only, no force push, no deletion, and the check below required. No
  merge into `site` until the protection shows on.
- **The check on `site` pull requests.** A pull request's workflows come from
  its own merge commit, so a workflow on `main` cannot check it. `site`
  carries one workflow, `.github/workflows/check.yml`: on `pull_request`,
  `contents: read` only, `persist-credentials: false`, actions pinned by SHA,
  running `npm ci --ignore-scripts` and `npm run build`. It passes zizmor
  before it is pushed, run locally with athanor, since the zizmor workflow on
  `main` does not run on `site`.
- **The repository check.** `scripts/check.mjs` and `athanor run check` do not
  run on `site`; the build above is its check.
- **Dependabot.** An `npm` entry with `target-branch: site`. The header comment
  of `.github/dependabot.yml` changes from "no package manifest" to say the
  manifest lives on `site`. The `github-actions` entry stays on `main`; a
  second one with `target-branch: site` covers `check.yml`.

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
- **Pages in the first deploy:** all five skill pages, the home page, install
  and the gallery (recommended; the first deploy already breaks the old gallery
  addresses, so a partial site leaves skills with no page). Open until the owner
  confirms.
- **Security review:** the npm install in the Pages build is a new code path
  the threat model names. The security pair on S3 and S5 is offered; it is a
  third lens pair this round, past the limit of two, so it comes to the owner as
  a trade-off.
