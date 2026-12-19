// A QR code of one short text, for the address that a phone opens (docs/spec/incantation/03-modules.md).
// The pinned qrcode-generator draws it: the page carries that package's file just before this one
// (./page.ts, qrLibrary). Byte mode in UTF-8 and error correction level M, both the package's own options;
// it picks the smallest version and the mask. The page draws what `qrModules` answers.

/**
 * The modules of a QR code of `text`, row by row, true where dark, without the quiet zone; null when the text is too long.
 * The package throws on a text no version holds, and the pages show the address alone then, so that throw becomes null.
 */
function qrModules(text) {
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  try {
    code.make();
  } catch {
    return null;
  }
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => code.isDark(y, x)));
}

/** One SVG path of the dark modules, one unit each, shifted by a quiet zone of 4. */
function qrPath(modules) {
  let path = '';
  modules.forEach((row, y) => row.forEach((isDark, x) => (path += isDark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')));
  return path;
}
