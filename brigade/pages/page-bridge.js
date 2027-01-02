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
    /* How the self-check ended, for the bar. */
    verdict: '',
    connected: false,
    /* The page is open in another tab or window, and this copy waits (GRIM-473). */
    elsewhere: false,
    hasSaved: false,
    lost: '',
    saveNotice: '',
    /* How the opening's result told the page's id: 'data', 'text', or not at all. */
    openedBy: '',
    /* The next connection takes the page from another copy: a load or the person's press does, a reconnect never. */
    takes: true,
    paused: false,
    /* A press of the open-in-browser icon waits for its answer. */
    opening: false,
    ws: null,
    reconnectDelay: 250,
    reconnectTimer: 0,
    pendingWsId: 0,
    polling: false,
    /* In an app: what makes this copy the live one. The service gives it, every call carries it, and it ends when the service gives the page to another copy. */
    view: '',
    asking: false,
    /* The wait for the first answer is over, a call for the page failed, and the opening itself was refused. */
    isLate: false,
    hasFailed: false,
    wasRefused: false,
    /* The page is being drawn from what the service holds, so a save that the drawing sets off would only send older answers back. */
    starting: false,
    inBrowser: false,
    relays: true,
    /* In a Claude chat: the page calls when it opens and when the person sends, and never on its own (GRIM-719). `rev` says which data it shows and `key` names its draft. */
    quiet: false,
    rev: 0,
    key: '',
    /* The agent fills the page in with the person, from the opening to the send: one held call at a time lets it reach the page. */
    isLed: false,
    /* How long the service holds one. */
    holdMs: 0,
    isHolding: false,
    usedAt: 0,
    /* What the person did here, which the app keeps with the card: { key, at, state }. */
    draft: null,
    keptDraft: null,
    keeping: null,
    /* The app has no place for a draft, or did not take it. */
    isUnkept: false,
    again: null,
    /* The mark of the answers that the chat took last. */
    sentMark: '',
    submitSeq: 1,
    submitPending: Object.create(null),
    activeSkill: '',
    hasStarted: false
  };

  /* The tab's own history entry keeps the secret, where a reload finds it and the address does not show it (GRIM-658). */
  var KEPT = 'skillPageSecret';

  /* The secret in the address, and not a link to a part of the page. A link copied with a full stop after it counts. */
  function secretInAddress() {
    var found = /^#(?:secret=)?([0-9a-f]{64})/.exec(window.location.hash);
    return found ? found[1] : '';
  }

  function wasReloaded() {
    try {
      return window.performance.getEntriesByType('navigation')[0].type === 'reload';
    } catch (_) {
      return false;
    }
  }

  function keptSecret() {
    var kept = window.history.state && window.history.state[KEPT];
    return typeof kept === 'string' ? kept : '';
  }

  function dropSecret() {
    state.secret = '';
    if (!keptSecret()) return;
    /* The page may have fields of its own there. */
    var rest = Object.assign({}, window.history.state);
    delete rest[KEPT];
    try {
      window.history.replaceState(Object.keys(rest).length > 0 ? rest : null, '');
    } catch (_) {}
  }

  if (surface === 'browser') {
    state.secret = secretInAddress();
    if (state.secret) {
      try {
        var entry = {};
        entry[KEPT] = state.secret;
        window.history.replaceState(entry, '', window.location.pathname + window.location.search);
      } catch (_) {}
    } else if (wasReloaded()) {
      state.secret = keptSecret();
    } else {
      dropSecret();
    }
    /* The link pasted into a closed tab changes only the hash, which loads nothing. */
    window.addEventListener('hashchange', function () {
      if (state.closed && secretInAddress()) window.location.reload();
    });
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
  var measureDock = function () {};
  function reserveDockRoom(dock) {
    var root = document.documentElement;
    measureDock = function () {
      /* The room is taken off the window's height, so what the app covers at the top is in it too. */
      root.style.setProperty('--sp-dock-h', 'calc(' + dock.offsetHeight + 'px + var(--sp-safe-top, 0px))');
    };
    root.classList.add('sp-hosted');
    measureDock();
    if (typeof ResizeObserver === 'function') new ResizeObserver(measureDock).observe(dock);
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
    /* A page of the kind `page` is in the browser already. */
    if (surface === 'browser' && state.skill !== 'page') {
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

    var detachedBanner = el('div', 'sp-detached-banner', 'The chat pane closed. Your work here is still connected to the Brigade service. What you send from this page waits there for the agent, so look in the chat after you send.');
    detachedBanner.id = 'sp-detached-banner';
    detachedBanner.setAttribute('role', 'status');
    detachedBanner.hidden = !state.paneDetached;
    dock.appendChild(detachedBanner);
    var draftLine = el('div', 'sp-draft-line', 'What you do here may be stored in your Claude account until you press Reset.');
    draftLine.hidden = true;
    dock.appendChild(draftLine);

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
    var heldBanner = el('div', 'sp-elsewhere-banner');
    heldBanner.id = 'sp-held-banner';
    heldBanner.setAttribute('role', 'status');
    heldBanner.hidden = true;
    var againBtn = el('button', 'sp-hosted-btn', 'Try again');
    againBtn.type = 'button';
    againBtn.addEventListener('click', tryAgain);
    heldBanner.appendChild(el('span', '', 'The app did not let this page reach grimoire. What you did here is still here.'));
    heldBanner.appendChild(againBtn);
    dock.appendChild(heldBanner);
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
      draftLine: draftLine,
      elsewhereBanner: elsewhereBanner,
      elsewhereText: elsewhereText,
      heldBanner: heldBanner
    };
    return barRefs;
  }

  function updateBar() {
    var refs = ensureHostedBar();
    refs.badge.textContent = state.skill || 'skill page';
    refs.titleEl.textContent = state.title || '';
    if (state.closed) {
      refs.dot.textContent = state.inBrowser ? 'In your browser' : 'Closed';
      refs.dot.className = 'sp-hosted-status sp-status-closed';
    } else if (state.elsewhere) {
      refs.dot.textContent = 'Open elsewhere';
      refs.dot.className = 'sp-hosted-status';
    } else if (state.connected) {
      refs.dot.textContent = state.verdict || (state.poppedOut ? 'Popped out' : state.quiet && !state.isHolding ? 'Ready' : 'Live');
      refs.dot.className = 'sp-hosted-status ' + (state.verdict && state.verdict !== 'Passed' ? 'sp-status-closed' : 'sp-status-live');
    } else {
      refs.dot.textContent = surface === 'browser' ? 'Reconnecting...' : state.again ? 'Not connected' : 'Connecting...';
      refs.dot.className = 'sp-hosted-status';
    }
    if (refs.openBtn) {
      refs.openBtn.hidden = state.closed || state.elsewhere;
      /* Not `disabled`, which would drop the keyboard focus. */
      refs.openBtn.setAttribute('aria-disabled', String(!state.connected || state.opening));
    }
    if (refs.popoutBtn) {
      refs.popoutBtn.hidden = !state.pageId || state.skill === 'self-check' || state.closed || state.elsewhere;
      refs.popoutLabel.textContent = state.poppedOut ? 'Reopen in browser' : 'Open in browser';
    }
    if (refs.detachedBanner) {
      refs.detachedBanner.hidden = !state.paneDetached || state.elsewhere;
    }
    refs.draftLine.hidden = !state.quiet || (!state.keptDraft && (state.poppedOut || state.closed || state.isUnkept));
    refs.elsewhereBanner.hidden = !state.elsewhere;
    refs.heldBanner.hidden = !state.again || state.closed || state.elsewhere;
    refs.elsewhereText.textContent = !state.elsewhere ? '' : state.quiet
      ? 'The chat has changed this page since. NEXT: Press Use it here. Your answers here stay.'
      : (surface === 'mcp-app' ? 'This page is open in another card of this chat.' : state.opening ? 'This page is now open in your browser.' : 'This page is open in another tab or window.') + ' This copy is paused, so nothing changed here is kept.' + (state.lost && ' ' + state.lost);
    /* Its own observer comes a frame later, and a press until then could land on the bar (GRIM-838). */
    measureDock();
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
    if (surface === 'mcp-app') state.connected = false;
    updateBar();
    if (surface === 'mcp-app') askInit(true);
    else connectBrowserWs();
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
      var desc = el('p', '', 'This skill page is open in your browser. ' + (state.relays ? 'Keep this pane open to relay submissions and messages back to the chat.' : 'What you send there comes into this chat.'));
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
      return { ok: false, code: 'controlNotFound' };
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
      return { ok: false, code: 'controlNotFound' };
    }
    var node = target.node;
    if (isSendProtected(node)) {
      return { ok: false, code: 'sendProtected' };
    }
    if (isResetControl(node)) {
      return { ok: false, code: 'resetProtected' };
    }
    if (target.disabled) {
      return { ok: false, code: 'controlDisabled' };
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
          return { ok: false, code: 'optionNotFound' };
        }
        dispatchInputChange(node);
        return { ok: true, control: serializeControl(target), state: getHostState() };
      }
      node.click();
      return { ok: true, control: serializeControl(target), state: getHostState() };
    }

    if (op === 'fill') {
      if (node.tagName !== 'INPUT' && node.tagName !== 'TEXTAREA') {
        return { ok: false, code: 'notTextInput' };
      }
      if (node.readOnly) {
        return { ok: false, code: 'readOnlyInput' };
      }
      node.focus();
      node.value = String(action.value !== undefined ? action.value : '');
      dispatchInputChange(node);
      return { ok: true, control: serializeControl(target), state: getHostState() };
    }

    return { ok: false, code: 'unknownAct' };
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
        } catch (_) {
          sendWs({ type: 'read_result', requestId: msg.requestId, ok: false });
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
      if (msg.type === 'pane_attached') {
        state.paneDetached = false;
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
          ackEntry.resolve(sayOfSend(msg));
        }
        return;
      }
      if (msg.type === 'close') {
        state.closed = true;
        state.connected = false;
        dropSecret();
        setBarNotice('The chat closed this page. NEXT: Ask in the chat to open it again.');
        updateBar();
        try { ws.close(1000, 'closed'); } catch (_) {}
      }
    });
    ws.addEventListener('close', function (ev) {
      if (state.ws === ws) state.ws = null;
      state.connected = false;
      var lostSubmits = Object.keys(state.submitPending);
      if (lostSubmits.length > 0) {
        /* A page that the chat closed says so, and sends nothing again. */
        if (!state.closed) setBarNotice(NO_ANSWER);
        for (var si = 0; si < lostSubmits.length; si++) {
          var subKey = lostSubmits[si];
          var subEntry = state.submitPending[subKey];
          delete state.submitPending[subKey];
          if (subEntry) subEntry.resolve(false);
        }
      }
      if (ev && ev.code === 4401) {
        state.closed = true;
        dropSecret();
        setBarNotice('This tab could not connect to the chat, so the page is closed here. NEXT: Open the link from the chat, or ask there to open the page again.');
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

  /* -- MCP App connection: the ext-apps App class, which brigade/panel/app-library.ts puts before this script -- */
  var mcpApp = null;
  /* No call gives up waiting on its own: a poll of skill_page_sync waits as long as the service holds it. */
  var NO_TIMEOUT = { timeout: 2147483647 };
  /* The library wants a schema for each answer, and this one has nothing in it for the page. */
  var ANY_ANSWER = { safeParse: function (answer) { return { success: true, data: answer }; } };

  /* The app's theme, or else the system's, until the person presses the page's own button (GRIM-717). */
  var systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  var appTheme = '';
  var schemeChosen = false;
  try { schemeChosen = window.localStorage.getItem('vellum-scheme') !== null; } catch (_) {}

  function followTheme() {
    /* A page of the kind page has a look of its own. */
    var hasOwnLook = surface === 'browser' && state.skill === 'page';
    var scheme = pageDecisions.schemeOf({ isChosen: schemeChosen, hasOwnLook: hasOwnLook, appTheme: appTheme, isSystemDark: systemDark.matches });
    if (!scheme) return;
    if (scheme === 'dark') document.documentElement.setAttribute('data-vl-scheme', 'dark');
    else document.documentElement.removeAttribute('data-vl-scheme');
    if (window.vellum && window.vellum.syncControls) window.vellum.syncControls();
  }

  followTheme();
  systemDark.addEventListener('change', followTheme);
  document.addEventListener('click', function (ev) {
    if (ev.target.closest && ev.target.closest('[data-vl-scheme-toggle]')) schemeChosen = true;
  }, true);

  /* The app's own controls may cover the page's edges: the page keeps clear of them (GRIM-719). */
  function keepClear(insets) {
    ['top', 'right', 'bottom', 'left'].forEach(function (side) {
      var px = Number(insets[side]);
      window.pageLink.safeArea[side] = px > 0 ? px : 0;
      document.documentElement.style.setProperty('--sp-safe-' + side, window.pageLink.safeArea[side] + 'px');
    });
    /* What is placed against the window is placed again. */
    window.dispatchEvent(new Event('resize'));
  }

  function appNow() {
    if (!mcpApp) mcpApp = new McpApps.App({ name: 'grimoire-skill-page', version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] }, { autoResize: false });
    return mcpApp;
  }

  /* Whether the app took the message. It can refuse with an error, or with an answer that says isError. */
  function sendToChat(text) {
    return appNow().sendMessage({ role: 'user', content: [{ type: 'text', text: String(text || '') }] }, NO_TIMEOUT).then(
      function (res) { return !(res && res.isError); },
      function () { return false; }
    );
  }

  /* What stands where the page would be, while it is not drawn: a card is never blank (GRIM-719). */
  var CANT_REACH = "This page can't reach grimoire from here. NEXT: Ask in the chat to open it in the browser.";
  /* A call that is on its way is no lost connection: Claude's own look at a page's call took up to 9.5 s (2026-12-26). */
  var WAITING = 'Still waiting for the app to let this page reach grimoire. This can take some seconds. NEXT: Allow it if the app asks, or ask in the chat to open the page in the browser.';
  var HELD = 'The app did not let this page reach grimoire. NEXT: Press Try again and allow it, or ask in the chat to open the page in the browser.';
  var LEAVING = 'Opening in your browser. This page takes no changes until then. NEXT: Allow it if the app asks.';
  var NOT_OPENED = 'Could not open in browser. NEXT: Ask in the chat to open the page there.';
  var ANSWER_WAIT_MS = 5000;
  /* Between the messages of a chat: as tall as what the page shows, up to a height that leaves the chat in sight. */
  var IS_IN_CHAT = document.documentElement.hasAttribute('data-sp-in-chat');
  var MAX_IN_CHAT_PX = 640;
  /* How long a card with an id waits for the opening's result, which may say that the page is in the browser. */
  var OPENING_WAIT_MS = 1000;
  var NO_ANSWER = 'This send got no answer. NEXT: Look in the chat. If it is not there, send it again.';
  var HELD_SEND = 'The app did not let this send through. NEXT: Send it again, and allow it if the app asks.';
  /* For a change that came to the service after the page had moved, and after a newer change in the card that has it. */
  var NO_DRAFT = 'The app could not keep what you did here. NEXT: Send it before you leave this card.';
  var NOT_EMPTIED = 'The app may still have what you did here. NEXT: ';
  var NOT_RESET = 'What you sent may still be kept on this computer. NEXT: Press Reset again.';
  /* Between two times that the app is given the draft, which it may pass on to the person's account. */
  var DRAFT_MS = 1000;
  var LOST = 'Your last change here came too late and was not kept. NEXT: ';
  var NOT_SAVED = 'Your last change here was not saved. NEXT: ';
  /* The service's words for a page that is not there for this chat: noPage and notForLead in service/words.ts. */
  var IS_GONE = /^Refused: (No skill page with that id is open|That skill page belongs to another chat)\./;

  function sayInPlace(text) {
    if (state.activeSkill || state.poppedOut) return;
    var opening = document.getElementById('sp-opening');
    if (opening) opening.textContent = text;
  }

  /* Why the page is not drawn yet, once the wait is over. */
  function sayWhyLate() {
    if (!state.isLate || state.closed || state.wasRefused || state.again) return;
    sayInPlace(state.asking && !state.hasFailed ? WAITING : CANT_REACH);
  }

  /* `isKept`: whether the service took the draft of a page that calls only at a press. */
  function endAsGone(isKept, isOld) {
    /* The service has this card's draft now, or something newer, and nobody can press Reset here any more. */
    if (isKept || isOld) {
      if (!state.keptDraft && !state.hasStarted) state.keptDraft = draftNow();
      keepDraft(null);
    }
    state.closed = true;
    state.connected = false;
    updateBar();
    /* The service keeps the answers of the skills' own pages alone, and a page that was never drawn doesn't know its skill. */
    if (isKept === undefined) isKept = state.skill && state.skill !== 'page' && !state.quiet;
    var words = 'This page has closed. NEXT: Ask in the chat to open it again' + (isKept ? '; your answers are kept.' : '.');
    sayInPlace(words);
    if (state.activeSkill) {
      setPaused(true);
      setBarNotice(words);
    }
  }

  /* What the person reads when the service refuses their press. For a page that is gone, the service's next step is one for the model. */
  function sayRefused(words) {
    if (IS_GONE.test(words)) endAsGone();
    else setBarNotice(/NEXT:/.test(words) ? words : words + ' NEXT: Try again, or ask in the chat to open the page again.');
  }

  /* A refusal comes back as { refused: its words }. A copy that is no longer the live one gets { elsewhere: true }, and pauses. */
  function callSync(args) {
    var view = state.view;
    if (view) args.view = view;
    if (state.quiet && args.op !== 'init') args.rev = state.rev;
    return appNow().callServerTool({ name: 'skill_page_sync', arguments: args }, NO_TIMEOUT).then(function (res) {
      var answer = answerOf(res);
      /* A call that a paused copy made has nothing to pause, and its answer can come after the person took the page back. */
      if (answer.elsewhere && view && args.op !== 'init' && state.view === view) pauseHere();
      return answer;
    });
  }

  function answerOf(res) {
    var text = res && res.content && res.content[0] && res.content[0].text;
    if (res && res.isError) return { refused: String(text || 'Refused: The service gave no reason. NEXT: Ask in the chat to open the page again.') };
    if (res && res.structuredContent) return res.structuredContent;
    if (typeof text === 'string') {
      try { return JSON.parse(text); } catch (_) { return { text: text }; }
    }
    return res || {};
  }

  function pauseHere() {
    state.view = '';
    state.elsewhere = true;
    setPaused(true);
    setBarNotice('');
    updateBar();
  }

  /* What each page's send is about, as it stands in the page's state. What the person only looks at is left out where the send leaves it out. */
  var ANSWERS = {
    'eagle-eye': ['sel'],
    contract: ['answers', 'edits'],
    groundtrack: ['graphId', 'runIndex', 'move', 'tab', 'view', 'layer']
  };

  /* A digest of the page's answers, by which it knows them again when it comes back. The service keeps this and never the answers. */
  function answersMark() {
    var host = window.__skillPageHost;
    var keys = ANSWERS[state.activeSkill];
    if (!keys || !host) return '';
    var now = host.getState();
    /* An answer that came back is marked `restored`, and its fields can come in another order; it is still the same answer. */
    var text = JSON.stringify(keys.map(function (key) { return now[key]; }), function (_, value) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.keys(value).sort().filter(function (name) { return name !== 'restored'; }).map(function (name) { return [name, value[name]]; });
    });
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return state.activeSkill + '-' + text.length + '-' + (hash >>> 0).toString(16);
  }

  /* "Sent to chat." stands for as long as the page shows the answers that were sent. */
  function showSent() {
    var said = ensureHostedBar().noticeEl.textContent;
    var isSame = Boolean(state.sentMark) && state.sentMark === answersMark();
    if (isSame && !said) setBarNotice(pageDecisions.SENT);
    if (!isSame && said === pageDecisions.SENT) setBarNotice('');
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
    if (!tpl) {
      state.activeSkill = '';
      sayInPlace(CANT_REACH);
      return;
    }
    if (mount && tpl.content) {
      mount.textContent = '';
      mount.hidden = false;
      var popCard = document.getElementById('sp-popout-card');
      if (popCard) popCard.hidden = true;
      document.documentElement.setAttribute('data-vl-theme', 'sheet');
      mount.appendChild(document.importNode(tpl.content, true));
    }

    var mounts = window.__skillMounts;
    if (mounts && typeof mounts[skill] === 'function') {
      try {
        mounts[skill](payload.data, payload.extra || {});
      } catch (err) {
        setBarNotice('View error: ' + String(err && err.message || err) + '. NEXT: Tell the agent in the chat what this line says, so that it can open the page again.');
      }
    }
    if (state.savedState !== null && state.savedState !== undefined) {
      applySavedState(state.savedState);
    }
  }

  /* Does what the agent asks, and gives the call that says how it went. */
  function answerTo(cmd) {
    var said;
    /* On its way to the browser the page takes no change, the agent's neither. */
    if (cmd.kind === 'act') said = state.leaving ? { ok: false, code: 'pageDisconnected' } : performAct(cmd.action);
    else {
      try {
        said = { ok: true, result: readControls() };
      } catch (_) {
        said = { ok: false };
      }
    }
    return Object.assign({ op: 'ack', pageId: state.pageId, requestId: cmd.id }, said);
  }

  function handleSyncCommand(cmd) {
    if (!cmd || !cmd.id) return Promise.resolve();
    if (cmd.kind === 'read' || cmd.kind === 'act') return callSync(answerTo(cmd));
    if (cmd.kind === 'reload') {
      /* A template can save as it redraws. Leave the destination's answers alone while a press is on its way. */
      state.rev = cmd.rev;
      state.starting = Boolean(state.leaving || state.poppedOut);
      applyReload(cmd);
      state.starting = false;
      if (state.leaving && state.leaving.retryAfterReload <= state.rev && !state.elsewhere && !state.closed) requestPopout();
      state.sentMark = cmd.sentMark || '';
      showSent();
      return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: true });
    }
    if (cmd.kind === 'state') {
      /* The last save of the card that had the page came after the page did. What the person changed here since is newer. */
      var isNewest = !state.hasSaved;
      if (isNewest) {
        state.starting = true;
        state.sentMark = cmd.sentMark || '';
        applySavedState(cmd.savedState, 'back');
        state.starting = false;
        showSent();
      }
      return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: isNewest, code: isNewest ? undefined : 'newer' });
    }
    if (cmd.kind === 'sent') {
      state.sentMark = cmd.sentMark;
      showSent();
      return Promise.resolve();
    }
    if (cmd.kind === 'wake') {
      /* Only a send that is still this pane's to give comes with its text, so none gets into the chat twice. */
      callSync({ op: 'claim', pageId: state.pageId, requestId: cmd.id }).then(function (claimed) {
        if (!claimed || !claimed.wakeText) return undefined;
        return sendToChat(claimed.wakeText).then(function (taken) {
          return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: taken });
        });
      }).catch(function () {});
      /* The app may ask the person first. The pane goes on calling meanwhile, or the service would take it for closed. */
      return Promise.resolve();
    }
    if (cmd.kind === 'close') {
      state.polling = false;
      endAsGone();
      return callSync({ op: 'ack', pageId: state.pageId, requestId: cmd.id, ok: true });
    }
    return Promise.resolve();
  }

  /* What an app that asks the person says of a call it did not pass on. The service's and its shim's own words are neither. */
  function isHeldByApp(error) {
    return Boolean(cardNow()) && !/^Refused: |Brigade service/.test(String(error && error.message || error));
  }

  /* Such an app may ask the person at each call, so a call it held is made again only at their press. */
  function holdCalls(again) {
    state.again = again;
    state.connected = false;
    sayInPlace(HELD);
    updateBar();
  }

  function tryAgain() {
    var again = state.again;
    state.again = null;
    updateBar();
    if (again) again();
  }

  function pollLoop() {
    if (surface !== 'mcp-app' || !state.pageId || state.closed || state.polling) return;
    state.polling = true;
    (function step() {
      if (state.closed || !state.pageId) {
        state.polling = false;
        return;
      }
      var began = Date.now();
      callSync({
        op: 'poll',
        pageId: state.pageId
      }).then(function (res) {
        if (res && res.refused) {
          if (!IS_GONE.test(res.refused)) throw new Error(res.refused);
          state.polling = false;
          endAsGone();
          return;
        }
        if (res && res.elsewhere) {
          state.polling = false;
          /* This copy may have taken the page back while the poll was on its way. */
          if (state.view) pollLoop();
          return;
        }
        if (!state.connected) {
          state.connected = true;
          updateBar();
        }
        if (res && res.closed) {
          state.polling = false;
          endAsGone();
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
          /* After a held call, with no timer: a browser holds those of a hidden page back, up to a minute, and the service would
             take the pane for closed. The same after a command, which comes once. An empty answer at once, as while the service
             restarts, waits for a timer, so the pane never spins. */
          if (cmds.length > 0 || Date.now() - began >= 500) step();
          else setTimeout(step, 0);
        });
      }).catch(function () {
        if (!state.closed) setTimeout(step, 500);
        else state.polling = false;
      });
    })();
  }

  /* A call that has no answer by then was asked of somebody who has not said, or it is lost. */
  var UNANSWERED_MS = 45000;
  /* Claude looks at a call for some seconds when it asks nobody, 5.4 at most in the real app (2026-12-26). Two calls in a row that
     took this much longer than they were held were asked of the person. */
  var ASKED_MS = 6000;
  var UNUSED_MS = 300000;

  function stopHolding() {
    state.isLed = false;
    state.isHolding = false;
    updateBar();
  }

  /* One call that the service holds until the agent wants something of the page. It is never made again after one that was refused,
     asked of the person or not answered. With nobody at the page it pauses, and the next touch starts it. */
  function holdOpen() {
    if (!state.isLed || state.isHolding || state.closed || state.poppedOut) return;
    state.isHolding = true;
    updateBar();
    var slow = 0;
    (function ask(answer) {
      var began = Date.now();
      var used = state.usedAt;
      var isLast = began + state.holdMs - used >= UNUSED_MS;
      var late = setTimeout(stopHolding, UNANSWERED_MS);
      callSync(Object.assign(answer || { op: 'poll', pageId: state.pageId }, { hold: true, isLast: isLast })).then(function (res) {
        clearTimeout(late);
        slow = Date.now() - began - res.heldMs > ASKED_MS ? slow + 1 : 0;
        if (res.refused || res.isOver || res.elsewhere || res.closed || slow > 1) stopHolding();
        var answers = (Array.isArray(res.commands) ? res.commands : []).map(answerTo);
        if (answers.length) state.usedAt = Date.now();
        /* The last answer goes with the next held call, which saves one. */
        var next = state.isHolding ? answers.pop() : undefined;
        return answers.reduce(function (before, one) {
          return before.then(function () { return callSync(one); });
        }, Promise.resolve()).then(function () {
          if (!state.isHolding) return;
          if (!next && isLast && state.usedAt === used) {
            state.isHolding = false;
            updateBar();
          } else ask(next);
        });
      }).catch(function () {
        clearTimeout(late);
        stopHolding();
      });
    })();
  }

  ['click', 'keydown', 'input'].forEach(function (kind) {
    document.addEventListener(kind, function () {
      state.usedAt = Date.now();
      holdOpen();
    }, true);
  });

  /* The app's id of this card, where it gives one. */
  function cardNow() {
    var info = (appNow().getHostContext() || {}).toolInfo;
    return info && info.id !== undefined && info.id !== null ? String(info.id) : '';
  }

  /* Asks the service for the page, by the card's id or the page's own. The page draws from this answer alone, never from the
     opening's data, which may be old by now. `take`: the person pressed Use it here. */
  function askInit(take) {
    var pageId = state.pageId;
    var card = cardNow();
    if (state.asking || state.closed || !(pageId || card)) return;
    state.asking = true;
    sayWhyLate();
    var ask = { op: 'init' };
    if (pageId) ask.pageId = pageId;
    if (card) ask.card = card;
    if (take) ask.take = true;
    if (IS_IN_CHAT) {
      ask.quiet = true;
      /* A service that no longer knows the page keeps the draft for its next opening. */
      var draft = draftNow();
      if (draft && !state.hasStarted) Object.assign(ask, draft);
    }
    var askedAt = Date.now();
    callSync(ask).then(function (res) {
      state.clockGap = gapOf(res.now, askedAt);
      if (res.refused && !IS_GONE.test(res.refused)) throw new Error(res.refused);
      state.asking = false;
      if (state.closed) return;
      if (res.unknown) {
        /* The opening result, with the page's id, came meanwhile or is still to come. */
        if (state.pageId !== pageId) askInit(take);
        else sayWhyLate();
        return;
      }
      if (res.refused || res.closed) {
        endAsGone(res.isKept, res.isOld);
        return;
      }
      start(res);
    }).catch(function (error) {
      /* The opening's result came meanwhile and said what stands here. */
      if (state.closed || state.wasRefused) return;
      if (isHeldByApp(error)) {
        holdCalls(function () {
          state.asking = false;
          state.hasFailed = false;
          askInit(take);
        });
        return;
      }
      state.hasFailed = true;
      sayWhyLate();
      setTimeout(function () {
        state.asking = false;
        askInit(take);
      }, ANSWER_WAIT_MS);
    });
  }

  /* The person works on the page in their browser, so this card asks for nothing and says where the page is. */
  function endAsInBrowser(isShown) {
    state.closed = true;
    state.connected = false;
    state.inBrowser = isShown === true;
    updateBar();
    sayInPlace(isShown ? 'This page is open in your browser.' : 'No browser shows this page now. NEXT: Ask in the chat for its link.');
  }

  /* What the self-check's page measures with (brigade/pages/self-check.html). */
  function linkCheck() {
    window.pageLink.check = {
      app: appNow(),
      openedBy: function () { return state.openedBy; },
      over: function (verdict) {
        state.verdict = verdict;
        updateBar();
      },
      call: function (payload) {
        var args = { op: 'check', pageId: state.pageId, payload: payload };
        if (state.view) args.view = state.view;
        return appNow().callServerTool({ name: 'skill_page_sync', arguments: args }, NO_TIMEOUT).then(function (res) {
          return { answer: answerOf(res), as: res && res.structuredContent ? 'data' : 'text' };
        });
      }
    };
  }

  /* This card's own draft: from its memory, or from the app when the card has loaded again. */
  function draftNow() {
    if (state.draft || state.activeSkill) return state.draft;
    var kept = (appNow().getHostContext() || {}).viewState;
    return kept && typeof kept.key === 'string' && typeof kept.at === 'number' && kept.state ? { key: kept.key, at: kept.at, state: kept.state } : null;
  }

  /* How far the service's clock is ahead of this device's. The answer to a call can take seconds, so the service read its clock at some
     moment since `askedAt`: where both clocks can be the same they are, and else the gap is the smallest there can be. */
  function gapOf(now, askedAt) {
    if (!now) return 0;
    return Math.max(now - Date.now(), Math.min(0, now - askedAt));
  }

  /* When the person did what they do now, by the service's clock, for cards on two devices are compared. Each time is after the one before, also within a millisecond. */
  function actedAt() {
    state.actedAt = Math.max(Date.now() + (state.clockGap || 0), (state.actedAt || 0) + 1);
    return state.actedAt;
  }

  /* The app keeps one small thing for a card, and that is no call of a tool. It gets the newest draft, one at a time. */
  function keepDraft(draft) {
    state.draft = draft;
    if (!state.keeping) state.keeping = setTimeout(giveDraft, DRAFT_MS);
  }

  function giveDraft() {
    clearTimeout(state.keeping);
    var given = state.draft;
    if (given === state.keptDraft) {
      state.keeping = null;
      return Promise.resolve();
    }
    state.keeping = -1;
    return appNow().request({ method: 'ui/set-view-state', params: { state: given } }, ANY_ANSWER).then(function () {
      state.isUnkept = false;
      state.keptDraft = given;
      saySaved();
    }, function () {
      /* What it took before is still there, and the page goes on saying so. */
      state.isUnkept = !state.keptDraft;
      state.saveNotice = given ? NO_DRAFT : state.poppedOut || state.closed ? NOT_EMPTIED + 'Ask in the chat to open this page again, and press Reset there.' : NOT_EMPTIED + 'Press Reset again.';
      setBarNotice(state.saveNotice);
    }).then(function () {
      state.keeping = null;
      updateBar();
      if (state.draft !== given) keepDraft(state.draft);
    });
  }

  function start(res) {
    /* `connected` goes back to false when the app holds a call. Asking again then would bring older answers over the person's. */
    state.hasStarted = true;
    if (res.inBrowser) {
      endAsInBrowser(res.isShown);
      return;
    }
    state.connected = true;
    state.hasSaved = false;
    state.lost = '';
    state.view = String(res.view || '');
    state.sentMark = String(res.sentMark || '');
    state.relays = res.relays !== false;
    state.starting = true;
    if (res.skill === 'self-check') linkCheck();
    state.quiet = res.quiet === true;
    window.pageLink.isQuiet = state.quiet;
    state.isLed = res.isLed === true;
    state.holdMs = Number(res.holdMs) || 0;
    state.rev = res.rev;
    if (state.quiet) {
      state.key = String(res.key);
      state.draft = draftNow();
      /* The app has this one already, and Reset must take it away there also when the page doesn't use it. */
      if (!state.activeSkill) state.keptDraft = state.draft;
      if (state.draft && !state.activeSkill) {
        /* The person has pressed Reset in another copy of this page since. */
        if (state.draft.at <= res.clearedAt) keepDraft(null);
        else if (state.draft.key !== state.key) state.draft = null;
      }
      /* What the person does from here on comes after what this answer tells of. */
      state.actedAt = Math.max(state.actedAt || 0, res.clearedAt || 0, state.draft ? Math.min(state.draft.at, res.now || 0) : 0);
      if (state.draft) res.savedState = state.draft.state;
    }
    if (state.activeSkill) {
      /* Back from another card, whose answers and draft are the newer ones. */
      applyReload(res);
      if (!state.quiet) applySavedState(res.savedState, 'back');
      state.poppedOut = Boolean(res.poppedOut);
      if (state.poppedOut) showPopoutCard();
    } else {
      mountMcpSkillView(res);
    }
    state.starting = false;
    /* The chat changed the page, and the page carried over the answers that still fit it. */
    if (state.draft && state.draft.key !== state.key) keepDraft({ key: state.key, at: actedAt(), state: getHostState() });
    if (res.elsewhere) {
      pauseHere();
      return;
    }
    setPaused(Boolean(state.leaving));
    updateBar();
    showSent();
    /* No command goes to the self-check, and an app may ask the person about each call. */
    if (res.skill !== 'self-check' && !state.quiet) pollLoop();
    state.usedAt = Date.now();
    holdOpen();
  }

  /* The page's id, from the opening's data or from the line of its own in its text. */
  function openingOf(result) {
    var data = result.structuredContent;
    if (data && data.pageId) return { pageId: data.pageId, inBrowser: data.inBrowser === true, isShown: data.isShown === true };
    var text = result.content && result.content[0] && result.content[0].text;
    /* The last such line is the service's own: a title above it can hold one too. */
    var lines = String(text || '').match(/^page_id: \S+( surface=browser( not_shown)?)?$/gm);
    if (!lines) return null;
    var words = lines[lines.length - 1].split(' ');
    return { pageId: words[1], inBrowser: words.length > 2, isShown: words.length === 3 };
  }

  /* A page that reports the height of its window gets that and its own edges on top, again and again, up to the app's limit. */
  function sizeInChat(app) {
    var root = document.documentElement;
    function tell() {
      var isFull = (app.getHostContext() || {}).displayMode === 'fullscreen';
      root.classList.toggle('sp-in-chat', !isFull);
      if (isFull) return;
      /* The dock's own observer may come a frame later, and the page would ask for a height with the old dock in it. */
      measureDock();
      var box = root.getBoundingClientRect();
      void app.sendSizeChanged({ width: Math.ceil(box.width), height: Math.min(Math.ceil(box.height), MAX_IN_CHAT_PX) }).catch(function () {});
    }
    app.addEventListener('hostcontextchanged', tell);
    tell();
    if (typeof ResizeObserver === 'function') new ResizeObserver(tell).observe(root, { box: 'border-box' });
  }

  function startMcpApp() {
    var app = appNow();
    document.documentElement.classList.add('sp-in-app');
    setTimeout(function () {
      state.isLate = true;
      sayWhyLate();
    }, ANSWER_WAIT_MS);
    app.addEventListener('toolresult', function (result) {
      var opening = openingOf(result);
      if (opening) {
        state.openedBy = result.structuredContent && result.structuredContent.pageId ? 'data' : 'text';
        if (opening.inBrowser && !state.connected) {
          endAsInBrowser(opening.isShown);
          return;
        }
        /* The card's id may have brought the page already. Asking again would take it from this very copy. */
        if (state.hasStarted) return;
        if (!state.pageId) state.pageId = String(opening.pageId);
        askInit();
      } else if (result.isError) {
        state.wasRefused = true;
        sayInPlace(result.content && result.content[0] && result.content[0].text || CANT_REACH);
      }
    });
    app.addEventListener('hostcontextchanged', function (changes) {
      if (changes.safeAreaInsets) keepClear(changes.safeAreaInsets);
      if (!changes.theme) return;
      appTheme = changes.theme;
      followTheme();
    });
    app.onteardown = function () {
      var shouldDetach = !state.closed && !state.quiet && Boolean(state.pageId && state.view);
      state.closed = true;
      state.polling = false;
      if (shouldDetach) void callSync({ op: 'detach', pageId: state.pageId }).catch(function () {});
      if (state.quiet && state.draft !== state.keptDraft) return giveDraft().then(function () { return {}; });
      return Promise.resolve({});
    };

    app.connect(new McpApps.PostMessageTransport(window.parent, window.parent)).then(function () {
      var context = app.getHostContext() || {};
      appTheme = context.theme || '';
      followTheme();
      keepClear(context.safeAreaInsets || {});
      updateBar();
      setTimeout(function () { if (!state.hasStarted && !state.wasRefused) askInit(); }, cardNow() ? OPENING_WAIT_MS : 0);
      if (IS_IN_CHAT) sizeInChat(app);
      else if (typeof ResizeObserver === 'function' && document.body) {
        var ro = new ResizeObserver(function () {
          var rect = document.documentElement.getBoundingClientRect();
          void app.sendSizeChanged({
            width: Math.ceil(rect.width),
            height: Math.ceil(document.documentElement.scrollHeight || rect.height)
          }).catch(function () {});
        });
        ro.observe(document.body);
      }
    }, function () {});
  }

  /* The person may have changed an answer since the send: then the bar says nothing. */
  function saySent(mark) {
    state.sentMark = mark;
    setBarNotice('');
    showSent();
    return true;
  }

  /* -- Public pageLink API -- */
  /* Says in the bar what became of a send, and answers whether it was taken. */
  function sayOfSend(answer) {
    var said = pageDecisions.afterSend(answer);
    setBarNotice(said.notice);
    window.pageLink.wasKept = said.isKept;
    return said.isTaken;
  }

  /* Gives the draft of a page that is gone to its next opening. */
  function handOver(draft) {
    return callSync(Object.assign({ op: 'init', pageId: state.pageId, quiet: true }, draft)).then(function (kept) { return Boolean(kept.isKept); }, function () { return false; });
  }

  function sendSubmission(text, payload) {
    var txt = text === undefined || text === null ? '' : String(text);
    window.pageLink.wasKept = false;
    setBarNotice('Sending…');
    if (surface === 'browser') {
      var submitId = 'sub-' + (state.submitSeq++);
      return new Promise(function (resolve) {
        state.submitPending[submitId] = { resolve: resolve };
        if (!sendWs({ type: 'submit', id: submitId, text: txt, payload: payload })) {
          delete state.submitPending[submitId];
          setBarNotice('Not connected to the Brigade service yet. NEXT: Send it again when this bar says Live. If it does not, ask in the chat to open the page again.');
          resolve(false);
        }
      });
    }
    var mark = answersMark();
    var send = { op: 'submit', pageId: state.pageId, text: txt, payload: payload, mark: mark };
    if (state.quiet) Object.assign(send, { state: getHostState(), key: state.key, at: actedAt() });
    var given = state.draft;
    return callSync(send).then(function (res) {
      if (res && res.elsewhere) return false;
      if (res && res.closed) {
        var later = state.draft === given ? null : state.draft;
        endAsGone(Boolean(res.isKept));
        /* What the person did while the send was on its way goes to the next opening too, and stays here until the service has it. */
        if (res.isKept && later) {
          keepDraft(later);
          handOver(later).then(function (isKept) {
            if (isKept && state.draft === later) keepDraft(null);
          });
        }
        return false;
      }
      if (res && res.refused) {
        sayRefused(isHeldByApp(res.refused) ? HELD_SEND : res.refused);
        return false;
      }
      if (res && res.ok === false) return sayOfSend(res);
      if (res && res.wakeText) {
        return sendToChat(res.wakeText).then(function (taken) {
          if (!taken) return sayOfSend({ ok: false, error: res.ifRefused.error, next: res.ifRefused.next, isKept: true });
          /* The service knows whether Reset or another draft came while the app took the send. */
          return callSync({ op: 'sent', pageId: state.pageId, submission: res.submission }).then(function (kept) {
            return kept.ok ? String(kept.sentMark || '') : mark;
          }, function () { return mark; }).then(saySent);
        });
      }
      if (state.isLed) stopHolding();
      return saySent(mark);
    }, function () {
      setBarNotice(NO_ANSWER);
      return false;
    });
  }

  function saveState(nextState, opts) {
    if (state.starting) return Promise.resolve(true);
    var reset = Boolean(opts && opts.reset);
    state.savedState = nextState === undefined ? null : nextState;
    if (surface === 'browser') {
      return Promise.resolve(sendWs({ type: 'state', state: state.savedState, reset: reset }));
    }
    state.hasSaved = true;
    if (reset) state.sentMark = '';
    showSent();
    if (!state.pageId) return Promise.resolve(false);
    if (state.quiet) {
      /* Until the service has forgotten what was sent, an empty draft keeps that from coming back. */
      keepDraft({ key: state.key, at: actedAt(), state: state.savedState || {} });
      if (!reset) return Promise.resolve(true);
      var emptied = state.draft;
      return callSync({ op: 'state', pageId: state.pageId, key: state.key, at: emptied.at, state: null, reset: true }).catch(function () { return {}; }).then(function (res) {
        if (res.ok !== true) setBarNotice(NOT_RESET);
        else if (state.draft === emptied) keepDraft(null);
        return res.ok === true;
      });
    }
    var hadPage = Boolean(state.view);
    return callSync({ op: 'state', pageId: state.pageId, rev: state.rev, state: state.savedState, reset: reset }).catch(function () { return { ok: false }; }).then(function (res) {
      var isSaved = !res.refused && res.ok !== false && (!res.elsewhere || Boolean(res.isKept));
      if (isSaved) saySaved();
      /* What went to the browser had this change in it. */
      else if (hadPage && !state.poppedOut) sayNotSaved(res);
      return isSaved;
    });
  }

  /* Each save holds all that the page keeps, so one that is kept makes up for those before it. */
  function saySaved() {
    if (state.saveNotice && ensureHostedBar().noticeEl.textContent === state.saveNotice) setBarNotice('');
    state.saveNotice = '';
    if (!state.lost) return;
    state.lost = '';
    updateBar();
  }

  function sayNotSaved(res) {
    if (res.refused && IS_GONE.test(res.refused)) return;
    var words = res.elsewhere ? LOST : NOT_SAVED;
    if (res.poppedOut) words += 'Make the change again in the copy of this page in your browser.';
    else if (state.elsewhere) words += 'Press Use it here, and make the change again.';
    else if (res.error) words = res.error + ' NEXT: ' + res.next;
    else words += 'If you still see it here, make any other change to save both. If not, make it again.';
    if (state.elsewhere) {
      state.lost = words;
      updateBar();
      return;
    }
    state.saveNotice = words;
    setBarNotice(words);
  }

  function loadState() {
    return Promise.resolve(state.savedState);
  }

  function requestPopout() {
    if (surface !== 'mcp-app' || !state.pageId) return;
    /* What the browser copy starts with is what stands here now, so a change that comes from another card after this is too late,
       and the person can make none here until the answer comes. A second press asks again, for a call may be lost. */
    state.hasSaved = true;
    var presses = state.leaving = state.leaving || { count: 0 };
    delete presses.retryAfterReload;
    presses.count++;
    setPaused(true);
    setBarNotice(LEAVING);
    var args = { op: 'popout', pageId: state.pageId };
    /* Before the page is drawn it has no answers to give but its draft. One without a draft has nothing that the service lacks. */
    var draft = draftNow();
    if (draft) Object.assign(args, draft);
    else if (state.hasStarted && !state.quiet) Object.assign(args, { state: getHostState(), rev: state.rev });
    callSync(args).then(function (res) {
      if (res.retryAfterReload && state.leaving === presses && !state.closed && !state.elsewhere) {
        presses.count--;
        if (state.rev >= res.retryAfterReload) requestPopout();
        else presses.retryAfterReload = res.retryAfterReload;
        return;
      }
      if (!stays(presses, Boolean(res && res.ok))) return;
      if (res && res.ok) {
        /* The browser's copy has the answers now, and what stands here only gets older. */
        if (state.quiet) keepDraft(null);
        state.poppedOut = true;
        updateBar();
        showPopoutCard();
        /* The app let this call through, so what it held before can go on. */
        if (state.again) tryAgain();
        if (res.url && !res.openedByHost) {
          void appNow().openLink({ url: String(res.url) }, NO_TIMEOUT).catch(function () {});
        }
      } else if (res && (res.refused || res.error)) {
        if (res.refused && isHeldByApp(res.refused)) setBarNotice(NOT_OPENED);
        else if (draft && IS_GONE.test(res.refused)) {
          /* What is changed before the service has the draft would be in neither. */
          setPaused(true);
          handOver(draft).then(function (isKept) {
            setPaused(false);
            endAsGone(isKept);
          });
        }
        else sayRefused(res.refused || res.error + ' NEXT: ' + res.next);
      }
    }, function () {
      if (stays(presses, false)) setBarNotice(NOT_OPENED);
    });
  }

  /* Takes the answer to a press, and says whether it counts. The page takes input again once it opened, or when no press is left that
     may still open it: that one would bring older answers along. */
  function stays(presses, isOpen) {
    presses.count--;
    if (state.leaving !== presses) return isOpen;
    if (!isOpen && presses.count > 0) return false;
    state.leaving = null;
    setPaused(state.elsewhere === true || state.closed === true);
    if (ensureHostedBar().noticeEl.textContent === LEAVING) setBarNotice('');
    return true;
  }

  window.pageLink = {
    on: true,
    surface: surface,
    send: sendSubmission,
    /* The last send did not reach the chat, but Brigade kept it and the bar says what to do, so the page offers no copy. */
    wasKept: false,
    /* The chat gets what the person sends and can read nothing before that, but for a page that the agent fills in with the person. */
    isQuiet: false,
    /* The edges, in px, that the app's own controls cover. A page that places a box against the window keeps it inside them. */
    safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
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
