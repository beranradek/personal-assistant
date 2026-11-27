/**
 * Local speech engine on sherpa-onnx: Silero VAD, Parakeet TDT v3 (speech to text), Supertonic 3 (text to speech).
 * The library is loaded from the avatar runtime directory, so it has no static types here.
 */

import * as path from "node:path";
import type { ModelDirs } from "./models.js";
import { MIC_FRAME_SAMPLES, MIC_SAMPLE_RATE, type SpeechAudio, type SpeechEngine, type VadEvent } from "./types.js";
import type { SpeechLanguage } from "../text/speech-text.js";

export interface SherpaEngineConfig {
  voice: number;
  speed: number;
  threads: number;
  endOfSpeechSilenceMs: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Sherpa = any;

const FRAME_MS = (MIC_FRAME_SAMPLES / MIC_SAMPLE_RATE) * 1000;
const VAD_BUFFER_SECONDS = 60;
/** Diffusion steps of Supertonic: 5 is the tested balance of speed and quality. */
const TTS_STEPS = 5;

/** The native library reads typed arrays from the start of their buffer: give it arrays that own their buffer. */
function owned(samples: Float32Array): Float32Array {
  return samples.byteOffset === 0 && samples.buffer.byteLength === samples.byteLength ? samples : Float32Array.from(samples);
}

export function createSherpaEngine(sherpa: Sherpa, dirs: ModelDirs, cfg: SherpaEngineConfig): SpeechEngine {
  let vad: any = null;
  let recognizer: any = null;
  let tts: any = null;
  let inSpeech = false;
  let speechFrames = 0;
  /** True only when the load, with the warm-up calls, is complete. */
  let ready = false;
  /** One model call at a time: the models share the CPU threads. */
  let chain: Promise<unknown> = Promise.resolve();

  function serialized<T>(job: () => Promise<T>): Promise<T> {
    const next = chain.then(job, job);
    chain = next.catch(() => undefined);
    return next;
  }

  function requireLoaded(): void {
    if (!recognizer || !tts || !vad) throw new Error("Speech models are not loaded");
  }

  return {
    get loaded() {
      return ready;
    },

    async load(): Promise<void> {
      if (ready) return;
      const t = (file: string) => path.join(dirs.tts, file);
      const s = (file: string) => path.join(dirs.stt, file);
      vad = new sherpa.Vad(
        {
          sileroVad: {
            model: dirs.vad,
            threshold: 0.5,
            minSpeechDuration: 0.25,
            minSilenceDuration: cfg.endOfSpeechSilenceMs / 1000,
            windowSize: MIC_FRAME_SAMPLES,
          },
          sampleRate: MIC_SAMPLE_RATE,
          numThreads: 1,
        },
        VAD_BUFFER_SECONDS,
      );
      tts = await sherpa.OfflineTts.createAsync({
        model: {
          supertonic: {
            durationPredictor: t("duration_predictor.int8.onnx"),
            textEncoder: t("text_encoder.int8.onnx"),
            vectorEstimator: t("vector_estimator.int8.onnx"),
            vocoder: t("vocoder.int8.onnx"),
            ttsJson: t("tts.json"),
            unicodeIndexer: t("unicode_indexer.bin"),
            voiceStyle: t("voice.bin"),
          },
          numThreads: cfg.threads,
          provider: "cpu",
        },
        maxNumSentences: 1,
      });
      recognizer = await sherpa.OfflineRecognizer.createAsync({
        featConfig: { sampleRate: MIC_SAMPLE_RATE, featureDim: 80 },
        modelConfig: {
          transducer: { encoder: s("encoder.int8.onnx"), decoder: s("decoder.int8.onnx"), joiner: s("joiner.int8.onnx") },
          tokens: s("tokens.txt"),
          numThreads: cfg.threads,
          provider: "cpu",
          modelType: "nemo_transducer",
        },
      });
      // The first call of each model is slow. Do it now, not in the first answer.
      await tts.generateAsync({
        text: "Ahoj.",
        sid: cfg.voice,
        speed: cfg.speed,
        enableExternalBuffer: false,
        generationConfig: { sid: cfg.voice, speed: cfg.speed, numSteps: TTS_STEPS, extra: { lang: "cs" } },
      });
      const warm = recognizer.createStream();
      warm.acceptWaveform({ samples: new Float32Array(MIC_SAMPLE_RATE / 2), sampleRate: MIC_SAMPLE_RATE });
      await recognizer.decodeAsync(warm);
      ready = true;
    },

    unload(): void {
      // The native objects are released by the garbage collector.
      ready = false;
      vad = null;
      recognizer = null;
      tts = null;
      inSpeech = false;
      speechFrames = 0;
    },

    acceptAudio(frame: Float32Array): VadEvent[] {
      if (!vad) return [];
      const events: VadEvent[] = [];
      vad.acceptWaveform(owned(frame));
      if (vad.isDetected()) {
        if (!inSpeech) {
          inSpeech = true;
          speechFrames = 0;
          events.push({ type: "speech_start" });
        }
        speechFrames++;
        events.push({ type: "speech_sustained", ms: Math.round(speechFrames * FRAME_MS) });
      } else {
        inSpeech = false;
      }
      while (!vad.isEmpty()) {
        const segment = vad.front(false);
        vad.pop();
        events.push({ type: "utterance", samples: Float32Array.from(segment.samples as Float32Array) });
      }
      return events;
    },

    resetVad(): void {
      vad?.reset();
      inSpeech = false;
      speechFrames = 0;
    },

    transcribe(samples: Float32Array): Promise<string> {
      return serialized(async () => {
        requireLoaded();
        const stream = recognizer.createStream();
        stream.acceptWaveform({ samples: owned(samples), sampleRate: MIC_SAMPLE_RATE });
        await recognizer.decodeAsync(stream);
        return String(recognizer.getResult(stream).text ?? "").trim();
      });
    },

    synthesize(text: string, lang: SpeechLanguage): Promise<SpeechAudio> {
      return serialized(async () => {
        requireLoaded();
        const audio = await tts.generateAsync({
          text,
          sid: cfg.voice,
          speed: cfg.speed,
          enableExternalBuffer: false,
          generationConfig: { sid: cfg.voice, speed: cfg.speed, numSteps: TTS_STEPS, extra: { lang } },
        });
        return { samples: Float32Array.from(audio.samples as Float32Array), sampleRate: audio.sampleRate as number };
      });
    },
  };
}
