/**
 * Messages between the avatar host (Node) and the avatar shell (Electron).
 * The shell files are plain JavaScript: keep the names here and in `shell/` the same.
 */

import type { Exchange } from "./history.js";

export type AvatarState = "idle" | "loading" | "listening" | "thinking" | "working" | "speaking" | "error";

export interface WindowPosition {
  x: number;
  y: number;
}

export type ShellToHost =
  | { type: "ready" }
  | { type: "expanded"; value: boolean }
  | { type: "muted"; value: boolean }
  /** Microphone audio: 16 kHz mono, 512 samples. */
  | { type: "pcm"; samples: Float32Array }
  | { type: "playback"; state: "started" | "idle" }
  | { type: "position"; x: number; y: number }
  | { type: "finish" };

export type HostToShell =
  | { type: "init"; character: string; position: WindowPosition | null; earlier: Exchange[] }
  | { type: "state"; value: AvatarState; detail?: string }
  /** A message with an `id` that the shell already has replaces the text of that message. */
  | { type: "message"; role: "user" | "assistant"; text: string; final: boolean; id: string }
  | { type: "audio"; id: string; samples: Float32Array; sampleRate: number }
  /** Stop playback now and drop queued audio. */
  | { type: "stop" }
  | { type: "error"; text: string }
  | { type: "progress"; text: string };
