import { describe, it, expect } from "vitest";
import { toWire, fromWire, type HostToShell, type ShellToHost } from "./protocol.js";

describe("avatar wire format", () => {
  it("sends audio samples as base64 and gives the same samples back", () => {
    const samples = new Float32Array([0, 0.5, -0.25, 1]);
    const msg: HostToShell = { type: "audio", id: "a1", samples, sampleRate: 44100 };
    const wire = toWire(msg);
    expect(typeof (wire as { samples: unknown }).samples).toBe("string");
    expect(JSON.parse(JSON.stringify(wire))).toEqual(wire);
    const back = fromWire<HostToShell>(JSON.parse(JSON.stringify(wire)));
    expect(back).toEqual(msg);
  });

  it("decodes microphone frames from the shell", () => {
    const samples = new Float32Array(512).map((_, i) => Math.sin(i));
    const back = fromWire<ShellToHost>(JSON.parse(JSON.stringify(toWire({ type: "pcm", samples }))));
    expect(back.type === "pcm" && Array.from(back.samples)).toEqual(Array.from(samples));
  });

  it("leaves messages without samples unchanged", () => {
    const msg: HostToShell = { type: "state", value: "working", detail: "Bash" };
    expect(toWire(msg)).toEqual(msg);
    expect(fromWire<HostToShell>({ type: "state", value: "working", detail: "Bash" })).toEqual(msg);
  });

  it("gives empty samples for broken sample data", () => {
    const back = fromWire<ShellToHost>({ type: "pcm", samples: 42 });
    expect(back.type === "pcm" && back.samples.length).toBe(0);
  });
});
