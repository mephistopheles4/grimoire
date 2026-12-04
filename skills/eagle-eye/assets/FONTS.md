# The vendored design system and faces

A rendered page is one file, and one file may not depend on somebody else's
server. So the design system and the typefaces are here, and `render.mjs` writes
them into each page. **The rendered page makes no network request at all.**

Every file below except this one is a whole, unmodified copy from
[`mephistopheles4/vellum-design-system`](https://github.com/mephistopheles4/vellum-design-system)
at commit `8b576145523931ae47dbf3e59cf937fb5a0963e0`.

| File here | File there | What it is |
| --- | --- | --- |
| `vellum.bundle.css` | `dist/` | The tokens, the light and dark schemes, and the `vl-*` classes |
| `vellum.behaviours.js` | `dist/` | The scheme control, the view tabs and the help notes |
| `archivo-latin.woff2` | `fonts/` | Archivo, for headings |
| `public-sans-latin.woff2` | `fonts/` | Public Sans, for text |
| `chivo-mono-latin.woff2` | `fonts/` | Chivo Mono, for labels and codes |
| `OFL-Archivo.txt`, `OFL-PublicSans.txt`, `OFL-ChivoMono.txt` | `fonts/` | Each face's licence |

**Do not edit a copy.** `tests/render.test.mjs` holds the hash of each file and
fails when one differs. To take a newer Vellum, copy every file again from one
commit, then change the commit above and the hashes in that test.

The copy is deliberate: this skill installs into a different directory under
every install route, so it carries what it needs and does not reach for a path
that may not exist.

## The faces

Each file is a variable font, so one file holds every weight. It is the latin
subset alone. A character outside it, such as an arrow or a letter of another
script, is drawn in the reader's own system font. `lib/faces.js` holds the
weights and the range.

All three faces are released under the SIL Open Font Licence, version 1.1. It
asks that the copyright notice and the licence text travel with every copy of
the font software, and the `OFL-*.txt` files are how they do. The licence, with
a FAQ: <https://openfontlicense.org/>
