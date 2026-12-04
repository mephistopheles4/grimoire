# Vellum, and its fonts

The page's design system is Vellum. The files here are copies from its
repository, `mephistopheles4/vellum`, at commit
`8b576145523931ae47dbf3e59cf937fb5a0963e0`:

| Here | There | What it holds |
| --- | --- | --- |
| `vellum.bundle.css` | `dist/` | The tokens, both themes, the dark scheme and every `vl-` class |
| `vellum.behaviours.js` | `dist/` | The help notes, the tabs and the scheme control |
| `archivo-latin.woff2` | `fonts/` | Headings |
| `public-sans-latin.woff2` | `fonts/` | Prose |
| `chivo-mono-latin.woff2` | `fonts/` | Code, labels and figures |

Do not edit a copy. `tests/groundtrack-render.test.mjs` holds the hash of each
file, and it fails when one byte differs. To take a newer Vellum, copy all five
files from one commit. Then change the commit here, and the hashes in that test.

`scripts/render.mjs` puts all five into each page it writes, so a page needs no
network. The Latin files hold no arrow and no box-drawing line. The reader's own
monospace font draws those.

## Licence

The three fonts are under the SIL Open Font Licence, version 1.1.
[`OFL.txt`](OFL.txt) carries the copyright line of each font and the licence
text, which must go with every copy.
