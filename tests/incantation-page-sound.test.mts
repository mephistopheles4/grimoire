// The PC's Incantation page when the browser's sound output fails under it (GRIM-663): the page as it is served, in a
// made-up browser, so the failure comes on every system and needs no sound hardware. The phone's page has the same
// repair, and its tests are in incantation-page.test.mts (GRIM-327).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { browserScript } from '../brigade/panel/assemble.ts';
import { browserVoicePage } from '../brigade/voice/page.ts';
import { openDocument, settle } from './page-stand-in.mts';

/** What a stopped sound does when it is asked to run. */
type Resume = 'runs' | 'rejects' | 'hangs';

const ON = { state: 'on', micFrom: 'pc', mic: { stamp: 1, word: 'listening', digits: '012345670123456701234567', voice: 'on' }, heard: '', said: [], missed: [], notices: [] };
const LOST = /The page's sound stopped, so the PC's mic is used\. Use this page's mic/;
const PRESS = "Use this page's mic";
const SCRIPT = browserVoicePage((await loadBrigadeDeps()).dir).html.split('<script>')[1].split('</script>')[0];

/** The PC's page in a browser, signed in, with voice on: it asks for the mic by itself. */
async function openWithSound(resumes: Resume, platform = 'Win32', given: { key?: string; isElsewhere?: boolean; view?: object } = {}) {
  const browser = {
    resumes,
    resumed: 0,
    contexts: [] as FakeContext[],
    worklets: [] as FakeWorklet[],
    sockets: [] as FakeSocket[],
    mics: [] as { isOpen: boolean; asked: unknown }[],
    /** What the browser says of the mic before it is asked. */
    permission: 'prompt' as 'prompt' | 'granted',
    /** It says so with this. */
    said: undefined as Promise<void> | undefined,
    /** The browser's answer to an ask for the mic comes with this. */
    answer: undefined as Promise<void> | undefined,
  };
  class FakeContext {
    state = 'suspended';
    /** Its own answer to a resume, where it differs from the browser's. */
    resumes: Resume | undefined;
    destination = {};
    audioWorklet = { addModule: async () => {} };
    onerror: (() => void) | null = null;
    onstatechange: (() => void) | null = null;
    constructor() {
      browser.contexts.push(this);
    }
    async resume() {
      browser.resumed++;
      const how = this.resumes ?? browser.resumes;
      if (how === 'rejects') throw new Error('the device is gone');
      if (how === 'hangs') await new Promise(() => {});
      this.state = 'running';
      this.onstatechange?.();
    }
    /** As Chrome does when the audio device fails under it. */
    async fail() {
      this.state = 'suspended';
      this.onerror?.();
      this.onstatechange?.();
      await rest();
    }
    createGain() {
      return { gain: { value: 1 }, connect: (next: unknown) => next };
    }
    createMediaStreamSource() {
      return { connect: (next: unknown) => next };
    }
    async close() {
      this.state = 'closed';
    }
  }
  class FakeWorklet {
    port: { onmessage?: (event: { data: ArrayBuffer }) => void } = {};
    samples: number | undefined;
    constructor(_context: unknown, _name: string, options?: { processorOptions: { samples: number } }) {
      // The computer's page sends all that its mic posts, so it must not ask for words (GRIM-805).
      assert.ok(!('tells' in (options?.processorOptions ?? {})));
      this.samples = options?.processorOptions.samples;
      browser.worklets.push(this);
    }
    connect(next: unknown) {
      return next;
    }
  }
  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    sent: unknown[] = [];
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor() {
      browser.sockets.push(this);
      setImmediate(() => this.onopen?.());
    }
    send(data: unknown) {
      this.sent.push(data);
    }
    close() {
      this.readyState = 3;
    }
  }
  const getUserMedia = async ({ audio }: { audio: { echoCancellation: unknown } }) => {
    // Chrome on CI's macOS gives no mic any more once a page asked it for 'all' (GRIM-664).
    if (platform === 'MacIntel' && browser.mics.some(mic => mic.asked === 'all')) await new Promise(() => {});
    const mic = { isOpen: true, asked: audio.echoCancellation };
    browser.mics.push(mic);
    await browser.answer;
    return { getTracks: () => [{ stop: () => (mic.isOpen = false), getSettings: () => ({ echoCancellation: mic.asked }) }] };
  };
  let isVoiceOn = true;
  const waiting: ((given: unknown) => void)[] = [];
  const answers: Record<string, () => unknown> = {
    voice_view: () => ({ data: { ...ON, state: isVoiceOn ? 'on' : 'off', ...given.view } }),
    voice_setup: () => ({ data: { set: true, runtime: true } }),
    voice_next: () => new Promise(done => waiting.push(done)),
    voice_sound: () => ({ data: { ticket: 't'.repeat(43) } }),
  };
  const kept = new Map<string, string>();
  /** What the page asked of its server. */
  const asked: { path: string; body: any }[] = [];
  const around = (window: object) => Object.assign(window, {
    sessionStorage: { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => kept.set(name, value), clear: () => kept.clear() },
    localStorage: { getItem: () => given.key ?? null, setItem() {}, removeItem() {} },
    location: { hash: given.key === undefined ? '#the-code' : '', host: '127.0.0.1:20000' },
    history: { replaceState() {} },
    AbortSignal: { timeout: () => undefined },
    navigator: { platform, mediaDevices: { getUserMedia }, permissions: { query: async () => (await browser.said, { state: browser.permission }) } },
    console: { warn() {} },
    ArrayBuffer,
    AudioContext: FakeContext,
    AudioWorkletNode: FakeWorklet,
    WebSocket: FakeSocket,
    fetch: async (path: string, { body }: { body: string }) => {
      const sent = JSON.parse(body);
      asked.push({ path, body: sent });
      const answer = path !== '/sign-in' ? await (answers[sent.tool] ?? (() => ({ data: {} })))() : given.isElsewhere && !sent.take ? { elsewhere: true } : { token: 'the-token', lead: '' };
      return { status: 200, ok: true, json: async () => structuredClone(answer) };
    },
  });
  const page = await openDocument({ script: SCRIPT, roots: ['page', 'live', 'creature'], data: { 'page-key': '' }, tools: {}, around: around as unknown as () => void });
  await rest();
  /** Whether a frame from the newest mic goes up the newest socket. */
  const frameGoesUp = () => {
    const socket = browser.sockets.at(-1)!;
    const before = socket.sent.length;
    browser.worklets.at(-1)!.port.onmessage?.({ data: new ArrayBuffer(640) });
    return socket.readyState === 1 && socket.sent.length === before + 1;
  };
  /** The service tells the page that voice is on or off. */
  const voiceIs = async (isOn: boolean) => {
    isVoiceOn = isOn;
    waiting.shift()!({ data: { isOn } });
    await rest();
  };
  return { ...page, browser, asked, frameGoesUp, voiceIs };
}

