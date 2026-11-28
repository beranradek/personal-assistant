/**
 * `pa avatar`: live voice conversation with the assistant through an animated avatar on the desktop.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadConfig, resolveUserPath } from "../core/config.js";
import { ensureWorkspace } from "../core/workspace.js";
import { createLogger } from "../core/logger.js";
import type { StreamEvent } from "../core/agent-runner.js";
import { createTerminalSessionFromConfig } from "../terminal/session.js";
import { createBackendLiveAgent, type LiveAgent } from "./agent/live-agent.js";
import { createClaudeLiveAgent, VOICE_STYLE_PROMPT } from "./agent/claude-live.js";
import { runWithCleanup } from "./cleanup.js";
import { createAvatarHistory } from "./history.js";
import { createAvatarHost, type ShellProcess } from "./host.js";
import type { WindowPosition } from "./protocol.js";
import { AvatarSetupError, ensureRuntime } from "./runtime.js";
import { createStderrTail, describeShellExit } from "./shell-exit.js";
import { ensureModels, modelsPresent } from "./speech/models.js";
import { createSherpaEngine } from "./speech/sherpa.js";
import { MIC_SAMPLE_RATE } from "./speech/types.js";

export const AVATAR_SESSION_KEY = "avatar--default";
const log = createLogger("avatar");

export interface AvatarArgs {
  /** Feed this WAV file as microphone input (test support). */
  testWav: string | null;
  /** Send this text through the text input of the conversation panel (test support). */
  testText: string | null;
  /** Use an agent that repeats the user text (no LLM, test support). */
  fakeAgent: boolean;
  exitAfterSeconds: number | null;
  /** Do not ask before the runtime install. */
  yes: boolean;
}

export function parseAvatarArgs(args: string[]): AvatarArgs {
  const out: AvatarArgs = { testWav: null, testText: null, fakeAgent: false, exitAfterSeconds: null, yes: false };
  const rest = args.slice(args.indexOf("avatar") + 1);
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i]!;
    if (flag === "--fake-agent") out.fakeAgent = true;
    else if (flag === "--yes" || flag === "-y") out.yes = true;
    else if (flag === "--test-wav") {
      const value = rest[++i];
      if (!value) throw new Error("--test-wav needs a file path");
      out.testWav = value;
    } else if (flag === "--test-text") {
      const value = rest[++i];
      if (!value) throw new Error("--test-text needs a text");
      out.testText = value;
    } else if (flag === "--exit-after") {
      const value = Number(rest[++i]);
      if (!Number.isFinite(value) || value <= 0) throw new Error("--exit-after needs a number of seconds");
      out.exitAfterSeconds = value;
    } else if (flag === "--config") {
      i++;
    } else {
      throw new Error(`Unknown option for pa avatar: ${flag}`);
    }
  }
  return out;
}

/** Agent that repeats the user text. For tests of the audio path without an LLM. */
export function createEchoAgent(): LiveAgent {
  return {
    async *runTurn(message: string): AsyncGenerator<StreamEvent> {
      const response = `Slyšela jsem: ${message}`;
      yield { type: "text_delta", text: response };
      yield { type: "result", response, messages: [], partial: false };
    },
    async interrupt(): Promise<void> {},
    async close(): Promise<void> {},
  };
}

/** Linear resample to the microphone rate. Good enough for test input. */
export function resampleTo16k(samples: Float32Array, sampleRate: number): Float32Array {
  if (sampleRate === MIC_SAMPLE_RATE) return samples;
  const ratio = sampleRate / MIC_SAMPLE_RATE;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) out[i] = samples[Math.floor(i * ratio)] ?? 0;
  return out;
}

function runCommand(command: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`))));
  });
}

async function confirmOnTerminal(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new AvatarSetupError(`${question}\nRun "pa avatar" in a terminal to confirm, or use "pa avatar --yes".`);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} [Y/n] `)).trim().toLowerCase();
    return answer === "" || answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

function readPosition(file: string): WindowPosition | null {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8")) as { position?: WindowPosition };
    const p = value.position;
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
  } catch {
    return null;
  }
}

/** The shell process, plus the reason of its stop when that was a failure. */
type StartedShell = ShellProcess & { failure(): string | null };

