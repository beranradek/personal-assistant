/**
 * Avatar host: connects the shell (window, microphone, playback), the speech engine and the agent
 * through the conversation controller.
 */

import type { AvatarConfig } from "../core/types.js";
import type { LiveAgent } from "./agent/live-agent.js";
import { createController } from "./controller.js";
import { buildContextPreamble, type AvatarHistory, type Exchange } from "./history.js";
import { fromWire, toWire, type HostToShell, type ShellToHost, type WindowPosition } from "./protocol.js";
import type { SpeechEngine } from "./speech/types.js";
import { detectLanguage, type SpeechLanguage } from "./text/speech-text.js";

/** The shell process as the host sees it. Messages are in wire form (JSON). */
export interface ShellProcess {
  send(msg: Record<string, unknown>): void;
  onMessage(callback: (msg: unknown) => void): void;
  onExit(callback: () => void): void;
  kill(): void;
}

export interface AvatarHostDeps {
  config: AvatarConfig;
  shell: ShellProcess;
  speech: SpeechEngine;
  agent: LiveAgent;
  history: AvatarHistory;
  /** Exchanges of the last conversation: context for the agent and "earlier" lines in the window. */
  earlier: Exchange[];
  position: WindowPosition | null;
  savePosition(position: WindowPosition): void;
  log(event: string, data?: Record<string, unknown>): void;
  /** Do not use the audio of the shell microphone (test runs that feed a recording). */
  ignoreMicrophone?: boolean;
  /** Longest wait for the running turn to stop at shutdown. */
  shutdownGraceMs?: number;
  /** Start a timer. Returns a function that cancels it. */
  setTimer?: (fn: () => void, ms: number) => () => void;
  now?: () => number;
}

export interface AvatarHost {
  /** Resolves when the shell page is ready for messages. */
  ready: Promise<void>;
  /** Resolves when the conversation is finished and all parts are stopped. */
  done: Promise<void>;
  shutdown(): Promise<void>;
  /** Feed audio as if it came from the microphone (16 kHz mono). Test support. */
  feedAudio(samples: Float32Array): void;
}

const SHUTDOWN_GRACE_MS = 2000;
/** Longest typed message. Longer text is cut. */
const MAX_TYPED_CHARS = 4000;

function defaultTimer(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms);
  timer.unref?.();
  return () => clearTimeout(timer);
}

