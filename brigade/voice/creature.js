// The creature of the owner's website as the voice page's picture (brigade/voice/DESIGN.md,
// and I4 in DESIGN.md beside this file). It lives under the whole page and moves by the voice state and the
// loudness. The shader, the scales and the spring are the website's. A state gives only a rough shape,
// and all else comes from random values, so no two runs are the same.
//
// createCreature(canvas) answers, also where nothing can be drawn:
//   hasPicture  whether this machine draws it
//   isMoving()  whether it moves now, so that it is worth asking for the loudness more often
//   set({ state, digits, home, isAwake, isShown })  the newest reading: a state word and the listener's
//               24 digits, the empty place in which it is at full strength, whether voice is on, and
//               whether the page has the picture at all
//   beat()      the next picture of a creature made with `drawn`
//
// createCreature(canvas, { drawn }) is for a phone's floating window (float.js): it moves at each beat() alone, also while the
// page is hidden, and calls drawn() after each picture. Where no graphics card draws it, or the browser took the card away,
// it calls drawn({ parts, colours }) instead: where the parts lie now and the four colours, to be drawn plainly.
const createCreature = (() => {
  'use strict';

  const LUMPS = 14;
  const RINGS = 6;
  const RING_LIFE = 1.9;
  /** One digit of the listener is the loudest moment of this many seconds. */
  const BUCKET = 0.25;
  /** How far the skin reaches past the body under it. */
  const FULL = 1.34;
  const STEP = 1 / 120;
  /** What it costs (brigade/voice/DESIGN.md): the most points in a picture, the least time between two pictures, usually and while
   * muted, the mean time between two from which they get coarser, and how long it takes to fall asleep. */
  const MAX_POINTS = 2.5e6;
  const FULL_GAP_MS = 13;
  const MUTED_GAP_MS = 64;
  const SLOW_GAP_MS = 24;
  const SLEEP_MS = 6000;

  const FRAGMENT = `precision highp float;
uniform vec2 res;              // the canvas in device pixels
uniform float ratio, unit;     // device pixels for one CSS pixel, and CSS pixels for one of the website's
uniform float time, amp, seed, inside, outside, dark;
uniform vec3 ground, pal[4];
uniform vec4 home;             // x0, y0, x1, y1 in CSS pixels
uniform vec4 lumps[${LUMPS}];  // x, y, half width, half height, in the website's pixels
uniform float charge[${LUMPS}];
uniform vec4 rings[${RINGS}];  // x, y, radius, force

float hash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 57.3)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec3 skin(float x) {
  x = fract(x) * 4.;
  if (x < 1.) return mix(pal[0], pal[1], smoothstep(0., 1., x));
  if (x < 2.) return mix(pal[1], pal[2], smoothstep(0., 1., x - 1.));
  if (x < 3.) return mix(pal[2], pal[3], smoothstep(0., 1., x - 2.));
  return mix(pal[3], pal[0], smoothstep(0., 1., x - 3.));
}
void main() {
  vec2 css = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y) / ratio;
  vec2 p = css / unit;

  // Full strength in its own place, and the strength text can stand on anywhere else.
  float shore = min(64., (home.w - home.y) * .2);
  vec2 room = smoothstep(vec2(-2.), vec2(shore), css - home.xy) * smoothstep(vec2(-2.), vec2(shore), home.zw - css);
  float strength = mix(outside, inside, room.x * room.y);

  vec2 warp = 128. * (vec2(noise(p * .006 + seed + time * .2), noise(p * .006 + 9. + seed - time * .17)) - .5);

  // The height it pushes the page up by, and the slope there.
  float sum = 0., heat = 0.;
  vec2 slope = vec2(0);
  for (int i = 0; i < ${LUMPS}; i++) {
    vec2 r = lumps[i].zw;
    if (min(r.x, r.y) < 2.) continue;
    vec2 d = (p + warp * clamp(min(r.x, r.y) / 110., .1, 1.) - lumps[i].xy) / r;
    float e = exp(-dot(d, d));
    sum += e;
    heat += e * charge[i];
    slope -= 2. * d / r * e;
  }
  heat /= max(sum, .25);
  // More parts than on the website, lying closer, so each lifts the page less and the edge stays as soft.
  float level = exp(-.7 * sum), height = 1. - level;
  slope *= 4.2 * level;

  float ring = 0.;
  for (int i = 0; i < ${RINGS}; i++) {
    if (rings[i].w <= 0.) continue;
    float d = (distance(p + warp * .6, rings[i].xy) - rings[i].z) / 46.;
    ring = max(ring, rings[i].w * exp(-d * d));
  }
  if (height * amp < .015 && ring < .02) { gl_FragColor = vec4(ground, 1); return; }

  // Scales: the nearest of a jittered grid of points, 11 of the website's pixels apart.
  vec2 cell = floor(p / 11.), within = fract(p / 11.), id = vec2(0), to = vec2(0);
  float near = 9., next = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y), c = cell + o, r = o + .5 + .36 * (hash2(c) * 2. - 1.) - within;
    float d = dot(r, r);
    if (d < near) { next = near; near = d; id = c; to = r; } else if (d < next) next = d;
  }
  float seam = 1. - smoothstep(0., max(.16, 1.3 / (11. * unit * ratio)), sqrt(next) - sqrt(near)), own = hash(id + 3.);

  // Each scale turns at its own moment, so the colour spreads one by one.
  float on = max(smoothstep(.06, .75, height * amp + (own - .5) * .16), smoothstep(.1, .9, ring + (own - .5) * .3) * .9);
  vec3 tint = skin(seed + height * .55 + noise(p * .0055 + time * .05) * .75 + time * .06 + ring * .5 + heat * .3 + (own - .5) * .13);
  vec2 light = normalize(vec2(1., 1.4));
  float tilt = dot(slope, light) * 9.;
  float shade = clamp(-tilt, 0., 1.), lit = clamp(tilt, 0., 1.);
  float rich = smoothstep(.4, .9, strength);
  // A scale is a little domed, so the light lies on one side of it.
  float dome = clamp(.5 + dot(to, light) * .9, 0., 1.);

  vec3 paper = mix(vec3(1), tint, on * strength);
  paper = mix(paper, paper * mix(vec3(1), tint, .4), rich * on * clamp(.35 * height + .65 * heat, 0., 1.));
  paper *= 1. - on * strength * min(.32, .22 * seam * smoothstep(.2, .8, max(height, ring)) + .26 * shade * amp);
  paper = mix(paper, vec3(1), rich * on * (1. - seam) * (.16 * lit + .12 * dome * dome) * (1. - .5 * heat));
  paper *= ground;

  vec3 glow = mix(tint * tint, tint, .28) * mix(.62, 1.08, clamp(.75 * max(height * amp, ring) + .5 * heat, 0., 1.));
  glow *= 1. - .34 * seam - .42 * shade * amp;
  glow += rich * (1. - seam) * tint * (.2 * lit + .16 * dome * dome + .22 * heat);
  vec3 night = mix(ground, glow, on * strength);

  gl_FragColor = vec4(mix(paper, night, dark) + (hash(gl_FragCoord.xy) - .5) / 255., 1);
}`;
  const VERTEX = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0, 1); }';
  const UNIFORMS = ['res', 'ratio', 'unit', 'time', 'amp', 'seed', 'inside', 'outside', 'dark', 'ground', 'pal', 'home', 'lumps', 'charge', 'rings'];

  /* The four colours that each state's skin goes round through. Listening is the website's own cobalt and
     sea green. The others lead with the state's colour and keep the website's colours beside it. */
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const PALETTES = {
    listening: ['#5c99db', '#5cccd0', '#7db4e0', '#a79be6'],
    hearing: ['#5fbf74', '#5cccc0', '#a6d67c', '#6fb4d8'],
    thinking: ['#e8bd4f', '#f0d98a', '#dcc46a', '#eba97a'],
    working: ['#ea8d48', '#f2b95e', '#ee8b7c', '#d58fc0'],
    speaking: ['#a274e0', '#c79bee', '#7f93ea', '#e394cf'],
    muted: ['#a3a9b4', '#b3bac0', '#a9b4bd', '#b4b0c0'],
  };
  const SKINS = Object.values(PALETTES).flat().map(rgb);
  for (const name in PALETTES) PALETTES[name] = PALETTES[name].flatMap(rgb);
  const STATES = Object.keys(PALETTES);

  const { sin, cos, exp, hypot, min, max, random, PI } = Math;
  const clamp = (x, a, b) => min(b, max(a, x));
  const mix = (a, b, f) => a + (b - a) * f;
  /** 0 at a, 1 at b, eased at both ends. */
  const ease = (x, a = 0, b = 1) => {
    const f = clamp((x - a) / (b - a), 0, 1);
    return f * f * (3 - 2 * f);
  };
  const along = i => i / (LUMPS - 1);

  /** The renderers that use no graphics card. Chrome can give its own, SwiftShader, also to a page that wants no slow one. */
  const BY_PROCESSOR = /SwiftShader|llvmpipe|softpipe|Basic Render/i;

  /** Compiles the shader. Null where there is no WebGL, or only one that the processor draws, which would cost it all of its time. */
  function brush(canvas) {
    const options = { antialias: false, alpha: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true };
    const gl = canvas.getContext('webgl2', options) ?? canvas.getContext('webgl', options);
    const names = gl?.getExtension('WEBGL_debug_renderer_info');
    if (!gl || BY_PROCESSOR.test(gl.getParameter(names?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))) return null;
    const program = gl.createProgram();
    if (!program) return null;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    // One triangle that covers the canvas.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return { gl, at: Object.fromEntries(UNIFORMS.map(name => [name, gl.getUniformLocation(program, name)])) };
  }

  /** Any colour that CSS can write, as three numbers from 0 to 1. */
  const inks = new Map();
  function inkOf(colour) {
    if (!inks.has(colour)) {
      const one = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      one.fillStyle = colour;
      one.fillRect(0, 0, 1, 1);
      inks.set(colour, [...one.getImageData(0, 0, 1, 1).data].slice(0, 3).map(part => part / 255));
    }
    return inks.get(colour);
  }

  /** How much light a colour gives, as contrast is reckoned in. */
  const light = colour => colour.reduce((sum, part, i) => sum + [0.2126, 0.7152, 0.0722][i] * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4), 0);

  /**
   * How strong it may be under text: up to what looks right, and no more than leaves the softest text a
   * contrast of 4.5 to 1 on each of its colours, also in an app's own colours (brigade/voice/DESIGN.md). The colours are
   * reckoned as the shader does, at their brightest by night and their darkest by day.
   */
  function strengthUnder(text, ground, isDark) {
    const own = light(text);
    const isReadable = strength => SKINS.every(skin => {
      const under = light(skin.map((part, i) => (isDark ? mix(ground[i], 1.08 * mix(part * part, part, 0.28), strength) : ground[i] * (1 - strength + strength * part) * (1 - 0.32 * strength))));
      return (max(own, under) + 0.05) / (min(own, under) + 0.05) >= 4.5;
    });
    let strength = isDark ? 0.34 : 0.39;
    while (strength > 0.04 && !isReadable(strength)) strength -= 0.01;
    return strength;
  }

  /**
   * The loudness as a flowing value, and what it was a moment ago. Digits come in jumps of one or more,
   * so the new ones wait their turn and are played at the pace they were measured. Claude's voice is
   * nearly as loud in each digit as in the next, so there each digit is a swell of its own and the
   * loudest ones stand out (brigade/voice/DESIGN.md).
   */
  function createEar(isCalm) {
    const past = new Float32Array(256);
    let newest = 0;
    let waiting = [];
    let last = '';
    let digit = 0;
    let wait = 0;
    let lasts = BUCKET;
    let level = 0;
    let since = 9;
    /** How many places the row has moved, as advanceLine of ../mic-view.ts finds it. */
    function movedBy(row) {
      let moved = 1;
      let best = Infinity;
      for (let k = 0; last && k <= 12; k++) {
        let miss = 0;
        for (let i = 0; i < row.length - k; i++) if (row[i] !== last[i + k]) miss++;
        const score = miss / (row.length - k) + 0.05 * Math.abs(k - since / BUCKET);
        if (score < best) [best, moved] = [score, k];
      }
      return moved;
    }
    return {
      hear(row) {
        if (row === last) return;
        const moved = movedBy(row);
        if (moved) waiting = [...waiting, ...row.slice(-moved)].slice(-4);
        last = row;
        since = 0;
      },
      /** One step. Answers the loudness, and at the start of a digit of Claude's voice how strong its swell is. */
      step(dt, isSpeaking) {
        since += dt;
        wait -= dt;
        let stress = 0;
        if (wait <= 0 && waiting.length > 0) {
          digit = waiting.shift() / 8;
          wait = lasts = BUCKET * (waiting.length > 1 ? 0.6 : 0.92);
          if (isSpeaking) stress = digit ** 3 * (isCalm ? 1 : 0.75 + 0.25 * random());
        }
        const swell = 0.2 + 0.8 * sin(PI * clamp(1 - wait / lasts, 0, 1)) ** 0.7;
        const to = isSpeaking ? digit ** 3 * swell : digit ** 1.15;
        level += (to - level) * (1 - exp(-dt * (to > level ? 17 : 8)));
        newest = (newest + 1) & 255;
        past[newest] = level;
        return { level, stress };
      },
      /** The loudness so many steps ago, between two of them. */
      ago(steps) {
        const n = clamp(steps, 0, 253);
        const whole = Math.floor(n);
        return mix(past[(newest - whole) & 255], past[(newest - whole - 1) & 255], n - whole);
      },
    };
  }

  /** A whim: a value from -1 to 1 that makes up its mind at odd moments and gets there without a jerk. */
  function createWhim(shortest, longest, pace) {
    let to = 0;
    let via = 0;
    let left = 0;
    const whim = {
      value: 0,
      step(dt) {
        left -= dt;
        if (left < 0) {
          left = shortest + random() * (longest - shortest);
          to = random() * 2 - 1;
        }
        via += (to - via) * (1 - exp(-dt * pace));
        whim.value += (via - whim.value) * (1 - exp(-dt * pace));
      },
    };
    return whim;
  }
  const createWhims = () => ({
    mood: createWhim(0.8, 4.5, 2.4), x: createWhim(1.4, 4.5, 1.3), y: createWhim(1.2, 4, 1.3), spin: createWhim(1, 4, 1.8),
    size: createWhim(0.9, 3.2, 2), squash: createWhim(1, 3.5, 1.8), tight: createWhim(1.2, 4, 1.6),
    out: Array.from({ length: LUMPS }, () => createWhim(0.5, 2.2, 3)), fat: Array.from({ length: LUMPS }, () => createWhim(0.5, 2.4, 2.6)),
  });

  return function createCreature(canvas, { drawn } = {}) {
    const isDriven = drawn !== undefined;
    const isAway = () => document.hidden && !isDriven;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let paint = brush(canvas);
    const isBlank = () => !paint && !isDriven;
    canvas.hidden = true;
    if (!paint && !isDriven) return { hasPicture: false, isMoving: () => false, set() {}, beat() {} };

    let state = 'muted';
    let home;
    let isShown = false;
    let isAwake = false;
    let sleepsAt = 0;
    let body;
    let weight;
    let ear;
    let frame = 0;
    let lastFrame = 0;
    let owed = 0;
    let W = 0;
    let H = 0;
    let ratio = 1;
    /** Its empty place, or the whole page where it has none and is faint all over. */
    let room = { x: 0, y: 0, w: 1, h: 1 };
    let hasPlace = false;
    let ground = [1, 1, 1];
    let isDark = 0;
    let faint = 0.3; // its strength under text
    const middle = () => ({ x: room.x + room.w / 2, y: room.y + room.h / 2 });

    function beBorn() {
      const c = middle();
      ear = createEar(calm.matches);
      weight = Object.fromEntries(STATES.map(name => [name, Number(name === state)]));
      body = {
        t: 40, seed: 0.12, voice: 0, v: { x: 0, y: 0 }, turn: 0, lap: 0, way: 1, lastRing: -9, rings: [], now: undefined, roam: undefined,
        whims: createWhims(), whirl: 0, lungs: 0, beat: 0, coilWay: 1, bed: { x: 0, way: 1 },
        at: Array.from({ length: LUMPS }, (_, i) => ({ x: c.x + (0.5 - along(i)) * room.w * 0.5, y: c.y })),
      };
    }

    // --- how sharp it is (brigade/voice/DESIGN.md) ---

    const SHARP = [1, 0.75, 0.5];
    let sharp = 0;
    let isSettled = false; // a coarser picture made it no faster
    let pace = { sum: 0, count: 0, before: undefined };
    /** The time since the last picture, while it draws as fast as it can. Answers whether the picture changes its size. */
    function isTooSlow(ms) {
      // The gap between two beats says nothing of how fast it draws.
      if (isSettled || isDriven) return false;
      pace.sum += min(ms, 250);
      if (++pace.count < 60) return false;
      const usual = pace.sum / pace.count;
      const { before } = pace;
      pace = { sum: 0, count: 0, before: undefined };
      if (before !== undefined && usual > before * 0.9) {
        isSettled = true;
        sharp--;
        return true;
      }
      if (usual < SLOW_GAP_MS || sharp === SHARP.length - 1) return false;
      pace.before = usual;
      sharp++;
      return true;
    }

    /** Looks where the page has it now, and on which ground. Answers whether anything has changed. */
    function measure() {
      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height) return false;
      const own = home?.getBoundingClientRect();
      hasPlace = Boolean(own?.height);
      const next = hasPlace ? { x: own.left - box.left, y: own.top - box.top, w: own.width, h: own.height } : { x: 0, y: 0, w: box.width, h: box.height };
      const ink = inkOf(getComputedStyle(document.body).backgroundColor);
      const isNight = Number(ink[0] * 0.3 + ink[1] * 0.59 + ink[2] * 0.11 < 0.4);
      // The canvas has the colour of the softest text.
      const under = strengthUnder(inkOf(getComputedStyle(canvas).color), ink, isNight);
      const points = min(2, devicePixelRatio || 1, Math.sqrt(MAX_POINTS / (box.width * box.height))) * SHARP[sharp];
      const before = room;
      if ([W, H, ratio, ground, faint, ...Object.values(before)].join() === [box.width, box.height, points, ink, under, ...Object.values(next)].join()) return false;
      [W, H, ratio, ground, isDark, faint, room] = [box.width, box.height, points, ink, isNight, under, next];
      const size = [Math.round(W * ratio), Math.round(H * ratio)];
      if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;
      // Its place has moved or grown: it is carried along, and never left outside.
      for (const p of body?.at ?? []) {
        p.x = room.x + ((p.x - before.x) * room.w) / before.w;
        p.y = room.y + ((p.y - before.y) * room.h) / before.h;
      }
      return true;
    }

    // --- how big it is, and where each part of it lies in each state ---

    function sizes() {
      const flat = ease(room.h, 200, 60);
      return { unit: mix(0.8, 0.66, flat), girth: mix(min(62, W * 0.135), min(42, W * 0.1), flat), inside: hasPlace ? mix(0.86, 0.6, flat) : faint, outside: faint, flat };
    }

    /** Where it gathers: near the middle, and where it feels like it. */
    function heart() {
      const c = middle();
      const { x, y } = body.whims;
      return { x: c.x + x.value * min(room.w, 640) * 0.17, y: c.y + y.value * room.h * 0.12 };
    }

    /** A part's place, its half width and half height, and the loudness in it. */
    function pose(name, i, s, t) {
      const g = s.girth;
      const f = along(i);
      const { out: outs, fat: fats, squash, size } = body.whims;
      const fat = fats[i].value;
      const breath = (1 + 0.085 * sin(body.lungs - i * 0.42)) * (1 + 0.16 * fat);
      if (name === 'speaking') {
        // Gathered round the place the sound comes from.
        const a = i * 2.4 + body.whirl;
        const m = heart();
        const long = 1 + 0.22 * squash.value;
        const out = g * mix(0.26, 0.19, s.flat) * Math.sqrt(i) * (1 + 0.55 * body.voice) * (1 + 0.5 * outs[i].value + 0.2 * size.value);
        const r = g * mix(0.95, 0.6, f) * (0.68 + 0.52 * body.voice) * (1 + 0.2 * fat);
        const wide = mix(1, 1.9, s.flat);
        return { x: m.x + cos(a) * out * wide * long, y: m.y + (sin(a) * out) / long, rx: r * wide, ry: r, hot: body.voice * (0.9 + 0.1 * fat) };
      }
      if (name === 'muted') {
        return { x: W / 2 + body.bed.x * W * 0.2 + body.bed.way * (0.5 - f) * W * 0.5, y: H + g * 0.05 - sin(f * PI) * g * (0.12 + 0.1 * outs[i].value), rx: g * 1.1, ry: g * 0.42 * breath, hot: 0 };
      }
      // Down the whole page. While the person talks it is drawn out thin, and what is loud runs the length of it.
      const isLoud = name === 'hearing';
      const heard = ear.ago(i * 7.6);
      const top = room.y + min(room.h * 0.42, 110);
      const foot = H - g * 0.7;
      const bend = f * 4.4 + 0.4 + t * (isLoud ? 0.16 : 0.22);
      const r = isLoud ? g * mix(0.48, 0.42, f) * (0.72 + 1.6 * heard ** 1.4) * (1 + 0.14 * fat) : g * mix(1, 0.46, f ** 1.3) * 0.95 * breath;
      return { x: W / 2 + sin(bend) * min(W, 640) * (isLoud ? 0.2 : 0.24), y: mix(top, foot, f) + g * 0.12 * sin(t * 0.7 + i), rx: r * 1.12, ry: r, hot: isLoud ? heard : heard * 0.4 };
    }

    /** It goes where it likes: after a point that heads for one place and then for another, and turns no tighter than it can follow. */
    function roam(dt, s, level) {
      const w = weight;
      const wide = min(W, 640);
      const near = s.girth * 0.9;
      const [head, , next] = body.at;
      const place = () => {
        const isHigh = random() < 0.4;
        const top = room.y + near;
        const low = isHigh ? room.y + room.h - near * 0.4 : H - near;
        return { x: W / 2 + (random() - 0.5) * (wide - 2 * near), y: top + random() * max(1, low - top) };
      };
      // While it hears it does not wander, so its wandering starts again from where it is (incantation C48).
      if (!body.roam || w.listening + w.working < 0.02) {
        body.roam = { x: head.x, y: head.y, way: Math.atan2(head.y - next.y, head.x - next.x), to: place(), left: 5, sway: 0, swayTo: 0, swayLeft: 0 };
      }
      const r = body.roam;
      r.left -= dt;
      if (r.left < 0 || hypot(r.to.x - r.x, r.to.y - r.y) < wide * 0.13) {
        // A place worth the way, so it does not turn on the spot.
        for (let n = 0; n < 6; n++) {
          r.to = place();
          if (hypot(r.to.x - r.x, r.to.y - r.y) > wide * 0.32) break;
        }
        r.left = 4 + random() * 6;
      }
      r.swayLeft -= dt;
      if (r.swayLeft < 0) {
        r.swayLeft = 0.6 + random() * 1.8;
        r.swayTo = (random() - 0.5) * 1.5;
      }
      r.sway += (r.swayTo - r.sway) * (1 - exp(-dt * 1.6));
      const speed = wide * (0.15 * w.listening + (0.19 + 0.3 * level) * w.hearing + 0.6 * w.working + 0.15 * w.thinking) * (1 + (0.85 - 0.45 * w.working) * body.whims.mood.value);
      const off = Math.atan2(r.to.y - r.y, r.to.x - r.x) - r.way;
      const turn = Math.atan2(sin(off), cos(off));
      r.way += ((clamp(turn * 1.5 + r.sway, -1, 1) * speed) / (wide * 0.2)) * dt;
      r.x = clamp(r.x + cos(r.way) * speed * dt, W / 2 - wide / 2 + near * 0.6, W / 2 + wide / 2 - near * 0.6);
      r.y = clamp(r.y + sin(r.way) * speed * dt, room.y + near * 0.6, H - near * 0.6);
      return r;
    }

    // --- one step of 1/120 s ---

    function step(dt) {
      let total = 0;
      // Into thinking it changes at under half the pace, so its way back to the middle is slow (incantation C48).
      const blend = state === 'thinking' ? 1.5 : 3.6;
      for (const name of STATES) total += weight[name] += (Number(name === state) - weight[name]) * (1 - exp(-dt * blend));
      for (const name of STATES) weight[name] /= total;
      const s = sizes();
      const w = weight;
      const isStill = calm.matches;
      // Muted is almost still, so even its colours all but stop.
      const t = (body.t += dt * (1 - 0.85 * w.muted));
      const { whims } = body;
      if (!isStill) for (const one of Object.values(whims).flat()) one.step(dt * (1 - 0.75 * w.muted));
      body.lungs += dt * 1.5 * (1 + 0.45 * whims.mood.value) * (1 - 0.6 * w.muted);
      body.whirl += dt * (0.35 + 1.5 * whims.spin.value);
      body.beat += dt * 5.2 * (1 + 0.45 * whims.mood.value);
      if (w.muted < 0.02 && !isStill) body.bed = { x: whims.x.value, way: body.way };
      const { level, stress } = ear.step(dt, state === 'speaking');
      body.voice = level * w.speaking;
      if (w.speaking > 0.45 && stress > 0.2 && t - body.lastRing > 0.3) {
        body.lastRing = t;
        body.rings = [...body.rings.slice(1 - RINGS), { start: t, force: 0.45 + 0.55 * stress }];
      }
      body.rings = body.rings.filter(ring => t - ring.start < RING_LIFE);

      const hw = min(room.w, 640) / 2;
      // With reduced motion each state is one still picture, so there it keeps the place it was drawn for.
      const rest = isStill ? 0 : w.listening + w.hearing;
      const loose = w.thinking + w.working + rest;
      const head = body.at[0];
      const tail = body.at[LUMPS - 1];
      // It lies down the way it was going, and need not turn round.
      if (loose > 0.6) body.way = head.x >= tail.x ? 1 : -1;
      if (w.thinking < 0.02 && !isStill) body.coilWay = random() < 0.5 ? -1 : 1;
      const round = body.coilWay;
      const m = heart();
      body.turn = w.thinking < 0.02 ? Math.atan2(head.y - m.y, head.x - m.x) : body.turn + round * dt * 2.5 * (1 + 0.75 * whims.spin.value);
      body.lap = w.working < 0.02 ? 0 : body.lap + dt * 1.05;

      // The head goes after a point, on the website's spring.
      const winding = 1 + (isStill ? 0.2 * sin(t * 0.9) : 0.34 * whims.size.value);
      const long = 1 + 0.2 * whims.squash.value;
      const around = min(room.h * 0.34, 92);
      const broad = mix(1, 3.8, s.flat) * long;
      const coil = { x: m.x + cos(body.turn) * around * broad * winding, y: m.y + (sin(body.turn) * around * winding) / long };
      const wander = isStill ? { x: W / 2 + sin(2 * body.lap) * min(W, 640) * 0.31, y: mix(room.y, H, 0.5) - cos(body.lap) * (H - room.y) * 0.36 } : roam(dt, s, level);
      // While it hears, its head stays at the place it speaks from, and the rest of it reacts as before (incantation C48).
      const pin = isStill ? 0 : (rest > 0.001 ? w.hearing / rest : 0);
      const lap = { x: mix(wander.x, m.x, pin), y: mix(wander.y, m.y, pin) };
      const free = loose > 0.001 ? w.thinking / loose : 0;
      const idle = loose > 0.001 ? rest / loose : 0;
      const poses = body.at.map((_, i) => {
        const sum = { x: 0, y: 0, rx: 0, ry: 0, hot: 0 };
        let n = 0;
        for (const name of ['listening', 'hearing', 'speaking', 'muted']) {
          if (w[name] < 0.002) continue;
          const q = pose(name, i, s, t);
          n += w[name];
          for (const k in sum) sum[k] += q[k] * w[name];
        }
        if (!n) return pose('listening', i, s, t);
        for (const k in sum) sum[k] /= n;
        return sum;
      });
      const held = ease(1 - loose, 0.08, 0.85);
      const to = { x: mix(mix(lap.x, coil.x, free), poses[0].x, held), y: mix(mix(lap.y, coil.y, free), poses[0].y, held) };
      // A softer spring while it is still on its way into thinking, which firms up as it gets there (incantation C48).
      const stiff = mix(9, 11, free) * (state === 'thinking' ? mix(0.5, 1, ease(w.thinking, 0.6, 0.98)) : 1);
      body.v.x += ((to.x - head.x) * stiff * stiff - 2 * stiff * body.v.x) * dt;
      body.v.y += ((to.y - head.y) * stiff * stiff - 2 * stiff * body.v.y) * dt;
      head.x += body.v.x * dt;
      head.y += body.v.y * dt;

      // The rest is drawn after it, part by part. Thinking winds it up, from the outside in.
      const gap = max(s.girth * 0.62, hw * 0.092);
      const wound = ease(w.thinking, 0.1, 0.9);
      const k = 1 - exp(-dt * mix(70, 8, held));
      for (let i = 1; i < LUMPS; i++) {
        const p = body.at[i];
        const q = body.at[i - 1];
        const far = hypot(p.x - q.x, p.y - q.y) || 1;
        const pull = far > gap ? gap / far : 1;
        const a = body.turn - round * (0.25 + along(i) * 5.6 * (1 + 0.28 * whims.tight.value));
        const deep = around * winding * (1 - 0.72 * along(i)) * (1 + 0.16 * whims.out[i].value);
        const x = mix(q.x + (p.x - q.x) * pull, m.x + cos(a) * deep * broad, wound);
        const y = mix(q.y + (p.y - q.y) * pull, m.y + (sin(a) * deep) / long, wound);
        p.x += (mix(x, poses[i].x, held) - p.x) * k;
        p.y += (mix(y, poses[i].y, held) - p.y) * k;
      }
      const posed = max(held, idle);
      body.now = body.at.map((p, i) => {
        const f = along(i);
        const before = body.at[max(0, i - 1)];
        const after = body.at[min(LUMPS - 1, i + 1)];
        const r = s.girth * mix(1, 0.4, f ** 1.2) * mix(0.8, 0.5, free) * (1 + 0.1 * sin(body.beat * 0.77 - i * 0.8) * (1 - free)) * (1 + 0.16 * whims.fat[i].value);
        // A wag across the way it goes, which grows toward the tail.
        const dx = before.x - after.x;
        const dy = before.y - after.y;
        const far = hypot(dx, dy) || 1;
        const wag = sin(body.beat - i * 0.62) * s.girth * 0.34 * f * (1 - held) * (1 - 0.7 * free) * (1 - 0.7 * idle);
        const least = { x: Math.abs(dx) * 0.31, y: Math.abs(dy) * 0.31 };
        return {
          x: p.x - (dy / far) * wag, y: p.y + (dx / far) * wag,
          rx: mix(max(r, least.x), max(poses[i].rx, least.x), posed), ry: mix(max(r, least.y), max(poses[i].ry, least.y), posed),
          hot: mix(0.12 + 0.2 * free * (1 - f), poses[i].hot, posed),
        };
      });
    }

    const lumps4 = new Float32Array(LUMPS * 4);
    const charge1 = new Float32Array(LUMPS);
    const rings4 = new Float32Array(RINGS * 4);
    const pal3 = new Float32Array(12);
    function mixSkin() {
      pal3.fill(0);
      for (const name of STATES) PALETTES[name].forEach((v, i) => (pal3[i] += v * weight[name]));
    }
    function draw() {
      if (!paint || paint.gl.isContextLost()) {
        if (!isDriven) return;
        mixSkin();
        return drawn({ parts: body.now, colours: [0, 3, 6, 9].map(i => `rgb(${[...pal3.slice(i, i + 3)].map(part => Math.round(part * 255)).join(' ')})`) });
      }
      const { gl, at } = paint;
      const s = sizes();
      const { t } = body;
      const u = s.unit;
      const w = weight;
      const m = heart();
      body.now.forEach((l, i) => {
        lumps4.set([l.x / u, l.y / u, (l.rx * FULL) / u, (l.ry * FULL) / u], i * 4);
        charge1[i] = clamp(l.hot, 0, 1);
      });
      rings4.fill(0);
      body.rings.forEach((ring, i) => {
        const age = (t - ring.start) / RING_LIFE;
        rings4.set([m.x / u, m.y / u, (s.girth * 0.7 + (H * 0.8 * (1 - exp(-age * 2.3))) / 0.9) / u, ring.force * (1 - age) ** 1.4 * (0.25 + 0.75 * w.speaking)], i * 4);
      });
      mixSkin();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(at.res, canvas.width, canvas.height);
      gl.uniform1f(at.ratio, ratio);
      gl.uniform1f(at.unit, u);
      gl.uniform1f(at.time, t % 600);
      gl.uniform1f(at.amp, (1 - 0.06 * w.listening - 0.5 * w.muted) * (0.93 + 0.07 * sin(t * 2.1)));
      gl.uniform1f(at.seed, body.seed);
      gl.uniform1f(at.inside, s.inside * (1 - 0.45 * w.muted));
      gl.uniform1f(at.outside, s.outside * (1 - 0.1 * w.muted));
      gl.uniform1f(at.dark, isDark);
      gl.uniform3fv(at.ground, ground);
      gl.uniform3fv(at.pal, pal3);
      // It fades into the buttons' row, where no text stands on it.
      gl.uniform4f(at.home, -99, room.y, W + 99, room.y + room.h + 34);
      gl.uniform4fv(at.lumps, lumps4);
      gl.uniform1fv(at.charge, charge1);
      gl.uniform4fv(at.rings, rings4);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      drawn?.();
    }

    // --- coming and going ---

    const isMoving = () => isShown && !isBlank() && !calm.matches;
    function tick(time) {
      frame = 0;
      const ms = time - lastFrame;
      const isSlow = weight.muted > 0.98;
      // Enough pictures a second, also on a faster screen.
      if (ms < (isSlow ? MUTED_GAP_MS : FULL_GAP_MS)) return run();
      lastFrame = time;
      owed += clamp(ms / 1000, 0, 0.1);
      for (; owed >= STEP; owed -= STEP) step(STEP);
      if (!isSlow && isTooSlow(ms)) measure();
      if (body.now) draw();
      run();
    }
    const mayMove = () => isMoving() && !isAway() && body && (isAwake || performance.now() <= sleepsAt);
    function run() {
      if (!isDriven && !frame && mayMove()) frame = requestAnimationFrame(tick);
    }
    /** A picture that is not the next one of a motion: it is worked out in one go. */
    function still() {
      const said = '000000000000000000000000246875203687402578';
      beBorn();
      for (let i = 0; i < 540; i++) {
        if (i % 30 === 0 && (state === 'hearing' || state === 'speaking')) ear.hear(said.slice(i / 30, i / 30 + 24));
        step(STEP);
      }
      draw();
    }
    function wake() {
      cancelAnimationFrame(frame);
      frame = 0;
      lastFrame = performance.now();
      pace = { ...pace, sum: 0, count: 0 };
      if (!isShown || isBlank() || isAway()) return;
      if (calm.matches || !isAwake) still();
      run();
    }
    /** The window or the colours have changed. */
    function refresh() {
      if (!isShown || !measure() || !body) return;
      if (calm.matches) still();
      else draw();
    }

    new ResizeObserver(refresh).observe(canvas);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refresh);
    calm.addEventListener('change', wake);
    document.addEventListener('visibilitychange', wake);
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      paint = null;
      canvas.hidden = isBlank();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      paint = brush(canvas);
      canvas.hidden = !isShown || isBlank();
      wake();
    });

    return {
      hasPicture: true,
      isMoving,
      beat: () => void (isDriven && mayMove() && tick(performance.now())),
      set(reading) {
        const next = STATES.includes(reading.state) ? reading.state : 'muted';
        const isNew = next !== state || !body;
        const isBack = reading.isShown && !isShown;
        if (isAwake && !reading.isAwake) sleepsAt = performance.now() + SLEEP_MS;
        state = next;
        ({ home, isShown, isAwake } = reading);
        canvas.hidden = !isShown || isBlank();
        if (!isShown) return;
        const hasMoved = measure();
        if (!W) return;
        if (!body) beBorn();
        if (isBack) return wake();
        if (calm.matches) {
          if (isNew || hasMoved) still();
          return;
        }
        if (reading.digits) ear.hear(reading.digits);
        if (hasMoved && !frame && body.now) draw();
        run();
      },
    };
  };
})();
