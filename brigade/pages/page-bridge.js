/* Hosted skill-page bridge for both loopback browser pages and MCP App panes (GRIM-465).
 * No eval, no new Function, no dynamic <script> elements, no style="" attributes:
 * complies with strict CSP (script-src hashes + require-trusted-types-for 'script'). */
(function () {
  'use strict';

  var cfgEl = document.getElementById('skill-page-config');
  var browserCfg = null;
  if (cfgEl && cfgEl.textContent) {
    try {
      browserCfg = JSON.parse(cfgEl.textContent);
    } catch (_) {
      browserCfg = null;
    }
  }

  var surface = browserCfg && browserCfg.surface === 'browser' ? 'browser' : 'mcp-app';
  var state = {
    pageId: browserCfg ? String(browserCfg.pageId || '') : '',
    skill: browserCfg ? String(browserCfg.skill || '') : '',
    title: browserCfg ? String(browserCfg.title || '') : '',
    kind: browserCfg ? String(browserCfg.kind || '') : '',
    wsPort: browserCfg ? Number(browserCfg.wsPort || 0) : 0,
    secret: '',
    savedState: browserCfg && browserCfg.savedState !== undefined ? browserCfg.savedState : null,
    poppedOut: Boolean(browserCfg && browserCfg.poppedOut),
    paneDetached: Boolean(browserCfg && browserCfg.paneDetached),
    closed: false,
    connected: false,
    /* The page is open in another tab or window, and this copy waits (GRIM-473). */
    elsewhere: false,
    /* The next connection takes the page from another copy: a load or the person's press does, a reconnect never. */
    takes: true,
    paused: false,
    /* This copy is the one the service opened in the default browser (GRIM-478). */
    inBrowser: false,
    /* A press of the open-in-browser icon waits for its answer. */
    opening: false,
    ws: null,
    reconnectDelay: 250,
    reconnectTimer: 0,
    pendingWsId: 0,
    pollEpoch: '',
    pollVersion: 0,
    polling: false,
    rpcId: 1,
    rpcPending: Object.create(null),
    submitSeq: 1,
    submitPending: Object.create(null),
    activeSkill: ''
  };

  if (surface === 'browser') {
    var rawHash = String(window.location.hash || '');
    if (rawHash.charAt(0) === '#') rawHash = rawHash.slice(1);
    if (rawHash.indexOf('secret=') === 0) rawHash = rawHash.slice(7);
    var MARK = '-browser';
    if (rawHash.slice(-MARK.length) === MARK) {
      state.inBrowser = true;
      rawHash = rawHash.slice(0, -MARK.length);
    }
    state.secret = rawHash;
    if (window.location.hash && window.history && typeof window.history.replaceState === 'function') {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch (_) {}
    }
  }

  /* -- DOM helpers (textContent only, no style= attributes) -- */
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /* The Brigade panel's sign for the same act (brigade/panel/DESIGN.md, B5a). */
  function popoutIcon() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'sp-hosted-icon');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M9.5 2.5h4v4M13.5 2.5l-6 6M12 9.5v3.5a.5.5 0 0 1-.5.5h-8.5a.5.5 0 0 1-.5-.5v-8.5a.5.5 0 0 1 .5-.5h3.5');
    svg.appendChild(path);
    return svg;
  }

  /* The page ends above the dock, whatever its height: a notice or the detached
   * banner makes it taller while the page is open. */
  function reserveDockRoom(dock) {
    var root = document.documentElement;
    function measure() {
      root.style.setProperty('--sp-dock-h', dock.offsetHeight + 'px');
    }
    root.classList.add('sp-hosted');
    measure();
    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(dock);
  }

  var barRefs = null;
  function ensureHostedBar() {
    if (barRefs) return barRefs;
    var dock = el('footer', 'sp-hosted-dock');
    dock.id = 'sp-hosted-dock';
    var bar = el('div', 'sp-hosted-bar');
    bar.id = 'sp-hosted-bar';
    var left = el('div', 'sp-hosted-left');
    var badge = el('span', 'sp-hosted-badge', state.skill || 'skill page');
    var titleEl = el('span', 'sp-hosted-title', state.title || '');
    left.appendChild(badge);
    left.appendChild(titleEl);

    var right = el('div', 'sp-hosted-right');
    var noticeEl = el('span', 'sp-hosted-notice', '');
    noticeEl.setAttribute('role', 'status');
    var dot = el('span', 'sp-hosted-status', surface === 'browser' ? 'Connecting...' : 'Waiting for page...');
    right.appendChild(noticeEl);
    right.appendChild(dot);

    var openBtn = null;
    if (surface === 'browser' && !state.inBrowser) {
      openBtn = el('button', 'sp-hosted-btn sp-hosted-btn-icon');
      openBtn.type = 'button';
      openBtn.title = 'Open in your browser';
      openBtn.setAttribute('aria-label', 'Open in your browser');
      openBtn.appendChild(popoutIcon());
      openBtn.addEventListener('click', openInBrowser);
      right.appendChild(openBtn);
    }

    var popoutBtn = null;
    var popoutLabel = null;
    if (surface === 'mcp-app') {
      popoutBtn = el('button', 'sp-hosted-btn');
      popoutLabel = el('span', '', 'Open in browser');
      popoutBtn.appendChild(popoutIcon());
      popoutBtn.appendChild(popoutLabel);
      popoutBtn.type = 'button';
      popoutBtn.hidden = true;
      popoutBtn.addEventListener('click', function () {
        requestPopout();
      });
      right.appendChild(popoutBtn);
    }

    bar.appendChild(left);
    bar.appendChild(right);

    var detachedBanner = el('div', 'sp-detached-banner', 'The chat pane closed. Your work here is still connected to the Brigade service — send from this page or reopen from chat.');
    detachedBanner.id = 'sp-detached-banner';
    detachedBanner.setAttribute('role', 'status');
    detachedBanner.hidden = !state.paneDetached;
    dock.appendChild(detachedBanner);

    var elsewhereBanner = el('div', 'sp-elsewhere-banner');
    elsewhereBanner.id = 'sp-elsewhere-banner';
    elsewhereBanner.setAttribute('role', 'status');
    elsewhereBanner.hidden = true;
    var elsewhereText = el('span', '', '');
    var hereBtn = el('button', 'sp-hosted-btn', 'Use it here');
    hereBtn.type = 'button';
    hereBtn.addEventListener('click', useHere);
    elsewhereBanner.appendChild(elsewhereText);
    elsewhereBanner.appendChild(hereBtn);
    dock.appendChild(elsewhereBanner);
    dock.appendChild(bar);
    document.body.appendChild(dock);
    reserveDockRoom(dock);

    barRefs = {
      bar: bar,
      badge: badge,
      titleEl: titleEl,
      noticeEl: noticeEl,
      dot: dot,
      openBtn: openBtn,
      popoutBtn: popoutBtn,
      popoutLabel: popoutLabel,
      detachedBanner: detachedBanner,
      elsewhereBanner: elsewhereBanner,
      elsewhereText: elsewhereText
    };
    return barRefs;
  }

  function updateBar() {
    var refs = ensureHostedBar();
    refs.badge.textContent = state.skill || 'skill page';
    refs.titleEl.textContent = state.title || '';
    if (state.closed) {
      refs.dot.textContent = 'Closed';
      refs.dot.className = 'sp-hosted-status sp-status-closed';
    } else if (state.elsewhere) {
      refs.dot.textContent = 'Open elsewhere';
      refs.dot.className = 'sp-hosted-status';
    } else if (state.connected) {
      refs.dot.textContent = state.poppedOut ? 'Popped out' : 'Live';
      refs.dot.className = 'sp-hosted-status sp-status-live';
    } else {
      refs.dot.textContent = surface === 'browser' ? 'Reconnecting...' : 'Connecting...';
      refs.dot.className = 'sp-hosted-status';
    }
    if (refs.openBtn) {
      refs.openBtn.hidden = state.closed || state.elsewhere;
      /* Not `disabled`, which would drop the keyboard focus. */
      refs.openBtn.setAttribute('aria-disabled', String(!state.connected || state.opening));
    }
    if (refs.popoutBtn) {
      refs.popoutBtn.hidden = !state.pageId || state.closed;
      refs.popoutLabel.textContent = state.poppedOut ? 'Reopen in browser' : 'Open in browser';
    }
    if (refs.detachedBanner) {
      refs.detachedBanner.hidden = !state.paneDetached || state.elsewhere;
    }
    refs.elsewhereBanner.hidden = !state.elsewhere;
    refs.elsewhereText.textContent = state.elsewhere
      ? (state.opening ? 'This page is now open in your browser.' : 'This page is open in another tab or window.') + ' This copy is paused, so nothing changed here is kept.'
      : '';
  }

  /* While another copy has the page, this one takes no input: its changes could not be kept. */
  function setPaused(paused) {
    var nodes = document.body.children;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].id === 'sp-hosted-dock') continue;
      if (paused && nodes[i].tagName === 'SCRIPT') continue;
      nodes[i].inert = paused;
    }
    /* An open dialog lies over the bar and its button. */
    if (paused) {
      var dialogs = document.querySelectorAll('dialog[open]');
      for (var j = 0; j < dialogs.length; j++) dialogs[j].close();
    }
  }

  function openInBrowser() {
    if (!state.connected || state.opening) return;
    if (!sendWs({ type: 'open_in_browser' })) return;
    state.opening = true;
    setBarNotice('Opening in your browser...');
    updateBar();
  }

  function useHere() {
    state.elsewhere = false;
    state.opening = false;
    state.takes = true;
    updateBar();
    connectBrowserWs();
  }

  function setBarNotice(text) {
    var refs = ensureHostedBar();
    refs.noticeEl.textContent = text ? String(text) : '';
  }

  function showPopoutCard() {
    var mount = document.getElementById('skill-mount');
    var card = document.getElementById('sp-popout-card');
    if (mount) mount.hidden = true;
    if (!card) {
      card = el('section', 'sp-popout-card');
      card.id = 'sp-popout-card';
      var heading = el('h2', '', 'Popped out to browser');
      var desc = el('p', '', 'This skill page is open in your browser. Keep this pane open to relay submissions and messages back to the chat.');
      var btn = el('button', 'sp-hosted-btn', 'Open in browser again');
      btn.type = 'button';
      btn.addEventListener('click', function () {
        requestPopout();
      });
      card.appendChild(heading);
      card.appendChild(desc);
      card.appendChild(btn);
      document.body.appendChild(card);
    }
    card.hidden = false;
  }

  /* -- Accessible control tree & typed act -- */
  function skillRoot() {
    if (surface === 'mcp-app') {
      return document.getElementById('skill-mount') || document.body;
    }
    return document.body;
  }

  function isVisible(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.closest('#sp-hosted-dock, #sp-popout-card, template')) return false;
    if (node.closest('[hidden], [aria-hidden="true"]')) return false;
    var cur = node;
    while (cur && cur.nodeType === 1) {
      if (cur.hasAttribute('hidden')) return false;
      try {
        var cs = window.getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      } catch (_) {}
      cur = cur.parentElement;
    }
    return true;
  }

  function collapseWs(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function labelOf(node) {
    if (!node) return '';
    var aria = node.getAttribute('aria-label');
    if (aria && collapseWs(aria)) return collapseWs(aria);
    var labelledBy = node.getAttribute('aria-labelledby');
    if (labelledBy) {
      var parts = labelledBy.split(/\s+/).map(function (id) {
        var t = document.getElementById(id);
        return t ? collapseWs(t.textContent) : '';
      }).filter(Boolean);
      if (parts.length) return parts.join(' ');
    }
    if ((node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT') && node.id) {
      var targetId = String(node.id);
      var labels = document.querySelectorAll('label[for]');
      for (var li = 0; li < labels.length; li++) {
        if (labels[li].getAttribute('for') === targetId) {
          var lblText = collapseWs(labels[li].textContent);
          if (lblText) return lblText;
        }
      }
    }
    if (node.tagName === 'INPUT' && (node.type === 'button' || node.type === 'submit' || node.type === 'reset')) {
      return collapseWs(node.value || node.title || node.name || node.id);
    }
    if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT') {
      return collapseWs(node.placeholder || node.title || node.name || node.id || node.tagName.toLowerCase());
    }
    var txt = collapseWs(node.textContent);
    if (txt) return txt.slice(0, 160);
    return collapseWs(node.title || node.getAttribute('data-opt') || node.id || node.name || '');
  }

  function isSendProtected(node) {
    return Boolean(node && (node.hasAttribute('data-send') || node.closest('[data-send]')));
  }

  function isResetControl(node) {
    if (!node) return false;
    if (node.id === 'reset' || node.hasAttribute('data-reset') || node.classList.contains('reset')) return true;
    var lbl = labelOf(node);
    return /^(reset|reset picks|undo)$/i.test(lbl);
  }

  function roleOf(node) {
    var explicit = node.getAttribute('role');
    if (explicit) return explicit;
    var tag = node.tagName;
    if (tag === 'BUTTON') return 'button';
    if (tag === 'A') return 'link';
    if (tag === 'SUMMARY') return 'disclosure';
    if (tag === 'SELECT') return 'combobox';
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'INPUT') {
      var t = String(node.type || 'text').toLowerCase();
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'button' || t === 'submit' || t === 'reset') return 'button';
      return 'textbox';
    }
    if (node.hasAttribute('data-opt')) return 'option';
    return 'control';
  }

  var CONTROL_SELECTOR = [
    'button',
    '[role="button"]',
    'input',
    'textarea',
    'select',
    '[role="tab"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="option"]',
    '[role="switch"]',
    'summary',
    'a[href]',
    '[data-opt]'
  ].join(', ');

  function collectControls() {
    var root = skillRoot();
    if (!root) return [];
    var raw = root.querySelectorAll(CONTROL_SELECTOR);
    var seen = new Set();
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var node = raw[i];
      if (seen.has(node) || !isVisible(node)) continue;
      seen.add(node);
      var role = roleOf(node);
      var label = labelOf(node);
      var onlyForPerson = isSendProtected(node) || isResetControl(node);
      var item = {
        index: out.length,
        role: role,
        label: label,
        onlyForPerson: onlyForPerson,
        sendProtected: isSendProtected(node),
        disabled: Boolean(node.disabled || node.getAttribute('aria-disabled') === 'true'),
        node: node
      };
      if (node.id) item.id = node.id;
      if (node.name) item.name = node.name;
      if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT') {
        if (node.type !== 'checkbox' && node.type !== 'radio' && node.type !== 'button' && node.type !== 'submit') {
          item.value = String(node.value || '');
        }
      }
      if (node.type === 'checkbox' || node.type === 'radio') {
        item.checked = Boolean(node.checked);
      } else if (node.hasAttribute('aria-checked')) {
        item.checked = node.getAttribute('aria-checked') === 'true';
      }
      if (node.hasAttribute('aria-selected')) item.selected = node.getAttribute('aria-selected') === 'true';
      else if (node.hasAttribute('aria-pressed')) item.selected = node.getAttribute('aria-pressed') === 'true';
      else if (node.classList.contains('is-chosen') || node.classList.contains('active')) item.selected = true;
      if (node.tagName === 'SUMMARY' && node.parentElement && node.parentElement.tagName === 'DETAILS') {
        item.expanded = Boolean(node.parentElement.open);
      } else if (node.hasAttribute('aria-expanded')) {
        item.expanded = node.getAttribute('aria-expanded') === 'true';
      }
      out.push(item);
    }
    return out;
  }

  function serializeControl(c) {
    var copy = {
      index: c.index,
      role: c.role,
      label: c.label
    };
    if (c.id) copy.id = c.id;
    if (c.name) copy.name = c.name;
    if (c.value !== undefined) copy.value = c.value;
    if (c.checked !== undefined) copy.checked = c.checked;
    if (c.selected !== undefined) copy.selected = c.selected;
    if (c.expanded !== undefined) copy.expanded = c.expanded;
    if (c.disabled) copy.disabled = true;
    if (c.onlyForPerson) copy.onlyForPerson = true;
    if (c.sendProtected) copy.sendProtected = true;
    return copy;
  }

  function getHostState() {
    try {
      if (window.__skillPageHost && typeof window.__skillPageHost.getState === 'function') {
        return window.__skillPageHost.getState();
      }
    } catch (_) {}
    return state.savedState;
  }

  function formatTree(controls) {
    return controls.map(function (c) {
      var flags = [];
      if (c.selected) flags.push('selected');
      if (c.checked) flags.push('checked');
      if (c.expanded) flags.push('expanded');
      if (c.disabled) flags.push('disabled');
      if (c.value !== undefined && c.value !== '') flags.push('value=' + JSON.stringify(c.value));
      if (c.onlyForPerson) flags.push('only for the person');
      return '[' + c.index + '] ' + c.role + ' "' + c.label + '"' + (flags.length ? ' [' + flags.join(', ') + ']' : '');
    }).join('\n');
  }

  function readControls() {
    var controls = collectControls();
    return {
      title: document.title || state.title,
      skill: state.skill,
      surface: surface,
      poppedOut: state.poppedOut,
      paneDetached: state.paneDetached,
      controls: controls.map(serializeControl),
      treeText: formatTree(controls),
      state: getHostState()
    };
  }

  function resolveControl(action) {
    var controls = collectControls();
    if (typeof action.index === 'number' && Number.isInteger(action.index)) {
      var byIdx = controls[action.index];
      return byIdx || null;
    }
    if (typeof action.id === 'string' && action.id) {
      for (var i = 0; i < controls.length; i++) {
        if (controls[i].id === action.id) return controls[i];
      }
    }
    var target = typeof action.target === 'string' ? action.target : (typeof action.label === 'string' ? action.label : '');
    var needle = collapseWs(target).toLowerCase();
    if (!needle) return null;
    for (var j = 0; j < controls.length; j++) {
      if (controls[j].label.toLowerCase() === needle) return controls[j];
    }
    for (var k = 0; k < controls.length; k++) {
      if (controls[k].label.toLowerCase().indexOf(needle) >= 0) return controls[k];
    }
    return null;
  }

  function dispatchInputChange(node) {
    try {
      node.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {}
    try {
      node.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (_) {}
  }

  function performAct(action) {
    if (!action || typeof action !== 'object') {
      return { ok: false, code: 'controlNotFound', error: 'No matching control was found on the page.', next: 'Call skill_page_read to see the current control labels and indices.' };
    }
    var op = action.op;
    if (op === 'set_state') {
      if (window.__skillPageHost && typeof window.__skillPageHost.setState === 'function') {
        window.__skillPageHost.setState(action.state);
      }
      if (action.state !== undefined) {
        void saveState(action.state);
      }
      return { ok: true, state: getHostState() };
    }
    if (op === 'scroll') {
      var ctrl = (action.index !== undefined || action.id || action.target || action.label) ? resolveControl(action) : null;
      if (ctrl && ctrl.node && typeof ctrl.node.scrollIntoView === 'function') {
        ctrl.node.scrollIntoView({ block: 'center', inline: 'nearest' });
        return { ok: true, control: serializeControl(ctrl), scrollY: window.scrollY || 0, state: getHostState() };
      }
      var dir = action.direction;
      if (dir === 'top') window.scrollTo(0, 0);
      else if (dir === 'bottom') window.scrollTo(0, document.documentElement.scrollHeight || document.body.scrollHeight || 0);
      else if (dir === 'up') window.scrollBy(0, -(Number(action.amount) || 320));
      else if (dir === 'down') window.scrollBy(0, Number(action.amount) || 320);
      else window.scrollTo(Number(action.x) || 0, Number(action.y) || 0);
      return { ok: true, scrollX: window.scrollX || 0, scrollY: window.scrollY || 0, state: getHostState() };
    }

    var target = resolveControl(action);
    if (!target) {
      return { ok: false, code: 'controlNotFound', error: 'No matching control was found on the page.', next: 'Call skill_page_read to see the current control labels and indices.' };
    }
    var node = target.node;
    if (isSendProtected(node)) {
      return { ok: false, code: 'sendProtected', error: 'That control sends to the agent and cannot be triggered by the model.', next: 'Ask the person to press that button themselves.' };
    }
    if (isResetControl(node)) {
      return { ok: false, code: 'resetProtected', error: 'Reset controls cannot be triggered by the model.', next: 'Ask the person to press that button themselves.' };
    }
    if (target.disabled) {
      return { ok: false, code: 'controlNotFound', error: 'That control is currently disabled.', next: 'Call skill_page_read to see active controls.' };
    }

    if (op === 'press') {
      node.click();
      return { ok: true, control: serializeControl(target), state: getHostState() };
    }

    if (op === 'pick') {
      var val = action.value !== undefined ? String(action.value) : (action.option !== undefined ? String(action.option) : '');
      if (node.tagName === 'SELECT') {
        var matched = false;
        for (var oi = 0; oi < node.options.length; oi++) {
          var opt = node.options[oi];
          if (opt.value === val || collapseWs(opt.textContent).toLowerCase() === collapseWs(val).toLowerCase()) {
            node.value = opt.value;
            matched = true;
            break;
          }
        }
        if (!matched) {
          return { ok: false, code: 'controlNotFound', error: 'No matching option was found on that selector.', next: 'Call skill_page_read to inspect available options.' };
        }
        dispatchInputChange(node);
        return { ok: true, control: serializeControl(target), state: getHostState() };
      }
      node.click();
      return { ok: true, control: serializeControl(target), state: getHostState() };
    }

    if (op === 'fill') {
      if (node.tagName !== 'INPUT' && node.tagName !== 'TEXTAREA') {
        return { ok: false, code: 'controlNotFound', error: 'That control is not a text input.', next: 'Call skill_page_read to pick a textbox control.' };
      }
      if (node.readOnly) {
        return { ok: false, code: 'controlNotFound', error: 'That text control is read-only.', next: 'Call skill_page_read to pick an editable textbox.' };
      }
      node.focus();
      node.value = String(action.value !== undefined ? action.value : '');
      dispatchInputChange(node);
      return { ok: true, control: serializeControl(target), state: getHostState() };
    }

    return { ok: false, code: 'controlNotFound', error: 'Unsupported action operation.', next: 'Call skill_page_act with op set to press, pick, fill, scroll, or set_state.' };
  }

  /* -- State hydration & reload -- */
  function applySavedState(snapshot, handover) {
    state.savedState = snapshot === undefined ? null : snapshot;
    if (window.__skillPageHost && typeof window.__skillPageHost.onHydrateState === 'function') {
      try {
        window.__skillPageHost.onHydrateState(state.savedState, handover);
      } catch (_) {}
    }
  }

  function applyReload(msg) {
    if (msg.title) state.title = String(msg.title);
    if (msg.kind) state.kind = String(msg.kind);
    if (msg.savedState !== undefined) state.savedState = msg.savedState;
    updateBar();
    if (window.__skillPageHost && typeof window.__skillPageHost.onReload === 'function') {
      try {
        window.__skillPageHost.onReload(msg);
      } catch (_) {}
      return;
    }
    if (surface === 'mcp-app') {
      mountMcpSkillView(msg);
    } else {
      setBarNotice('Page updated in chat. Reopen the link from chat if the view did not refresh.');
    }
  }

  /* -- Browser WebSocket transport -- */
  function sendWs(obj) {
    if (!state.ws || state.ws.readyState !== 1) return false;
    state.ws.send(JSON.stringify(obj));
    return true;
  }

  function connectBrowserWs() {
    if (surface !== 'browser' || state.closed || !state.wsPort) return;
    var url = 'ws://127.0.0.1:' + state.wsPort + '/ws';
    var ws = new WebSocket(url);
    state.ws = ws;
    ws.addEventListener('open', function () {
      state.reconnectDelay = 250;
      ws.send(JSON.stringify({ type: 'hello', pageId: state.pageId, secret: state.secret, resume: !state.takes }));
    });
    ws.addEventListener('message', function (ev) {
      var msg;
      try {
        msg = JSON.parse(String(ev.data || ''));
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'hello-ok') {
        state.connected = true;
        /* 'back': this copy had the page before and takes it again. 'new': it took it from another copy, or from the chat's pane. */
        var handover = state.paused ? 'back' : msg.tookOver || (state.takes && msg.poppedOut) ? 'new' : undefined;
        state.takes = false;
        state.paused = false;
        setPaused(false);
        if (msg.paneDetached !== undefined) state.paneDetached = Boolean(msg.paneDetached);
        if (msg.poppedOut !== undefined) state.poppedOut = Boolean(msg.poppedOut);
        if (msg.savedState !== undefined) applySavedState(msg.savedState, handover);
        updateBar();
        return;
      }
      if (msg.type === 'read') {
        try {
          sendWs({ type: 'read_result', requestId: msg.requestId, ok: true, result: readControls() });
        } catch (err) {
          sendWs({ type: 'read_result', requestId: msg.requestId, ok: false, error: String(err && err.message || err) });
        }
        return;
      }
      if (msg.type === 'act') {
        var res = performAct(msg.action);
        sendWs(Object.assign({ type: 'act_result', requestId: msg.requestId }, res));
        return;
      }
      if (msg.type === 'reload') {
        applyReload(msg);
        return;
      }
      if (msg.type === 'pane_detached') {
        state.paneDetached = true;
        updateBar();
        return;
      }
      if (msg.type === 'open_failed') {
        state.opening = false;
        setBarNotice([msg.error, msg.next ? 'NEXT: ' + msg.next : ''].filter(Boolean).join(' '));
        updateBar();
        return;
      }
      if (msg.type === 'submit_ack') {
        var ackEntry = null;
        if (typeof msg.id === 'string' && Object.prototype.hasOwnProperty.call(state.submitPending, msg.id)) {
          ackEntry = state.submitPending[msg.id];
          delete state.submitPending[msg.id];
        } else {
          var pendingKeys = Object.keys(state.submitPending);
          if (pendingKeys.length > 0) {
            ackEntry = state.submitPending[pendingKeys[0]];
            delete state.submitPending[pendingKeys[0]];
          }
        }
        if (ackEntry) {
          if (msg.ok === false) {
            var errMsg = [msg.error || 'Submission refused.', msg.next ? ('NEXT: ' + msg.next) : ''].filter(Boolean).join(' ');
            setBarNotice(errMsg);
            ackEntry.resolve(false);
          } else {
            setBarNotice('Sent to chat.');
            ackEntry.resolve(true);
          }
        }
        return;
      }
      if (msg.type === 'close') {
        state.closed = true;
        state.connected = false;
        updateBar();
        try { ws.close(1000, 'closed'); } catch (_) {}
      }
    });
    ws.addEventListener('close', function (ev) {
      if (state.ws === ws) state.ws = null;
      state.connected = false;
      var lostSubmits = Object.keys(state.submitPending);
      if (lostSubmits.length > 0) {
        setBarNotice('Disconnected before submission was acknowledged.');
        for (var si = 0; si < lostSubmits.length; si++) {
          var subKey = lostSubmits[si];
          var subEntry = state.submitPending[subKey];
          delete state.submitPending[subKey];
          if (subEntry) subEntry.resolve(false);
        }
      }
      if (ev && ev.code === 4401) {
        state.closed = true;
        setBarNotice('Authentication failed — reopen link from chat.');
        updateBar();
        return;
      }
      if (ev && ev.code === 4409) {
        state.elsewhere = true;
        state.paused = true;
        setPaused(true);
        setBarNotice('');
        updateBar();
        return;
      }
      if (state.opening) {
        /* The answer to the press is lost with the connection. */
        state.opening = false;
        setBarNotice('');
      }
      updateBar();
      if (!state.closed) {
        var wait = state.reconnectDelay;
        state.reconnectDelay = Math.min(state.reconnectDelay * 2, 2000);
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = setTimeout(connectBrowserWs, wait);
      }
    });
  }

  /* -- MCP App JSON-RPC transport (@modelcontextprotocol/ext-apps) -- */
  function postRpc(msg) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(msg, '*');
    }
  }

  function callRpc(method, params) {
    var id = state.rpcId++;
    return new Promise(function (resolve, reject) {
      state.rpcPending[id] = { resolve: resolve, reject: reject };
      postRpc({ jsonrpc: '2.0', id: id, method: method, params: params || {} });
    });
  }

  function notifyRpc(method, params) {
    postRpc({ jsonrpc: '2.0', method: method, params: params || {} });
  }

  function callSync(args) {
    return callRpc('tools/call', { name: 'skill_page_sync', arguments: args }).then(function (res) {
      if (res && res.structuredContent) return res.structuredContent;
      var text = res && res.content && res.content[0] && res.content[0].text;
      if (typeof text === 'string') {
        try { return JSON.parse(text); } catch (_) { return { text: text }; }
      }
      return res || {};
    });
  }

  function mountMcpSkillView(payload) {
    var skill = String(payload.skill || state.skill || '');
    if (!skill) return;
    state.skill = skill;
    state.activeSkill = skill;
    if (payload.title) state.title = String(payload.title);
    if (payload.kind) state.kind = String(payload.kind);
    if (payload.pageId) state.pageId = String(payload.pageId);
    if (payload.savedState !== undefined) state.savedState = payload.savedState;
    if (payload.poppedOut !== undefined) state.poppedOut = Boolean(payload.poppedOut);
    updateBar();

    if (state.poppedOut) {
      showPopoutCard();
      return;
    }

    var mount = document.getElementById('skill-mount');
    var tpl = document.getElementById('skill-tpl-' + skill);
    if (mount && tpl && tpl.content) {
      mount.textContent = '';
      mount.hidden = false;
      var popCard = document.getElementById('sp-popout-card');
      if (popCard) popCard.hidden = true;
      document.documentElement.setAttribute('data-vl-theme', 'sheet');
      mount.className = skill === 'groundtrack' ? 'sp-skill-mount vl-paper' : 'sp-skill-mount';
      mount.appendChild(document.importNode(tpl.content, true));
    }

    var mounts = window.__skillMounts;
    if (mounts && typeof mounts[skill] === 'function') {
      try {
        mounts[skill](payload.data, payload.extra || {});
      } catch (err) {
        setBarNotice('View error: ' + String(err && err.message || err));
      }
    }
    if (state.savedState !== null && state.savedState !== undefined) {
      applySavedState(state.savedState);
    }
  }

  function handleSyncCommand(cmd) {
    if (!cmd || !cmd.id) return Promise.resolve();
    if (cmd.kind === 'read') {
      var readRes;
      try {
        readRes = { ok: true, result: readControls() };
      } catch (err) {
        readRes = { ok: false, error: String(err && err.message || err) };
      }
      return callSync(Object.assign({ op: 'ack', pageId: state.pageId, requestId: cmd.id }, readRes));
    }
    if (cmd.kind === 'act') {
      var actRes = performAct(cmd.action);
      return callSync(Object.assign({ op: 'ack', pageId: state.pageId, requestId: cmd.id }, actRes));
    }
    if (cmd.kind === 'reload') {
      applyReload(cmd);
      return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: true });
    }
    if (cmd.kind === 'popout_state') {
      state.poppedOut = true;
      updateBar();
      showPopoutCard();
      return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: true });
    }
    if (cmd.kind === 'wake') {
      return callRpc('ui/message', {
        role: 'user',
        content: [{ type: 'text', text: String(cmd.wakeText || '') }]
      }).then(
        function () { return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: true }); },
        function () { return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: false }); }
      );
    }
    if (cmd.kind === 'close') {
      state.closed = true;
      state.polling = false;
      updateBar();
      return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: true });
    }
    return Promise.resolve();
  }

  function pollLoop() {
    if (surface !== 'mcp-app' || !state.pageId || state.closed || state.polling) return;
    state.polling = true;
    (function step() {
      if (state.closed || !state.pageId) {
        state.polling = false;
        return;
      }
      callSync({
        op: 'poll',
        pageId: state.pageId,
        epoch: state.pollEpoch,
        version: state.pollVersion
      }).then(function (res) {
        if (res && res.epoch) state.pollEpoch = String(res.epoch);
        if (res && typeof res.version === 'number') state.pollVersion = res.version;
        if (res && res.closed) {
          state.closed = true;
          state.connected = false;
          state.polling = false;
          updateBar();
          return;
        }
        if (res && res.poppedOut !== undefined && Boolean(res.poppedOut) !== state.poppedOut) {
          state.poppedOut = Boolean(res.poppedOut);
          updateBar();
          if (state.poppedOut) showPopoutCard();
        }
        var cmds = Array.isArray(res && res.commands) ? res.commands : [];
        return cmds.reduce(function (p, c) {
          return p.then(function () { return handleSyncCommand(c); });
        }, Promise.resolve()).then(function () {
          setTimeout(step, 0);
        });
      }, function () {
        if (!state.closed) setTimeout(step, 500);
        else state.polling = false;
      });
    })();
  }

  function initMcpFromPayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    if (payload.pageId) state.pageId = String(payload.pageId);
    if (!state.pageId) return;
    state.connected = true;
    mountMcpSkillView(payload);
    callSync({ op: 'init', pageId: state.pageId }).then(function (initRes) {
      if (initRes && typeof initRes === 'object') {
        if (initRes.savedState !== undefined) applySavedState(initRes.savedState);
        if (initRes.poppedOut) {
          state.poppedOut = true;
          updateBar();
          showPopoutCard();
        }
        if (initRes.data && !state.activeSkill) {
          mountMcpSkillView(initRes);
        }
      }
      pollLoop();
    }, function () {
      pollLoop();
    });
  }

  function startMcpApp() {
    window.addEventListener('message', function (ev) {
      var msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.id !== undefined && Object.prototype.hasOwnProperty.call(state.rpcPending, msg.id)) {
        var waiter = state.rpcPending[msg.id];
        delete state.rpcPending[msg.id];
        if (msg.error) waiter.reject(new Error(msg.error.message || 'RPC error'));
        else waiter.resolve(msg.result);
        return;
      }
      if (msg.method === 'ui/notifications/tool-result' && msg.params) {
        var sc = msg.params.structuredContent;
        if (sc && sc.pageId) {
          initMcpFromPayload(sc);
        } else if (Array.isArray(msg.params.content) && msg.params.content[0] && typeof msg.params.content[0].text === 'string') {
          try {
            var parsed = JSON.parse(msg.params.content[0].text);
            if (parsed && parsed.pageId) initMcpFromPayload(parsed);
          } catch (_) {}
        }
        return;
      }
      if (msg.method === 'ui/notifications/teardown') {
        state.closed = true;
        state.polling = false;
      }
    });

    callRpc('ui/initialize', {
      appInfo: { name: 'grimoire-skill-page', version: '1.0.0' },
      appCapabilities: {},
      protocolVersion: '2026-01-26'
    }).then(function () {
      notifyRpc('ui/notifications/initialized', {});
      updateBar();
      if (typeof ResizeObserver === 'function' && document.body) {
        var ro = new ResizeObserver(function () {
          var rect = document.documentElement.getBoundingClientRect();
          notifyRpc('ui/notifications/size-changed', {
            width: Math.ceil(rect.width),
            height: Math.ceil(document.documentElement.scrollHeight || rect.height)
          });
        });
        ro.observe(document.body);
      }
    }, function () {});
  }

  /* -- Public pageLink API -- */
  function sendSubmission(text, payload) {
    var txt = text === undefined || text === null ? '' : String(text);
    if (surface === 'browser') {
      var submitId = 'sub-' + (state.submitSeq++);
      return new Promise(function (resolve) {
        state.submitPending[submitId] = { resolve: resolve };
        if (!sendWs({ type: 'submit', id: submitId, text: txt, payload: payload })) {
          delete state.submitPending[submitId];
          setBarNotice('Not connected to the Brigade service yet.');
          resolve(false);
        }
      });
    }
    return callSync({ op: 'submit', pageId: state.pageId, text: txt, payload: payload }).then(function (res) {
      if (res && res.ok === false) {
        setBarNotice(res.error || 'Submission refused.');
        return false;
      }
      if (res && res.wakeText) {
        return callRpc('ui/message', {
          role: 'user',
          content: [{ type: 'text', text: String(res.wakeText) }]
        }).then(function () {
          setBarNotice('Sent to chat.');
          return true;
        }, function () {
          setBarNotice('Sent.');
          return true;
        });
      }
      setBarNotice('Sent to chat.');
      return true;
    }, function () {
      setBarNotice('Failed to send.');
      return false;
    });
  }

  function saveState(nextState, opts) {
    var reset = Boolean(opts && opts.reset);
    state.savedState = nextState === undefined ? null : nextState;
    if (surface === 'browser') {
      return Promise.resolve(sendWs({ type: 'state', state: state.savedState, reset: reset }));
    }
    if (!state.pageId) return Promise.resolve(false);
    return callSync({ op: 'state', pageId: state.pageId, state: state.savedState, reset: reset }).then(
      function () { return true; },
      function () { return false; }
    );
  }

  function loadState() {
    return Promise.resolve(state.savedState);
  }

  function requestPopout() {
    if (surface !== 'mcp-app' || !state.pageId) return;
    callSync({ op: 'popout', pageId: state.pageId, state: getHostState() }).then(function (res) {
      if (res && res.ok) {
        state.poppedOut = true;
        updateBar();
        showPopoutCard();
        if (res.url && !res.openedByHost) {
          void callRpc('ui/open-link', { url: String(res.url) }).catch(function () {});
        }
      } else if (res && res.error) {
        setBarNotice(res.error);
      }
    }, function () {
      setBarNotice('Could not open in browser.');
    });
  }

  window.pageLink = {
    on: true,
    surface: surface,
    send: sendSubmission,
    saveState: saveState,
    loadState: loadState
  };

  function boot() {
    ensureHostedBar();
    updateBar();
    if (surface === 'browser') {
      connectBrowserWs();
    } else {
      startMcpApp();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
