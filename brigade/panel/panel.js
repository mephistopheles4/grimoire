// The smallest page that shows the connection works: it greets the app, asks once for the
// snapshot and says in plain text what came back. GRIM-118 puts the real panel here.
(() => {
  const state = document.getElementById('state');
  const key = JSON.parse(document.getElementById('page-key').textContent);
  const waiting = new Map();
  let last = 0;
  const post = message => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  const request = (method, params) =>
    new Promise((done, failed) => {
      waiting.set(++last, { done, failed });
      post({ id: last, method, params });
    });

  window.addEventListener('message', ({ source, data }) => {
    if (source !== window.parent || data?.jsonrpc !== '2.0') return;
    if (data.method === 'ping') return post({ id: data.id, result: {} });
    if (data.method !== undefined) return;
    const asked = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) asked?.failed(new Error(data.error.message));
    else asked?.done(data.result);
  });

  async function show() {
    await request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'brigade-panel', version: '0' }, appCapabilities: { availableDisplayModes: ['inline'] } });
    post({ method: 'ui/notifications/initialized' });
    const { isError, content, structuredContent: snapshot } = await request('tools/call', { name: 'panel_snapshot', arguments: { key } });
    if (isError) throw new Error(content[0].text);
    const whose = snapshot.fallbackMode ? 'The app named no conversation.' : `Conversation: ${snapshot.activeLead}`;
    state.textContent = `Connected. The panel itself is not built yet.\n${whose}\nCards: ${snapshot.cards.length}`;
  }
  show().catch(problem => (state.textContent = `Not connected. ${problem.message}`));
})();
