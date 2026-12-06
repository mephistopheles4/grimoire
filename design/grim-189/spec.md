# GRIM-189: grimoire's help site, set-up spec (revision for Cloudflare)

Status: draft revision for the owner's approval. It replaces every GitHub
Pages part of the 6 December spec with the pact's Cloudflare model, after the
owner's decision 389. S2 and the composition (S8) are unchanged. The security
pair ran on the Pages version, and again on this one; its fixes are folded in
(S8).

## What changed from the Pages spec

- The site is served by Cloudflare Workers static assets at
  `https://grimoire.aymandiab.com/`, as `pact.aymandiab.com` is for the pact.
  It no longer lives at `mephistopheles4.github.io/grimoire/`.
- Cloudflare's git connection, Workers Builds, builds and deploys with the
  `cf` tool. A merge into `site` deploys. Every pushed branch that touches a
  watched path is published at a public preview link, and its own scripts run
  with the deploy token. So pushing a branch is an act at the level of
  publishing, and the `site` ruleset doesn't hold previews (S3.7).
- All site config lives on `site`: `cloudflare.config.ts`, the npm scripts and
  the Workers Builds settings they name. `main` gains no site config.
- The pin goes: no `.github/site.ref`, no pin pull request, no `site-src/`
  line in `main`'s `.gitignore`. A merge into `site` is now the publish.
- `pages.yml` on `main` goes, with its `gallery`, `build`, `verify` and
  `deploy` jobs. Their checks move into the build script on `site` (S3.5).
- `base` changes from `/grimoire` to `/`, and `site` to
  `https://grimoire.aymandiab.com`.
- The gallery is a copy committed to `site` under `public/gallery/`, with
  `gallery.ref` naming the `main` commit it came from (S3.4).
- Old addresses are forwarded by redirect stubs that GitHub Pages serves from
  `site`'s `docs/` folder for six months (S3.8). The 6 December set let them
  break; the stubs are decided (the lead, decision 391).
- The shared `mephistopheles4.github.io` origin concern lasts until Pages is
  off, since the redirect stubs are served there (S3.8). A new one comes: `grimoire.aymandiab.com` and `pact.aymandiab.com` are the same site
  for cookies (S3.10).

## S1. The set the owner accepted

From the eagle-eye box of 6 December, as changed by decision 389. The owner's
words, by voice through the lead: "copy the exact same model we have in the
pact and use the site branch as where we save everything ... go with the same
pattern as the pact where we use CF CLI for everything."

| Decision | Chosen |
| --- | --- |
| Where the site source lives | A branch in this repository, `site`, holding only the Astro project |
| What builds the pages | Astro, built to plain static pages |
| How the site goes live | Cloudflare Workers static assets, deployed by Workers Builds with `cf`, as the pact's site is (389) |
| The site's address | `grimoire.aymandiab.com` (389) |
| Pull requests | Each pull request into `site` gets a preview link (389). In fact every pushed branch that touches a watched path is published at a public link, and its own scripts run with the deploy token. So pushing a branch is an act at the level of publishing, and the `site` ruleset doesn't hold previews (S3.7, open in S8) |
| Where config lives | On `site`. Nothing goes on `main` (389) |
| The old gallery addresses | Forwarded for a set time by redirect stubs (S3.8, to confirm). The in-repository links move in one pull request on `main` |
| Where the help text is written | In the site source, written for the site |
| Which site version a deploy uses | The head of `site`. A merge into `site` deploys (389 replaces the pin) |
| What a grimoire install may carry | Nothing new |

## S2. Why a branch, and what that rests on

Measured on this machine, 6 December: Claude Code's marketplace copy of
grimoire is a shallow clone that fetches only `main`, and each version's cache
copy holds the whole `main` tree (0.280.0: 15 MB). So a folder on `main` ships
with every plugin install, and a `site` branch does not.

Not measured: how Codex and Antigravity plugin installs clone. Measure that
before the first deploy (acceptance claim 7).

## S3. Shape

### S3.1 The `site` branch

An orphan branch. It holds the Astro project at its root: `package.json`, the
lock file, `astro.config.mjs`, `cloudflare.config.ts`, `src/`, `public/`,
`vendor/`, `scripts/`, `gallery.ref`, `docs/` (the redirect stubs, S3.8), a
`.gitignore` (at least `node_modules/`, `dist/`, `.astro/`, `.env*`,
`.npmrc`, `.claude-plugin/types/`, `Thumbs.db`), and one workflow, `check.yml` (S5). It holds no grimoire skill or
doc, no `.npmrc` and no `.env`. Vellum and its faces ship inside the built
site; no page loads anything from another host.

### S3.2 Astro config

- `site: 'https://grimoire.aymandiab.com'`, `base: '/'`, `output: 'static'`,
  `outDir: 'dist'`, `trailingSlash: 'always'`.
- Every internal link and asset still goes through `url()` in `src/site.js`,
  so the base change is one line of config. `url('install/')` becomes
  `/install/`.
