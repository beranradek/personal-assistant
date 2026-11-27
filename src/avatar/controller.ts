/**
 * Avatar conversation controller: a state machine with no I/O of its own.
 * It decides when a user utterance starts a turn, is merged, or interrupts; it turns the streamed answer
 * into spoken sentences; and it tells the shell what to show.
 */

import type { LiveAgent } from "./agent/live-agent.js";
import type { AvatarState, HostToShell } from "./protocol.js";
import { createSentenceSplitter } from "./text/sentences.js";
import { toSpeechText } from "./text/speech-text.js";

export interface SynthesizedAudio {
  samples: Float32Array;
  sampleRate: number;
}

export interface ControllerPorts {
  transcribe(samples: Float32Array): Promise<string>;
  /** Returns null when there is no audio for this text. */
  synthesize(text: string): Promise<SynthesizedAudio | null>;
  agent: LiveAgent;
  send(msg: HostToShell): void;
  recordExchange(user: string, assistant: string): void;
  log(event: string, data?: Record<string, unknown>): void;
  now(): number;
}

export interface ControllerOptions {
  /** Continuous user speech that stops the spoken answer. */
  bargeInMs: number;
}

export interface Controller {
  /** Voice detection: speech began. */
  onSpeechStart(): void;
  /** Voice detection: speech continues for `ms` without a pause. */
  onSpeechSustained(ms: number): void;
  /** Voice detection: one complete utterance. */
  onUtterance(samples: Float32Array): Promise<void>;
  onPlayback(state: "started" | "idle"): void;
  /** True when the avatar is expanded and the microphone is not muted. */
  setListening(on: boolean): void;
  /** Stop speech and the running turn (collapse or finish). */
  stopAll(): Promise<void>;
  readonly state: AvatarState;
}

interface Turn {
  seq: number;
  userText: string;
  userMsgId: string;
  cancelled: boolean;
  toolName: string | null;
  agentDone: boolean;
  /** Sentences waiting for synthesis. */
  pendingSentences: number;
  /** Display text of the sentences given to the shell as audio. */
  spoken: string[];
  startedAudio: boolean;
  sttMs: number;
  startedAt: number;
  firstSentenceAt: number | null;
  finished: Promise<void>;
}

const MIN_TRANSCRIPT_CHARS = 2;

