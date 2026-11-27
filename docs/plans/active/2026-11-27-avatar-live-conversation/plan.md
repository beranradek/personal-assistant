# Avatar Live Conversation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New `pa avatar` command: an always-on-top animated avatar for live Czech/English voice conversation with the assistant.

**Architecture:** A plain Node "host" owns the agent session, the speech models (sherpa-onnx) and a pure conversation state
machine. A thin Electron "shell" child process (forced to XWayland) shows the window, captures the microphone, plays audio and
draws the character. They talk over the child-process IPC channel with typed messages.

**Tech Stack:** TypeScript ESM (host), plain JS assets (Electron shell: no Electron types in the project), `sherpa-onnx-node` 2.0.3
(Parakeet TDT v3, Supertonic 3, Silero VAD), Electron 45.5.0, Claude Agent SDK streaming input, vitest.

**Spec:** `docs/plans/active/2026-11-27-avatar-live-conversation/design.md`. Reference code: `prototype/` in the same folder.

## Global Constraints

- Node 22+, ESM, factory functions with dependency injection, tests co-located (`foo.ts` -> `foo.test.ts`), Zod config in
  `core/types.ts`. Lines about 140 chars max. Short dashes only.
- `electron` and `sherpa-onnx-node` are NOT in `package.json`. They are installed on demand into `<dataDir>/avatar/runtime`.
- Linux: Electron starts with `--ozone-platform=x11`. sherpa calls inside Electron are not used (speech runs in the host).
- Shell renderer: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, CSP, local files only, `media` permission only.
- Microphone stream is closed (tracks stopped) when collapsed or muted.
- Session key `avatar--default`. Terminal and daemon behaviour must not change.
- Defaults: voice 0, speed 1.05, `endOfSpeechSilenceMs` 700, `bargeInMs` 250, `historyExchanges` 10, `unloadAfterIdleMinutes` 10,
  threads 4, character `brown-red-dress`, language `auto`.
- Deviation from the design (smaller change, same behaviour): the interrupt path is a new `LiveAgent` interface in
  `src/avatar/agent/`, not a change of `AgentBackend`.

## Review Focus

1. Speech that contains only noise or one syllable: no agent turn, state returns to idle.
2. Agent answer with markdown, code blocks, URLs, emoji, lists: speech text is clean and never empty-synthesized.
3. Shell crash or `Ctrl+C` in the terminal: host saves history and exits; no orphan Electron or Claude process.
4. Interrupt arrives when no turn runs, or twice: no error, no lost next message.
5. Model download broken in the middle, or wrong checksum: resume or clear error; no half-unpacked model is used.

## File Structure

| File | Responsibility |
|---|---|
| `src/core/types.ts`, `src/core/config.ts` | `AvatarConfigSchema`, defaults |
| `src/avatar/text/sentences.ts` | Incremental sentence splitter for streamed text |
| `src/avatar/text/speech-text.ts` | Clean text for speech; language check `cs`/`en` |
| `src/avatar/history.ts` | Exchange log (JSONL) and context preamble |
| `src/avatar/protocol.ts` | Host <-> shell message types |
| `src/avatar/controller.ts` | Pure conversation state machine |
| `src/avatar/speech/types.ts` | `SpeechEngine` interface (VAD, STT, TTS) |
| `src/avatar/speech/sherpa.ts` | sherpa-onnx implementation |
| `src/avatar/speech/models.ts` | Model list, download with resume, SHA-256, unpack |
| `src/avatar/runtime.ts` | On-demand install and load of `electron` and `sherpa-onnx-node` |
| `src/avatar/agent/live-agent.ts` | `LiveAgent` interface, wrapper for any `AgentBackend` |
| `src/avatar/agent/claude-live.ts` | Long-lived Claude SDK session with interrupt |
| `src/avatar/host.ts` | Wires session, speech, controller, shell process |
| `src/avatar/index.ts` | `runAvatar(configDir, args)` entry |
| `src/avatar/shell/*` (plain JS/HTML/CSS) | Electron main, preload, renderer, character, audio |
| `src/terminal/session.ts` | `sessionKey` parameter, expose `agentOptions` |
| `src/cli.ts`, `package.json`, `CLAUDE.md`, `README.md` | Command, build copy step, docs |

---

### Task 1: Configuration

**Files:** Modify `src/core/types.ts`, `src/core/config.ts`; Test `src/core/config.test.ts`.

