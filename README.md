# grimoire's help site

The pages at `https://grimoire.aymandiab.com/`, built with [Astro](https://astro.build) to plain static files. This branch, `site`, holds only the site, so a grimoire install never carries it. The plan is GRIM-189's spec, `design/grim-189/spec.md`.

## Build it

The site's npm tree never runs on your machine outside a container: `--ignore-scripts` does not stop code that runs during the build. Build in a container with no home folder and no credentials mounted:

```bash
docker run --rm -v "$PWD:/w" -w /w -e HOME=/tmp/home -e ASTRO_TELEMETRY_DISABLED=1 -e CF_SEND_TELEMETRY=false node:24 \
  sh -c 'npm run build:ci && npm run deploy:check'
```

That is the dry run: the build Cloudflare runs, then `cf deploy ./dist --dry-run`, which needs no account and uploads nothing. `dist/` is the site, served from the root. To look at it, run `npm run preview` in the same container with the port published.

`npm test` runs the tests of the build's own checks. They need no install.

One exception (the owner, decision 424): `node_modules/.bin/cf` alone may run on the owner's machine, under the owner's Cloudflare sign-in. Run it only from a clean clone at `site`'s head, after `npm ci --ignore-scripts` and both `npm audit` steps have passed in the container. Never run `npm install`, `npm run` or a build there. The risk the rule guards against stays: every package `cf` loads can read that sign-in and act on the whole Cloudflare account.

## What is where

- **Pages** are in `src/pages/`: the home page, install, one page per skill, the example pages, and the page for a wrong address.
- **What the site says about grimoire** is in `src/site.js`: the install command for each agent and what it gives, the seven skills in plate order with their pictures, and the gallery's page names. When grimoire's README changes an install, change it here too; Antigravity's command names the release, so the site links to the README's, which each release moves.
- **The look** is composition D from GRIM-189: B's install banner over C's plates. The band is `src/components/InstallBand.astro`, picked with radio buttons and CSS. Its one script copies a command when it is clicked; without the script the same click still selects the command. That script, and Wisp below, are served from the site itself, so the content security policy needed no change for them.
- **Motion** is in `src/styles/motion.css`, CSS only, with a reduced-motion path for each piece. A plate on the home page carries across into its skill's page through a view transition named per skill there, so a new skill needs its line in that file too.
- **Wisp** is the pact's creature, and acts here as it does on the pact's site. It works behind each command as the band types it, waits behind the commands and pulses with the caret, and implodes in one ring when a command is copied. Past the band it comes up at each skill the reader reaches and draws that skill's mark, once, stroke by stroke. Its tail comes to the link or button the pointer rests on, and lies low on a picture that is a link; on a phone a tap gives a ring. Under reduced motion every mark is already drawn, and Wisp is one still picture behind the commands or under the control the pointer rests on.

  Its files: `src/scripts/wisp/creature.mts` and `src/scripts/wisp/rules.js` are the same files as in the pact's site (`mephistopheles4/the-pact`, `site/src/scripts/wisp/`): change both. `src/scripts/wisp.js` plays the band's part and `src/scripts/wisp/ink.mts` draws the marks. `scripts/wisp-rules.test.mjs` and `scripts/wisp-ink.test.mjs` check the rules. `vendor/wisp/skin.js` is grimoire's own creature shader, copied by `vendor/wisp/copy.mjs`. Astro bundles it into a file of the site's own, so `script-src 'self'` lets it in.
- **Pictures** are in `public/plates/`. The `.webp` files are screenshots of the gallery pages at 1440 by 900, each named like its page; a refresh takes them again, as [The gallery](#the-gallery) says. `public/og.png`, the link preview every page names, is a 1200 by 630 screenshot of the home page's opening, in light mode with no scrollbar; take it again when that opening changes. The `.svg` files are copied from `docs/brand/` on `main`. When a skill's first sheet changes, its parts list in `src/site.js` changes with it. `public/film/` holds Incantation's film as one mp4 and, for Safari, as a playlist of short pieces cut from it; `src/components/Film.astro` says why. A new cut replaces all of it, and the words on `src/pages/incantation.astro`: `ffmpeg -i incantation.mp4 -c copy -f hls -hls_time 12 -hls_playlist_type vod -hls_segment_type fmp4 -hls_fmp4_init_filename incantation-start.mp4 -hls_segment_filename 'incantation-%02d.m4s' incantation.m3u8`.
- **Vellum** is copied into `vendor/vellum/` from commit `8b576145523931ae47dbf3e59cf937fb5a0963e0`, the one the pact's site carries. The marks in `src/marks/` are grimoire's, from `docs/brand/`.
- **The gallery** is in `public/gallery/`: the pages `scripts/build-pages.mjs` renders on `main`, copied here, served at `/gallery/<name>.html`, which Cloudflare forwards to `/gallery/<name>`. The Examples page is the one list of them: `public/_redirects` sends `/gallery/` there, and the build fails on a page that `EXAMPLES` in `src/site.js` doesn't name. `gallery.ref` holds the `main` commit they came from.
- **`cloudflare.config.ts`** says how Cloudflare serves the built files, copied from the pact's with grimoire's names.

## The gallery

A refresh is due when a gallery page changes on `main`, and with each release. With a checkout of `main` whose `HEAD` is on `origin/main`:

```bash
node scripts/gallery-refresh.mjs <path to the main checkout>
```

It writes the commit with `git archive` into an empty temporary folder and renders it there, never in the working tree, so a file `git status` doesn't show can't reach the copy. It replaces `public/gallery/` and writes `gallery.ref`. It leaves out `main`'s own listing page and runs no npm package. Open the change as a pull request into `site` titled `gallery: from main <sha>`. Then take the pages' pictures again, in the same pull request. The Examples page shows all of them, and the home page and the skill pages show three. This takes them with an installed Chrome, eagle-eye's on its Sheet tab and groundtrack's fitted again, since Chrome makes the window taller just before the picture; set `CHROME` to its program:

```bash
tmp=$(mktemp -d)
for page in public/gallery/*.html; do
  name=$(basename "$page" .html)
  { cat "$page"; echo '<script>document.getElementById("viewSheet")?.click();addEventListener("resize",()=>document.getElementById("zoomFit")?.click())</script>'; } > "$tmp/$name.html"
  "$CHROME" --headless=new --hide-scrollbars --window-size=1440,900 --virtual-time-budget=3000 \
    --user-data-dir="$tmp/profile" --screenshot="$PWD/public/plates/$name.webp" "file://$tmp/$name.html"
done
```

The build fails on an example with no picture.

`check.yml` also renders the examples from `main`'s head, and puts a warning on the pull request when they differ from the copy here. It never fails for that.

## Checks

The build checks itself, since Workers Builds runs only the commands it is given:

- **`scripts/preflight.mjs`** runs first in `build:ci`, before any install. It refuses an `.npmrc`, any `.env*` file, an `npm-shrinkwrap.json`, a `node_modules/` that an earlier install left, a build with `ASTRO_TELEMETRY_DISABLED` or `CF_SEND_TELEMETRY` not set to off, and a lock entry that doesn't come from the npm registry with a sha512 integrity (`scripts/lock-hosts.mjs`). It prints paths, never file content, and the names, never the values, of any `CLOUDFLARE_*` variables the build can see.
- **The install** runs once, with `--ignore-scripts`, then `npm audit signatures` and `npm audit --audit-level=high`. Remove `node_modules/` before building again in the container.
- **New versions** of the packages come from Dependabot, which `main`'s `.github/dependabot.yml` points at this branch: one pull request a week, a new version waiting 7 days. The wait may not cover the packages those packages bring, so look at the lock file's versions too. Look at a few pages of its preview before the merge.
- **`scripts/check-dist.mjs`** runs after `astro build`, over every text file in `dist/`, gallery included: no request to another host, no home path (`main`'s rule), no absolute path of a build machine, and every internal link resolves.

`.github/workflows/check.yml` runs on every pull request into `site`. It audits its own workflow with zizmor, then runs the preflight, the tests, the install, the package audits, the build and the deploy dry run. A second job, which runs no npm package, checks that `gallery.ref` is a full commit on `main` and that `main`'s render at that commit matches `public/gallery/` apart from `main`'s own listing page, and warns when `main`'s head draws them differently. The ruleset on `site` requires it before a merge.

`check-dist` runs in the same build as the package code, which could rewrite it, and a hostile pull request can change `check.yml` too. The review of the `site` pull request is what stands against those.

## Packages

A package is added or updated only to a version at least 7 days old. Dependabot proposes new versions, as [Checks](#checks) says; by hand, use `npm install --ignore-scripts --before=<date>`, in the container. `npm audit` in `build:ci` fails a deploy on a known high flaw.

`domutils` is held at 4.1.2 in `overrides`: the 3.2.2 that `astro` brings in, through `svgo` and `css-select`, has known flaws that fail the audit. Drop the override when `css-select` asks for 4.1.0 or later.

`css-what` is held at 8.1.0 there too. Drop the override when `svgo` and `css-select` both ask for 8.1.0 or later.

`ws` is held at 8.23.4 there too: `cf` brings in an older one, through `miniflare`. Drop the override when `cf` asks for 8.23.4 or later.

## Deploying

The site is served at `grimoire.aymandiab.com` by Cloudflare Workers, as static files, with no code running on a request. It has no workers.dev address of its own. Cloudflare's own git connection, Workers Builds, does the deploying with Cloudflare's `cf` tool. `cloudflare.config.ts` holds the settings. Connect the Worker only after `cloudflare.config.ts` is on `site`; before it, `cf` would set the Worker up itself.

What deploys when:

- A merge into `site` that touches a watched path deploys to `grimoire.aymandiab.com`. It doesn't wait for `check.yml`; the ruleset on `site` is what makes `check.yml` pass before a merge.
- With preview builds on, a push to any other branch that touches a watched path is built and published at a public preview link on workers.dev, posted on its pull request if it has one. Anyone with the link can open it. The branch's own `deploy:preview` runs, with the deploy token, before review and before `check.yml`. So pushing such a branch is an act at the level of publishing.
- Preview builds are on from the first connection (the owner, decision 418). Cloudflare builds no pull request from a fork; a later test confirms it: a pull request into `site` from a fork in a second GitHub account, whose `deploy:preview` only echoes a marker, must not build. If it builds, take previews down as below.
- A change to `README.md` or `check.yml` alone deploys nothing.

The owner enters these on Cloudflare, under the Worker's Settings, then Build. Each build variable is set on both the production and the preview trigger.

| Setting | Value |
| --- | --- |
| Worker name | `grimoire-site`, as in `cloudflare.config.ts` |
| Git repository | `mephistopheles4/grimoire` |
| Git branch (production) | `site` |
| Root directory | empty, or `/` |
| API token | the one Workers Builds creates when the Worker is connected to GitHub |
| Build command, production | `test -f cloudflare.config.ts && env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID npm run build:ci`; the `test -f` stops a tree with no site config, such as a branch of `main`, before npm runs (decision 429) |
| Build command, preview | `if [ ! -f cloudflare.config.ts ] && [ ! -f astro.config.mjs ]; then echo "No help site on this branch, nothing to do."; else test -f cloudflare.config.ts && env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID npm run build:ci; fi`. Cloudflare sometimes builds a branch of `main`, which holds no site: that build now ends green without running npm, and a tree that has lost only `cloudflare.config.ts` still fails (the lead's decision 127) |
| Deploy command | `git diff --quiet HEAD && npm run deploy` |
| Enable Preview Builds | on (decision 418) |
| Preview command | `if [ ! -f cloudflare.config.ts ] && [ ! -f astro.config.mjs ]; then echo "No help site on this branch, nothing to do."; else npm run deploy:preview; fi`, not the default `npx wrangler preview`. Cloudflare runs the preview Build command first, with the token stripped; on a tree with the site, this command then makes the same checks as the production Deploy command (git, `predeploy.mjs`, a clean reinstall) before `cf previews deploy` |
| Build watch paths, include | `astro.config.mjs`, `cloudflare.config.ts`, `package.json`, `package-lock.json`, `gallery.ref`, `src/*`, `public/*`, `vendor/*`, `scripts/preflight.mjs`, `scripts/lock-hosts.mjs`, `scripts/check-dist.mjs` |
| Build variable, Node | `NODE_VERSION` = `24` |
| Build variable, no install of Cloudflare's own | `SKIP_DEPENDENCY_INSTALL` = `1` |
| Build variable, no usage data to Cloudflare | `CF_SEND_TELEMETRY` = `false` |
| Build variable, no usage data to Astro | `ASTRO_TELEMETRY_DISABLED` = `1` |

**The build token** is Workers Builds' own, created when the owner connects the Worker to GitHub, as for the pact (decision 394). It reaches the whole account, the pact's Worker included. Its name in Cloudflare is recorded here after the connection; never its value. The Build command unsets it, so code that runs during a production build can't read it from its own environment. The Deploy command and every preview build see the token. No Cloudflare token goes into this repository's settings.

**What the deploy checks.** Workers Builds runs the Build and Deploy commands in one container, so package code that ran in the build could leave files for the deploy to run with the token. The Deploy command first has git show that no tracked file changed. `scripts/predeploy.mjs`, now known to be as committed, then refuses an untracked file, an `.npmrc`, `.env*` or `npm-shrinkwrap.json` in the checkout, an npmrc outside it that npm would read, and a `dist/` that `check-dist` refuses. `npm run deploy` then removes `node_modules/` and `.cloudflare/`, installs again from the lock file with no package script, and deploys. It doesn't stop a process the build left running, which could read the deploy's environment, or a change to node, npm or git outside the checkout. The preflight lists the `CLOUDFLARE_*` names each ancestor process holds, so the first build log shows whether the build could have read the token there.

**Why the watch paths name files:** Workers Builds builds a preview for a push to any branch of the repository, and every branch of `main` is one. Of the listed paths, `main` has only `package.json`, so a push there that leaves that file alone builds nothing. `scripts/*` is not listed, because `main` has a `scripts/` folder. Cloudflare skips the path match, and builds, when a push holds no file change (such as a new branch cut from `main` with no commits of its own), or 20 or more commits, or 3,000 or more changed files. On a branch of `main` such a build ends green at once: both preview commands find no site and run no npm.

**`SKIP_DEPENDENCY_INSTALL`** turns off the install Workers Builds runs before the build command, which would run before the preflight with package scripts on. If Workers Builds ignores it, set `npm_config_ignore_scripts=true` instead: the preflight then reports a bad lock file after Cloudflare's install, not before it.

**Rolling back:** in Cloudflare, the Worker's Deployments, then Rollback, to the version before. Then open a pull request into `site` that reverts the change, so the next deploy doesn't bring it back. A failed build or deploy leaves the last deploy live.

**Taking previews down:** set `previewUrls: false` in `cloudflare.config.ts`, or turn preview links off in the Worker's settings. Either removes every preview link. Then check that a known preview link answers nothing.

Still to check, at the first deploy and preview:

- that the first build log shows the preflight before the only install, that install with `--ignore-scripts`, and no `CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` among the names it lists
- which ancestor processes of the build the preflight lists with `CLOUDFLARE_*` names, which shows whether the build could read the token from them
- that the checkout has its `.git` folder, so the Deploy command's `git diff` runs; without it the deploy fails
- that `SKIP_DEPENDENCY_INSTALL` is honoured
- that `cf` reports telemetry off with `CF_SEND_TELEMETRY=false`
- that the watch paths count from the repository's root and keep a push to a branch of `main` from building when it touches none of them
- that a pull request's preview build posts a working link, and that a fork's pull request does not build
- whether a deleted branch's preview link still answers
- that `grimoire.aymandiab.com` stays after later deploys
