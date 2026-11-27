import { describe, it, expect } from "vitest";
import { createController, type ControllerPorts } from "./controller.js";
import type { LiveAgent } from "./agent/live-agent.js";
import type { StreamEvent } from "../core/agent-runner.js";
import type { HostToShell } from "./protocol.js";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function settle(): Promise<void> {
  for (let i = 0; i < 12; i++) await tick();
}

/** Agent whose turns are fed by the test. */
function fakeAgent() {
  type Turn = { message: string; queue: StreamEvent[]; wake: (() => void) | null; ended: boolean };
  const turns: Turn[] = [];
  let interrupts = 0;
  const current = () => turns[turns.length - 1]!;
  const feed = (turn: Turn, ...events: StreamEvent[]) => {
    turn.queue.push(...events);
    turn.wake?.();
  };
  const agent: LiveAgent = {
    async *runTurn(message: string) {
      const turn: Turn = { message, queue: [], wake: null, ended: false };
      turns.push(turn);
      for (;;) {
        while (turn.queue.length === 0) await new Promise<void>((resolve) => (turn.wake = resolve));
        const event = turn.queue.shift()!;
        yield event;
        if (event.type === "result" || event.type === "error") break;
      }
      turn.ended = true;
    },
    async interrupt() {
      interrupts++;
      const turn = turns[turns.length - 1];
      if (turn && !turn.ended) feed(turn, { type: "result", response: "", messages: [], partial: true });
    },
    async close() {},
  };
  return {
    agent,
    messages: () => turns.map((t) => t.message),
    interrupts: () => interrupts,
    text: (text: string) => feed(current(), { type: "text_delta", text }),
    tool: (toolName: string) => feed(current(), { type: "tool_start", toolName }),
    done: (response: string) => feed(current(), { type: "result", response, messages: [], partial: false }),
    fail: (error: string) => feed(current(), { type: "error", error }),
  };
}

function setup(opts?: {
  transcripts?: string[];
  synthesize?: ControllerPorts["synthesize"];
  wrapAgent?: (agent: LiveAgent) => LiveAgent;
  transcribeGate?: Promise<void>;
}) {
  const fake = fakeAgent();
  const sent: HostToShell[] = [];
  const exchanges: Array<[string, string]> = [];
  const logs: Array<{ event: string; data?: Record<string, unknown> }> = [];
  const transcripts = [...(opts?.transcripts ?? [])];
  const synthesized: string[] = [];
  let clock = 1000;
  const controller = createController(
    {
      transcribe: async () => {
        await opts?.transcribeGate;
        return transcripts.shift() ?? "";
      },
      synthesize:
        opts?.synthesize ??
        (async (text) => {
          synthesized.push(text);
          return { samples: new Float32Array(4), sampleRate: 44100 };
        }),
      agent: opts?.wrapAgent ? opts.wrapAgent(fake.agent) : fake.agent,
      send: (msg) => sent.push(msg),
      recordExchange: (user, assistant) => exchanges.push([user, assistant]),
      log: (event, data) => logs.push({ event, data }),
      now: () => (clock += 10),
    },
    { bargeInMs: 250 },
  );
  controller.setListening(true);
  const states = () => sent.filter((m) => m.type === "state").map((m) => (m as { value: string }).value);
  const audio = () => sent.filter((m) => m.type === "audio");
  const utter = () => controller.onUtterance(new Float32Array(16000));
  return { controller, fake, sent, exchanges, logs, synthesized, states, audio, utter };
}

