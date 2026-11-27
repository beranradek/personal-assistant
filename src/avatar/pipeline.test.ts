import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";
import { createSherpaEngine } from "./speech/sherpa.js";
import { MODELS } from "./speech/models.js";
import { resampleTo16k } from "./index.js";

/**
 * Real speech pipeline with the installed models: text -> speech -> voice detection -> text.
 * Opt-in (about 15 s, needs `pa avatar` to be set up): PA_AVATAR_PIPELINE_TEST=1 npx vitest run src/avatar/pipeline.test.ts
 */
const dataDir = process.env["PA_AVATAR_DATA_DIR"] ?? path.join(os.homedir(), ".personal-assistant", "data");
const modelsDir = path.join(dataDir, "models");
const runtimeDir = path.join(dataDir, "avatar", "runtime");
const installed =
  MODELS.every((m) => fs.existsSync(path.join(modelsDir, m.target))) &&
  fs.existsSync(path.join(runtimeDir, "node_modules", "sherpa-onnx-node"));
const enabled = process.env["PA_AVATAR_PIPELINE_TEST"] === "1" && installed;

describe.skipIf(!enabled)("avatar speech pipeline (real models)", () => {
  it("recognizes a Czech sentence that it synthesized", async () => {
    const sherpa = createRequire(path.join(runtimeDir, "package.json"))("sherpa-onnx-node");
    const dirs = { stt: path.join(modelsDir, MODELS[0]!.target), tts: path.join(modelsDir, MODELS[1]!.target), vad: path.join(modelsDir, MODELS[2]!.target) };
    const engine = createSherpaEngine(sherpa, dirs, { voice: 0, speed: 1, threads: 4, endOfSpeechSilenceMs: 700 });
    await engine.load();

    const spoken = await engine.synthesize("Dobrý den, zítra máte poradu v devět hodin.", "cs");
    const audio = resampleTo16k(spoken.samples, spoken.sampleRate);
    const padded = new Float32Array(audio.length + 32000);
    padded.set(audio, 8000);

    const types: string[] = [];
    let utterance: Float32Array | null = null;
    for (let i = 0; i + 512 <= padded.length; i += 512) {
      for (const event of engine.acceptAudio(padded.subarray(i, i + 512))) {
        if (event.type !== "speech_sustained") types.push(event.type);
        if (event.type === "utterance") utterance = event.samples;
      }
    }
    expect(types).toEqual(["speech_start", "utterance"]);
    const text = (await engine.transcribe(utterance!)).toLowerCase();
    expect(text).toContain("dobrý den");
    expect(text).toContain("poradu");
    engine.unload();
    expect(engine.loaded).toBe(false);
  }, 120_000);
});
