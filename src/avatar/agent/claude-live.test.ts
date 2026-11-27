import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createClaudeLiveAgent, VOICE_STYLE_PROMPT } from "./claude-live.js";
import { DEFAULTS } from "../../core/config.js";
import type { AgentOptions, StreamEvent } from "../../core/agent-runner.js";
import type { Config } from "../../core/types.js";

type Msg = Record<string, unknown>;
const delta = (text: string): Msg => ({
  type: "stream_event", session_id: "sdk-1", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
});
const assistant = (text: string): Msg => ({ type: "assistant", session_id: "sdk-1", message: { content: [{ type: "text", text }] } });
const result = (): Msg => ({ type: "result", subtype: "success", session_id: "sdk-1" });

/** Fake SDK query: answers each user message of the input stream with the scripted messages. */
function fakeSdk(script: (userText: string, ctx: { interrupted: Promise<void> }) => AsyncGenerator<Msg>) {
  const queries: Array<{ options: Record<string, unknown>; interrupts: number; closed: boolean }> = [];
  const queryFn = ((params: { prompt: AsyncIterable<Msg>; options: Record<string, unknown> }) => {
    const record = { options: params.options, interrupts: 0, closed: false };
    queries.push(record);
    let onInterrupt: () => void = () => {};
    const gen = (async function* () {
      for await (const user of params.prompt) {
        const interrupted = new Promise<void>((resolve) => (onInterrupt = resolve));
        const text = (user as { message: { content: string } }).message.content;
        yield* script(text, { interrupted });
      }
    })();
    return Object.assign(gen, {
      interrupt: async () => {
        record.interrupts++;
        onInterrupt();
      },
      close: () => {
        record.closed = true;
        void gen.return(undefined);
      },
    });
  }) as never;
  return { queryFn, queries };
}

