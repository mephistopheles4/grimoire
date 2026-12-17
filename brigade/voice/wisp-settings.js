// Wisp settings popover for PC Incantation pages (incantation C56).
// Loaded in MCP App (Antigravity/Codex) and default PC browser; never loaded on phones.

/**
 * The CSS `right` of a popover by its button: flush with the button's right edge when there is room, and
 * else moved right so its left edge stays 12 px inside the window (GRIM-326). multiplayer.js uses it too.
 */
function popRight(viewWidth, buttonRight, popWidth) {
  return Math.max(12, Math.min(viewWidth - buttonRight, viewWidth - popWidth - 12));
}
function createWispSettings(given) {
  'use strict';
  const { h, fill, showHidden, call, render, onOpen, typed = '/incantation', setup = () => undefined, blocked = () => undefined, stopVoice = async () => undefined } = given;

  const WISP_CUES = [
    'Listening.', 'One sec.', 'Let me see.', 'On it.', 'Looking into it.',
    'Checking.', 'Pondering.', 'Percolating.', 'Noodling on it.', 'Ooh, let me look.', 'Right away!',
  ];
  const PRESETS = [
    { key: 'wisp', label: 'Wisp', note: 'Warm and attentive', cues: ['Listening.', 'One sec.', 'Let me see.', 'On it.', 'Pondering.'] },
    { key: 'crisp', label: 'Crisp', note: 'Brief and direct', cues: ['One sec.', 'On it.', 'Checking.'] },
    { key: 'playful', label: 'Playful', note: 'Lively and curious', cues: ['Ooh, let me look.', 'Percolating.', 'Noodling on it.', 'Right away!'] },
    { key: 'quiet', label: 'Quiet', note: 'Minimal audio cues', cues: [] },
  ];
  const SIGN = [
    h('path', { d: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4' }),
  ];

  let state = {
    installed: true,
    name: 'Wisp',
    preset: 'wisp',
    cues: [...PRESETS[0].cues],
    customCues: [],
    nameGatedCues: true,
    proactiveGroup: false,
    debugTrace: false,
  };
  let nameDraft = state.name;
  let isTypingName = false;
  let cueDraft = '';
  let busy = false;
  let previewing = false;
  let statusText = '';
  let errorText = '';
  let pressed; // the row whose Change was pressed while the page could not open its step (incantation C63)
  let waiting; // the step to open once the voice that was stopped for it has closed
  let stopError; // why that stop did not work
  let drawnBlock; // what stood in the way at the last drawing

  const pop = document.createElement('div');
  pop.setAttribute('id', 'wisp-settings');
  pop.setAttribute('class', 'pop');
  pop.setAttribute('popover', '');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-labelledby', 'wisp-settings-title');
  document.body.append(pop);

  const isOpen = () => pop.matches(':popover-open');
  // A press on its own button closes it (GRIM-326): light dismiss closes it at pointerdown, so the click must not reopen it.
  let wasOpen = false;
  const toggle = () => {
    if (wasOpen) isOpen() && pop.hidePopover();
    else pop.togglePopover();
    wasOpen = false;
  };
  const focusInside = () => {
    const active = document.activeElement;
    return Boolean(active && (typeof pop.contains === 'function' ? pop.contains(active) : active.closest?.('#wisp-settings') === pop) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'));
  };

  function take(wisp) {
    if (!wisp || typeof wisp !== 'object') return false;
    state = {
      installed: wisp.installed !== false,
      corrupt: wisp.corrupt === true,
      name: typeof wisp.name === 'string' ? wisp.name : 'Wisp',
      preset: typeof wisp.preset === 'string' ? wisp.preset : 'wisp',
      cues: Array.isArray(wisp.cues) ? [...wisp.cues] : [...PRESETS[0].cues],
      customCues: Array.isArray(wisp.customCues) ? wisp.customCues.map(c => ({ text: c.text, on: c.on === true })) : [],
      nameGatedCues: wisp.nameGatedCues !== false,
      proactiveGroup: wisp.proactiveGroup === true,
      debugTrace: wisp.debugTrace === true,
    };
    if (!isTypingName) nameDraft = state.name;
    return true;
  }

  async function refresh() {
    const res = await call('voice_settings', {}, true);
    if (take(res?.data?.wisp)) redraw();
    // The voice setup's rows read the wizard's own summary (incantation C63).
    if (setup()) {
      await setup().check();
      if (isOpen()) redraw();
    }
  }

  /** The hearing model, the voice and the mic, each with a Change that opens that step of the wizard. */
  function setupSection() {
    drawnBlock = blocked();
    const rows = setup()?.summary() ?? [];
    if (!rows.length) return false;
    return h('section', { key: 'setup', class: 'wisp-section' },
      h('h3', { id: 'wisp-setup-title' }, 'Voice setup'),
      h('dl', { class: 'summary', 'aria-labelledby': 'wisp-setup-title' }, rows.map(r => [
        h('dt', { key: `t ${r.title}` }, r.title),
        h('dd', { key: `d ${r.title}`, class: 'any' }, r.value),
        h('button', { key: `c ${r.title}`, type: 'button', class: 'text-button', 'aria-label': `Change ${r.title}`, onclick: () => change(r) }, 'Change'),
        pressed === r.title && drawnBlock && h('dd', { key: `why ${r.title}`, class: 'change-why', role: 'alert' }, whyNot(r)),
      ])));
  }

  function openStep(to) {
    pressed = waiting = stopError = undefined;
    pop.hidePopover();
    setup().openAt(to);
  }

  /** A press on Change. It asks what stands in the way now, not at the last drawing, and never stops voice. */
  function change({ title, to }) {
    if (waiting) return;
    if (!blocked()) return openStep(to);
    pressed = title;
    stopError = undefined;
    redraw();
  }

  const BLOCKS = {
    voice: 'Voice has to stop first: it holds the mic and the speaker.',
    elsewhere: 'Voice is on in another chat or app, and this page can’t stop it. Stop it there, then press Change again.',
    ended: 'This page has ended. Open it again from the chat.',
    small: 'Press Expand first, then press Change again.',
  };
  const whyNot = ({ to }) => [
    h('p', { key: 'why', class: 'small' }, BLOCKS[drawnBlock]),
    drawnBlock === 'voice' && h('button', { key: 'stop', type: 'button', class: 'button', 'aria-disabled': waiting ? 'true' : undefined, onclick: ({ detail }) => !waiting && !(detail > 1) && stopFor(to) }, waiting ? 'Stopping voice' : 'Stop voice and change'),
    stopError && h('p', { key: 'error', class: 'small warn any' }, stopError),
  ];

  /** The second press: it stops voice, and `follow` opens the step once voice has closed. */
  async function stopFor(to) {
    waiting = to;
    stopError = undefined;
    redraw();
    const failed = await stopVoice();
    if (!failed || waiting !== to) return;
    waiting = undefined;
    stopError = failed;
    redraw();
  }

  /** After each drawing of the page: the rows follow voice that started or ended while the settings are open. */
  function follow() {
    if (!isOpen() || blocked() === drawnBlock) return;
    const to = waiting;
    if (to && !blocked()) return openStep(to);
    pressed = blocked() && pressed;
    waiting = stopError = undefined;
    fill(pop, body());
    place();
  }

  async function save(patch, okNote = 'Saved.') {
    if (busy) return;
    busy = true;
    errorText = '';
    statusText = '';
    redraw();
    const res = await call('voice_settings', patch);
    busy = false;
    if (take(res?.data?.wisp)) {
      if (Object.hasOwn(patch, 'name') || patch.reset) {
        isTypingName = false;
        nameDraft = state.name;
      }
      statusText = okNote;
    } else {
      errorText = typeof res?.refused === 'string' ? res.refused : 'Could not save Wisp settings.';
    }
    redraw();
  }

  async function preview() {
    if (busy || previewing) return;
    const active = [...state.cues, ...state.customCues.filter(c => c.on).map(c => c.text)];
    const phrase = active[0] ?? 'One sec.';
    previewing = true;
    errorText = '';
    statusText = '';
    redraw();
    const res = await call('voice_settings', { preview: phrase });
    previewing = false;
    if (res?.data?.previewed) statusText = `Previewed “${phrase}”.`;
    else errorText = typeof res?.refused === 'string' ? res.refused : 'Could not preview cue.';
    redraw();
  }

  function toggleStarter(cue) {
    const has = state.cues.includes(cue);
    const next = has ? state.cues.filter(c => c !== cue) : [...state.cues, cue];
    save({ cues: next });
  }

  function addCustom() {
    const text = cueDraft.trim();
    if (!text) return;
    if (state.customCues.length >= 8) {
      errorText = 'At most 8 custom cues.';
      redraw();
      return;
    }
    const next = [...state.customCues, { text, on: true }];
    cueDraft = '';
    save({ customCues: next });
  }

  function toggleCustom(idx) {
    const next = state.customCues.map((c, i) => (i === idx ? { text: c.text, on: !c.on } : c));
    save({ customCues: next });
  }

  function removeCustom(idx) {
    const next = state.customCues.filter((_, i) => i !== idx);
    save({ customCues: next });
  }

  function onPresetKey(event, idx) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step || busy || !state.installed) return;
    event.preventDefault();
    const nextIdx = (idx + step + PRESETS.length) % PRESETS.length;
    const p = PRESETS[nextIdx];
    save({ preset: p.key, cues: [...p.cues] });
    pop.querySelector(`[data-preset="${p.key}"]`)?.focus();
  }

  function body() {
    const disabled = busy || !state.installed;
    return [
      h('div', { class: 'pop-head' },
        h('h2', { id: 'wisp-settings-title' }, 'Wisp settings')),
      h('div', { class: 'pop-body' },
        !state.installed && h('p', { key: 'pre', class: 'caution' }, `Incantation is not set up. Run ${typed} install before saving changes.`),
        setupSection(),
        h('section', { key: 'name', class: 'wisp-section' },
          h('label', { for: 'wisp-name' }, 'Familiar name'),
          h('div', { class: 'wisp-row' },
            h('input', {
              id: 'wisp-name', class: 'find', autocomplete: 'off', maxlength: '24', value: nameDraft,
              oninput: event => {
                nameDraft = event.target.value;
                isTypingName = true;
              },
              onkeydown: event => event.key === 'Enter' && !disabled && save({ name: nameDraft.trim() }, 'Name saved.'),
            }),
            h('button', { type: 'button', class: 'button', 'aria-disabled': disabled ? 'true' : undefined, onclick: () => !disabled && save({ name: nameDraft.trim() }, 'Name saved.') }, 'Save')),
          h('p', { class: 'small soft', 'aria-live': 'polite' }, statusText || 'Used in greetings, chat labels, and group addressing.')),
        h('section', { key: 'presets', class: 'wisp-section' },
          h('h3', { id: 'wisp-presets-title' }, 'Personality preset'),
          h('div', { class: 'presets', role: 'radiogroup', 'aria-labelledby': 'wisp-presets-title' },
            PRESETS.map((p, idx) => {
              const checked = state.preset === p.key;
              return h('button', {
                key: p.key, type: 'button', class: 'preset', role: 'radio', 'data-preset': p.key,
                'aria-checked': String(checked), tabindex: checked ? '0' : '-1',
                'aria-disabled': disabled ? 'true' : undefined,
                onkeydown: event => onPresetKey(event, idx),
                onclick: () => !disabled && save({ preset: p.key, cues: [...p.cues] }, `${p.label} preset applied.`),
              }, h('span', { class: 'p-label' }, p.label), h('span', { class: 'p-note' }, p.note));
            }))),
        h('section', { key: 'cues', class: 'wisp-section' },
          h('h3', {}, 'Voice cues'),
          h('div', { class: 'cues' },
            WISP_CUES.map(cue => h('button', {
              key: cue, type: 'button', class: 'cue-chip',
              'aria-pressed': String(state.cues.includes(cue)),
              'aria-disabled': disabled ? 'true' : undefined,
              onclick: () => !disabled && toggleStarter(cue),
            }, cue))),
          state.customCues.length > 0 && h('div', { key: 'custom', class: 'custom-cues' },
            state.customCues.map((c, idx) => h('span', { key: `${c.text}-${idx}`, class: 'custom-cue' },
              h('button', {
                type: 'button', class: 'cue-toggle', 'aria-pressed': String(c.on),
                'aria-disabled': disabled ? 'true' : undefined,
                onclick: () => !disabled && toggleCustom(idx),
              }, showHidden(c.text).kids),
              h('button', {
                type: 'button', class: 'cue-del', 'aria-label': `Remove cue ${c.text}`,
                'aria-disabled': disabled ? 'true' : undefined,
                onclick: () => !disabled && removeCustom(idx),
              }, '×')))),
          h('div', { class: 'wisp-row wisp-add' },
            h('input', {
              id: 'wisp-custom-cue', class: 'find', autocomplete: 'off', maxlength: '28',
              placeholder: 'Add custom cue (max 28)', value: cueDraft,
              oninput: event => { cueDraft = event.target.value; },
              onkeydown: event => event.key === 'Enter' && !disabled && addCustom(),
            }),
            h('button', { type: 'button', class: 'button', 'aria-disabled': disabled ? 'true' : undefined, onclick: () => !disabled && addCustom() }, 'Add'))),
        debugSection(disabled),
        errorText && h('p', { key: 'err', class: 'note small any warn', role: 'alert' }, errorText)),
      h('div', { class: 'wisp-foot' },
        h('div', { class: 'wisp-foot-left' },
          h('button', { type: 'button', class: 'button', 'aria-disabled': disabled || previewing ? 'true' : undefined, onclick: () => !(disabled || previewing) && preview() }, previewing ? 'Previewing' : 'Preview cue'),
          h('button', { type: 'button', class: 'text-button', 'aria-disabled': disabled ? 'true' : undefined, onclick: () => !disabled && save({ reset: true }, 'Reset to Wisp.') }, 'Reset to Wisp')),
        h('button', { type: 'button', class: 'button', onclick: () => pop.hidePopover() }, 'Close')),
    ];
  }

  /** Debug mode (GRIM-429 S3.3): the turn trace keeps the words heard. While it is on, a banner says so, as under the multiplayer switch. */
  function debugSection(disabled) {
    return h('section', { key: 'debug', class: 'wisp-section' },
      h('div', { class: 'wisp-row wisp-switch-row' },
        h('span', { id: 'wisp-debug-label' }, 'Debug mode'),
        h('button', {
          key: 'debug-switch', type: 'button', class: 'switch', role: 'switch',
          'aria-checked': String(state.debugTrace), 'aria-labelledby': 'wisp-debug-label', 'aria-describedby': 'wisp-debug-note',
          'aria-disabled': disabled ? 'true' : undefined,
          onclick: () => !disabled && save({ debugTrace: !state.debugTrace }, state.debugTrace ? 'Debug mode is off. The trace is deleted.' : 'Debug mode is on.'),
        })),
      h('p', { id: 'wisp-debug-note', class: 'small soft' }, 'Keeps the words heard, guests’ words included, on this computer.'),
      state.debugTrace && h('p', { key: 'debug-on', class: 'debug-on' }, 'Debug mode is on: the words heard in this room are being kept on this computer.'));
  }

  function place() {
    const at = document.getElementById('wisp-settings-button')?.getBoundingClientRect();
    if (!at) return;
    pop.style.right = `${popRight(innerWidth, at.right, pop.offsetWidth)}px`;
    pop.style.maxHeight = '';
    const tall = pop.offsetHeight;
    const below = innerHeight - at.bottom - 20;
    const above = at.top - 20;
    if (below >= tall || (below >= above && below >= 360)) Object.assign(pop.style, { top: `${at.bottom + 8}px`, bottom: 'auto', maxHeight: `${below}px` });
    else if (above >= tall) Object.assign(pop.style, { top: 'auto', bottom: `${innerHeight - at.top + 8}px` });
    else Object.assign(pop.style, { top: '12px', bottom: 'auto', maxHeight: `${innerHeight - 24}px` });
  }

  function redraw() {
    fill(pop, body());
    if (isOpen()) place();
    render();
  }

  pop.addEventListener('keydown', event => {
    if (event.key === 'Escape' && isOpen()) {
      event.preventDefault();
      pop.hidePopover();
      document.getElementById('wisp-settings-button')?.focus();
    }
  });
  pop.addEventListener('toggle', event => {
    const btn = document.getElementById('wisp-settings-button');
    btn?.setAttribute('aria-expanded', String(event.newState === 'open'));
    if (event.newState === 'open') {
      onOpen?.();
      redraw();
      refresh();
    } else if (event.oldState === 'open') {
      pressed = waiting = stopError = undefined;
      btn?.focus();
    }
  });
  addEventListener('resize', () => isOpen() && place());

  return {
    sync(wisp) {
      if (!wisp || focusInside()) return;
      if (take(wisp) && isOpen()) redraw();
    },
    follow,
    close() {
      if (isOpen()) pop.hidePopover();
    },
    button(quiet = false) {
      return h('button', {
        key: 'wisp-settings', id: 'wisp-settings-button', type: 'button',
        class: `button icon-button wisp-btn${quiet ? '' : ' right'}`,
        'aria-label': 'Wisp settings', 'aria-haspopup': 'dialog', 'aria-expanded': String(isOpen()),
        onpointerdown: () => { wasOpen = isOpen(); }, onclick: toggle,
      },
      h('svg', { key: 'sign', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, SIGN),
      h('span', { key: 'tip', class: 'tip', 'aria-hidden': 'true' }, 'Wisp settings'));
    },
  };
}
