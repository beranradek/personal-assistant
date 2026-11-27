# Avatar - live voice conversation with the assistant (design)

Date: 2026-11-27. Status: implemented and accepted by the user on 2026-11-27. Source request: `docs/plans/backlog/avatar/spec.md`.

## 1. Intent

The user wants to talk to the personal assistant and control the computer by voice. A small animated woman floats on the desktop.
The user clicks her, speaks, and she answers with voice and mouth motion. She is the same assistant as in `pa terminal`: same workspace,
same MCP tools, same skills, same security rules. The talk must feel live: short delays, and she stops when he starts to speak.

Cost rule: the agent runs on the Claude Code or ChatGPT subscription (existing backends). Speech runs local and free.
Pay-per-use services are a last fallback and are not part of version 1.

## 2. Goals

- New command `pa avatar` shows an always-on-top, movable bubble with the avatar face. Ubuntu, GNOME, Wayland must work.
- Click on the bubble expands it to a larger animated avatar with 3 buttons below: mute microphone, show conversation, finish
  conversation. Click on the avatar collapses it again.
- Live talk in Czech and English: speech to text, agent answer streamed sentence by sentence to speech, mouth motion from the audio.
- Barge-in: when the user speaks during her answer, she stops at once and listens.
- She listens only in the expanded state. In the collapsed state the microphone is closed and no speech is processed.
- The agent has the full assistant setup of terminal mode (workspace, memory, MCP servers, skills, security hooks).
- History: messages are remembered in the conversation. After "finish conversation", the next `pa avatar` gets the last 10
  exchanges (user message + answer) as context. The number is a setting. Value 0 = always a fresh start.
- Works with `agent.backend` = `claude` and `codex`.

## 3. Non-goals (version 1)

- Cloud speech engines (Azure, OpenAI, ElevenLabs). The speech engines sit behind small interfaces so that these can be added later.
- Neural video avatars. Research showed that they need an NVIDIA GPU; this machine has integrated graphics only.
- Raster (comic style) characters cut from an illustration, and a Rive rig. The character interface must permit them later.
- macOS and Windows. Nothing must block them on purpose, but they are not tested.
- Wake word, global keyboard shortcut, typed text input, daemon integration, more than one avatar window.
- Reuse of the model files of `dictee` (different formats: GGML/GGUF there, ONNX here).

## 4. Anti-goals

- She must not interrupt herself (her own voice from the speakers must not count as user speech).
- She must not listen when the user thinks she does not (collapsed or muted = microphone stream closed, not only ignored).
- No weaker security than terminal mode. The Electron window must not become a way around the tool allowlist.
- No heavy cost for users who do not use the avatar: Electron, the speech library and the models are installed on demand.
- No long silent waits. When the agent works with tools, the user must see that she is working.

## 5. Constraints and facts (verified in research and in a throwaway prototype on this machine)

- GNOME Wayland does not let a normal client set always-on-top or its position. Electron 45 forced to XWayland
  (`--ozone-platform=x11`) does: above, all workspaces, move, resize, transparent round window. The user confirmed that it stays on top.
- `getUserMedia` in Electron works with no permission dialog. With `echoCancellation: true` and playback in the same renderer,
  barge-in worked for the user and she did not interrupt herself.
- `sherpa-onnx-node` 2.0.3 loads in Node and in Electron. Inside Electron, calls must use `enableExternalBuffer: false`.
- Speech to text: NVIDIA Parakeet TDT 0.6b v3 int8 (641 MB). Czech and English, 0.2-0.7 s per utterance on this CPU, 4 threads.
- Text to speech: Supertonic 3 int8 (139 MB), 10 voices, 44.1 kHz. About 0.3 x real time: 0.8-1.1 s for a short sentence.
  the user selected voice id 0 as default. Language is passed per sentence (`extra.lang` = `cs` or `en`). Weights licence: OpenRAIL-M.
- Voice detection: Silero VAD (2 MB) from the same library.
- Piper has no ready Czech female voice in this library. It is not used.
- No Claude or ChatGPT subscription includes a speech API.
- The Claude backend has no way to cancel a running turn today. The Codex backend has an internal `AbortController` (timeout only).
- The Claude backend starts a new SDK `query()` process for each turn and does not ask for partial messages, so it gives no
  token stream today. The Codex backend emits the answer text as one block when it is complete.
