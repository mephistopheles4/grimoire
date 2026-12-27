# The copy of marked

The hiring page uses the lexer and tokenizer from
<https://github.com/markedjs/marked> at version `18.4.1`, the same version
pinned in `brigade/deps/deps-package.json`. `scripts/page.mjs` puts this copy
into the page it writes, exposing only `{ lexer, Tokenizer }` (never the HTML
renderer), so the page renders Markdown offline without network requests or
HTML string interpolation.

| File here | In `marked@18.4.1` |
| --- | --- |
| `marked.umd.js` | `lib/marked.umd.js` |
| `MARKED-LICENSE.txt` | `LICENSE` |

Each file is a whole copy. Do not edit one here: update `marked` in
`brigade/deps/` and copy both files from that version, then update the version
and hashes here and in `tests/contract-page.test.mts`, which fails when a copy
differs from them or from Brigade's pinned package.

- `marked.umd.js` SHA-256 (LF): `37cbf86d5a315ddec5bfdbe48e4faa381d58f15bd1fc8d2b304d7dd72adff6bb`
- `MARKED-LICENSE.txt` SHA-256 (LF): `8e3a3f82f59a60958f56ca08f445647c32a4733dc7ca6c2c46f6eb898471ab9c`

`marked` is distributed under the MIT license (with John Gruber's Markdown
notice), in [`MARKED-LICENSE.txt`](MARKED-LICENSE.txt).