/** All that is under way and waits for no clock is done: the page's clock moves only in `passed`. */
async function rest() {
  for (let i = 0; i < 8; i++) await settle();
}

async function holding(platform?: string) {
  const page = await openWithSound('runs', platform);
  assert.ok(page.frameGoesUp(), 'the page holds the mic');
  assert.doesNotMatch(page.seen(), LOST);
  return page;
}

/** The page let everything go and says why, and takes no mic while voice stays on. */
async function assertGivenUp({ browser, seen, passed }: Awaited<ReturnType<typeof openWithSound>>) {
  assert.match(seen(), LOST);
  assert.ok(browser.mics.every(mic => !mic.isOpen), 'every mic is let go');
  assert.ok(browser.sockets.every(socket => socket.readyState === 3), "and every socket, so the listener takes the PC's mic");
  const asked = browser.mics.length;
  await passed(60_000);
  assert.equal(browser.mics.length, asked, 'no new take in this voice');
  assert.match(seen(), LOST);
}

const KEY = 'k'.repeat(43);
const toolsOf = (asked: { body: any }[]) => asked.map(({ body }) => body.tool);

test('incantation C170: a page signed in by its key takes no mic and starts nothing by itself, and an unmute in its first half second does nothing', async () => {
  const { asked, browser, press, passed } = await openWithSound('runs', 'Win32', { key: KEY, view: { byKey: true, mic: { ...ON.mic, word: 'muted' } } });
  assert.deepEqual(asked[0], { path: '/sign-in', body: { key: KEY, take: false } });
  await press('Unmute the mic');
  assert.ok(!toolsOf(asked).includes('voice_mute'), 'a press that a website set up');
  await passed(500);
  await press('Unmute the mic');
  assert.ok(toolsOf(asked).includes('voice_mute'));
  assert.ok(!toolsOf(asked).includes('voice_start'));
  assert.equal(browser.mics.length, 0);
  // With voice off too.
  const off = await openWithSound('runs', 'Win32', { key: KEY, view: { byKey: true, state: 'ready', mic: undefined, chats: [] } });
  await off.passed(2000);
  assert.ok(toolsOf(off.asked).includes('voice_view'));
  assert.ok(!toolsOf(off.asked).includes('voice_start'));
  assert.equal(off.browser.mics.length, 0);
});

