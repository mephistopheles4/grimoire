// The Brigade page on a phone that joined the room (GRIM-680; brigade/service/room-door.ts). The key is the one from Join
// that the Incantation page on this phone keeps too (../voice/phone.js), so a phone joins once for both. The rest is in browser.js.
function connectHost() {
  'use strict';
  const NAME = /^[\p{L}\p{N} -]{0,32}$/u;
  let linked = /^#join=([A-Za-z0-9-]{8,9})$/.exec(location.hash)?.[1];
  let once = /^#once=([A-Za-z0-9_-]{22})$/.exec(location.hash)?.[1];
  // The part after '#' is taken off the address at once, so the code stays in no bookmark and in no history made after this.
  if (location.hash) history.replaceState(null, '', location.pathname);
  // A second link tapped in the same tab changes only this part, which loads nothing by itself.
  addEventListener('hashchange', () => /^#(join|once)=/.test(location.hash) && location.reload());
  let key = localStorage.getItem('key') ?? undefined;

  /** The Join that every call waits for while this phone has no key. */
  let joining = Promise.resolve();

  /** Join is up here and another tab of this phone has joined: the page starts again with that key. */
  const isJoinedElsewhere = () => key === undefined && localStorage.getItem('key') !== null && location.reload();
  addEventListener('storage', isJoinedElsewhere);
  document.addEventListener('visibilitychange', isJoinedElsewhere);

  async function post(path, body, options) {
    const used = key;
    const answer = await fetch(path, {
      method: 'POST', body: JSON.stringify(body), credentials: 'same-origin', ...options,
      headers: { 'Content-Type': 'application/json', ...(used === undefined ? {} : { 'X-Grimoire-Phone': used }) },
    });
    const kept = localStorage.getItem('key');
    if (answer.status === 401 && used !== undefined && kept !== null && kept !== used) {
      // Another tab of this phone joined since: its key is this phone's key now.
      key = kept;
      return post(path, body, options);
    }
    // The computer no longer takes this key: Join takes the page's place, once for all the calls it refused.
    if (answer.status === 401 && used !== undefined && used === key) {
      key = undefined;
      localStorage.removeItem('key');
      localStorage.removeItem('guest');
      joining = join();
    }
    return answer;
  }

  const el = (tag, attrs = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...kids);
    return node;
  };
  const field = (id, label, more) => {
    const input = el('input', { id, class: 'find', autocomplete: 'off', maxlength: '32', ...more });
    return { input, part: el('div', {}, el('label', { for: id }, label), input) };
  };

  /** Draws Join in place of the page, and settles once this phone has joined. */
  const join = () => new Promise(done => {
    const person = field('join-person', 'Your name', { enterkeyhint: 'next' });
    const phone = field('join-phone', "This phone's name", { enterkeyhint: 'go' });
    const code = field('join-code', 'The code on the computer', { autocapitalize: 'characters', spellcheck: 'false', maxlength: '9', enterkeyhint: 'go' });
    code.part.hidden = linked !== undefined || once !== undefined;
    const said = el('p', { class: 'bad', role: 'alert' });
    const button = el('button', { class: 'button main', type: 'submit' }, 'Join');
    const form = el('form', { class: 'join', 'aria-labelledby': 'join-title' },
      el('h2', { id: 'join-title' }, 'Join on this phone'),
      el('p', { class: 'soft' }, 'You see the work of every lead open on the computer, and can steer it. Your name stays in their messages and logs, and goes to their AI providers with this phone\'s name and what you write.'),
      person.part, el('p', { class: 'small soft' }, 'Leave it empty to join as a guest.'), phone.part, code.part, said, button);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (button.getAttribute('aria-disabled')) return;
      const names = { person: person.input.value.trim(), phone: phone.input.value.trim() };
      if (!NAME.test(names.person) || !NAME.test(names.phone)) {
        said.textContent = 'A name may hold only letters, digits, spaces and hyphens, up to 32 characters.';
        return;
      }
      button.setAttribute('aria-disabled', 'true');
      try {
        // Not tried again by itself: it would join twice.
        const answer = await post('/join', { ...names, ...(!code.part.hidden ? { code: code.input.value.trim() } : once === undefined ? { code: linked } : { once }) });
        const given = answer.ok ? await answer.json() : {};
        if (typeof given.key === 'string') {
          key = given.key;
          localStorage.setItem('key', key);
          // The link has done its work: a later Join asks for the code.
          linked = once = undefined;
          if (given.isGuest === true) localStorage.setItem('guest', 'yes');
          form.remove();
          return done();
        }
        said.textContent = typeof given.refused === 'string' ? given.refused : 'The computer did not let this phone join. Try again.';
        // A code from an old QR code is typed instead.
        code.part.hidden = false;
      } catch {
        said.textContent = 'The computer did not answer. Try again.';
      }
      button.removeAttribute('aria-disabled');
    });
    document.getElementById('panel').before(form);
    person.input.focus();
  });

  /** With a link and a key, the key may be one the computer forgot: then this link joins anew. */
  async function rejoin() {
    await post('/brigade/call', { tool: 'panel_snapshot', inputs: {} }).catch(() => {});
    await joining;
  }

  // Sharing the room (GRIM-712), through the voice page's own call for the code, above the page.
  const why = el('p', { class: 'bad small', role: 'alert' });
  const share = createShare({ el, path: '/brigade', say: text => { why.textContent = text; }, ask: async () => {
    try {
      const answer = await post('/call', { tool: 'phone_share' }, { signal: AbortSignal.timeout(30_000) });
      if (answer.status !== 401) return answer.ok ? await answer.json() : {};
    } catch {
      return {};
    }
  } });
  const sharing = el('section', { class: 'room-share', 'aria-label': 'Share this room' }, share.button, why, share.box);
  document.getElementById('panel').before(sharing);

  return connectPage({
    path: '/brigade/call',
    // The computer takes three connections from one phone, and the Incantation page's line can be the third.
    maxCalls: 2,
    end: { title: 'This phone is out of the room.', says: ['The room is off. Once it is on, load this page again.'] },
    post,
    ready: () => joining,
    isIn: () => key !== undefined,
    // A room that is off: the phone may still be joined when it is on again.
    isOver: status => status === 403,
    // A lost network never ends the page, as on the voice page: it says that nothing answers, and goes on once something does.
    isPatient: true,
    ended: () => {
      // The place in the page names a lead and a member.
      history.replaceState(null, '', location.pathname);
      sharing.remove();
    },
    opened: key === undefined ? join() : linked === undefined && once === undefined ? Promise.resolve() : rejoin(),
  });
}