- The prototype is kept in `prototype/` next to this document, as reference only (character drawing, mouth animation, audio
  worklet, model configuration). It is not product code.
- Prototype problems to solve in the product: a 0.5 s pause split one sentence into two turns; the text bubble disappeared after the
  first sentence; she listened also when collapsed; a new `claude` process per turn made the agent delay 4 s.

## 6. Approaches

| | A - local speech, layered character in code (selected) | B - local speech, Rive rig | C - cloud speech |
|---|---|---|---|
| Speech | Parakeet + Supertonic, local | Same | OpenAI STT + Azure TTS |
| Character | Vector layers animated in code | Rig made by hand in the Rive editor | As A |
| Cost | Free | Free or 17 USD/month | Pay per use |
| Trade-off | Simpler motion | Smoother motion, 15-30 h manual rig work | Best voice and exact lip sync, not free, not private |

The user selected A. Reason: free, private, lowest effort, and the prototype showed that it is good enough. The speech interfaces keep
C open. The character interface keeps B and raster characters open.

Other options that were dropped: Tauri and GTK4 (same Wayland limits, weaker microphone path), a GNOME Shell extension (needs
install and logout), Live2D (proprietary core, highest rig effort), Chrome `--app` mode (no frameless, transparent, on-top window).

## 7. Design

### 7.1 Processes

```
pa avatar (Node, the "host")                       Electron (the "shell", child process)
  config, workspace, memory, MCP, AgentBackend       main: window, position, IPC relay
  speech worker: VAD, STT, TTS (sherpa-onnx)         renderer: microphone, playback, lip sync, character, buttons
  conversation controller (turn state machine)
            <----- Node IPC channel, typed messages, binary audio ----->
```

- The host is plain Node. It owns the agent session and the speech models. Reason: the project has native modules (better-sqlite3,
  node-llama-cpp) built for Node, not for the Electron ABI. This decision is mine.
- The shell is thin: it shows the window, captures microphone audio, plays audio and draws the character. It has no agent logic.
- The host starts Electron with `--ozone-platform=x11` on Linux. Transport: child process IPC with `serialization: "advanced"`
  (typed arrays pass without JSON). This is my call; a builder may select another local transport with the same message protocol.
- Speech calls run off the main thread (worker thread or async API), so the event loop stays free for audio frames.
- When the shell exits or crashes, the host stops cleanly. When the host exits, the shell is closed.

### 7.2 Window and interaction

- Collapsed: round bubble, about 72 px face, bottom right corner of the primary display on first start. Position is remembered.
- Expanded: avatar card about 230 x 300 px, the 3 round buttons below it, the text area on its left side.
- The window is frameless, transparent, not in the task bar, always on top, on all workspaces.
- Drag on the avatar moves the window. A press with less than about 4 px of motion is a click (expand or collapse).
- The window keeps its bottom right corner fixed when it changes size, and it stays inside the display work area.
- Buttons: icons drawn as SVG (not emoji), with tooltips and visible focus and hover states.
  - Mute microphone: toggle. Muted = microphone stream closed, button shown red. She can still finish her answer.
  - Show conversation: toggle a scrollable text panel with all messages of this conversation (user and avatar), selectable text.
  - Finish conversation: stops speech and the running turn, saves history, closes the window, `pa avatar` exits with code 0.
- Speech bubble (when the conversation panel is closed): shows the answer text. It stays for the full answer and grows as the
  sentences arrive. It hides a short time after she finished speaking. It shows also tool activity ("Working: <tool name>").
- Avatar states, visible as glow colour and face expression: idle, listening, thinking/working, speaking, muted, error.
- Errors (no microphone, model download failed, backend error) are shown in the bubble in plain words, and logged.

### 7.3 Conversation flow

1. Expanded and not muted: renderer sends 16 kHz mono frames to the host. Host runs VAD.
2. Speech start -> state "listening". Speech end is declared after `endOfSpeechSilenceMs` (default 700) of silence.
3. STT on the segment. Empty or very short text is ignored.
4. Merge rule: when the user speaks again before her first audio of the answer starts, the running turn is cancelled and the new
   text is appended to the previous text. One merged message goes to the agent. This solves the "pause splits the sentence" problem.
5. The agent turn runs through `AgentBackend.runTurn()` with session key `avatar--default`. Events:
   `text_delta` -> sentence splitter -> TTS queue; `tool_start` / `tool_progress` -> state "working" + bubble text.
