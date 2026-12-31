// A README's picture on Vellum, in a light and a dark scheme: the pen, and the parts
// of a spec sheet, which are the frame, numbered callouts, a parts list, titled views
// and a title block. It knows nothing of what a picture shows. This repository's tooling, not a skill's.
//
// Draw for the shown size: a README on a phone shows the sheet 358 px wide, so SMALL
// is 12 px there, Vellum's floor, and no text on a sheet is set below it. A picture whose words
// come from a file breaks them to a width with wrap; the others write each line out.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const W = 800;
export const LEFT = 36;
export const RIGHT = W - 36;
export const SMALL = 27;
const HEAD = 30;
export const TITLE = 36;
export const STEP = 34; // from one line of small text to the next

/** Each scheme, and the name its tokens go by in Vellum. */
const SCHEMES = { light: 'sheet', dark: 'dark' } as const;
export type Scheme = keyof typeof SCHEMES;
export const schemes = Object.keys(SCHEMES) as Scheme[];

const COLORS = ['paper', 'ground', 'surface', 'ink', 'ink-80', 'ink-55', 'ink-30', 'frame', 'divider', 'structure', 'caution', 'normal', 'grid-major'] as const;
type Color = (typeof COLORS)[number];
type Words = { size?: number; color?: Color; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; face?: 'Archivo' };
type Line = { color?: Color; width?: number; dash?: string };
type Box = { fill?: Color | 'none'; stroke?: Color; width?: number };

const VELLUM = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills', 'contract', 'assets');
const css = readFileSync(resolve(VELLUM, 'vellum.bundle.css'), 'utf8');
const face = (family: string, file: string) =>
  `@font-face{font-family:'${family}';font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync(resolve(VELLUM, file)).toString('base64')}) format('woff2')}`;
const FACES = face('Archivo', 'archivo-latin.woff2') + face('Public Sans', 'public-sans-latin.woff2');
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* Public Sans' advances in hundredths of the size, each with the characters that have
 * it. An SVG image cannot wrap text, and Node cannot measure it. */
const ADVANCES: [number, string][] = [
  [25, ' ,;.:`!\'ij|’‘'], [31, 'I([]l){}/\\'], [40, '-*Jrtf1'], [46, '"^z“”'], [54, 'vs?_cy+<=>akx'], [58, 'eo~Lhnu–'], [60, 'FT#27bdpq0Y'],
  [65, '69Eg345PZ8$'], [71, 'BSVKRCDXU&A'], [77, 'GONQHw'], [90, '@mM%W'],
];
const advance = new Map(ADVANCES.flatMap(([w, chars]) => [...chars].map(c => [c, w] as const)));
/** How wide a line of text is drawn, in units. Bold text runs up to a tenth wider. */
const widthOf = (line: string, size: number, bold = false) => [...line].reduce((sum, c) => sum + (advance.get(c) ?? 90), 0) * size * (bold ? 1.1 : 1) / 100;

type Fit = { size?: number; bold?: boolean };
/** One line of text, cut with an ellipsis when it is wider than the width. */
export function clip(words: string, width: number, { size = SMALL, bold = false }: Fit = {}) {
  if (widthOf(words, size, bold) <= width) return words;
  let end = words.length;
  while (end && widthOf(`${words.slice(0, end).trimEnd()}…`, size, bold) > width) end--;
  return `${words.slice(0, end).trimEnd()}…`;
}
/** Text broken into lines no wider than the width. A word too long for a line is cut. */
export function wrap(words: string, width: number, fit: Fit = {}) {
  const lines: string[] = [];
  for (const word of words.split(/\s+/).filter(Boolean)) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && widthOf(longer, fit.size ?? SMALL, fit.bold) <= width) lines[lines.length - 1] = longer;
    else lines.push(clip(word, width, fit));
  }
  return lines;
}

function token(scheme: Scheme, name: Color) {
  const value = new RegExp(`--vl-${SCHEMES[scheme]}-${name}: ([^;]+);`).exec(css)?.[1];
  if (!value) throw new Error(`Vellum has no ${name} for ${scheme}.\nNEXT: Name a token that vellum.bundle.css defines for both schemes.`);
  return value;
}

