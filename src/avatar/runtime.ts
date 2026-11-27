/**
 * On-demand runtime of the avatar: Electron and the speech library.
 * They are large and only `pa avatar` needs them, so they are not dependencies of the project.
 * They are installed into `<dataDir>/avatar/runtime` on first use.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";

export const RUNTIME_PACKAGES = { electron: "45.5.0", "sherpa-onnx-node": "2.0.3" } as const;

export class AvatarSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AvatarSetupError";
  }
}

export interface RuntimeDeps {
  confirm(question: string): Promise<boolean>;
  run(command: string, args: string[], cwd: string): Promise<void>;
  log(message: string): void;
}

export interface AvatarRuntime {
  /** Path of the Electron binary. */
  resolveElectron(): string;
  /** The `sherpa-onnx-node` module. */
  loadSherpa(): unknown;
}

function missingPackages(runtimeDir: string): string[] {
  return Object.keys(RUNTIME_PACKAGES).filter(
    (name) => !fs.existsSync(path.join(runtimeDir, "node_modules", name, "package.json")),
  );
}

export async function ensureRuntime(runtimeDir: string, deps: RuntimeDeps): Promise<AvatarRuntime> {
  if (missingPackages(runtimeDir).length > 0) {
    const ok = await deps.confirm(
      `The avatar needs Electron and the speech library (about 400 MB) in ${runtimeDir}. Install them now?`,
    );
    if (!ok) throw new AvatarSetupError("The avatar runtime is not installed.");
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.writeFileSync(
      path.join(runtimeDir, "package.json"),
      JSON.stringify({ name: "pa-avatar-runtime", private: true, description: "Runtime of pa avatar" }, null, 2) + "\n",
    );
    deps.log("Installing the avatar runtime...");
    const specs = Object.entries(RUNTIME_PACKAGES).map(([name, version]) => `${name}@${version}`);
    await deps.run("npm", ["install", "--no-audit", "--no-fund", ...specs], runtimeDir);
    const still = missingPackages(runtimeDir);
    if (still.length > 0) throw new AvatarSetupError(`The install did not give these packages: ${still.join(", ")}`);
  }

  const requireFromRuntime = createRequire(path.join(runtimeDir, "package.json"));
  return {
    resolveElectron: () => requireFromRuntime("electron") as string,
    loadSherpa: () => requireFromRuntime("sherpa-onnx-node"),
  };
}
