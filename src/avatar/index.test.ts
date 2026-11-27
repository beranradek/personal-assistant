import { describe, it, expect } from "vitest";
import { parseAvatarArgs, createEchoAgent, resampleTo16k } from "./index.js";

describe("parseAvatarArgs", () => {
  it("gives the defaults for no flags", () => {
    expect(parseAvatarArgs(["avatar"])).toEqual({
      testWav: null, testText: null, fakeAgent: false, exitAfterSeconds: null, yes: false,
    });
  });

  it("reads the test flags", () => {
    expect(parseAvatarArgs(["avatar", "--test-wav", "/tmp/q.wav", "--fake-agent", "--exit-after", "40", "--yes"])).toEqual({
      testWav: "/tmp/q.wav", testText: null, fakeAgent: true, exitAfterSeconds: 40, yes: true,
    });
    expect(parseAvatarArgs(["avatar", "--test-text", "Ahoj https://a.b"]).testText).toBe("Ahoj https://a.b");
    expect(() => parseAvatarArgs(["avatar", "--test-text"])).toThrow(/--test-text/);
  });

  it("rejects a flag without its value and an invalid number", () => {
    expect(() => parseAvatarArgs(["avatar", "--test-wav"])).toThrow(/--test-wav/);
    expect(() => parseAvatarArgs(["avatar", "--exit-after", "soon"])).toThrow(/--exit-after/);
  });

  it("rejects an unknown flag", () => {
    expect(() => parseAvatarArgs(["avatar", "--nope"])).toThrow(/--nope/);
  });
});

describe("createEchoAgent", () => {
  it("answers with the text of the user and can be interrupted when idle", async () => {
    const agent = createEchoAgent();
    const events = [];
    for await (const e of agent.runTurn("Ahoj")) events.push(e);
    expect(events[events.length - 1]).toMatchObject({ type: "result", partial: false });
    expect((events[events.length - 1] as { response: string }).response).toContain("Ahoj");
    await agent.interrupt();
    await agent.close();
  });
});

describe("resampleTo16k", () => {
  it("keeps 16 kHz audio and shortens 48 kHz audio to one third", () => {
    const same = new Float32Array([1, 2, 3]);
    expect(resampleTo16k(same, 16000)).toBe(same);
    expect(resampleTo16k(new Float32Array(48000), 48000)).toHaveLength(16000);
  });
});