- The CSP stays as it is: `default-src 'none'`, `img-src 'self'`,
  `font-src 'self'`, `base-uri 'none'`, `form-action 'none'`, with Astro's
  hashes for what it inlines. No analytics or font integration. Unlike the
  pact, no `connect-src`: the site runs no visit counter of its own.

### S3.3 Cloudflare config and scripts

`cloudflare.config.ts`, copied from the pact's with grimoire's names:

```ts
// How Cloudflare serves the site: the built files, with no code of ours running on a request.
// Without this file `cf` would set the project up itself, inside the build.
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'grimoire-site',
    compatibilityDate: '<the day the ticket builds it>',
    assets: { notFoundHandling: '404-page' },
    // The first deploy creates this address and later deploys keep it. It serves production only.
    domains: ['grimoire.aymandiab.com'],
    // A preview build gets its own link on workers.dev; the site itself stays off workers.dev.
    workersDev: false,
    previewUrls: true,
  },
});
```

`package.json`:

- `devDependencies`: `cf` at the version the pact pins (`1.0.0-rc.2` today).
- `overrides`: `"ws": "8.23.0"`, as the pact holds it: the `ws` that `cf`
  asks for (8.21.0) has a known flaw. The README says to drop the override when
  `cf` asks for 8.23.0 or later.
- `engines.node`: `^24`.
- Scripts:

| Script | Runs |
| --- | --- |
| `build` | `astro build && node scripts/check-dist.mjs dist` |
| `build:ci` | `node scripts/preflight.mjs && npm ci --ignore-scripts --no-audit --no-fund && npm audit signatures && npm audit --audit-level=high && npm run build` |
| `deploy` | `node scripts/predeploy.mjs && rm -rf node_modules .cloudflare && npm ci --ignore-scripts --no-audit --no-fund && cf deploy ./dist` (decision 406) |
| `deploy:preview` | `git diff --quiet HEAD && node scripts/predeploy.mjs && rm -rf node_modules .cloudflare && npm ci --ignore-scripts --no-audit --no-fund && cf previews deploy ./dist` |
| `deploy:check` | `cf deploy ./dist --dry-run` |
| `test` | `node --test scripts/` |

`npm run build:ci` then `npm run deploy:check` is a dry run. It needs no
account and uploads nothing.

### S3.4 The gallery

The gallery is the set of pages `scripts/build-pages.mjs` renders on `main`,
plus its generated `index.html`. Today `pages.yml` builds them on `main` and
publishes them at the root of `mephistopheles4.github.io/grimoire/`. Workers
Builds checks out only `site`, so the build can no longer see them.

Two ways were weighed:

| | A copy committed to `site` | A fetch at build time |
| --- | --- | --- |
| What runs in Cloudflare's build | The site's own npm tree only | Also `main`'s renderers, from whatever `main` is at that minute |
| What a deploy contains | Exactly what was reviewed in a `site` pull request | Whatever `main` held when the build ran; a re-run can differ |
| Reach of the build | The npm registry | The npm registry and GitHub |
| Freshness | Stale until a refresh pull request | Fresh at each `site` deploy, but a push to `main` triggers no deploy, so stale anyway |
| Cost | One pull request per refresh; the branch grows by the gallery's size each time | A clone of `main` inside the build, and a build script that knows `main`'s layout |
| Fits "everything on `site`" | Yes | No: the deploy depends on `main` |

**Chosen: the committed copy.** It is the only one where a deploy holds
nothing that was not reviewed, it keeps `main`'s code out of the Cloudflare
build, and it is what the owner's words say: save everything on `site`. A
fetch is fresher only in name, since `main` pushes don't deploy.

How it works:

- The copy lives in `public/gallery/`. Astro copies it into `dist/gallery/`
  untouched, so the addresses stay `/gallery/<name>.html`, as `src/site.js`
  already writes them.
- `gallery.ref`, at the root of `site`, holds the full 40-hex SHA of the
  `main` commit the copy came from. It is not served.
- A refresh is a pull request into `site` titled `gallery: from main <sha>`.
  `scripts/gallery-refresh.mjs <path to a main checkout>` checks that the
  checkout's `HEAD` is a commit on `origin/main`. It then writes
  `git archive <sha>` into an empty temporary folder and runs
  `node scripts/build-pages.mjs` there, never in the working tree. It replaces
  `public/gallery/` with that folder's `site/` output, and writes
  `gallery.ref`. It runs no npm package: `build-pages.mjs` has no dependency.
- Why not the working tree: `scripts/lib/tree.mjs` reads only the root
  `.gitignore`. A file hidden by `info/exclude`, a global excludes file or a
  nested `.gitignore` would be rendered and pushed, while `git status` still
  shows a clean checkout. The archive holds only what the commit holds.
- A refresh is due when a gallery page changes on `main`, and with each
  release. The `.webp` plates are screenshots of gallery pages and are redone
  in the same pull request when their page changed.
