# grimoire's help site

The pages at `mephistopheles4.github.io/grimoire/`, built with [Astro](https://astro.build) to plain static files. This branch, `site`, holds only the site, so a grimoire install never carries it. The plan is GRIM-189's spec, `design/grim-189/spec.md`.

## Build it

The site's npm tree never runs on your machine outside a container: `--ignore-scripts` does not stop code that runs during the build. Build in a container with no home folder and no credentials mounted:

```bash
docker run --rm -v "$PWD:/w" -w /w -e HOME=/tmp/home -e ASTRO_TELEMETRY_DISABLED=1 node:24 \
  sh -c 'node scripts/lock-hosts.mjs && npm ci --ignore-scripts && npm run build'
```

`dist/` is the site. To look at it, serve the folder that holds it under the name `grimoire`, since every address starts with `/grimoire/`. The example pages under `gallery/` are not here: the pages workflow on `main` builds them from `main` and copies them in at deploy.

## What is where

- **Pages** are in `src/pages/`: the home page, install, one page per skill, the example pages, and the page for a wrong address.
- **What the site says about grimoire** is in `src/site.js`: the install command for each agent and what it gives, the five skills in plate order with their pictures, and the gallery's page names. When grimoire's README changes an install, change it here too.
- **The look** is composition D from GRIM-189: B's install banner over C's plates. The band is `src/components/InstallBand.astro`, picked with radio buttons and CSS, so the site has no script.
- **Pictures** are in `public/plates/`. The `.webp` files are screenshots of gallery pages at 1440 by 900 and go out of date when those pages change. The `.svg` files are copied from `docs/brand/` on `main`.
- **Vellum** is copied into `vendor/vellum/` from commit `8b576145523931ae47dbf3e59cf937fb5a0963e0`, the one the pact's site carries. The marks in `src/marks/` are grimoire's, from `docs/brand/`.

## Checks

`.github/workflows/check.yml` runs on every pull request into `site`: it refuses an `.npmrc` or `.env` file, audits its own workflow with zizmor, checks that every package in the lock file comes from the npm registry with a sha512 integrity (`scripts/lock-hosts.mjs`), installs with no package script, and builds. A deploy is decided on `main`, by moving the commit in `.github/site.ref`.

A package is added or updated only to a version at least seven days old: `npm install --ignore-scripts --before=<date>`, in the container.
