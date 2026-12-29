// The phone room's popup (docs/spec/incantation/03-modules.md): the QR button beside Stop voice, and its popover with the
// switch, the warning, the link that joins as a QR code and as text, and who has joined, each with Remove. Every page of the
// room has this one: the voice page and the Brigade page, on this computer, on a phone and in the frame of Codex or
// Antigravity. It draws with the page's own `h` and `fill`, as text alone, and the QR code is a path from qr.js. Names are
// what each person typed. What a page says of itself:
//   inFrame   it is in an app's frame: it looks only while it is open, and has no Copy, as the frame's clipboard is refused.
//   popOut    in that frame, opens the page in the browser, which alone renews and erases (GRIM-514).
//   isPhone   it is on a phone of the room, so off, renew and erase end this page's own line too.
//   chatList  on the voice page: makes the popup's second list, of the chats in the voice room (chat-list.js).
//   room      the Brigade page's words for it, and its own call.
function createMultiplayer(given) {
  'use strict';
  const { h, fill, render, onOpen, wisp, onWisp, popOut, isLive, inFrame = false, isPhone = false, room } = given;
  // On the Brigade page (`room`, GRIM-680) it is the same room under the page's own words: another call, and no group rules.
  const call = (tool, inputs, isPoll) => given.call(room && tool === 'voice_multiplayer' ? room.tool : tool, inputs, isPoll);
  const TITLE = room?.title ?? 'Multiplayer voice';
  // In a frame each call goes through the app, and a phone has few lines to the computer, so there the popup looks only while
  // it is open. The rest of the time a frame's button is lit from the page's own view (`isLive`), and a phone is in the room.
  const looksOpenOnly = inFrame || isPhone || room !== undefined;
  const isLit = () => (isOpen() || !looksOpenOnly ? state.isOn : isPhone || isLive?.() === true);

  const LOOK_MS = 5000;
  // The same reasons as PHONE_WHY_SAYS in ../mic-view.ts, which the replies use, in fewer words.
  const WHY = {
    public: 'Nobody can join. Mark this network Private in Windows settings, or use another network.',
    adapter: 'Nobody can join. The room needs one Wi-Fi or Ethernet network.',
    unread: 'Nobody can join yet. This computer did not say which network it is on, which can happen when it is busy. It is asked again every 30 seconds.',
    moved: 'Nobody can join. Go back to the network you turned the room on for, or turn it off and on to use this one.',
    unsupported: 'The room works on Windows, macOS and Linux.',
    port: 'Nobody can join. The phone port is in use.',
    expired: 'Nobody can join. The certificate has ended.',
    certificate: 'Nobody can join. The certificate could not be made or read.',
    renew: "Nobody can join. This computer's address changed, so the certificate needs renewing. Each phone then goes past the warning once more.",
  };
  /** The reasons that **Renew certificate** ends. */
  const RENEWS = ['expired', 'certificate', 'renew'];
  const SIGN = [
    h('rect', { x: 3.5, y: 3.5, width: 6.5, height: 6.5, rx: 1 }),
    h('rect', { x: 14, y: 3.5, width: 6.5, height: 6.5, rx: 1 }),
    h('rect', { x: 3.5, y: 14, width: 6.5, height: 6.5, rx: 1 }),
    h('path', { d: 'M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 18.5v2M18.5 14h2' }),
  ];

  // A name of S6.1: what the owner's display name and each person's name may hold.
  const NAME = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,31}$/u;

  let state = { isOn: false, joined: [], notices: [] }; // the newest answer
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
  const folds = new Set(); // what is open of **Share this room**, on a phone, and **About this room**
  let isErasing = false; // Erase was pressed once, and asks once more
  let done = ''; // what the last renew or erase did
  const NOT_RENEWED = 'Not renewed. The top of this window says what to do.';
  let hasCopied = false; // Copy just worked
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
  const chatList = given.chatList?.({ call, isOpen, redraw });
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
    state = { isOn: data.isOn, oneNetwork: data.oneNetwork === true, link: typeof data.link === 'string' ? data.link : undefined, code, why: WHY[data.why] ? data.why : undefined, owner, joined, controls: data.controls === true, steers: data.steers === true, isListLost: data.isListLost === true, hasName: data.hasName === true, certificate: Object.hasOwn(OWN_SAYS, data.certificate) ? data.certificate : undefined, notices: Array.isArray(data.notices) ? data.notices.filter(one => typeof one?.text === 'string' && typeof one?.next === 'string') : [] };
    // The field opens with the saved name, and keeps what the owner is typing.
    if (!isTyping) typed = owner ?? '';
    return true;
  }

  async function look() {
    const { data } = await call('voice_multiplayer', {}, true);
    if (!take(data)) return;
    if (done === NOT_RENEWED && state.notices.length === 0) done = '';
    redraw();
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
    if (take(data)) done = change.renew && data.renewed !== true && !isPhone ? NOT_RENEWED : `${says}${change.erase && state.hasName ? " Your own name's certificate files and settings entry stay." : ''}`;
    else said = typeof refused === 'string' ? refused : 'No answer came. It may have worked: open this again to see.';
    redraw();
  }

  /** A question that a press opened: into view, with the keyboard on its safe answer. */
  function toSafe() {
    const safe = document.getElementById('multiplayer-safe');
    safe?.scrollIntoView?.({ block: 'nearest' });
    safe?.focus?.();
  }

  /** A part that opens under its own line. */
  const fold = (id, title, inside) => h('section', { key: id, class: 'more' },
    h('button', { id: `multiplayer-${id}`, type: 'button', class: 'more-line', 'aria-expanded': String(folds.has(id)), onclick: () => { folds.delete(id) || folds.add(id); isErasing = false; redraw(); } }, title),
    folds.has(id) && h('div', { key: 'inside', class: 'more-inside' }, inside()));

  const line = (key, text) => h('p', { key, class: 'small soft' }, text);

  const press = (key, label, onclick, more) => h('button', { key, type: 'button', class: 'button', 'aria-disabled': busy || acting ? 'true' : undefined, onclick: () => busy || acting || onclick(), ...more }, label);

  const renewing = () => [
    isPhone && line('cuts', 'Renewing cuts this page off: load it again afterwards.'),
    press('renew', acting === 'renew' ? 'Renewing' : 'Renew certificate', () => act('renew', { renew: true }, isPhone ? `The computer is renewing it. Load this page again${state.hasName ? '. Only at the address do you go past the warning once more.' : ', and go past the warning once more.'}` : `Renewed. ${state.hasName ? 'Phones that joined by address go' : 'Each phone goes'} past the warning once more.`)),
  ];

  /** Why nothing listens, with the press that ends it. */
  const blocked = why => h('div', { key: 'blocked', class: 'blocked' },
    h('p', {}, WHY[why]),
    RENEWS.includes(why) && (state.controls ? renewing() : popOut ? press('popout', 'Renew in your browser', popOut) : h('p', {}, 'Open this page in your browser to renew it.')));

  /** Those of CERTIFICATE_SAYS in ../mic-view.ts for a link with the owner's own name, and for the address in its place. */
  const OWN_SAYS = {
    name: "No certificate warning should come. If one does, don't go past it.",
    fallback: 'Run your certificate tool first. This address shows a warning that the app never does. Use it only on your home network or its VPN.',
    elsewhere: 'The name does not lead here, so this link uses the address and shows a warning that the app never does. Go past it only on your home network or its VPN.',
  };
  const WAYS = { name: ', by name', address: ', by address' };

  /** The words of CERTIFICATE_SAYS in ../mic-view.ts. The last sentence is for the Brigade service's room alone (`steers`): no command gives the SHA-256 of a room that Codex or Antigravity hosts. */
  function certificateSays() {
    const { certificate, oneNetwork, steers } = state;
    if (certificate === 'name') return OWN_SAYS.name;
    return (OWN_SAYS[certificate] ?? "The phone's browser shows a certificate warning the first time, and again " + (oneNetwork ? 'each time the room is turned on' : 'about once a week') + '. Go past it only on your home network or its VPN.') + (steers ? ' To be sure, compare its SHA-256 with the one /incantation phones gives in a Claude Code chat.' : '');
  }

  /** What someone may want to know, and the presses that few need: one tap away. */
  function about() {
    const { isOn, why, oneNetwork, controls, hasName, joined } = state;
    return [
      isPhone && room && line('provider', "What you write and press here goes to the lead, its members and their AI providers, with your name and this phone's."),
      line('certificate', certificateSays()),
      line('stay', oneNetwork ? `The room stops when this computer leaves the network or Grimoire restarts.${hasName || joined.some(({ way }) => way === 'name') ? ' Phones that joined by name stay paired, for up to 90 days unused, until you press Remove.' : ''}` : 'Phones stay paired while the room is off, for up to 90 days unused, until you press Remove.'),
      !isPhone && line('name', 'People who join see your name until you clear it.'),
      isPhone && isOn && ownerName(),
      controls && isOn && !RENEWS.includes(why) && renewing(),
      controls && (isErasing
        ? h('div', { key: 'sure', role: 'group', 'aria-labelledby': 'erase-sure' },
          h('p', { id: 'erase-sure', class: 'small' }, `The room turns off, and each phone joins again${isPhone ? ', this one too' : ''}.`),
          h('div', { class: 'row' },
            press('yes', 'Erase it', () => act('erase', { erase: true }, "Erased. Clear this site's data in each phone's browser too."), { class: 'button remove' }),
            press('no', 'Keep it', () => { isErasing = false; redraw(); }, { id: 'multiplayer-safe' })))
        : press('erase', acting === 'erase' ? 'Erasing' : 'Erase phones, names and certificate', () => { isErasing = true; done = ''; redraw(); toSafe(); }, { class: 'button remove' })),
      inFrame && popOut && press('popout', 'Renew or erase in your browser', popOut),
    ];
  }

  /** The page that a phone opens: the Brigade page from the Brigade page, where nothing asks for a mic, and else the voice page. */
  const address = () => (state.link ? `${state.link}${room ? room.path : 'voice'}` : undefined);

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
      h('p', { class: 'small' }, 'Scan it, or open the link on the phone. ' + (OWN_SAYS[state.certificate] ?? "Go past the browser's warning only on your home network or its VPN.")),
      h('div', { class: 'address' },
        h('input', {
          key: 'link', class: 'find', type: 'text', readonly: true, autocomplete: 'off', value: link, translate: 'no', 'aria-label': 'The link that joins',
          // The whole link at once, for a clipboard that takes nothing from Copy, and for an app's frame, which has no Copy.
          onfocus: event => event.target.select(), onclick: event => event.target.select(),
        }),
        !inFrame && h('button', { key: 'copy', type: 'button', class: 'text-button', onclick: copy }, hasCopied ? 'Copied' : 'Copy')),
      state.code && h('p', { key: 'join-code', class: 'join-code small soft' }, 'Or type the code: ', h('span', { class: 'line', translate: 'no' }, state.code)));
  }

  // The phone of the Joined rows: the same drawn sign as a phone's line in What was said (I34).
  const PHONE = 'M5.2 1.6h5.6a1 1 0 0 1 1 1v10.8a1 1 0 0 1-1 1H5.2a1 1 0 0 1-1-1V2.6a1 1 0 0 1 1-1M7 12.2h2';

  /** Who has joined (S4.6): each phone on a row with its person, its own name and Remove. */
  function joinedList(joined) {
    const count = joined.filter(({ isUnsaved }) => isUnsaved !== true).length;
    return h('section', { key: 'joined', class: 'joined', 'aria-labelledby': 'joined-title' },
      h('h3', { id: 'joined-title' }, 'Joined', count > 0 && h('span', { class: 'count' }, String(count))),
      joined.length === 0
        ? [
          h('p', { key: 'none', class: 'none small soft' }, 'Nobody yet.'),
          !isPhone && h('p', { key: 'firewall', class: 'small soft' }, state.oneNetwork
            ? 'If a Mac asks about Node, allow it. That lets every Node program accept connections.'
            : 'If Windows asks about Node, allow Private networks only.'),
        ]
        : h('ul', { key: 'list', role: 'list' }, joined.map(({ person, phone, ref, mark, way, isYours, isUnsaved }) => {
          const isGoing = removing.has(ref);
          return h('li', { key: ref, class: isGoing ? 'going' : '' },
            h('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: PHONE })),
            h('div', { class: 'grow' },
              h('p', { class: 'who' }, h('span', { dir: 'auto' }, person)),
              h('p', { class: 'small soft device', dir: 'auto' }, phone, room && typeof mark === 'string' && ` (phone ${mark})`, WAYS[way]),
              isUnsaved === true && h('p', { key: 'unsaved', class: 'small warn', role: 'alert' }, 'Removed, but the list of phones could not be saved. Press Remove again, or a restart brings this phone back.'),
              isYours && h('p', { key: 'yours', id: 'multiplayer-yours', class: 'small' }, 'This is your phone. If you remove it, you have to join again with the new link.')),
            h('button', {
              key: 'remove', type: 'button', class: 'text-button remove', 'aria-label': `Remove ${person} on “${phone}”`, 'aria-describedby': isYours ? 'multiplayer-yours' : undefined,
              'aria-disabled': isGoing || busy ? 'true' : undefined, onclick: () => remove(ref),
            }, isGoing ? 'Removing' : 'Remove'));
        })),
      hasRemoved && h('p', { key: 'again', class: 'small soft' }, 'They can join again with the new link.'));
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
      nameSaid && h('p', { key: 'name-said', class: 'note small any warn', role: 'alert' }, nameSaid));

  function body() {
    const { isOn, link, why, joined, oneNetwork } = state;
    // A phone stays paired with the room off or blocked, so it can be removed there too.
    const people = ((isOn && !why) || joined.length > 0) && joinedList(joined);
    const canShare = isOn && !why && link;
    // Who can join, and what they can do then: before the room is turned on at the computer, and while someone can join.
    const isWarned = isOn ? !why : !isPhone;
    const caution = isWarned && h('p', { key: 'caution', id: 'multiplayer-caution', class: 'caution' }, 'Anyone with the link can join and do everything you can, commands on the computer included.');
    const alerts = [
      isOn && why && blocked(why),
      state.notices.map(({ text, next }) => h('div', { key: text, class: 'blocked' }, h('p', { class: 'any' }, text), h('p', { class: 'small any' }, `NEXT: ${next}`))),
      state.isListLost && h('p', { key: 'lost', class: 'blocked' }, 'The list of phones could not be read. Join again on each phone, with the link.'),
    ];
    return [
      h('div', { class: 'pop-head' },
        h('h2', { id: 'multiplayer-title' }, TITLE),
        h('button', {
          key: 'switch', type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(isOn), 'aria-labelledby': 'multiplayer-title',
          'aria-describedby': [isWarned && 'multiplayer-caution', isPhone && isOn && 'multiplayer-off', !isPhone && !isOn && oneNetwork && 'multiplayer-network'].filter(Boolean).join(' ') || undefined,
          'aria-disabled': isLocked() ? 'true' : undefined, onclick: flip,
        })),
      h('div', { class: 'pop-body' },
        // On a phone someone is in the room already, so who is there comes before how to share it.
        isPhone ? [
          isOn
            ? h('p', { key: 'phone-off', id: 'multiplayer-off', class: 'small soft' }, 'Turning it off disconnects this phone too.')
            : h('p', { key: 'phone-over', class: 'blocked', role: 'status' }, 'The room is off. Turn it on at the computer or over Remote Control.'),
          room && h('a', { key: 'way', class: 'button way', href: '/voice' }, 'Open Voice'),
          alerts,
          people,
          caution,
          canShare && fold('share', 'Share this room', code),
        ] : [
          caution,
          !isOn && h('p', { key: 'why', class: 'why' }, 'Join from your phone, or with other people.'),
          // Where no system marks a network Private, this line is the warning, before the press (docs/adr/0086).
          !isOn && oneNetwork && h('p', { key: 'one-network', id: 'multiplayer-network' }, 'Turn it on only on a network you trust, such as your home Wi-Fi.'),
          alerts,
          ownerName(),
          canShare && code(),
          people,
        ],
        chatList?.draw(),
        !room && groupRules(currentWisp()),
        fold('about', 'About this room', about),
        done && h('p', { key: 'done', class: 'small', role: 'status' }, done),
        said && h('p', { key: 'said', class: 'note small any warn', role: 'alert' }, said)),
      h('div', { class: 'pop-foot' }, h('button', { key: 'close', type: 'button', class: 'button', onclick: () => pop.hidePopover() }, 'Close')),
    ];
  }

  function place() {
    const at = document.getElementById('multiplayer-button')?.getBoundingClientRect();
    if (at) popover.placeBy(pop, at);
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
      folds.clear();
      done = '';
      chatList?.opened();
      redraw();
      look();
      chatList?.look();
    }
  });
  addEventListener('resize', () => isOpen() && place());
  setInterval(() => document.hidden || (looksOpenOnly && !isOpen()) || look(), LOOK_MS);
  if (chatList) setInterval(() => document.hidden || chatList.look(), LOOK_MS);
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
