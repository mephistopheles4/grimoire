// A browser's mic as the listener hears a mic (docs/spec/0034-incantation-from-a-phone.md, S8.1): 16 kHz
// mono 16-bit samples, as ffmpeg gives them on the PC, posted to the page in frames of 100 ms on a phone,
// or of the length the page asks for (the PC's page asks for 20 ms, docs/spec/0044-incantation-hears-through-the-page.md, S5.1).
// Served at the one fixed path /worklet.js. The sound is averaged over each output sample's span, which keeps
// most of what would fold back from above 8 kHz, and the first channel alone is read.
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
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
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
