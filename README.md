# Personal Assistant

A secured, sandboxed personal assistant with pluggable agent backends:

- **Claude** via the Claude Agent SDK (commonly paired with Claude Code CLI)
- **OpenAI Codex** via `@openai/codex-sdk` (alternative to Claude Code)

Runs as a standalone terminal or as a headless daemon with Telegram and Slack adapters.

## Prerequisites

- **Node.js 22+**
- Choose an agent backend:
  - **Claude backend:** Claude Code CLI authenticated via `claude login` or an Anthropic API key
  - **Codex backend:** OpenAI API key + Codex CLI (see [docs/settings/openai_codex_agent.md](docs/settings/openai_codex_agent.md))

### Anthropic usage note (third-party harnesses)

Anthropic does not support using monthly Claude subscription limits for third-party harnesses that heavily and regularly use their servers (this project falls into that category when used as an always-on assistant). Use an **Anthropic API key** or enable **token extra usage** for your account.

Anthropic's official statement:

> You’ll no longer be able to use your Claude subscription limits for third-party harnesses including OpenClaw. Instead, using these harnesses will require extra usage. Your subscription usage still covers all Claude products, including Claude Code and Claude Cowork (their usage is preferred). To keep using third-party harnesses with your Claude login, an admin/you will need to enable extra usage for your account.

## Installation

```bash
git clone <repo-url> personal-assistant
cd personal-assistant
npm install
npm run build
npm link
```

This installs the `pa` command globally.

To uninstall:

```bash
npm unlink -g personal-assistant
```

## Quick Start

```bash
pa init                  # Create default config at ~/.personal-assistant/settings.json
pa terminal              # Start interactive terminal mode
pa daemon                # Start headless daemon mode
pa --config <path> ...   # Use a custom settings.json location
```

#### Running as a systemd user service

Create the service unit:

```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/pa-daemon.service << 'EOF'
[Unit]
Description=Personal Assistant Daemon
After=network.target

[Service]
Environment=PATH=/home/<user>/.nvm/versions/node/v24.14.0/bin:/usr/local/bin:/usr/bin:/bin
EnvironmentFile=-%h/.personal-assistant/.env
ExecStart=/home/<user>/.nvm/versions/node/v24.14.0/bin/pa daemon
Restart=on-failure
RestartSec=10

[Install]
WantedBy=default.target
EOF
```

Adjust the `PATH` and `ExecStart` paths to match your Node.js installation. The `EnvironmentFile` line loads API keys from `~/.personal-assistant/.env` (the `-` prefix means the service still starts if the file is missing).

Create the env file for secrets that the daemon needs at runtime:

```bash
cat > ~/.personal-assistant/.env << 'EOF'
# Format: KEY=value (no quotes, no "export" prefix)
OPENAI_API_KEY=sk-...
EOF
chmod 600 ~/.personal-assistant/.env
```

Enable and start:

```bash
systemctl --user daemon-reload
systemctl --user enable --now pa-daemon
```

Logs can be observed via `journalctl --user -u pa-daemon -n 100 --no-pager`, or precisely:
`journalctl --user -u pa-daemon --since "24 hours ago" --no-pager -o cat | grep -E "ERROR|FATAL|Unhandled|uncaughtException|UnhandledPromiseRejection" -A 15 -B 3` 

#### Optional: resource caps for small VPS hosts

If the daemon runs on a small machine such as Hetzner CAX11 (`2 vCPU / 4 GB RAM`), CPU-heavy repo commands like `pnpm test` / `pnpm lint` can oversubscribe the box and destabilize agent sessions. A workspace helper is available to install central caps for `pa-daemon.service`:

```bash
cd ~/.personal-assistant/workspace
NODE_MAX_CPUS=1 NODE_MAX_OLD_SPACE_MIB=1536 MEMORY_HIGH=2500M MEMORY_MAX=3200M scripts/install-pa-daemon-resource-caps.sh
systemctl --user daemon-reload
systemctl --user restart pa-daemon
systemctl --user status pa-daemon --no-pager
scripts/check-pa-daemon-resource-caps.sh
```

This installs:

- `taskset` wrappers for `node`, `npm`, `npx`, and `pnpm`
- `UV_THREADPOOL_SIZE`, `npm_config_jobs`, and `VITEST_MAX_WORKERS`
- `NODE_OPTIONS=--max-old-space-size=...` for a per-process Node/V8 heap cap
- `BASH_ENV` / `ENV` plus login-shell bootstrap so the cap also applies inside `bash -lc`
- a systemd drop-in with `CPUQuota`, `MemoryHigh`, `MemoryMax`, `MemorySwapMax`, `TasksMax`, and `Nice`

