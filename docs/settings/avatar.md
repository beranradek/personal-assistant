# Avatar mode

`pa avatar` starts a live voice conversation with the assistant. An animated avatar floats on the desktop, always on top.
You speak Czech or English, and she answers with voice and mouth motion.

```
microphone -> Electron window ("shell") -> Node "host": VAD -> speech to text -> agent -> text to speech -> shell -> loudspeaker
```

Speech runs on your computer (sherpa-onnx: Silero VAD, Parakeet TDT v3 for speech to text, Supertonic 3 for text to speech).
No audio leaves the computer and no audio is stored. The agent uses the configured backend (Claude or Codex subscription).

## 1. Setup

Necessary: Node.js 22+, the `pa` command (`npm run build && npm link`), a desktop session, a microphone and a loudspeaker.

1. Run `pa avatar`.
2. First start only: `pa avatar` asks before it installs Electron and the speech library with `npm` into
   `<dataDir>/avatar/runtime` (about 400 MB). These two packages are not in `package.json`.
3. First start only: it downloads the speech models into `<dataDir>/models` (about 620 MB). An interrupted download continues
   at the next start.
4. The avatar appears as a small bubble. Click it to open it.

`<dataDir>` is `~/.personal-assistant/data` by default.

### Ubuntu 24.04 and later: AppArmor

AppArmor can block the sandbox of Electron (unprivileged user namespaces). Then the window does not start, and `pa avatar` prints
the cause and the two commands that correct it, with the correct path for your computer. Run them one time (they need `sudo`):

```bash
sudo tee /etc/apparmor.d/pa-avatar-electron >/dev/null <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>
profile pa-avatar-electron "<dataDir>/avatar/runtime/node_modules/electron/dist/electron" flags=(unconfined) {
  userns,
  include if exists <local/pa-avatar-electron>
}
PROFILE
sudo apparmor_parser -r /etc/apparmor.d/pa-avatar-electron
```

Replace `<dataDir>` with the full path (no `~`). The profile permits the sandbox for this one program only, the same way Ubuntu
does it for Chrome. `pa avatar` does not use `--no-sandbox`, because that switches off the Chromium sandbox.

### Other notes for Linux

- GNOME on Wayland: the window runs through XWayland, because only this lets it stay on top and keep its position.

## 2. Use

- Click the bubble to open it. She listens only when she is open and the microphone is not muted.
- Speak Czech or English. Speak during her answer to stop her.
- Three buttons under the avatar: mute microphone, show conversation (text), finish conversation.
- The conversation panel has a text input at the bottom: type what is hard to say (a URL, a name) and press Enter.
  She answers a typed message like a spoken one. It works also with a muted microphone.
- Drag the avatar to move it. The position is remembered.
- She uses the same workspace, memory, MCP servers, skills and security rules as terminal mode.

Caution: any voice near the microphone can give commands while she is open and not muted. Mute or close her when you do not use
her.

## 3. Configuration

Section `avatar` of `~/.personal-assistant/settings.json`. The file is read at start: stop `pa avatar` and start it again after
a change. All keys are optional.

```json
"avatar": {
  "character": "blonde-lace-top",
  "language": "auto",
  "voice": 0
}
```

| Key | Default | Meaning |
|---|---|---|
| `language` | `"auto"` | Speech output language: `auto` (Czech or English for each sentence), `cs`, `en` |
| `voice` | `0` | Voice id 0-9 |
| `speed` | `1.05` | Speech speed, 0.5-2 |
| `character` | `"brown-red-dress"` | Visual representation, see below |
| `historyExchanges` | `10` | Exchanges of the last conversation that she knows at the start. `0` = fresh start |
| `model` | `null` | Agent model for avatar mode. `null` = `agent.model` |
| `modelsDir` | `null` | Speech models directory. `null` = `<dataDir>/models` |
| `endOfSpeechSilenceMs` | `700` | Silence that ends your turn (200-5000) |
| `bargeInMs` | `250` | Length of your speech that stops her answer (50-5000) |
| `unloadAfterIdleMinutes` | `10` | Speech models are released after this time in the closed state |
| `threads` | `4` | CPU threads for the speech models (1-32) |

### Characters

| `character` | Drawing |
|---|---|
| `brown-red-dress` (default), `blonde-red-dress`, `brunette-navy-blazer`, `redhead-green-top`, `dark-white-blouse`, `blonde-blue-suit`, `brown-yellow-sweater` | Simple drawing: mouth motion, blink, light head motion |
| `blonde-lace-top` | Detailed drawing with more motion: head and hair sway, eye motion, brows, breathing, earrings and necklace |

An unknown id gives the default character.

## 4. Files

| Path | Content |
|---|---|
| `<dataDir>/avatar/runtime/` | Electron and sherpa-onnx (installed at the first start) |
| `<dataDir>/models/` | Speech models |
| `<dataDir>/avatar/history.jsonl` | Text of the conversations (source of `historyExchanges`) |
| `<dataDir>/avatar/state.json` | Window position |

To install the runtime or the models again, delete the related directory and start `pa avatar`.

## 5. Troubleshooting

| Symptom | Cause and correction |
|---|---|
| "The avatar window could not start: the system does not let Electron use its sandbox" | AppArmor, see section 1 |
| "The avatar window could not start or stopped with an error" | Read the Electron error lines below the message |
| "Checksum mismatch for model ..." | A damaged download. Start `pa avatar` again |
| She does not hear you | Open the bubble, look at the mute button, and check the input device of the system |
| She starts to speak late | With the Codex backend she speaks only when the full answer is complete |
