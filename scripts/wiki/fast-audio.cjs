// Interaction tests exercise the production bundle but do not need to synthesize
// hundreds of effects and all music layers on every page and newly opened frame.
async function useFastAudio(context) {
  await context.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      postMessage(input, ...options) {
        // The music worker takes null; the sound catalog worker takes jsfxr Params[].
        // Level generation uses a different message and must reach the native worker.
        const effects = Array.isArray(input) && input[0] &&
          typeof input[0].wave_type === "number" && typeof input[0].p_base_freq === "number";
        if (input !== null && !effects) return super.postMessage(input, ...options);
        const data = effects ? input.map(() => new Float32Array(1)) : null;
        queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data })));
      }
    };
  });
}

module.exports = { useFastAudio };