- `check.yml` fails unless `gallery.ref` is exactly 40 hex characters.
- `check.yml` then checks the copy itself, in a step with no credentials:
  1. fetch `main` at `gallery.ref`;
  2. check that it is an ancestor of `origin/main`;
  3. run that commit's `scripts/build-pages.mjs` in a temporary folder;
  4. `diff -r` the result against `public/gallery/`, leaving out the `.webp`
     plates, which are review only.
  Any difference fails the check. This holds only because the renderer's
  output is byte-stable: the same commit renders the same bytes (claim 2).

### S3.5 The build's own checks

Workers Builds runs only the commands it is given, on Cloudflare's runner,
with no GitHub workflow around it. So what `pages.yml` checked moves into
`build:ci` and `build`:

- **`scripts/preflight.mjs`**, before any install. It refuses an `.npmrc` or
  any `.env*` file, then runs `lockProblems` from `scripts/lock-hosts.mjs`:
  every lock entry resolved under `https://registry.npmjs.org/` with a
  `sha512` integrity, and no `git`, `file` or `link` dependency. It has no
  dependency of its own. It prints paths only, never file content. It also
  prints the names, never the values, of any `CLOUDFLARE_*` variables it can
  see (claim 8).
- **Cloudflare's own install.** Workers Builds installs dependencies itself
  before the build command when it finds a lock file. That install would run
  before the preflight, with package scripts on. The build variable
  `SKIP_DEPENDENCY_INSTALL=1` turns it off, so `build:ci` runs the only
  install, after the preflight, with `--ignore-scripts`. Cloudflare documents
  that variable for its build image; the first deploy confirms it in the build
  log (claim 8). If Workers Builds ignores it, the fallback is the build
  variable `npm_config_ignore_scripts=true`, which keeps scripts off in
  Cloudflare's install; the preflight then reports a bad lock file after the
  install instead of before it, and that is said in the record.
- **`scripts/check-dist.mjs`**, after `astro build`, over every HTML, CSS and
  JS file in `dist/`, gallery included:
  - the "no outside request" assertions `tests/build-pages.test.mjs` applies to
    the gallery on `main` (`docs/security/rendering.md`), copied, with the
    source commit in a comment;
  - `main`'s home-path rule (`scripts/check.mjs` rule 2), copied the same way;
  - no absolute path of a build machine: a drive letter, `/Users` or `/home`,
    under a home folder or not;
  - every internal link resolves to a file in `dist/`.
  It replaces the `verify` job. It is weaker: it runs in the same build as the
  package code, which could rewrite it. The review of the `site` pull request
  is what stands against that (S6).
- `scripts/lock-hosts.mjs` keeps its code. Its header comment changes: there
  is no copy on `main`; this is the check a deploy runs.
- `ASTRO_TELEMETRY_DISABLED=1` and `CF_SEND_TELEMETRY=false` are build
  variables in Workers Builds, and set in `check.yml`. `CF_SEND_TELEMETRY`
  comes from the pact's site README. Whether `cf` 1.0.0-rc.2 reads it is not
  known: no copy of `cf` was on hand to read. Claim 12 checks it in the build
  log.

### S3.6 Workers Builds

The owner enters these on Cloudflare, under the Worker's Settings, then Build.
They are written in `site`'s README, as the pact's are in its README.

| Setting | Value |
| --- | --- |
| Worker name | `grimoire-site`, as in `cloudflare.config.ts` |
| Git repository | `mephistopheles4/grimoire` |
| Git branch (production) | `site` |
| Root directory | the repository root of `site`: empty, or `/` |
| API token | the one Workers Builds creates when the Worker is connected to GitHub (decision 394) |
| Build command | `test -f cloudflare.config.ts && env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID npm run build:ci`; the `test -f` stops a tree with no site config, such as a branch of `main`, before npm runs (decision 429) |
| Deploy command | `git diff --quiet HEAD && npm run deploy` (decision 406) |
| Enable Preview Builds | on from the first connection (the owner, decision 418); the fork test confirms later that a fork's pull request does not build (S7, claim 13) |
| Preview command | `npm run deploy:preview`, not the default `npx wrangler preview`. Cloudflare runs the Build command first, with the token stripped; this command then makes the same checks as the production Deploy command (git, `predeploy.mjs`, a clean reinstall) before `cf previews deploy` |
| Build watch paths, include | `astro.config.mjs`, `cloudflare.config.ts`, `package.json`, `package-lock.json`, `gallery.ref`, `src/*`, `public/*`, `vendor/*`, `scripts/preflight.mjs`, `scripts/lock-hosts.mjs`, `scripts/check-dist.mjs` |
| Build variable, Node | `NODE_VERSION` = `24` |
| Build variable, no install of Cloudflare's own | `SKIP_DEPENDENCY_INSTALL` = `1` |
| Build variable, no usage data to Cloudflare | `CF_SEND_TELEMETRY` = `false` |
| Build variable, no usage data to Astro | `ASTRO_TELEMETRY_DISABLED` = `1` |

Workers Builds keeps build variables per trigger. Each variable above is set
on both the production and the preview trigger.

