// A browser's mic as the listener hears a mic (docs/spec/incantation/03-modules.md): 16 kHz
// mono 16-bit samples, as ffmpeg gives them on the PC, posted to the page in frames of 100 ms on a phone,
// or of the length the page asks for (the PC's page asks for 20 ms, incantation C28).
// Served at the one fixed path /worklet.js. The sound is averaged over each output sample's span, which keeps
// most of what would fold back from above 8 kHz, and the first channel alone is read.
// A page that asks with `tells` (a phone's) also gets three words on the port: `silent` after each second in which
// every sample was exactly 0, as a phone gives a page whose mic it took away; `sound` at the first other sample, at the start or
// after such a second; and `beat`, 24 times a second, which also comes while the page is hidden, when its timers and pictures do not.
class GrimoireMic extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const asked = options && options.processorOptions && options.processorOptions.samples;
    this.size = Number.isInteger(asked) && asked >= 160 && asked <= 1600 ? asked : 1600;
    this.step = sampleRate / 16000;
    this.at = 0;
    this.sum = 0;
    this.count = 0;
    this.frame = new Int16Array(this.size);
    this.filled = 0;
    this.tells = Boolean(options && options.processorOptions && options.processorOptions.tells);
    this.zeros = 0;
    this.isSilent = true;
    this.sinceBeat = 0;
  }

  tell(channel) {
    if (channel.every(value => value === 0)) {
      this.zeros += channel.length;
      if (this.zeros >= sampleRate) {
        this.zeros = 0;
        this.isSilent = true;
        this.port.postMessage('silent');
      }
    } else {
      this.zeros = 0;
      if (this.isSilent) this.port.postMessage('sound');
      this.isSilent = false;
    }
    this.sinceBeat += channel.length;
    if (this.sinceBeat < sampleRate / 24) return;
    this.sinceBeat -= sampleRate / 24;
    this.port.postMessage('beat');
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    if (this.tells) this.tell(channel);
    for (let i = 0; i < channel.length; i++) {
      this.sum += channel[i];
      this.count++;
      this.at += 1;
      if (this.at < this.step) continue;
      this.at -= this.step;
      const value = Math.max(-1, Math.min(1, this.sum / this.count));
      this.frame[this.filled++] = value < 0 ? value * 0x8000 : value * 0x7fff;
      this.sum = 0;
      this.count = 0;
      if (this.filled === this.frame.length) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
        this.frame = new Int16Array(this.size);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('grimoire-mic', GrimoireMic);