test('incantation C170: Use it here counts from half a second after the window came up', async () => {
  const { asked, press, passed } = await openWithSound('runs', 'Win32', { key: KEY, isElsewhere: true, view: { byKey: true } });
  const takes = () => asked.filter(({ body }) => body.take === true).length;
  await press('Use it here');
  assert.equal(takes(), 0);
  await passed(500);
  await press('Use it here');
  assert.equal(takes(), 1);
});

test('incantation C171: Sign out sends the key, and the browser forgets it only once the service has ended it', async () => {
  for (const [status, isDone] of [[204, true], [401, true], [500, false], [undefined, false]] as [number | undefined, boolean][]) {
    const kept = new Map([['key', KEY]]);
    const sent: { path: string; body: any }[] = [];
    const around = (window: object) => Object.assign(window, {
      sessionStorage: { getItem: () => null, setItem() {}, clear() {} },
      localStorage: { getItem: (name: string) => kept.get(name) ?? null, removeItem: (name: string) => kept.delete(name) },
      location: { hash: '' },
      history: { replaceState() {} },
      fetch: async (path: string, { body }: { body: string }) => {
        sent.push({ path, body: JSON.parse(body) });
        if (status === undefined) throw new TypeError('no answer');
        return { status, ok: status === 204 };
      },
    });
    const { page } = await openDocument({ script: `${browserScript()}\nwindow.host = connectHost({ keepsSignIn: true });`, roots: ['page'], data: {}, tools: {}, around: around as unknown as () => void });
    assert.equal(await page.window.host.leave(), isDone, `${status}`);
    assert.deepEqual(sent, [{ path: '/sign-out', body: { key: KEY } }], 'also with no token');
    assert.equal(kept.has('key'), !isDone);
  }
});

// Holds incantation C120.
test('GRIM-663 C1: a sound the device paused is resumed, with no new mic and no new socket', async () => {
  const { browser, frameGoesUp, seen } = await holding();
  const before = browser.resumed;
  await browser.contexts[0].fail();
  assert.equal(browser.contexts[0].state, 'running');
  assert.equal(browser.resumed, before + 1);
  assert.deepEqual([browser.contexts.length, browser.mics.length, browser.sockets.length], [1, 1, 1]);
  assert.ok(frameGoesUp());
  assert.doesNotMatch(seen(), LOST);
});

for (const how of ['rejects', 'hangs'] as const) {
  test(`GRIM-663 C2: a sound whose resume ${how} is made again with the mic, and frames go on up the same socket`, async () => {
    const { browser, frameGoesUp, seen, passed } = await holding();
    browser.contexts[0].resumes = how;
    await browser.contexts[0].fail();
    await passed(1000);
    await rest();
    assert.deepEqual(browser.contexts.map(one => one.state), ['closed', 'running']);
    assert.deepEqual(browser.mics.map(mic => mic.isOpen), [false, true]);
    assert.deepEqual(browser.worklets.map(one => one.samples), [320, 320]);
    assert.equal(browser.sockets.length, 1);
    assert.ok(frameGoesUp());
    assert.doesNotMatch(seen(), LOST);
  });
}

