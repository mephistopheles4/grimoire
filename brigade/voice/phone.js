// The Incantation page's way out on a phone (docs/spec/0034-incantation-from-a-phone.md, S6 and S7):
// the same connectHost() shape as ../panel/browser.js, for a page that the phone listener serves. Before
// the page can call, the person joins with their name, the phone's and the join code, which the QR
// code's link carries after '#' or the person types. Join gives two halves of a
// key: the listener keeps one in a cookie the page cannot read, and the page keeps the other in its
// localStorage and sends it as a header. What differs from the page on the PC:
//   voice_start                 is not sent: a phone cannot start voice (S7.6).
//   opened                      waits until the person has joined.
//   canShare                    is false: a phone's page has no QR button (S4.1).
function connectHost() {
  'use strict';

  const PATIENCE = 30_000;
  const MAX_CALLS = 4;
  const MAX_MISSES = 12;
  const HEADER = 'X-Grimoire-Phone';
  const NAME = /^[\p{L}\p{N} -]{0,32}$/u;
  const words = {
    end: { title: 'This phone is no longer joined.', says: ['Join again to go on.'] },
  };

  const queue = [];
  let key = localStorage.getItem('key') ?? undefined;
  // The part after '#' goes in no request and no Referer; it is taken off the address at once, so the
  // code stays in no bookmark or history entry made after this.
  const linked = /^#join=([A-Za-z0-9-]{8,9})$/.exec(location.hash)?.[1];
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  let misses = 0;
  let running = 0;

  const post = (path, body, options) => fetch(path, {
    method: 'POST', body: JSON.stringify(body), credentials: 'same-origin', ...options,
    headers: { 'Content-Type': 'application/json', ...(key === undefined ? {} : { [HEADER]: key }) },
  });

  function forget() {
    key = undefined;
    localStorage.removeItem('key');
  }

  // --- Join (S6.1) ---

  const el = (tag, attrs = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...kids);
    return node;
  };

  /** Draws Join over the page, and settles once the person has joined. */
  function join() {
    return new Promise(done => {
      const person = el('input', { id: 'join-person', class: 'find', autocomplete: 'off', maxlength: '32', enterkeyhint: 'next' });
      const phone = el('input', { id: 'join-phone', class: 'find', autocomplete: 'off', maxlength: '32', enterkeyhint: 'go' });
      const code = el('input', { id: 'join-code', class: 'find', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '9', enterkeyhint: 'go' });
      const codePart = el('div', linked ? { hidden: '' } : {}, el('label', { for: 'join-code' }, 'The code on the computer'), code);
      const said = el('p', { class: 'bad', role: 'alert' });
      const button = el('button', { class: 'button main', type: 'submit' }, 'Join');
      const form = el('form', { class: 'join start', 'aria-labelledby': 'join-title' },
        el('h2', { id: 'join-title' }, 'Join this voice session'),
        el('p', {}, 'Your words go to the chat on the computer, with your name. Everyone in the session hears what it says.'),
        el('label', { for: 'join-person' }, 'Your name'), person,
        el('label', { for: 'join-phone' }, "This phone's name"), phone,
        el('p', { class: 'hint' }, 'Leave your name empty to join as a guest.'),
        codePart, said, button);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const names = { person: person.value.trim(), phone: phone.value.trim(), code: codePart.getAttribute('hidden') === null ? code.value.trim() : linked };
        if (!NAME.test(names.person) || !NAME.test(names.phone)) {
          said.textContent = 'A name may hold only letters, digits, spaces and hyphens, up to 32 characters.';
          return;
        }
        button.setAttribute('aria-disabled', 'true');
        try {
          const answer = await post('/join', names, { signal: AbortSignal.timeout(PATIENCE) });
          const given = answer.ok ? await answer.json() : {};
          if (typeof given.key === 'string') {
            key = given.key;
            localStorage.setItem('key', key);
            form.remove();
            return done();
          }
          said.textContent = typeof given.refused === 'string' ? given.refused : 'The computer did not let this phone join. Try again.';
          // A code from an old QR code is typed instead.
          codePart.removeAttribute('hidden');
        } catch {
          said.textContent = 'The computer did not answer. Try again.';
        }
        button.removeAttribute('aria-disabled');
      });
      document.getElementById('page').before(form);
      person.focus();
    });
  }

  const opened = key === undefined ? join() : Promise.resolve();

  // --- whose session it is (S6.8.3) ---

  let hostLine;
  /** Shows `Hosted by <name>` above the page, from a voice_view answer's host. */
  function showHost(host) {
    if (typeof host !== 'string' || !(host === 'the owner' || NAME.test(host)) || host === '') return;
    if (!hostLine) {
      hostLine = el('p', { class: 'host small soft', translate: 'no' });
      document.getElementById('page').before(hostLine);
    }
    hostLine.textContent = `Hosted by ${host}`;
  }

  async function ask(tool, inputs) {
    if (key === undefined) return { hasEnded: true };
    // A phone cannot start voice: say so here, as the listener refuses it.
    if (tool === 'voice_start') return { refused: 'Voice is off. Start it in a chat at the computer.' };
    try {
      const answer = await post('/call', { tool, inputs }, { signal: AbortSignal.timeout(PATIENCE) });
      const given = answer.ok ? await answer.json() : {};
      misses = 0;
      if (tool === 'voice_view') showHost(given?.data?.host);
      if (answer.status !== 401) return given;
      forget();
      return { hasEnded: true };
    } catch (problem) {
      return problem.name !== 'TimeoutError' && ++misses >= MAX_MISSES ? { hasEnded: true } : {};
    }
  }

  async function next() {
    if (running >= MAX_CALLS || queue.length === 0) return;
    const press = queue.findIndex(({ isPoll }) => !isPoll);
    const [{ tool, inputs, done }] = queue.splice(Math.max(press, 0), 1);
    running++;
    done(await ask(tool, inputs));
    running--;
    next();
  }

  document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

  return {
    words,
    isDocked: () => true,
    onDocked: async then => then(),
    onOpened: () => {},
    call: async (tool, inputs, isPoll = false) => {
      await opened;
      return new Promise(done => {
        queue.push({ tool, inputs, isPoll, done });
        next();
      });
    },
    canSend: () => false,
    canShare: false,
    isLink: () => false,
    opened,
    leave: () => {},
  };
}
