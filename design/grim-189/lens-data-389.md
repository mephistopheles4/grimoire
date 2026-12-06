# data-lens on the GRIM-189 Cloudflare revision (S3.5, S3.7, S3.8, S3.10)

Verdict: blocking. F1 and F2 are high and new. Both, and the two new boundaries (Cloudflare's build runner holding a deploy credential, and public previews of unmerged work), go to the owner at step 5.

- **F1, high: package code at build time and an unreviewed branch's scripts can read the Cloudflare deploy credential, and the spec doesn't name it.**
  - The credential's scope reaches the pact's site.
  - Fix:
    - S3.10 names the credential, its scope, who can read it, and what risk is left.
    - Claim 8: the first build log prints whether `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set, by name only.
    - If they are set, the Build command in Cloudflare's settings becomes `env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID npm run build:ci`. The npm tree then never sees the token in a production build.
    - The leftover risk for previews goes into the threat model as an open issue.
    - S7: the owner gives the token the narrowest scope Cloudflare offers, and the README records which token it is.
- **F2, high: the gallery refresh renders the owner's working checkout.**
  - `scripts/lib/tree.mjs` reads only the root `.gitignore`. Files hidden by `info/exclude`, a global excludes file or a nested `.gitignore` would be rendered and pushed, while `git status` still shows a clean checkout.
  - Fix:
    - `gallery-refresh.mjs` renders from `git worktree add --detach` or `git archive <sha>` into an empty temporary folder, never from the working tree.
    - Claim 2 compares the gallery against a render from a fresh clone at `gallery.ref`. As written it cannot fail, because `site/` is gitignored on main.
- **F3, medium: previews are wider than decision 389.**
  - Any pushed branch that touches a watched path gets a public preview, not only pull requests into `site`.
  - Fix: make S1, "What changed" and S3.7 agree, put the wider scope to the owner in S8, and name a branch filter if Cloudflare offers one.
- **F4, medium: a preview outlives its branch, and there is no way to take one down.**
  - Fix:
    - S3.11: set `previewUrls: false` (or turn it off in the dashboard), which removes every preview link, then check that the link answers nothing.
    - S7: at the first preview, check whether a deleted branch's link still answers.
- **F5, medium: the telemetry claim can't fail.**
  - Fix: name the source of `CF_SEND_TELEMETRY` in the pinned `cf`, and add a check that can fail.
- **F6, low: Cloudflare isn't named as a party that sees visitors.**
  - Its logs hold visitors' IP addresses, and the zone is shared with the pact.
  - Fix: add Cloudflare to the threat model's third parties, and change "counts no visits" to "runs no visit counter of its own".
- **F7, low:** the `site` `.gitignore` lacks `.claude-plugin/types/` and `Thumbs.db`.
- **F8, low:** the Cloudflare app's pull-request comments publish the account's workers.dev subdomain and its dashboard ID. Accept this in S3.10.
- **F9, low:** check-dist also refuses absolute paths that aren't under a home folder (a drive letter, `/Users`, `/home`).
- **No finding:**
  - The stubs, `docs/404.html` and the Worker 404 echo nothing.
  - The preflight's refusals are fine; it should print paths only, never file content.
- **Not checked:**
  - Cloudflare's live behaviour: whether the build sees the token, whether previews persist after their branch, whether fork pull requests build, and whether the zone injects scripts.
  - Whether `cf` rc.2 reads `CF_SEND_TELEMETRY`.
  - S7 could add one line on HTTPS and HSTS for the zone.