**Produces:** `AvatarConfigSchema`, `Config["avatar"]` with keys and defaults of design section 7.7:
`language: "auto"|"cs"|"en"`, `voice: int 0-9`, `speed: 0.5-2`, `character: string`, `historyExchanges: int >= 0`,
`modelsDir: string|null`, `endOfSpeechSilenceMs: int 200-5000`, `bargeInMs: int 50-5000`, `unloadAfterIdleMinutes: int >= 1`,
`threads: int 1-32`, `model: string|null`.

- [ ] Test: config without `avatar` gives the defaults; `avatar.historyExchanges: 0` is valid; `voice: 10` and `language: "de"` fail.
- [ ] Implement schema (`.default(() => AvatarConfigSchema.parse({}))` in `ConfigSchema`) and `DEFAULTS.avatar`.
- [ ] `npx vitest run src/core/config.test.ts` passes. Commit.

### Task 2: Text for speech

**Files:** Create `src/avatar/text/sentences.ts`, `src/avatar/text/speech-text.ts` + tests.

**Produces:**
- `createSentenceSplitter(): { push(delta: string): string[]; flush(): string[] }` - returns complete sentences. A sentence ends at
  `.`, `!`, `?`, `…`, `:` or newline followed by whitespace/end; not after a digit-dot-digit (`12.30`), not after a one-letter or
  known abbreviation (`např.`, `tj.`, `atd.`, `e.g.`, `i.e.`, `Mr.`, `Dr.`), not inside a fenced code block. A fragment shorter than
  12 characters is joined with the next sentence. `flush()` returns the rest.
- `toSpeechText(text: string): string` - removes fenced code blocks (replaced by nothing), inline backticks, markdown marks
  (`*`, `_`, `#`, `>`, list bullets, table pipes), turns `[label](url)` into `label`, removes bare URLs and emoji, collapses
  whitespace. Returns `""` when nothing speakable (no letter or digit) is left.
- `detectLanguage(text: string, fallback: "cs"|"en"): "cs"|"en"` - `cs` when the text has Czech diacritics or at least 2 common
  Czech words; `en` when it has at least 2 common English words and no diacritics; else `fallback`.

- [ ] Tests for each rule above, including: `"Je 12.30. Jdeme."` -> 2 sentences; streamed deltas `"Ahoj, j"`, `"ak se máš? Dob"`,
  `"ře."` -> `["Ahoj, jak se máš?"]` then flush `["Dobře."]`; `toSpeechText("**Hotovo** - viz `x.ts` 🙂 https://a.b")` ->
  `"Hotovo - viz x.ts"`; `toSpeechText("```js\na\n```")` -> `""`.
- [ ] Implement, run tests, commit.

### Task 3: History log

**Files:** Create `src/avatar/history.ts` + test.

**Produces:** `createAvatarHistory(filePath: string)` with `append(e: { user: string; assistant: string; at: string }): Promise<void>`,
`loadLast(n: number): Promise<Exchange[]>` (n = 0 -> `[]`, missing file -> `[]`, broken lines skipped), and
`buildContextPreamble(exchanges: Exchange[]): string` (`""` for none; otherwise a block that starts with
`[Context: the last messages of our previous voice conversation]` and lists `User:` / `Assistant:` lines, then
`[End of context. The new conversation starts now.]`). The file is trimmed to the last 200 exchanges on append.

- [ ] Tests, implement, commit.

### Task 4: Protocol and controller

**Files:** Create `src/avatar/protocol.ts`, `src/avatar/controller.ts`, `src/avatar/controller.test.ts`.

**Protocol (`type` field discriminates):**
- Shell -> host: `ready`, `expanded {value}`, `muted {value}`, `pcm {samples: Float32Array}` (16 kHz mono, 512 samples),
  `playback {state: "started"|"idle"}`, `finish`, `position {x, y}`.
- Host -> shell: `init {character, expanded, position, earlier: Exchange[]}`, `state {value: AvatarState, detail?: string}`,
  `message {role: "user"|"assistant", text, final: boolean, id}`, `audio {id, samples: Float32Array, sampleRate}`, `stop`,
  `error {text}`, `progress {text}`.
- `AvatarState = "idle" | "listening" | "thinking" | "working" | "speaking" | "muted" | "error" | "loading"`.

