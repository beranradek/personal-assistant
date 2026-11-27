import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ensureRuntime, AvatarSetupError, RUNTIME_PACKAGES } from "./runtime.js";

describe("ensureRuntime", () => {
  let dir: string;
  let ran: Array<{ command: string; args: string[]; cwd: string }>;
  let asked: number;

  const install = (name: string) => {
    fs.mkdirSync(path.join(dir, "node_modules", name), { recursive: true });
    fs.writeFileSync(path.join(dir, "node_modules", name, "package.json"), "{}");
  };
  const deps = (answer: boolean) => ({
    confirm: async () => {
      asked++;
      return answer;
    },
    run: async (command: string, args: string[], cwd: string) => {
      ran.push({ command, args, cwd });
      install("electron");
      install("sherpa-onnx-node");
    },
    log: () => {},
  });

  beforeEach(() => {
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "avatar-runtime-")), "runtime");
    ran = [];
    asked = 0;
  });
  afterEach(() => {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  });

  it("does not ask or install when the two packages are present", async () => {
    install("electron");
    install("sherpa-onnx-node");
    await ensureRuntime(dir, deps(true));
    expect(asked).toBe(0);
    expect(ran).toEqual([]);
  });

  it("fails with AvatarSetupError when the user does not confirm", async () => {
    await expect(ensureRuntime(dir, deps(false))).rejects.toBeInstanceOf(AvatarSetupError);
    expect(ran).toEqual([]);
  });

  it("installs the pinned versions into the runtime directory after confirmation", async () => {
    install("electron");
    await ensureRuntime(dir, deps(true));
    expect(asked).toBe(1);
    expect(ran).toEqual([
      {
        command: "npm",
        args: ["install", "--no-audit", "--no-fund", `electron@${RUNTIME_PACKAGES.electron}`, `sherpa-onnx-node@${RUNTIME_PACKAGES["sherpa-onnx-node"]}`],
        cwd: dir,
      },
    ]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).private).toBe(true);
  });

  it("fails with AvatarSetupError when a package is still missing after the install", async () => {
    const d = deps(true);
    await expect(ensureRuntime(dir, { ...d, run: async () => {} })).rejects.toThrow(/electron/);
  });

  it("pins exact versions", () => {
    expect(RUNTIME_PACKAGES).toEqual({ electron: "45.5.0", "sherpa-onnx-node": "2.0.3" });
  });
});