6. Each finished sentence is cleaned for speech (no markdown, code, URLs, emoji), synthesized, and sent to the renderer, which plays
   the chunks in order with no gaps. The mouth follows the played audio.
   The merge rule applies only before the first tool of the turn starts. After that, new speech is a follow-up message (step 8).
7. Barge-in while she speaks: VAD reports speech for `bargeInMs` (default 250) -> playback stops at once and the TTS queue is
   cleared, state "listening". The turn is interrupted, and the new user text goes to the agent as the next message.
8. Speech while she works with tools (she is silent): nothing is stopped on sound alone. Only when the utterance is complete and
   STT gives real text, the turn is interrupted and the text is sent as the next message. Noise thus cannot stop a long task.
9. Collapse during an answer: playback stops and the turn is interrupted. Microphone closes.

Interrupt, not kill: an interrupted turn stays in the agent session with the tool calls that are already complete. The agent then
sees what it has done and does not do it again. `AgentBackend` gets an optional interrupt path for this. The next turn must not
fail or lose history.

Agent speed (largest work item):
- Claude backend, avatar only: one long-lived SDK session in streaming-input mode for the full conversation, with partial messages
  on. No new process per turn. Interrupt uses the SDK interrupt of this session. Other modes (terminal, daemon) do not change.
- Codex backend, version 1: works, but she starts to speak only when the full answer is complete, and interrupt = abort of the
  turn. Real streaming for Codex is a later step.
- `avatar.model` selects the model for this mode. `null` = the same model as the assistant.

Voice style: the agent gets an added instruction for this mode - answer in the language of the user (Czech or English), spoken
style, short sentences, no markdown or lists, say first in one short sentence what she will do before long tool work. The builder
selects the way to pass it for each backend (system prompt addition where possible).

Language per sentence for TTS: `avatar.language` = `auto` (default), `cs` or `en`. In `auto`, a simple text check selects `cs` or
`en` for each sentence. STT needs no language setting (the model is multilingual).

### 7.4 History

- The agent session `avatar--default` holds one conversation. All turns between start and "finish" are in it (normal session rules).
- The avatar keeps its own log of exchanges (user text + final answer text) in `<dataDir>/avatar/history.jsonl`.
- On `pa avatar` start: the agent session is cleared, and the last `avatar.historyExchanges` (default 10) exchanges from the log are
  given to the agent as context with the first user message. The conversation panel shows them greyed as "earlier".
- `historyExchanges: 0` = no context, empty panel.
- The window closed in another way (crash, Ctrl+C in the terminal) acts as "finish".

### 7.5 Character

- Built-in character "light brown hair, red dress" (number 7 of the prototype gallery): vector portrait, upper and lower lip,
  teeth, tongue, blinking eyes, brows, small head motion, breathing.
- Mouth: two parameters from the played audio - open (low band energy) and wide (high band energy), smoothed. The user accepted the
  prototype quality for Czech.
- A character is a module behind one interface (draw, set mouth, set state, tick). The other gallery variants are parameter sets of
  the same drawing (hair style and colours, eyes, glasses, outfit). `avatar.character` selects one; default `brown-red-dress`.

### 7.6 Models and optional parts

- Models directory: `<dataDir>/models` (default `~/.personal-assistant/data/models`), setting `avatar.modelsDir` overrides.
- First start: `pa avatar` downloads the 3 models (about 780 MB) with progress in the terminal and in the bubble. Downloads are
  pinned to fixed URLs with SHA-256 check, resume after failure, and unpack to a temporary name first.
- `electron` and `sherpa-onnx-node` are not in `package.json` (npm installs optional dependencies by default, which would cost
  each user some hundred MB). On first start, `pa avatar` asks for confirmation and installs pinned versions into
  `<dataDir>/avatar/runtime` with npm, then loads them from there. No network or no confirmation = clear message, non-zero exit.
- Models load on the first expand. After `avatar.unloadAfterIdleMinutes` (default 10) in the collapsed state they are released.

### 7.7 Configuration (`avatar` section in `settings.json`, Zod schema in `core/types.ts`)

