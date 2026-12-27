// The mic and the speaker that a phone's page (phone.js, docs/spec/incantation/03-modules.md)
// and the PC's Incantation page (page-mic.js, incantation C28)
// share: the mic with the browser's echo canceller, noise suppression and gain control, its 16 kHz
// frames from /worklet.js, and each line and each other speaker's voice played in the same AudioContext,
// so the canceller has what the page plays as its reference; and the repair of that AudioContext when it stops (GRIM-327, GRIM-663).
/** `tells` asks the worklet for its words too, `silent`, `sound` and `beat` (worklet.js). */
function micAndSpeaker(given) {
  'use strict';

  const tells = given?.tells === true;

  const openMic = echoCancellation => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });

  /**
   * Asks the browser for the mic, one channel, with its canceller on all that the speakers play, other programs' sound too. A browser
   * that knows only true and false reads 'all' as true. One that answers with no canceller, or with one that leaves out what
   * this page plays, is asked again for its usual one.
   * On a Mac it is asked for its usual one at once: Chrome on CI's macOS answered 'all' once, and then gave that whole browser no
   * mic and no sound, whatever it was asked for (GRIM-664). So no later request can make up for it. A real Mac is not tried.
   */
  async function requestMic() {
    if (navigator.platform?.startsWith('Mac')) return openMic(true);
    const stream = await openMic('all');
    if (![false, 'remote-only'].includes(stream.getTracks()[0]?.getSettings?.().echoCancellation)) return stream;
    stream.getTracks().forEach(track => track.stop());
    return openMic(true);
  }

  /**
   * Runs the mic's stream through the worklet in `ctx`, unheard. Answers the worklet's node; its port posts frames of `samples` 16 kHz samples, 1600 when not given.
   * Frames are dropped until the caller takes them: a port with no reader keeps them, and a line that opened slowly got them all at once, past the computer's limit of 64 KiB a second.
   */
  async function hear(ctx, stream, samples) {
    await ctx.audioWorklet.addModule('/worklet.js');
    const mic = new AudioWorkletNode(ctx, 'grimoire-mic', { processorOptions: { ...(samples !== undefined && { samples }), ...(tells && { tells }) } });
    mic.port.onmessage = () => {};
    const unheard = ctx.createGain();
    unheard.gain.value = 0;
    ctx.createMediaStreamSource(stream).connect(mic).connect(unheard).connect(ctx.destination);
    return mic;
  }

  /**
   * One line from the computer, a 4-byte line number and then its WAV, played in `ctx`. `plays` holds the
   * lines playing or being decoded, by number; `tell` reports `{ played }` or `{ failed }`; `isCurrent` says whether `ctx` is still the one in use.
   */
  function play(ctx, data, plays, tell, isCurrent) {
    if (!ctx || data.byteLength < 5) return;
    const line = new DataView(data).getUint32(0);
    // Its place while it is decoded: a stop takes it away, and a level is kept for its start.
    const place = {};
    plays.set(line, place);
    ctx.decodeAudioData(data.slice(4)).then(buffer => {
      if (!isCurrent() || plays.get(line) !== place) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      // Each line through its own gain, so the computer can lower it while someone talks over it (GRIM-429 S6.1).
      source.level = ctx.createGain();
      source.connect(source.level).connect(ctx.destination);
      plays.set(line, source);
      if (place.asked) levelLine(plays, line, ...place.asked);
      // A line stopped by the computer is not reported: the computer already counts it as cut.
      source.onended = () => plays.delete(line) && tell({ played: line });
      source.start();
    }, () => plays.get(line) === place && plays.delete(line) && tell({ failed: line }));
  }

  /** How far ahead of now a speaker's first frame starts, and the most of a speaker's frames held against network jitter (docs/spec/incantation/03-modules.md). */
  const LEAD_S = 0.06;
  const HOLD_S = 0.2;

  /**
   * One frame of another speaker's voice (docs/spec/incantation/03-modules.md): a speaker byte, then 16 kHz mono 16-bit samples, played in `ctx`
   * one after another for each speaker. `voices` holds, by speaker byte, when that speaker's next frame starts. A frame
   * that would wait more than 200 ms is dropped, so a speaker's voice is never held further behind.
   */
  function voice(ctx, data, voices) {
    if (!ctx || data.byteLength < 3 || (data.byteLength - 1) % 2 !== 0) return;
    const speaker = new Uint8Array(data, 0, 1)[0];
    const pcm = new Int16Array(data.slice(1));
    const buffer = ctx.createBuffer(1, pcm.length, 16000);
    const out = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 32768;
    const now = ctx.currentTime;
    const at = Math.max(voices.get(speaker) ?? 0, now + LEAD_S);
    if (at - now > HOLD_S) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(at);
    voices.set(speaker, at + pcm.length / 16000);
  }

  /**
   * One binary message from the computer (docs/spec/incantation/03-modules.md): its first byte is its kind, 1 a line, 2 another speaker's voice.
   * `plays` and `voices` are the page's, and `tell` and `isCurrent` as `play` takes them. Any other kind is dropped.
   */
  function sound(ctx, data, { plays, voices, tell, isCurrent }) {
    if (data.byteLength < 1) return;
    const kind = new Uint8Array(data, 0, 1)[0];
    if (kind === 1) play(ctx, data.slice(1), plays, tell, isCurrent);
    else if (kind === 2) voice(ctx, data.slice(1), voices);
  }

  /** Stops one line the computer stopped. */
  function stopLine(plays, line) {
    const source = plays.get(line);
    plays.delete(line);
    source?.stop?.();
  }

  /** Brings one line to `db` (0 its own level) over `ms` (GRIM-429 S6.1). A line still being decoded gets it at its start; one that is not here is left alone. */
  function levelLine(plays, line, db, ms) {
    const entry = plays.get(line);
    const node = entry?.level;
    if (entry && !node) entry.asked = [db, ms];
    if (!node || !Number.isFinite(db)) return;
    const gain = node.gain;
    const now = node.context.currentTime;
    const to = 10 ** (Math.min(0, db) / 20);
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(to, now + Math.max(0, Number(ms) || 0) / 1000);
  }

  /** The longest wait for a stopped sound to resume, before it is made again: the computer stops hearing a silent page after 5 seconds. */
  const RESUME_MS = 1000;
  /** The longest wait for a new sound to start, and in a repair for its mic: a wireless speaker may take seconds to wake. */
  const START_MS = 10_000;
  /** A new sound that fails again within this time is lost, and so many resumes within it are one too many: the sound is made again. */
  const REPAIR_GAP_MS = 10_000;
  const MAX_RESUMES = 5;

  /** What `asked` comes to, or undefined after `ms`: a browser whose audio device failed may never answer. */
  async function within(asked, ms) {
    let timer;
    try {
      return await Promise.race([asked, new Promise(done => (timer = setTimeout(done, ms)))]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** As `requestMic`, for at most `ms` when given: undefined after that, and a mic that opens after all is let go. */
  async function askMic(ms) {
    const asked = requestMic();
    if (ms === undefined) return asked;
    const stream = await within(asked, ms);
    if (!stream) asked.then(late => late.getTracks().forEach(track => track.stop()), () => {});
    return stream;
  }

  /** Asks `ctx` to run. Answers whether it does within `ms`. */
  async function starts(ctx, ms = START_MS) {
    await within(ctx.resume().catch(() => {}), ms);
    return ctx.state === 'running';
  }

  /**
   * Repairs a page's sound when the audio device fails under it (GRIM-327): the browser stops the AudioContext, the worklet
   * posts no frame, and after 5 seconds the computer stops hearing a page that still holds the mic.
   * `sound` is the page's own state, with its `ctx`, `stream`, `mic`, `plays` and `voices`. `hasMic` says whether the page holds the mic now,
   * `send(mic, since)` sends a new worklet's frames, of `samples` each, up the page's socket, after a repair that began at `since`, `mended` is called after a new sound, and `lost` when no repair helped.
   */
  function keeper(sound, { samples, hasMic, send, mended = () => {}, lost }) {
    let resumes = []; // when each of the last resumes helped
    let madeAt = -Infinity;
    let mending; // the context under repair, and since when

    /** Watches `ctx`: any error, or a pause the page did not make, repairs it. */
    function keep(ctx) {
      ctx.onerror = () => void mend(ctx);
      ctx.onstatechange = () => ctx.state !== 'closed' && void mend(ctx);
    }

    /**
     * Resumes `ctx`, and one that will not run, or that stops again and again, is made again, with the mic opened again in
     * it while the page holds the mic. The socket stays, so the computer goes on hearing the page under the same take.
     */
    async function mend(ctx) {
      if (sound.ctx !== ctx || mending?.ctx === ctx || ctx.state === 'running') return;
      const mine = (mending = { ctx, since: Date.now() });
      try {
        resumes = resumes.filter(at => mine.since - at < REPAIR_GAP_MS);
        if (resumes.length < MAX_RESUMES && (await starts(ctx, RESUME_MS))) return void resumes.push(Date.now());
        if (sound.ctx !== ctx) return;
        if (Date.now() - madeAt < REPAIR_GAP_MS) return void lost();
        madeAt = Date.now();
        ctx.onerror = ctx.onstatechange = null;
        close({ stream: sound.stream, ctx });
        sound.plays.clear();
        sound.voices.clear();
        const made = new AudioContext();
        mine.ctx = made;
        Object.assign(sound, { ctx: made, stream: undefined, mic: undefined });
        keep(made);
        if (hasMic()) {
          const stream = await askMic(START_MS);
          // Let go, left with hearing alone, or taken again by a press meanwhile: the mic it opened goes, and sends up nothing.
          if (sound.ctx !== made || !hasMic() || sound.stream) return void stream?.getTracks().forEach(track => track.stop());
          if (!stream) return void lost();
          // Held from here, so whoever lets go of the page's mic stops this one.
          sound.stream = stream;
          const mic = await hear(made, stream, samples);
          // The page's mic is open first: only then may a page with no press start its sound (GRIM-266).
          const isRunning = await starts(made);
          if (sound.ctx !== made || !hasMic()) return;
          if (!isRunning) return void lost();
          if (sound.stream !== stream) return;
          sound.mic = mic;
          send(mic, mine.since);
        }
        mended();
      } catch {
        if (sound.ctx === mine.ctx) lost();
      } finally {
        if (mending === mine) mending = undefined;
      }
    }

    return { keep, mend, mendingSince: () => (mending && mending.ctx === sound.ctx ? mending.since : undefined) };
  }

  /** Lets go of all of it: every track of the stream, so the browser's sign that the mic is on goes off, the socket and the audio graph. */
  function close({ stream, socket, ctx }) {
    stream?.getTracks().forEach(track => track.stop());
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
    ctx?.close().catch(() => {});
  }

  return { askMic, hear, starts, keeper, play, sound, stopLine, levelLine, close };
}
