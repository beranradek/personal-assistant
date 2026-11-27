import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { ensureModels, MODELS, type ModelSpec } from "./models.js";

const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

describe("ensureModels", () => {
  let dir: string;
  const archiveData = Buffer.from("archive-bytes-0123456789");
  const fileData = Buffer.from("vad-bytes");
  const specs: ModelSpec[] = [
    { id: "stt", url: "https://example.test/stt-model.tar.bz2", sha256: sha(archiveData), bytes: archiveData.length, archive: true, target: "stt-model" },
    { id: "tts", url: "https://example.test/tts-model.tar.bz2", sha256: sha(archiveData), bytes: archiveData.length, archive: true, target: "tts-model" },
    { id: "vad", url: "https://example.test/vad.onnx", sha256: sha(fileData), bytes: fileData.length, archive: false, target: "vad.onnx" },
  ];
  let requests: Array<{ url: string; range: string | null }>;

  const bodyFor = (url: string) => (url.endsWith(".onnx") ? fileData : archiveData);
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const range = new Headers(init?.headers).get("range");
    requests.push({ url, range });
    const full = bodyFor(url);
    if (range) {
      const from = Number(/bytes=(\d+)-/.exec(range)![1]);
      return new Response(full.subarray(from), { status: 206 });
    }
    return new Response(full, { status: 200 });
  }) as typeof fetch;
  /** Fake tar: creates the top-level directory of the archive with one file. */
  const fakeExtract = async (archive: string, destDir: string) => {
    const name = path.basename(archive).replace(/\.tar\.bz2(\.part)?$/, "");
    fs.mkdirSync(path.join(destDir, name), { recursive: true });
    fs.writeFileSync(path.join(destDir, name, "model.onnx"), fs.readFileSync(archive));
  };
  const run = (extra?: { fetch?: typeof fetch }) =>
    ensureModels(dir, { fetch: extra?.fetch ?? fakeFetch, extract: fakeExtract, models: specs });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "avatar-models-"));
    requests = [];
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("downloads, verifies and unpacks all models", async () => {
    const dirs = await run();
    expect(dirs).toEqual({
      stt: path.join(dir, "stt-model"),
      tts: path.join(dir, "tts-model"),
      vad: path.join(dir, "vad.onnx"),
    });
    expect(fs.readFileSync(path.join(dir, "stt-model", "model.onnx"))).toEqual(archiveData);
    expect(fs.readFileSync(dirs.vad)).toEqual(fileData);
    expect(fs.readdirSync(dir).sort()).toEqual(["stt-model", "tts-model", "vad.onnx"]);
  });

  it("does not download a model that is already there", async () => {
    await run();
    requests = [];
    await run();
    expect(requests).toEqual([]);
  });

  it("resumes a partial download with a Range request", async () => {
    fs.writeFileSync(path.join(dir, "vad.onnx.part"), fileData.subarray(0, 4));
    await run();
    expect(requests.find((r) => r.url.endsWith("vad.onnx"))!.range).toBe("bytes=4-");
    expect(fs.readFileSync(path.join(dir, "vad.onnx"))).toEqual(fileData);
  });

  it("starts again when the server ignores the Range request", async () => {
    fs.writeFileSync(path.join(dir, "vad.onnx.part"), Buffer.from("XXXX"));
    const noRange = (async (input: string | URL | Request) => new Response(bodyFor(String(input)), { status: 200 })) as typeof fetch;
    await run({ fetch: noRange });
    expect(fs.readFileSync(path.join(dir, "vad.onnx"))).toEqual(fileData);
  });

  it("removes the file and fails with the model name on a checksum mismatch", async () => {
    const bad = (async () => new Response(Buffer.from("corrupted"), { status: 200 })) as typeof fetch;
    await expect(run({ fetch: bad })).rejects.toThrow(/checksum.*stt/i);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("fails with the HTTP status when the download is refused", async () => {
    const refused = (async () => new Response("no", { status: 503 })) as typeof fetch;
    await expect(run({ fetch: refused })).rejects.toThrow(/503/);
  });

  it("replaces a leftover unpack directory", async () => {
    fs.mkdirSync(path.join(dir, "stt-model.tmp", "junk"), { recursive: true });
    await run();
    expect(fs.existsSync(path.join(dir, "stt-model.tmp"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "stt-model", "model.onnx"))).toBe(true);
  });

  it("reports progress", async () => {
    const seen: string[] = [];
    await ensureModels(dir, { fetch: fakeFetch, extract: fakeExtract, models: specs, onProgress: (p) => seen.push(`${p.id}:${p.receivedBytes}/${p.totalBytes}`) });
    expect(seen).toContain(`vad:${fileData.length}/${fileData.length}`);
  });

  it("pins the real models with URL, checksum and size", () => {
    expect(MODELS.map((m) => m.id)).toEqual(["stt", "tts", "vad"]);
    for (const m of MODELS) {
      expect(m.url).toMatch(/^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\/download\//);
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(m.bytes).toBeGreaterThan(100_000);
    }
  });
});