| Key | Default | Meaning |
|---|---|---|
| `language` | `"auto"` | `auto`, `cs`, `en` - language of speech output |
| `voice` | `0` | Supertonic voice id 0-9 |
| `speed` | `1.05` | Speech speed |
| `character` | `"brown-red-dress"` | Built-in character variant |
| `historyExchanges` | `10` | Exchanges from the last conversation given as context; 0 = fresh |
| `modelsDir` | `null` | `null` = `<dataDir>/models` |
| `endOfSpeechSilenceMs` | `700` | Silence that ends the user turn |
| `bargeInMs` | `250` | User speech needed to stop her answer |
| `unloadAfterIdleMinutes` | `10` | Release models after this time collapsed |
| `threads` | `4` | CPU threads for the speech models |
| `model` | `null` | Agent model for avatar mode; `null` = `agent.model` |

### 7.8 Security

- Renderer: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, a preload script with a narrow typed API, a strict
  Content Security Policy, local files only, navigation and new windows blocked. Permission handler allows only `media`.
- The agent runs with the same options as terminal mode. No new tool permissions.
- Text from STT is user input, the same trust level as typed terminal input. Risk to state in the docs: any voice near the
  microphone can give commands while she is expanded and not muted.
- Audio is not stored. Only text goes to the session, the history log and the daily audit log (existing redaction applies).

### 7.9 Code layout

- New directory `src/avatar/`: host entry, conversation controller (pure state machine), sentence splitter and speech text cleaner,
  speech interfaces (`SttEngine`, `TtsEngine`, `Vad`) with the sherpa-onnx implementation, model download, history log, IPC protocol
  types, and `shell/` (Electron main, preload, renderer, character). Renderer assets must be copied to `dist` by the build.
- `cli.ts`: new command `avatar` + help text. `CLAUDE.md` and `README` updated.
- Session setup: reuse the terminal session factory with a session key parameter, not a copy.

### 7.10 Tests and acceptance

- Unit tests (vitest, co-located) for: controller state machine (merge rule, barge-in, collapse, mute, cancel), sentence splitter,
  speech text cleaner, language check, history log and context build, config schema, download verify and resume, IPC message types.
- Pipeline test without Electron: a WAV file -> VAD -> STT -> fake backend -> TTS, skipped when models are not installed.
- Shell smoke test: start Electron hidden or under Xvfb with a fake host, check that the page loads and states render.
- A debug flag feeds a WAV file in place of the microphone, for repeatable end-to-end runs.
- Live acceptance by the user on Ubuntu GNOME Wayland:
  1. `pa avatar` shows the bubble on top of all windows; drag moves it; position is remembered.
  2. Click expands; the 3 buttons work as described; click on the avatar collapses.
  3. A Czech question and an English question get spoken answers in the same language, with full text in the bubble.
  4. A question that needs a tool (for example "what is in my workspace folder") works and shows "working".
  5. Speech during her answer stops her within about 0.3 s. She does not stop from her own voice on laptop speakers.
  6. Collapsed or muted: no reaction to speech.
  7. Finish, then start again: she knows the last conversation. With `historyExchanges: 0` she does not.
  8. Delay from end of user speech to her first audio, for a simple question, is measured and logged per turn (STT, agent first
     sentence, TTS). Target with the Claude backend: under 3 s total, with STT + TTS part under 1.5 s. This is a target to
     measure and report, not a pass/fail gate, because the agent part depends on model and tools.

## 8. Left to the builder

- Exact IPC message set and transport details, worker thread or async speech calls.
- The exact SDK calls for the long-lived session and interrupt, and how a partial answer is stored.
- How the voice style instruction and the history context are passed for each backend.
- Exact text of the voice style instruction and of user-visible messages (Czech/English follows the existing template language).
- Layout details and pixel sizes, within the reference images in `/mnt/data/knowhow/AI/ai_avatar`.
- VAD thresholds and timing defaults can be tuned from live tests.

## 9. Decisions and who made them

- User: approach A; Czech and English; prototype first; voice 0; models in `~/.personal-assistant/data/models`; listen only when
  expanded; text must stay for the full answer; upper and lower lip; character 6 with red dress; history of 10 exchanges,
  configurable, 0 = fresh.
- Claude (proposals, open to correction): host/shell process split; Electron on XWayland; own session key `avatar--default` and own
  history log; merge rule and timing defaults; interrupt rules for speaking and working; long-lived Claude
  session for the avatar only; Codex without sentence streaming in version 1; `avatar.model`; collapse interrupts the answer;
  unload of models after 10 minutes; on-demand install of Electron and the speech library; non-goals list; security settings;
  all settings names.