**Controller:** `createController(ports, opts)` - pure, no timers of its own except through `ports.now()`.

```ts
interface ControllerPorts {
  transcribe(samples: Float32Array): Promise<string>;
  synthesize(text: string): Promise<{ samples: Float32Array; sampleRate: number } | null>;
  agent: LiveAgent;                       // Task 6
  send(msg: HostToShell): void;
  recordExchange(user: string, assistant: string): void;
  log(event: string, data?: Record<string, unknown>): void;
}
interface Controller {
  onSpeechStart(): void;                  // VAD: speech began
  onSpeechSustained(ms: number): void;    // VAD: continuous speech length, called repeatedly
  onUtterance(samples: Float32Array): Promise<void>;  // VAD: finished segment
  onPlayback(state: "started" | "idle"): void;
  setListening(on: boolean): void;        // expanded && !muted
  stopAll(): Promise<void>;               // collapse / finish
  readonly state: AvatarState;
}
```

Rules to test (each is one test):
- [ ] Utterance -> `message(user)` -> agent turn -> sentences synthesized in order -> `audio` messages -> `recordExchange` once with
  the full answer -> state `idle` after `onPlayback("idle")`.
- [ ] Empty or 1-character transcript: no agent turn, state `idle`.
- [ ] Merge: second utterance before the first `audio` was sent and before any `tool_start` -> first turn interrupted, agent gets
  `"<first> <second>"` as one message; only one exchange recorded.
- [ ] Barge-in: `onSpeechSustained(>= bargeInMs)` while `speaking` -> `stop` sent, TTS queue dropped, `agent.interrupt()` called,
  state `listening`; the next utterance is sent alone (no merge).
- [ ] Working: `onSpeechSustained` while `working` does nothing; a finished utterance with text interrupts and is sent as the next
  message; an utterance with empty text does not interrupt.
- [ ] `tool_start` -> state `working` with `detail` = tool name; next `text_delta` -> `thinking`/`speaking` flow continues.
- [ ] `setListening(false)` while a turn runs keeps the turn; `stopAll()` interrupts, sends `stop`, state `idle`.
- [ ] Agent `error` event -> `error` message to shell, state `error`, next utterance works.
- [ ] `synthesize` returns `null` or throws for one sentence: that sentence is skipped, the rest is spoken.
- [ ] Interrupt with no running turn and double interrupt: no throw.
- [ ] Timing log: one `turn_timing` event per answered turn with `sttMs`, `agentFirstSentenceMs`, `ttsFirstMs`.
- [ ] The assistant `message` is sent incrementally (`final: false`) per sentence and once with `final: true` and the full text.
- [ ] Implement, run, commit.

### Task 5: Speech engine, models, runtime

**Files:** Create `src/avatar/speech/types.ts`, `sherpa.ts`, `models.ts`, `src/avatar/runtime.ts` + tests for `models.ts` and
`runtime.ts`; `src/avatar/speech/sherpa.itest.ts` is NOT used - the pipeline test lives in Task 8.

**Produces:**
```ts
interface SpeechEngine {
  load(): Promise<void>; unload(): void; readonly loaded: boolean;
  acceptAudio(frame: Float32Array): VadEvent[];   // {type:"speech_start"} | {type:"speech_sustained", ms} | {type:"utterance", samples}
  resetVad(): void;
  transcribe(samples: Float32Array): Promise<string>;
  synthesize(text: string, lang: "cs" | "en"): Promise<{ samples: Float32Array; sampleRate: number }>;
}
createSherpaEngine(sherpa: unknown, dirs: ModelDirs, cfg: { voice; speed; threads; endOfSpeechSilenceMs }): SpeechEngine
```
- Model config exactly as `prototype/main.cjs` (Supertonic keys, `modelType: "nemo_transducer"`, `numSteps: 5`,
  `maxNumSentences: 1`). Use `decodeAsync` and `generateAsync`. VAD: Silero, threshold 0.5, `minSpeechDuration` 0.25,
  `minSilenceDuration` = `endOfSpeechSilenceMs / 1000`, window 512, buffer 60 s. Calls are serialized (one STT or TTS at a time).
- `MODELS`: 3 entries with URL, SHA-256, size, unpacked directory or file name:
  - `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2`,
    `1495e91b59d7fc53ddca91f3431758ec99f8fa253fdb0e1e851be0f72b14b0f9`, 487211443 bytes
  - `.../tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2`,
    `82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427`, 128774318 bytes
  - `.../asr-models/silero_vad.onnx`, `9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6`, 643854 bytes
