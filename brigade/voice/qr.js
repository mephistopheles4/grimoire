// A QR code of one short text, for the address that a phone opens (docs/spec/0034-incantation-from-a-phone.md).
// Byte mode, error correction level M, versions 1 to 10: up to 213 bytes, which an address never nears.
// It follows ISO/IEC 18004 and needs no package. The page draws what `qrModules` answers.

/** For each version, level M: the error correction codewords of a block, and the data codewords of each block. */
const QR_BLOCKS = [
  null,
  [10, [16]],
  [16, [28]],
  [26, [44]],
  [18, [32, 32]],
  [24, [43, 43]],
  [16, [27, 27, 27, 27]],
  [18, [31, 31, 31, 31]],
  [22, [38, 38, 39, 39]],
  [22, [36, 36, 36, 37, 37]],
  [26, [43, 43, 43, 43, 44]],
];
const QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const QR_REMAINDER = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0];

/** Multiplies in GF(256), modulo x^8 + x^4 + x^3 + x^2 + 1. */
function qrTimes(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/** The Reed-Solomon codewords of one block. */
function qrCorrection(data, degree) {
  const divisor = new Array(degree).fill(0);
  divisor[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      divisor[j] = qrTimes(divisor[j], root);
      if (j + 1 < degree) divisor[j] ^= divisor[j + 1];
    }
    root = qrTimes(root, 2);
  }
  const rest = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    for (let i = 0; i < degree; i++) rest[i] ^= qrTimes(divisor[i], factor);
  }
  return rest;
}

/** The codewords of `bytes` in the smallest version that holds them, interleaved, or null when none does. */
function qrCodewords(bytes) {
  for (let version = 1; version < QR_BLOCKS.length; version++) {
    const [degree, blocks] = QR_BLOCKS[version];
    const capacity = blocks.reduce((sum, size) => sum + size, 0);
    const countBits = version < 10 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 > capacity * 8) continue;
    const bits = [];
    const put = (value, length) => {
      for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
    };
    put(0b0100, 4);
    put(bytes.length, countBits);
    for (const byte of bytes) put(byte, 8);
    put(0, Math.min(4, capacity * 8 - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
    for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);
    const parts = [];
    let at = 0;
    for (const size of blocks) {
      const part = data.slice(at, (at += size));
      parts.push({ part, check: qrCorrection(part, degree) });
    }
    const words = [];
    for (let i = 0; i < Math.max(...blocks); i++) for (const { part } of parts) if (i < part.length) words.push(part[i]);
    for (let i = 0; i < degree; i++) for (const { check } of parts) words.push(check[i]);
    return { version, words };
  }
  return null;
}

const QR_MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The 15 bits of level M and a mask, with their BCH code. */
function qrFormatBits(mask) {
  const data = (0b00 << 3) | mask;
  let rest = data;
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
  return ((data << 10) | rest) ^ 0x5412;
}

/** The 18 bits of a version from 7 on, with their BCH code. */
function qrVersionBits(version) {
  let rest = version;
  for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
  return (version << 12) | rest;
}

/** One version's grid with its fixed patterns, before data and format. */
function qrFrame(version) {
  const size = version * 4 + 17;
  const dark = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, isDark) => {
    dark[y][x] = isDark;
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, ring !== 2 && ring !== 4);
      }
    }
  }
  const centres = QR_ALIGN[version];
  for (const cy of centres) {
    for (const cx of centres) {
      const onFinder = (cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6);
      if (onFinder) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  // Reserved for the format bits, and the one dark module.
  for (let i = 0; i < 9; i++) {
    fixed[8][i] = fixed[i][8] = true;
    if (i < 8) fixed[8][size - 1 - i] = fixed[size - 1 - i][8] = true;
  }
  set(8, size - 8, true);
  if (version >= 7) {
    const bits = qrVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const isDark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, isDark);
      set(b, a, isDark);
    }
  }
  return { size, dark, fixed };
}

function qrPlaceFormat(dark, size, mask) {
  const bits = qrFormatBits(mask);
  const bit = i => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) dark[i][8] = bit(i);
  dark[7][8] = bit(6);
  dark[8][8] = bit(7);
  dark[8][7] = bit(8);
  for (let i = 9; i < 15; i++) dark[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) dark[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) dark[size - 15 + i][8] = bit(i);
}

/** ISO/IEC 18004's penalty of a finished grid: runs, blocks, finder-like rows and the balance of dark. */
function qrPenalty(dark, size) {
  let score = 0;
  const lines = [];
  for (let i = 0; i < size; i++) lines.push(dark[i], dark.map(row => row[i]));
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = line.map(isDark => (isDark ? '1' : '0')).join('');
    for (const pattern of ['10111010000', '00001011101']) for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1)) score += 40;
  }
  for (let y = 0; y + 1 < size; y++) {
    for (let x = 0; x + 1 < size; x++) {
      const c = dark[y][x];
      if (dark[y][x + 1] === c && dark[y + 1][x] === c && dark[y + 1][x + 1] === c) score += 3;
    }
  }
  const darkCount = dark.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
  const total = size * size;
  score += Math.max(0, Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1) * 10;
  return score;
}

/**
 * The modules of a QR code of `text`, row by row, true where dark, without the quiet zone; null when the text is too long.
 * `mask` is for the tests; else the mask with the least penalty is taken.
 */
function qrModules(text, mask) {
  const coded = qrCodewords([...new TextEncoder().encode(text)]);
  if (coded === null) return null;
  const { version, words } = coded;
  const bits = [];
  for (const word of words) for (let i = 7; i >= 0; i--) bits.push(((word >>> i) & 1) === 1);
  for (let i = 0; i < QR_REMAINDER[version]; i++) bits.push(false);
  const best = { score: Infinity, dark: null };
  for (const tried of mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [mask]) {
    const { size, dark, fixed } = qrFrame(version);
    let at = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = ((right + 1) & 2) === 0;
      for (let step = 0; step < size; step++) {
        const y = upward ? size - 1 - step : step;
        for (const x of [right, right - 1]) {
          if (fixed[y][x]) continue;
          const isDark = at < bits.length && bits[at];
          at++;
          dark[y][x] = isDark !== QR_MASKS[tried](x, y);
        }
      }
    }
    qrPlaceFormat(dark, size, tried);
    const score = mask === undefined ? qrPenalty(dark, size) : 0;
    if (score < best.score) Object.assign(best, { score, dark });
  }
  return best.dark;
}

/** One SVG path of the dark modules, one unit each, shifted by a quiet zone of 4. */
function qrPath(modules) {
  let path = '';
  modules.forEach((row, y) => row.forEach((isDark, x) => (path += isDark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')));
  return path;
}
