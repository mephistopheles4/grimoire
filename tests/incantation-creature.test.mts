// The creature under the voice page (brigade/voice/DESIGN.md), as the page's own script
// runs it: on the stand-in document of page-stand-in.mts, with a graphics card that only notes what it is
// given. The claim numbers are that spec's S9. incantation-page.test.mts has the page without a
// picture, and the real Chrome.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { voicePage } from '../brigade/voice/page.ts';
import { VOICE_ROOM } from '../brigade/voice/tools.ts';
import { openDocument, settle } from './page-stand-in.mts';

/** The folder of the pinned packages: the pages' QR code comes from there. */
const DEPS = (await loadBrigadeDeps()).dir;

const script = voicePage(VOICE_ROOM, DEPS).split('<script>')[1].split('</script>')[0];
const STATES = ['listening', 'hearing', 'thinking', 'working', 'speaking', 'muted'];
/** The softest text and the ground, as the page itself has them by day. */
const LIGHT = [[57, 69, 65], [251, 252, 251]];
const SILENCE = '0'.repeat(24);
/** A view where the creature shows `word`. Its sleeping picture, `muted`, comes with the voice muted, since a mic muted alone keeps it awake (GRIM-342). */
const on = (word: string, digits = SILENCE) => ({ state: 'on', mic: { stamp: 1, word: word === 'muted' ? 'listening' : word, digits, voice: word === 'muted' ? 'muted' : 'on' }, heard: '', said: ['Hi.'], missed: [], notices: [] });

/** The page with its picture. \`pictures\` holds what each one was drawn from: where the parts lie and how big they are, the colours and the rings. */
async function openPage(view: any, { isCalm = false, colours = LIGHT, card = 'ANGLE (a graphics card)', more = '' } = {}) {
  const pictures: any[] = [];
  const given: Record<string, any> = {};
  const gl = new Proxy({
    isContextLost: () => false, getUniformLocation: (_: unknown, name: string) => name, getProgramParameter: () => true, getParameter: () => card,
    uniform4fv: (name: string, values: any) => (given[name] = [...values]), uniform3fv: (name: string, values: any) => (given[name] = [...values]), uniform1f: (name: string, value: unknown) => (given[name] = value),
    drawArrays: () => pictures.push({ ...given }),
  }, { get: (card: any, name) => card[name] ?? (() => ({})) });
  const around = (window: any) => {
    const { document, Date } = window;
    const canvas = document.getElementById('creature');
    Object.assign(canvas, { getContext: () => gl, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 640 }) });
    const make = document.createElement;
    // For the two colours, which the page reads from a canvas of one point.
    document.createElement = (tag: string) => Object.assign(make(tag), tag === 'canvas' && { getContext: () => ({ fillRect() {}, getImageData(this: any) { return { data: [...colours[this.fillStyle], 255] }; } }) });
    const styleOf = window.getComputedStyle;
    window.getComputedStyle = (node: any) => ({ ...styleOf(node), color: 0, backgroundColor: 1 });
    const page = document.getElementById('page');
    const find = page.querySelector.bind(page);
    page.querySelector = (selector: string) => {
      const found = find(selector);
      return found && selector === '.home' ? Object.assign(found, { getBoundingClientRect: () => ({ left: 0, top: 42, width: 400, height: 230 }) }) : found;
    };
    window.devicePixelRatio = 1;
    window.matchMedia = (query: string|string[]) => ({ matches: isCalm && query.includes('reduced-motion'), addEventListener() {} });
    window.performance = { now: () => Date.now() };
    window.requestAnimationFrame = (act: any) => window.setTimeout(() => act(Date.now()), 16);
    window.cancelAnimationFrame = window.clearTimeout;
  };
  const server = { view };
  const tools = { voice_view: () => server.view, voice_next: () => new Promise(() => {}) };
  const opened = await openDocument({ script: script + more, roots: ['page', 'live', 'creature'], data: { 'page-key': 'b'.repeat(32), 'page-host': 'antigravity' }, tools, around });
  /** How many pictures come in that time. */
  const during = async (ms: number) => {
    const before = pictures.length;
    await opened.passed(ms);
    return pictures.length - before;
  };
  return { ...opened, gl, server, pictures, during, asked: () => opened.callsOf('voice_view').length };
}

/** How big all its parts are together. */
const bulk = ({ lumps }: any) => lumps.reduce((sum: number, value: number, i: number) => sum + (i % 4 > 1 ? value : 0), 0);

test('claim 2: each state has a picture of its own, which moves', async () => {
  const { server, pictures, passed } = await openPage(on('listening'));
  const colours = new Set();
  for (const word of STATES) {
    server.view = on(word);
    await passed(3000);
    const before = pictures.at(-1);
    await passed(500);
    assert.notDeepEqual(pictures.at(-1).lumps, before.lumps, word);
    colours.add(pictures.at(-1).pal.map((part: number) => part.toFixed(1)).join());
  }
  assert.equal(colours.size, STATES.length);
});

test('claim 3: the same state twice is never the same picture', async () => {
  for (const word of STATES) {
    const [one, other] = [await openPage(on(word)), await openPage(on(word))];
    for (const page of [one, other]) await page.passed(4000);
    assert.notDeepEqual(one.pictures.at(-1).lumps, other.pictures.at(-1).lumps, word);
  }
});