export function createAvatarHost(deps: AvatarHostDeps): AvatarHost {
  const { config, shell, speech } = deps;
  const setTimer = deps.setTimer ?? defaultTimer;
  let expanded = false;
  let muted = false;
  let loading: Promise<void> | null = null;
  let cancelUnload: (() => void) | null = null;
  let preamble = buildContextPreamble(deps.earlier);
  /** Language of the last text: used when the language of a sentence is not clear. */
  let lastLanguage: SpeechLanguage = config.language === "en" ? "en" : "cs";
  let finished = false;
  let resolveDone: () => void = () => {};
  const done = new Promise<void>((resolve) => (resolveDone = resolve));
  let resolveReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => (resolveReady = resolve));

  /** History writes in progress: shutdown waits for them, so the last exchange is not lost. */
  const pendingWrites = new Set<Promise<void>>();

  const send = (msg: HostToShell): void => {
    if (finished) return;
    try {
      shell.send(toWire(msg));
    } catch (err) {
      deps.log("shell_send_failed", { error: String(err) });
    }
  };

  /**
   * The history context goes before the first message of the conversation.
   * It is kept until one turn is complete: an interrupted first turn can be lost for the agent.
   */
  const agent: LiveAgent = {
    async *runTurn(message: string) {
      for await (const event of deps.agent.runTurn(preamble + message)) {
        if (event.type === "result" && !event.partial) preamble = "";
        yield event;
      }
    },
    interrupt: () => deps.agent.interrupt(),
    close: () => deps.agent.close(),
  };

  function speechLanguage(text: string): SpeechLanguage {
    if (config.language !== "auto") return config.language;
    lastLanguage = detectLanguage(text, lastLanguage);
    return lastLanguage;
  }

  const controller = createController(
    {
      transcribe: async (samples) => {
        const text = await speech.transcribe(samples);
        if (config.language === "auto" && text) lastLanguage = detectLanguage(text, lastLanguage);
        return text;
      },
      synthesize: (text) => speech.synthesize(text, speechLanguage(text)),
      agent,
      send,
      recordExchange: (user, assistant) => {
        const write = deps.history
          .append({ user, assistant, at: new Date().toISOString() })
          .catch((err) => {
            deps.log("history_failed", { error: String(err) });
          })
          .finally(() => pendingWrites.delete(write));
        pendingWrites.add(write);
      },
      log: deps.log,
      now: deps.now ?? Date.now,
    },
    { bargeInMs: config.bargeInMs },
  );

  const listening = () => expanded && !muted && speech.loaded;

  function applyListening(): void {
    controller.setListening(listening());
  }

  function handleAudio(samples: Float32Array): void {
    if (!listening()) return;
    for (const event of speech.acceptAudio(samples)) {
      if (event.type === "speech_start") controller.onSpeechStart();
      else if (event.type === "speech_sustained") controller.onSpeechSustained(event.ms);
      else void controller.onUtterance(event.samples);
    }
  }

  async function ensureLoaded(): Promise<void> {
    if (speech.loaded) return;
    if (!loading) {
      send({ type: "state", value: "loading" });
      loading = speech
        .load()
        .then(() => {
          send({ type: "state", value: "idle" });
        })
        .catch((err) => {
          send({ type: "error", text: `Speech models could not load: ${err instanceof Error ? err.message : String(err)}` });
          send({ type: "state", value: "error" });
        })
        .finally(() => {
          loading = null;
        });
    }
    await loading;
  }

  async function onExpanded(value: boolean): Promise<void> {
    expanded = value;
    cancelUnload?.();
    cancelUnload = null;
    if (value) {
      await ensureLoaded();
      applyListening();
      return;
    }
    applyListening();
    speech.resetVad();
    await controller.stopAll();
    cancelUnload = setTimer(() => {
      if (!expanded && !loading) speech.unload();
    }, config.unloadAfterIdleMinutes * 60_000);
  }

  /** A typed message works also with a muted microphone. The answer is spoken, so the models must be loaded. */
  async function onTypedText(raw: unknown): Promise<void> {
    if (!expanded || typeof raw !== "string") return;
    const text = raw.slice(0, MAX_TYPED_CHARS);
    await ensureLoaded();
    if (!expanded || finished) return;
    if (config.language === "auto") lastLanguage = detectLanguage(text, lastLanguage);
    await controller.onText(text);
  }

  async function shutdown(): Promise<void> {
    if (finished) return done;
    try {
      // An agent that does not answer the interrupt must not block the exit.
      const grace = new Promise<void>((resolve) => setTimeout(resolve, deps.shutdownGraceMs ?? SHUTDOWN_GRACE_MS).unref?.());
      await Promise.race([controller.stopAll(), grace]);
    } catch (err) {
      deps.log("stop_failed", { error: String(err) });
    }
    finished = true;
    await Promise.all(pendingWrites);
    cancelUnload?.();
    try {
      await deps.agent.close();
    } catch (err) {
      deps.log("agent_close_failed", { error: String(err) });
    }
    shell.kill();
    resolveDone();
    return done;
  }

  shell.onMessage((wire) => {
    if (finished || !wire || typeof wire !== "object") return;
    const msg = fromWire<ShellToHost>(wire);
    switch (msg.type) {
      case "ready":
        send({ type: "init", character: config.character, position: deps.position, earlier: deps.earlier });
        resolveReady();
        break;
      case "expanded":
        void onExpanded(msg.value === true);
        break;
      case "muted":
        muted = msg.value === true;
        speech.resetVad();
        applyListening();
        break;
      case "pcm":
        if (!deps.ignoreMicrophone) handleAudio(msg.samples);
        break;
      case "playback":
        if (msg.state === "started" || msg.state === "idle") controller.onPlayback(msg.state);
        break;
      case "text":
        void onTypedText(msg.text);
        break;
      case "position":
        if (Number.isFinite(msg.x) && Number.isFinite(msg.y)) deps.savePosition({ x: msg.x, y: msg.y });
        break;
      case "finish":
        void shutdown();
        break;
      default:
        break;
    }
  });
  shell.onExit(() => void shutdown());

  return {
    ready,
    done,
    shutdown,
    feedAudio(samples: Float32Array): void {
      const frame = 512;
      // slice, not subarray: the speech library reads a frame from the start of its buffer.
      for (let i = 0; i + frame <= samples.length; i += frame) handleAudio(samples.slice(i, i + frame));
    },
  };
}