- `ensureModels(modelsDir, { fetch, onProgress, extract }): Promise<ModelDirs>` - skips a model whose final path exists; downloads
  to `<name>.part` with HTTP `Range` resume; checks SHA-256 (mismatch -> delete part, throw with model name); unpacks with system
  `tar xjf` into `<name>.tmp`, then renames.
- `ensureRuntime(runtimeDir, { confirm, run, log }): Promise<{ electronPath: string; loadSherpa(): unknown }>` - when
  `node_modules/electron` or `node_modules/sherpa-onnx-node` is missing: `confirm()` (false -> throw `AvatarSetupError`), write a
  `package.json`, run `npm install electron@45.5.0 sherpa-onnx-node@2.0.3` there. `loadSherpa` uses `createRequire` from that dir.

- [ ] Tests `models.test.ts` (fake fetch + fake extract in a temp dir): fresh download; resume sends `Range` and appends; checksum
  mismatch removes the part file and throws; existing model is not downloaded again; a leftover `.tmp` directory is replaced.
- [ ] Tests `runtime.test.ts`: both present -> no confirm, no npm; missing + confirm false -> `AvatarSetupError`; missing + yes ->
  `run` called with the pinned versions.
- [ ] Implement, run, commit.

### Task 6: Live agent

**Files:** Create `src/avatar/agent/live-agent.ts`, `claude-live.ts` + tests. Modify `src/terminal/session.ts` (+ its test).

**Produces:**
```ts
interface LiveAgent {
  runTurn(message: string): AsyncGenerator<StreamEvent>;   // ends with "result" or "error"; after interrupt ends with
                                                           // result {partial: true}
  interrupt(): Promise<void>;                               // no-op when idle
  close(): Promise<void>;
}
createBackendLiveAgent(backend: AgentBackend, sessionKey: string): LiveAgent   // interrupt = generator.return(); for Codex
createClaudeLiveAgent(args: { agentOptions: AgentOptions; config: Config; sessionKey: string; appendSystemPrompt: string;
  model: string | null; redact?: (t: string) => string; queryFn?: typeof query }): LiveAgent
```
- `claude-live.ts`: one `query({ prompt: <async queue of SDKUserMessage>, options: { ...agentOptions, includePartialMessages: true,
  model, systemPrompt.append + appendSystemPrompt, env with REMOTE_HOOKS_DISABLE_ENV "off" } })`, started on the first `runTurn`.
  A turn = push one user message, read messages until `type === "result"`. Event mapping is the same as `streamAgentTurn`
  (extract that mapping into an exported helper in `agent-runner.ts` and use it in the two places - no copy). `interrupt()` calls
  `query.interrupt()`. After each turn: `saveInteraction` + `appendAuditEntry` as `streamAgentTurn` does (export what is needed).
  When the SDK process dies, the next `runTurn` starts a new query with `resume: <session id>`.
- `VOICE_STYLE_PROMPT` (exported constant): spoken style, language of the user (Czech or English), 1-3 short sentences unless
  asked for more, no markdown/lists/code/URLs/emoji, numbers and times in words that are easy to say, one short sentence before
  long tool work, never read file contents or long output aloud - summarize.
- `createTerminalSessionFromConfig` gets optional `sessionKey` (default `TERMINAL_SESSION_KEY`) and returns also `agentOptions`
  and `redact`. `clearSession(sessionKey)` is called by the avatar on start.

- [ ] Tests `claude-live.test.ts` with a fake `queryFn`: two turns use ONE query; text deltas mapped; `interrupt()` calls the SDK
  interrupt and the turn ends with `partial: true`; interrupt when idle does not throw; a query that throws makes the next turn
  start a new query with `resume`; options contain `includePartialMessages: true`, the style prompt and the model override.
- [ ] Tests `live-agent.test.ts`: wrapper forwards events; interrupt ends the generator.
- [ ] Existing agent-runner and terminal tests still pass. Commit.

### Task 7: Electron shell

**Files:** Create in `src/avatar/shell/`: `main.cjs`, `preload.cjs`, `index.html`, `style.css`, `app.js`, `audio.js`, `worklet.js`,
`character.js`, `character.test.ts`. Modify `package.json` build script to copy `src/avatar/shell` to `dist/avatar/shell`.

