/**
 * Speech models of the avatar: pinned downloads with resume, SHA-256 check and safe unpack.
 */

import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";

export interface ModelSpec {
  id: "stt" | "tts" | "vad";
  url: string;
  sha256: string;
  bytes: number;
  /** true: a .tar.bz2 archive with one top-level directory named `target`. false: one file named `target`. */
  archive: boolean;
  target: string;
}

const RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download";

export const MODELS: ModelSpec[] = [
  {
    id: "stt",
    url: `${RELEASES}/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2`,
    sha256: "1495e91b59d7fc53ddca91f3431758ec99f8fa253fdb0e1e851be0f72b14b0f9",
    bytes: 487_211_443,
    archive: true,
    target: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8",
  },
  {
    id: "tts",
    url: `${RELEASES}/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2`,
    sha256: "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427",
    bytes: 128_774_318,
    archive: true,
    target: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11",
  },
  {
    id: "vad",
    url: `${RELEASES}/asr-models/silero_vad.onnx`,
    sha256: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
    bytes: 643_854,
    archive: false,
    target: "silero_vad.onnx",
  },
];

export interface ModelDirs {
  stt: string;
  tts: string;
  vad: string;
}

export interface ModelProgress {
  id: ModelSpec["id"];
  receivedBytes: number;
  totalBytes: number;
}

export interface EnsureModelsDeps {
  fetch?: typeof fetch;
  /** Unpack `archive` into the existing directory `destDir`. */
  extract?: (archive: string, destDir: string) => Promise<void>;
  onProgress?: (progress: ModelProgress) => void;
  models?: ModelSpec[];
}

function extractWithTar(archive: string, destDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("tar", ["xjf", archive, "-C", destDir], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`tar failed (${code}): ${stderr.trim()}`))));
  });
}

async function fileSize(file: string): Promise<number> {
  try {
    return (await fsp.stat(file)).size;
  } catch {
    return 0;
  }
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function download(spec: ModelSpec, part: string, deps: EnsureModelsDeps): Promise<void> {
  const fetchImpl = deps.fetch ?? fetch;
  const have = await fileSize(part);
  const res = await fetchImpl(spec.url, have > 0 ? { headers: { Range: `bytes=${have}-` } } : {});
  // 416: the part file is already complete.
  if (res.status === 416) return;
  if (!res.ok || !res.body) throw new Error(`Download of model ${spec.id} failed: HTTP ${res.status}`);
  const resumed = res.status === 206;
  let received = resumed ? have : 0;
  const out = fs.createWriteStream(part, { flags: resumed ? "a" : "w" });
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      if (!out.write(chunk)) await new Promise<void>((resolve) => out.once("drain", resolve));
      received += chunk.length;
      deps.onProgress?.({ id: spec.id, receivedBytes: received, totalBytes: spec.bytes });
    }
  } finally {
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
  }
}

async function ensureModel(modelsDir: string, spec: ModelSpec, deps: EnsureModelsDeps): Promise<string> {
  const finalPath = path.join(modelsDir, spec.target);
  if (fs.existsSync(finalPath)) return finalPath;

  const part = path.join(modelsDir, `${path.basename(spec.url)}.part`);
  await download(spec, part, deps);
  const actual = await sha256Of(part);
  if (actual !== spec.sha256) {
    await fsp.rm(part, { force: true });
    throw new Error(`Checksum mismatch for model ${spec.id} (${path.basename(spec.url)}). Start again to download it again.`);
  }

  if (!spec.archive) {
    await fsp.rename(part, finalPath);
    return finalPath;
  }
  const tmp = `${finalPath}.tmp`;
  await fsp.rm(tmp, { recursive: true, force: true });
  await fsp.mkdir(tmp, { recursive: true });
  await (deps.extract ?? extractWithTar)(part, tmp);
  const unpacked = path.join(tmp, spec.target);
  if (!fs.existsSync(unpacked)) throw new Error(`Archive of model ${spec.id} does not contain ${spec.target}`);
  await fsp.rename(unpacked, finalPath);
  await fsp.rm(tmp, { recursive: true, force: true });
  await fsp.rm(part, { force: true });
  return finalPath;
}

/** Make sure that all speech models are in `modelsDir`. Downloads what is missing. */
export async function ensureModels(modelsDir: string, deps: EnsureModelsDeps = {}): Promise<ModelDirs> {
  await fsp.mkdir(modelsDir, { recursive: true });
  const dirs: Partial<ModelDirs> = {};
  for (const spec of deps.models ?? MODELS) {
    dirs[spec.id] = await ensureModel(modelsDir, spec, deps);
  }
  return dirs as ModelDirs;
}

/** True when no download is necessary. */
export function modelsPresent(modelsDir: string, models: ModelSpec[] = MODELS): boolean {
  return models.every((spec) => fs.existsSync(path.join(modelsDir, spec.target)));
}
