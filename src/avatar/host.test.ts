import { describe, it, expect } from "vitest";
import { createAvatarHost, type ShellProcess } from "./host.js";
import { AvatarConfigSchema } from "../core/types.js";
import type { LiveAgent } from "./agent/live-agent.js";
import type { SpeechEngine, VadEvent } from "./speech/types.js";
import type { Exchange } from "./history.js";
import { toWire, fromWire, type HostToShell, type ShellToHost } from "./protocol.js";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function settle(): Promise<void> {
  for (let i = 0; i < 15; i++) await tick();
}

function setup(opts?: { earlier?: Exchange[]; loadFails?: boolean; unloadAfterIdleMinutes?: number; ignoreMicrophone?: boolean;
  partialFirst?: boolean; hangInterrupt?: boolean; appendGate?: Promise<void> }) {
  const sent: HostToShell[] = [];
  let onMessage: (msg: unknown) => void = () => {};
  let onExit: () => void = () => {};
  let killed = 0;
  const shell: ShellProcess = {
    send: (msg) => sent.push(fromWire<HostToShell>(JSON.parse(JSON.stringify(msg)))),
    onMessage: (cb) => (onMessage = cb),
    onExit: (cb) => (onExit = cb),
    kill: () => {
      killed++;
    },
  };
  const fromShell = (msg: ShellToHost) => onMessage(JSON.parse(JSON.stringify(toWire(msg))));

  let loaded = false;
  let loads = 0;
  let unloads = 0;
  let vadResets = 0;
  let frames = 0;
  let nextEvents: VadEvent[] = [];
  const acceptedFrames: Float32Array[] = [];
  const synthesized: Array<{ text: string; lang: string }> = [];
  const speech: SpeechEngine = {
    get loaded() {
      return loaded;
    },
    load: async () => {
      loads++;
      if (opts?.loadFails) throw new Error("model file missing");
      loaded = true;
    },
    unload: () => {
      unloads++;
      loaded = false;
    },
    acceptAudio: (frame) => {
      frames++;
      acceptedFrames.push(frame);
      const events = nextEvents;
      nextEvents = [];
      return events;
    },
    resetVad: () => {
      vadResets++;
    },
    transcribe: async () => "Kolik je hodin?",
    synthesize: async (text, lang) => {
      synthesized.push({ text, lang });
      return { samples: new Float32Array([0.1, 0.2]), sampleRate: 44100 };
    },
  };

  const agentMessages: string[] = [];
  let interrupts = 0;
  let closed = 0;
  const agent: LiveAgent = {
    async *runTurn(message) {
      agentMessages.push(message);
      if (opts?.partialFirst && agentMessages.length === 1) {
        yield { type: "result", response: "", messages: [], partial: true };
        return;
      }
      yield { type: "text_delta", text: "It is ten o'clock now." };
      yield { type: "result", response: "It is ten o'clock now.", messages: [], partial: false };
    },
    interrupt: async () => {
      interrupts++;
      if (opts?.hangInterrupt) await new Promise<void>(() => {});
    },
    close: async () => {
      closed++;
    },
  };

  const recorded: Exchange[] = [];
  const positions: Array<{ x: number; y: number }> = [];
  const timers: Array<{ ms: number; fn: () => void; cancelled: boolean }> = [];
  const host = createAvatarHost({
    config: AvatarConfigSchema.parse({ unloadAfterIdleMinutes: opts?.unloadAfterIdleMinutes ?? 10 }),
    shell,
    speech,
    agent,
    history: {
      append: async (e) => {
        await opts?.appendGate;
        recorded.push(e);
      },
      loadLast: async () => [],
    },
    shutdownGraceMs: 30,
    earlier: opts?.earlier ?? [],
    position: { x: 100, y: 200 },
    savePosition: (p) => positions.push(p),
    log: () => {},
    ignoreMicrophone: opts?.ignoreMicrophone,
    setTimer: (fn, ms) => {
      const timer = { ms, fn, cancelled: false };
      timers.push(timer);
      return () => (timer.cancelled = true);
    },
  });

  const utter = async () => {
    nextEvents = [{ type: "speech_start" }, { type: "utterance", samples: new Float32Array(16000) }];
    fromShell({ type: "pcm", samples: new Float32Array(512) });
    await settle();
  };
  return {
    host, sent, fromShell, utter, agentMessages, recorded, positions, synthesized, timers,
    exitShell: () => onExit(),
    acceptedFrames,
    rawFromShell: (msg: unknown) => onMessage(msg),
    counts: () => ({ loads, unloads, vadResets, frames, interrupts, closed, killed }),
  };
}