**The build token.** It is the token Workers Builds creates when the owner
connects the Worker to GitHub, the same way as the pact's (decision 394). Its
default reach is wide: Workers Scripts, KV and R2 edit on the account, and
Workers Routes edit on every zone, so it reaches the pact's Worker too. The
owner accepted that reach (decision 394). The README records which token it
is, by name, never its value.

**Who sees the token.** The Build command unsets `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID`, so code in a production build can't read the token
from its own environment. That alone doesn't keep the npm tree from it: the
Build and Deploy commands share one container, and package code that ran in
the build could leave files the Deploy command then runs with the token. So
the Deploy command first has `git diff` show no tracked file changed, which
covers `package.json`, `cloudflare.config.ts` and the scripts. Then
`scripts/predeploy.mjs` refuses an untracked file, an `.npmrc`, `.env*` or
`npm-shrinkwrap.json` in the checkout, an npmrc outside it that npm would read,
and a `dist/` that `check-dist` refuses. Then `deploy` installs again from the
lock file with no package script before `cf deploy` (decision 406). The
Deploy command still gets the token: `cf deploy` needs it. A
preview runs the pushed branch's own `deploy:preview`, which builds and
deploys in one command, so a preview build does see it. S3.10 names the risk
left.
Why the watch paths name files: Workers Builds builds a preview for a push to
any branch of the repository, and every feature branch of `main` is one.
None of the listed paths exists on `main` (its root holds `scripts/`, `docs/`,
`skills/` and others, but no `src/`, `public/`, `vendor/` or Astro file), so a
push to `main` or its branches builds nothing. `scripts/*` is not used, because
`main` has a `scripts/` folder. A change to `docs/` (the stubs), `README.md`
or `check.yml` alone does not deploy. Cloudflare skips the path match, and builds, when a push holds no file change (such as a new branch cut from `main` with no commits of its own), or 20 or more commits, or 3,000 or more changed files. On `main`'s tree such a build stops at once: both commands are `npm run`, and `main` has no `package.json`.

### S3.7 What deploys when

- A merge into `site` that touches a watched path deploys to
  `grimoire.aymandiab.com`. It does not wait for `check.yml`; the ruleset on
  `site` (S5) is what makes `check.yml` pass first.
- A push to any other branch that touches a watched path is published at a
  public preview link on workers.dev, posted on its pull request if it has
  one. Anyone with the link can open it. This is wider than "each pull
  request into `site`": no pull request is needed (S8).
- A preview runs the pushed branch's own scripts with the deploy token, before
  review and before `check.yml`. The branch can drop the preflight, or deploy
  to production. So pushing a branch is an act at the level of publishing,
  and the `site` ruleset doesn't hold previews.
- Preview builds are on from the first connection (the owner, decision 418).
  Cloudflare builds no pull request from a fork, by its Pages known issue and
  a Workers Builds report; the fork test (claim 13) confirms it later.
- The workers.dev address of the production Worker is off.
- Merging into `site` is a public publish: at level 3 it is a checkpoint for
  the lead, logged and flagged, as the pin merge was. Pushing a branch that
  touches a watched path is the same kind of act.

### S3.8 Old addresses

What lives at `mephistopheles4.github.io/grimoire/` today: the gallery
listing at the root, and one page per rendered artifact,
`/grimoire/<name>.html`. They are linked from `main`'s README, the skill
READMEs, and the plugin manifests' `homepage`. Copies of those READMEs
already installed keep the old links until the user updates grimoire.

GitHub Pages cannot send a redirect header. The options:

| | Let them break | Freeze the last Pages deploy | Redirect stubs, served from `site` |
| --- | --- | --- | --- |
| What a reader of an old link sees | GitHub's 404 | The gallery as it was at the last `main` deploy, with no word that it moved | A page that sends them on, by meta refresh, to the same page on the new site |
| On `main` | `pages.yml` deleted, Pages turned off | `pages.yml` deleted, Pages left on | `pages.yml` deleted |
| On `site` | nothing | nothing | `docs/`: one stub per old page, `index.html`, `404.html`, `.nojekyll` |
| Search engines | drop the pages | keep two copies of each page | follow the canonical link to the new address |
| Owner's setting | Pages off | none | Pages source set to "Deploy from a branch", `site`, `/docs` |

**Recommended: the stubs, for six months, then Pages off.** They keep every
old link working, point at current pages rather than stale ones, and keep
`main` free of site config: Pages' "Deploy from a branch" builds from `site`
with GitHub's own build, so no workflow is needed on `main`. They cost a dozen
static files and one setting, and are undone by turning Pages off. The
6 December set let old addresses break; the owner confirms or keeps that
(S8).

The stubs:

- One per file in the last gallery Pages served, named as it was:
  `docs/<name>.html` holds `<meta http-equiv="refresh" content="0; url=…">`,
  `<link rel="canonical" href="…">`, `<meta name="robots" content="noindex">`
  and a plain link, all to `https://grimoire.aymandiab.com/gallery/<name>.html`.
