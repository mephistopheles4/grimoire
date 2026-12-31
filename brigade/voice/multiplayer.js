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
  const call = async (tool, inputs, isPoll) => {
    if (!isPoll) presses++;
    const answer = await given.call(room && tool === 'voice_multiplayer' ? room.tool : tool, inputs, isPoll);
    // A refusal marks its next step with NEXT:, for a model and a terminal. A person reads the two as sentences.
    return typeof answer?.refused === 'string' ? { ...answer, refused: answer.refused.replace(/\s*NEXT: /g, ' ') } : answer;
  };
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
  /**
   * The way in over Tailscale (GRIM-505), by its state. `{name}` is the computer's name there.
   */
  const AWAY = {
    missing: "Tailscale isn't on this computer. Install it here and on your phone, and sign in to the same account on both.",
    signedOut: 'Tailscale is signed out on this computer. Open it and sign in.',
    stopped: 'Tailscale is off on this computer. Open it and connect.',
    approval: "This computer isn't approved in your Tailscale network yet. Ask whoever runs that network. If that is you, approve it on Tailscale's site.",
    otherUser: 'Another account on this computer is using Tailscale. Sign out of Tailscale there first.',
    old: 'This Tailscale is too old. Update it, then come back.',
    ask: 'Phones will open this computer as {name}.',
    enable: "Tailscale wants your OK for secure pages. Press Enable on its page, then come back. If it doesn't let you, ask whoever runs your Tailscale network.",
    rights: 'Tailscale takes this from an administrator only. An administrator of this computer runs this once in a terminal.',
    port: "Another Tailscale route on this computer uses the room's port. End that route, or set another phonePort in Brigade's settings. With another port, phones that joined at home join again.",
    funnelPort: "Tailscale can open the room's port to the internet, so the room doesn't use it. Set another phonePort in Brigade's settings. Phones that joined at home then join again.",
    starting: 'Getting the certificate. The first time takes up to a minute.',
    up: 'Turn on Tailscale on the phone, then scan this or open the link. It works at home too.',
    unseen: "Tailscale took the link, but it doesn't open from this computer. Try it on the phone, with Tailscale on. If it doesn't open there either, update Tailscale and restart it.",
    silent: "Tailscale isn't answering. Open it and see that it runs.",
    refused: 'Tailscale refused this. Open it and look for a message, then try again.',
  };
  /** What a yes to the name costs, said where the person decides, and what the administrator's command does. */
  const AWAY_COSTS = {
    name: "The name goes on a public list for good, your network's name with it. That lets nobody in. To use another name, rename this computer in Tailscale first.",
    strict: "On a phone that joins, other pages at this full name that don't use https stop opening for 90 days. By the computer's short name they still open.",
    reach: 'Every device in your Tailscale network can then open the join page. The yes counts for Claude Code, Codex and Antigravity, until you press Stop using Tailscale.',
    rights: "After it, every program you run can change Tailscale's settings. The same administrator undoes it with:",
  };
  const DOWNLOAD = 'https://tailscale.com/download';
  /** Tailscale's own page for a state, with the words of its link. */
  const AWAY_PAGES = { missing: ['Get Tailscale', DOWNLOAD], old: ['Get the update', DOWNLOAD], approval: ["Open Tailscale's site", 'https://login.tailscale.com/admin/machines'] };
  /** The states with a link that a phone can open, and those that wait for nobody. */
  const IS_AWAY_OPEN = ['up', 'unseen'];
  const GOES_ON = ['starting', ...IS_AWAY_OPEN];
  /** An open popup asks Tailscale afresh for 5 minutes, counted in looks, while a step of the person's is due. */
  const FRESH_LOOKS = 60;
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
  let turning = ''; // what the switch is doing, from its press until the answer: it can take seconds (GRIM-856)
  let turned = ''; // what a screen reader hears of how that ended
  let notTurned = ''; // why the switch's press did not go through, said under it
  let presses = 0; // how many changes were sent, so a look sent before one says nothing after it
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
  let hasCopied = ''; // what Copy just copied
  let notOpened; // why the last Open at home did not open it: that answer alone says so, and the link goes on waiting
  let freshLooks = 0; // how many more looks ask Tailscale afresh
  let codes = new Map(); // the QR codes last drawn, by link: two at most, one for each way in

  const pop = document.createElement('div');
  pop.setAttribute('id', 'multiplayer');
  pop.setAttribute('class', 'pop');
  pop.setAttribute('popover', '');
  pop.setAttribute('tabindex', '-1');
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

  /** The way over Tailscale in an answer: its state, or `refused` for one that this page doesn't know, and texts alone. An app's frame gets no more than the state until there is a link. */
  function awayOf(away) {
    if (typeof away?.state !== 'string') return undefined;
    const texts = Object.fromEntries(['name', 'link', 'code', 'command'].filter(key => typeof away[key] === 'string').map(key => [key, away[key]]));
    // Open with no link to open is no state either.
    const isKnown = Object.hasOwn(AWAY, away.state) && !(IS_AWAY_OPEN.includes(away.state) && texts.link === undefined);
    return { ...texts, state: isKnown ? away.state : 'refused', enable: typeof away.enable === 'string' && away.enable.startsWith('https://login.tailscale.com/') ? away.enable : undefined };
  }

  /** Takes an answer of the service's, keeping only what the popup draws. */
  function take(data) {
    if (typeof data?.isOn !== 'boolean') return false;
    const joined = Array.isArray(data.joined) ? data.joined.filter(one => typeof one?.person === 'string' && typeof one?.phone === 'string' && typeof one?.ref === 'string') : [];
    const code = typeof data.code === 'string' && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(data.code) ? data.code : undefined;
    const owner = typeof data.owner === 'string' && NAME.test(data.owner) ? data.owner : undefined;
    state = { isOn: data.isOn, oneNetwork: data.oneNetwork === true, link: typeof data.link === 'string' ? data.link : undefined, code, why: WHY[data.why] ? data.why : undefined, owner, joined, away: awayOf(data.away), isHomeWaiting: data.isHomeWaiting === true, controls: data.controls === true, steers: data.steers === true, isListLost: data.isListLost === true, hasName: data.hasName === true, certificate: Object.hasOwn(OWN_SAYS, data.certificate) ? data.certificate : undefined, notices: Array.isArray(data.notices) ? data.notices.filter(one => typeof one?.text === 'string' && typeof one?.next === 'string') : [] };
    // The field opens with the saved name, and keeps what the owner is typing.
    if (!isTyping) typed = owner ?? '';
    return true;
  }

  async function look() {
    // While a press is under way its answer is the one that counts.
    if (busy || acting || removing.size > 0) return;
    const isFresh = isOpen() && freshLooks > 0 && state.isOn && state.controls && state.away && !GOES_ON.includes(state.away.state);
    if (isFresh) freshLooks--;
    const before = presses;
    // `again` asks Tailscale only while this way in is on offer: another page may have stopped it since.
    const { data } = await call('voice_multiplayer', isFresh ? { away: 'again' } : {}, true);
    // An answer older than a press would undo, on the page, what the press did.
    if (before !== presses || !take(data)) return;
    if (done === NOT_RENEWED && state.notices.length === 0) done = '';
    // Not when the popup itself has the keyboard, as it does from its opening.
    const isInside = document.activeElement !== pop && pop.contains(document.activeElement);
    redraw();
    if (isInside) toStep();
  }

  /** A phone's line ends with the room, so from there nothing turns it on again. */
  const isLocked = () => busy || state.why === 'unsupported' || (isPhone && !state.isOn);

  async function flip() {
    if (isLocked()) return;
    busy = true;
    said = '';
    notTurned = '';
    turned = '';
    turning = state.isOn ? 'Turning off' : 'Turning on';
    redraw();
    const { data, refused } = await call('voice_multiplayer', { isOn: !state.isOn });
    busy = false;
    turning = '';
    if (take(data)) turned = state.isOn ? (isShut() && state.why ? WHY[state.why] : 'It is on.') : 'It is off.';
    else notTurned = typeof refused === 'string' ? refused : 'No answer came. It may have worked: open this again to see.';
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

  /** One press about the ways in: Tailscale's, or the link at home after a restart. */
  async function change(inputs, says = '') {
    if (busy || acting) return;
    busy = true;
    said = '';
    done = '';
    notOpened = undefined;
    // The switch is done with: why the link at home is closed is no word on the next step.
    turned = '';
    freshLooks = FRESH_LOOKS;
    redraw();
    const { data, refused } = await call('voice_multiplayer', inputs);
    busy = false;
    if (take(data)) {
      done = says;
      if (inputs.home && state.isHomeWaiting) notOpened = state.why;
    }
    else said = typeof refused === 'string' ? refused : 'No answer came. It may have worked: open this again to see.';
    redraw();
    toStep(inputs.home && 'multiplayer-home-step');
  }

  /** Where the keyboard was on a step that went, it goes to what stands there now: at `first`, if that is there. */
  function toStep(first) {
    // Safari gives the popup itself the focus when a button in it is pressed.
    if (isOpen() && (document.activeElement === pop || !pop.contains(document.activeElement))) ((first && document.getElementById(first)) || document.getElementById('multiplayer-step'))?.focus?.();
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

  const isAway = ({ way }) => way === 'tailscale';
  /** The computer's name was accepted: phones come over Tailscale, or did. */
  const wasAccepted = () => GOES_ON.includes(state.away?.state) || state.joined.some(isAway);
  const isMineAway = () => isPhone && state.joined.some(one => one.isYours && isAway(one));
  /** Who goes past the certificate warning once more after a renewal: nobody over Tailscale, where none ever shows. */
  const warnedAgain = () => (state.hasName ? 'Phones that joined by address go' : wasAccepted() ? 'Each phone that joined at home goes' : 'Each phone goes');

  /** The way to the browser from an app's frame; where the page can't open it, the words alone. */
  const inBrowser = (label, says) => (popOut ? press('popout', label, popOut) : h('p', { key: 'popout', class: 'small' }, says));

  const renewing = () => [
    isPhone && line('cuts', 'Renewing cuts this page off: load it again afterwards.'),
    press('renew', acting === 'renew' ? 'Renewing' : 'Renew certificate', () => act('renew', { renew: true }, isPhone ? `The computer is renewing it. Load this page again${isMineAway() ? '.' : state.hasName ? '. Only at the address do you go past the warning once more.' : ', and go past the warning once more.'}` : `Renewed. ${warnedAgain()} past the warning once more.`)),
  ];

  /** Where the keyboard goes in the part for the link at home. With no way over Tailscale, its button is the step (`links`). */
  const stepAtHome = () => (state.away ? { id: 'multiplayer-home-step', tabindex: '-1' } : {});

  /** Why nothing listens, with the press that ends it. */
  const blocked = why => h('div', { key: 'blocked', ...stepAtHome(), class: 'blocked' },
    h('p', {}, (isAwayOpen() ? WHY[why].replace(/^Nobody can join( yet)?\./, 'The link at home is closed.') : WHY[why]).replace('Each phone then goes', () => (wasAccepted() ? 'Each phone that joined at home then goes' : 'Each phone then goes'))),
    RENEWS.includes(why) && (state.controls ? renewing() : inBrowser('Renew in your browser', 'Open this page in your browser to renew it.')));

  /** Those of CERTIFICATE_SAYS in ../mic-view.ts for a link with the owner's own name, and for the address in its place. */
  const OWN_SAYS = {
    name: "No certificate warning should come. If one does, don't go past it.",
    fallback: 'Run your certificate tool first. This address shows a warning that the app never does. Use it only on your home network or its VPN.',
    elsewhere: 'The name does not lead here, so this link uses the address and shows a warning that the app never does. Go past it only on your home network or its VPN.',
  };
  const WAYS = { name: ', by name', address: ', by address', tailscale: ', over Tailscale' };

  /** The words of CERTIFICATE_SAYS in ../mic-view.ts. The last sentence is for the Brigade service's room alone (`steers`): no command gives the SHA-256 of a room that Codex or Antigravity hosts. */
  function certificateSays() {
    const { certificate, oneNetwork, steers } = state;
    if (certificate === 'name') return OWN_SAYS.name;
    return (OWN_SAYS[certificate] ?? "The phone's browser shows a certificate warning the first time, and again " + (oneNetwork ? 'each time the room is turned on' : 'about once a week') + '. Go past it only on your home network or its VPN.') + (steers ? ' To be sure, compare its SHA-256 with the one /incantation phones gives in a Claude Code chat.' : '');
  }

  /** What someone may want to know, and the presses that few need: one tap away. */
  function about() {
    const { isOn, why, oneNetwork, controls, hasName, joined, away } = state;
    const isKept = hasName || joined.some(({ way }) => way === 'name');
    return [
      isAwayOpen() && controls && [
        isMineAway() && line('cuts-off', 'This phone came over Tailscale, so stopping disconnects it.'),
        h('div', { key: 'stop-row', class: 'row' }, stopButton()),
      ],
      isPhone && room && line('provider', "What you write and press here goes to that lead or chat, its members and their AI providers, with your name and this phone's."),
      isAwayOpen() && line('away-certificate', 'The Tailscale link never shows a certificate warning. If one comes, close it and turn on Tailscale.'),
      line('certificate', `${away ? 'At home: ' : ''}${certificateSays()}`),
      line('stay', oneNetwork ? `${away ? 'The link at home closes' : 'The room stops'} when this computer leaves the network or Grimoire restarts.${GOES_ON.includes(away?.state) ? ' The Tailscale link comes back by itself.' : away && away.state !== 'ask' ? ' If you said yes to the Tailscale link, it comes back by itself.' : ''}${isKept || wasAccepted() ? ` Phones that joined ${[isKept && 'by name', wasAccepted() && 'over Tailscale'].filter(Boolean).join(' or ')} stay paired, for up to 90 days unused, until you press Remove.` : ''}` : 'Phones stay paired while the room is off, for up to 90 days unused, until you press Remove.'),
      !isPhone && line('name', 'People who join see your name until you clear it.'),
      isPhone && isOn && ownerName(),
      controls && isOn && (state.isHomeWaiting || !RENEWS.includes(why)) && renewing(),
      controls && (isErasing
        ? h('div', { key: 'sure', role: 'group', 'aria-labelledby': 'erase-sure' },
          h('p', { id: 'erase-sure', class: 'small' }, `The room turns off, and each phone joins again${isPhone ? ', this one too' : ''}.${wasAccepted() ? ' Tailscale keeps its certificate for this computer, and the name stays public.' : ''}`),
          h('div', { class: 'row' },
            press('yes', 'Erase it', () => act('erase', { erase: true }, "Erased. Clear this site's data in each phone's browser too."), { class: 'button remove' }),
            press('no', 'Keep it', () => { isErasing = false; redraw(); }, { id: 'multiplayer-safe' })))
        : press('erase', acting === 'erase' ? 'Erasing' : 'Erase phones, names and certificate', () => { isErasing = true; done = ''; redraw(); toSafe(); }, { class: 'button remove' })),
      inFrame && popOut && press('popout', 'Renew or erase in your browser', popOut),
    ];
  }

  /**
   * The page that a phone opens: the Brigade page from the Brigade page, where nothing asks for a mic, and else the voice
   * page. The join code stands after '#', which the phone's page reads and no request carries.
   */
  const joinLink = ({ link, code }) => `${link}${room ? room.path : 'voice'}${code ? `#join=${code}` : ''}`;

  /** Copies a text; its button says so for two seconds. A clipboard that takes nothing leaves the text to select. */
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    hasCopied = text;
    redraw();
    setTimeout(() => {
      hasCopied = '';
      redraw();
    }, 2000);
  }

  const copier = (what, text) => !inFrame && h('button', { key: 'copy', type: 'button', class: 'text-button', 'aria-label': `${hasCopied === text ? 'Copied' : 'Copy'} ${what}`, onclick: () => copy(text) }, hasCopied === text ? 'Copied' : 'Copy');

  /** A command to take along, whole: its end matters as much as its start. */
  const command = (key, what, text) => h('div', { key, class: 'address' }, h('code', { key: 'text', class: 'line', translate: 'no' }, text), copier(what, text));

  /** The link to take along, on one line. */
  const taken = (key, what, text) => h('div', { key, class: 'address' },
    h('input', {
      key: 'text', class: 'find', type: 'text', readonly: true, autocomplete: 'off', value: text, translate: 'no', 'aria-label': `T${what.slice(1)} that joins`,
      // The whole text at once, for a clipboard that takes nothing from Copy, and for an app's frame, which has no Copy.
      onfocus: event => event.target.select(), onclick: event => event.target.select(),
    }),
    copier(what, text));

  /** The code to scan, the link and the join code of one way in, with what to know before opening it. */
  function code(way, says, what, id = 'multiplayer-step') {
    const link = joinLink(way);
    if (!codes.has(link)) {
      const modules = qrModules(link);
      codes = new Map([...codes].slice(-1)).set(link, modules ? { size: modules.length + 8, path: qrPath(modules) } : { size: 0, path: '' });
    }
    const qr = codes.get(link);
    return h('div', { key: 'code', id, tabindex: '-1', class: 'code' },
      qr.size > 0 && h('svg', { key: 'qr', viewBox: `0 0 ${qr.size} ${qr.size}`, role: 'img', 'aria-label': `QR code of ${what} below`, 'shape-rendering': 'crispEdges' }, h('path', { d: qr.path, fill: '#000' })),
      h('p', { class: 'small' }, says),
      taken('link', what, link),
      way.code && h('p', { key: 'join-code', class: 'join-code small soft' }, 'Or type the code: ', h('span', { class: 'line', translate: 'no' }, way.code)));
  }

  // --- the two ways in: at home, and away from home over Tailscale (GRIM-505) ---

  const isAwayOpen = () => state.isOn && IS_AWAY_OPEN.includes(state.away?.state) && state.away.link !== undefined;
  const isHomeOpen = () => state.isOn && !state.why && !state.isHomeWaiting && state.link !== undefined;
  /** Nobody can join by any way. */
  const isShut = () => (state.why !== undefined || state.isHomeWaiting) && !isAwayOpen();

  /** Beside the Tailscale link its words are of this link alone, or they would read as leave to go past a warning there. */
  const homeCode = () => code(state, 'Scan it, or open the link on the phone. ' + (OWN_SAYS[state.certificate] ?? (state.away ? 'This link shows a certificate warning. Go past it only' : "Go past the browser's warning only") + ' on your home network or its VPN.'), state.away ? 'the home link' : 'the link', stepAtHome().id);

  /** Why Open at home did not open it, with the press still there. Nothing tries again by itself, and no word of off and on, which would cut the phones on Tailscale. */
  const notOpenedSays = why => (why === 'moved'
    ? 'The link at home did not open. This computer may have changed networks. On the one you want to use, press Open at home again.'
    : WHY[why].replace(/^Nobody can join( yet)?\./, 'The link at home did not open.').replace(' It is asked again every 30 seconds.', ''));

  /** The link at home, or why it is closed: with the other way open, the reason speaks of this link alone. */
  function atHome() {
    if (state.isHomeWaiting) return h('div', { key: 'waiting', ...stepAtHome(), class: 'blocked' },
      h('p', { key: 'why', role: 'status' }, notOpened ? notOpenedSays(notOpened) : 'The link at home is closed since the restart.'),
      // As beside the switch while it is off (docs/adr/0086): after a restart nobody has said that this network is trusted.
      state.controls && state.oneNetwork && h('p', { key: 'home-network', id: 'multiplayer-home-network', class: 'small' }, 'This opens it on the network the computer is on now. Do that only on a network you trust.'),
      state.controls ? press('open-home', 'Open at home', () => change({ home: true }), { 'aria-describedby': state.oneNetwork ? 'multiplayer-home-network' : undefined }) : inBrowser('Open it in your browser', 'Open this page in your browser to open it.'));
    return state.why ? blocked(state.why) : state.link && homeCode();
  }

  const outside = (label, href) => h('a', { key: 'outside', class: 'button', href, target: '_blank', rel: 'noreferrer' }, label);

  /** What a Stop leaves: the name is public once it was used. Before a yes there is nothing to say, and some answers do not tell. */
  const stopSays = () => (wasAccepted()
    ? "Stopped. The name in this computer's Tailscale links stays public. Phones that joined over Tailscale stay in the list until you press Remove."
    : ['missing', 'ask'].includes(state.away?.state) ? '' : 'Stopped. If this computer had a Tailscale link, the name in it stays public.');

  const stopButton = (label = 'Stop using Tailscale') => press('stop', label, () => change({ away: 'stop' }, stopSays()));

  /** What stands under a state's words: its next step. */
  function awaySteps({ state: now, name, enable, command: given }) {
    const isLate = freshLooks === 0 && !GOES_ON.includes(now) && now !== 'ask';
    return [
      now === 'ask' && [line('reach', AWAY_COSTS.reach), line('public', AWAY_COSTS.name), line('strict', AWAY_COSTS.strict)],
      now === 'rights' && given && [
        command('command', 'the command', given),
        line('undo-says', AWAY_COSTS.rights),
        command('undo', 'the command that undoes it', given.replace(/--operator=.*$/, '--operator=')),
      ],
      h('div', { key: 'steps', class: 'row' },
        now === 'ask' && name && press('yes', 'Use this name', () => change({ away: { name } }), { class: 'button main' }),
        now === 'enable' && enable && outside("Open Tailscale's page", enable),
        AWAY_PAGES[now] && outside(...AWAY_PAGES[now]),
        (now === 'refused' || isLate) && press('again', 'Try again', () => change({ away: 'look' })),
        now === 'ask' || now === 'missing' ? stopButton('Not now') : stopButton()),
    ];
  }

  function awayFromHome() {
    const { away } = state;
    if (isAwayOpen()) return code(away, AWAY[away.state], 'the Tailscale link');
    // An app's frame gets no name, command or consent link, so those three steps are for the browser.
    const isBare = !state.controls && ['ask', 'enable', 'rights'].includes(away.state);
    const [before, after] = AWAY[away.state].split('{name}');
    return h('div', { key: 'away', id: 'multiplayer-step', tabindex: '-1', class: 'blocked step' },
      h('p', { role: 'status' }, isBare ? 'There is one more step.' : [before, after !== undefined && [h('strong', { key: 'name', translate: 'no' }, away.name ?? 'its Tailscale name'), after]]),
      state.controls ? awaySteps(away) : away.state !== 'starting' && inBrowser('Set it up in your browser', 'Open this page in your browser to set it up.'));
  }

  /** The link of the room: at home, with a press for the way over Tailscale, or else that one, which works at home too, with the link at home behind a line of its own. */
  function links() {
    if (!state.away) return [
      isHomeOpen() && homeCode(),
      state.why !== 'unsupported' && (state.controls ? press('use-away', 'Use away from home', () => change({ away: 'look' }), { id: 'multiplayer-step' }) : inBrowser('Use away from home: set it up in your browser', 'To use it away from home, open this page in your browser.')),
    ];
    return [
      awayFromHome(),
      (state.why || state.isHomeWaiting || state.link) && fold('home', 'Someone here without Tailscale?', () => [
        isHomeOpen() && line('home-says', 'This link needs no app. It works only on your home network or its VPN.'),
        atHome(),
      ]),
    ];
  }

  // The phone of the Joined rows: the same drawn sign as a phone's line in What was said (I34).
  const PHONE = 'M5.2 1.6h5.6a1 1 0 0 1 1 1v10.8a1 1 0 0 1-1 1H5.2a1 1 0 0 1-1-1V2.6a1 1 0 0 1 1-1M7 12.2h2';

  /** Who has joined (S4.6): each phone on a row with its person, its own name and Remove. */
  function joinedList(joined) {
    const count = joined.filter(({ isUnsaved }) => isUnsaved !== true).length;
    // One phone can stand here twice, once for each way it joined, and a lost one is removed in both.
    const hasAway = joined.some(isAway);
    // Beside a phone over Tailscale the address is the way at home, unless a name of the owner's own is one too.
    // While that is the link shown, and everyone came by it, the way says nothing.
    const isOnlyAway = state.away !== undefined && joined.every(isAway);
    const isAtHome = way => hasAway && (way === undefined || way === 'address') && !state.hasName && !joined.some(one => one.way === 'name');
    return h('section', { key: 'joined', class: 'joined', 'aria-labelledby': 'joined-title' },
      h('h3', { id: 'joined-title' }, 'Joined', count > 0 && h('span', { class: 'count' }, String(count))),
      joined.length === 0
        ? [
          h('p', { key: 'none', class: 'none small soft' }, 'Nobody yet.'),
          !isPhone && isHomeOpen() && h('p', { key: 'firewall', class: 'small soft' }, state.oneNetwork
            ? 'If a Mac asks about Node, allow it. That lets every Node program accept connections.'
            : 'If Windows asks about Node, allow Private networks only.'),
        ]
        : h('ul', { key: 'list', role: 'list' }, joined.map(({ person, phone, ref, mark, way, isYours, isUnsaved }) => {
          const isGoing = removing.has(ref);
          return h('li', { key: ref, class: isGoing ? 'going' : '' },
            h('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: PHONE })),
            h('div', { class: 'grow' },
              h('p', { class: 'who' }, h('span', { dir: 'auto' }, person)),
              h('p', { class: 'small soft device', dir: 'auto' }, phone, room && typeof mark === 'string' && ` (phone ${mark})`, isAtHome(way) ? ', at home' : !isOnlyAway && WAYS[way]),
              isUnsaved === true && h('p', { key: 'unsaved', class: 'small warn', role: 'alert' }, 'Removed, but the list of phones could not be saved. Press Remove again, or this phone can come back.'),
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
    const { isOn, why, joined, oneNetwork, away } = state;
    // A phone stays paired with the room off or blocked, so it can be removed there too.
    const people = ((isOn && !isShut()) || joined.length > 0) && joinedList(joined);
    // Who can join, and what they can do then: before the room is turned on at the computer, and while someone can join.
    const isWarned = isOn ? !isShut() || away !== undefined : !isPhone;
    const caution = isWarned && h('p', { key: 'caution', id: 'multiplayer-caution', class: 'caution' }, 'Anyone with the link can join and do everything you can, commands on the computer included.');
    const alerts = [
      isOn && !away && (why || state.isHomeWaiting) && atHome(),
      state.notices.map(({ text, next }) => h('div', { key: text, class: 'blocked' }, h('p', { class: 'any' }, text), h('p', { class: 'small any' }, next))),
      state.isListLost && h('p', { key: 'lost', class: 'blocked' }, 'The list of phones could not be read. Join again on each phone, with the link.'),
    ];
    return [
      h('div', { class: 'pop-head' },
        h('h2', { id: 'multiplayer-title' }, TITLE),
        turning && h('span', { key: 'turning', class: 'small soft', 'aria-hidden': 'true' }, turning),
        h('p', { key: 'heard', class: 'pop-heard', role: 'status' }, turning || (isAwayOpen() ? 'The Tailscale link is ready.' : turned)),
        h('button', {
          key: 'switch', type: 'button', class: 'switch', role: 'switch', 'aria-busy': turning ? 'true' : undefined, 'aria-checked': String(isOn), 'aria-labelledby': 'multiplayer-title',
          'aria-describedby': [isWarned && 'multiplayer-caution', isPhone && isOn && 'multiplayer-off', !isPhone && !isOn && oneNetwork && 'multiplayer-network'].filter(Boolean).join(' ') || undefined,
          'aria-disabled': isLocked() ? 'true' : undefined, onclick: flip,
        }, turning && h('span', { key: 'spinner', class: 'spinner', 'aria-hidden': 'true' }))),
      h('div', { class: 'pop-body' },
        notTurned && h('p', { key: 'not-turned', class: 'note small any warn', role: 'alert' }, notTurned),
        // On a phone someone is in the room already, so who is there comes before how to share it.
        isPhone ? [
          isOn
            ? h('p', { key: 'phone-off', id: 'multiplayer-off', class: 'small soft' }, 'Turning it off disconnects this phone too.')
            : h('p', { key: 'phone-over', class: 'blocked', role: 'status' }, 'The room is off. Turn it on at the computer or over Remote Control.'),
          room && h('a', { key: 'way', class: 'button way', href: '/voice' }, 'Open Voice'),
          alerts,
          people,
          caution,
          (isHomeOpen() || (isOn && (away || state.controls))) && fold('share', 'Share this room', links),
        ] : [
          caution,
          !isOn && h('p', { key: 'why', class: 'why' }, 'Join from your phone, or with other people.'),
          // Where no system marks a network Private, this line is the warning, before the press (docs/adr/0086).
          !isOn && oneNetwork && h('p', { key: 'one-network', id: 'multiplayer-network' }, 'Turn it on only on a network you trust, such as your home Wi-Fi.'),
          alerts,
          ownerName(),
          isOn && links(),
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
      notOpened = undefined;
      freshLooks = FRESH_LOOKS;
      done = '';
      turned = '';
      notTurned = '';
      chatList?.opened();
      redraw();
      // The keyboard and a screen reader go into it, and back to its button once it closes, unless a press took them elsewhere.
      pop.focus({ preventScroll: true });
      look();
      chatList?.look();
    } else if (!document.activeElement || document.activeElement === document.body || pop.contains(document.activeElement)) document.getElementById('multiplayer-button')?.focus({ preventScroll: true });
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