export function createController(ports: ControllerPorts, opts: ControllerOptions): Controller {
  let state: AvatarState = "idle";
  let listening = false;
  let turn: Turn | null = null;
  let seq = 0;
  /** Audio was given to the shell and its playback has not ended. */
  let audioOutstanding = false;
  /** Utterances are handled one at a time. */
  let utteranceChain: Promise<void> = Promise.resolve();

  function setState(value: AvatarState, detail?: string): void {
    state = value;
    ports.send(detail === undefined ? { type: "state", value } : { type: "state", value, detail });
  }

  function restingState(t: Turn | null): void {
    if (t && !t.agentDone) {
      if (t.toolName) setState("working", t.toolName);
      else setState("thinking");
    } else {
      setState("idle");
    }
  }

  /** The interrupt in progress. A new turn must not start before it is complete. */
  let interrupting: Promise<void> = Promise.resolve();

  /** Cancel the running turn. The spoken part of the answer is kept in the history. */
  function interruptTurn(): Promise<void> {
    const t = turn;
    if (!t) return interrupting;
    t.cancelled = true;
    turn = null;
    interrupting = interrupting.then(() => finishInterrupt(t));
    return interrupting;
  }

  async function finishInterrupt(t: Turn): Promise<void> {
    try {
      await ports.agent.interrupt();
    } catch (err) {
      ports.log("interrupt_failed", { error: String(err) });
    }
    await t.finished;
    if (t.spoken.length > 0) ports.recordExchange(t.userText, t.spoken.join(" "));
  }

  function stopPlayback(): void {
    ports.send({ type: "stop" });
    audioOutstanding = false;
  }

  async function speakSentence(t: Turn, sentence: string): Promise<void> {
    try {
      if (t.cancelled) return;
      const text = toSpeechText(sentence);
      if (!text) return;
      const ttsStart = ports.now();
      let audio: SynthesizedAudio | null = null;
      try {
        audio = await ports.synthesize(text);
      } catch (err) {
        ports.log("tts_failed", { error: String(err) });
      }
      if (!audio || t.cancelled) return;
      if (!t.startedAudio) {
        t.startedAudio = true;
        ports.log("turn_timing", {
          sttMs: t.sttMs,
          agentFirstSentenceMs: (t.firstSentenceAt ?? ttsStart) - t.startedAt,
          ttsFirstMs: ports.now() - ttsStart,
        });
      }
      t.spoken.push(text);
      audioOutstanding = true;
      ports.send({ type: "audio", id: `a${t.seq}`, samples: audio.samples, sampleRate: audio.sampleRate });
      ports.send({ type: "message", role: "assistant", text: t.spoken.join(" "), final: false, id: `a${t.seq}` });
      if (state !== "speaking") setState("speaking");
    } finally {
      t.pendingSentences--;
    }
  }

  async function runTurn(t: Turn): Promise<void> {
    const splitter = createSentenceSplitter();
    let speech: Promise<void> = Promise.resolve();
    let rawText = "";
    let finalText: string | null = null;
    let failed = false;
    const enqueue = (sentences: string[]) => {
      for (const sentence of sentences) {
        if (t.firstSentenceAt === null) t.firstSentenceAt = ports.now();
        t.pendingSentences++;
        speech = speech.then(() => speakSentence(t, sentence));
      }
    };

    try {
      for await (const event of ports.agent.runTurn(t.userText)) {
        if (t.cancelled) continue;
        if (event.type === "text_delta") {
          rawText += event.text;
          enqueue(splitter.push(event.text));
        } else if (event.type === "tool_start") {
          // Speak what she said before the tool work ("I will look at it."), and keep the next text apart from it.
          enqueue(splitter.flush());
          if (rawText && !/\s$/.test(rawText)) rawText += " ";
          t.toolName = event.toolName;
          if (state !== "speaking") setState("working", event.toolName);
        } else if (event.type === "result") {
          finalText = event.response;
        } else if (event.type === "error") {
          failed = true;
          ports.send({ type: "error", text: event.error });
        }
      }
    } catch (err) {
      if (!t.cancelled) {
        failed = true;
        ports.send({ type: "error", text: err instanceof Error ? err.message : String(err) });
      }
    }

    if (!t.cancelled && !failed) {
      // A backend without a text stream gives the answer only in the result.
      if (!rawText.trim() && finalText) enqueue(splitter.push(finalText));
      enqueue(splitter.flush());
    }
    t.agentDone = true;
    await speech;
    ports.log("turn_end", { seq: t.seq, cancelled: t.cancelled, failed, sentences: t.spoken.length });
    if (t.cancelled) return;

    turn = null;
    if (failed) {
      setState("error");
      return;
    }
    const answer = (rawText.trim() ? rawText : (finalText ?? "")).trim();
    if (answer) {
      ports.send({ type: "message", role: "assistant", text: toSpeechText(answer) || answer, final: true, id: `a${t.seq}` });
      ports.recordExchange(t.userText, answer);
    }
    if (!audioOutstanding) setState("idle");
  }

  function startTurn(userText: string, sttMs: number, userMsgId?: string): void {
    seq++;
    const t: Turn = {
      seq,
      userText,
      userMsgId: userMsgId ?? `u${seq}`,
      cancelled: false,
      toolName: null,
      agentDone: false,
      pendingSentences: 0,
      spoken: [],
      startedAudio: false,
      sttMs,
      startedAt: ports.now(),
      firstSentenceAt: null,
      finished: Promise.resolve(),
    };
    turn = t;
    ports.log("turn_start", { seq: t.seq, merged: userMsgId !== undefined });
    ports.send({ type: "message", role: "user", text: userText, final: true, id: t.userMsgId });
    setState("thinking");
    t.finished = runTurn(t).catch((err) => {
      ports.log("turn_failed", { error: String(err) });
    });
  }

  async function handleUtterance(samples: Float32Array): Promise<void> {
    if (!listening) return;
    const sttStart = ports.now();
    let text = "";
    try {
      text = (await ports.transcribe(samples)).trim();
    } catch (err) {
      ports.log("stt_failed", { error: String(err) });
    }
    const sttMs = ports.now() - sttStart;
    ports.log("utterance", { chars: text.length, sttMs, state });
    if (text.length < MIN_TRANSCRIPT_CHARS) {
      if (state === "listening") restingState(turn);
      return;
    }

    const running = turn;
    if (running && !running.startedAudio && !running.toolName) {
      // The user continued the sentence before the answer started: one merged message.
      await interruptTurn();
      startTurn(`${running.userText} ${text}`, sttMs, running.userMsgId);
      return;
    }
    await interruptTurn();
    if (audioOutstanding) stopPlayback();
    startTurn(text, sttMs);
  }

  return {
    get state() {
      return state;
    },

    onSpeechStart(): void {
      if (listening && (state === "idle" || state === "error")) setState("listening");
    },

    onSpeechSustained(ms: number): void {
      if (!listening || ms < opts.bargeInMs) return;
      if (state !== "speaking" && !audioOutstanding) return;
      stopPlayback();
      setState("listening");
      void interruptTurn();
    },

    onUtterance(samples: Float32Array): Promise<void> {
      utteranceChain = utteranceChain.then(() => handleUtterance(samples));
      return utteranceChain;
    },

    onPlayback(playback: "started" | "idle"): void {
      if (playback === "started") return;
      audioOutstanding = false;
      if (state !== "speaking") return;
      if (turn && turn.pendingSentences > 0) return;
      restingState(turn);
    },

    setListening(on: boolean): void {
      listening = on;
      if (!on && state === "listening") restingState(turn);
    },

    async stopAll(): Promise<void> {
      await interruptTurn();
      stopPlayback();
      setState("idle");
    },
  };
}
