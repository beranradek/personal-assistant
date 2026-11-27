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
  /** A message typed in the conversation panel. */
  | { type: "text"; text: string }
  | { type: "position"; x: number; y: number }
  | { type: "finish" };

export type HostToShell =
  | { type: "init"; character: string; position: WindowPosition | null; earlier: Exchange[] }
  /** Ask the shell to expand the avatar (test support). */
  | { type: "expand" }
  /** Ask the shell to send this text through its text input (test support). */
  | { type: "typeText"; text: string }
  | { type: "state"; value: AvatarState; detail?: string }
  /** A message with an `id` that the shell already has replaces the text of that message. */
  | { type: "message"; role: "user" | "assistant"; text: string; final: boolean; id: string }
  | { type: "audio"; id: string; samples: Float32Array; sampleRate: number }
  /** Stop playback now and drop queued audio. */
  | { type: "stop" }
  | { type: "error"; text: string }
  | { type: "progress"; text: string };

// ---------------------------------------------------------------------------
// Wire format: JSON over the child-process channel. Audio samples go as base64 of the Float32 bytes.
// (The binary "advanced" serialization does not work between Node and Electron: different V8 versions.)
// ---------------------------------------------------------------------------

export function encodeSamples(samples: Float32Array): string {
  return Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).toString("base64");
}

export function decodeSamples(data: unknown): Float32Array {
  if (typeof data !== "string") return new Float32Array(0);
  const bytes = Buffer.from(data, "base64");
  const usable = bytes.length - (bytes.length % 4);
  // Copy: a Buffer can start at an offset that is not a multiple of 4.
  return new Float32Array(new Uint8Array(bytes.subarray(0, usable)).buffer);
}

/** Convert a message to its JSON-safe wire form. */
export function toWire(msg: HostToShell | ShellToHost): Record<string, unknown> {
  if ("samples" in msg) return { ...msg, samples: encodeSamples(msg.samples) };
  return msg as unknown as Record<string, unknown>;
}

/** Convert a wire message back. Only the sample data is converted; the caller checks `type`. */
export function fromWire<T extends HostToShell | ShellToHost>(wire: unknown): T {
  const msg = wire as Record<string, unknown>;
  if (msg && typeof msg === "object" && "samples" in msg) return { ...msg, samples: decodeSamples(msg["samples"]) } as unknown as T;
  return msg as unknown as T;
}