- `docs/index.html` sends to `https://grimoire.aymandiab.com/`, the new home
  page, since the manifests' `homepage` pointed at the root.
- `docs/404.html` sends to the new home page.
- `docs/.nojekyll`, so GitHub publishes the files as they are.
- `scripts/stubs.mjs` writes them from `public/gallery/`'s file names. A stub
  has no script. Each still carries
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">`,
  since it sits on the shared `mephistopheles4.github.io` origin until Pages
  is off.
- `check.yml` regenerates the stubs with `scripts/stubs.mjs`, diffs them
  against `docs/`, and refuses any other file there.
- `docs/` is not a watched path and not under `public/`, so it never reaches
  the Worker.

`main` loses `.github/workflows/pages.yml` in the same pull request that moves
its links. That is a deletion, and it is the only way to stop `main` deploying
Pages; it is in keeping with "nothing on `main`".

### S3.9 Links on `main`

One pull request on `main`, after the new site is live (S7):

- `README.md`: `[eagle-demo]`, `[track-demo]`, `[track-complex]` and
  `[gallery]` move to `https://grimoire.aymandiab.com/gallery/<name>.html`
  and `https://grimoire.aymandiab.com/gallery/`.
- `skills/contract/README.md`, `skills/eagle-eye/README.md` and
  `skills/groundtrack/README.md`: the same move.
- `.claude-plugin/plugin.json` and `.antigravity-plugin/plugin.json`:
  `homepage` becomes `https://grimoire.aymandiab.com/`.
- `.github/workflows/pages.yml` deleted.
- `SECURITY.md` and `docs/security/threat-model.md` say how the site is now
  served (S3.10). These are documents, not site config.

### S3.10 Security, carried over and changed

- **The CSP stays**, as S3.2 gives it. Workers static assets sends no CSP
  header of its own; the policy is the `<meta>` Astro writes. The gallery
  pages carry their own. A `_headers` file could send the policy as a header
  too. It is noted here, not built: no attacker in the threat model needs it.
- **The preview links are public.** Every pushed branch that touches a
  watched path is published at a public link, under the owner's workers.dev
  subdomain, and its own scripts run with the deploy token. So pushing a
  branch is an act at the level of publishing, and the `site` ruleset doesn't
  hold previews. A branch's `deploy:preview` can drop the preflight or run
  `cf deploy` to production. Only people with push access can push a branch.
  Cloudflare builds no pull request from a fork, by its Pages known issue and
  a Workers Builds report, so previews are on from the first connection
  (decision 418), and the fork test (claim 13) confirms it later.
- **The build token.** It is Workers Builds' own token of S3.6, with its
  default account-wide reach. Cloudflare's build runner holds it. The production Build command unsets it;
  the Deploy command and every preview build see it.
- **The risk left.** A compromised package, or a pushed branch's scripts, in a
  preview build can use the token. In a production build, the deploy guard of
  S3.6 stops files the build leaves behind, but not two things (decision
  406). A process the build leaves running, or code that reads an ancestor
  process's environment through `/proc` under the same user, could reach the
  token, since `env -u` strips it from the build command only. And a change
  the build makes to node, npm or git outside the checkout would run at
  deploy. The preflight lists the `CLOUDFLARE_*` names, never values, in each
  ancestor process's environment, so the first build log shows whether the
  `/proc` path is open (claim 8). The token reaches the pact's Worker too,
  since both sites are on the same account. `--ignore-scripts`, the
  preflight, `npm audit signatures` and `check-dist` don't stop that. The
  owner accepted this, with one account for both sites (decisions 393, 394).
- **Cloudflare's pull-request comments** show the account's workers.dev
  subdomain and links into the dashboard. Accepted: neither grants access.
- **Workers Builds deploys without waiting for `check.yml`**, as in the pact.
  For production, the `site` ruleset requires `check.yml` before a merge, so
  a merge has passed it. For previews there is no wait: a pushed branch is
  built and published before its check finishes. Trade-off: previews per pull
  request against previews only after a check. Mitigation: `build:ci` runs the
  preflight and `check-dist`, so a preview build of a bad lock file or a page
  that calls another host fails on Cloudflare too. That holds only for a
  branch that keeps them; the token risk above stands. Not taken: turning preview
  builds off and deploying previews from a workflow, which would need a
  Cloudflare token in GitHub.
- **A third party runs `npm ci`.** Cloudflare's runner runs the install. The
  preflight runs before it only if Cloudflare's own install is off (S3.5); the
  first deploy's log shows which happened.
- **The `ws` override** is carried over from the pact, with its reason and
  its removal condition in the README. The lock-host check covers it like any
  other entry.
- **Cookies.** `grimoire.aymandiab.com` is on the same site as
  `pact.aymandiab.com`. Neither site sets a cookie, and `check-dist` fails a
  page that loads anything from another host. If either site ever sets a
  cookie, it is scoped to its own host, never `.aymandiab.com`.
