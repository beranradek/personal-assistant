// Avatar shell audio: microphone capture and speech playback in one page.
// Capture and playback are in the same renderer on purpose: the echo cancellation of Chromium then
// removes the voice of the avatar from the microphone signal, so she does not interrupt herself.

const MIC_SAMPLE_RATE = 16000;
/** Pause between two sentences, in seconds. */
const SENTENCE_GAP = 0.12;

export function createAudio({ onFrame, onPlayback, onError }) {
  let mic = null;
  let micStarting = null;
  const out = new AudioContext();
  const analyser = out.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.3;
  analyser.connect(out.destination);
  const spectrum = new Uint8Array(analyser.frequencyBinCount);
  let sources = [];
  let nextStart = 0;
  let playing = false;

  async function openMic() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const ctx = new AudioContext({ sampleRate: MIC_SAMPLE_RATE });
    try {
      await ctx.audioWorklet.addModule("worklet.js");
      const node = new AudioWorkletNode(ctx, "capture");
      node.port.onmessage = (event) => onFrame(event.data);
      ctx.createMediaStreamSource(stream).connect(node);
    } catch (err) {
      // Never leave the microphone open when the capture could not start.
      stream.getTracks().forEach((track) => track.stop());
      void ctx.close();
      throw err;
    }
    return { stream, ctx };
  }

  function setPlaying(value) {
    if (playing === value) return;
    playing = value;
    onPlayback(value ? "started" : "idle");
  }

  return {
    /** Open the microphone. Does nothing when it is open. */
    async startMic() {
      if (mic || micStarting) return;
      micStarting = openMic();
      try {
        const opened = await micStarting;
        if (micStarting === null) {
          // stopMic was called while the microphone opened.
          opened.stream.getTracks().forEach((track) => track.stop());
          await opened.ctx.close();
          return;
        }
        mic = opened;
      } catch (err) {
        onError(err && err.name === "NotFoundError" ? "No microphone found." : `Microphone error: ${err && err.message}`);
      } finally {
        micStarting = null;
      }
    },

    /** Close the microphone: the tracks are stopped, not only ignored. */
    stopMic() {
      micStarting = null;
      if (!mic) return;
      mic.stream.getTracks().forEach((track) => track.stop());
      void mic.ctx.close();
      mic = null;
    },

    get micOpen() {
      return mic !== null;
    },

    /** Queue speech audio. Chunks play in order. */
    play(samples, sampleRate) {
      if (!(samples instanceof Float32Array) || samples.length === 0) return;
      if (out.state === "suspended") void out.resume();
      const buffer = out.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = out.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);
      const start = Math.max(out.currentTime + 0.02, nextStart);
      source.start(start);
      nextStart = start + buffer.duration + SENTENCE_GAP;
      sources.push(source);
      setPlaying(true);
      source.onended = () => {
        sources = sources.filter((s) => s !== source);
        if (sources.length === 0) setPlaying(false);
      };
    },

    /** Stop playback now and drop queued audio. */
    stop() {
      for (const source of sources) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // Not started yet.
        }
      }
      sources = [];
      nextStart = 0;
      setPlaying(false);
    },

    /** Mouth parameters from the audio that plays now: open 0..1, wide -1..1. */
    mouth() {
      if (!playing) return { open: 0, wide: 0 };
      analyser.getByteFrequencyData(spectrum);
      let low = 0;
      let high = 0;
      for (let i = 2; i < 24; i++) low += spectrum[i];
      for (let i = 24; i < 90; i++) high += spectrum[i];
      const open = Math.min(1, low / 22 / 150);
      const wide = Math.min(1, high / 66 / 70) * 2 - 1;
      return { open, wide };
    },
  };
}
