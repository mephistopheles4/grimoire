// The creature in a small window over other apps, on a phone that holds the mic (GRIM-805). A browser floats only a
// video, so a canvas is drawn from the page's creature and its state word, streamed to a muted video, and the video is asked
// for Picture-in-Picture at a press. While such a window is open Android leaves the page its mic. A hidden page gets no
// animation frames and few timers, so each picture is drawn at beat(), which the mic's worklet brings.
//
// createFloat({ changed, toggleMic }) answers:
//   row(h, name, pressed)  the button and what to expect, for Wisp settings to draw, or false where the browser cannot;
//                   `pressed` is called after each press
//   is()            'open' or 'shut', or undefined where the browser cannot
//   failure(h)      what to say on the page when the window did not open, or false
//   show(reading)   the newest { state, word, digits }, as the page's own creature has it
//   setMic(isOn)    what the window's own mic button shows, where the browser draws one; its press calls toggleMic()
//   beat()          the next picture
//   isOpen()        whether the window is there
//   close()         closes it
// `changed` is called when the window opens or closes, from here or from the window itself.
function createFloat(given) {
  'use strict';

  const { changed, toggleMic } = given;

  /** The stage's size in CSS pixels (phone.css), and the points the window gets for each. */
  const WIDTH = 360;
  const HEIGHT = 270;
  const SHARP = 2;
  const can = document.pictureInPictureEnabled === true
    && typeof HTMLVideoElement === 'function' && 'requestPictureInPicture' in HTMLVideoElement.prototype
    && typeof HTMLCanvasElement === 'function' && 'captureStream' in HTMLCanvasElement.prototype;

  let stage; // made at the first press
  let isLive = false; // from the press until the window closes
  let isOpen = false; // the window is there
  let isFailed = false;
  let reading = { state: 'listening', word: 'Listening', digits: undefined };

  function make() {
    const node = (tag, look) => Object.assign(document.createElement(tag), look && { className: look });
    const [box, canvas, home, video] = [node('div', 'float-stage'), node('canvas'), node('div', 'float-home'), node('video')];
    box.setAttribute('aria-hidden', 'true');
    video.muted = true;
    video.playsInline = true;
    box.append(canvas, home, video);
    document.body.append(box);
    const sized = () => Object.assign(document.createElement('canvas'), { width: WIDTH * SHARP, height: HEIGHT * SHARP });
    // `kept` has the creature's newest picture: the card's own is gone once its task ends.
    const [kept, board] = [sized(), sized()];
    const creature = createCreature(canvas, { drawn: plain => keep(plain) });
    video.addEventListener('leavepictureinpicture', shut);
    stage = { canvas, home, video, kept, board, creature };
  }

  function keep(plain) {
    const g = stage.kept.getContext('2d');
    g.clearRect(0, 0, WIDTH * SHARP, HEIGHT * SHARP);
    if (plain) drawPlain(g, plain);
    else g.drawImage(stage.canvas, 0, 0, WIDTH * SHARP, HEIGHT * SHARP);
  }

  /** The creature's parts as soft spots in its colours, where no graphics card draws its skin. */
  function drawPlain(g, { parts, colours }) {
    g.save();
    g.scale(SHARP, SHARP);
    parts.forEach(({ x, y, rx, ry }, i) => {
      g.save();
      g.translate(x, y);
      g.scale(rx * 1.34, ry * 1.34);
      const spot = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      const colour = colours[i % colours.length];
      spot.addColorStop(0, colour);
      spot.addColorStop(0.55, colour);
      spot.addColorStop(1, colour.replace(')', ' / 0)'));
      g.fillStyle = spot;
      g.globalAlpha = 0.8;
      g.beginPath();
      g.arc(0, 0, 1, 0, 2 * Math.PI);
      g.fill();
      g.restore();
    });
    // The word stands on the ground alone.
    g.restore();
    g.clearRect(0, (HEIGHT - 72) * SHARP, WIDTH * SHARP, 72 * SHARP);
  }

  function paint() {
    const g = stage.board.getContext('2d');
    const { backgroundColor, color, fontFamily } = getComputedStyle(document.body);
    g.fillStyle = backgroundColor;
    g.fillRect(0, 0, WIDTH * SHARP, HEIGHT * SHARP);
    g.drawImage(stage.kept, 0, 0);
    g.fillStyle = color;
    g.font = `600 ${40 * SHARP}px ${fontFamily}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(reading.word, (WIDTH / 2) * SHARP, (HEIGHT - 36) * SHARP, (WIDTH - 24) * SHARP);
  }

  const tell = isShown => stage.creature.set({ state: reading.state, digits: reading.digits, home: stage.home, isAwake: true, isShown });

  /** The window's own mic button. A browser that knows no such button refuses its name. */
  function offerMic(act) {
    try {
      navigator.mediaSession.setActionHandler('togglemicrophone', act);
    } catch {}
  }

  async function open() {
    isLive = true;
    isFailed = false;
    try {
      if (!stage) make();
      const { video, board } = stage;
      tell(true);
      paint();
      video.srcObject = board.captureStream(24);
      // The stream has a first picture only from what is drawn after it began.
      paint();
      await video.play();
      if (isLive) await video.requestPictureInPicture();
      // Closed meanwhile: the mic went.
      if (!isLive) return leave();
      isOpen = true;
      offerMic(toggleMic);
    } catch {
      isFailed = isLive;
      shut();
    }
    changed();
  }

  const leave = () => stage && document.pictureInPictureElement === stage.video && void document.exitPictureInPicture().catch(() => {});

  function shut() {
    if (!isLive) return;
    isLive = isOpen = false;
    offerMic(null);
    if (stage) {
      tell(false);
      stage.video.srcObject?.getTracks().forEach(track => track.stop());
      stage.video.srcObject = null;
    }
    changed();
  }

  function close() {
    isFailed = false;
    leave();
    shut();
  }

  return {
    is: () => (!can ? undefined : isOpen ? 'open' : 'shut'),
    row: (h, name, pressed) => can && h('section', { key: 'float', class: 'wisp-section float-row' },
      h('button', { key: 'button', id: 'float-button', type: 'button', class: 'button', onclick: () => {
        if (isLive) close();
        else void open();
        pressed();
      } }, isOpen ? 'Close the window' : `Float ${name}`),
      h('p', { key: 'says', class: 'small soft' }, `${name} goes on hearing you over other apps while its window is open. It stops when the phone is locked.`)),
    failure: h => isFailed && h('p', { key: 'float-failed', class: 'small', role: 'alert' }, 'The browser did not open the window. Try again in Wisp settings, or keep this page in front to go on talking.'),
    show(next) {
      reading = next;
      if (isLive && stage) tell(true);
    },
    setMic(isOn) {
      if (isOpen) navigator.mediaSession?.setMicrophoneActive?.(isOn);
    },
    beat() {
      if (!isLive || !stage) return;
      stage.creature.beat();
      paint();
    },
    isOpen: () => isOpen,
    close,
  };
}
