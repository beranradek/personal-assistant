import { describe, it, expect } from "vitest";
import { createTerminalSessionFromConfig, TERMINAL_SESSION_KEY } from "./session.js";
import { DEFAULTS } from "../core/config.js";
import type { AgentBackend } from "../backends/interface.js";

function deps(counter?: { rearms: number }) {
  const backend = { name: "fake", clearSession() {} } as unknown as AgentBackend;
  const agentOptions = { marker: "agent-options" };
  return {
    backend,
    agentOptions,
    deps: {
      initializeStartupMemoryServices: (async () => ({
        embedder: { close: async () => {} },
        store: { close() {} },
        indexer: { syncFiles: async () => ({}), abort() {} },
        memoryServer: {},
        episodeStore: null,
        redact: (text: string) => text.replace("secret", "***"),
        fallbackTriggered: false,
        episodicSurfaceExposed: true,
      })) as never,
      collectMemoryFiles: (async () => []) as never,
      createMemoryWatcher: (() => ({ close() {} })) as never,
      readMemoryFiles: (async () => "") as never,
      createCronToolManager: (() => ({ handleAction: async () => ({}), rearmTimer: async () => void (counter && counter.rearms++), stop() {} })) as never,
      createAssistantServer: (() => ({})) as never,
      buildAgentOptions: (() => agentOptions) as never,
      createBackend: (async () => backend) as never,
    },
  };
}

const config = {
  ...DEFAULTS,
  memory: { ...DEFAULTS.memory, sync: { ...DEFAULTS.memory.sync, watch: false, intervalMinutes: 0 } },
};

describe("createTerminalSessionFromConfig", () => {
  it("uses the terminal session key by default", async () => {
    const d = deps();
    const session = await createTerminalSessionFromConfig({ config, configDir: "/x", deps: d.deps });
    expect(session.sessionKey).toBe(TERMINAL_SESSION_KEY);
    await session.cleanup();
  });

  it("uses the given session key and gives out the agent options and the redactor", async () => {
    const d = deps();
    const session = await createTerminalSessionFromConfig({ config, configDir: "/x", deps: d.deps, sessionKey: "avatar--default" });
    expect(session.sessionKey).toBe("avatar--default");
    expect(session.agentOptions).toBe(d.agentOptions);
    expect(session.redact?.("a secret")).toBe("a ***");
    await session.cleanup();
  });

  it("arms the cron timer by default, and turns the timer off when the caller asks for it", async () => {
    const counter = { rearms: 0 };
    const seen: Array<boolean | undefined> = [];
    const withSpy = () => {
      const d = deps(counter).deps;
      const inner = d.createCronToolManager as unknown as (o: { disableTimer?: boolean }) => unknown;
      return { ...d, createCronToolManager: ((o: { disableTimer?: boolean }) => (seen.push(o.disableTimer), inner(o))) as never };
    };
    const a = await createTerminalSessionFromConfig({ config, configDir: "/x", deps: withSpy() });
    expect(counter.rearms).toBe(1);
    const b = await createTerminalSessionFromConfig({ config, configDir: "/x", deps: withSpy(), armCronTimer: false });
    expect(counter.rearms).toBe(1);
    expect(seen).toEqual([false, true]);
    await a.cleanup();
    await b.cleanup();
  });
});
