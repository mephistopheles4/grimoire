// What the plugin's pages draw with: a small keyed renderer that touches only what changed, and
// the rule for characters that nobody can see. Everything that reaches a page is drawn as text,
// through `h` and `fill` alone. A page that moves what changes hands in its `motion` (motion.js), which is
// told of each change to what is drawn already; with none, a change is there at once.
function drawing(motion) {
  'use strict';

  const h = (tag, props, ...kids) => ({ tag, props: props ?? {}, kids: kids.flat(9).filter(kid => kid !== undefined && kid !== null && kid !== false && kid !== '') });
  const drawn = new WeakMap();

  function dress(node, was, now) {
    for (const name of new Set([...Object.keys(was), ...Object.keys(now)])) {
      const value = now[name];
      if (name === 'key') continue;
      // What a handler returns is dropped: `false` from an on-property cancels the event, so
      // `event => event.key === 'Enter' && save()` would swallow every other key (GRIM-342).
      if (name.startsWith('on')) node[name] = value ? event => void value(event) : null;
      else if (name === 'value' || name === 'checked') {
        if (node[name] !== value) node[name] = value;
      } else if (value === was[name]) continue;
      // The page's policy refuses a `style` attribute, but not the style object.
      else if (name.startsWith('--')) node.style.setProperty(name, value ?? '');
      else if (value === undefined || value === false) node.removeAttribute(name);
      else node.setAttribute(name, value === true ? '' : String(value));
    }
  }

  function make(kid) {
    if (typeof kid === 'string') return document.createTextNode(kid);
    const node = ['svg', 'path', 'rect', 'circle'].includes(kid.tag) ? document.createElementNS('http://www.w3.org/2000/svg', kid.tag) : document.createElement(kid.tag);
    dress(node, {}, kid.props);
    fill(node, kid.kids);
    return node;
  }

  function renew(node, was, now) {
    if (was === now) return node;
    if (typeof now === 'string') {
      motion?.text(node);
      node.data = now;
    } else {
      dress(node, was.props, now.props);
      if (was.props['data-state'] !== now.props['data-state']) motion?.state(node);
      fill(node, now.kids);
    }
    return node;
  }

  function fill(parent, kids) {
    const isNew = !drawn.has(parent);
    const old = new Map((drawn.get(parent) ?? []).map(one => [one.name, one]));
    const counts = new Map();
    const now = kids.map(kid => {
      const tag = kid.tag ?? '#';
      const key = kid.props?.key;
      if (key === undefined) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      const name = key === undefined ? `${tag}${counts.get(tag)}` : `${tag} ${key}`;
      const known = old.get(name);
      old.delete(name);
      const node = known ? renew(known.node, known.kid, kid) : make(kid);
      if (!known && !isNew) motion?.enter(node, parent, name);
      return { name, kid, node };
    });
    for (const { name, node } of old.values()) if (!motion?.leave(node, parent, name)) node.remove();
    // What has left and is still seen stands among the children, and is passed over.
    const next = node => (motion ? motion.next(node) : node);
    let at = next(parent.firstChild);
    for (const { node } of now) {
      // A row with the focus is never moved, as a browser then drops the focus or scrolls to it: the others go below it (GRIM-832).
      if (node !== at && node.contains(document.activeElement)) {
        const below = node.nextSibling;
        while (at !== node) {
          const other = at;
          at = at.nextSibling; // What is on its way out goes along, so it does not come first.
          parent.insertBefore(other, below);
        }
      }
      if (node === at) at = next(at.nextSibling);
      else parent.insertBefore(node, at);
    }
    drawn.set(parent, now);
  }

  const HIDDEN = /(?!\r\n|[\n\t ])[\p{Cc}\p{Cf}\p{Cs}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;
  /** Somebody's words as what to draw, with each hidden character as a red box (DESIGN.md, P8), and how many of those there are. */
  function showHidden(text) {
    const kids = [];
    let at = 0;
    for (const { 0: char, index } of text.matchAll(HIDDEN)) {
      kids.push(text.slice(at, index), h('span', { class: 'hidden-char' }, `\\u{${char.codePointAt(0).toString(16).toUpperCase()}}`));
      at = index + char.length;
    }
    return { count: kids.length / 2, kids: [...kids, text.slice(at)] };
  }

  /** How long ago a time was, in words. A clock that is behind the computer's gives no time ahead. */
  function agoText(at, now) {
    const minutes = Math.floor((now - at) / 60000);
    if (minutes < 1) return 'just now';
    return minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} d ago`;
  }
  /**
   * The two lines of a chat on a list (GRIM-858), from what ../service/chat-names.ts gives: its title, and then `before`, its
   * folder, how many sessions it leads if the row says so, when it was last active and, where another row reads the same, the start of its id.
   */
  function chatLines({ title, folder, sessions, activeAt, startedAt, isWorking, shortId }, before = []) {
    const led = Number.isSafeInteger(sessions) && (sessions === 0 ? 'no sessions yet' : sessions === 1 ? '1 session' : `${sessions} sessions`);
    const isTitled = typeof title === 'string' && title !== '';
    const began = Number.isFinite(startedAt) && `started ${agoText(startedAt, Date.now())}`;
    const active = Number.isFinite(activeAt) && agoText(activeAt, Date.now());
    const when = isWorking === true ? 'working now' : isTitled ? active || began : began || active;
    return { title: isTitled ? title : 'Untitled chat', says: [...before, folder, led, when, shortId].filter(one => typeof one === 'string' && one !== '').join(' · ') };
  }

  return { h, fill, showHidden, chatLines };
}

