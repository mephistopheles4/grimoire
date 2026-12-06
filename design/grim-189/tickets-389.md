# Re-cut tickets for GRIM-189 after decision 389

Both tickets point at the revised spec (`design/grim-189/spec.md`, the
Cloudflare revision). GRIM-207 (the Codex and Antigravity install
measurement) stands as it is. No third ticket: the gallery copy is needed for
GRIM-206's build to pass its own link check, so it belongs there, and the
stubs are small enough to ride with GRIM-208.

## GRIM-206

**Title:** Help site: Cloudflare config on `site`, base switched to `/`

**Description:**

Part of GRIM-189. Makes `site` deployable by Cloudflare Workers Builds, as the
pact's site is, at `grimoire.aymandiab.com`. Everything lands on `site`;
nothing changes on `main`. Replaces the earlier plan of a pages workflow on
`main` with a pinned commit (decision 389).

**Claims** (spec S3.2 to S3.6, S5; acceptance claims 2, 8, 9, 11 and 12):

* `cloudflare.config.ts`, copied from the pact's: Worker `grimoire-site`,
  `domains: ['grimoire.aymandiab.com']`, `workersDev: false`,
  `previewUrls: true`, `assets.notFoundHandling: '404-page'`.
* `astro.config.mjs`: `site: 'https://grimoire.aymandiab.com'`, `base: '/'`.
  The CSP is unchanged. The 404 page and README stop naming
  `/grimoire/` and `mephistopheles4.github.io`.
* `package.json`:
  * `cf` as a dev dependency at the pact's version, with the `ws` override and
    its reason;
  * the scripts `build` (with `check-dist`), `build:ci`, `deploy`,
    `deploy:preview`, `deploy:check`.
* The build's own checks:
  * `scripts/preflight.mjs`: refuses `.npmrc` and `.env*`, then the lock-host
    check, before any install. It prints paths only, never file content, and
    the names, never values, of any `CLOUDFLARE_*` variables it sees;
  * `scripts/check-dist.mjs`: no outside request, `main`'s home-path rule, no
    absolute path (a drive letter, `/Users` or `/home`), every internal link
    resolves. The two rules copied from `main` name their source commit in a
    comment;
  * `scripts/lock-hosts.mjs`: its header comment no longer says a copy on
    `main` is the one a deploy trusts. There is no copy on `main`.
* The gallery: `public/gallery/` holds `main`'s rendered gallery, and
  `gallery.ref` names the `main` commit it came from.
  `scripts/gallery-refresh.mjs` makes a refresh, rendering from
  `git archive <sha>` in an empty temporary folder, never the working tree.
* The `.gitignore` adds `.claude-plugin/types/` and `Thumbs.db`.
* `check.yml` adds `CF_SEND_TELEMETRY=false`, `npm run deploy:check`, the
  `gallery.ref` shape check, and the gallery comparison with no credentials
  (spec S3.4: `gallery.ref` is an ancestor of `origin/main`, and that
  commit's render `diff -r`s clean against `public/gallery/`, plates left
  out). It runs the preflight in place of the separate lock-host step.
* The README's "Deploying" section, as the pact's: the Workers Builds settings
  table (spec S3.6, with the Build command that unsets the token), which
  build token is used and its scopes, what deploys when, how to take previews
  down, the dry run, and what is still to check.
* zizmor passes with no finding. `npm run build:ci` then `npm run deploy:check`
  pass in the container.

**Depends on:** GRIM-205 (PR 836) merged into `site`.

**After merge, by the owner:** connect
the Worker to GitHub with Workers Builds, which makes its own token (decision
394), with the settings table and preview builds
off (spec S7 steps 1 to 5). The first production deploy happens then; its
log is checked for claim 8.

Test stage: the security pair (adversarial-lens, data-lens) on `build:ci`,
the preflight and `check.yml`. The lead asked for the pair on this ticket
(decision 369); the ground under it changed, so it is offered again.

## GRIM-208

