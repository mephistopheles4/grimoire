// Multiplayer voice on the PC's page (docs/spec/incantation/03-modules.md): the
// QR button beside Stop voice, and its popup with the switch, the warning, the QR code of the join
// address and who has joined, each with Remove. The PC's page in a browser has it, and the app's page of Codex or
// Antigravity while the voice server hosts the room (docs/spec/incantation/03-modules.md). A phone's
// page is assembled without this file, and the phone listener refuses `voice_multiplayer`. In an app's frame, given
// `popOut`, it shows the join address alone to select by hand: no QR code, no join code and no Copy, as the frame's
// clipboard is refused and its answers may be kept (S3, S6.2). The popup draws with the page's own `h` and `fill`, as
// text alone, and the QR code is a path from qr.js. Names are what each person typed. The page that Codex or Antigravity
// opened in the browser also renews the certificate, erases, and marks a phone as the owner's (GRIM-514): its answers
// carry `controls`. Claude Code's page has none of the three, since there each needs the mod's proof (incantation C93).
function createMultiplayer(given) {
  'use strict';
  const { h, fill, render, onOpen, wisp, onWisp, popOut, isLive, room } = given;
  // On the Brigade page (`room`, GRIM-680) it is the same room under the page's own words: another call, and no group rules.
  const call = (tool, inputs, isPoll) => given.call(room && tool === 'voice_multiplayer' ? room.tool : tool, inputs, isPoll);
  const TITLE = room?.title ?? 'Multiplayer voice';
  // In a frame each call goes through the app, so the popup looks only while it is open, and the button is lit from the
  // page's own view (`isLive`) the rest of the time (docs/spec/incantation/03-modules.md).
  const inFrame = typeof popOut === 'function';
  const isLit = () => (inFrame && !isOpen() ? isLive?.() === true : state.isOn);

  const LOOK_MS = 5000;
  // The same reasons as PHONE_WHY_SAYS in ../mic-view.ts, which the replies use; here they say "in the chat".
  const WHY = {
    public: 'This network is not marked Private in Windows, so nothing listens. Mark it Private in Windows settings, or use another network.',
    adapter: 'Multiplayer needs one Wi-Fi or Ethernet network. Nothing listens.',
    unread: 'This computer did not say which network it is on, so nothing listens. It tries again by itself.',
    moved: 'This computer is not on the network you turned multiplayer on for, so nothing listens. Go back to that network, or turn multiplayer off and on to use it here.',
    unsupported: 'Multiplayer works on Windows, macOS and Linux.',
    port: 'The phone port is in use, so nothing listens.',
    expired: 'The phone certificate has ended, so nothing listens. Type /incantation phone renew in the chat.',
    certificate: 'The phone certificate could not be made or read, so nothing listens. Type /incantation phone renew in the chat.',
    renew: "This computer's address changed. Type /incantation phone renew in the chat; each phone then goes past the warning once more.",
  };
  // The same, where the page itself renews.
  const WHY_HERE = {
    expired: 'The phone certificate has ended, so nothing listens. Press Renew certificate below.',
    certificate: 'The phone certificate could not be made or read, so nothing listens. Press Renew certificate below.',
    renew: "This computer's address changed. Press Renew certificate below; each phone then goes past the warning once more.",
  };
  const SIGN = [
    h('rect', { x: 3.5, y: 3.5, width: 6.5, height: 6.5, rx: 1 }),
    h('rect', { x: 14, y: 3.5, width: 6.5, height: 6.5, rx: 1 }),
    h('rect', { x: 3.5, y: 14, width: 6.5, height: 6.5, rx: 1 }),
    h('path', { d: 'M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 18.5v2M18.5 14h2' }),
  ];

  // A name of S6.1: what the owner's display name and each person's name may hold.
  const NAME = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,31}$/u;

  let state = { isOn: false, joined: [] }; // the newest answer
  let typed = ''; // the field Your name, as the owner types it (S6.8.1)
  let isTyping = false; // the field holds what the owner typed, not yet saved
  let nameSaid = ''; // why the last Save did not save
  let busy = false;
  let groupBusy = false;
  let said = ''; // what went wrong with the last press
  let localWisp; // fallback when view.wisp is updated via group switches before next poll
  const removing = new Set(); // the handles of phones whose Remove has no answer yet (S4.6)
  let hasRemoved = false; // a Remove went through while this on lasts: the popup says the code still works (S4.6)
  let acting = ''; // 'renew', 'erase' or the handle of the phone being marked, until the answer comes
  let isErasing = false; // Erase was pressed once, and asks once more
  let done = ''; // what the last renew or erase did
  let marking = ''; // the handle of the phone whose This is me was pressed once, and asks once more
  let copied = ''; // which Copy just worked: 'address' or 'link'
  let handLink = ''; // a one-time link that the clipboard did not take, to select by hand
  let qrFor = '';
  let qr = { size: 0, path: '' };

  const pop = document.createElement('div');
  pop.setAttribute('id', 'multiplayer');
  pop.setAttribute('class', 'pop');
  pop.setAttribute('popover', '');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-labelledby', 'multiplayer-title');
  document.body.append(pop);

  const isOpen = () => pop.matches(':popover-open');
  // A press on its own button closes it (GRIM-326): light dismiss closes it at pointerdown, so the click must not reopen it.
  let wasOpen = false;
  const toggle = () => {
    if (wasOpen) isOpen() && pop.hidePopover();
    else pop.togglePopover();
    wasOpen = false;
  };

  /** Takes an answer of the service's, keeping only what the popup draws. */
  function take(data) {
    if (typeof data?.isOn !== 'boolean') return false;
    const joined = Array.isArray(data.joined) ? data.joined.filter(one => typeof one?.person === 'string' && typeof one?.phone === 'string' && typeof one?.ref === 'string') : [];
    const code = typeof data.code === 'string' && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(data.code) ? data.code : undefined;
    // The room makes a new code when it is switched on and when a phone is removed, and either ends the link.
    if (code !== state.code) handLink = '';
    const owner = typeof data.owner === 'string' && NAME.test(data.owner) ? data.owner : undefined;
    state = { isOn: data.isOn, oneNetwork: data.oneNetwork === true, link: typeof data.link === 'string' ? data.link : undefined, code, why: WHY[data.why] ? data.why : undefined, owner, joined, controls: data.controls === true, steers: data.steers === true };
    // The field opens with the saved name, and keeps what the owner is typing.
    if (!isTyping) typed = owner ?? '';
    return true;
  }

  async function look() {
    const { data } = await call('voice_multiplayer', {}, true);
    if (take(data)) redraw();
  }

  async function flip() {
    if (busy || state.why === 'unsupported') return;
    busy = true;
    said = '';
    redraw();
    const { data, refused } = await call('voice_multiplayer', { isOn: !state.isOn });
    busy = false;
    if (!take(data)) said = typeof refused === 'string' ? refused : 'No answer came. It may have worked: open this again to see.';
    redraw();
  }

  /** Saves the field as the owner's display name (S6.8.1): the name alone, with no change to the switch. */
  async function save() {
    if (busy) return;
    busy = true;
    nameSaid = '';
    redraw();
    const { data, refused } = await call('voice_multiplayer', { owner: typed.trim() });
    busy = false;
    if (take(data)) {
      isTyping = false;
      typed = state.owner ?? '';
    } else nameSaid = typeof refused === 'string' ? refused : 'No answer came. It may have worked: open this again to see.';
    redraw();
  }

  /** **Remove** (S4.6, revision 16): disconnects that phone, as `/incantation phone disconnect` does; its row says so until the answer comes. */
  async function remove(ref) {
    if (removing.has(ref)) return;
    removing.add(ref);
    said = '';
    redraw();
    const { data, refused } = await call('voice_multiplayer', { remove: ref });
    removing.delete(ref);
    if (take(data)) hasRemoved = true;
    else said = typeof refused === 'string' ? refused : 'No answer came. It may have worked: open this again to see.';
    redraw();
  }

  /** Renew, erase, or **This is me** and its undo: one at a time, as the server takes them. */
  async function act(name, change, says = '') {
    if (busy || acting) return;
    acting = name;
    isErasing = false;
    marking = '';
    said = '';
    done = '';
    redraw();
    const { data, refused } = await call('voice_multiplayer', change);
    acting = '';
    if (take(data)) done = change.renew && data.renewed !== true ? 'The certificate was not renewed. Check this computer\'s network, then try again.' : says;
    else said = typeof refused === 'string' ? refused : 'No answer came. It may have worked: open this again to see.';
    redraw();
  }

  /** A question that a press opened: into view, with the keyboard on its safe answer. */
  function toSafe() {
    const safe = document.getElementById('multiplayer-safe');
    safe?.scrollIntoView?.({ block: 'nearest' });
    safe?.focus?.();
  }

  /** The certificate and what multiplayer keeps, on the page that may change them. */
  function keptData() {
    const off = busy || acting ? 'true' : undefined;
    return h('section', { key: 'kept', class: 'kept', 'aria-labelledby': 'kept-title' },
      h('h3', { id: 'kept-title' }, 'Certificate and saved data'),
      isErasing
        ? h('div', { key: 'sure', class: 'kept-row', role: 'group', 'aria-labelledby': 'erase-sure' },
          h('p', { id: 'erase-sure', class: 'small' }, 'Erase the joined phones, your name and the certificate? Multiplayer turns off, and each phone joins again.'),
          h('button', { key: 'yes', type: 'button', class: 'text-button remove', 'aria-disabled': off, onclick: () => act('erase', { erase: true }, "Erased. Clear this site's data in each phone's browser too.") }, 'Erase it'),
          h('button', { key: 'no', id: 'multiplayer-safe', type: 'button', class: 'text-button', onclick: () => { isErasing = false; redraw(); } }, 'Keep it'))
        : h('div', { key: 'acts', class: 'kept-row' },
          state.isOn && h('button', { key: 'renew', type: 'button', class: 'text-button', 'aria-disabled': off, onclick: () => act('renew', { renew: true }, 'Renewed. Each phone goes past the warning once more.') }, acting === 'renew' ? 'Renewing' : 'Renew certificate'),
          h('button', { key: 'erase', type: 'button', class: 'text-button remove', 'aria-disabled': off, onclick: () => { if (busy || acting) return; isErasing = true; marking = ''; done = ''; redraw(); toSafe(); } }, acting === 'erase' ? 'Erasing' : 'Erase multiplayer data')),
      done && h('p', { key: 'done', class: 'small soft', role: 'status' }, done));
  }

  /** The page that a phone opens: the Brigade page from the Brigade page, where nothing asks for a mic, and else the voice page. */
  const address = () => (state.link && room ? `${state.link}${room.path}` : state.link);

  /** The address with the join code after '#', which the phone's page reads and no request carries. */
  const joinLink = () => (state.code ? `${address()}#join=${state.code}` : address());

  /** Whether the clipboard took `text`; its button says so for two seconds. */
  async function copy(what, text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return false;
    }
    copied = what;
    redraw();
    setTimeout(() => {
      copied = '';
      redraw();
    }, 2000);
    return true;
  }
  // The address alone: a clipboard can be synced off this computer, so the join code, which lasts as long as the room, stays out of it (S10).
  const copyAddress = () => state.link && copy('address', address());

  /** A new one-time link into the clipboard, for a message to a person (GRIM-712): it joins one phone, once, within 10 minutes. */
  async function copyLink() {
    if (busy) return;
    busy = true;
    said = '';
    handLink = '';
    redraw();
    const { data, refused } = await call('voice_multiplayer', { link: true });
    busy = false;
    const isTaken = take(data);
    if (isTaken && state.link && /^[A-Za-z0-9_-]{22}$/.test(data.once)) {
      const link = `${address()}#once=${data.once}`;
      if (!(await copy('link', link))) handLink = link;
    } else if (!isTaken) said = typeof refused === 'string' ? refused : 'No answer came. Press Copy join link again.';
    redraw();
  }

  /** In an app's frame (S6.2): the address to select, and the page in the browser for the QR code and the join code. */
  function frameCode(link) {
    return h('div', { key: 'code', class: 'code' },
      h('div', { class: 'address' }, h('span', { class: 'line' }, link)),
      h('p', { class: 'small soft' }, 'Open the address on the phone and type the join code. The QR code and the join code are on this page in your browser.'),
      h('button', { key: 'popout', type: 'button', class: 'text-button', onclick: () => popOut() }, 'Open in your browser'));
  }

  function code(link) {
    if (inFrame) return frameCode(link);
    const full = joinLink();
    if (full !== qrFor) {
      qrFor = full;
      const modules = qrModules(full);
      qr = modules ? { size: modules.length + 8, path: qrPath(modules) } : { size: 0, path: '' };
    }
    return h('div', { key: 'code', class: 'code' },
      qr.size > 0 && h('svg', { key: 'qr', viewBox: `0 0 ${qr.size} ${qr.size}`, role: 'img', 'aria-label': 'QR code of the address below', 'shape-rendering': 'crispEdges' }, h('path', { d: qr.path, fill: '#000' })),
      h('div', { class: 'address' },
        h('span', { class: 'line' }, link),
        h('button', { key: 'copy', type: 'button', class: 'text-button', onclick: copyAddress }, copied === 'address' ? 'Copied' : 'Copy')),
      state.code && h('p', { key: 'join-code', class: 'join-code' }, 'Code ', h('span', { class: 'line' }, state.code)),
      h('button', { key: 'copy-link', type: 'button', class: 'button', 'aria-disabled': busy ? 'true' : undefined, onclick: copyLink }, copied === 'link' ? 'Copied' : 'Copy join link'),
      handLink && h('div', { key: 'hand', class: 'address' }, h('span', { class: 'line any' }, handLink)),
      h('p', { key: 'link-says', class: 'small soft' }, 'The join link lets one phone in, once, for 10 minutes. A new one ends the one before.'),
      h('p', { class: 'small soft' }, "Scan the QR code with the phone's camera: the join code comes with it. Or open the address and type the code. " + (state.oneNetwork
        ? 'The phone warns about the certificate each time multiplayer is turned on: go past it to join.'
        : 'The phone warns about the certificate about once a week: go past it to join.')));
  }

  // The phone of the Joined rows: the same drawn sign as a phone's line in What was said (I34).
  const PHONE = 'M5.2 1.6h5.6a1 1 0 0 1 1 1v10.8a1 1 0 0 1-1 1H5.2a1 1 0 0 1-1-1V2.6a1 1 0 0 1 1-1M7 12.2h2';

  /** Who has joined (S4.6): each phone on a row with its person, its own name and Remove; the owner's own marked `(host)`. */
  function joinedList(joined) {
    return h('section', { key: 'joined', class: 'joined', 'aria-labelledby': 'joined-title' },
      h('h3', { id: 'joined-title' }, 'Joined', joined.length > 0 && h('span', { class: 'count' }, String(joined.length))),
      joined.length === 0
        ? [
          h('p', { key: 'none', class: 'none small soft' }, 'Nobody yet. Each person who joins shows here with their name.'),
          h('p', { key: 'firewall', class: 'small soft' }, 'If this computer asks whether Node may accept connections, allow it. On Windows, allow Private networks only. On a Mac, this lets every Node program accept connections.'),
        ]
        : h('ul', { key: 'list', role: 'list' }, joined.map(({ person, phone, host, mine, ref, mark }) => {
          // `(host)` holds brackets, which no name can: a look-alike name never reads as the owner (S6.8.3).
          const who = `${person}${host === true ? ' (host)' : ''}`;
          const isGoing = removing.has(ref);
          return h('li', { key: ref, class: isGoing ? 'going' : '' },
            h('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: PHONE })),
            h('div', { class: 'grow' },
              h('p', { class: 'who' }, h('span', { dir: 'auto' }, person), host === true && h('span', { class: 'soft' }, ' (host)')),
              h('p', { class: 'small soft device', dir: 'auto' }, phone, room && typeof mark === 'string' && ` (phone ${mark})`)),
            state.controls && h('button', {
              key: 'mine', type: 'button', class: 'text-button', 'aria-label': `${mine === true ? 'Not my phone' : 'This is me'}: ${who} on “${phone}”`,
              'aria-disabled': isGoing || busy || acting ? 'true' : undefined,
              onclick: () => {
                if (mine === true) return act(ref, { mark: ref, mine: false });
                if (busy || acting) return;
                marking = ref;
                isErasing = false;
                redraw();
                toSafe();
              },
            }, acting === ref ? 'Saving' : mine === true ? 'Not me' : 'This is me'),
            h('button', {
              key: 'remove', type: 'button', class: 'text-button remove', 'aria-label': `Remove ${who} on “${phone}”`,
              'aria-disabled': isGoing || busy ? 'true' : undefined, onclick: () => remove(ref),
            }, isGoing ? 'Removing' : 'Remove'),
            // A guest types both names, so a row can look like the owner's phone: the press asks once more.
            marking === ref && mine !== true && h('div', { key: 'sure', class: 'kept-row sure', role: 'group', 'aria-label': 'This is me' },
              h('p', { class: 'small' }, `Is “${phone}”, joined as ${person}, in your hand? What it hears, and what it presses on the Brigade page, will count as yours.`),
              h('button', { key: 'yes', type: 'button', class: 'text-button', onclick: () => act(ref, { mark: ref, mine: true }) }, 'Yes, it is mine'),
              h('button', { key: 'no', id: 'multiplayer-safe', type: 'button', class: 'text-button', onclick: () => { marking = ''; redraw(); } }, 'Cancel')));
        })),
      hasRemoved && h('p', { key: 'again', class: 'small soft' }, 'They can join again with the new code.'),
      joined.length > 0 && h('p', { key: 'mine', class: 'small soft' }, state.controls
        ? `Press This is me on your own phone alone: what it hears, and what it presses on the Brigade page, then counts as yours.${state.oneNetwork ? '' : ' It stays paired after multiplayer is off, for up to 90 days unused, until you press Not me or Remove.'}`
        : 'To mark your own phone, type /incantation phones in the chat.'));
  }

  const currentWisp = () => wisp?.() ?? localWisp;

  async function flipGroup(key, nextValue) {
    if (groupBusy) return;
    groupBusy = true;
    said = '';
    redraw();
    const { data, refused } = await call('voice_settings', { [key]: nextValue });
    groupBusy = false;
    if (data?.wisp) {
      localWisp = data.wisp;
      onWisp?.(data.wisp);
    } else if (typeof refused === 'string') {
      said = refused;
    } else {
      said = 'No answer came. It may have worked: open this again to see.';
    }
    redraw();
  }

  function groupRules(w) {
    const installed = w?.installed !== false;
    const nameGated = w?.nameGatedCues !== false;
    const proactive = w?.proactiveGroup === true;
    const disabled = groupBusy || !installed;
    return h('section', { key: 'group-rules', class: 'group-rules', 'aria-labelledby': 'group-rules-title' },
      h('h3', { id: 'group-rules-title' }, 'Group rooms (2+ people)'),
      h('div', { class: 'group-row' },
        h('span', { id: 'group-name-gated-label', class: 'small' }, 'Name-gated cues in multiplayer'),
        h('button', {
          key: 'name-gated', type: 'button', class: 'switch', role: 'switch',
          'aria-checked': String(nameGated), 'aria-labelledby': 'group-name-gated-label',
          'aria-disabled': disabled ? 'true' : undefined,
          onclick: () => !disabled && flipGroup('nameGatedCues', !nameGated),
        })),
      h('div', { class: 'group-row' },
        h('span', { id: 'group-proactive-label', class: 'small' }, 'Proactive in group rooms'),
        h('button', {
          key: 'proactive', type: 'button', class: 'switch', role: 'switch',
          'aria-checked': String(proactive), 'aria-labelledby': 'group-proactive-label',
          'aria-disabled': disabled ? 'true' : undefined,
          onclick: () => !disabled && flipGroup('proactiveGroup', !proactive),
        })),
      h('p', { class: 'small soft' }, 'Phones marked "This is me" stay one-on-one.'));
  }

  function body() {
    const { isOn, link, why, joined, oneNetwork } = state;
    const w = currentWisp();
    const familiarName = typeof w?.name === 'string' && w.name.length > 0 ? w.name : 'Wisp';
    return [
      h('div', { class: 'pop-head' },
        h('h2', { id: 'multiplayer-title' }, TITLE),
        h('button', {
          key: 'switch', type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(isOn), 'aria-labelledby': 'multiplayer-title',
          'aria-describedby': !isOn && oneNetwork ? 'multiplayer-caution multiplayer-network' : 'multiplayer-caution', 'aria-disabled': busy || why === 'unsupported' ? 'true' : undefined, onclick: flip,
        })),
      h('div', { class: 'pop-body' },
        // The up-front notice, in one concise sentence with zero private config jargon (incantation C56).
        h('p', { key: 'caution', id: 'multiplayer-caution', class: 'caution' },
          `Anyone on this Wi-Fi with the code can join and talk to ${familiarName}, which can run commands on this PC.${state.steers ? ' They also see the Brigade page, and can answer and steer its leads and members.' : ''}`),
        // Where no system marks a network Private, this line is the warning, before the press (docs/adr/0086).
        !isOn && oneNetwork && h('p', { key: 'one-network', id: 'multiplayer-network', class: 'why' },
          'Turn it on only on a network you trust, such as your home Wi-Fi. It works on that network alone, and stops when this computer leaves it or Grimoire restarts.'),
        !isOn && h('p', { key: 'why', class: 'why' }, 'Turn it on to talk to the chat from your phone in another room, or to work on it together with people in the same place.'),
        isOn && why && h('p', { key: 'blocked', class: 'blocked' }, (state.controls && WHY_HERE[why]) || WHY[why]),
        h('div', { key: 'owner', class: 'owner' },
          h('label', { for: 'owner-name' }, 'Your name'),
          h('div', { class: 'owner-row' },
            h('input', {
              id: 'owner-name', class: 'find', autocomplete: 'off', maxlength: '32', placeholder: 'the owner', value: typed,
              oninput: event => {
                typed = event.target.value;
                isTyping = true;
              },
              onkeydown: event => event.key === 'Enter' && save(),
            }),
            h('button', { type: 'button', class: 'button', 'aria-disabled': busy ? 'true' : undefined, onclick: save }, 'Save')),
          h('p', { class: 'small soft' }, 'People who join see this name until you clear it. Changing it does not change which lines count as yours.'),
          nameSaid && h('p', { key: 'name-said', class: 'note small any warn', role: 'alert' }, nameSaid)),
        isOn && !why && link && code(address()),
        // A phone marked as the owner's stays paired with the room off or blocked, so it can be undone or removed there too.
        ((isOn && !why) || (state.controls && joined.some(one => one.mine === true))) && joinedList(joined),
        !room && groupRules(w),
        state.controls && keptData(),
        said && h('p', { key: 'said', class: 'note small any warn', role: 'alert' }, said)),
      h('div', { class: 'pop-foot' }, h('button', { key: 'close', type: 'button', class: 'button', onclick: () => pop.hidePopover() }, 'Close')),
    ];
  }

  function place() {
    const at = document.getElementById('multiplayer-button')?.getBoundingClientRect();
    if (!at) return;
    pop.style.right = `${popover.popRight(innerWidth, at.right, pop.offsetWidth)}px`;
    pop.style.maxHeight = '';
    const tall = pop.offsetHeight;
    const below = innerHeight - at.bottom - 20;
    const above = at.top - 20;
    // Below the button when it fits, else on the side with more room, and else over the page from its top.
    if (below >= tall || (below >= above && below >= 360)) Object.assign(pop.style, { top: `${at.bottom + 8}px`, bottom: 'auto', maxHeight: `${below}px` });
    else if (above >= tall) Object.assign(pop.style, { top: 'auto', bottom: `${innerHeight - at.top + 8}px` });
    else Object.assign(pop.style, { top: '12px', bottom: 'auto', maxHeight: `${innerHeight - 24}px` });
  }

  function redraw() {
    fill(pop, body());
    if (isOpen()) place();
    render();
  }

  pop.addEventListener('toggle', event => {
    document.getElementById('multiplayer-button')?.setAttribute('aria-expanded', String(event.newState === 'open'));
    if (event.newState === 'open') {
      onOpen?.();
      isErasing = false;
      marking = '';
      done = '';
      handLink = '';
      redraw();
      look();
    }
  });
  addEventListener('resize', () => isOpen() && place());
  setInterval(() => document.hidden || ((inFrame || room) && !isOpen()) || look(), LOOK_MS);
  if (!inFrame && !room) look();

  return {
    close() {
      if (isOpen()) pop.hidePopover();
    },
    /** The QR button, beside Stop voice: it shows when multiplayer is on. */
    button: () => room ? h('button', {
        key: 'multiplayer', id: 'multiplayer-button', type: 'button', class: 'text-button', 'aria-haspopup': 'dialog', 'aria-expanded': String(isOpen()), onpointerdown: () => { wasOpen = isOpen(); }, onclick: toggle,
      }, TITLE) :
      h('button', {
        key: 'multiplayer', id: 'multiplayer-button', type: 'button', class: `button icon-button share right${isLit() ? ' live' : ''}`,
        'aria-label': 'Multiplayer voice', 'aria-haspopup': 'dialog', 'aria-expanded': String(isOpen()), onpointerdown: () => { wasOpen = isOpen(); }, onclick: toggle,
      },
      h('svg', { key: 'sign', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, SIGN),
      h('span', { key: 'tip', class: 'tip', 'aria-hidden': 'true' }, 'Multiplayer voice')),
  };
}