describe("avatar controller", () => {
  it("runs a full turn: user message, sentences spoken in order, one exchange, idle after playback", async () => {
    const t = setup({ transcripts: ["Kolik je hodin?"] });
    await t.utter();
    await settle();
    expect(t.fake.messages()).toEqual(["Kolik je hodin?"]);
    expect(t.sent).toContainEqual({ type: "message", role: "user", text: "Kolik je hodin?", final: true, id: "u1" });
    expect(t.controller.state).toBe("thinking");

    t.fake.text("Je přesně deset hodin. ");
    await settle();
    expect(t.audio()).toHaveLength(1);
    expect(t.controller.state).toBe("speaking");
    t.controller.onPlayback("started");

    t.fake.text("Mám vám ještě něco říct?");
    t.fake.done("Je přesně deset hodin. Mám vám ještě něco říct?");
    await settle();
    expect(t.synthesized).toEqual(["Je přesně deset hodin.", "Mám vám ještě něco říct?"]);
    expect(t.exchanges).toEqual([["Kolik je hodin?", "Je přesně deset hodin. Mám vám ještě něco říct?"]]);
    expect(t.controller.state).toBe("speaking");

    t.controller.onPlayback("idle");
    expect(t.controller.state).toBe("idle");
  });

  it("sends the assistant text per sentence and then once as final", async () => {
    const t = setup({ transcripts: ["Ahoj, jak se máš?"] });
    await t.utter();
    await settle();
    t.fake.text("Mám se moc dobře. A jak se máte vy?");
    t.fake.done("Mám se moc dobře. A jak se máte vy?");
    await settle();
    const msgs = t.sent.filter((m) => m.type === "message" && m.role === "assistant");
    expect(msgs).toEqual([
      { type: "message", role: "assistant", text: "Mám se moc dobře.", final: false, id: "a1" },
      { type: "message", role: "assistant", text: "Mám se moc dobře. A jak se máte vy?", final: false, id: "a1" },
      { type: "message", role: "assistant", text: "Mám se moc dobře. A jak se máte vy?", final: true, id: "a1" },
    ]);
  });

  it("ignores an empty or one-character transcript", async () => {
    const t = setup({ transcripts: ["", "a"] });
    t.controller.onSpeechStart();
    expect(t.controller.state).toBe("listening");
    await t.utter();
    await t.utter();
    await settle();
    expect(t.fake.messages()).toEqual([]);
    expect(t.controller.state).toBe("idle");
  });

  it("merges a second utterance that comes before the answer starts", async () => {
    const t = setup({ transcripts: ["Kolik je sedm krát osm?", "A řekni mi zajímavost."] });
    await t.utter();
    await settle();
    await t.utter();
    await settle();
    expect(t.fake.interrupts()).toBe(1);
    expect(t.fake.messages()).toEqual(["Kolik je sedm krát osm?", "Kolik je sedm krát osm? A řekni mi zajímavost."]);
    expect(t.sent).toContainEqual({
      type: "message", role: "user", text: "Kolik je sedm krát osm? A řekni mi zajímavost.", final: true, id: "u1",
    });
    t.fake.done("Padesát šest.");
    await settle();
    expect(t.exchanges).toEqual([["Kolik je sedm krát osm? A řekni mi zajímavost.", "Padesát šest."]]);
  });

  it("stops the answer on barge-in and sends the next utterance alone", async () => {
    const t = setup({ transcripts: ["Vyprávěj mi dlouhý příběh.", "Stačí, děkuji."] });
    await t.utter();
    await settle();
    t.fake.text("Bylo nebylo jedno království. Žil tam král.");
    await settle();
    t.controller.onPlayback("started");
    t.controller.onSpeechSustained(100);
    expect(t.sent.some((m) => m.type === "stop")).toBe(false);

    t.controller.onSpeechSustained(260);
    await settle();
    expect(t.sent.some((m) => m.type === "stop")).toBe(true);
    expect(t.fake.interrupts()).toBe(1);
    expect(t.controller.state).toBe("listening");
    const audioBefore = t.audio().length;

    await t.utter();
    await settle();
    expect(t.fake.messages()[1]).toBe("Stačí, děkuji.");
    expect(t.audio()).toHaveLength(audioBefore);
    expect(t.exchanges).toEqual([["Vyprávěj mi dlouhý příběh.", "Bylo nebylo jedno království."]]);
  });

  it("shows working for a tool and does not stop on sound alone", async () => {
    const t = setup({ transcripts: ["Co je v mé složce?", "", "Počkej, radši ukaž kalendář."] });
    await t.utter();
    await settle();
    t.fake.tool("Bash");
    await settle();
    expect(t.sent).toContainEqual({ type: "state", value: "working", detail: "Bash" });

    t.controller.onSpeechSustained(2000);
    await t.utter();
    await settle();
    expect(t.fake.interrupts()).toBe(0);
    expect(t.controller.state).toBe("working");

    await t.utter();
    await settle();
    expect(t.fake.interrupts()).toBe(1);
    expect(t.fake.messages()).toEqual(["Co je v mé složce?", "Počkej, radši ukaž kalendář."]);
  });

  it("keeps the turn when listening stops, and stopAll interrupts it", async () => {
    const t = setup({ transcripts: ["Řekni mi něco hezkého."] });
    await t.utter();
    await settle();
    t.controller.setListening(false);
    expect(t.fake.interrupts()).toBe(0);
    t.fake.text("Dnes vám to opravdu sluší. ");
    await settle();
    expect(t.audio()).toHaveLength(1);

    await t.controller.stopAll();
    expect(t.fake.interrupts()).toBe(1);
    expect(t.sent[t.sent.length - 2]).toEqual({ type: "stop" });
    expect(t.controller.state).toBe("idle");
  });

  it("does not transcribe when it is not listening", async () => {
    const t = setup({ transcripts: ["Ahoj, slyšíš mě?"] });
    t.controller.setListening(false);
    await t.utter();
    await settle();
    expect(t.fake.messages()).toEqual([]);
  });

  it("reports an agent error and works again on the next utterance", async () => {
    const t = setup({ transcripts: ["První otázka pro tebe.", "Druhá otázka pro tebe."] });
    await t.utter();
    await settle();
    t.fake.fail("backend down");
    await settle();
    expect(t.sent).toContainEqual({ type: "error", text: "backend down" });
    expect(t.controller.state).toBe("error");
    expect(t.exchanges).toEqual([]);

    await t.utter();
    await settle();
    expect(t.fake.messages()).toHaveLength(2);
    expect(t.controller.state).toBe("thinking");
  });

  it("skips a sentence that cannot be synthesized and speaks the rest", async () => {
    let n = 0;
    const t = setup({
      transcripts: ["Řekni mi tři krátké věty."],
      synthesize: async () => {
        n++;
        if (n === 1) throw new Error("tts failed");
        if (n === 2) return null;
        return { samples: new Float32Array(4), sampleRate: 44100 };
      },
    });
    await t.utter();
    await settle();
    t.fake.text("První věta je tady. Druhá věta je tady. Třetí věta je tady.");
    t.fake.done("První věta je tady. Druhá věta je tady. Třetí věta je tady.");
    await settle();
    expect(t.audio()).toHaveLength(1);
    expect(t.exchanges).toHaveLength(1);
  });

  it("does not synthesize text that has nothing to say, and returns to idle", async () => {
    const t = setup({ transcripts: ["Ukaž mi ten kód prosím."] });
    await t.utter();
    await settle();
    t.fake.text("```js\nconst a = 1;\n```");
    t.fake.done("```js\nconst a = 1;\n```");
    await settle();
    expect(t.synthesized).toEqual([]);
    expect(t.controller.state).toBe("idle");
    expect(t.exchanges).toHaveLength(1);
  });

  it("accepts an interrupt with no running turn, and a double stop", async () => {
    const t = setup();
    t.controller.onSpeechSustained(1000);
    await t.controller.stopAll();
    await t.controller.stopAll();
    expect(t.controller.state).toBe("idle");
  });

  it("logs one timing record per answered turn", async () => {
    const t = setup({ transcripts: ["Kolik je hodin?"] });
    await t.utter();
    await settle();
    t.fake.text("Je přesně deset hodin. A to je vše.");
    t.fake.done("Je přesně deset hodin. A to je vše.");
    await settle();
    const timing = t.logs.filter((l) => l.event === "turn_timing");
    expect(timing).toHaveLength(1);
    expect(Object.keys(timing[0]!.data!).sort()).toEqual(["agentFirstSentenceMs", "sttMs", "ttsFirstMs"]);
    for (const value of Object.values(timing[0]!.data!)) expect(value).toBeGreaterThan(0);
  });

  it("goes back to working when playback ends and a tool still runs", async () => {
    const t = setup({ transcripts: ["Najdi mi ten soubor."] });
    await t.utter();
    await settle();
    t.fake.text("Hned se na to podívám. ");
    await settle();
    t.controller.onPlayback("started");
    t.fake.tool("Grep");
    await settle();
    expect(t.controller.state).toBe("speaking");
    t.controller.onPlayback("idle");
    expect(t.sent[t.sent.length - 1]).toEqual({ type: "state", value: "working", detail: "Grep" });
  });

  it("starts the next turn only after the interrupt of the previous turn is complete", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const t = setup({
      transcripts: ["Vyprávěj mi dlouhý příběh.", "Stačí, děkuji."],
      wrapAgent: (agent) => ({
        runTurn: (m) => agent.runTurn(m),
        close: () => agent.close(),
        interrupt: async () => {
          await gate;
          await agent.interrupt();
        },
      }),
    });
    await t.utter();
    await settle();
    t.fake.text("Bylo nebylo jedno království. ");
    await settle();
    t.controller.onSpeechSustained(300);
    void t.utter();
    await settle();
    expect(t.fake.messages()).toHaveLength(1);
    release();
    await settle();
    expect(t.fake.messages()).toEqual(["Vyprávěj mi dlouhý příběh.", "Stačí, děkuji."]);
  });

  it("speaks the text before a tool starts, and keeps the text after the tool as a new sentence", async () => {
    const t = setup({ transcripts: ["Co je v mé složce?"] });
    await t.utter();
    await settle();
    t.fake.text("Podívám se do složky.");
    t.fake.tool("Bash");
    await settle();
    expect(t.synthesized).toEqual(["Podívám se do složky."]);
    t.fake.text("Jsou tam tři soubory.");
    t.fake.done("Podívám se do složky.Jsou tam tři soubory.");
    await settle();
    expect(t.synthesized).toEqual(["Podívám se do složky.", "Jsou tam tři soubory."]);
    expect(t.exchanges).toEqual([["Co je v mé složce?", "Podívám se do složky. Jsou tam tři soubory."]]);
  });

  it("speaks an answer that comes only in the result event", async () => {
    const t = setup({ transcripts: ["Kolik je sedm krát osm?"] });
    await t.utter();
    await settle();
    t.fake.done("Je to padesát šest.");
    await settle();
    expect(t.synthesized).toEqual(["Je to padesát šest."]);
  });

  it("does not start a turn when the avatar was stopped while the speech was transcribed", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const t = setup({ transcripts: ["Smaž všechny moje soubory."], transcribeGate: gate });
    const pending = t.utter();
    await settle();
    await t.controller.stopAll();
    release();
    await pending;
    await settle();
    expect(t.fake.messages()).toEqual([]);
    expect(t.controller.state).toBe("idle");
  });

  it("ignores filler sounds and punctuation", async () => {
    const t = setup({ transcripts: ["Hm.", "Mm-hmm.", "...", "Ehm, hmm."] });
    for (let i = 0; i < 4; i++) await t.utter();
    await settle();
    expect(t.fake.messages()).toEqual([]);
  });

  it("does not interrupt tool work for one unclear word, but does for a stop word", async () => {
    const t = setup({ transcripts: ["Najdi mi ten soubor.", "Dobře.", "Stop."] });
    await t.utter();
    await settle();
    t.fake.tool("Grep");
    await settle();
    await t.utter();
    await settle();
    expect(t.fake.interrupts()).toBe(0);
    await t.utter();
    await settle();
    expect(t.fake.interrupts()).toBe(1);
    expect(t.fake.messages()[1]).toBe("Stop.");
  });

  it("keeps barge-in active when playback restarts after an idle report", async () => {
    const t = setup({ transcripts: ["Řekni mi dvě věty prosím."] });
    await t.utter();
    await settle();
    t.fake.text("První věta je tady. Druhá věta je tady.");
    t.fake.done("První věta je tady. Druhá věta je tady.");
    await settle();
    t.controller.onPlayback("idle");
    t.controller.onPlayback("started");
    t.controller.onSpeechSustained(300);
    expect(t.sent.some((m) => m.type === "stop")).toBe(true);
  });

  describe("typed text", () => {
    it("starts a turn from typed text, also when the microphone is off", async () => {
      const t = setup();
      t.controller.setListening(false);
      await t.controller.onText("  Otevři https://example.com/a?b=1  ");
      await settle();
      expect(t.fake.messages()).toEqual(["Otevři https://example.com/a?b=1"]);
      expect(t.sent).toContainEqual({ type: "message", role: "user", text: "Otevři https://example.com/a?b=1", final: true, id: "u1" });
      t.fake.text("Stránka je otevřená.");
      t.fake.done("Stránka je otevřená.");
      await settle();
      expect(t.synthesized).toEqual(["Stránka je otevřená."]);
      expect(t.exchanges).toEqual([["Otevři https://example.com/a?b=1", "Stránka je otevřená."]]);
    });

    it("ignores empty typed text", async () => {
      const t = setup();
      await t.controller.onText("   ");
      await settle();
      expect(t.fake.messages()).toEqual([]);
    });

    it("accepts typed text that is only a short word or a URL", async () => {
      const t = setup();
      await t.controller.onText("https://example.com");
      await settle();
      expect(t.fake.messages()).toEqual(["https://example.com"]);
    });

    it("joins typed text with speech that came just before it", async () => {
      const t = setup({ transcripts: ["Podívej se na tuhle adresu."] });
      await t.utter();
      await settle();
      await t.controller.onText("https://example.com/clanek");
      await settle();
      expect(t.fake.interrupts()).toBe(1);
      expect(t.fake.messages()[1]).toBe("Podívej se na tuhle adresu. https://example.com/clanek");
    });

    it("stops the spoken answer and tool work, and is sent alone", async () => {
      const t = setup({ transcripts: ["Vyprávěj mi dlouhý příběh."] });
      await t.utter();
      await settle();
      t.fake.text("Bylo nebylo jedno království. ");
      await settle();
      t.controller.onPlayback("started");
      await t.controller.onText("ok");
      await settle();
      expect(t.sent.some((m) => m.type === "stop")).toBe(true);
      expect(t.fake.messages()[1]).toBe("ok");
    });

    it("does not start a turn when the avatar was stopped before the text was handled", async () => {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      const t = setup({ transcripts: ["První věta pro tebe."], transcribeGate: gate });
      const spoken = t.utter();
      const typed = t.controller.onText("Smaž všechno.");
      await settle();
      await t.controller.stopAll();
      release();
      await spoken;
      await typed;
      await settle();
      expect(t.fake.messages()).toEqual([]);
    });
  });
});
