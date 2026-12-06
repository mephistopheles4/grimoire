# GRIM-189: grimoire's help site, set-up spec

Status: draft, from the owner's accepted set (6 December 2026). The composition
(A, B or C) is still open on Impeccable's decision page; this spec covers how
the site is set up, not its layout.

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
  `package.json`, the lock file, `astro.config.*`, `src/`, `public/`. It holds
  no grimoire skill or doc. Its look and composition follow the pick from the
  decision page and Vellum, pinned to one version as the pact's site pins it.
- **The pin.** One file on `main`, `.github/site.ref`, holds one full commit
  SHA of `site`. Nothing else names the site version.
- **The gallery.** `scripts/build-pages.mjs` on `main` keeps rendering every
  box, flightpath and interview into one folder. The pages workflow copies that
  folder into the Astro build's output under `gallery/`. Gallery pages keep
  their own look and stay self-contained.
- **The workflow.** `.github/workflows/pages.yml` on `main`:
  1. checks out `main` (no credentials kept, as today);
  2. checks out `site` at the SHA in `.github/site.ref` into a subfolder;
  3. runs `npm ci` and the Astro build there, with Node 24;
  4. runs `node scripts/build-pages.mjs` and places its output under
     `gallery/` in the build output;
  5. uploads and deploys with the pinned Pages actions, permissions as today.
  It runs on pushes to `main` and by hand. A push to `site` alone does not
  deploy; moving the pin does.
- **Moving the pin.** A site change is a pull request into `site`, then a
  pull request on `main` that changes `.github/site.ref`. The second one is the
  review before the change goes live.
- **Links.** The README and skill README links to the gallery move to the new
  addresses in the same pull request that first deploys the new site. The
  plugin manifests' `homepage` stays the site root.

## S4. Acceptance claims

1. The live site serves the new home page at `mephistopheles4.github.io/grimoire/`.
2. Every box, flightpath and interview that `scripts/build-pages.mjs` renders
   today is reachable from the site's gallery.
3. Every link in this repository to `mephistopheles4.github.io/grimoire/`
   resolves on the live site (checked after deploy, by a script or by hand,
   each link listed in the record).
4. A deploy builds exactly the `site` commit named in `.github/site.ref`; a
   push to `site` without a pin change does not change the live site.
5. `main` gains no `package.json`, lock file or Astro source.
6. A fresh Claude Code plugin install of the merged `main` holds no file from
   `site` (checked by listing the marketplace and cache copies).
7. A fresh Codex and Antigravity plugin install holds no file from `site`; if
   one does, the owner decides before the first deploy.
8. The `pages` workflow passes zizmor, with the deploy job keeping the only
   Pages write permissions.
9. Each command on the site works as printed for the agent it names.

## S5. Branch upkeep

- Branch protection on `site` as on `main`: pull requests only.
- Dependabot: an `npm` entry with `target-branch: site`; the existing
  `github-actions` entry stays on `main`.
- The checks that run on `site` pull requests: the Astro build, and zizmor
  only if `site` carries a workflow (it should not).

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

## S7. Open

- The composition: A, B or C, on Impeccable's decision page.
- Who creates the `site` branch and its protection: the owner, or a session
  with the owner's yes. Creating it is a public act.
- Which skill pages come first, if not all five.