/** The pen for one scheme. Each call returns SVG. */
export function pen(scheme: Scheme) {
  const ink = Object.fromEntries(COLORS.map(name => [name, token(scheme, name)])) as Record<Color, string>;

  const text = (x: number, y: number, lines: string | string[], { size = SMALL, color = 'ink-80', anchor = 'start', bold = false, face }: Words = {}) =>
    [lines].flat().map((line, i) => `<text x="${x}" y="${y + i * STEP}" font-size="${size}" fill="${ink[color]}" text-anchor="${anchor}"${bold ? ' class="h"' : ''}${face ? ` style="font-family:${face}"` : ''}>${escape(line)}</text>`).join('');
  const heading = (x: number, y: number, words: string, anchor: Words['anchor'] = 'start') => text(x, y, words, { size: HEAD, color: 'ink', anchor, bold: true });
  const path = (d: string, { color = 'ink', width = 4, dash }: Line = {}) =>
    `<path d="${d}" fill="none" stroke="${ink[color]}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
  /** A filled shape with no outline. */
  const shape = (d: string, color: Color) => `<path d="${d}" fill="${ink[color]}"/>`;
  const box = (x: number, y: number, w: number, h: number, { fill = 'paper', stroke = 'frame', width = 4 }: Box = {}) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill === 'none' ? 'none' : ink[fill]}" stroke="${ink[stroke]}" stroke-width="${width}"/>`;
  const disc = (x: number, y: number, r: number, { fill = 'ink', stroke = 'ink', width = 0 }: Box = {}) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill === 'none' ? 'none' : ink[fill]}" stroke="${ink[stroke]}" stroke-width="${width}"/>`;
  const numeral = (n: number | string, x: number, y: number) =>
    disc(x, y, 21, { fill: 'paper', width: 3 }) + text(x, y + 10, String(n), { size: 28, color: 'ink', anchor: 'middle', bold: true });

  /** A numbered callout at x, y whose leader ends in a dot on the part. */
  const callout = (n: number, x: number, y: number, toX: number, toY: number) =>
    path(`M${x} ${y}L${toX} ${toY}`, { width: 2.5 }) + disc(toX, toY, 5) + numeral(n, x, y);

  /** What each callout number is, one row each. Returns the SVG and the y it ends at. */
  const partsList = (y: number, rows: [name: string, what: string[]][]): [svg: string, bottom: number] => {
    const g: string[] = [];
    let at = y;
    rows.forEach(([name, what], i) => {
      const h = 58 + what.length * STEP;
      if (i) g.push(path(`M${LEFT} ${at}H${RIGHT}`, { color: 'divider', width: 1.5 }));
      g.push(numeral(i + 1, LEFT + 38, at + 34), heading(LEFT + 80, at + 40, name), text(LEFT + 80, at + 76, what));
      at += h;
    });
    const w = RIGHT - LEFT;
    return [box(LEFT, y, w, at - y, { width: 0 }) + g.join('') + box(LEFT, y, w, at - y, { fill: 'none' }), at];
  };

  /** A lettered view's title and the line under it. */
  const view = (letter: string, y: number, name: string, about: string) =>
    box(LEFT, y, 42, 42, { width: 3 }) + text(LEFT + 21, y + 31, letter, { size: 28, color: 'ink', anchor: 'middle', bold: true }) +
    heading(LEFT + 58, y + 32, name) + text(LEFT, y + 80, about);

  const svg = (width: number, height: number, label: string, body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(label)}"><title>${escape(label)}</title>` +
    `<style>${FACES}text{font-family:'Public Sans',system-ui,sans-serif}.h{font-family:'Archivo',system-ui,sans-serif;font-weight:700}</style>` +
    `${body}</svg>\n`;
  /** A framed picture, its label read aloud in place of it. */
  const picture = (height: number, label: string, body: string) => svg(W, height, label, box(2, 2, W - 4, height - 4, { fill: 'ground' }) + body);
  /** A picture of any size on plain paper, which draws its own frame. */
  const plate = (width: number, height: number, label: string, body: string) =>
    svg(width, height, label, `<rect x="0" y="0" width="${width}" height="${height}" fill="${ink[scheme === 'light' ? 'paper' : 'ground']}"/>${body}`);

  /** A spec sheet: a picture on survey crosses, with a title over the body and a title block under it. */
  const sheet = (height: number, { title, about, name, number }: { title: string; about: string; name: string; number: string }, body: string) => {
    const block = height - 62;
    return picture(height, `${name}, sheet ${number}: ${title}`,
      `<defs><pattern id="crosses" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M18 24h12M24 18v12" stroke="${ink['grid-major']}" stroke-width="2"/></pattern></defs>` +
      `<rect x="4" y="4" width="${W - 8}" height="${height - 8}" fill="url(#crosses)"/>` +
      text(LEFT, 62, title, { size: TITLE, color: 'ink', bold: true }) + text(LEFT, 102, about) +
      body +
      box(4, block, W - 8, 58, { width: 0 }) + path(`M2 ${block}H${W - 2}M${W - 210} ${block}V${height - 2}`, { color: 'frame' }) +
      heading(LEFT, block + 40, name) + text(RIGHT, block + 40, `Sheet ${number}`, { anchor: 'end' }));
  };

  return { text, heading, path, shape, box, disc, callout, partsList, view, picture, plate, sheet };
}
export type Pen = ReturnType<typeof pen>;
