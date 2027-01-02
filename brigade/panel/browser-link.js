// The page on this computer signs in with the code in its address (ADR 0021). Its token is kept for the tab, so the page goes
// on when it is loaded again. The rest is in browser.js.
//
// With `keepsSignIn`, the browser may also keep a key for this address, port included, which signs the page in with no link
// (ADR 0101). It is in localStorage and in the body of a sign-in or a sign-out alone. While another page is signed in, a key gets no token
// until the person presses **Use it here**: `isElsewhere` says so, and `useHere` is that press.
//
// On Brigade's kept port (ADR 0103) the document has a mark, and pages stand side by side. There a tab that a link opened
// never signs in by the browser's key, whatever became of its link, unless the page itself made one: else a tab that has
// ended would come back by itself, in the place of the app's window.
function connectHost(page) {
  'use strict';
  const isBeside = document.querySelector('meta[name="kept-port"]') !== null;
  const keepsSignIn = isBeside || page?.keepsSignIn === true;
  const code = location.hash.slice(1);
  // A page that is loaded again finds its place there. A new link starts anew.
  history.replaceState(code === '' ? history.state : null, '', '/');
  let token = sessionStorage.getItem('token') ?? undefined;
  const KEY = 'key';
  const keptKey = () => (keepsSignIn ? (localStorage.getItem(KEY) ?? undefined) : undefined);
  const LINKED = 'linked';
  const LET_IN = 'by-link';
  if (isBeside && code !== '') sessionStorage.setItem(LINKED, 'yes');
  const isLinked = () => isBeside && sessionStorage.getItem(LINKED) !== null;
  /** The key that this tab may sign in by. */
  const ownKey = () => (isLinked() ? undefined : keptKey());
  // The browser has the page for when nothing answers (../voice/worker.js) for as long as it has a key.
  const workers = keepsSignIn ? navigator.serviceWorker : undefined;
  const WORKER = '/worker.js';
  const workerAddress = globalThis.trustedTypes?.createPolicy('worker', { createScriptURL: () => WORKER }).createScriptURL('') ?? WORKER;
  let workerSet = Promise.resolve(); // one change at a time, so the last one stands
  const setWorker = isKept => (workerSet = workerSet.then(async () => {
    if (isKept) await workers?.register(workerAddress);
    else await (await workers?.getRegistration())?.unregister();
  }).catch(() => {})); // Without it the browser's own error page shows.
  /** Another window may have kept a newer one since, which stays. */
  async function dropKey(key) {
    if (keptKey() !== key) return;
    localStorage.removeItem(KEY);
    return setWorker(false);
  }
  if (keptKey() !== undefined) setWorker(true);
  /** This browser had a key while the page was open, so a page that has ended with none was signed out. */
  let hadKey = keptKey() !== undefined;

  const post = (path, body, options) => fetch(path, {
    method: 'POST', body: JSON.stringify(body), ...options,
    headers: { 'Content-Type': 'application/json', ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }) },
  });

  /** How long the page waits for a sign-in or a sign-out: as long as for a call in ./browser.js. */
  const PATIENCE = 30_000;
  const signInWith = body => post('/sign-in', body, { signal: AbortSignal.timeout(PATIENCE) });

  function forget() {
    const wasLinked = isLinked();
    token = undefined;
    sessionStorage.clear();
    if (wasLinked) sessionStorage.setItem(LINKED, 'yes');
  }

  function keepToken(given) {
    for (const [name, value] of Object.entries(given)) sessionStorage.setItem(name, value);
    token = sessionStorage.getItem('token') ?? undefined;
  }

  async function signIn() {
    if (code !== '') {
      try {
        const answer = await signInWith({ code });
        if (answer.ok) {
          keepToken(await answer.json());
          if (isBeside) sessionStorage.setItem(LET_IN, 'yes');
        } else if (isBeside) sessionStorage.removeItem(LET_IN);
      } catch {
        // The port is closed, or no answer came. The code works once and may be spent, so the link has ended.
      }
      token = sessionStorage.getItem('token') ?? undefined;
    }
    return sessionStorage.getItem('lead') ?? undefined;
  }

  let signedInAt = -Infinity;
  let useHere; // the press that a page waits for while another one is signed in
  let hearElsewhere = () => {};
  async function signInByKey() {
    for (let take = false; ; take = true) {
      const key = ownKey();
      if (key === undefined) return;
      let given;
      try {
        const answer = await signInWith({ key, take });
        // It has ended: another key took its place, it was signed out, or nobody used it for 90 days.
        if (answer.status === 401) dropKey(key);
        if (!answer.ok) return;
        given = await answer.json();
      } catch {
        // The service is not there or does not answer, and the page asks again.
        return;
      }
      if (given.elsewhere !== true) {
        signedInAt = Date.now();
        return keepToken(given);
      }
      const pressed = new Promise(done => (useHere = done));
      hearElsewhere();
      await pressed;
      useHere = undefined;
      hearElsewhere();
    }
  }
  let leaving;
  /**
   * Answers whether it is done. The browser's key goes only once the service has ended its own side, or knows it no more.
   * The page stops waiting after `PATIENCE` and the request goes on, as one that was cut off would never count: `confirmedLate` hears of it.
   */
  async function signOut(confirmedLate) {
    const key = keptKey();
    if (token === undefined && key === undefined) return true;
    let isLate = false;
    const sent = post('/sign-out', { key }, { keepalive: true }).then(({ ok, status }) => ok || status === 401, () => false);
    sent.then(async isDone => {
      if (!isDone || !isLate || keptKey() !== key) return;
      forget(); // the service has ended a page that this key signed in meanwhile, too
      await dropKey(key);
      confirmedLate();
    });
    forget();
    const isDone = await Promise.race([sent, new Promise(done => setTimeout(() => done(!(isLate = true)), PATIENCE))]);
    if (isDone) await dropKey(key);
    // An earlier one may have been confirmed meanwhile.
    return isDone || (key !== undefined && keptKey() === undefined);
  }

  let signingIn;
  /** Answers false when its key did not sign the page in: a call could only be refused then. */
  const ready = async () => {
    await leaving; // else the page would sign in again behind its own sign-out
    if (token === undefined && ownKey() !== undefined) await (signingIn ??= signInByKey().finally(() => (signingIn = undefined)));
    return token !== undefined || ownKey() === undefined;
  };

  // A window that closes says so, and the app's next window then signs in at once. One that loads again goes on with its token.
  if (keepsSignIn) addEventListener('pagehide', () => {
    if (token !== undefined && (isBeside || keptKey() !== undefined)) post('/leave', {}, { keepalive: true }).catch(() => {});
  });

  // Another window of this browser keeps a sign-in again, so one that was signed out goes on.
  if (keepsSignIn) addEventListener('storage', ({ key, newValue }) => {
    if (key === KEY && newValue !== null && token === undefined && !isLinked()) location.reload();
  });

  const host = connectPage({
    path: '/call',
    maxCalls: 4,
    end: { title: 'This page has ended.', says: ['To go on, open the panel again from your lead.'] },
    post,
    ready,
    isIn: () => token !== undefined || ownKey() !== undefined,
    // With a key the page signs in again, also after a restart of the service, however long that takes.
    get isPatient() {
      return ownKey() !== undefined;
    },
    isOver: status => {
      if (status === 401) forget();
      return status === 401 && ownKey() === undefined;
    },
    ended: () => {},
    opened: signIn(),
    leave: confirmedLate => (leaving ??= signOut(confirmedLate).finally(() => (leaving = undefined))),
  });
  if (!keepsSignIn) return host;
  if (isBeside) {
    // The installed app, and a page that made a key: it belongs to no chat.
    const isByKey = () => ownKey() !== undefined;
    Object.defineProperties(host.words, {
      // After the typed sign-out nothing listens at this address, so the page can't tell that from a service that is down.
      lost: { get: () => (isByKey() ? 'It starts with your next chat, and this page goes on by itself. If a lead’s chat is open and this stays, open the Brigade page from it in your browser.' : undefined) },
    });
    Object.assign(host, {
      isByKey,
      /** A website can make a browser open this page, so it chooses a lead by itself only where the service let it in by its link. */
      mustPick: () => sessionStorage.getItem(LET_IN) === null,
      signedInAt: () => signedInAt,
    });
  }
  return Object.assign(host, {
    hasKey: () => keptKey() !== undefined,
    keep: key => {
      localStorage.setItem(KEY, key);
      if (isBeside) for (const name of [LINKED, LET_IN]) sessionStorage.removeItem(name);
      setWorker(true);
      hadKey = true;
    },
    isSignedOut: () => hadKey && keptKey() === undefined && !isLinked(),
    isElsewhere: () => useHere !== undefined,
    onElsewhere: then => (hearElsewhere = then),
    useHere: () => useHere?.(),
  });
}
