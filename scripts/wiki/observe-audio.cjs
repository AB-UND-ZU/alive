// Watch real Web Audio effects and the destination gain in both the wiki and its frames.
async function observeAudio(page, { captureSamples = false } = {}) {
  await page.addInitScript((captureSamples) => {
    window.startedSounds = 0;
    const buffers = captureSamples ? (window.__startedSoundBuffers = []) : null;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      // Background music uses looping sources; only count one-shot effects here.
      if (!this.loop && this.buffer?.length && this.context.state === "running") {
        window.startedSounds++;
        buffers?.push(this.buffer);
      }
    };
    const connect = GainNode.prototype.connect;
    GainNode.prototype.connect = function (target, ...args) {
      if (target === this.context.destination) window.__audioOutput = this;
      return connect.call(this, target, ...args);
    };
  }, captureSamples);
}

const startedSounds = (pageOrFrame) => pageOrFrame.evaluate(() => window.startedSounds);
const startedSoundSignatures = (pageOrFrame) =>
  pageOrFrame.evaluate(() =>
    Promise.all(window.__startedSoundBuffers.map(async (buffer) => {
      const channels = buffer.numberOfChannels;
      const samples = Array.from({ length: channels }, (_, index) =>
        buffer.getChannelData(index)
      );
      const bytes = await new Blob(samples).arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return { sampleRate: buffer.sampleRate, channels, digest: new Uint8Array(digest).toHex() };
    }))
  );
const outputGain = (pageOrFrame) => pageOrFrame.evaluate(() => window.__audioOutput.gain.value);

module.exports = { observeAudio, startedSounds, startedSoundSignatures, outputGain };
