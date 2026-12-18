// A QR code of one short text, for the address that a phone opens (docs/spec/incantation/03-modules.md).
// The pinned qrcode-generator draws it: the page carries that package's file just before this one
// (./page.ts, qrLibrary). Byte mode in UTF-8, error correction level M, versions 1 to 10: up to
// 213 bytes, which an address never nears. The page draws what `qrModules` answers.

/** The most bytes a code holds here: version 10 at level M, in byte mode. */
const QR_MOST = 213;

/** The modules of a QR code of `text`, row by row, true where dark, without the quiet zone; null when the text is too long. */
function qrModules(text) {
  if (new TextEncoder().encode(text).length > QR_MOST) return null;
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  // Version 0 takes the smallest that holds the text; the package picks the mask with the least penalty.
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => code.isDark(y, x)));
}

/** One SVG path of the dark modules, one unit each, shifted by a quiet zone of 4. */
function qrPath(modules) {
  let path = '';
  modules.forEach((row, y) => row.forEach((isDark, x) => (path += isDark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')));
  return path;
}
