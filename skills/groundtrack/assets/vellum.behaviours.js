/* VELLUM · BEHAVIOURS
   Zero-dependency delegated interaction wiring via data-vl-* attributes.
   No inline style attributes or external requests; safe inside CSP-strict
   offline documents as well as modular web apps. */
(function (root) {
  'use strict';

  var vellum = root.vellum || (root.vellum = {});
  var SCHEME_KEY = 'vellum-scheme';
  var SPLIT_PREFIX = 'vellum-split:';
  var EDGE = 12;
  var GAP = 9;
  var REST = 300;
  var ARM_MS = 4000;
  var UNDO_GRACE_MS = 10000;
  var HOT_SETTLE_MS = 260;
  var SPLIT_MIN = 96;
  var COPY_CLEAR = 4000;

  vellum.placeAt = function (box, card, view, opts) {
    var gap = opts && opts.gap != null ? opts.gap : GAP;
    var edge = opts && opts.edge != null ? opts.edge : EDGE;
    var middle = (box.left + box.right) / 2;
    var want = opts && opts.align === 'start' ? box.left : middle - card.width / 2;
    var left = Math.max(edge, Math.min(want, view.width - card.width - edge));
    var top = box.bottom + gap;
    var above = top + card.height > view.height - edge;
    if (above) top = box.top - card.height - gap;
    return {
      left: left,
      top: Math.max(edge, top),
      above: above,
      lead: Math.max(edge, Math.min(middle - left, card.width - edge))
    };
  };

  vellum.helpAt = function (box, note, view) {
    return vellum.placeAt(box, note, view);
  };

  vellum.popupAt = function (box, popup, view) {
    return vellum.placeAt(box, popup, view, { gap: 0, align: 'start' });
  };

  vellum.step = function (index, move, count) {
    if (count < 1) return -1;
    if (move === 'home') return 0;
    if (move === 'end') return count - 1;
    if (index < 0) return move > 0 ? 0 : count - 1;
    return ((index + move) % count + count) % count;
  };

  vellum.tourSteps = function (items, set) {
    var want = set || '';
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var n = Number(items[i].n);
      if ((items[i].set || '') === want && isFinite(n)) out.push({ i: i, n: n });
    }
    out.sort(function (a, b) { return a.n - b.n || a.i - b.i; });
    return out.map(function (o) { return o.i; });
  };

  vellum.tourMove = function (index, move, count) {
    if (count < 1) return -1;
    var next = index + move;
    if (next >= count) return -1;
    return Math.max(0, next);
  };

  vellum.resetTimes = { arm: ARM_MS, grace: UNDO_GRACE_MS, settle: HOT_SETTLE_MS };

  vellum.resetIdle = function () {
    return { phase: 'idle', at: 0, left: false, back: false, hot: false, cold: -1, fire: null };
  };

  vellum.resetOffered = function (s) {
    return s.phase === 'reset' && s.left && s.back && s.hot;
  };

  vellum.resetNext = function (s, event, now) {
    var n = {
      phase: s.phase, at: s.at, left: s.left, back: s.back,
      hot: s.hot, cold: s.cold, fire: null
    };
    if (n.phase === 'armed' && now - n.at >= ARM_MS) n.phase = 'idle';
    if (n.phase === 'reset' && now - n.at >= UNDO_GRACE_MS) {
      n.phase = 'idle'; n.left = false; n.back = false;
    }
    if (n.cold >= 0 && now - n.cold >= HOT_SETTLE_MS) {
      n.hot = false; n.cold = -1;
      if (n.phase === 'reset') { n.left = true; n.back = false; }
    }
    if (event === 'enter') {
      n.hot = true; n.cold = -1;
      if (n.phase === 'reset' && n.left) n.back = true;
    } else if (event === 'leave') {
      if (n.cold < 0) n.cold = now;
      if (n.phase === 'armed') n.phase = 'idle';
    } else if (event === 'press') {
      n.hot = true; n.cold = -1;
      if (n.phase === 'idle') { n.phase = 'armed'; n.at = now; }
      else if (n.phase === 'armed') {
        n.phase = 'reset'; n.at = now; n.left = false; n.back = false; n.fire = 'reset';
      } else if (vellum.resetOffered(n)) {
        n.phase = 'idle'; n.left = false; n.back = false; n.fire = 'undo';
      }
    }
    return n;
  };

  vellum.resetDue = function (s) {
    var due = Infinity;
    if (s.phase === 'armed') due = s.at + ARM_MS;
    else if (s.phase === 'reset') due = s.at + UNDO_GRACE_MS;
    if (s.cold >= 0) due = Math.min(due, s.cold + HOT_SETTLE_MS);
    return due;
  };

  vellum.splitClamp = function (value, min, max) {
    var v = Math.round(Number(value));
    if (!isFinite(v)) return min;
    return Math.max(min, Math.min(v, Math.max(min, max)));
  };

  vellum.splitStep = 24;
  vellum.splitMove = function (size, move, min, max) {
    if (move === 'home') return vellum.splitClamp(min, min, max);
    if (move === 'end') return vellum.splitClamp(max, min, max);
    var steps = Math.abs(move) > 1 ? 4 : 1;
    return vellum.splitClamp(size + (move < 0 ? -1 : 1) * steps * vellum.splitStep, min, max);
  };

  if (typeof document === 'undefined') return;
  var doc = document;

  function rootEl(selector) {
    if (!selector) return doc.documentElement;
    return doc.querySelector(selector) || doc.documentElement;
  }

  function sizeOf() { return { width: root.innerWidth, height: root.innerHeight }; }

  /* THEME / SCHEME / WASHES / SPECIMEN CONTROLS -------------------------- */
  function schemeTarget(btn) {
    var sel = btn.getAttribute('data-vl-scheme-toggle');
    return sel ? doc.querySelector(sel) : doc.documentElement;
  }

  function syncControls() {
    var rootNode = doc.documentElement;
    var theme = rootNode.getAttribute('data-vl-theme') || 'sheet';
    var washes = rootNode.getAttribute('data-vl-washes') !== 'off';

    var themeBtns = doc.querySelectorAll('[data-vl-theme-toggle]');
    for (var i = 0; i < themeBtns.length; i++) {
      var btn = themeBtns[i];
      btn.setAttribute('aria-pressed', String(theme === 'site'));
      var opts = btn.querySelectorAll('[data-vl-opt]');
      for (var j = 0; j < opts.length; j++) {
        opts[j].setAttribute('aria-current', String(opts[j].getAttribute('data-vl-opt') === theme));
      }
    }

    var schemeBtns = doc.querySelectorAll('[data-vl-scheme-toggle]');
    for (var k = 0; k < schemeBtns.length; k++) {
      var sBtn = schemeBtns[k];
      sBtn._vlScheme = true;
      var target = schemeTarget(sBtn);
      var isDark = Boolean(target && target.getAttribute('data-vl-scheme') === 'dark');
      var curScheme = isDark ? 'dark' : 'light';
      sBtn.setAttribute('aria-pressed', String(isDark));
      var sOpts = sBtn.querySelectorAll('[data-vl-opt]');
      for (var m = 0; m < sOpts.length; m++) {
        sOpts[m].setAttribute('aria-current', String(sOpts[m].getAttribute('data-vl-opt') === curScheme));
      }
    }

    var washBtns = doc.querySelectorAll('[data-vl-wash-toggle]');
    for (var w = 0; w < washBtns.length; w++) {
      var wBtn = washBtns[w];
      wBtn.setAttribute('aria-pressed', String(washes));
      var wLabel = wBtn.querySelector('[data-vl-wash-label]');
      if (wLabel) wLabel.textContent = washes ? 'WASHES: 7%' : 'WASHES: OFF';
    }
  }
  vellum.syncControls = syncControls;

  doc.addEventListener('pointerover', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-vl-scheme-toggle]') : null;
    if (btn && !btn._vlScheme) syncControls();
  });
  doc.addEventListener('focusin', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-vl-scheme-toggle]') : null;
    if (btn && !btn._vlScheme) syncControls();
  });

  /* HELP NOTE TOOLTIP ----------------------------------------------------- */
  var tip = null;
  var tipTimer = null;
  var shownFor = null;

  function hideHelp() {
    clearTimeout(tipTimer);
    tipTimer = null;
    if (!shownFor) return;
    tip.hidden = true;
    shownFor.removeAttribute('aria-describedby');
    shownFor = null;
  }

  function showHelp(node) {
    var text = node.getAttribute('data-vl-help');
    if (!text) return;
    if (!tip) {
      tip = doc.createElement('div');
      tip.className = 'vl-tip';
      tip.id = 'vl-tip';
      tip.setAttribute('role', 'tooltip');
    }
    var host = node.closest('dialog[open]') || doc.body;
    if (tip.parentNode !== host) host.appendChild(tip);
    shownFor = node;
    tip.textContent = text;
    tip.className = 'vl-tip';
    tip.style.left = '0px';
    tip.style.top = '0px';
    tip.hidden = false;
    node.setAttribute('aria-describedby', tip.id);
    var at = vellum.helpAt(node.getBoundingClientRect(), tip.getBoundingClientRect(), sizeOf());
    if (at.above) tip.className = 'vl-tip vl-tip--above';
    tip.style.left = at.left + 'px';
    tip.style.top = at.top + 'px';
    tip.style.setProperty('--vl-tip-lead', at.lead + 'px');
  }

  function helpOf(e) {
    var t = e.target;
    return t && t.closest ? t.closest('[data-vl-help]') : null;
  }

  doc.addEventListener('pointerover', function (e) {
    var node = helpOf(e);
    if (!node || node === shownFor) return;
    hideHelp();
    tipTimer = setTimeout(function () { tipTimer = null; showHelp(node); }, REST);
  });
  doc.addEventListener('pointerout', function (e) {
    var node = helpOf(e);
    if (!node || (e.relatedTarget && node.contains(e.relatedTarget))) return;
    hideHelp();
  });
  doc.addEventListener('focusin', function (e) {
    var node = helpOf(e);
    if (node) { hideHelp(); showHelp(node); }
  });
  doc.addEventListener('focusout', hideHelp);
  doc.addEventListener('pointerdown', hideHelp, true);
  doc.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && shownFor) hideHelp();
  });
  root.addEventListener('scroll', hideHelp, true);
  root.addEventListener('resize', hideHelp);

  /* DIALOGS & BENCH CONTROLS ---------------------------------------------- */
  var openers = [];
  var downOn = null, downX = 0, downY = 0;
  doc.addEventListener('pointerdown', function (e) {
    downOn = e.target;
    downX = e.clientX;
    downY = e.clientY;
  }, true);

  function outside(el, x, y) {
    var r = el.getBoundingClientRect();
    return x < r.left || x > r.right || y < r.top || y > r.bottom;
  }

  doc.addEventListener('click', function (ev) {
    var t = ev.target;
    var down = downOn;
    downOn = null;
    if (!t || !t.closest) return;

    var themeBtn = t.closest('[data-vl-theme-toggle]');
    if (themeBtn) {
      var targetThemeEl = rootEl(themeBtn.getAttribute('data-vl-theme-toggle'));
      var nextTheme = (targetThemeEl.getAttribute('data-vl-theme') || 'sheet') === 'sheet' ? 'site' : 'sheet';
      targetThemeEl.setAttribute('data-vl-theme', nextTheme);
      syncControls();
      return;
    }

    var schemeBtn = t.closest('[data-vl-scheme-toggle]');
    if (schemeBtn) {
      var sel = schemeBtn.getAttribute('data-vl-scheme-toggle');
      var targetSchemeEl = schemeTarget(schemeBtn);
      if (!targetSchemeEl) return;
      var nextDark = targetSchemeEl.getAttribute('data-vl-scheme') !== 'dark';
      if (nextDark) targetSchemeEl.setAttribute('data-vl-scheme', 'dark');
      else targetSchemeEl.removeAttribute('data-vl-scheme');
      if (!sel) {
        try { root.localStorage.setItem(SCHEME_KEY, nextDark ? 'dark' : 'light'); } catch (err) {}
      }
      syncControls();
      return;
    }

    var washBtn = t.closest('[data-vl-wash-toggle]');
    if (washBtn) {
      var targetWashEl = rootEl(washBtn.getAttribute('data-vl-wash-toggle'));
      var off = targetWashEl.getAttribute('data-vl-washes') === 'off';
      if (off) targetWashEl.removeAttribute('data-vl-washes');
      else targetWashEl.setAttribute('data-vl-washes', 'off');
      syncControls();
      return;
    }

    var nodeBtn = t.closest('[data-vl-node]');
    if (nodeBtn) {
      var scope = nodeBtn.closest('[data-vl-node-group]') || doc;
      scope.querySelectorAll('[data-vl-node]').forEach(function (n) {
        n.setAttribute('aria-pressed', String(n === nodeBtn));
      });
      return;
    }

    var matrixBtn = t.closest('[data-vl-matrix-cell]');
    if (matrixBtn) {
      var row = matrixBtn.closest('tr');
      if (row) {
        row.querySelectorAll('[data-vl-matrix-cell]').forEach(function (c) {
          c.setAttribute('aria-pressed', String(c === matrixBtn));
        });
      }
      return;
    }

    var dialogOpen = t.closest('[data-vl-dialog-open]');
    if (dialogOpen) {
      var dlg = doc.getElementById(dialogOpen.getAttribute('data-vl-dialog-open'));
      if (!dlg || typeof dlg.showModal !== 'function' || dlg.open) return;
      openers.push({ dialog: dlg, opener: dialogOpen });
      dlg.showModal();
      var title = dlg.querySelector('[data-vl-dialog-title]') || dlg.querySelector('.vl-tool-title');
      if (title) {
        title.tabIndex = -1;
        title.focus();
      }
      return;
    }

    var dialogClose = t.closest('[data-vl-dialog-close]');
    if (dialogClose) {
      var near = dialogClose.closest('dialog');
      if (near) near.close();
      return;
    }

    if (t === down && t.tagName === 'DIALOG' && t.classList.contains('vl-dialog') && t.open &&
        outside(t, downX, downY) && outside(t, ev.clientX, ev.clientY)) {
      t.close();
      return;
    }

    var indexRow = t.closest('[data-vl-index-row]');
    if (indexRow) {
      var group = indexRow.closest('[data-vl-index-group]') || doc;
      group.querySelectorAll('[data-vl-index-row]').forEach(function (r) {
        r.setAttribute('aria-current', String(r === indexRow));
      });
      return;
    }

    var filterBtn = t.closest('[data-vl-filter]');
    if (filterBtn) {
      var filterScope = filterBtn.closest('[data-vl-filter-group]') || doc;
      var filter = filterBtn.getAttribute('data-vl-filter') || 'all';
      filterScope.querySelectorAll('[data-vl-filter]').forEach(function (btn) {
        var active = btn === filterBtn;
        btn.setAttribute('aria-pressed', String(active));
        btn.classList.toggle('vl-tool-chip--on', active);
      });
      filterScope.querySelectorAll('[data-vl-row-kind]').forEach(function (rowEl) {
        rowEl.hidden = filter !== 'all' && rowEl.getAttribute('data-vl-row-kind') !== filter;
      });
      return;
    }

    var switchBtn = t.closest('[data-vl-switch]');
    if (switchBtn) {
      var isOn = switchBtn.getAttribute('aria-pressed') === 'true';
      switchBtn.setAttribute('aria-pressed', String(!isOn));
      return;
    }
  });

  doc.addEventListener('close', function (e) {
    for (var i = openers.length - 1; i >= 0; i--) {
      if (openers[i].dialog !== e.target) continue;
      var back = openers.splice(i, 1)[0].opener;
      if (back.isConnected) back.focus();
    }
  }, true);

  /* MENU AND COMBOBOX ----------------------------------------------------- */
  var popup = null;
  var uid = 0;

  function placePopup(p) {
    var box = p.anchor.getBoundingClientRect();
    p.pop.style.left = '0px';
    p.pop.style.top = '0px';
    p.pop.style.minWidth = box.width + 'px';
    if (p.kind === 'combo') p.pop.style.width = box.width + 'px';
    p.pop.hidden = false;
    var at = vellum.popupAt(box, p.pop.getBoundingClientRect(), sizeOf());
    p.pop.style.left = at.left + 'px';
    p.pop.style.top = at.top + 'px';
  }

  function closePopup(refocus) {
    if (!popup) return;
    var p = popup;
    popup = null;
    p.pop.hidden = true;
    p.anchor.setAttribute('aria-expanded', 'false');
    if (p.kind === 'combo') {
      p.anchor.removeAttribute('aria-activedescendant');
      setActiveOption(p, null);
    } else if (refocus) {
      p.anchor.focus();
    }
  }

  function openPopup(kind, anchor) {
    var pop = doc.getElementById(anchor.getAttribute('aria-controls'));
    if (!pop) return null;
    if (popup && popup.pop !== pop) closePopup(false);
    popup = { kind: kind, anchor: anchor, pop: pop };
    anchor.setAttribute('aria-expanded', 'true');
    placePopup(popup);
    return popup;
  }

  function menuItems(pop) {
    var all = pop.querySelectorAll('[role="menuitem"]');
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].disabled && all[i].getAttribute('aria-disabled') !== 'true') out.push(all[i]);
    }
    return out;
  }

  function focusItem(items, i) {
    if (items[i]) items[i].focus({ preventScroll: true });
  }

  function optionsOf(pop) { return pop.querySelectorAll('[role="option"]'); }

  function visibleOptions(pop) {
    var all = optionsOf(pop);
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].hidden) out.push(all[i]);
    }
    return out;
  }

  function setActiveOption(p, option) {
    var all = optionsOf(p.pop);
    for (var i = 0; i < all.length; i++) {
      if (all[i] !== option) all[i].removeAttribute('aria-selected');
    }
    if (!option) {
      p.anchor.removeAttribute('aria-activedescendant');
      return;
    }
    if (!option.id) option.id = 'vl-opt-' + (++uid);
    option.setAttribute('aria-selected', 'true');
    p.anchor.setAttribute('aria-activedescendant', option.id);
    var pop = p.pop;
    if (option.offsetTop < pop.scrollTop) pop.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > pop.scrollTop + pop.clientHeight) {
      pop.scrollTop = option.offsetTop + option.offsetHeight - pop.clientHeight;
    }
  }

  function filterOptions(pop, text) {
    var needle = text.trim().toLowerCase();
    var all = optionsOf(pop);
    for (var i = 0; i < all.length; i++) {
      var label = all[i].textContent.toLowerCase();
      var value = (all[i].getAttribute('data-value') || '').toLowerCase();
      all[i].hidden = needle !== '' && label.indexOf(needle) < 0 && value.indexOf(needle) < 0;
    }
  }

  function openCombo(input) {
    var pop = doc.getElementById(input.getAttribute('aria-controls'));
    if (!pop) return null;
    filterOptions(pop, input.value);
    if (!visibleOptions(pop).length) {
      if (popup && popup.anchor === input) closePopup(false);
      return null;
    }
    if (popup && popup.anchor === input) {
      setActiveOption(popup, null);
      placePopup(popup);
      return popup;
    }
    return openPopup('combo', input);
  }

  function pickOption(p, option) {
    var value = option.hasAttribute('data-value') ? option.getAttribute('data-value') : option.textContent.trim();
    p.anchor.value = value;
    var anchor = p.anchor;
    closePopup(false);
    anchor.dispatchEvent(new CustomEvent('vl-pick', { bubbles: true, detail: { value: value, option: option } }));
  }

  doc.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var trigger = t.closest('.vl-menu > [aria-haspopup="menu"]');
    if (trigger) {
      if (popup && popup.anchor === trigger) closePopup(false);
      else openPopup('menu', trigger);
      return;
    }
    var item = t.closest('.vl-menu > [role="menu"] [role="menuitem"]');
    if (item && popup && popup.pop.contains(item)) {
      if (item.disabled || item.getAttribute('aria-disabled') === 'true') return;
      closePopup(true);
      return;
    }
    var input = t.closest('.vl-combo > [role="combobox"]');
    if (input && !(popup && popup.anchor === input)) openCombo(input);
  });

  doc.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.matches && t.matches('.vl-combo > [role="combobox"]')) openCombo(t);
  });

  doc.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !popup) return;
    e.preventDefault();
    e.stopPropagation();
    hideHelp();
    closePopup(true);
  }, true);

  doc.addEventListener('keydown', function (e) {
    var t = e.target;
    var k = e.key;
    if (!t || !t.closest || e.altKey || e.ctrlKey || e.metaKey) return;
    var trigger = t.closest('.vl-menu > [aria-haspopup="menu"]');
    if (trigger && (k === 'ArrowDown' || k === 'ArrowUp')) {
      e.preventDefault();
      var p = popup && popup.anchor === trigger ? popup : openPopup('menu', trigger);
      if (!p) return;
      var all = menuItems(p.pop);
      focusItem(all, k === 'ArrowDown' ? 0 : all.length - 1);
      return;
    }
    var menu = t.closest('.vl-menu > [role="menu"]');
    if (menu && popup && popup.pop === menu) {
      if (k === 'Tab') {
        var back = popup.anchor;
        closePopup(false);
        back.focus({ preventScroll: true });
        return;
      }
      var move = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : k === 'Home' ? 'home' : k === 'End' ? 'end' : 0;
      if (!move) return;
      e.preventDefault();
      var items = menuItems(menu);
      focusItem(items, vellum.step(items.indexOf(t), move, items.length));
      return;
    }
    var input = t.closest('.vl-combo > [role="combobox"]');
    if (!input) return;
    var open = popup && popup.anchor === input;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      var q = open ? popup : openCombo(input);
      if (!q) return;
      var opts = visibleOptions(q.pop);
      var now = opts.indexOf(q.pop.querySelector('[aria-selected="true"]'));
      setActiveOption(q, opts[vellum.step(now, k === 'ArrowDown' ? 1 : -1, opts.length)]);
    } else if (open && (k === 'Home' || k === 'End')) {
      return;
    } else if (k === 'Enter' && open) {
      var chosen = popup.pop.querySelector('[aria-selected="true"]');
      if (chosen) {
        e.preventDefault();
        pickOption(popup, chosen);
      }
    }
  });

  doc.addEventListener('mousedown', function (e) {
    var t = e.target;
    if (!t || !t.closest || !t.closest('.vl-combo > [role="listbox"]')) return;
    e.preventDefault();
    var option = t.closest('[role="option"]');
    if (option && popup && popup.pop.contains(option)) pickOption(popup, option);
  });

  doc.addEventListener('pointerdown', function (e) {
    if (!popup) return;
    var wrap = popup.anchor.parentNode;
    if (!wrap.contains(e.target)) closePopup(false);
  }, true);

  doc.addEventListener('focusout', function (e) {
    if (!popup) return;
    if (popup.kind === 'combo') {
      if (e.target === popup.anchor) closePopup(false);
    } else if (e.relatedTarget && !popup.anchor.parentNode.contains(e.relatedTarget)) {
      closePopup(false);
    }
  });

  root.addEventListener('scroll', function (e) {
    if (popup && !popup.pop.contains(e.target)) closePopup(false);
  }, true);
  root.addEventListener('resize', function () { closePopup(false); });

  /* GUIDED TOUR ----------------------------------------------------------- */
  var tour = null;

  function tourButtons() {
    return [tour.back, tour.next, tour.end].filter(function (b) { return !b.disabled; });
  }

  function tourBuild() {
    var card = doc.createElement('div');
    card.className = 'vl-tour';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'false');
    card.setAttribute('aria-label', 'Tour');
    card.hidden = true;
    var now = doc.createElement('p');
    now.className = 'vl-label vl-tour-now';
    now.setAttribute('aria-live', 'polite');
    var text = doc.createElement('p');
    text.className = 'vl-tour-text';
    text.id = 'vl-tour-text';
    var nav = doc.createElement('div');
    nav.className = 'vl-tour-nav';
    var names = ['Back', 'Next', 'End'];
    var made = names.map(function (label) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'vl-tool-chip';
      b.textContent = label;
      nav.appendChild(b);
      return b;
    });
    made[1].setAttribute('aria-describedby', text.id);
    made[2].className += ' vl-tour-end';
    card.appendChild(now);
    card.appendChild(text);
    card.appendChild(nav);
    var frame = doc.createElement('div');
    frame.className = 'vl-tour-frame';
    frame.hidden = true;
    return { card: card, frame: frame, now: now, text: text, back: made[0], next: made[1], end: made[2] };
  }

  function tourPlace() {
    if (!tour) return;
    var target = tour.steps[tour.at];
    if (!target.isConnected) { tourEnd(true); return; }
    var box = target.getBoundingClientRect();
    tour.frame.style.left = box.left + 'px';
    tour.frame.style.top = box.top + 'px';
    tour.frame.style.width = box.width + 'px';
    tour.frame.style.height = box.height + 'px';
    tour.card.style.left = '0px';
    tour.card.style.top = '0px';
    var at = vellum.placeAt(box, tour.card.getBoundingClientRect(), sizeOf(), { gap: EDGE });
    tour.card.style.left = at.left + 'px';
    tour.card.style.top = at.top + 'px';
  }

  function tourEvent(start, index, count, target) {
    start.dispatchEvent(new CustomEvent('vl-tour-step', {
      bubbles: true, detail: { index: index, count: count, target: target }
    }));
  }

  function tourShow(i) {
    tour.at = i;
    var target = tour.steps[i];
    var count = tour.steps.length;
    var host = target.closest('dialog[open]') || doc.body;
    if (tour.card.parentNode !== host) {
      host.appendChild(tour.frame);
      host.appendChild(tour.card);
    }
    tour.host = host;
    tour.now.textContent = 'Step ' + (i + 1) + ' of ' + count;
    tour.text.textContent = target.getAttribute('data-vl-tour-text') || '';
    tour.back.disabled = i === 0;
    tour.next.textContent = i === count - 1 ? 'Done' : 'Next';
    tour.frame.hidden = false;
    tour.card.hidden = false;
    var calm = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    tourPlace();
    tour.next.focus({ preventScroll: true });
    tourEvent(tour.start, i, count, target);
  }

  function tourEnd(refocus) {
    if (!tour) return;
    var t = tour;
    tour = null;
    t.frame.hidden = true;
    t.card.hidden = true;
    if (t.card.parentNode) t.card.parentNode.removeChild(t.card);
    if (t.frame.parentNode) t.frame.parentNode.removeChild(t.frame);
    tourEvent(t.start, -1, 0, null);
    if (refocus && t.start.isConnected) t.start.focus();
  }

  function tourStart(start) {
    var set = start.getAttribute('data-vl-tour-start');
    var all = doc.querySelectorAll('[data-vl-tour]');
    var items = [];
    for (var i = 0; i < all.length; i++) {
      items.push({ n: all[i].getAttribute('data-vl-tour'), set: all[i].getAttribute('data-vl-tour-set') });
    }
    var steps = vellum.tourSteps(items, set)
      .map(function (k) { return all[k]; })
      .filter(function (el) { return el.getClientRects().length > 0; });
    if (!steps.length) return;
    hideHelp();
    var built = tourBuild();
    tour = { start: start, steps: steps, at: 0, host: null,
      card: built.card, frame: built.frame, now: built.now, text: built.text,
      back: built.back, next: built.next, end: built.end };
    tourShow(0);
  }

  function tourGo(move) {
    var to = vellum.tourMove(tour.at, move, tour.steps.length);
    if (to < 0) tourEnd(true);
    else tourShow(to);
  }

  doc.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var start = t.closest('[data-vl-tour-start]');
    if (start) {
      if (tour) tourEnd(true);
      else tourStart(start);
      return;
    }
    if (!tour || !tour.card.contains(t)) return;
    var b = t.closest('button');
    if (b === tour.back) tourGo(-1);
    else if (b === tour.next) tourGo(1);
    else if (b === tour.end) tourEnd(true);
  });

  doc.addEventListener('keydown', function (e) {
    if (!tour || e.defaultPrevented) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      hideHelp();
      tourEnd(true);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Tab') {
      var own = tourButtons();
      var first = own[0];
      var last = own[own.length - 1];
      var at = doc.activeElement;
      var inside = tour.card.contains(at);
      if (e.shiftKey && (!inside || at === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || at === last)) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    var t = e.target;
    if (t && !tour.card.contains(t) && t.matches &&
        t.matches('input, textarea, select, [contenteditable], [role="combobox"], [role="menuitem"], ' +
          '[role="option"], [role="tab"], [role="separator"], [role="slider"]')) return;
    e.preventDefault();
    tourGo(e.key === 'ArrowRight' ? 1 : -1);
  }, true);

  doc.addEventListener('close', function (e) {
    if (tour && tour.host === e.target) tourEnd(false);
  }, true);
  root.addEventListener('scroll', tourPlace, true);
  root.addEventListener('resize', tourPlace);

  /* TWO-STEP RESET WITH UNDO ---------------------------------------------- */
  var resets = [];
  var live = null;

  function resetSay(el, text) {
    var fresh = !live;
    if (fresh) {
      live = doc.createElement('div');
      live.className = 'vl-live';
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
    }
    var host = el.closest('dialog[open]') || doc.body;
    if (live.parentNode !== host) { host.appendChild(live); fresh = true; }
    if (fresh && text) setTimeout(function () { live.textContent = text; }, 50);
    else live.textContent = text;
  }

  function resetEntry(el) {
    for (var i = 0; i < resets.length; i++) if (resets[i].el === el) return resets[i];
    var made = { el: el, state: vellum.resetIdle(), timer: null, mode: '' };
    resets.push(made);
    return made;
  }

  function resetPaint(r) {
    var el = r.el;
    if (!el.hasAttribute('data-vl-reset-label')) {
      var dflt = el.getAttribute('data-vl-reset-default') || el.textContent.trim();
      el.setAttribute('data-vl-reset-label', dflt);
    }
    var mode = r.state.phase === 'armed' ? 'armed' : vellum.resetOffered(r.state) ? 'undo' : '';
    var label = el.getAttribute('data-vl-reset-label');
    if (mode === 'armed') label = el.getAttribute('data-vl-reset-confirm') || 'CONFIRM RESET?';
    else if (mode === 'undo') label = el.getAttribute('data-vl-reset-undo') || 'UNDO RESET';
    if (mode && !el.style.minWidth) el.style.minWidth = el.offsetWidth + 'px';
    else if (!mode && !r.state.fire) el.style.minWidth = '';
    if (el.textContent !== label) el.textContent = label;
    if (mode !== r.mode) { r.mode = mode; resetSay(el, mode ? label : ''); }
    el.setAttribute('aria-pressed', mode === 'armed' ? 'true' : 'false');
    if (mode === 'undo') el.setAttribute('data-vl-reset-state', 'undo');
    else el.removeAttribute('data-vl-reset-state');
  }

  function resetStep(el, event) {
    var r = resetEntry(el);
    var now = Date.now();
    r.state = vellum.resetNext(r.state, event, now);
    resetPaint(r);
    clearTimeout(r.timer);
    r.timer = null;
    var due = vellum.resetDue(r.state);
    if (due < Infinity) r.timer = setTimeout(function () { resetStep(el, 'tick'); }, Math.max(0, due - now) + 1);
    if (r.state.fire) {
      el.dispatchEvent(new CustomEvent('vl-' + r.state.fire, { bubbles: true }));
    }
  }

  function resetOf(e) {
    var t = e.target;
    return t && t.closest ? t.closest('[data-vl-reset]') : null;
  }

  doc.addEventListener('click', function (e) {
    var el = resetOf(e);
    if (el) resetStep(el, 'press');
  });
  [['pointerover', 'enter', 'relatedTarget'], ['pointerout', 'leave', 'relatedTarget'],
   ['focusin', 'enter', 'relatedTarget'], ['focusout', 'leave', 'relatedTarget']].forEach(function (m) {
    doc.addEventListener(m[0], function (e) {
      var el = resetOf(e);
      if (!el || (e.pointerType === 'touch') || (e[m[2]] && el.contains(e[m[2]]))) return;
      resetStep(el, m[1]);
    });
  });

  /* COPY TO CLIPBOARD WITH FALLBACK --------------------------------------- */
  function copyTextOf(node) {
    return 'value' in node && typeof node.value === 'string' ? node.value : node.textContent;
  }

  function copySelect(node) {
    if ('value' in node && typeof node.select === 'function') {
      node.focus();
      node.select();
      return;
    }
    var range = doc.createRange();
    range.selectNodeContents(node);
    var sel = root.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function copyStatus(button) {
    var sel = button.getAttribute('data-vl-copy-status');
    if (sel) return doc.querySelector(sel);
    var next = button.nextElementSibling;
    if (next && next.hasAttribute('data-vl-copy-auto')) return next;
    var made = doc.createElement('span');
    made.className = 'vl-tool-stamp';
    made.setAttribute('role', 'status');
    made.setAttribute('data-vl-copy-auto', '');
    button.parentNode.insertBefore(made, button.nextSibling);
    return made;
  }

  function copyReport(button, ok, text) {
    var out = copyStatus(button);
    if (out) {
      var word = ok ? 'Copied' : 'Copy failed. The text is selected: press Ctrl+C';
      clearTimeout(out._vlClear);
      out.textContent = '';
      out.classList.toggle('vl-tool-stamp--normal', ok);
      out.classList.toggle('vl-tool-stamp--failure', !ok);
      setTimeout(function () { out.textContent = word; }, 50);
      out._vlClear = setTimeout(function () { out.textContent = ''; }, COPY_CLEAR);
    }
    button.dispatchEvent(new CustomEvent(ok ? 'vl-copied' : 'vl-copy-failed', { bubbles: true, detail: { text: text } }));
  }

  function copyFallback(button, node, text) {
    var held = doc.activeElement;
    var ok = false;
    try {
      copySelect(node);
      ok = doc.execCommand('copy');
    } catch (err) { ok = false; }
    if (ok) {
      if (held && held.focus) held.focus();
      var sel = root.getSelection();
      if (sel && !('value' in node)) sel.removeAllRanges();
    }
    copyReport(button, ok, text);
  }

  doc.addEventListener('click', function (e) {
    var t = e.target;
    var button = t && t.closest ? t.closest('[data-vl-copy]') : null;
    if (!button) return;
    var node = doc.querySelector(button.getAttribute('data-vl-copy'));
    if (!node) return;
    var text = copyTextOf(node);
    var clip = root.navigator && root.navigator.clipboard;
    if (clip && typeof clip.writeText === 'function') {
      var wrote;
      try { wrote = clip.writeText(text); } catch (err) { wrote = null; }
      if (wrote && typeof wrote.then === 'function') {
        wrote.then(function () { copyReport(button, true, text); },
          function () { copyFallback(button, node, text); });
        return;
      }
    }
    /* Local disk pages or restricted contexts fall back to execCommand + selection. */
    copyFallback(button, node, text);
  });

  /* FLEX SPLITTER --------------------------------------------------------- */
  function splitPanel(h) {
    var id = h.getAttribute('aria-controls');
    return id ? doc.getElementById(id) : null;
  }

  function splitTall(h) { return h.getAttribute('aria-orientation') === 'horizontal'; }

  function splitSign(h, panel) {
    return panel.compareDocumentPosition(h) & 4 ? 1 : -1;
  }

  function splitSizeOf(h, panel) {
    var r = panel.getBoundingClientRect();
    return Math.round(splitTall(h) ? r.height : r.width);
  }

  function splitLimits(h, panel) {
    var attr = function (n, d) {
      var v = parseFloat(h.getAttribute('data-vl-resize' + n));
      return isFinite(v) ? v : d;
    };
    var min = attr('-min', SPLIT_MIN);
    var max = attr('-max', NaN);
    if (!isFinite(max)) {
      var host = panel.parentNode.getBoundingClientRect();
      var hr = h.getBoundingClientRect();
      max = splitTall(h) ? host.height - hr.height : host.width - hr.width;
    }
    return { min: min, max: Math.max(min, max) };
  }

  function splitSet(h, size, save) {
    var panel = splitPanel(h);
    if (!panel) return;
    var lim = splitLimits(h, panel);
    var v = vellum.splitClamp(size, lim.min, lim.max);
    panel.style.flex = '0 0 ' + v + 'px';
    h.setAttribute('aria-valuenow', v);
    h.setAttribute('aria-valuemin', lim.min);
    h.setAttribute('aria-valuemax', lim.max);
    if (save) {
      try { root.localStorage.setItem(SPLIT_PREFIX + h.getAttribute('data-vl-resize'), String(v)); } catch (err) {}
    }
  }

  function splitInit(h) {
    if (h._vlSplit) return;
    var panel = splitPanel(h);
    if (!panel) return;
    h._vlSplit = true;
    var dflt = parseFloat(h.getAttribute('data-vl-resize-default'));
    h._vlDefault = isFinite(dflt) ? dflt : splitSizeOf(h, panel);
    var stored = null;
    try { stored = root.localStorage.getItem(SPLIT_PREFIX + h.getAttribute('data-vl-resize')); } catch (err) {}
    var n = stored === null || stored === '' ? NaN : Number(stored);
    splitSet(h, isFinite(n) ? n : h._vlDefault, false);
  }

  function splitAll() {
    var all = doc.querySelectorAll('.vl-split-handle[data-vl-resize]');
    for (var i = 0; i < all.length; i++) splitInit(all[i]);
  }

  function splitOf(e) {
    var t = e.target;
    var h = t && t.closest ? t.closest('.vl-split-handle[data-vl-resize]') : null;
    if (h) splitInit(h);
    return h && h._vlSplit ? h : null;
  }

  doc.addEventListener('pointerdown', function (e) {
    var h = splitOf(e);
    if (!h || e.button > 0) return;
    e.preventDefault();
    h.focus();
    try { h.setPointerCapture(e.pointerId); } catch (err) {}
    h.setAttribute('data-vl-dragging', '');
  });

  doc.addEventListener('pointermove', function (e) {
    var h = splitOf(e);
    if (!h || !h.hasAttribute('data-vl-dragging')) return;
    var panel = splitPanel(h);
    var r = panel.getBoundingClientRect();
    var tall = splitTall(h);
    var sign = splitSign(h, panel);
    var edge = sign > 0 ? (tall ? r.top : r.left) : (tall ? r.bottom : r.right);
    splitSet(h, ((tall ? e.clientY : e.clientX) - edge) * sign, true);
  });

  function splitEnd(e) {
    var h = splitOf(e);
    if (!h || !h.hasAttribute('data-vl-dragging')) return;
    h.removeAttribute('data-vl-dragging');
    try { h.releasePointerCapture(e.pointerId); } catch (err) {}
  }
  doc.addEventListener('pointerup', splitEnd);
  doc.addEventListener('pointercancel', splitEnd);

  doc.addEventListener('dblclick', function (e) {
    var h = splitOf(e);
    if (!h) return;
    splitSet(h, h._vlDefault, false);
    try { root.localStorage.removeItem(SPLIT_PREFIX + h.getAttribute('data-vl-resize')); } catch (err) {}
  });

  doc.addEventListener('focusin', splitOf);

  doc.addEventListener('keydown', function (e) {
    var h = splitOf(e);
    if (!h || e.ctrlKey || e.metaKey || e.altKey) return;
    var panel = splitPanel(h);
    var tall = splitTall(h);
    var k = e.key;
    var move = null;
    if (k === 'Home' || k === 'End') move = k.toLowerCase();
    else if (k === (tall ? 'ArrowDown' : 'ArrowRight')) move = splitSign(h, panel);
    else if (k === (tall ? 'ArrowUp' : 'ArrowLeft')) move = -splitSign(h, panel);
    if (move === null) return;
    if (typeof move === 'number' && e.shiftKey) move *= 2;
    e.preventDefault();
    var lim = splitLimits(h, panel);
    splitSet(h, vellum.splitMove(splitSizeOf(h, panel), move, lim.min, lim.max), true);
  });

  /* TABS ------------------------------------------------------------------ */
  var TABLIST = '.vl-tabs[role="tablist"], [data-vl-tabs][role="tablist"]';

  function tabOn(tab) {
    return !tab.disabled && tab.getAttribute('aria-disabled') !== 'true';
  }

  function tabsOf(list) {
    return Array.prototype.filter.call(list.querySelectorAll('[role="tab"]'), tabOn);
  }

  function panelOf(tab) {
    var id = tab.getAttribute('aria-controls');
    return id ? doc.getElementById(id) : null;
  }

  function tabPaint(tab) {
    var list = tab.closest(TABLIST);
    if (!list) return;
    var tabs = list.querySelectorAll('[role="tab"]');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i] === tab;
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
      tabs[i].tabIndex = on ? 0 : -1;
      var p = panelOf(tabs[i]);
      if (p) p.hidden = !on;
    }
  }

  function tabSelect(tab) {
    var was = tab.getAttribute('aria-selected') === 'true';
    tabPaint(tab);
    if (!was) tab.dispatchEvent(new CustomEvent('vl-tab', { bubbles: true, detail: { tab: tab, panel: panelOf(tab) } }));
  }

  function tabsInit(list) {
    if (list._vlTabs) return;
    list._vlTabs = true;
    var tabs = tabsOf(list);
    if (tabs.length) tabPaint(list.querySelector('[role="tab"][aria-selected="true"]') || tabs[0]);
  }

  function tabsAll() {
    var lists = doc.querySelectorAll(TABLIST);
    for (var i = 0; i < lists.length; i++) tabsInit(lists[i]);
  }

  function tabOf(e) {
    var t = e.target;
    var tab = t && t.closest ? t.closest('[role="tab"]') : null;
    if (!tab) return null;
    var list = tab.closest(TABLIST);
    if (!list) return null;
    tabsInit(list);
    return tab;
  }

  doc.addEventListener('focusin', tabOf);
  doc.addEventListener('pointerdown', tabOf);

  doc.addEventListener('click', function (e) {
    var tab = tabOf(e);
    if (tab && tabOn(tab)) tabSelect(tab);
  });

  doc.addEventListener('keydown', function (e) {
    var tab = tabOf(e);
    if (!tab || e.ctrlKey || e.metaKey || e.altKey) return;
    var list = tab.closest(TABLIST);
    var vert = list.getAttribute('aria-orientation') === 'vertical';
    var k = e.key;
    var move = k === 'Home' ? 'home' : k === 'End' ? 'end'
      : k === (vert ? 'ArrowDown' : 'ArrowRight') ? 1
      : k === (vert ? 'ArrowUp' : 'ArrowLeft') ? -1 : null;
    if (move === null) return;
    var tabs = tabsOf(list);
    var next = tabs[vellum.step(tabs.indexOf(tab), move, tabs.length)];
    if (!next) return;
    e.preventDefault();
    next.focus();
    tabSelect(next);
  });

  function onLoad() {
    splitAll();
    tabsAll();
    syncControls();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', onLoad);
  else onLoad();
})(typeof window !== 'undefined' ? window : this);
