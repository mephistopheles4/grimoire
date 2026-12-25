// The QR code of the join address (brigade/voice/qr.js over the pinned qrcode-generator;
// docs/spec/incantation/03-modules.md, S4.6). A code it makes is read back here with the tables of
// ISO/IEC 18004, none of them from the package: its two copies of the format bits agree and are level M,
// each block's Reed-Solomon syndromes are zero, and its data is the text in byte mode.
// The owner's phone read the prototype's code as the address it holds (GRIM-213).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBrigadeDeps } from '../service/deps.ts';
import { qrLibrary } from './page.ts';

const qr = new Function(`${qrLibrary((await loadBrigadeDeps()).dir)}; return { qrModules, qrPath };`)();

/** For each version, level M: the error correction codewords of a block, and the data codewords of each block (ISO/IEC 18004, table 9). */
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

/** The format bits of level M for masks 0 to 7, as the standard lists them. */
const FORMAT_M = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'].map(bits => parseInt(bits, 2));

/** Multiplies in GF(256), modulo x^8 + x^4 + x^3 + x^2 + 1. */
function qrTimes(x: number, y: number) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/** Reads a code back: the format, the codewords by the placement of the standard, the syndromes, the text. */
function readBack(modules: unknown[][]) {
  const size = modules.length;
  const version = (size - 17) / 4;
  const at = (x: number, y: number) => modules[y][x];
  // Both copies of the format bits.
  let first = 0;
  let second = 0;
  const firstAt = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  firstAt.forEach(([x, y], i) => (first |= (at(x, y) ? 1 : 0) << i));
  for (let i = 0; i < 8; i++) second |= (at(size - 1 - i, 8) ? 1 : 0) << i;
  for (let i = 8; i < 15; i++) second |= (at(8, size - 15 + i) ? 1 : 0) << i;
  assert.equal(first, second, 'the two copies of the format bits');
  const mask = FORMAT_M.indexOf(first);
  assert.notEqual(mask, -1, 'format bits of level M');
  // Which modules are fixed: drawn from the standard's layout of this version.
  const fixedOf = qrFixed(version, size);
  const masks = [(x: number, y: number) => (x + y) % 2 === 0, (x: number, y: number) => y % 2 === 0, (x: number, y: number) => x % 3 === 0, (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0, (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) if (!fixedOf[y][x]) bits.push(at(x, y) !== masks[mask](x, y));
    }
  }
  const words: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | (bit ? 1 : 0), 0));
  const [degree, blocks] = QR_BLOCKS[version] as [number, number[]];
  const total = blocks.reduce((sum: number, n: number) => sum + n, 0);
  // Undo the interleaving.
  const parts: number[][] = blocks.map(() => []);
  let k = 0;
  for (let i = 0; i < Math.max(...blocks); i++) blocks.forEach((n: number, b: number) => i < n && parts[b].push(words[k++]));
  for (let i = 0; i < degree; i++) blocks.forEach((_n: number, b: number) => parts[b].push(words[k++]));
  // Each block, data and check, is a code word: it has the value 0 at each root a^0..a^(degree-1).
  const power = (n: number) => { let v = 1; for (let i = 0; i < n; i++) v = qrTimes(v, 2); return v; };
  for (const part of parts) {
    for (let root = 0; root < degree; root++) {
      const r = power(root);
      const value = part.reduce((sum: number, word: number) => qrTimes(sum, r) ^ word, 0);
      assert.equal(value, 0, `syndrome ${root}`);
    }
  }
  const data = parts.flatMap((part: number[], b: number) => part.slice(0, blocks[b]));
  assert.equal(data.length, total);
  const stream = data.flatMap((byte: number) => [7, 6, 5, 4, 3, 2, 1, 0].map(i => (byte >> i) & 1));
  const take = (n: number) => stream.splice(0, n).reduce((v: number, bit: number) => (v << 1) | bit, 0);
  assert.equal(take(4), 0b0100, 'byte mode');
  const length = take(version < 10 ? 8 : 16);
  return new TextDecoder().decode(Uint8Array.from({ length }, () => take(8)));
}

/** The fixed modules of a version, drawn from the standard's layout, not from qr.js. */
function qrFixed(version: number, size: number) {
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && (fixed[y][x] = true);
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) mark(cx + dx, cy + dy);
  for (let i = 0; i < size; i++) {
    mark(6, i);
    mark(i, 6);
  }
  const step = version === 1 ? [] : (() => {
    const count = Math.floor(version / 7) + 2;
    const last = size - 7;
    const gap = version === 32 ? 26 : Math.ceil((last - 6) / (count - 1) / 2) * 2;
    const list = [6];
    for (let i = count - 2; i >= 0; i--) list.splice(1, 0, last - i * gap);
    return [...new Set(list)].sort((a, b) => a - b);
  })();
  for (const cy of step) for (const cx of step) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(cx + dx, cy + dy);
  }
  for (let i = 0; i < 9; i++) {
    mark(8, i);
    mark(i, 8);
  }
  for (let i = 0; i < 8; i++) {
    mark(size - 1 - i, 8);
    mark(8, size - 1 - i);
  }
  if (version >= 7) for (let i = 0; i < 18; i++) {
    mark(size - 11 + (i % 3), Math.floor(i / 3));
    mark(Math.floor(i / 3), size - 11 + (i % 3));
  }
  return fixed;
}

test('a code reads back as its text, for addresses of every length up to version 10', () => {
  const texts = ['https://192.168.1.23:47613/', 'https://192.168.1.23:47613/#join=ABCD-EFGH', 'https://192.168.100.200:47613/#join=ABCD-EFGH', 'https://10.0.0.5:1024/', 'a', `https://192.168.100.200:47613/${'x'.repeat(150)}`, 'Zoë'];
  for (const text of texts) {
    assert.equal(readBack(qr.qrModules(text)), text, `${text.length}`);
  }
});

test('the join address takes version 3, 29 modules a side, and a text no version holds gets none', () => {
  assert.equal(qr.qrModules('https://192.168.1.23:47613/').length, 29);
  // Version 40 at level M holds 2,331 bytes; one more is no code, and the pages show the address alone.
  assert.equal(qr.qrModules('x'.repeat(2331)).length, 177);
  assert.equal(qr.qrModules('x'.repeat(2332)), null);
  assert.match(qr.qrPath([[true, false], [false, true]]), /^M4 4h1v1h-1zM5 5h1v1h-1z$/);
});
