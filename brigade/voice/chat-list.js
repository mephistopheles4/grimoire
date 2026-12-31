// The list of chats in the voice page's popup (incantation C124): who is in the voice room, each with Remove, and who can
// join, each with Add. The popup is multiplayer.js, which the Brigade page has too, and that page has no such list. It asks
// for the list with `voice_chats`, only while the popup is open and voice is on, and draws names as text alone.
//   call, isOpen, redraw         the popup's own.
//   isVoiceOn, appName, chatIs   the page's: whether voice is on, an app's name, and the words for what a chat does.
function createChatList(given) {
  'use strict';
  const { h, showHidden, chatLines, call, isOpen, redraw, isVoiceOn, appName, chatIs } = given;
  let chats; // the newest list of chats, or none: voice is off or another page's
  let chatAsks = 0; // the asks for that list so far: only the newest one's answer counts
  let chatPress = ''; // the press on Add or Remove that has no answer yet
  let chatSaid = ''; // why the last one changed nothing

  const NO_ANSWER = 'No answer came. It may have worked: look at the list in a moment.';

  /** Takes a list of chats, keeping only what the popup draws. */
  function takeChats(data) {
    if (!Array.isArray(data?.chats) || !Array.isArray(data.canJoin)) return false;
    const isText = value => typeof value === 'string';
    chats = {
      here: data.chats.filter(one => isText(one?.name)),
      canJoin: data.canJoin.filter(one => isText(one?.id)),
      why: Object.hasOwn(NO_ADD, data.why ?? '') ? data.why : undefined,
    };
    return true;
  }

  /** Looks at the chats, only while the popup is open and voice is on. A press under way brings the list itself. */
  async function lookChats() {
    if (!isOpen() || chatPress) return;
    if (!isVoiceOn()) return void (chats && ((chats = undefined), redraw()));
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

  // Why nobody can be added, as `why` of voice_chats says it.
  const NO_ADD = {
    'no-service': 'Brigade is not running, so no chat can be added. Open a chat that has the grimoire plugin.',
    version: 'The Brigade service that runs is of another version, so no chat can be added. Restart Brigade: ask for it in a chat that has the grimoire plugin.',
    late: 'Brigade did not answer, so who can join is not known. This looks again by itself.',
  };
  /** The room has a voice for this many chats, the room chat among them: as many as ROOM_VOICES in Incantation's lib.mjs. */
  const MAX_CHATS = 4;

  const appOf = one => appName(one.app) ?? 'another app';

  /** One chat on a row: its title, the rest of what it is, and the button that brings it in or sends it out. */
  function chatRow({ key, title, says, act, going, label, inputs }) {
    const isGoing = chatPress === key;
    return h('li', { key, class: isGoing ? 'going' : '' },
      h('div', { class: 'grow' },
        h('p', { class: 'who clip' }, h('span', { dir: 'auto' }, showHidden(title).kids)),
        h('p', { class: 'small soft device', dir: 'auto' }, showHidden(says).kids)),
      act && h('button', {
        key: 'act', type: 'button', class: `text-button${act === 'Remove' ? ' remove' : ''}`, 'aria-label': label,
        'aria-disabled': chatPress || !inputs ? 'true' : undefined, onclick: () => inputs && pressChat(key, inputs),
      }, isGoing ? going : act));
  }

  /** A chat that is in, with the name people say to it. One that Brigade says nothing of goes by that name. */
  function inRoom(one) {
    const { name, title, folder, shortId } = one;
    const isKnown = title !== undefined || folder !== undefined;
    const state = chatIs(one.is);
    // What it does in the room says more than when it was last active.
    const facts = state ? { title, folder, shortId } : one;
    return chatLines(isKnown ? facts : { title: name }, [isKnown && name, one.isRoom === true && 'this chat', appOf(one), state]);
  }

  /** Who is in the voice room and who can join (incantation C124). */
  function chatList() {
    const { here, canJoin, why } = chats;
    const isFull = here.filter(one => one.is !== 'gone').length >= MAX_CHATS;
    return h('section', { key: 'chats', class: 'joined chats', 'aria-labelledby': 'chats-title' },
      h('h3', { id: 'chats-title' }, 'Chats', h('span', { class: 'count' }, String(here.length))),
      h('ul', { key: 'here', role: 'list' }, here.map((one, n) => chatRow({
        // The listener can hold a name twice for a moment, and two rows of one key would draw a row that never goes.
        key: `in ${n} ${one.name}`, ...inRoom(one),
        ...(n > 0 && one.is !== 'gone' && { act: 'Remove', going: 'Removing', label: `Remove ${one.name} from the voice room`, inputs: { remove: one.name } }),
      }))),
      h('p', { key: 'who-hears', class: 'small soft' }, "What is said here goes to each chat's AI provider, and may also reach devices and browsers signed in to that account."),
      h('h3', { key: 'can-title', id: 'can-join-title', class: 'can-join' }, 'Can join'),
      why
        ? h('p', { key: 'why', class: 'none small soft' }, NO_ADD[why])
        : canJoin.length === 0
          ? h('p', { key: 'nobody', class: 'none small soft' }, 'No other chat can join now.')
          : h('ul', { key: 'can', role: 'list', 'aria-labelledby': 'can-join-title' }, canJoin.map(one => {
            const lines = chatLines(one, [appOf(one)]);
            return chatRow({ key: `can ${one.id}`, ...lines, act: 'Add', going: 'Adding', label: `Add ${lines.title}, ${lines.says}, to the voice room`, inputs: isFull ? undefined : { add: one.id } });
          })),
      isFull && canJoin.length > 0 && h('p', { key: 'full', class: 'small soft' }, 'Three chats are in. Remove one to add another.'),
      chatSaid && h('p', { key: 'chat-said', class: 'note small any warn', role: 'alert' }, chatSaid));
  }

  return {
    look: lookChats,
    /** The popup opens: what the last press said is old. */
    opened: () => void (chatSaid = ''),
    draw: () => chats && isVoiceOn() && chatList(),
  };
}
