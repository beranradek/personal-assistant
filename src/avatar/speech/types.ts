/**
 * Speech engine interface of the avatar: voice detection, speech to text, text to speech.
 * The local sherpa-onnx engine implements it; a cloud engine can implement it later.
 */

import type { SpeechLanguage } from "../text/speech-text.js";

export type VadEvent =
  | { type: "speech_start" }
  /** Speech continues for `ms` without a pause. */
  | { type: "speech_sustained"; ms: number }
  /** One complete utterance, 16 kHz mono. */
  | { type: "utterance"; samples: Float32Array };

export interface SpeechAudio {
  samples: Float32Array;
  sampleRate: number;
}

export interface SpeechEngine {
  load(): Promise<void>;
  unload(): void;
  readonly loaded: boolean;
  /** Give one microphone frame (16 kHz mono) to the voice detection. */
  acceptAudio(frame: Float32Array): VadEvent[];
  resetVad(): void;
  transcribe(samples: Float32Array): Promise<string>;
  synthesize(text: string, lang: SpeechLanguage): Promise<SpeechAudio>;
}

export const MIC_SAMPLE_RATE = 16_000;
export const MIC_FRAME_SAMPLES = 512;