- **No token in GitHub.** Workers Builds hands `cf` the build token itself. No Cloudflare secret goes into this repository's settings.
  If a deploy from the owner's machine is ever wanted, the Cloudflare API
  token is reached through signet's `run`, by its Proton Pass reference only,
  in the container of S3.12.
- **Threat model.** The pull request on `main` (S3.9) updates
  `docs/security/threat-model.md`:
  - "Code that runs": the `site` npm tree and its build on Cloudflare's
    runner; build-time package code is held by the lock file, the preflight,
    the signature audit and review of `site` pull requests, not by
    `--ignore-scripts`.
  - "Open issues": the build token on Cloudflare's runner, its scope, and the
    risk left: a compromised package, or a pushed branch's
    scripts, in a preview build can use the token, and it reaches the pact's
    Worker on the same account. The owner accepted this reach, and one
    account for both sites (decisions 393, 394). The env strip in the Build
    command, claim 8 and Cloudflare building no fork (claim 13's test) stay as the controls.
  - "Data off the machine": the repository's contents to Cloudflare, through
    its GitHub app; npm registry requests from Cloudflare's runner and from a
    containerised local build. Astro and `cf` telemetry are off.
  - "Scope", the third parties relied on: Cloudflare, which serves both sites from one
    zone and keeps request logs for both, visitors' IP addresses included.
  - "Merges and acts": a merge into `site` as a public publish; a push to any
    branch touching a watched path as a public preview, built with the deploy
    token.
  - `npm audit` in `build:ci`; no Dependabot on `site` (S5, decision 391).

### S3.11 Failure and rollback

- A failed build or deploy leaves the last deploy live. A failed preview
  touches nothing live.
- **Rollback of a deploy:** in Cloudflare, the Worker's Deployments, then
  Rollback, to the version before. Then a pull request into `site` reverting
  the change, so the next deploy does not bring it back.
- **Rollback of the move:** revert the pull request on `main` (S3.9), which
  restores `pages.yml` and the old links; set Pages' source back to "GitHub
  Actions" and run the `pages` workflow. The Worker can stay; nothing links to
  it.
- The custom domain stays after its Worker is rolled back. Removing it is a
  step in Cloudflare's dashboard.
- **Taking previews down:** set `previewUrls: false` in
  `cloudflare.config.ts`, or turn preview links off in the Worker's settings
  in the dashboard. Either removes every preview link. Then check that a
  known preview link answers nothing, and say so in the record.

### S3.12 Building locally

Unchanged: the site's npm tree never runs on the owner's machine outside a
container. A local build runs `npm run build:ci` in a container with no home
folder and no credentials mounted, with `ASTRO_TELEMETRY_DISABLED=1` and
`CF_SEND_TELEMETRY=false`. With `base: '/'`, `npm run preview` in the
container serves it at the root, with no `grimoire` folder needed.

## S4. Acceptance claims

1. `https://grimoire.aymandiab.com/` serves the home page, with every asset
   loading (no 404 in the browser's network log on the home page and each
   skill page). The site's workers.dev address answers nothing.
2. `public/gallery/` is exactly what `main`'s renderer makes at
   `gallery.ref`, and that commit is on `main`. Method: the `check.yml` step
   of S3.4 fetches `main` at `gallery.ref`, checks it is an ancestor of
   `origin/main`, runs that commit's `scripts/build-pages.mjs` in a temporary
   folder, and `diff -r`s the result against `public/gallery/`, `.webp`
   plates left out. The output is byte-stable: two renders of the same commit
   are identical. Tested by changing one byte in a gallery page, which must
   fail the step.
3. Every link in this repository to `grimoire.aymandiab.com` resolves after
   deploy. A script lists each link and its final HTTP status in the record;
   all are 200.
4. Each old address answers: for every file the last Pages deploy served, the
   stub at the old address answers 200 and its refresh target answers 200.
   The record lists each pair.
5. A merge into `site` that touches a watched path deploys; a push to a
   branch of `main` builds nothing; a pull request into `site` gets a preview
   link posted on it and leaves the live site as it was.
6. `main` gains no `package.json`, lock file, Astro source, Cloudflare config
   or workflow, and loses `pages.yml`.
7. A fresh Claude Code plugin install of the merged `main` holds no file from
   `site`: install, then search the marketplace and cache copies for
   `astro.config.mjs`, `cloudflare.config.ts` and `package.json`. The same on
   a fresh Codex and Antigravity install, with the search covering their git
   data. The first deploy waits for this; if a `site` file is found, the owner
   decides before it goes on.
8. The first deploy's build log shows the preflight running before the only
   install, and that install running with `--ignore-scripts`. A preview build
   of a branch with a lock entry from another host fails before any install,
   and one with a planted `.npmrc` fails the same way. The first build log
   also names, never values, any `CLOUDFLARE_*` variables visible to the
   build command; with the S3.6 Build command, `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID` are not among them. It also names those in each
   ancestor process's environment; any listed there is recorded as the
   `/proc` path of S3.10 being open, for the owner. A deploy after a build
   that changed a tracked file, or left an untracked file or an npmrc,
   is refused.
9. `check.yml` passes zizmor with no finding, keeps no credentials on its
   checkout, and runs `npm run deploy:check` after the build. It fails on a
   stub that differs from what `scripts/stubs.mjs` writes, and on any other
   file planted in `docs/`.
10. Each install command on the site is run, as printed, in the agent it names
    on a clean install; the record lists each command with pass or fail.
11. On the home page and each skill page, the browser's network log shows
    requests to `grimoire.aymandiab.com` only, and `check-dist` fails on a
    page that names another host (tested by planting one).
12. Telemetry is off by setting, enforced (decision 430):
    `ASTRO_TELEMETRY_DISABLED=1` and `CF_SEND_TELEMETRY=false` are set in
    Workers Builds and in `check.yml`, and the preflight refuses a build
    without them. The first production build's log shows the preflight
    passing with both set. `cf` 1.0.0-rc.2 prints no line on telemetry, so
    whether it reads `CF_SEND_TELEMETRY` is not shown by the log.
13. The fork test, a later confirmation and not a gate (decision 418): a pull
    request into `site` from a fork in a second GitHub account, whose
    `deploy:preview` only echoes a marker, does not build. No Workers build
    starts, and no build log holds the marker. If it does build, previews go
    off (S3.11) until that is fixed.

## S5. Branch upkeep

- **Who created `site`.** It exists (`e2208466`, its `.gitignore`).
- **Protection.** The owner applies it, as a repository ruleset with no bypass
  like `main`'s, before the first pull request into `site` merges: pull
  requests only, no force push, no deletion, and `check.yml` required. With
  the pin gone, this ruleset is what holds a deploy to a reviewed, checked
  merge. Workers Builds' own check is not made required: it reports after the
  merge.
- **The check on `site` pull requests.** `.github/workflows/check.yml`, as
  built in GRIM-205: on `pull_request`, `contents: read` only,
  `persist-credentials: false`, actions pinned by SHA,
  `ASTRO_TELEMETRY_DISABLED=1`, plus `CF_SEND_TELEMETRY=false`. It runs
  zizmor over itself, the preflight and its test, `npm ci --ignore-scripts`,
  `npm run build` (with `check-dist`), `npm run deploy:check`, the
  `gallery.ref` shape check, the gallery comparison (S3.4) and the stub check
  (S3.8). It guards against mistakes; a hostile pull
  request can change it, so the review of the `site` pull request is what
  stands against one.
- **The repository check.** `scripts/check.mjs` and `athanor run check` do not
  run on `site`; `check.yml` is its check.
- **Dependabot.** It reads its config only from the default branch, so an
  `npm` entry with `target-branch: site` means three lines in `main`'s
  `.github/dependabot.yml`. That is site config on `main`, so (decision 391)
  there is no Dependabot on `site`:
  `npm audit --audit-level=high` in `build:ci` fails a deploy on a known high
  flaw, and packages are updated by hand, to a version at least 14 days
  old, as the pact does, with `npm install --ignore-scripts --before=<date>` in the container.

## S6. Trade-offs

- **Install size against one-pull-request changes.** Unchanged: the site
  lives on a branch, and a site change and a skill change are two pull
  requests.
- **A reviewed gallery copy against a fresh one.** The gallery is stale until
  a refresh pull request. Taken for review and for a build that runs only the
  site's code (S3.4). Driver: the owner's "save everything on `site`".
- **Previews per pull request against previews after a check.** Previews
  publish before `check.yml` passes. Taken because the owner asked for a
  preview link per pull request and the pact works this way; the preflight in
  `build:ci` narrows it (S3.10). A preview build also holds the deploy token,
  and the scope is every pushed branch. The owner accepted both (S8, decision
  394), and previews are on from the first connection (decision 418).
- **No pin against a second review.** The pin made each publish a second,
  deliberate pull request on `main`. Without it, a merge into `site` publishes.
  Taken because the owner chose the pact's model; the ruleset and the merge
  checkpoint carry the weight.
- **`check-dist` in the build against a separate job.** The `verify` job ran
  apart from package code. `check-dist` runs after it in the same build.
  Taken because Workers Builds has no second job; `check.yml` runs it too.
- **Redirect stubs against a clean cut.** Six months of a Pages setting and a
  `docs/` folder, against broken links in installed READMEs. Cheap to undo.
- **One text against text written for the web.** Unchanged: help text is a
  second copy of each skill's README, kept the same by hand.

## S7. What the owner does by hand

In this order. None of them needs a token in GitHub.

1. **Cloudflare account.** The one that serves `pact.aymandiab.com`.
2. **The zone.** `aymandiab.com` is already in that account, since
   `pact.aymandiab.com` is served from it. Confirm no DNS record named
   `grimoire` exists; the first deploy creates it.
3. **The build token.** Nothing by hand. Workers Builds creates it at the
   GitHub connection in step 4, as for the pact (decision 394). Record in
   `site`'s README which token it is, by name.
4. **Connect the Worker, after GRIM-206's pull request merges into `site`.**
   Workers & Pages, then Create, then Import a repository. Add
   `mephistopheles4/grimoire` to the Cloudflare GitHub app's repository list
   (it already has the pact's). Enter the settings in S3.6 before the first
   build runs, with Workers Builds' own token and preview builds on (decision 418).
   Connecting earlier would build a `site` with no `cloudflare.config.ts`, and
   `cf` would set the Worker up itself. The first build log is checked for
   claim 8: no `CLOUDFLARE_*` token name visible to the build command.
5. **DNS.** Nothing by hand: the first deploy that names
   `grimoire.aymandiab.com` under `domains` creates the record and its
   certificate, as it did for the pact. Check that the zone serves
   `grimoire.aymandiab.com` over HTTPS only, with HSTS as the pact's site has
   it, and put the response headers in the record.
6. **The fork test, later** (claim 13). Previews are on from step 4 (decision
   418). At the first preview, check that a push to a branch of `main` starts
   no build. When a second GitHub account is at hand, open a pull request into
   `site` from a fork in it, whose `deploy:preview` only echoes a marker. It
   must not build. If it builds, turn previews off (S3.11) until fixed.
7. **GitHub Pages.** After the stubs merge into `site`: Settings, Pages,
   source "Deploy from a branch", branch `site`, folder `/docs`. Six months
   later, Pages off. If the owner chooses to let old links break instead:
   Pages off once the `main` pull request merges.
8. **Ruleset on `site`**, as S5, if it is not on yet.

A local `cf` deploy is not part of this plan. If one is ever wanted, the
owner saves a Cloudflare API token in Proton Pass, in the vault kept for
agents, and it is reached only through signet's `run`, by reference.

Still to check at the first deploy and preview, as the pact's README lists
its own:

- that `SKIP_DEPENDENCY_INSTALL` is honoured by Workers Builds;
- that the watch paths count from the repository's root and keep `main`'s
  pushes from building;
- that a pull request's preview build posts a working link, and that a
  fork's pull request does not build (step 6);
- whether a deleted branch's preview link still answers;
- that `grimoire.aymandiab.com` stays after later deploys;
- that `/gallery/<name>.html` is served as the gallery links write it. Workers'
  default HTML handling may redirect it to `/gallery/<name>`; claim 3 counts
  the final status, so a redirect passes, but the record says which.

## S8. Decided, and open

- **Composition:** the owner locked direction D on Impeccable's decision page,
  6 December: B's install banner over C's plates (`design/grim-189/`,
  `d-home`). The plate number sits inside each plate's heading.
- **Pages in the first deploy:** the full site: home, install, all five skill
  pages and the gallery (the lead, decision 366).
- **Hosting:** Cloudflare Workers static assets at `grimoire.aymandiab.com`,
  config on `site`, previews per pull request (the owner, decision 389).
- **The lead's picks, decision 391, flagged to the owner:**
  - The old addresses: redirect stubs for six months, then Pages off.
  - Dependabot: no exception on `main`. `npm audit` runs in the build.
  - The address: `grimoire.aymandiab.com`. The owner said by voice "it could
    be Grimoire".
  - The base: `/`, switched in GRIM-206, not in the first pull request into
    `site`.
- **Security review:** the security pair (adversarial-lens, data-lens) ran on
  S3.5, S3.7, S3.8 and S3.10 before approval. Its fixes are folded in, and
  its reports sit beside this spec as `lens-adversarial-389.md` and
  `lens-data-389.md`. F1 and F2 were blocking in both. The boundary approval at the
  workflow's step 5 (Cloudflare's build runner, which holds a deploy token,
  and public previews of unmerged work) is given, with one account (the
  lead, decision 393).

### Decided after the security pair

- **The build token** (the owner, decision 394, by voice: "We don't have to
  complicate things. When we create the website, I'm going to connect the
  workers to the GitHub directly. And we could use the same configuration to
  enable previews. It's okay if the pact could see the same thing."): Workers
  Builds' own token from the GitHub connection, not a hand-made scoped one.
  The owner accepted that it reaches the pact's Worker on the same account.
- **Previews:** on, with the same configuration as the pact, from the first
  connection (the owner, decision 418, by voice: "Yeah, I would like to have
  preview on right now. That way I could see pull requests that open a site
  pull request without having to see to deploy it first."). Cloudflare builds
  no pull request from a fork, so the fork test (claim 13) is a later
  confirmation, not a gate. Every pushed branch that touches a watched path is
  published at a public link, wider than a preview per pull request.
- **What stays:** the env strip in the Build command, claim 8 and the fork
  test.
- **Boundaries and account:** approved, one Cloudflare account (the lead,
  decision 393).
- **The deploy guard** (the lead, decision 406, from the security pair on
  GRIM-206's build): the Deploy command checks with git and
  `scripts/predeploy.mjs`, then installs again from the lock file, before
  `cf deploy`. What it leaves is in S3.10's risk left. A build with no
  secret and a separate deploy with a scoped token is offered to the owner
  and not taken here.