test('claim 12: the creature swells with what the person says and with what Claude says, and rings run out from a speaking one alone', async () => {
  for (const word of ['hearing', 'speaking']) {
    const { server, pictures, passed } = await openPage(on(word));
    await passed(3000);
    const quiet = pictures.at(-1);
    const louder = [];
    for (let digits = SILENCE, n = 0; n < 12; n++) {
      digits = `${digits.slice(1)}8`;
      server.view = on(word, digits);
      await passed(250);
      louder.push(bulk(pictures.at(-1)));
    }
    assert.ok(Math.max(...louder) > bulk(quiet) * 1.15, `${word}: ${bulk(quiet)} and then ${louder}`);
    const forces = ({ rings }: any) => rings.filter((force: number, i: number) => i % 4 === 3 && force > 0).length;
    assert.deepEqual([forces(quiet) > 0, forces(pictures.at(-1)) > 0], [false, word === 'speaking']);
  }
});

test('claim 4: with reduced motion a state is one still picture, and the next state another', async () => {
  const still = [];
  const { server, pictures, during } = await openPage(on('listening'), { isCalm: true });
  for (const word of STATES) {
    server.view = on(word, '012345670123456701234567');
    await during(1000);
    const before = pictures.length;
    for (const digits of ['123456701234567012345678', '234567012345670123456788']) {
      server.view = on(word, digits);
      await during(2500);
    }
    assert.equal(pictures.length, before, word);
    still.push(JSON.stringify(pictures.at(-1).lumps));
  }
  assert.equal(new Set(still).size, STATES.length);
});

test('claim 8: the creature is fainter under text where the app\'s own colours leave the text less contrast', async () => {
  const under = async (colours: number[][]) => {
    const { pictures, passed } = await openPage(on('listening'), { colours });
    await passed(500);
    return pictures.at(-1).outside;
  };
  assert.ok(await under(LIGHT) > 0.37);
  const [day, night, hardly] = [await under([[81, 81, 81], [255, 255, 255]]), await under([[177, 177, 177], [30, 30, 30]]), await under([[118, 118, 118], [255, 255, 255]])];
  assert.ok(day > 0.25 && day < 0.33 && night > 0.15 && night < 0.23 && hardly < 0.06, `${[day, night, hardly]}`);
});

test('claim 5: where the processor would draw it there is no picture and no empty place', async () => {
  const { pictures, passed, page } = await openPage(on('listening'), { card: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' });
  await passed(2000);
  assert.deepEqual([pictures.length, page.getElementById('creature').hidden, page.getElementById('page').querySelector('.home')], [0, true, null]);
});

test('claim 6: a hidden page draws nothing, one with its voice muted draws less, and with voice off it falls asleep', async () => {
  const { server, during, turnTo } = await openPage(on('listening'));
  const usual = await during(2000);
  assert.ok(usual > 100, `${usual} pictures in two seconds`);
  await turnTo(true);
  assert.equal(await during(5000), 0);
  await turnTo(false);
  assert.ok(await during(1000) > 50);
  server.view = on('muted');
  await during(3000);
  const muted = await during(2000);
  assert.ok(muted > 10 && muted <= 32, `${muted} pictures in two seconds`);
  server.view = { state: 'over', why: 'button' };
  await during(8000);
  assert.equal(await during(20_000), 0);
  server.view = on('listening');
  await turnTo(false);
  await settle();
  assert.ok(await during(1000) > 50, 'it wakes when voice starts again');
});

test('claim 13: while the creature moves the page asks for each digit, and with a still one every half second', async () => {
  for (const [isCalm, least, most] of [[false, 18, 21], [true, 9, 11]] satisfies [boolean, number, number][]) {
    const { asked, passed } = await openPage(on('listening'), { isCalm });
    await passed(1000);
    const before = asked();
    await passed(5000);
    const looks = asked() - before;
    assert.ok(looks >= least && looks <= most, `${looks} looks in five seconds`);
  }
});

// Holds incantation C146.
test('GRIM-805: a creature made for the window draws at each beat, also in a hidden page, and gives its parts and colours once the card is gone', async () => {
  const { page, gl, passed } = await openPage(on('listening'), { more: '\nwindow.make = createCreature;' });
  const lost = new Map<string, any>();
  const canvas = Object.assign(page.createElement('canvas'), { getContext: () => gl, addEventListener: (name: string, act: any) => lost.set(name, act), getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 270 }) });
  const drawn: any[] = [];
  const creature = page.window.make(canvas, { drawn: (plain: unknown) => drawn.push(plain) });
  const home = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 198 }) };
  creature.set({ state: 'speaking', digits: SILENCE, home, isAwake: true, isShown: true });
  page.hidden = true;
  await passed(500);
  drawn.length = 0;
  await passed(500);
  assert.equal(drawn.length, 0, 'no picture but at a beat');
  creature.beat();
  assert.deepEqual(drawn, [undefined], 'the card has drawn it');
  lost.get('webglcontextlost')({ preventDefault() {} });
  assert.equal(canvas.hidden, false);
  await passed(50);
  creature.beat();
  assert.equal(drawn.length, 2);
  const { parts, colours }: any = drawn.at(-1);
  assert.ok(parts.length > 4 && parts.every(({ x, y, rx, ry }: any) => [x, y, rx, ry].every(Number.isFinite)));
  assert.equal(colours.length, 4);
});
