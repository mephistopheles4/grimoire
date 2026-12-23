// The mic and the speaker that a phone's page (phone.js, docs/spec/incantation/03-modules.md)
// and the PC's Incantation page (page-mic.js, incantation C28)
// share: the mic with the browser's echo canceller, noise suppression and gain control, its 16 kHz
// frames from /worklet.js, and each line and each other speaker's voice played in the same AudioContext,
// so the canceller has what the page plays as its reference.
function micAndSpeaker() {
  'use strict';

  const openMic = echoCancellation => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });

  /**
   * Asks the browser for the mic, one channel, with its canceller on all that the speakers play, other programs' sound too. A browser
   * that knows only true and false reads 'all' as true. One that answers with no canceller, or with one that leaves out what
   * this page plays, is asked again for its usual one.
   */
  async function askMic() {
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
    const mic = samples === undefined ? new AudioWorkletNode(ctx, 'grimoire-mic') : new AudioWorkletNode(ctx, 'grimoire-mic', { processorOptions: { samples } });
    mic.port.onmessage = () => {};
    const unheard = ctx.createGain();
    unheard.gain.value = 0;
    ctx.createMediaStreamSource(stream).connect(mic).connect(unheard).connect(ctx.destination);
    return mic;
  }

  /**
   * One line from the computer, a 4-byte line number and then its WAV, played in `ctx`. `plays` holds the
   * lines playing by number; `tell` reports `{ played }` or `{ failed }`; `isCurrent` says whether `ctx` is still the one in use.
   */
  function play(ctx, data, plays, tell, isCurrent) {
    if (!ctx || data.byteLength < 5) return;
    const line = new DataView(data).getUint32(0);
    ctx.decodeAudioData(data.slice(4)).then(buffer => {
      if (!isCurrent()) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      // Each line through its own gain, so the computer can lower it while someone talks over it (GRIM-429 S6.1).
      source.level = ctx.createGain();
      source.connect(source.level).connect(ctx.destination);
      plays.set(line, source);
      // A line stopped by the computer is not reported: the computer already counts it as cut.
      source.onended = () => plays.delete(line) && tell({ played: line });
      source.start();
    }, () => tell({ failed: line }));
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
    source?.stop();
  }

  /** Brings one line to `db` (0 its own level) over `ms` (GRIM-429 S6.1). A line not playing here is left alone. */
  function levelLine(plays, line, db, ms) {
    const node = plays.get(line)?.level;
    if (!node || !Number.isFinite(db)) return;
    const gain = node.gain;
    const now = node.context.currentTime;
    const to = 10 ** (Math.min(0, db) / 20);
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(to, now + Math.max(0, Number(ms) || 0) / 1000);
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

  return { askMic, hear, play, sound, stopLine, levelLine, close };
}