async function collect(gen: AsyncGenerator<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

describe("createClaudeLiveAgent", () => {
  let dir: string;
  let config: Config;
  const agentOptions = {
    systemPrompt: { type: "preset", preset: "claude_code", append: "MEMORY" },
    cwd: "/w", tools: { type: "preset", preset: "claude_code" }, allowedTools: ["Read"],
    sandbox: { enabled: true, autoAllowBashIfSandboxed: true }, hooks: {}, mcpServers: {}, settingSources: [], model: "base-model",
    maxTurns: 5,
  } as unknown as AgentOptions;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-live-"));
    config = { ...DEFAULTS, security: { ...DEFAULTS.security, workspace: path.join(dir, "ws"), dataDir: path.join(dir, "data") } };
    fs.mkdirSync(config.security.workspace, { recursive: true });
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const make = (sdk: ReturnType<typeof fakeSdk>, model: string | null = null) =>
    createClaudeLiveAgent({
      agentOptions, config, sessionKey: "avatar--default", appendSystemPrompt: VOICE_STYLE_PROMPT, model, queryFn: sdk.queryFn,
    });

  it("runs two turns in one SDK query and maps the text stream", async () => {
    const sdk = fakeSdk(async function* (text) {
      yield delta(`echo ${text}`);
      yield assistant(`echo ${text}`);
      yield result();
    });
    const agent = make(sdk);
    const first = await collect(agent.runTurn("one"));
    const second = await collect(agent.runTurn("two"));
    expect(sdk.queries).toHaveLength(1);
    expect(first[0]).toEqual({ type: "text_delta", text: "echo one" });
    expect(first[first.length - 1]).toMatchObject({ type: "result", response: "echo one", partial: false });
    expect(second[second.length - 1]).toMatchObject({ type: "result", response: "echo two", partial: false });
    await agent.close();
    expect(sdk.queries[0]!.closed).toBe(true);
  });

  it("starts the query with partial messages, the voice style, and the model override", async () => {
    const sdk = fakeSdk(async function* () {
      yield result();
    });
    const agent = make(sdk, "fast-model");
    await collect(agent.runTurn("hi"));
    const options = sdk.queries[0]!.options as { includePartialMessages: boolean; model: string; systemPrompt: { append: string }; cwd: string };
    expect(options.includePartialMessages).toBe(true);
    expect(options.model).toBe("fast-model");
    expect(options.systemPrompt.append).toContain("MEMORY");
    expect(options.systemPrompt.append).toContain(VOICE_STYLE_PROMPT);
    expect(options.cwd).toBe("/w");
    await agent.close();
  });

  it("keeps the model of the assistant when there is no override", async () => {
    const sdk = fakeSdk(async function* () {
      yield result();
    });
    const agent = make(sdk);
    await collect(agent.runTurn("hi"));
    expect((sdk.queries[0]!.options as { model: string }).model).toBe("base-model");
    await agent.close();
  });

  it("interrupts the running turn and ends it as partial", async () => {
    const sdk = fakeSdk(async function* (_text, ctx) {
      yield delta("Long answer starts");
      await ctx.interrupted;
      yield result();
    });
    const agent = make(sdk);
    const events: StreamEvent[] = [];
    const turn = (async () => {
      for await (const e of agent.runTurn("tell me a story")) {
        events.push(e);
        if (e.type === "text_delta") await agent.interrupt();
      }
    })();
    await turn;
    expect(sdk.queries[0]!.interrupts).toBe(1);
    expect(events[events.length - 1]).toMatchObject({ type: "result", response: "Long answer starts", partial: true });
    await agent.close();
  });

  it("does nothing on interrupt when no turn runs", async () => {
    const sdk = fakeSdk(async function* () {
      yield result();
    });
    const agent = make(sdk);
    await agent.interrupt();
    await collect(agent.runTurn("hi"));
    await agent.interrupt();
    expect(sdk.queries[0]!.interrupts).toBe(0);
    await agent.close();
  });

  it("reports an SDK failure and starts a new query with resume on the next turn", async () => {
    let fail = true;
    const sdk = fakeSdk(async function* (text) {
      if (fail) {
        fail = false;
        yield { type: "system", subtype: "init", session_id: "sdk-1" };
        throw new Error("process died");
      }
      yield delta(`ok ${text}`);
      yield result();
    });
    const agent = make(sdk);
    const first = await collect(agent.runTurn("one"));
    expect(first).toEqual([{ type: "error", error: "process died" }]);
    const second = await collect(agent.runTurn("two"));
    expect(second[second.length - 1]).toMatchObject({ type: "result", response: "ok two" });
    expect(sdk.queries).toHaveLength(2);
    expect(sdk.queries[1]!.options.resume).toBe("sdk-1");
    await agent.close();
  });

  it("saves each finished turn to the session transcript", async () => {
    const sdk = fakeSdk(async function* (text) {
      yield delta(`echo ${text}`);
      yield result();
    });
    const agent = make(sdk);
    await collect(agent.runTurn("remember this"));
    await agent.close();
    const sessions = path.join(config.security.dataDir, "sessions");
    const files = fs.readdirSync(sessions);
    const content = fs.readFileSync(path.join(sessions, files[0]!), "utf8");
    expect(content).toContain("remember this");
    expect(content).toContain("echo remember this");
  });

  it("starts the SDK query before the first turn when it is prepared", async () => {
    const sdk = fakeSdk(async function* (text) {
      yield delta(`echo ${text}`);
      yield result();
    });
    const agent = make(sdk);
    agent.prepare?.();
    expect(sdk.queries).toHaveLength(1);
    await collect(agent.runTurn("one"));
    expect(sdk.queries).toHaveLength(1);
    await agent.close();
  });

  it("ends an interrupted turn when the SDK gives no result in the grace time", async () => {
    const never = new Promise<void>(() => {});
    const sdk = fakeSdk(async function* () {
      yield { type: "system", subtype: "init", session_id: "sdk-1" };
      yield delta("Stuck answer");
      await never;
    });
    const agent = createClaudeLiveAgent({
      agentOptions, config, sessionKey: "avatar--default", appendSystemPrompt: "", model: null, queryFn: sdk.queryFn, interruptGraceMs: 20,
    });
    const events: StreamEvent[] = [];
    for await (const e of agent.runTurn("hello")) {
      events.push(e);
      if (e.type === "text_delta") void agent.interrupt();
    }
    expect(events[events.length - 1]).toMatchObject({ type: "result", response: "Stuck answer", partial: true });
    await agent.close();
  });

  it("does not drop a session that is still starting when a turn is interrupted", async () => {
    let release: () => void = () => {};
    const started = new Promise<void>((resolve) => (release = resolve));
    const sdk = fakeSdk(async function* (text) {
      await started;
      yield { type: "system", subtype: "init", session_id: "sdk-1" };
      if (text === "first") {
        yield result();
        return;
      }
      yield delta(`echo ${text}`);
      yield result();
    });
    const agent = createClaudeLiveAgent({
      agentOptions, config, sessionKey: "avatar--default", appendSystemPrompt: "", model: null, queryFn: sdk.queryFn, interruptGraceMs: 20,
    });
    const first = collect(agent.runTurn("first"));
    await agent.interrupt();
    await new Promise((resolve) => setTimeout(resolve, 60));
    release();
    expect((await first)[0]).toMatchObject({ type: "result", partial: true });
    const second = await collect(agent.runTurn("second"));
    expect(second[second.length - 1]).toMatchObject({ type: "result", response: "echo second" });
    expect(sdk.queries).toHaveLength(1);
    await agent.close();
  });

  it("gives an error and does not start a query after it is closed", async () => {
    const sdk = fakeSdk(async function* () {
      yield result();
    });
    const agent = make(sdk);
    await agent.close();
    expect(await collect(agent.runTurn("hello"))).toEqual([{ type: "error", error: "The agent session is closed." }]);
    expect(sdk.queries).toHaveLength(0);
  });

  it("drops a session that does not complete its start in the start limit after an interrupt", async () => {
    const never = new Promise<void>(() => {});
    const sdk = fakeSdk(async function* () {
      await never;
      yield result();
    });
    const agent = createClaudeLiveAgent({
      agentOptions, config, sessionKey: "avatar--default", appendSystemPrompt: "", model: null, queryFn: sdk.queryFn,
      interruptGraceMs: 10, startLimitMs: 40,
    });
    const first = collect(agent.runTurn("first"));
    await agent.interrupt();
    expect((await first)[0]).toMatchObject({ type: "result", partial: true });
    await agent.close();
  });
});
