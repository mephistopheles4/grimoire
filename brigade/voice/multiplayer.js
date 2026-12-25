// The phone room's popup (docs/spec/incantation/03-modules.md): the QR button beside Stop voice, and its popover with the
// switch, the warning, the link that joins as a QR code and as text, and who has joined, each with Remove. Every page of the
// room has this one: the voice page and the Brigade page, on this computer, on a phone and in the frame of Codex or
// Antigravity. It draws with the page's own `h` and `fill`, as text alone, and the QR code is a path from qr.js. Names are
// what each person typed. What a page says of itself:
//   inFrame   it is in an app's frame: it looks only while it is open, and has no Copy, as the frame's clipboard is refused.
//   popOut    in that frame, opens the page in the browser, which alone renews and erases (GRIM-514).
//   isPhone   it is on a phone of the room, so off, renew and erase end this page's own line too.
//   isVoiceOn and appName   the voice page's, for the list of chats: whether voice is on, and an app's name.
//   room      the Brigade page's words for it, and its own call.
function createMultiplayer(given) {
  'use strict';
  const { h, fill, render, onOpen, wisp, onWisp, popOut, isLive, isVoiceOn, appName, inFrame = false, isPhone = false, room } = given;
  // On the Brigade page (`room`, GRIM-680) it is the same room under the page's own words: another call, and no group rules.
  const call = (tool, inputs, isPoll) => given.call(room && tool === 'voice_multiplayer' ? room.tool : tool, inputs, isPoll);
  const TITLE = room?.title ?? 'Multiplayer voice';
  // In a frame each call goes through the app, and a phone has few lines to the computer, so there the popup looks only while
  // it is open. The rest of the time a frame's button is lit from the page's own view (`isLive`), and a phone is in the room.
  const looksOpenOnly = inFrame || isPhone || room !== undefined;
  const isLit = () => (isOpen() || !looksOpenOnly ? state.isOn : isPhone || isLive?.() === true);

  const LOOK_MS = 5000;
  // The same reasons as PHONE_WHY_SAYS in ../mic-view.ts, which the replies use.
  const WHY = {
    public: 'This network is not marked Private in Windows, so nothing listens. Mark it Private in Windows settings, or use another network.',
    adapter: 'The room needs one Wi-Fi or Ethernet network. Nothing listens.',
    unread: 'This computer did not say which network it is on, so nothing listens. It tries again by itself.',
    moved: 'This computer is not on the network you turned the room on for, so nothing listens. Go back to that network, or turn the room off and on to use it here.',
    unsupported: 'The room works on Windows, macOS and Linux.',
    port: 'The phone port is in use, so nothing listens.',
    expired: 'The phone certificate has ended, so nothing listens. Open this page in your browser and press Renew certificate there.',
    certificate: 'The phone certificate could not be made or read, so nothing listens. Open this page in your browser and press Renew certificate there.',
    renew: "This computer's address changed. Open this page in your browser and press Renew certificate there; each phone then goes past the warning once more.",
  };
  // The same, where the page itself renews.
  const WHY_HERE = {
    expired: 'The phone certificate has ended, so nothing listens. Press Renew certificate below.',
    certificate: 'The phone certificate could not be made or read, so nothing listens. Press Renew certificate below.',
    renew: "This computer's address changed. Press Renew certificate below; each phone then goes past the warning once more.",
  };
  const OFF_HERE = 'Turning it off disconnects this phone too. It is turned on again at the computer or over Remote Control.';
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
  let hasRemoved = false; // a Remove went through while this on lasts: the popup says they can join again (S4.6)
  let acting = ''; // 'renew' or 'erase', until the answer comes
  let isErasing = false; // Erase was pressed once, and asks once more
  let done = ''; // what the last renew or erase did
  let hasCopied = false; // Copy just worked
  let chats; // the newest list of chats, or none: voice is off or another page's
  let chatAsks = 0; // the asks for that list so far: only the newest one's answer counts
  let chatPress = ''; // the press on Add or Remove that has no answer yet
  let chatSaid = ''; // why the last one changed nothing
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
    const owner = typeof data.owner === 'string' && NAME.test(data.owner) ? data.owner : undefined;
    state = { isOn: data.isOn, oneNetwork: data.oneNetwork === true, link: typeof data.link === 'string' ? data.link : undefined, code, why: WHY[data.why] ? data.why : undefined, owner, joined, controls: data.controls === true, steers: data.steers === true, isListLost: data.isListLost === true };
    // The field opens with the saved name, and keeps what the owner is typing.
    if (!isTyping) typed = owner ?? '';
    return true;
  }

  async function look() {
    const { data } = await call('voice_multiplayer', {}, true);
    if (take(data)) redraw();
  }

  const NO_ANSWER = 'No answer came. It may have worked: look at the list in a moment.';

  /** Takes a list of chats, keeping only what the popup draws. */
  function takeChats(data) {
    if (!Array.isArray(data?.chats) || !Array.isArray(data.canJoin)) return false;
    const isText = value => typeof value === 'string';
    chats = {
      here: data.chats.filter(one => isText(one?.name)),
      canJoin: data.canJoin.filter(one => isText(one?.id) && isText(one.what)),
      why: Object.hasOwn(NO_ADD, data.why ?? '') ? data.why : undefined,
    };
    return true;
  }

  /** Looks at the chats, only while the popup is open and voice is on. A press under way brings the list itself. */
  async function lookChats() {
    if (room || !isOpen() || chatPress) return;
    if (!isVoiceOn?.()) return void (chats && ((chats = undefined), redraw()));
    const ask = ++chatAsks;
    const { data, refused } = await call('voice_chats', {}, true);
    if (ask !== chatAsks) return;
    if (!takeChats(data)) {
      if (typeof refused !== 'string') return;
      chats = undefined;
    }
    redraw();
  }

  /** **Add** or **Remove** on a chat: one at a time. The answer is the new list. */
  async function pressChat(key, inputs) {
    if (chatPress) return;
    chatPress = key;
    chatSaid = '';
    chatAsks++;
    redraw();
    const { data, refused } = await call('voice_chats', inputs);
    chatPress = '';
    const isTaken = takeChats(data);
    if (!isTaken) chatSaid = typeof refused === 'string' ? refused.replace(/^Refused: /, '').replace('\nNEXT: ', ' ') : NO_ANSWER;
    redraw();
    if (!isTaken) lookChats();
  }

  /** A phone's line ends with the room, so from there nothing turns it on again. */
  const isLocked = () => busy || state.why === 'unsupported' || (isPhone && !state.isOn);

  async function flip() {
    if (isLocked()) return;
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

  /** Renew or erase: one at a time, as the server takes them. */
  async function act(name, change, says = '') {
    if (busy || acting) return;
    acting = name;
    isErasing = false;
    said = '';
    done = '';
    redraw();
    const { data, refused } = await call('voice_multiplayer', change);
    acting = '';
    // A phone has its answer before the renewal, so only the computer's page can say how it went.
    if (take(data)) done = change.renew && data.renewed !== true && !isPhone ? 'The certificate was not renewed. Check this computer\'s network, then try again.' : says;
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
          h('p', { id: 'erase-sure', class: 'small' }, `Erase the joined phones, ${isPhone ? "the computer's" : 'your'} name and the certificate? The room turns off, and each phone joins again${isPhone ? ', this one too' : ''}.`),
          h('button', { key: 'yes', type: 'button', class: 'text-button remove', 'aria-disabled': off, onclick: () => act('erase', { erase: true }, "Erased. Clear this site's data in each phone's browser too.") }, 'Erase it'),
          h('button', { key: 'no', id: 'multiplayer-safe', type: 'button', class: 'text-button', onclick: () => { isErasing = false; redraw(); } }, 'Keep it'))
        : h('div', { key: 'acts', class: 'kept-row' },
          state.isOn && h('button', { key: 'renew', type: 'button', class: 'text-button', 'aria-disabled': off, onclick: () => act('renew', { renew: true }, isPhone ? 'The computer is renewing it. Load this page again, and go past the warning once more.' : 'Renewed. Each phone goes past the warning once more.') }, acting === 'renew' ? 'Renewing' : 'Renew certificate'),
          h('button', { key: 'erase', type: 'button', class: 'text-button remove', 'aria-disabled': off, onclick: () => { if (busy || acting) return; isErasing = true; done = ''; redraw(); toSafe(); } }, acting === 'erase' ? 'Erasing' : 'Erase saved data')),
      isPhone && !isErasing && !done && h('p', { key: 'phone-says', class: 'small soft' }, 'Renewing cuts this page off: load it again afterwards.'),
      done && h('p', { key: 'done', class: 'small soft', role: 'status' }, done));
  }

  /** The page that a phone opens: the Brigade page from the Brigade page, where nothing asks for a mic, and else the voice page. */
  const address = () => (state.link && room ? `${state.link}${room.path}` : state.link);

  /** The address with the join code after '#', which the phone's page reads and no request carries. */
  const joinLink = () => (state.code ? `${address()}#join=${state.code}` : address());

  /** Copies the link that joins; the button says so for two seconds. A clipboard that takes nothing leaves the link to select. */
  async function copy() {
    try {
      await navigator.clipboard.writeText(joinLink());
    } catch {
      return;
    }
    hasCopied = true;
    redraw();
    setTimeout(() => {
      hasCopied = false;
      redraw();
    }, 2000);
  }

  function code() {
    const link = joinLink();
    if (link !== qrFor) {
      qrFor = link;
      const modules = qrModules(link);
      qr = modules ? { size: modules.length + 8, path: qrPath(modules) } : { size: 0, path: '' };
    }
    return h('div', { key: 'code', class: 'code' },
      qr.size > 0 && h('svg', { key: 'qr', viewBox: `0 0 ${qr.size} ${qr.size}`, role: 'img', 'aria-label': 'QR code of the link below', 'shape-rendering': 'crispEdges' }, h('path', { d: qr.path, fill: '#000' })),
      // The warning's words are CERTIFICATE_SAYS in ../mic-view.ts. The last sentence is for the Brigade service's room alone (`steers`): no command gives the SHA-256 of a room that Codex or Antigravity hosts.
      h('p', { class: 'small' }, "Scan it with a phone's camera, or open this link there. The phone's browser shows a certificate warning the first time, and again " + (state.oneNetwork ? 'each time the room is turned on' : 'about once a week') + '. Go past it only on your home network or its VPN.' + (state.steers ? ' To be sure, compare its SHA-256 with the one /incantation phones gives in a Claude Code chat.' : '')),
      h('div', { class: 'address' },
        h('input', {
          key: 'link', class: 'find', type: 'text', readonly: true, autocomplete: 'off', value: link, translate: 'no', 'aria-label': 'The link that joins',
          // The whole link at once, for a clipboard that takes nothing from Copy, and for an app's frame, which has no Copy.
          onfocus: event => event.target.select(), onclick: event => event.target.select(),
        }),
        !inFrame && h('button', { key: 'copy', type: 'button', class: 'text-button', onclick: copy }, hasCopied ? 'Copied' : 'Copy')),
      state.code && h('p', { key: 'join-code', class: 'join-code small soft' }, 'Code, to type it: ', h('span', { class: 'line', translate: 'no' }, state.code)));
  }

  // The phone of the Joined rows: the same drawn sign as a phone's line in What was said (I34).
  const PHONE = 'M5.2 1.6h5.6a1 1 0 0 1 1 1v10.8a1 1 0 0 1-1 1H5.2a1 1 0 0 1-1-1V2.6a1 1 0 0 1 1-1M7 12.2h2';

  /** Who has joined (S4.6): each phone on a row with its person, its own name and Remove. */
  function joinedList(joined) {
    return h('section', { key: 'joined', class: 'joined', 'aria-labelledby': 'joined-title' },
      h('h3', { id: 'joined-title' }, 'Joined', joined.length > 0 && h('span', { class: 'count' }, String(joined.length))),
      joined.length === 0
        ? [
          h('p', { key: 'none', class: 'none small soft' }, 'Nobody yet. Each person who joins shows here with their name.'),
          h('p', { key: 'firewall', class: 'small soft' }, 'If this computer asks whether Node may accept connections, allow it. On Windows, allow Private networks only. On a Mac, this lets every Node program accept connections.'),
        ]
        : h('ul', { key: 'list', role: 'list' }, joined.map(({ person, phone, ref, mark }) => {
          const isGoing = removing.has(ref);
          return h('li', { key: ref, class: isGoing ? 'going' : '' },
            h('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: PHONE })),
            h('div', { class: 'grow' },
              h('p', { class: 'who' }, h('span', { dir: 'auto' }, person)),
              h('p', { class: 'small soft device', dir: 'auto' }, phone, room && typeof mark === 'string' && ` (phone ${mark})`)),
            h('button', {
              key: 'remove', type: 'button', class: 'text-button remove', 'aria-label': `Remove ${person} on “${phone}”`,
              'aria-disabled': isGoing || busy ? 'true' : undefined, onclick: () => remove(ref),
            }, isGoing ? 'Removing' : 'Remove'));
        })),
      hasRemoved && h('p', { key: 'again', class: 'small soft' }, 'They can join again with the new link.'),
      joined.length > 0 && !state.oneNetwork && h('p', { key: 'stay', class: 'small soft' }, 'They stay paired while the room is off, for up to 90 days unused, until you press Remove.'));
  }

  // Why nobody can be added, as `why` of voice_chats says it.
  const NO_ADD = {
    'no-service': 'Brigade is not running, so no chat can be added.',
    version: 'The Brigade service that runs is of another version, so no chat can be added. Restart Brigade.',
    late: 'Brigade did not answer, so who can join is not known. This looks again by itself.',
  };
  const CHAT_IS = { answering: 'answering', busy: 'busy', gone: 'can’t be reached' };
  /** The room has a voice for this many chats, the room chat among them. */
  const MAX_CHATS = 4;

  /** One chat on a row: its name, what it is, and the button that brings it in or sends it out. */
  function chatRow({ key, name, says, act, going, label, inputs }) {
    const isGoing = chatPress === key;
    return h('li', { key, class: isGoing ? 'going' : '' },
      h('div', { class: 'grow' },
        h('p', { class: 'who' }, h('span', { dir: 'auto' }, name)),
        h('p', { class: 'small soft device', dir: 'auto' }, says.filter(Boolean).join(' · '))),
      act && h('button', {
        key: 'act', type: 'button', class: `text-button${act === 'Remove' ? ' remove' : ''}`, 'aria-label': label,
        'aria-disabled': chatPress || !inputs ? 'true' : undefined, onclick: () => inputs && pressChat(key, inputs),
      }, isGoing ? going : act));
  }

  /** Who is in the voice room and who can join (incantation C122). */
  function chatList() {
    const { here, canJoin, why } = chats;
    const isFull = here.filter(one => one.is !== 'gone').length >= MAX_CHATS;
    const app = one => appName?.(one.app) ?? 'another app';
    return h('section', { key: 'chats', class: 'joined chats', 'aria-labelledby': 'chats-title' },
      h('h3', { id: 'chats-title' }, 'Chats', h('span', { class: 'count' }, String(here.length))),
      h('ul', { key: 'here', role: 'list' }, here.map((one, n) => chatRow({
        key: `in ${one.name}`, name: one.name, says: [one.what, app(one), Object.hasOwn(CHAT_IS, one.is ?? '') && CHAT_IS[one.is]],
        ...(n > 0 && one.is !== 'gone' && { act: 'Remove', going: 'Removing', label: `Remove ${one.name} from the voice room`, inputs: { remove: one.name } }),
      }))),
      h('p', { key: 'who-hears', class: 'small soft' }, "What is said here goes to each chat's AI provider, and may also reach devices and browsers signed in to that account."),
      h('h3', { key: 'can-title', id: 'can-join-title', class: 'can-join' }, 'Can join'),
      why
        ? h('p', { key: 'why', class: 'none small soft' }, NO_ADD[why])
        : canJoin.length === 0
          ? h('p', { key: 'nobody', class: 'none small soft' }, 'No other chat can join now.')
          : h('ul', { key: 'can', role: 'list', 'aria-labelledby': 'can-join-title' }, canJoin.map(one => chatRow({
            key: `can ${one.id}`, name: one.what, says: [app(one)], act: 'Add', going: 'Adding', label: `Add ${one.what} to the voice room`, inputs: isFull ? undefined : { add: one.id },
          }))),
      isFull && canJoin.length > 0 && h('p', { key: 'full', class: 'small soft' }, 'Three chats are in. Remove one to add another.'),
      chatSaid && h('p', { key: 'chat-said', class: 'note small any warn', role: 'alert' }, chatSaid));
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
        })));
  }

  /** The display name of the person at the computer (S6.8.1). */
  const ownerName = () =>
    h('div', { key: 'owner', class: 'owner' },
      h('label', { for: 'owner-name' }, isPhone ? 'Name of the person at the computer' : 'Your name'),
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
      h('p', { class: 'small soft' }, isPhone ? "Everyone in the room sees it beside what the computer's microphone hears." : 'People who join see this name until you clear it.'),
      nameSaid && h('p', { key: 'name-said', class: 'note small any warn', role: 'alert' }, nameSaid));

  function body() {
    const { isOn, link, why, joined, oneNetwork } = state;
    const w = currentWisp();
    const familiarName = typeof w?.name === 'string' && w.name.length > 0 ? w.name : 'Wisp';
    return [
      h('div', { class: 'pop-head' },
        h('h2', { id: 'multiplayer-title' }, TITLE),
        h('button', {
          key: 'switch', type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(isOn), 'aria-labelledby': 'multiplayer-title',
          'aria-describedby': !isOn && oneNetwork ? 'multiplayer-caution multiplayer-network' : 'multiplayer-caution', 'aria-disabled': isLocked() ? 'true' : undefined, onclick: flip,
        })),
      h('div', { class: 'pop-body' },
        // The up-front notice, in one plain line (incantation C56).
        h('p', { key: 'caution', id: 'multiplayer-caution', class: 'caution' },
          `Anyone with the link who can reach this computer can join, and anyone who joins can do everything you can: talk to ${familiarName}, which can run commands on the computer${state.steers ? ', and steer every lead and member on the Brigade page' : ''}.`),
        isPhone && isOn && h('p', { key: 'phone-off', class: 'small soft' }, OFF_HERE),
        isPhone && !isOn && h('p', { key: 'phone-over', class: 'blocked', role: 'status' }, 'The room is off, and this phone with it. Turn it on again at the computer or over Remote Control.'),
        state.isListLost && h('p', { key: 'lost', class: 'blocked' }, 'The list of joined phones could not be read, so it starts empty. Join again on each phone, with the link.'),
        // Where no system marks a network Private, this line is the warning, before the press (docs/adr/0086).
        !isOn && !isPhone && oneNetwork && h('p', { key: 'one-network', id: 'multiplayer-network', class: 'why' },
          'Turn it on only on a network you trust, such as your home Wi-Fi. It stops when this computer leaves that network or Grimoire restarts.'),
        !isOn && !isPhone && h('p', { key: 'why', class: 'why' }, 'Turn it on to talk to the chat from your phone in another room, or to work on it together with people in the same place.'),
        isOn && why && h('p', { key: 'blocked', class: 'blocked' }, (state.controls && WHY_HERE[why]) || WHY[why]),
        // On a phone the link comes first: that is what someone there opens this for.
        !isPhone && ownerName(),
        isOn && !why && link && code(),
        // A phone stays paired with the room off or blocked, so it can be removed there too.
        ((isOn && !why) || joined.length > 0) && joinedList(joined),
        !room && chats && isVoiceOn?.() && chatList(),
        isPhone && isOn && ownerName(),
        !room && groupRules(w),
        state.controls && keptData(),
        inFrame && popOut && h('div', { key: 'popout', class: 'kept' },
          h('p', { class: 'small soft' }, 'Renewing the certificate and erasing saved data are on this page in your browser.'),
          h('button', { type: 'button', class: 'text-button', onclick: () => popOut() }, 'Open in your browser')),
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
      done = '';
      chatSaid = '';
      redraw();
      look();
      lookChats();
    }
  });
  addEventListener('resize', () => isOpen() && place());
  setInterval(() => document.hidden || (looksOpenOnly && !isOpen()) || look(), LOOK_MS);
  setInterval(() => document.hidden || lookChats(), LOOK_MS);
  if (!looksOpenOnly) look();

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