function startShell(electronPath: string): StartedShell {
  const mainFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "shell", "main.cjs");
  // GNOME on Wayland lets only X11 clients stay on top and set their position: run through XWayland.
  const flags = process.platform === "linux" ? ["--ozone-platform=x11"] : [];
  const child = spawn(electronPath, [...flags, mainFile], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
  const stderr = createStderrTail();
  let stoppedByHost = false;
  let failure: string | null = null;
  child.on("exit", (code, signal) => {
    failure = describeShellExit({ code, signal, stderr: stderr.text(), electronPath, stoppedByHost });
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr.add(String(chunk));
    for (const line of String(chunk).split("\n")) {
      if (line.includes("[avatar-shell]")) log.warn({ line: line.trim() }, "shell");
    }
  });
  return {
    send: (msg) => {
      if (child.connected) child.send(msg);
    },
    onMessage: (callback) => void child.on("message", callback),
    onExit: (callback) => {
      child.on("exit", callback);
      child.on("error", (err) => {
        log.error({ err }, "the avatar window could not start");
        failure = `The avatar window could not start: ${err.message}`;
        callback();
      });
    },
    kill: () => {
      stoppedByHost = true;
      if (child.exitCode === null) child.kill();
    },
    failure: () => failure,
  };
}

export async function runAvatar(configDir: string, argv: string[]): Promise<void> {
  const args = parseAvatarArgs(argv);
  const config = loadConfig(configDir);
  await ensureWorkspace(config);
  const avatarDir = path.join(config.security.dataDir, "avatar");
  fs.mkdirSync(avatarDir, { recursive: true });

  // 1. Runtime (Electron + speech library) and speech models: installed on first use.
  const runtime = await ensureRuntime(path.join(avatarDir, "runtime"), {
    confirm: (question) => (args.yes ? Promise.resolve(true) : confirmOnTerminal(question)),
    run: runCommand,
    log: (message) => console.log(message),
  });
  const modelsDir = config.avatar.modelsDir ? resolveUserPath(config.avatar.modelsDir) : path.join(config.security.dataDir, "models");
  if (!modelsPresent(modelsDir)) console.log(`Downloading the speech models (about 620 MB) to ${modelsDir} ...`);
  let lastPercent = "";
  const modelDirs = await ensureModels(modelsDir, {
    onProgress: (p) => {
      const percent = `${p.id} ${Math.floor((p.receivedBytes / p.totalBytes) * 100)}%`;
      if (percent === lastPercent) return;
      lastPercent = percent;
      if (process.stdout.isTTY) process.stdout.write(`\r  model ${percent}   `);
    },
  });
  if (lastPercent && process.stdout.isTTY) process.stdout.write("\n");

  // From here each created part registers its clean-up. All of them run when the conversation ends,
  // and also when a later start step fails or a stop signal comes during the start.
  let stopRequested = false;
  let stopNow: () => void = () => {};
  const stop = () => {
    stopRequested = true;
    stopNow();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  try {
    await runWithCleanup(
      async (onCleanup) => {
        onCleanup("signal handlers", () => {
          process.off("SIGINT", stop);
          process.off("SIGTERM", stop);
        });

        // 2. Assistant session: the same setup as terminal mode, with an own session key.
        const session = await createTerminalSessionFromConfig({
          config,
          configDir,
          sessionKey: AVATAR_SESSION_KEY,
          armCronTimer: false,
        });
        onCleanup("assistant session", () => session.cleanup());
        session.backend.clearSession(AVATAR_SESSION_KEY);
        let agent: LiveAgent;
        let voiceStyleInMessage = false;
        if (args.fakeAgent) {
          agent = createEchoAgent();
        } else if (config.agent.backend === "claude") {
          agent = createClaudeLiveAgent({
            agentOptions: session.agentOptions,
            config,
            sessionKey: AVATAR_SESSION_KEY,
            appendSystemPrompt: VOICE_STYLE_PROMPT,
            model: config.avatar.model,
            redact: session.redact,
          });
        } else {
          // Other backends have no system prompt hook here: the voice style goes with the first message.
          agent = createBackendLiveAgent(session.backend, AVATAR_SESSION_KEY);
          voiceStyleInMessage = true;
        }
        if (voiceStyleInMessage) {
          const inner = agent;
          let first = true;
          agent = {
            async *runTurn(message) {
              const text = first ? `${VOICE_STYLE_PROMPT}\n\n${message}` : message;
              for await (const event of inner.runTurn(text)) {
                // Keep the style text until one turn is complete: an interrupted first turn can be lost.
                if (event.type === "result" && !event.partial) first = false;
                yield event;
              }
            },
            prepare: () => inner.prepare?.(),
            interrupt: () => inner.interrupt(),
            close: () => inner.close(),
          };
        }

        const liveAgent = agent;
        onCleanup("agent", () => liveAgent.close());
        // The agent session needs some seconds to start (MCP servers): start it now, not at the first question.
        agent.prepare?.();

        // 3. Speech engine, history, shell, host.
        const sherpa = runtime.loadSherpa();
        const speech = createSherpaEngine(sherpa, modelDirs, {
          voice: config.avatar.voice,
          speed: config.avatar.speed,
          threads: config.avatar.threads,
          endOfSpeechSilenceMs: config.avatar.endOfSpeechSilenceMs,
        });
        onCleanup("speech models", () => speech.unload());
        const history = createAvatarHistory(path.join(avatarDir, "history.jsonl"));
        const earlier = await history.loadLast(config.avatar.historyExchanges);
        const stateFile = path.join(avatarDir, "state.json");
        const shell = startShell(runtime.resolveElectron());
        onCleanup("avatar window", () => shell.kill());

        const host = createAvatarHost({
          config: config.avatar,
          shell,
          speech,
          agent,
          history,
          earlier,
          position: readPosition(stateFile),
          savePosition: (position) => {
            try {
              fs.writeFileSync(stateFile, JSON.stringify({ position }) + "\n");
            } catch (err) {
              log.warn({ err }, "could not save the window position");
            }
          },
          log: (event, data) => log.info({ event, ...data }, "avatar"),
          ignoreMicrophone: args.testWav !== null || args.testText !== null,
        });

        onCleanup("conversation", () => host.shutdown());
        let running = true;
        void host.done.then(() => (running = false));
        stopNow = () => void host.shutdown();
        if (stopRequested) stopNow();
        console.log("Avatar is running. Click the bubble to talk. Use its stop button or Ctrl+C here to finish.");

        if (args.testWav) {
          const wave = (sherpa as { readWave(file: string, external: boolean): { samples: Float32Array; sampleRate: number } }).readWave(
            path.resolve(args.testWav),
            false,
          );
          const audio = resampleTo16k(Float32Array.from(wave.samples), wave.sampleRate);
          const padded = new Float32Array(audio.length + MIC_SAMPLE_RATE * 2);
          padded.set(audio, MIC_SAMPLE_RATE / 2);
          void host.ready.then(async () => {
            shell.send({ type: "expand" });
            // Wait for the speech models, then speak the file.
            while (running && !speech.loaded) await new Promise((resolve) => setTimeout(resolve, 200));
            await new Promise((resolve) => setTimeout(resolve, 500));
            if (!running) return;
            log.info("feeding the test recording");
            host.feedAudio(padded);
          });
        }
        if (args.testText !== null) {
        const typed = args.testText;
        void host.ready.then(async () => {
          shell.send({ type: "expand" });
          while (running && !speech.loaded) await new Promise((resolve) => setTimeout(resolve, 200));
          if (!running) return;
          log.info("typing the test text");
          shell.send({ type: "typeText", text: typed });
        });
      }
      if (args.exitAfterSeconds !== null) setTimeout(stop, args.exitAfterSeconds * 1000).unref();

        await host.done;
        // The window failed (for example Electron could not start): this is an error, not a normal end.
        // Not after a stop signal: Ctrl+C goes to the window too, and it can then end with that signal.
        const failure = stopRequested ? null : shell.failure();
        if (failure) throw new AvatarSetupError(failure);
      },
      { onCleanupError: (name, err) => log.warn({ err, step: name }, "avatar clean-up step failed") },
    );
  } finally {
    // Written for a normal end and for a failed start: the clean-up steps ran in the two cases.
    log.info("avatar stopped, clean-up complete");
  }
}

export { AvatarSetupError };
