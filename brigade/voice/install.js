// The Incantation page or the Brigade page on this computer as an app that the browser installs (incantation C173, ADR 0101, ADR 0103): the browser's own
// question behind a button, and the sign-in that this browser then keeps, so that the app opens with no link. The browser
// says when it can install the page. It says nothing once the app is there, so the page notes that it was installed: an app
// that was signed out is then signed in again from here.
//
//   host    the page's way out (../panel/browser-link.js).
//   name    the app's name.
//   tool    the call that keeps the sign-in.
//   render  draws the page again.
function createInstall(given) {
  'use strict';

  const { host, name, tool, render } = given;
  const INSTALLED = 'installed';
  let offer; // the browser's question, while it can be asked
  let isNoPlace = false; // Claude Desktop's Browser pane installs nothing, and a port for this once would leave the app with no page
  let keeping;
  let failed; // why the sign-in was not kept

  const isApp = () => matchMedia('(display-mode: standalone)').matches;

  /** Asks for the key that signs this browser in, once at a time. */
  function keep() {
    keeping ??= (async () => {
      await undefined; // So `keeping` is set before the first drawing, which then shows the button off.
      failed = undefined;
      render();
      if (!host.hasKey()) {
        const { data, refused, next } = await host.call(tool, {});
        if (data) host.keep(data.key);
        else failed = refused === undefined ? 'The app may not be signed in: no answer came. Press Keep the app signed in.' : `${refused} ${next ?? ''}`.trim();
      }
      keeping = undefined;
      render();
    })();
    return keeping;
  }

  addEventListener('beforeinstallprompt', event => {
    // The browser's own banner would come beside the button.
    event.preventDefault();
    offer = event;
    render();
  });
  // Also after an install from the browser's own menu.
  addEventListener('appinstalled', () => {
    offer = undefined;
    localStorage.setItem(INSTALLED, 'yes');
    keep();
  });

  async function install() {
    const asked = offer;
    // The browser takes one answer for each question, and offers another when it can.
    offer = undefined;
    render();
    asked.prompt();
    await asked.userChoice;
  }

  return {
    see: view => (isNoPlace = view.inPane === true || view.isOffKeptPort === true),
    isApp,
    /** What the page has to offer now, and what it says of it. */
    now() {
      if (isNoPlace) return undefined;
      if (offer) return { label: `Install ${name}`, act: install, says: 'The app opens without a link, until you press Sign out in it. With your browser’s sync on, its name and address go to that browser account.', failed };
      if (!host.hasKey() && (isApp() || localStorage.getItem(INSTALLED) !== null)) {
        return { label: 'Keep the app signed in', act: keep, isSignedOut: true, isBusy: keeping !== undefined, says: 'The installed app then opens without a link again. Sign out in the app ends that.', failed };
      }
      return undefined;
    },
  };
}
