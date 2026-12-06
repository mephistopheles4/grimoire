# adversarial-lens on the GRIM-189 Cloudflare revision (S3.5, S3.7, S3.8, S3.10)

Verdict: blocking. F1 is high and on a new boundary; F2 is high if fork pull requests build. Both go to the owner as step-5 triggers.

- **F1, high: build-time package code can reach an account-wide deploy token.**
  - The default Workers Builds token can edit every Worker on the account, plus Workers Routes on all zones (source: developers.cloudflare.com/workers/ci-cd/builds/configuration/). `astro build` runs package code in the same container where `cf` is signed in.
  - So one compromised npm package could redeploy the pact's site too. `--ignore-scripts`, the preflight, `npm audit signatures` and `check-dist` don't stop it.
  - Fix:
    - Create the token by hand, separate from the pact's, with only Account Settings read, Workers Scripts edit, and Workers Routes edit on the aymandiab.com zone.
    - Name the residual risk to the owner, who can also consider a separate Cloudflare account.
    - Add a claim that the first build log lists the names, never the values, of any `CLOUDFLARE_*` variables.
- **F2, high if forks build, otherwise medium: preview builds are a deploy path nothing checks.**
  - A preview runs the pushed branch's own `deploy:preview` with the deploy-capable token, before review and before `check.yml`. The branch can remove the preflight or deploy to production.
  - Cloudflare documents no fork behaviour for Workers Builds; Pages skips forks.
  - Fix:
    - S3.10 says a push to any branch can deploy production.
    - Before previews go on, a claim: a pull request from a fork in a second account must not build.
    - S3.7 treats pushing a branch as a publish-grade act.
- **F3, medium: the gallery copy is not tied to `gallery.ref`.**
  - Fix: a `check.yml` step with no credentials:
    - check that `gallery.ref` is an ancestor of `origin/main`;
    - run that commit's `scripts/build-pages.mjs`;
    - `diff -r` its output against `public/gallery/`, plates excluded.
  - Add a claim that the gallery output is byte-stable.
- **F4, low: the redirect stubs aren't checked, and they sit on the shared github.io origin.**
  - The stubs are no open redirect.
  - Fix:
    - `check.yml` regenerates the stubs, diffs them against `docs/`, and refuses any other file there.
    - Each stub carries a CSP of `default-src 'none'`.
    - The "What changed" line says the shared-origin concern lasts until Pages is off.
- **F5, low: build variables are set per trigger.**
  - Fix: S3.6 says each variable is set on both the production and the preview trigger. That `SKIP_DEPENDENCY_INSTALL` works is confirmed in Cloudflare's build-image docs.
- **Checked, with no finding:** taking over the github.io path or the subdomain; fork pull requests on `check.yml`; an open redirect.
- **Notes:**
  - At level 3, the review of a merge into `site` is an agent's checkpoint (the R5 class).
  - S5's package age is 7 days; the pact uses 14.
- **Trade-offs:**
  - F2's fix may turn previews off, against decision 389. This sets Security against Functional suitability, and the owner decides.
  - F1's separate-account option costs a second account.