**Title:** Help site: first deploy checked live, old addresses forwarded, links moved on `main`

**Description:**

Part of GRIM-189. Checks the new site live at `grimoire.aymandiab.com`,
forwards the old `mephistopheles4.github.io/grimoire/` addresses, and moves
`main`'s links. Two pull requests: one into `site`, then one on `main`.

**Claims** (spec S3.8, S3.9, S3.11, S7; acceptance claims 1, 3, 4, 5, 6, 7,
10 and 13, and claim 9's stub check):

* Before this pull request is pushed: the fork gate (spec S7 step 6, claim
  13). A pull request from a fork in a second GitHub account, whose
  `deploy:preview` only echoes a marker, must not build. If it builds,
  previews stay off until fixed, and this pull request waits.
* Into `site`: `docs/` holds one redirect stub per page the last Pages deploy
  served, plus `index.html`, `404.html` and `.nojekyll`, written by
  `scripts/stubs.mjs`. Each stub has a meta refresh, a canonical link,
  `noindex` and a `default-src 'none'` CSP, to the same page on the new site.
  `check.yml` regenerates the stubs, diffs them against `docs/`, and refuses
  any other file there. This pull request is also the first one to show a
  Workers Builds preview link.
* The owner sets GitHub Pages to deploy from `site`, `/docs`. (If the owner
  chooses to let old links break instead, this item and the stubs drop, and
  Pages is turned off after the `main` pull request.)
* On `main`:
  * the gallery links in `README.md` and the three skill READMEs move to
    `https://grimoire.aymandiab.com/gallery/…`;
  * the two plugin manifests' `homepage` moves to
    `https://grimoire.aymandiab.com/`;
  * `.github/workflows/pages.yml` is deleted;
  * `SECURITY.md` and `docs/security/threat-model.md` say how the site is
    served now.
  `main` gains no site config.
* Live checks, each in the record:
  * the home page and each skill page load every asset and request only
    `grimoire.aymandiab.com`; the site's workers.dev address answers nothing;
  * a script lists each in-repository link to the site with its final HTTP
    status; all are 200;
  * each old address answers 200 and forwards to a page that answers 200;
  * a push to a branch of `main` starts no Workers build; a pull request into
    `site` gets a preview and leaves production as it was; whether a deleted
    branch's preview link still answers;
  * the zone serves the site over HTTPS only, with HSTS as the pact's has it;
  * each install command on the site runs as printed on a clean install of
    its agent;
  * a fresh Claude Code install of the merged `main` holds no file from `site`.
* Rollback: Cloudflare's rollback to the version before, then a revert
  pull request into `site`. For the move: revert the `main` pull request and
  set Pages back to "GitHub Actions".

**Depends on:**

* GRIM-206, and the Worker connected.
* GRIM-207, the Codex and Antigravity measurement.
* Merging into `site`, and merging the `main` pull request, are each a
  checkpoint for the lead: both publish.

## Should PR 836 switch `base` to `/` now, or in GRIM-206?

**Recommendation: in GRIM-206.**

- `base` and `site` only make sense together with the host they name. In
  GRIM-206 they land with `cloudflare.config.ts`, so the config that says
  where the site lives changes in one reviewed pull request.
- PR 836 cannot test `/` on any host. No Worker is connected until GRIM-206
  merges, so there is no preview to load it from. Its current `/grimoire`
  still matches how its README tells a reviewer to serve `dist/`.
- The switch is one line plus wording, because every link goes through
  `url()`. Carrying it costs GRIM-206 almost nothing, and leaves 836's
  critique and audit rounds valid for what they reviewed.
- Merging 836 with `/grimoire` publishes nothing: production deploys start
  only when the owner connects the Worker, and S7 puts that after GRIM-206.

What would change this: if the lead wants 836's README true on the day it
merges. Its lines on the pin and `mephistopheles4.github.io` go stale with
decision 389. A one-line note there ("hosting moves to Cloudflare in
GRIM-206") is enough; the full rewrite stays in GRIM-206.