for (const how of ['rejects', 'hangs'] as const) {
  // Holds incantation C120.
  test(`GRIM-663 C3: a sound that does not run again (its resume ${how}) lets the mic go, says so, and is taken again only at the press`, async () => {
    const page = await holding();
    const { browser, press, passed, seen, frameGoesUp } = page;
    browser.resumes = how;
    await browser.contexts[0].fail();
    await passed(1000);
    await rest();
    await passed(10_000);
    await rest();
    await assertGivenUp(page);
    browser.resumes = 'runs';
    await press(PRESS);
    await passed(1000);
    await rest();
    assert.ok(frameGoesUp(), 'the page holds the mic again');
    assert.doesNotMatch(seen(), LOST);
  });
}

// Holds incantation C120.
test('GRIM-663 C3: a new voice takes the mic again with no press', async () => {
  const page = await holding();
  const { browser, voiceIs, passed } = page;
  await voiceIs(true);
  browser.resumes = 'rejects';
  await browser.contexts[0].fail();
  await assertGivenUp(page);
  browser.resumes = 'runs';
  await voiceIs(false);
  await voiceIs(true);
  await passed(1000);
  await rest();
  assert.ok(page.frameGoesUp());
});

test('GRIM-663 C3: a sound that stops again and again is resumed five times in 10 seconds, then made again once, then let go', async () => {
  const page = await holding();
  const { browser, frameGoesUp, passed } = page;
  for (let i = 0; i < 5; i++) await browser.contexts[0].fail();
  // Later pauses are counted afresh.
  await passed(10_000);
  for (let i = 0; i < 5; i++) await browser.contexts[0].fail();
  assert.equal(browser.contexts.length, 1, 'resumed each time');
  await browser.contexts[0].fail();
  assert.equal(browser.contexts.length, 2, 'made again');
  assert.ok(frameGoesUp());
  await browser.contexts[1].fail();
  await assertGivenUp(page);
  assert.equal(browser.contexts.length, 2);
});

for (const when of ['before', 'after'] as const) {
  // Holds incantation C120.
  test(`GRIM-663 C3: voice that ends during a repair leaves nothing behind: the next voice takes the mic, and one that opens ${when} the limit is stopped`, async () => {
    const { browser, voiceIs, passed, seen, frameGoesUp } = await holding();
    await voiceIs(true);
    let allow = () => {};
    browser.answer = new Promise<void>(done => (allow = done));
    browser.contexts[0].resumes = 'rejects';
    await browser.contexts[0].fail();
    await voiceIs(false);
    browser.answer = undefined;
    await voiceIs(true);
    await passed(when === 'before' ? 1000 : 10_000);
    allow();
    await rest();
    assert.deepEqual(browser.mics.map(mic => mic.isOpen), [false, false, true]);
    assert.ok(frameGoesUp());
    assert.doesNotMatch(seen(), LOST);
  });
}

for (const who of ['the browser', 'the listener'] as const) {
  test(`GRIM-663 C3: when the mic does not open again and ${who} ends the wait, the page says so, and a mic that opens late is stopped`, async () => {
    const page = await holding();
    const { browser, passed } = page;
    let allow = () => {};
    browser.answer = new Promise<void>(done => (allow = done));
    browser.resumes = 'rejects';
    await browser.contexts[0].fail();
    assert.equal(browser.mics.length, 2, 'the browser is asked for the mic again');
    await passed(who === 'the listener' ? 4000 : 10_000);
    if (who === 'the listener') browser.sockets[0].onmessage?.({ data: JSON.stringify({ letGo: true }) });
    await rest();
    assert.match(page.seen(), LOST);
    allow();
    await rest();
    await assertGivenUp(page);
  });
}

for (const how of ['rejects', 'hangs'] as const) {
  test(`GRIM-663 C4: a take whose sound never starts (its resume ${how}) lets the mic go and says so`, async () => {
    const page = await openWithSound(how);
    await page.passed(10_000);
    await rest();
    await assertGivenUp(page);
    assert.equal(page.browser.sockets.length, 0, 'the listener keeps its own mic');
  });
}