describe("avatar host", () => {
  it("answers ready with the character, the stored position and the earlier exchanges", async () => {
    const earlier = [{ user: "a", assistant: "b", at: "t" }];
    const t = setup({ earlier });
    t.fromShell({ type: "ready" });
    expect(t.sent[0]).toEqual({ type: "init", character: "brown-red-dress", position: { x: 100, y: 200 }, earlier });
  });

  it("loads the speech models on the first expand and then listens", async () => {
    const t = setup();
    t.fromShell({ type: "pcm", samples: new Float32Array(512) });
    expect(t.counts().frames).toBe(0);

    t.fromShell({ type: "expanded", value: true });
    expect(t.sent).toContainEqual({ type: "state", value: "loading" });
    await settle();
    expect(t.counts().loads).toBe(1);
    expect(t.sent[t.sent.length - 1]).toEqual({ type: "state", value: "idle" });

    await t.utter();
    expect(t.agentMessages).toEqual(["Kolik je hodin?"]);
    expect(t.sent.some((m) => m.type === "audio")).toBe(true);
    expect(t.recorded.map((e) => [e.user, e.assistant])).toEqual([["Kolik je hodin?", "It is ten o'clock now."]]);
  });

  it("puts the history context before the first message only", async () => {
    const t = setup({ earlier: [{ user: "Jak se máš?", assistant: "Dobře.", at: "t" }] });
    t.fromShell({ type: "expanded", value: true });
    await settle();
    await t.utter();
    t.fromShell({ type: "playback", state: "idle" });
    await t.utter();
    expect(t.agentMessages[0]).toContain("[Context: the last messages of our previous voice conversation]");
    expect(t.agentMessages[0]).toContain("User: Jak se máš?");
    expect(t.agentMessages[0]!.endsWith("Kolik je hodin?")).toBe(true);
    expect(t.agentMessages[1]).toBe("Kolik je hodin?");
  });

  it("selects the speech language per sentence in auto mode", async () => {
    const t = setup();
    t.fromShell({ type: "expanded", value: true });
    await settle();
    await t.utter();
    expect(t.synthesized).toEqual([{ text: "It is ten o'clock now.", lang: "en" }]);
  });

  it("does not listen when muted or collapsed", async () => {
    const t = setup();
    t.fromShell({ type: "expanded", value: true });
    await settle();
    t.fromShell({ type: "muted", value: true });
    t.fromShell({ type: "pcm", samples: new Float32Array(512) });
    expect(t.counts().frames).toBe(0);
    t.fromShell({ type: "muted", value: false });
    t.fromShell({ type: "pcm", samples: new Float32Array(512) });
    expect(t.counts().frames).toBe(1);

    t.fromShell({ type: "expanded", value: false });
    await settle();
    t.fromShell({ type: "pcm", samples: new Float32Array(512) });
    expect(t.counts().frames).toBe(1);
    expect(t.sent).toContainEqual({ type: "stop" });
    expect(t.counts().vadResets).toBeGreaterThan(0);
  });

  it("releases the models after the idle time in the collapsed state, and not when expanded again", async () => {
    const t = setup({ unloadAfterIdleMinutes: 3 });
    t.fromShell({ type: "expanded", value: true });
    await settle();
    t.fromShell({ type: "expanded", value: false });
    await settle();
    expect(t.timers[0]!.ms).toBe(3 * 60_000);
    t.fromShell({ type: "expanded", value: true });
    await settle();
    expect(t.timers[0]!.cancelled).toBe(true);

    t.fromShell({ type: "expanded", value: false });
    await settle();
    t.timers[1]!.fn();
    expect(t.counts().unloads).toBe(1);
    t.fromShell({ type: "expanded", value: true });
    await settle();
    expect(t.counts().loads).toBe(2);
  });

  it("shows an error when the models cannot load", async () => {
    const t = setup({ loadFails: true });
    t.fromShell({ type: "expanded", value: true });
    await settle();
    expect(t.sent).toContainEqual({ type: "error", text: "Speech models could not load: model file missing" });
    expect(t.sent[t.sent.length - 1]).toEqual({ type: "state", value: "error" });
  });

  it("resolves ready when the shell page is ready", async () => {
    const t = setup();
    let ready = false;
    void t.host.ready.then(() => (ready = true));
    await settle();
    expect(ready).toBe(false);
    t.fromShell({ type: "ready" });
    await settle();
    expect(ready).toBe(true);
  });

  it("saves the window position", () => {
    const t = setup();
    t.fromShell({ type: "position", x: 640, y: 480 });
    expect(t.positions).toEqual([{ x: 640, y: 480 }]);
  });

  it("stops everything on finish and resolves done", async () => {
    const t = setup();
    t.fromShell({ type: "expanded", value: true });
    await settle();
    t.fromShell({ type: "finish" });
    await t.host.done;
    expect(t.counts()).toMatchObject({ closed: 1, killed: 1 });
  });

  it("stops in the same way when the shell exits, and only one time", async () => {
    const t = setup();
    t.exitShell();
    await t.host.done;
    await t.host.shutdown();
    expect(t.counts()).toMatchObject({ closed: 1 });
  });

  it("ignores unknown and broken messages from the shell", async () => {
    const t = setup();
    t.rawFromShell({ type: "bogus" });
    t.rawFromShell(null);
    t.rawFromShell("text");
    t.rawFromShell({ type: "position", x: "a", y: 1 });
    t.rawFromShell({ type: "pcm", samples: 42 });
    expect(t.positions).toEqual([]);
  });

  it("feeds test audio as own frames that start at offset 0, and can ignore the real microphone", async () => {
    const t = setup({ ignoreMicrophone: true });
    t.fromShell({ type: "expanded", value: true });
    await settle();
    t.fromShell({ type: "pcm", samples: new Float32Array(512) });
    expect(t.counts().frames).toBe(0);

    const audio = new Float32Array(1024 + 100).map((_, i) => i);
    t.host.feedAudio(audio);
    expect(t.acceptedFrames).toHaveLength(2);
    expect(t.acceptedFrames[1]!.byteOffset).toBe(0);
    expect(t.acceptedFrames[1]![0]).toBe(512);
  });

  it("keeps the history context for the next message when the first turn was interrupted", async () => {
    const t = setup({ earlier: [{ user: "Jak se máš?", assistant: "Dobře.", at: "t" }], partialFirst: true });
    t.fromShell({ type: "expanded", value: true });
    await settle();
    await t.utter();
    await t.utter();
    await t.utter();
    expect(t.agentMessages[1]).toContain("[Context: the last messages");
    expect(t.agentMessages[2]).toBe("Kolik je hodin?");
  });

  it("finishes in the grace time when the agent does not answer the interrupt", async () => {
    const t = setup({ hangInterrupt: true });
    t.fromShell({ type: "expanded", value: true });
    await settle();
    void t.host.feedAudio; // keep the turn running: start one and do not let it end
    await t.utter();
    t.fromShell({ type: "finish" });
    await t.host.done;
    expect(t.counts()).toMatchObject({ closed: 1, killed: 1 });
  });

  it("waits for the history write before it reports done", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const t = setup({ appendGate: gate });
    t.fromShell({ type: "expanded", value: true });
    await settle();
    await t.utter();
    let finished = false;
    void t.host.shutdown().then(() => (finished = true));
    await settle();
    expect(finished).toBe(false);
    release();
    await t.host.done;
    expect(t.recorded).toHaveLength(1);
  });

  it("sends typed text to the agent, also when the microphone is muted", async () => {
    const t = setup();
    t.fromShell({ type: "expanded", value: true });
    await settle();
    t.fromShell({ type: "muted", value: true });
    t.fromShell({ type: "text", text: "Open https://example.com please" });
    await settle();
    expect(t.agentMessages).toEqual(["Open https://example.com please"]);
    expect(t.synthesized).toEqual([{ text: "It is ten o'clock now.", lang: "en" }]);
  });

  it("waits for the speech models before it handles typed text", async () => {
    const t = setup();
    t.fromShell({ type: "expanded", value: true });
    t.fromShell({ type: "text", text: "Ahoj, jsi tam?" });
    await settle();
    expect(t.counts().loads).toBe(1);
    expect(t.agentMessages).toEqual(["Ahoj, jsi tam?"]);
    expect(t.sent.some((m) => m.type === "audio")).toBe(true);
  });

  it("ignores typed text when collapsed, text that is not a string, and cuts very long text", async () => {
    const t = setup();
    t.fromShell({ type: "text", text: "Ahoj" });
    await settle();
    expect(t.agentMessages).toEqual([]);

    t.fromShell({ type: "expanded", value: true });
    await settle();
    t.rawFromShell({ type: "text", text: 42 });
    t.rawFromShell({ type: "text" });
    await settle();
    expect(t.agentMessages).toEqual([]);

    t.fromShell({ type: "text", text: "x".repeat(10_000) });
    await settle();
    expect(t.agentMessages[0]).toHaveLength(4000);
  });
});
