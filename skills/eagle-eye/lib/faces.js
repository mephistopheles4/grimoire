/* The page's three typefaces, as files in assets/ and the rule that inlines one.
 *
 * Each file is the latin subset Vellum ships, unmodified, and it is a variable
 * font: one file holds every weight, so one rule per family names the weight
 * range the page uses. A character outside the range below, such as the arrows
 * ← and →, is drawn in the reader's own system font.
 *
 * render.mjs and scripts/build-pages.mjs both read this file, so the index and
 * the pages it links carry the same faces. See assets/FONTS.md.
 */
const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, ' +
  'U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';

const FACES = [
  ['Archivo', '600 700', 'archivo-latin.woff2'],
  ['Public Sans', '400 700', 'public-sans-latin.woff2'],
  ['Chivo Mono', '400 600', 'chivo-mono-latin.woff2'],
];

/* One @font-face rule, with the file already read and base64'd by the caller:
 * this file does no I/O, so it does not need to know where assets/ is. */
function faceRule(family, weight, b64) {
  return `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;unicode-range:${LATIN};src:url(data:font/woff2;base64,${b64}) format('woff2')}`;
}

module.exports = { FACES, faceRule };
