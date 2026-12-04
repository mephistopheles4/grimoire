# The copy of Vellum

The hiring page wears the Vellum design system, from
<https://github.com/mephistopheles4/vellum> at commit
`8b576145523931ae47dbf3e59cf937fb5a0963e0`. `scripts/render.mjs` puts these
files into the page it writes, so the page makes no network request.

| File here | In Vellum |
| --- | --- |
| `vellum.bundle.css` | `dist/vellum.bundle.css` |
| `vellum.behaviours.js` | `dist/vellum.behaviours.js` |
| `archivo-latin.woff2` | `fonts/archivo-latin.woff2`, for headings |
| `public-sans-latin.woff2` | `fonts/public-sans-latin.woff2`, for text |
| `chivo-mono-latin.woff2` | `fonts/chivo-mono-latin.woff2`, for labels and the answer block |
| `OFL.txt` | The three `fonts/OFL-*.txt` files, which differ only in their copyright line: the three lines, then the licence once |

Each file is a whole copy. Do not edit one here: change Vellum, then copy it
again. To move to another commit, copy every file from it, then put the new
commit here and the new commit and hashes in `tests/contract-page.test.mjs`,
which fails when a copy differs from them.

The fonts are under the SIL Open Font Licence 1.1, in [`OFL.txt`](OFL.txt).
They hold Latin letters only, so another script shows in the reader's system
font.
