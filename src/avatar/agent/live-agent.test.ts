import { describe, it, expect } from "vitest";
import { createBackendLiveAgent } from "./live-agent.js";
import type { AgentBackend, StreamEvent } from "../../backends/interface.js";

function backendWith(run: (message: string, sessionKey: string) => AsyncGenerator<StreamEvent>): AgentBackend {
  return { name: "fake", runTurn: run, runTurnSync: async () => ({ response: "", messages: [], partial: false }), clearSession() {} };
}

describe("createBackendLiveAgent", () => {
  it("forwards the events of the backend turn with the session key", async () => {
    const seen: string[] = [];
    const agent = createBackendLiveAgent(
      backendWith(async function* (message, sessionKey) {
        seen.push(`${sessionKey}:${message}`);
        yield { type: "text_delta", text: "Hello." };
        yield { type: "result", response: "Hello.", messages: [], partial: false };
      }),
      "avatar--default",
    );
    const events: StreamEvent[] = [];
    for await (const e of agent.runTurn("hi")) events.push(e);
    expect(seen).toEqual(["avatar--default:hi"]);
    expect(events.map((e) => e.type)).toEqual(["text_delta", "result"]);
  });

  it("ends a turn that does not give events at once when it is interrupted", async () => {
    const never = new Promise<void>(() => {});
    const agent = createBackendLiveAgent(
      backendWith(async function* () {
        yield { type: "tool_start", toolName: "Bash" };
        await never;
      }),
      "avatar--default",
    );
    const events: StreamEvent[] = [];
    for await (const e of agent.runTurn("long task")) {
      events.push(e);
      if (e.type === "tool_start") void agent.interrupt();
    }
    expect(events[events.length - 1]).toEqual({ type: "result", response: "", messages: [], partial: true });
  });

  it("accepts an interrupt with no running turn", async () => {
    const agent = createBackendLiveAgent(backendWith(async function* () {}), "k");
    await agent.interrupt();
    await agent.close();
  });

  it("starts the next turn only after the interrupted backend turn has stopped", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const order: string[] = [];
    const agent = createBackendLiveAgent(
      backendWith(async function* (message) {
        order.push(`start ${message}`);
        if (message === "one") {
          yield { type: "tool_start", toolName: "Bash" };
          await gate;
          order.push("end one");
        }
        yield { type: "result", response: message, messages: [], partial: false };
      }),
      "k",
    );
    for await (const e of agent.runTurn("one")) if (e.type === "tool_start") void agent.interrupt();
    const second = (async () => {
      for await (const _ of agent.runTurn("two")) void _;
    })();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(order).toEqual(["start one"]);
    release();
    await second;
    expect(order).toEqual(["start one", "end one", "start two"]);
  });

  it("does not close the backend: the session that created the backend closes it", async () => {
    let closes = 0;
    const backend = { ...backendWith(async function* () {}), close: async () => void closes++ };
    const agent = createBackendLiveAgent(backend, "k");
    await agent.close();
    expect(closes).toBe(0);
  });
});
