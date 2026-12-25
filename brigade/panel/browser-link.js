// The page on this computer signs in with the code in its address (ADR 0021). Its token is kept for the tab, so the page goes
// on when it is loaded again. The rest is in browser.js.
function connectHost() {
  'use strict';
  const code = location.hash.slice(1);
  // A page that is loaded again finds its place there. A new link starts anew.
  history.replaceState(code === '' ? history.state : null, '', '/');
  let token = sessionStorage.getItem('token') ?? undefined;

  const post = (path, body, options) => fetch(path, {
    method: 'POST', body: JSON.stringify(body), ...options,
    headers: { 'Content-Type': 'application/json', ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }) },
  });

  function forget() {
    token = undefined;
    sessionStorage.clear();
  }

  async function signIn() {
    if (code !== '') {
      try {
        const answer = await post('/sign-in', { code });
        if (answer.ok) for (const [name, value] of Object.entries(await answer.json())) sessionStorage.setItem(name, value);
      } catch {
        // The port is closed, so the link has ended.
      }
      token = sessionStorage.getItem('token') ?? undefined;
    }
    return sessionStorage.getItem('lead') ?? undefined;
  }

  return connectPage({
    path: '/call',
    maxCalls: 4,
    end: { title: 'This page has ended.', says: ['To go on, open the panel again from your lead.'] },
    post,
    isIn: () => token !== undefined,
    isOver: status => {
      if (status === 401) forget();
      return status === 401;
    },
    // The service on this computer is slow, not gone, when a call takes this long.
    silence: 0,
    ended: () => {},
    opened: signIn(),
    leave: () => {
      if (token === undefined) return;
      post('/sign-out', {}, { keepalive: true }).catch(() => {});
      forget();
    },
  });
}
