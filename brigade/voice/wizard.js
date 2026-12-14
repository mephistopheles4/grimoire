// The setup wizard of the voice page (incantation C57), as setup-design.md, revision 4, has it:
// Welcome, Hearing, Download, Mic, Voice and Done, and on a later visit the summary. Its one tool is
// `voice_setup`. Nothing downloads before the press of Install, which is the person's yes (incantation C57). No screen
// names a host, words anything as a limit for a time, or speaks of other voice languages.
function createSetupWizard(given) {
  'use strict';
  const { h, call, render, typed = '/incantation', startButton } = given;
  // The meter draws on the browser's frames. In an app, whose host carries each ask, asks are at least `gap` ms apart.
  const { nextFrame = cb => requestAnimationFrame(cb), dropFrame = id => cancelAnimationFrame(id), gap = 0 } = given;

  const SECOND = 1000;
  // The meter: each ask is answered as soon as the capture measures a newer digit (one per 30 ms frame). The steps
  // rise at once and fall this many digits a second, and the word holds the loudest of the last half second.
  const FALL_PER_S = 14;
  const HELD_DIGITS = 17;
  const MODELS = [
    { id: 'cohere', name: 'Cohere Transcribe 2.0 nano', facts: ['14 languages', '546 MB', 'Apache-2.0'], text: 'Hears every language it knows, with no choice from you, and tells which one you spoke each turn. Its English is as good as Parakeet’s.' },
    { id: 'parakeet', name: 'Parakeet', facts: ['English only', '662 MB'], text: 'Choose it if you only ever speak English to Wisp.' },
  ];
  const modelName = id => MODELS.find(m => m.id === id)?.name ?? id;
  const PART_NAMES = { addon: 'Mic and speaker addon', detector: 'Speech detector', python: 'Python for the voice', turn: 'Turn detector', phonon: 'Voice: Phonon English' };
  const partName = (part, hearing) => (part === 'hearing' ? `Hearing: ${modelName(hearing)}` : PART_NAMES[part] ?? part);
  const STEPS = ['Hearing', 'Download', 'Mic', 'Voice'];
  // The voices the Voice step shows before Show all, as the design draws it. Infinity shows every voice at once.
  const FIRST_VOICES = 6;

  let st; // the newest `state`
  let step; // where the wizard is, or undefined when it is not shown
  let isLater = false; // opened on the summary, after a setup that was done
  let hearing = 'cohere';
  let plan; // the plan for `hearing`
  let prog; // the install's progress
  let mics; // the mic list
  let mic; // the chosen mic's index
  let digits = '0'.repeat(24);
  let seq = 0; // how many digits the capture had measured at the last answer
  let isLive = false; // the capture has measured a digit: the mic is open
  let shown = 0; // the level drawn, 0 to 8, which falls slowly
  let drawn; // what the meter last drew, so a frame redraws only on a change
  let levelRun; // the asks under way, or undefined
  let framed; // the meter's animation frame
  let lastAt;
  let heard; // the line said in the mic test: kept on this page alone, until the next one
  let voices;
  let allVoices = false; // Show all opens the voices past the first few (setup-design.md, step 5)
  let voice = 'everly';
  let playing;
  let loading; // the voice whose Play was pressed, until its sound starts (GRIM-388)
  let playTimer;
  let stopping = false; // Stop was pressed: a Play that answers after it plays nothing here
  const busy = new Set();
  let note; // a refusal, where it happened: { place, text, next }
  let progTimer;

  const minutes = n => (n <= 1 ? 'about 1 minute' : `about ${n} minutes`);
  const mb = n => `${Number(n).toLocaleString('en')} MB`;

  async function ask(place, inputs) {
    busy.add(place);
    if (note?.place === place) note = undefined;
    render();
    const got = await call('voice_setup', inputs);
    busy.delete(place);
    if (got?.refused !== undefined) {
      const [text, next] = String(got.refused).split('\nNEXT: ');
      note = { place, text: text.replace(/^Refused: /, ''), next };
    } else if (!got?.data) note = { place, text: 'Setup did not answer.', next: 'Try again.' };
    render();
    return got?.data;
  }

  const noteAt = place => note?.place === place && h('div', { key: `note ${place}`, class: 'notice warn refusal', role: 'alert' },
    h('div', { class: 'grow' }, h('p', { class: 'strong' }, note.text), note.next && h('p', { class: 'next' }, note.next)));

  // --- what drives it ---

  /** Asks whether setup is done; opens the wizard when it is not. Answers whether it is shown. */
  async function check() {
    const got = await call('voice_setup', { act: 'state' });
    if (typeof got?.data?.set !== 'boolean') return isShown();
    st = got.data;
    // A first setup starts on Cohere (decision 8 of setup-design.md); a done one on the model it keeps.
    if (st.set && st.hearing) hearing = st.hearing;
    if (st.voice) voice = st.voice;
    if (step === undefined && (!st.set || !st.runtime)) {
      isLater = false;
      go(st.set ? 'download' : 'welcome');
    }
    if (st.installing) followInstall();
    render();
    return isShown();
  }

  /** The summary of a later visit. */
  async function openSummary() {
    await check();
    isLater = Boolean(st?.set && st?.runtime);
    go(isLater ? 'done' : 'welcome');
    // A Change goes to one step: what is on disk and the mics are known, so Play, Say a line and Finish work there.
    if (isLater) await Promise.all([loadPlan(), loadMics()]);
  }

  /** One step of a later visit, from Wisp settings (incantation C63): its Back goes to the summary. */
  async function openAt(to) {
    // The answers can take seconds, so the page says at once that the step is coming.
    go('opening');
    await check();
    if (step !== 'opening') return;
    if (!st?.set) return go('welcome');
    isLater = Boolean(st.runtime);
    await Promise.all([loadPlan(), loadMics()]);
    if (step === 'opening') go(to);
  }

  /** What the summary says is kept, one row each, with the step that changes it. */
  const summary = () => [
    { title: 'Hears', value: st?.hearing === 'parakeet' ? 'English, with Parakeet' : `Every language of ${modelName('cohere')}`, to: 'hearing' },
    { title: 'Voice', value: (voices?.voices ?? []).find(v => v.id === st?.voice)?.name ?? (st?.voice === 'everly' ? 'Everly' : st?.voice ?? ''), to: 'voice' },
    { title: 'Mic', value: st?.mic ?? 'Not found now', to: 'mic' },
  ];

  function go(to) {
    step = to;
    note = undefined;
    playing = undefined;
    if (to === 'download') void loadPlan();
    if (to === 'mic') void loadMics();
    if (to === 'voice' && !voices) void loadVoices();
    if (to !== 'mic') stopLevel();
    render();
  }

  async function loadPlan() {
    plan = undefined;
    plan = await ask('plan', { act: 'plan', hearing });
    if (!prog?.running) prog = (await call('voice_setup', { act: 'progress' }))?.data;
    render();
  }

  async function install() {
    const data = await ask('install', { act: 'install', hearing });
    if (data?.started) {
      prog = { running: true, hearing, done: {} };
      followInstall();
    }
  }

  function followInstall() {
    clearTimeout(progTimer);
    progTimer = setTimeout(async () => {
      const got = await call('voice_setup', { act: 'progress' });
      if (got?.data) prog = got.data;
      if (prog?.running) followInstall();
      else if (prog?.ended && prog.ok) {
        st = { ...st, runtime: true };
        // The install brought every voice: the list learns which are here, and the choice stays.
        if (voices) voices = { ...voices, voices: (await call('voice_setup', { act: 'voices' }))?.data?.voices ?? voices.voices };
      }
      render();
    }, SECOND);
  }

  async function loadMics() {
    mics = await ask('mics', { act: 'devices' });
    if (mics && (mic === undefined || mic >= mics.mics.length)) mic = mics.kept ?? 0;
    startLevel();
  }

  /** Follows the chosen mic's level: one ask after another, each answered when a newer digit is measured. */
  function startLevel() {
    if (levelRun || step !== 'mic' || !mics || mic === undefined || document.hidden) return;
    const run = (levelRun = { mic, stamp: mics.stamp });
    void (async () => {
      while (levelRun === run) {
        const got = await call('voice_setup', { act: 'level', mic: String(run.mic), stamp: run.stamp, after: String(seq) });
        if (levelRun !== run) return;
        if (got?.refused !== undefined) {
          const [text, next] = String(got.refused).split('\nNEXT: ');
          note = { place: 'level', text: text.replace(/^Refused: /, ''), next };
          levelRun = undefined;
          render();
          return;
        }
        const data = got?.data;
        if (data?.digits) {
          digits = data.digits;
          seq = Number(data.seq) || 0;
          if (data.live && !isLive) {
            isLive = true;
            render();
          }
          if (framed === undefined) framed = nextFrame(meter);
        }
        // Never a tight loop: an answer with no count is a service that does not wait for the next digit, and no answer
        // is a service that is not there, so both wait before the next ask.
        const pause = !got ? SECOND : data?.seq === undefined ? 100 : gap;
        await new Promise(done => setTimeout(done, pause));
      }
    })();
  }
  /** One animation frame of the meter: the steps rise at once and fall slowly, and the page redraws only on a change. */
  function meter(at) {
    framed = undefined;
    if (!levelRun) return;
    const dt = lastAt === undefined ? 0 : Math.min(at - lastAt, 100) / 1000;
    lastAt = at;
    const target = isLive ? Number(digits.at(-1)) || 0 : 0;
    shown = target >= shown ? target : Math.max(target, shown - FALL_PER_S * dt);
    const now = `${lit()} ${held()}`;
    if (now !== drawn) {
      drawn = now;
      render();
    }
    framed = nextFrame(meter);
  }
  const lit = () => Math.round((shown / 8) * 24);
  const held = () => Math.max(...digits.slice(-HELD_DIGITS).split('').map(Number));
  function stopLevel() {
    levelRun = undefined;
    if (framed !== undefined) dropFrame(framed);
    framed = undefined;
    lastAt = undefined;
    digits = '0'.repeat(24);
    seq = 0;
    isLive = false;
    shown = 0;
    drawn = undefined;
  }

  async function sayLine() {
    stopLevel();
    heard = undefined;
    const data = await ask('hear', { act: 'hear', mic: String(mic), stamp: mics.stamp, hearing });
    if (data) heard = data;
    startLevel();
  }

  async function loadVoices() {
    voices = await ask('voices', { act: 'voices' });
    if (voices?.kept) voice = voices.kept;
    render();
  }

  // One Play at a time (GRIM-388). Its button loads from the press until the sound starts, which covers a voice's
  // one file, the model's warm-up and the line's synthesis, then plays for as long as the line lasts. Play on a
  // voice not on this computer brings its file first, so it is here once it sounded.
  async function play(id) {
    if (loading || playing) return;
    loading = id;
    stopping = false;
    render();
    const got = await ask(`play ${id}`, { act: 'play', voice: id });
    loading = undefined;
    const v = voices?.voices?.find(x => x.id === id);
    if ((got?.sounding || got?.played) && v) v.here = true;
    if (got?.sounding && !stopping) {
      playing = id;
      clearTimeout(playTimer);
      playTimer = setTimeout(() => { playing = undefined; render(); }, Math.max(0, Number(got.ms) || 0));
    }
    render();
  }

  /** Keeps the choice. It takes a few seconds, so Finish reads Finishing and stays off until Done shows. */
  async function finish() {
    if (busy.has('finish')) return;
    const data = await ask('finish', { act: 'choose', mic: String(mic), stamp: mics.stamp, voice, hearing });
    if (!data?.chosen) return;
    busy.add('finish');
    render();
    const got = await call('voice_setup', { act: 'state' });
    busy.delete('finish');
    if (got?.data) st = got.data;
    isLater = false;
    go('done');
  }

  function close() {
    step = undefined;
    stopLevel();
    render();
  }

  // --- what each part of the download shows ---

  /** Whether a part is on this computer, by the plan and the install since. */
  const isHere = part => prog?.done?.[part] === 'ok' || (plan?.parts ?? []).some(p => p.part === part && p.state === 'present');
  const missing = () => (plan?.parts ?? []).filter(p => p.state === 'missing')
    .sort((a, b) => (plan.order ?? []).indexOf(a.part) - (plan.order ?? []).indexOf(b.part));
  const isInstalling = () => prog?.running === true;
  const hasFailed = () => prog?.ended === true && !prog.ok;
  const isDownloaded = () => plan?.ok === true && missing().every(p => isHere(p.part));
  const doneMb = () => missing().reduce((n, p) => n + (isHere(p.part) ? p.mb : 0), 0);
  /** How far the download has to go before Play works: the parts up to Phonon, in the order they download. */
  function untilVoice() {
    const all = missing();
    const upTo = all.slice(0, all.findIndex(p => p.part === 'phonon') + 1);
    const line = 'The voices play once Phonon is on this computer';
    if (!isInstalling() || !upTo.length) return `${line}.`;
    const done = upTo.reduce((n, p) => n + (isHere(p.part) ? p.mb : 0), 0);
    return `${line}: ${done} of ${mb(upTo.reduce((n, p) => n + p.mb, 0))}.`;
  }

  // --- drawing ---

  const button = (label, act, { off = false, look = 'button', key = label, ...props } = {}) =>
    h('button', { key, type: 'button', class: look, ...props, 'aria-disabled': off ? 'true' : undefined, onclick: ({ detail }) => { if (!off && !(detail > 1)) act(); } }, label);
  const next = (label, act, off = false) => button(label, act, { look: 'button main', off, key: `next ${label}` });
  const back = to => button('Back', () => go(to), { look: 'text-button', key: 'back' });
  /** Back to a later visit's summary: a step left there changes nothing, so the kept model and its plan come back. */
  function toSummary() {
    const isOther = Boolean(st?.hearing) && hearing !== st.hearing;
    if (isOther) hearing = st.hearing;
    if (isOther || !plan) void loadPlan();
    go('done');
  }
  const backToSummary = () => button('Back', toSummary, { look: 'text-button', key: 'back' });
  const SIGNS = {
    check: 'M3.5 8.5l3 3 6-7',
    bad: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4',
    disk: 'M4 3h8a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 3M2.5 9.5h11',
    mic: 'M8 1.8a2 2 0 0 0-2 2v4a2 2 0 0 0 4 0v-4a2 2 0 0 0-2-2M3.8 7.5a4.2 4.2 0 0 0 8.4 0M8 11.7v2.5',
    play: 'M5 3.5v9l7-4.5z',
    stop: 'M4.5 4.5h7v7h-7z',
  };
  const sign = (name, look = '') => h('svg', { class: `icon ${name === 'play' ? 'fill' : ''} ${look}`, viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: SIGNS[name] }));

  function trail(at) {
    const n = at === 'Done' ? STEPS.length : STEPS.indexOf(at);
    return h('div', { key: 'top', class: 'wiz-top' },
      h('ol', { class: 'trail', 'aria-label': 'Setup steps' }, STEPS.map((s, i) => h('li', { key: s, class: i < n ? 'done' : undefined, 'aria-current': i === n ? 'step' : undefined }, s))),
      h('p', { class: 'trail-short' }, 'Setup · ', h('b', {}, at), ` · ${Math.min(n + 1, STEPS.length)} of ${STEPS.length}`));
  }
  const frame = ({ at, body, foot, top = true }) => h('div', { key: `wiz ${step}`, class: 'wiz-shell' },
    h('div', { class: 'wiz' }, top && trail(at), h('div', { class: top ? 'wiz-body' : 'wiz-body bare' }, body), foot && h('div', { class: 'wiz-foot' }, foot)));

  /** A bar of bytes on disk: a native progress, drawn by its attributes, so no inline style is needed (the page's CSP has none). */
  const bar = (done, of) => h('progress', { key: 'bar', class: 'bytes-bar', value: String(done), max: String(Math.max(of, 1)), 'aria-label': 'Downloaded' });

  /** The strip that follows the steps while the download runs. */
  const strip = () => (isInstalling() || hasFailed()) && h('div', { key: 'strip', class: 'fetching', role: 'status' },
    h('span', {}, hasFailed() ? 'One part did not arrive' : `Downloading · ${doneMb()} of ${mb(plan?.mb ?? 0)}`),
    button('Details', () => go('download'), { look: 'text-button', key: 'details' }),
    bar(doneMb(), plan?.mb ?? 0));

  const WELCOME = () => frame({ top: false, body: [
    h('h2', { tabindex: '-1' }, 'Set up voice'),
    h('p', {}, 'Wisp hears you and talks back, on this computer alone. No sound leaves it: only the words it writes out reach the chat.'),
    h('ol', { class: 'ahead', 'aria-label': 'What setup asks' },
      h('li', {}, h('span', { class: 'strong' }, 'Hearing'), h('span', { class: 'soft' }, 'English only, or every language the model knows')),
      h('li', {}, h('span', { class: 'strong' }, 'Download'), h('span', { class: 'soft' }, 'a few minutes. You press Install')),
      h('li', {}, h('span', { class: 'strong' }, 'Mic'), h('span', { class: 'soft' }, 'pick it by its level, and say a line')),
      h('li', {}, h('span', { class: 'strong' }, 'Voice'), h('span', { class: 'soft' }, 'hear it, and keep the one you like'))),
    h('p', { class: 'soft small aside' }, 'Nothing downloads until you press Install. The mic and the voice are set up while it runs, and you can come back and change any of it.'),
  ], foot: next('Begin', () => go('hearing')) });

  const HEARING = () => frame({ at: 'Hearing', body: [
    h('h2', { tabindex: '-1' }, 'How should Wisp hear you?'),
    h('p', {}, 'A hearing model turns what you say into words, on this computer.'),
    h('ul', { class: 'choices', role: 'radiogroup', 'aria-label': 'Hearing model' }, MODELS.map(m => h('li', { key: m.id },
      h('label', { class: `choice${hearing === m.id ? ' on' : ''}` },
        h('input', { class: 'radio', type: 'radio', name: 'hearing', checked: hearing === m.id, onchange: () => { hearing = m.id; plan = undefined; render(); } }),
        h('span', { class: 'what' }, h('span', { class: 'strong' }, m.name), h('span', { class: 'facts' }, m.facts.map(f => h('span', { key: f }, f))), h('p', {}, m.text)))))),
  ], foot: [isLater && backToSummary(), h('span', { key: 'why', class: 'why' }, 'You can change this later. The other model stays on disk.'), next('Continue', () => go('download'))] });

  function partRow(p) {
    const state = prog?.done?.[p.part];
    const name = partName(p.part, hearing);
    if (state === 'failed') return h('li', { key: p.part, class: 'failed' }, sign('bad', 'state-bad'), h('span', { class: 'name' }, name), h('span', { class: 'size' }, 'did not arrive'));
    if (isHere(p.part)) return h('li', { key: p.part }, sign('check', 'state-done'), h('span', { class: 'name' }, name), h('span', { class: 'size' }, mb(p.mb)));
    const current = isInstalling() && missing().find(m => !isHere(m.part) && prog?.done?.[m.part] === undefined)?.part === p.part;
    if (current) return h('li', { key: p.part }, h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', { class: 'name' }, name), h('span', { class: 'size' }, mb(p.mb)));
    return h('li', { key: p.part }, h('span', {}), h('span', { class: 'name soft' }, name), h('span', { class: 'size' }, isInstalling() ? 'waiting' : mb(p.mb)));
  }

  function DOWNLOAD() {
    if (!plan) return frame({ at: 'Download', body: [h('h2', { tabindex: '-1' }, 'Ready to download'), busy.has('plan') ? h('p', { class: 'soft' }, 'Looking at what this computer has.') : noteAt('plan')], foot: back('hearing') });
    if (!plan.ok) return frame({ at: 'Download', body: [
      h('h2', { tabindex: '-1' }, 'This computer needs one more thing'),
      h('div', { class: 'notice warn refusal', role: 'alert' }, h('div', { class: 'grow' }, h('p', { class: 'strong' }, plan.why ?? 'The download can’t start.'), h('p', { class: 'next' }, `See Incantation’s README, step 1, then type ${typed} install in a chat.`))),
    ], foot: back('hearing') });
    const parts = missing();
    if (!parts.length && !isInstalling()) return frame({ at: 'Download', body: [
      h('h2', { tabindex: '-1' }, 'Everything is here'),
      h('p', {}, `Every part for ${modelName(hearing)} is on this computer already. Nothing downloads.`),
    ], foot: [back('hearing'), next('Continue', () => go('mic'))] });
    if (!isInstalling() && !prog?.ended) return frame({ at: 'Download', body: [
      h('h2', { tabindex: '-1' }, 'Ready to download'),
      h('p', {}, `${parts.length === 1 ? 'One part' : `${parts.length} parts`}. Each file is checked before it is used, and no sound ever leaves this computer.`),
      h('ul', { class: 'parts' }, parts.map(p => h('li', { key: p.part }, sign('disk', 'soft'), h('span', { class: 'name' }, partName(p.part, hearing)), h('span', { class: 'size' }, mb(p.mb))))),
      noteAt('install'),
    ], foot: [back('hearing'), h('span', { key: 'why', class: 'why' }, h('b', { class: 'cost' }, `${mb(plan.mb)} · ${minutes(plan.minutes)}`), h('br'), 'Pressing Install is your yes. Nothing downloads before it.'), next('Install', install, busy.has('install'))] });
    const failed = hasFailed();
    return frame({ at: 'Download', body: [
      h('h2', { tabindex: '-1' }, failed ? 'One part did not arrive' : isDownloaded() ? 'Downloaded' : 'Downloading'),
      h('p', {}, failed ? 'Try again: what arrived stays, and only what is missing downloads.' : isDownloaded() ? 'Every part is on this computer, and checked.' : `${doneMb()} of ${mb(plan.mb)}. Set up your mic and voice while it runs.`),
      !failed && bar(doneMb(), plan.mb),
      h('ul', { class: 'parts' }, parts.map(partRow)),
      noteAt('install'),
    ], foot: [h('span', { key: 'why', class: 'why' }, 'Closing this page does not stop the download.'), failed && button('Try again', install, { key: 'again', off: busy.has('install') }), next(isDownloaded() ? 'Continue' : 'Set up the mic', () => go('mic'))] });
  }

  function levelBar() {
    // The steps are the level drawn frame by frame; the word holds the loudest of the last half second, so it does not flicker.
    // Until the capture measures its first digit, the mic is still opening: a few seconds on some systems.
    if (!isLive) return h('span', { class: 'level opening', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', { class: 'small soft' }, 'Opening the mic'));
    const loud = held();
    const steps = lit();
    const word = loud >= 7 ? 'Too loud' : loud <= 1 ? 'Silent' : 'Good';
    return h('span', { class: 'level', 'aria-hidden': 'true' },
      h('span', { class: 'level-steps' }, Array.from({ length: 24 }, (_, i) => h('i', { class: i < steps ? (i > 19 ? 'loud' : 'lit') : undefined }))),
      h('span', { class: `small ${loud >= 7 ? 'warn' : loud <= 1 ? 'soft' : 'good'}` }, word));
  }

  function MIC() {
    const chosen = mics?.mics?.[mic];
    const hearingHere = isHere('hearing');
    const tryBox = h('div', { key: 'try', class: 'try' },
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('span', { class: 'strong' }, 'Say a line'),
          h('p', { class: 'small soft' }, hearingHere ? 'Press it, then say anything, in any language, for a few seconds. Wisp writes it out here.' : 'This works once the hearing model is on this computer.')),
        button(busy.has('hear') ? 'Listening' : 'Say a line', sayLine, { key: 'say', look: `button${hearingHere ? ' main' : ''}`, off: !hearingHere || !chosen || busy.has('hear') })),
      heard && chosen && h('div', { class: 'heard-line' }, h('p', { class: 'who' }, sign('mic'), `You · ${chosen.name.split(' (')[0]}`), h('p', { class: 'words', dir: 'auto' }, heard.text || '(nothing heard)')),
      heard && h('p', { class: 'small soft heard-note' }, 'If a word is wrong here, it will be wrong in the chat too. Try the other mic, or come closer.'),
      noteAt('hear'));
    return frame({ at: 'Mic', body: [
      strip(),
      h('h2', { tabindex: '-1' }, 'Which mic should Wisp use?'),
      h('p', {}, 'Talk, and watch its level. A headset keeps Wisp from hearing itself.'),
      noteAt('mics'), noteAt('level'),
      mics && h('ul', { class: 'choices', role: 'radiogroup', 'aria-label': 'Microphone' }, mics.mics.map(m => h('li', { key: String(m.index) },
        h('label', { class: `choice${mic === m.index ? ' on' : ''}` },
          h('input', { class: 'radio', type: 'radio', name: 'mic', checked: mic === m.index, onchange: () => { mic = m.index; heard = undefined; stopLevel(); startLevel(); render(); } }),
          h('span', { class: 'what' }, h('span', { class: 'strong any' }, m.name), m.index === mics.kept && h('span', { class: 'facts' }, h('span', {}, 'the one you used last')), mic === m.index && levelBar()))))),
      tryBox,
    ], foot: [isLater ? backToSummary() : back('download'), next('Continue', () => go('voice'), !chosen)] });
  }

  /** Stop, pressed on the voice that loads or plays: the line ends at once, or never starts, and Play comes back. */
  async function stopPlay() {
    stopping = true;
    clearTimeout(playTimer);
    playing = undefined;
    render();
    await call('voice_setup', { act: 'stop' });
  }

  /** A voice's Play: a spinner while it loads and Stop while it sounds, either pressed to stop it; held, dimmed,
   *  while another plays; dashed before Phonon is here. Its label says which, for a screen reader. */
  function playButton(v, here) {
    const isLoading = loading === v.id;
    const isPlaying = playing === v.id;
    const held = !isLoading && !isPlaying && Boolean(loading || playing);
    const off = !here || held;
    return h('button', { type: 'button', class: `play${isLoading ? ' loading' : ''}${isPlaying ? ' playing' : ''}${held && here ? ' held' : ''}`,
      'aria-label': `${isLoading ? 'Loading' : isPlaying ? 'Stop' : 'Play'} ${v.name}`, 'aria-busy': isLoading ? 'true' : undefined,
      'aria-disabled': off ? 'true' : undefined, onclick: () => (isLoading || isPlaying ? stopPlay() : !off && play(v.id)) },
    isLoading ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : sign(isPlaying ? 'stop' : 'play'));
  }

  function VOICE() {
    const here = isHere('phonon');
    const offered = voices?.voices ?? [];
    // The first few, Everly first, and the kept voice wherever it sits; Show all opens the rest.
    const chosenAt = offered.findIndex(v => v.id === voice);
    const open = allVoices || chosenAt >= FIRST_VOICES || offered.length <= FIRST_VOICES + 1;
    const shown = open ? offered : offered.slice(0, FIRST_VOICES);
    const list = shown.map(v => h('li', { key: v.id },
      h('label', { class: `choice${voice === v.id ? ' on' : ''}` },
        h('input', { class: 'radio', type: 'radio', name: 'voice', checked: voice === v.id, onchange: () => { voice = v.id; render(); } }),
        h('span', { class: 'what' }, h('span', { class: 'strong' }, v.name), v.id === 'everly' && h('span', { class: 'facts' }, h('span', {}, 'the default voice'))),
        h('span', { class: 'end' }, playButton(v, here)))));
    const ready = isDownloaded() || (plan?.ok && !missing().length);
    // A voice comes with Install or with its own Play; Finish keeps only one on this computer.
    const voiceHere = offered.find(v => v.id === voice)?.here !== false;
    return frame({ at: 'Voice', body: [
      strip(),
      h('h2', { tabindex: '-1' }, 'Choose Wisp’s voice'),
      h('p', {}, 'Press play to hear it say a line. Wisp answers in English with the voice you keep, whatever language you speak to it.'),
      !here && h('p', { key: 'until', class: 'small soft' }, untilVoice()),
      noteAt('voices'), note?.place?.startsWith('play ') && noteAt(note.place),
      h('ul', { class: 'choices', role: 'radiogroup', 'aria-label': 'Voices' }, list,
        !open && h('li', { key: 'all', class: 'more' }, button(`Show all ${offered.length}`, () => { allVoices = true; render(); }, { look: 'text-button', key: 'all' }))),
      noteAt('finish'),
    ], foot: [isLater ? backToSummary() : back('mic'), !ready && h('span', { key: 'why', class: 'why' }, 'Finish waits for the download.'), ready && !voiceHere && h('span', { key: 'why', class: 'why' }, 'Press Play to bring this voice here.'), button(busy.has('finish') ? 'Finishing' : 'Finish', finish, { look: 'button main', key: 'next Finish', off: !ready || !voiceHere || mic === undefined || !mics || busy.has('finish'), 'aria-busy': busy.has('finish') ? 'true' : undefined })] });
  }

  function DONE() {
    const later = isLater;
    const row = (title, value, to) => [h('dt', { key: `t ${title}` }, title), h('dd', { key: `d ${title}`, class: 'any' }, value), button('Change', () => go(to), { look: 'text-button', key: `c ${title}` })];
    return frame({ at: 'Done', top: !later, body: [
      h('h2', { tabindex: '-1' }, later ? 'Voice setup' : 'Voice is ready'),
      h('p', {}, later ? 'Change one thing. What is on this computer already stays, and only what is new downloads, after its own Install.' : 'Press Start listening and say hello. Wisp greets you first.'),
      h('dl', { class: 'summary' }, summary().map(r => row(r.title, r.value, r.to))),
      h('p', { class: 'small soft aside' }, 'Closing this page does not stop the mic.'),
    ], foot: [later && button('Done', close, { look: 'text-button', key: 'close' }), h('div', { key: 'start', class: 'foot-end' }, startButton())] });
  }

  const OPENING = () => frame({ top: false, body: [h('h2', { tabindex: '-1' }, 'Voice setup'), h('p', { class: 'soft' }, 'Looking at what this computer has.')] });

  const STEP = { opening: OPENING, welcome: WELCOME, hearing: HEARING, download: DOWNLOAD, mic: MIC, voice: VOICE, done: DONE };
  const isShown = () => step !== undefined;

  document.addEventListener('visibilitychange', () => (document.hidden ? stopLevel() : startLevel()));

  return {
    check,
    openSummary,
    openAt,
    /** The summary's rows as the last `state` said them, or none before one came (Wisp settings, incantation C63). */
    summary: () => (st?.set ? summary() : []),
    isShown,
    close,
    /** Whether setup is not done, as the last `state` said: Codex's small form says so. */
    needsSetup: () => st !== undefined && (!st.set || !st.runtime),
    draw: () => (isShown() ? STEP[step]() : undefined),
  };
}