for (const isRepaired of [false, true]) {
  test(`GRIM-663 C3: a page whose sound says it runs but gives no frame${isRepaired ? ' after a repair' : ''} is let go by the listener, says so, and does not try again`, async () => {
    const page = isRepaired ? await holding() : await openWithSound('runs');
    const { browser, passed } = page;
    if (isRepaired) {
      browser.contexts[0].resumes = 'hangs';
      await browser.contexts[0].fail();
    }
    // The listener counts its 5 seconds from the last frame, so a repair is among them.
    await passed(5000);
    await rest();
    assert.equal(browser.sockets.length, 1);
    browser.sockets[0].onmessage?.({ data: JSON.stringify({ letGo: true }) });
    await rest();
    await assertGivenUp(page);
  });
}

test('GRIM-663 C3: a page let go just as its sound stopped, as at a wake from sleep, takes the mic again by itself', async () => {
  const { browser, passed, frameGoesUp, seen } = await holding();
  browser.contexts[0].resumes = 'hangs';
  await browser.contexts[0].fail();
  browser.sockets[0].onmessage?.({ data: JSON.stringify({ letGo: true }) });
  await rest();
  await passed(1000);
  await rest();
  assert.equal(browser.sockets.length, 2);
  assert.ok(frameGoesUp());
  assert.doesNotMatch(seen(), LOST);
});

test('GRIM-663 C3: a sound that stops as the computer goes to sleep is no lost sound after the wake: the page takes the mic again by itself', async () => {
  const { browser, passed, frameGoesUp, seen } = await holding();
  browser.contexts[0].resumes = 'hangs';
  await browser.contexts[0].fail();
  await passed(3_600_000);
  browser.sockets[0].onmessage?.({ data: JSON.stringify({ letGo: true }) });
  await rest();
  await passed(1000);
  await rest();
  assert.equal(browser.sockets.length, 2);
  assert.ok(frameGoesUp());
  assert.doesNotMatch(seen(), LOST);
});

test('GRIM-663 C4: voice that ends before the browser says whether the mic is allowed asks for no mic', async () => {
  const { browser, voiceIs } = await holding();
  await voiceIs(false);
  let say = () => {};
  browser.said = new Promise(done => (say = done));
  await voiceIs(true);
  await voiceIs(false);
  say();
  await rest();
  assert.equal(browser.mics.length, 1);
});

test('GRIM-663 C4: voice that ends while a take waits for its sound closes the mic at once, and the next voice takes it with no press', async () => {
  const { browser, voiceIs, passed, frameGoesUp, seen } = await openWithSound('hangs');
  await voiceIs(true);
  assert.deepEqual(browser.mics.map(mic => mic.isOpen), [true]);
  await voiceIs(false);
  assert.deepEqual(browser.mics.map(mic => mic.isOpen), [false]);
  browser.resumes = 'runs';
  await voiceIs(true);
  await passed(10_000);
  await rest();
  assert.deepEqual(browser.mics.map(mic => mic.isOpen), [false, true]);
  assert.ok(frameGoesUp());
  assert.doesNotMatch(seen(), LOST);
});

test('GRIM-664: a browser that gave the mic before and then never answers is waited for 10 seconds, and the page says so', async () => {
  const { browser, passed, press, seen, frameGoesUp } = await holding();
  const lets = () => browser.sockets.at(-1)!.onmessage?.({ data: JSON.stringify({ letGo: true }) });
  browser.permission = 'granted';
  browser.answer = new Promise(() => {});
  lets();
  await rest();
  await passed(11_000);
  await rest();
  assert.equal(browser.mics.length, 2);
  assert.match(seen(), /This browser can't use the mic, so the PC's mic is used\. Use this page's mic/);
  browser.answer = undefined;
  await press(PRESS);
  await passed(1000);
  await rest();
  assert.ok(frameGoesUp());
});

for (const [platform, asked] of [['MacIntel', true], ['Win32', 'all']] as const) {
  test(`GRIM-664: on ${platform} the page takes the mic back after the listener let it go, and asks for the canceller that works there`, async () => {
    const { browser, passed, frameGoesUp, seen } = await holding(platform);
    await passed(5000);
    browser.sockets[0].onmessage?.({ data: JSON.stringify({ letGo: true }) });
    await rest();
    await passed(1000);
    await rest();
    assert.deepEqual(browser.mics, [{ isOpen: false, asked }, { isOpen: true, asked }]);
    assert.ok(frameGoesUp());
    assert.doesNotMatch(seen(), LOST);
  });
}
