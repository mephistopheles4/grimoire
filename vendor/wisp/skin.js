// Wisp's skin: the shader, palettes and helpers of grimoire's creature, copied line for line from
// mephistopheles4/grimoire brigade/voice/creature.js at commit a7fcf207. Only these lines are taken: the file's
// own director and its ear stay in grimoire. To bring in a newer creature, run copy.mjs beside this file
// again; never edit the copied lines here.

const LUMPS = 14;
const RINGS = 6;
const FULL = 1.34;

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
 * contrast of 4.5 to 1 on each of its colours, also in an app's own colours (0029, S4.1). The colours are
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

export { LUMPS, RINGS, FULL, VERTEX, FRAGMENT, UNIFORMS, PALETTES, SKINS, BY_PROCESSOR, brush, inkOf, light, strengthUnder, createWhim, clamp, mix, ease };
