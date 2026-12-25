// **Share this room** on a joined phone (docs/spec/incantation/03-modules.md): a button, and the box it opens with the QR
// code and the join code, as the PC's popup shows them. The voice page (phone.js) and the Brigade page (../panel/phone-bridge.js) have it.
//   el(tag, attrs, ...kids)  makes a node.
//   path                     the page that the QR code opens, of this address.
//   ask()                    asks the computer for this on's code, and answers { data }, { refused }, {} when no answer came,
//                            or undefined when Join took the page's place.
//   say(text)                shows why it did not open, or '' for nothing.
function createShare(given) {
  'use strict';
  const { el, path, ask, say } = given;
  const SVG = 'http://www.w3.org/2000/svg';
  const button = el('button', { class: 'text-button share', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'phone-share' }, 'Share this room');
  const box = el('div', { id: 'phone-share', class: 'phone-share', hidden: '' });

  function show(...kids) {
    box.textContent = '';
    box.append(...kids);
    if (kids.length > 0) box.removeAttribute('hidden');
    else box.setAttribute('hidden', '');
    button.setAttribute('aria-expanded', String(kids.length > 0));
  }

  function picture(modules) {
    const size = modules.length + 8;
    const svg = document.createElementNS(SVG, 'svg');
    for (const [name, value] of Object.entries({ viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': 'QR code of this address, with the code', 'shape-rendering': 'crispEdges' })) svg.setAttribute(name, value);
    const drawn = document.createElementNS(SVG, 'path');
    drawn.setAttribute('d', qrPath(modules));
    drawn.setAttribute('fill', '#000');
    svg.append(drawn);
    return svg;
  }

  /** A second press hides it. */
  button.addEventListener('click', async () => {
    if (button.getAttribute('aria-expanded') === 'true') return show();
    const answer = await ask();
    if (answer === undefined) return;
    const code = answer.data?.code;
    if (typeof code !== 'string' || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return say(typeof answer.refused === 'string' ? answer.refused : 'The computer did not answer. Try again.');
    say('');
    const modules = qrModules(`${location.origin}${path}#join=${code}`);
    show(
      ...(modules ? [picture(modules)] : []),
      el('p', { class: 'join-code' }, 'Code ', el('span', { class: 'line', translate: 'no' }, code)),
      el('p', { class: 'small soft' }, `Scan it with another phone's camera: the code comes with it. Or open ${location.host}${path === '/' ? '' : path} and type the code.`),
    );
  });
  return { button, box };
}