- `main.cjs`: flags `--ozone-platform=x11` come from the host. Window options from design 7.2/7.8 (frameless, transparent, always on
  top level `screen-saver`, all workspaces, skip taskbar, sandboxed renderer, preload). Relays shell <-> host messages
  (`process.on("message")` / `process.send`). Handles `move`, `setExpanded` (resize with fixed bottom-right corner, clamped to the
  work area of the nearest display), reports `position`. CSP header, blocks navigation and `window.open`. Permission handler: only
  `media`. Exits when the host disconnects.
- `preload.cjs`: `contextBridge.exposeInMainWorld("avatar", { send(msg), onMessage(cb), move(dx, dy), setExpanded(b) })`.
- `character.js` (pure, testable ES module): `CHARACTERS` (the 7 variants of `prototype/gallery.html`, ids
  `blonde-red-dress`, `brunette-navy-blazer`, `redhead-green-top`, `dark-white-blouse`, `blonde-blue-suit`,
  `brown-yellow-sweater`, `brown-red-dress`), `characterSvg(id): string`, `mouthPaths(open: number, wide: number)`.
- `audio.js`: microphone start/stop (tracks stopped on stop), 16 kHz worklet frames; playback queue with analyser; `stop()`.
- `app.js`: states, drag-or-click on the avatar, 3 SVG icon buttons, speech bubble (grows per sentence, hides 2.5 s after playback
  idle), conversation panel with "earlier" messages greyed, error and progress text, animation loop (mouth, blink, sway, brows).
  Sizes: bubble window 84 x 84, expanded window 640 x 440, card 230 x 300.

- [ ] Test `character.test.ts`: every id gives SVG with `lipU` and `lipL`; unknown id falls back to `brown-red-dress`;
  `mouthPaths(0, 0)` and `(1, 1)` give different lower-lip paths and no `NaN`.
- [ ] Implement. Smoke check by hand: `electron --ozone-platform=x11 dist/avatar/shell/main.cjs` with env `PA_AVATAR_DEMO=1`
  (shell animates states without a host). Screenshot with `capturePage`, check pixels. Commit.

### Task 8: Host, command, end-to-end

**Files:** Create `src/avatar/host.ts`, `src/avatar/index.ts`, `src/avatar/host.test.ts`, `src/avatar/pipeline.test.ts`.
Modify `src/cli.ts`, `src/cli.test.ts`, `CLAUDE.md`, `README.md`.

- `runAvatar(configDir, args)`: load config, `ensureRuntime` (terminal y/n question), `ensureModels` (progress in terminal), create
  the session (Task 6) with key `avatar--default`, `clearSession`, history preamble for the first message, spawn the shell with
  `stdio: ["ignore", "inherit", "inherit", "ipc"]` and `serialization: "advanced"`, wire controller <-> speech <-> shell.
- Models load on the first `expanded true` (`state loading` until ready); unload after `unloadAfterIdleMinutes` collapsed.
- `finish`, shell exit, SIGINT, SIGTERM -> `stopAll`, close agent, session cleanup, kill shell, exit 0. Window position is stored in
  `<dataDir>/avatar/state.json`.
- Flags: `--test-wav <file>` (feed the file as microphone input 2 s after expand, auto-expand), `--fake-agent` (echo agent, no
  LLM), `--exit-after <seconds>`.
- `cli.ts`: command `avatar` in the command list and help text; `README.md` and `CLAUDE.md` get a short section.

- [ ] `host.test.ts` with fake shell process, fake speech engine and fake agent: `finish` leads to cleanup and resolved promise;
  shell exit leads to the same; the first agent message contains the history preamble, the second does not; `expanded false`
  calls `stopAll`; `pcm` frames are ignored when not listening.
- [ ] `pipeline.test.ts` (skipped when `<dataDir>/models` or the runtime is missing): TTS of a Czech sentence -> resample to 16 kHz
  -> VAD -> STT gives text that contains the key words.
- [ ] Full run: `npm run build`, `pa avatar --test-wav <cs question> --exit-after 40` with the real agent; check the log for the
  transcript, the answer and `turn_timing`. Then `npx vitest run` and `npx tsc --noEmit` clean. Commit.
- [ ] Live acceptance list of design section 7.10 by the user. After acceptance move this folder to `docs/plans/completed/`.