Start conservative on CAX11 with `NODE_MAX_CPUS=1`, then raise to `2` only if the daemon stays stable and the workload is still too slow.

To remove the caps again:

```bash
cd ~/.personal-assistant/workspace
scripts/uninstall-pa-daemon-resource-caps.sh
systemctl --user daemon-reload
systemctl --user restart pa-daemon
```

#### Optional: codex watchdog (stale process reaper)

`config.codex.turnTimeoutMs` bounds a codex turn's wall-clock time, but it's a timer inside pa-daemon's own Node event loop — it can itself be delayed if the daemon is starved by the exact RAM/CPU exhaustion it's meant to guard against. `scripts/codex-watchdog.sh` is an OS-level backstop, installed as a separate systemd `--user` timer, that reaps stale `codex exec` process trees and orphaned `mcpServers` child processes purely from `/proc` — it keeps working even if pa-daemon is fully wedged.

```bash
mkdir -p ~/.personal-assistant/bin
cp scripts/codex-watchdog.sh ~/.personal-assistant/bin/
cp deploy/systemd/codex-watchdog.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now codex-watchdog.timer
```

See [docs/settings/openai_codex_agent.md](docs/settings/openai_codex_agent.md#codex-watchdog-stale-process-reaper) for how it derives its thresholds, what it does and doesn't cover, and dry-run/logging details.

### Terminal Mode

Interactive terminal for direct conversation. Type messages and get responses. Press `Ctrl+C` to exit.

### Daemon Mode

Headless mode with adapters and heartbeats (periodic checking of reminders, processes, tasks to be completed etc.). The daemon starts enabled adapters (Telegram/Slack), the heartbeat scheduler, and processes messages through a serialized queue.

### Avatar Mode

`pa avatar` starts a live voice conversation with the assistant. An animated avatar floats on the desktop, always on top.

- Click the bubble to open it. She listens only when she is open and the microphone is not muted.
- Speak Czech or English. She answers with voice and mouth motion. Speak during her answer to stop her.
- Three buttons under the avatar: mute microphone, show conversation (text), finish conversation.
- The conversation panel has a text input at the bottom: type what is hard to say (a URL, a name) and press Enter.
  She answers a typed message like a spoken one. It works also with a muted microphone.
- Drag the avatar to move it. The position is remembered.
- She uses the same workspace, memory, MCP servers, skills and security rules as terminal mode.

First start: `pa avatar` asks before it installs Electron and the speech library into `<dataDir>/avatar/runtime` (about 400 MB),
and it downloads the speech models into `<dataDir>/models` (about 620 MB). Speech runs on your computer (sherpa-onnx: Parakeet
TDT v3 for speech to text, Supertonic 3 for text to speech, Silero VAD). No audio leaves the computer and no audio is stored.
The agent uses the configured backend (Claude or Codex subscription).

Settings (`avatar` section of `settings.json`):

| Key | Default | Meaning |
|---|---|---|
| `language` | `"auto"` | Speech output language: `auto`, `cs`, `en` |
| `voice` | `0` | Voice id 0-9 |
| `speed` | `1.05` | Speech speed |
| `character` | `"brown-red-dress"` | `blonde-red-dress`, `brunette-navy-blazer`, `redhead-green-top`, `dark-white-blouse`, `blonde-blue-suit`, `brown-yellow-sweater`, `brown-red-dress` (simple drawing); `blonde-lace-top` (detailed drawing with more motion) |
| `historyExchanges` | `10` | Exchanges of the last conversation that she knows at the start. `0` = fresh start |
| `model` | `null` | Agent model for avatar mode. `null` = `agent.model` |
| `modelsDir` | `null` | Speech models directory. `null` = `<dataDir>/models` |
| `endOfSpeechSilenceMs` | `700` | Silence that ends your turn |
| `bargeInMs` | `250` | Length of your speech that stops her answer |
| `unloadAfterIdleMinutes` | `10` | Speech models are released after this time in the closed state |
| `threads` | `4` | CPU threads for the speech models |

Notes:

- Linux with GNOME on Wayland: the window runs through XWayland, because only this lets it stay on top.
- Any voice near the microphone can give commands while she is open and not muted. Mute or close her when you do not use her.
- With the Codex backend she starts to speak only when the full answer is complete.

## Configuration

Run `pa init` to create a default `~/.personal-assistant/settings.json`. Edit it to customize your setup. The file is loaded at startup and not hot-reloaded. Override the location with `--config <path>` or the `PA_CONFIG` env var. `PA_CONFIG` contains only the path to the directory holding `settings.json` (for example `PA_CONFIG=/srv/pa-config`); it is not a JSON value and must not contain credentials.

### Setup guides

- OpenAI Codex agent backend (alternative to Claude Code): [docs/settings/openai_codex_agent.md](docs/settings/openai_codex_agent.md)
- Claude Code companion mode (installation and direct launch): [docs/settings/claude_code_companion.md](docs/settings/claude_code_companion.md)
- Claude Code remote session (talk to a live laptop session from Telegram): [docs/settings/claude_code_remote_session.md](docs/settings/claude_code_remote_session.md)
- Claude Code remote session over Slack DM (`/cc`): [docs/settings/claude_code_remote_slack.md](docs/settings/claude_code_remote_slack.md)
- Google integrations (Gmail + Calendar): [docs/settings/google_integrations.md](docs/settings/google_integrations.md)
  - Gmail unreads: categorized unread email overview with multi-account support
- Slack integration (unread messages feed): [docs/settings/slack_integration.md](docs/settings/slack_integration.md)
  - Copy and use [src/templates/skills/integrations/SKILL.md](src/templates/skills/integrations/SKILL.md) so the assistant knows how to use these services
- Tmux agent sessions (optional, run project coding agents from the assistant): [docs/settings/tmux_agents.md](docs/settings/tmux_agents.md)
  - `pa agents-view` shows the assistant and its agent sessions side by side in your tmux
- Telegram adapter: [docs/settings/telegram_configuration.md](docs/settings/telegram_configuration.md)
- Slack adapter (bidirectional chat): [docs/settings/slack_configuration.md](docs/settings/slack_configuration.md)
- GitHub Webhook adapter: [docs/settings/github_webhook_configuration.md](docs/settings/github_webhook_configuration.md)

### Claude Code companion mode

For the concise setup, direct-launch, and security-boundary guide, see
[`docs/settings/claude_code_companion.md`](docs/settings/claude_code_companion.md).

Companion sessions share PA's memory, cron, process, habit and integration capabilities, but they do not share PA chat
sessions, compaction, audit/reflection lifecycle. Cron jobs still require the daemon to be running to fire.

Remote mode (optional): you can attach a Telegram chat to a live Claude Code session on your laptop and talk to it from your
phone. It uses a separate Telegram bot and hooks (not Claude Code Channels). It is off by default
(`claudeCode.remote.enabled`). Setup: `npm run build` and `npm link` (this installs the `pa-remote-hook` bin), then
`pa init --claude-code` and `pa init --claude-remote`. See [`docs/settings/claude_code_remote_session.md`](docs/settings/claude_code_remote_session.md). The same works from a Slack DM with the `/cc` command (DM only, allowlist): see
[`docs/settings/claude_code_remote_slack.md`](docs/settings/claude_code_remote_slack.md).

### Key Sections

**security** - Command allowlist, workspace path, allowed directories:
```json
{
  "security": {
    "allowedCommands": ["ls", "cat", "grep", "node", "npm", "git"],
    "scriptContentPolicy": { "enabled": true },
    "workspace": "~/.personal-assistant/workspace",
    "dataDir": "~/.personal-assistant/data"
  }
}
```

**adapters.telegram** - Telegram bot configuration:
```json
{
  "adapters": {
    "telegram": {
      "enabled": true,
      "botToken": "YOUR_BOT_TOKEN",
      "allowedUserIds": [123456789],
      "mode": "polling",
      "audio": {
        "enabled": true,
        "sttModel": "whisper-1",
        "sttLanguage": "cs",
        "ttsModel": "gpt-4o-mini-tts",
        "ttsVoice": "nova",
        "ttsFormat": "opus",
        "ttsSpeed": 1.0
      }
    }
  }
}
```
Audio messages require `OPENAI_API_KEY` in the environment. Voice options include `alloy`, `ash`, `echo`, `fable`, `onyx`, `nova`, `shimmer`.

**adapters.slack** - Slack bot configuration (socket mode):
```json
{
  "adapters": {
    "slack": {
      "enabled": true,
      "botToken": "xoxb-...",
      "appToken": "xapp-...",
      "socketMode": true
    }
  }
}
```

**adapters.githubWebhook** - GitHub Webhook trigger (recommended behind HTTPS reverse proxy):
```json
{
  "adapters": {
    "githubWebhook": {
      "enabled": true,
      "bind": "127.0.0.1",
      "port": 19210,
      "path": "/personal-assistant/github/webhook",
      "botLogin": "your-bot-login",
      "secretEnvVar": "PA_GITHUB_WEBHOOK_SECRET"
    }
  }
}
```
Set the secret in `~/.personal-assistant/.env`:
```bash
PA_GITHUB_WEBHOOK_SECRET=...
```
See [docs/settings/github_webhook_configuration.md](docs/settings/github_webhook_configuration.md) for full setup (reverse proxy, webhook events, and `gh` authentication).
Recommended: keep target repos checked out under `~/.personal-assistant/workspace/dev/` so the agent can work on issues quickly.

**heartbeat** - Periodic check schedule:
```json
{
  "heartbeat": {
    "enabled": true,
    "intervalMinutes": 30,
    "activeHours": "8-21",
    "deliverTo": "last"
  }
}
```

**mcpServers** - Additional MCP servers to make available to the agent:
```json
{
  "mcpServers": {
    "my-server": {
      "command": "node",
      "args": ["path/to/server.js"]
    }
  }
}
```

## Workspace Files

The agent's workspace lives at `~/.personal-assistant/workspace/` and contains:

| File | Purpose |
|------|---------|
| `AGENTS.md` | Agent behavior rules and tool instructions |
| `SOUL.md` | Personality and identity |
| `USER.md` | User profile and preferences |
| `MEMORY.md` | Long-term memory (indexed for search) |
| `HEARTBEAT.md` | Periodic check instructions |
| `daily/` | Audit logs (YYYY-MM-DD.jsonl) |
| `.claude/skills/` | Agent-created skills |

These files are seeded from templates on first run. Edit them to customize the assistant's behavior.

For a full description of all memory systems (semantic, episodic, audit log, sessions, reflections), see [docs/agent-memory.md](docs/agent-memory.md).

## Security Model

Three layers of defense:

1. **SDK Sandbox** - Claude Agent SDK sandbox mode restricts the agent's environment
2. **Filesystem Permissions** - Agent restricted to workspace directory, with configurable additional read/write directories
3. **Bash Command Hook** - Every shell command is validated against the allowlist in `settings.json`, with path validation ensuring all file operations stay within the allowed directories

The agent cannot modify its own source code or configuration.

## Conversation History

The assistant remembers previous messages within a session using the SDK's built-in session resumption.
Each adapter/user/thread gets an independent conversation.
The SDK auto-compacts old context when the context window fills up.

Type `/clear` (in terminal, Telegram, or Slack) to reset the conversation and start fresh.

## Agent Tools

See [docs/agent-tools.md](docs/agent-tools.md) for the full tool reference, including memory tools, assistant tools, and the complete Claude Code and Codex backend tool sets.

## Skills

The agent can create and use `.claude/skills/` in its workspace.
Skills are markdown files that describe reusable workflows (know-hows). 
The agent can create new skills when it discovers useful patterns.

## Development

```bash
npm run terminal      # Run terminal mode directly (via tsx, no build needed)
npm run daemon        # Run daemon mode directly (via tsx)
npm test              # Run tests (vitest watch mode)
npm run test:coverage # Run tests with coverage
npm run build         # TypeScript compilation + template copy
npm run episode-eval  # Run episodic eval and print human-readable report
npm run episode-eval:json # Run episodic eval and print JSON report for CI/gates
npm run episode-eval:artifact # Run episodic eval and write ./tmp/episode-eval-report.json
npm run episode-eval:summary # Render markdown summary from ./tmp/episode-eval-report.json
npm run episode-eval:gate # Build, emit JSON artifact, and fail on eval regressions
```

`episode-eval`, `episode-eval:json`, and `episode-eval:artifact` read `dist/cli.js`, so run `npm run build` first on a clean checkout.
`episode-eval:summary` expects an existing report artifact. By default it reads `./tmp/episode-eval-report.json`, but it also respects `EPISODE_EVAL_OUTPUT_PATH=/path/report.json` so it can follow custom `episode-eval:gate` output paths.
`episode-eval:gate` runs the build for you and supports overriding the artifact path with `EPISODE_EVAL_OUTPUT_PATH=/path/report.json`.
GitHub Actions workflow `.github/workflows/episode-eval.yml` runs this gate on `push`, `pull_request`, and `workflow_dispatch` and uploads `tmp/episode-eval-report.json` as an artifact.
That artifact is the same JSON report emitted by `episode-eval:gate`, so it is the primary CI payload to inspect when the gate fails. The workflow also renders a short markdown summary into the GitHub Actions job summary for faster triage.

## License

MIT
