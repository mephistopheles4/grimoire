#!/usr/bin/env node
// Incantation's pictures: who you talk to, with a voice agent in between and without,
// for its README and the help site, and the README's two spec sheets, the parts a turn goes through and what
// happens when. Each is drawn for a light page and for a dark one. This repository's
// tool, not the skill's: it ships to no install.
//
//   node scripts/incantation-sheets.mts <dir>
//
// Writes <dir>/incantation-<turn|sheet-1|sheet-2>-<light|dark>.svg. The numbers come
// from the skill's own constants.

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEFT, RIGHT, pen, schemes, type Pen, type Scheme } from './lib/vellum-sheet.mts';
import { KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { ROOM_VOICES } from '../skills/incantation/scripts/lib.mjs';
import { TurnHold } from '../skills/incantation/scripts/turn.mjs';

const { holdMs } = new TurnHold({ judge: null, release: () => {} }) as TurnHold & { holdMs: number };
const s = (ms: number) => `${ms / 1000} s`;
const seconds = (ms: number) => `${ms / 1000} seconds`;
const JOINED = ROOM_VOICES.length - 1; // each chat has a voice of its own, and one runs the room

const blue = { color: 'structure', width: 5 } as const;
/** Sound: a row of bars. */
const sound = ({ path }: Pen, x: number, y: number) => path([12, 30, 46, 22, 36].map((h, i) => `M${x + i * 10} ${y - h / 2}v${h}`).join(''), blue);
/** Words: lines of writing. */
const words = ({ path }: Pen, x: number, y: number) => path([44, 30, 38].map((w, i) => `M${x} ${y - 14 + i * 14}h${w}`).join(''), blue);

/* A copy of the picture the owner picked, at its own 1152 by 864: every place and size
 * below is measured from it. It is a redraw, not a design to tidy. */
function turnPicture(scheme: Scheme) {
  const p = pen(scheme);
  const { path, shape } = p;
  const title = 'Talk to the model doing the work';
  const bold = (x: number, y: number, words: string, size = 29.2) => p.text(x, y, words, { size, color: 'ink', bold: true });
  const plain = (x: number, y: number, words: string, size = 20.8) => p.text(x, y, words, { size, color: 'ink', face: 'Archivo' });
  const line = (d: string) => path(d, { color: 'frame', width: 1.7 });
  const party = (x: number, y: number) => p.box(x, y, 288, 127, { fill: 'none', width: 2.3 });

  // Each part of a row, for the row whose boxes start at y.
  const you = (y: number) =>
    party(72.5, y) + bold(224, y + 74.5, 'You') +
    `<g stroke-linecap="round" stroke-linejoin="round">${p.disc(175.6, y + 55.8, 9, { fill: 'none', width: 2.8 })}${path(
      `M159.4 ${y + 83.6}v-2.4c0 -7 5.5 -11 12.5 -11h7.6c7 0 12.5 4 12.5 11v2.4` +
      `M192.1 ${y + 51.6}q4.2 4.9 0 9.8M197 ${y + 47}q7 9.2 0 18.4M201.9 ${y + 42.6}q10.2 13.4 0 26.8`, { width: 2.8 })}</g>`;
  const model = (y: number, about: string) =>
    party(791.5, y) + bold(880, y + 61, 'Main model') + plain(880, y + 89, about) +
    `<g stroke-linejoin="round">${path(`M822.2 ${y + 46.7}h32.6v32.6h-32.6zM829.4 ${y + 54.6}h17.4v17.2h-17.4z`, { width: 2.8 })}</g>` +
    path([829.5, 838.5, 847.5].map(x => `M${x} ${y + 38.9}v7M${x} ${y + 80}v8`).join('') + [54.5, 63, 72].map(at => `M814 ${y + at}h7M856 ${y + at}h7`).join(''), { width: 2.5 });
  const heads = (from: number, to: number, y: number, long: number, half: number) => `M${from} ${y}l${long} ${-half}v${2 * half}zM${to} ${y}l${-long} ${-half}v${2 * half}z`;

  return p.plate(1152, 864, title, [
    // The ruled sheet, its lines crossing at the corners.
    line('M19 37H1134M19 827.5H1134M37 18V846M1115.5 18V846M37 200.5H1115.5M37 472H1115.5M37 740H1115.5'),
    bold(71, 117, title, 49.6),
    plain(72, 161, 'No voice agent in between. Slower to answer, never second-hand.', 29.9),

    bold(72, 270, 'With a voice agent in between', 31.6),
    you(305.5),
    path('M374 369H419', { width: 3 }) + shape(heads(361.5, 431.5, 369, 14, 7.8), 'ink'),
    party(432, 305.5), bold(494, 366.5, 'Voice agent'), plain(462, 394.5, 'Answers fast, may guess'),
    path('M735.5 369h3.5M745 369h8M758.5 369h8M772 369h4.5', { color: 'ink-55', width: 3 }) + shape(heads(721, 791, 369, 14, 7.8), 'ink-55'),
    model(305.5, 'Does the work'),

    shape('M37 509H51.5V550.5H37z', 'structure'),
    bold(72, 542, 'With Incantation', 31.6),
    you(577.5),
    shape('M361 641L397 618V631.5H755V618L791 641L755 664V650.5H397V664z', 'structure'),
    model(577.5, 'Works and answers'),

    plain(72, 794.5, 'Your voice becomes text on your own computer.', 29.9),
  ].join(''));
}

function roomSheet(scheme: Scheme) {
  const p = pen(scheme);
  const { path, box, disc, callout, text } = p;
  const limb = (d: string, width = 13) => path(d, { width });
  const FLOOR = 572;
  const hatch = (x: number, y: number, w: number, h: number) => {
    const lines = [];
    for (let at = x; at + h <= x + w; at += 14) lines.push(`M${at} ${y + h}l${h} ${-h}`);
    return path(lines.join(''), { color: 'ink-30', width: 2 });
  };

  const room = [
    box(LEFT, 176, 540, FLOOR - 176, { fill: 'paper', width: 0 }),
    hatch(LEFT, FLOOR, 540, 16),
    path(`M${LEFT} ${FLOOR}V176H576V${FLOOR}Z`, { color: 'frame', width: 5 }),

    // You, at the desk.
    path('M66 412L74 498H138M106 498V568M80 568H132', { width: 4 }),
    disc(116, 344, 23),
    limb('M114 376L104 482H162V562H182', 17),
    limb('M116 396L136 440L178 446', 11),
    path('M150 334q10 12 0 24M164 326q17 20 0 40', blue),

    // The desk, with the microphone, the computer and the speaker.
    path(`M184 460H452M198 460V${FLOOR}M438 460V${FLOOR}`, { width: 6 }),
    path('M204 456V424M196 456H214', { width: 4 }),
    box(195, 392, 18, 32, { fill: 'ink', stroke: 'ink', width: 0 }),
    path('M310 430V456M276 456H344', { width: 5 }),
    box(232, 306, 156, 124, { fill: 'surface', stroke: 'ink', width: 5 }),
    ...[2, 1].map(i => box(248 + i * 13, 336 - i * 11, 100, 74, { width: 2.5 })),
    box(248, 336, 100, 74, { width: 2.5 }),
    sound(p, 256, 373),
    path('M304 373H314', blue),
    path('M322 361h18M322 373h12M322 385h16', { ...blue, width: 4 }),
    box(408, 404, 30, 53, { fill: 'surface', stroke: 'ink' }),
    disc(423, 439, 8, { fill: 'none', width: 3 }),
    disc(423, 419, 4),

    // Someone else, on a phone.
    disc(532, 330, 21),
    limb('M532 360V462', 30),
    limb(`M524 456V${FLOOR - 4}M540 456V${FLOOR - 4}`, 12),
    limb('M524 370L506 412L490 396', 10),
    box(474, 362, 20, 36, { stroke: 'ink' }),
    path('M462 370q-9 10 0 20M451 362q-15 18 0 36', blue),

    // The way out, and the model.
    path('M310 304V220H690V296M681 287l9 9l9 -9M301 295l9 9l9 -9', { ...blue, width: 4 }),
    path(`M600 160V${FLOOR + 16}`, { color: 'caution', width: 3, dash: '16 7 4 7' }),
    ...[2, 1].map(i => box(620 + i * 10, 302 + i * 10, 120, 84, { width: 2.5 })),
    box(620, 302, 120, 84, { fill: 'paper' }),
    words(p, 658, 344),
    text(614, 206, 'only words', { color: 'caution' }),
  ];
  const callouts = [
    callout(1, 78, 282, 108, 330),
    callout(2, 192, 282, 204, 396),
    callout(3, 254, 262, 254, 306),
    callout(4, 600, 144, 600, 220),
    callout(5, 680, 474, 680, 386),
    callout(6, 424, 350, 424, 408),
    callout(7, 480, 500, 484, 392),
    callout(8, 370, 262, 366, 318),
  ];
  const [list, bottom] = p.partsList(624, [
    ['You', ['Talk as you would to a person at your desk.', `Pause for ${seconds(KNOBS.finishedWaitMs)} and your turn is over.`]],
    ['The microphone', ['Open all the time while voice is on.', 'Muted, it sends nothing.']],
    ['Your computer', ['Turns sound into words itself, with Parakeet', 'or Cohere Transcribe.']],
    ['The line out', ['Only the words go to the model.']],
    ['The model', ['Your chat’s, in Claude Code, Codex or', 'Antigravity. It says a change back first, and', 'waits for your yes if it is hard to undo.']],
    ['The speaker', ['Phonon says the reply, on your computer.', 'Talk over it and it stops.']],
    ['Phones', ['Join over your own network. Whoever is on', 'one talks and hears like you.']],
    ['More chats', [`Up to ${JOINED} can join, each with its own voice.`, 'Say a name and that one answers.']],
  ]);
  return p.sheet(bottom + 92, { title: 'One spoken turn, part by part', about: 'Follow it by the numbers.', name: 'Incantation', number: '1 of 2' }, room.join('') + callouts.join('') + list);
}

function timingSheet(scheme: Scheme) {
  const p = pen(scheme);
  const { path, box, text } = p;
  const START = 184;
  const SECOND = 76; // px
  const quiet = START + 150;
  const sent = quiet + (KNOBS.finishedWaitMs / 1000) * SECOND;
  const cue = quiet + (KNOBS.cueMs / 1000) * SECOND;
  const bar = (x: number, to: number, y: number, label: string, fill: 'paper' | 'surface' = 'surface') =>
    box(x, y, to - x, 50, { fill, width: 3 }) + text((x + to) / 2, y + 35, label, { anchor: 'middle', color: 'ink' });
  const mark = (x: number, to: number, y: number, label: string) =>
    path(`M${x} ${y - 9}v18M${to} ${y - 9}v18M${x} ${y}H${to}`, { ...blue, width: 3 }) + text(to + 12, y + 9, label, { color: 'ink' });

  const lanes = ['You', 'Computer', 'Model'].map((name, i) => text(LEFT, 281 + i * 66, name, { color: 'ink' }) + path(`M${START} ${302 + i * 66}H${RIGHT}`, { color: 'ink-30', width: 1.5 }));
  const turn = [
    p.view('A', 134, 'One turn in time', 'The model’s part is as long as its work takes.'),
    ...lanes,
    path(`M${quiet} 238V500M${sent} 238V458M${cue} 304V444M${cue} 482V500`, { color: 'ink-30', width: 2, dash: '6 5' }),
    bar(START, quiet, 246, 'talk'),
    bar(quiet, sent, 312, 'write'),
    bar(sent, 632, 378, 'think'),
    bar(cue, cue + 134, 312, '“One sec.”'),
    bar(638, RIGHT, 312, 'speak'),
    mark(quiet, sent, 458, `${s(KNOBS.finishedWaitMs)} of quiet: it goes out`),
    mark(quiet, cue, 500, `${s(KNOBS.cueMs)}: a short word`),
  ];

  const notes: [string, string][] = [
    [s(KNOBS.judgedEndMs + holdMs), 'instead, when you sound unfinished'],
    [s(KNOBS.progressMs), 'of silent work: it says what it is doing'],
    [`${KNOBS.idleMs / 60_000} min`, 'with nothing heard: voice ends'],
  ];
  const table = [
    box(LEFT, 536, RIGHT - LEFT, 48 * notes.length + 8, { width: 3 }),
    ...notes.map(([when, what], i) => text(LEFT + 18, 572 + i * 48, when, { color: 'ink', bold: true }) + text(START, 572 + i * 48, what)),
  ];

  // The reply's loudness over time: full, lowered while you talk, then stopped or raised again.
  const level = (y: number, said: string, end: string, isStopped: boolean) => {
    const [from, low, to] = [START, START + 230, START + 390];
    const top = isStopped ? `H${to}V${y + 60}` : `H${to}V${y}H${RIGHT}V${y + 60}`;
    return (
      path(`M${from} ${y + 60}V${y}H${low}V${y + 34}${top}`, { ...blue, width: 4 }) +
      path(`M${from} ${y + 60}H${RIGHT}`, { color: 'ink-30', width: 1.5 }) +
      text(LEFT, y + 40, said, { color: 'ink' }) +
      text(from + 14, y + 40, 'speaking') +
      text(low + 14, y + 26, 'quieter') +
      text(to + 14, y + 40, end, { color: 'ink' })
    );
  };
  const over = [
    p.view('B', 734, 'You talk over it', `${s(KNOBS.bargeMs)} of your voice turns the reply down. Then:`),
    level(846, 'Words', 'it stops', true),
    level(944, 'A cough', 'it goes on', false),
  ];
  return p.sheet(1104, { title: 'It waits for you, and you can cut in', about: 'What happens when, in one turn.', name: 'Incantation', number: '2 of 2' }, [...turn, ...table, ...over].join(''));
}

const PICTURES = { turn: turnPicture, 'sheet-1': roomSheet, 'sheet-2': timingSheet };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir] = process.argv.slice(2);
  if (!dir) {
    console.error('usage: node scripts/incantation-sheets.mts <dir>\nNEXT: Run it again with the folder to write to, such as docs/brand.');
    process.exit(2);
  }
  mkdirSync(dir, { recursive: true });
  for (const scheme of schemes) {
    for (const [name, draw] of Object.entries(PICTURES)) {
      const target = resolve(dir, `incantation-${name}-${scheme}.svg`);
      writeFileSync(target, draw(scheme));
      console.error(`wrote ${target}`);
    }
  }
}
