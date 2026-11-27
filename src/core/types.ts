import { z } from "zod";

// ---------------------------------------------------------------------------
// Config – Zod schema for runtime validation + inferred TypeScript type
// ---------------------------------------------------------------------------

export const SecurityConfigSchema = z.object({
  allowedCommands: z.array(z.string()),
  commandsNeedingExtraValidation: z.array(z.string()),
  allowSudo: z.boolean().default(false),
  workspace: z.string(),
  dataDir: z.string(),
  additionalReadDirs: z.array(z.string()),
  additionalWriteDirs: z.array(z.string()),
  scriptContentPolicy: z
    .object({
      enabled: z.boolean().default(true),
      maxBytes: z.number().int().positive().default(200_000),
      denyStdinExecution: z.boolean().default(true),
      denyMissingScriptFile: z.boolean().default(true),
      scanInline: z.boolean().default(true),
    })
    .default(() => ({
      enabled: true,
      maxBytes: 200_000,
      denyStdinExecution: true,
      denyMissingScriptFile: true,
      scanInline: true,
    })),
});

export const TelegramAudioConfigSchema = z.object({
  /** Enable speech-to-text for inbound audio and voice replies. */
  enabled: z.boolean().default(true),
  /** OpenAI model for speech-to-text (e.g. whisper-1, gpt-4o-mini-transcribe). */
  sttModel: z.string().default("whisper-1"),
  /** Language code for transcription (default: Czech). */
  sttLanguage: z.string().default("cs"),
  /** OpenAI model for text-to-speech (e.g. tts-1, gpt-4o-mini-tts). */
  ttsModel: z.string().default("gpt-4o-mini-tts"),
  /** OpenAI voice name (e.g. alloy, ash, echo, fable, onyx, nova, shimmer). */
  ttsVoice: z.string().default("nova"),
  /** Speech speed (0.25 to 4.0). */
  ttsSpeed: z.number().min(0.25).max(4).default(1.0),
  /** Output format for TTS (recommended: opus for Telegram voice). */
  ttsFormat: z.enum(["mp3", "opus", "aac", "flac", "wav", "pcm"]).default("opus"),
  /** Max Telegram audio size to download/transcribe. */
  maxInputSizeMb: z.number().int().positive().default(20),
  /** Optional OpenAI base URL override (host only, without /v1). */
  openaiBaseUrl: z.string().nullable().default(null),
  /** Timeout for OpenAI audio calls (ms). */
  timeoutMs: z.number().int().positive().default(30_000),
});

export const TelegramConfigSchema = z.object({
  enabled: z.boolean(),
  botToken: z.string(),
  allowedUserIds: z.array(z.number()),
  /** Transport mode (currently polling only). */
  mode: z.enum(["polling"]).default("polling"),
  audio: TelegramAudioConfigSchema.default(() => TelegramAudioConfigSchema.parse({})),
});

export const SlackConfigSchema = z.object({
  enabled: z.boolean(),
  botToken: z.string(),
  appToken: z.string(),
  allowedUserIds: z.array(z.string()),
  socketMode: z.boolean(),
});

export const GithubWebhookConfigSchema = z.object({
  enabled: z.boolean().default(false),
  /** Bind address for the webhook HTTP server. */
  bind: z.string().default("127.0.0.1"),
  /** Port for the webhook HTTP server. */
  port: z.number().int().positive().default(19210),
  /** URL path to receive GitHub webhooks on. */
  path: z.string().default("/personal-assistant/github/webhook"),
  /** GitHub login of the bot user (used for mention parsing and loop prevention). */
  botLogin: z.string().default(""),
  /** Env var name holding the GitHub webhook secret used for signature verification. */
  secretEnvVar: z.string().default("PA_GITHUB_WEBHOOK_SECRET"),
});

export const AdaptersConfigSchema = z.object({
  telegram: TelegramConfigSchema,
  slack: SlackConfigSchema,
  githubWebhook: GithubWebhookConfigSchema.default(() => GithubWebhookConfigSchema.parse({})),
});

export const HeartbeatGitSyncConfigSchema = z.object({
  enabled: z.boolean().default(true),
  remote: z.string().default("origin"),
});

export const HeartbeatConfigSchema = z.object({
  enabled: z.boolean(),
  intervalMinutes: z.number().int().positive(),
  activeHours: z.string(),
  morningHour: z.number().int().min(0).max(23).default(8),
  eveningHour: z.number().int().min(0).max(23).default(20),
  deliverTo: z.enum(["last", "telegram", "slack"]),
  stateDiffing: z.boolean().default(true),
  gitSync: HeartbeatGitSyncConfigSchema.default(() => HeartbeatGitSyncConfigSchema.parse({})),
});

export const RateLimiterConfigSchema = z.object({
  enabled: z.boolean().default(true),
  /** Duration of the sliding window in milliseconds. */
  windowMs: z.number().int().positive().default(60_000),
  /** Maximum number of requests allowed per user within the window. */
  maxRequests: z.number().int().positive().default(20),
});

export const GatewayConfigSchema = z.object({
  maxQueueSize: z.number().int().positive(),
  processingUpdateIntervalMs: z.number().int().positive().default(5000),
  workloadLockFiles: z.array(z.string()).default([]),
  rateLimiter: RateLimiterConfigSchema.default(() => RateLimiterConfigSchema.parse({})),
});

export const AgentConfigSchema = z.object({
  backend: z.enum(["claude", "codex"]).default("claude"),
  model: z.string().nullable(),
  maxTurns: z.number().int().positive(),
});

export const CodexConfigSchema = z.object({
  codexPath: z.string().nullable().default(null),
  apiKey: z.string().nullable().default(null),
  baseUrl: z.string().nullable().default(null),
  sandboxMode: z.enum(["read-only", "workspace-write", "danger-full-access"]).default("workspace-write"),
  approvalPolicy: z.enum(["never", "on-request", "on-failure", "untrusted"]).default("never"),
  networkAccess: z.boolean().default(true),
  reasoningEffort: z.enum(["minimal", "low", "medium", "high", "xhigh"]).nullable().default(null),
  skipGitRepoCheck: z.boolean().default(true),
  configOverrides: z.record(z.string(), z.unknown()).default({}),
  /** Port for the shared HTTP MCP server started by the daemon (Codex backend only). */
  httpMcpPort: z.number().int().positive().default(47392),
  /**
   * Wall-clock budget (ms) for a single turn (across all internal retries).
   * Once exceeded, the turn is aborted via AbortSignal instead of being
   * allowed to run indefinitely. Applies uniformly to every turn regardless
   * of source (heartbeat, Telegram, Slack, terminal) — set to null to disable.
   */
  turnTimeoutMs: z.number().int().positive().nullable().default(30 * 60 * 1000),
});

export const SessionConfigSchema = z.object({
  maxHistoryMessages: z.number().int().positive(),
  /**
   * Unified session key used across all adapters (Telegram/Slack/heartbeat/terminal).
   * This ensures a single continuous conversation history even when the channel changes.
   */
  unifiedSessionKey: z.string().min(1).default("user--default"),
  compactionEnabled: z.boolean(),
  summarizationEnabled: z.boolean().default(true),
  summarizationModel: z.string().default("claude-haiku-4-5-20251001"),
  preCompactionFlush: z.boolean().default(true),
});

export const HybridWeightsSchema = z.object({
  vector: z.number().min(0).max(1),
  keyword: z.number().min(0).max(1),
});

export const SearchConfigSchema = z.object({
  enabled: z.boolean(),
  hybridWeights: HybridWeightsSchema,
  minScore: z.number().min(0).max(1),
  maxResults: z.number().int().positive(),
  chunkTokens: z.number().int().positive(),
  chunkOverlap: z.number().int().nonnegative(),
  /** Maximum score boost added to results from recent files. Default: 0.1 */
  recencyBoost: z.number().min(0).max(1).default(0.1),
  /** Days for the recency boost to halve (exponential decay). Default: 7 */
  recencyHalfLifeDays: z.number().int().positive().default(7),
});

export const EmbeddingConfigSchema = z.object({
  /**
   * Load the embedding model on first use (search or indexing of changed files) instead of at
   * daemon startup. Saves the model's RAM while the daemon is idle. Default: true.
   */
  lazyLoad: z.boolean().default(true),
  /**
   * Unload the model after this many minutes without embedding work (0 = keep it loaded once
   * loaded). Only applies when lazyLoad is true. Default: 10.
   */
  idleUnloadMinutes: z.number().nonnegative().default(10),
  /**
   * Run the model in a separate worker process that exits when idle. Freeing the model inside the
   * main process leaves most of its memory allocated (measured: ~800 MiB stayed after unload),
   * a worker process returns all of it. Only applies when lazyLoad is true. Default: true.
   */
  isolate: z.boolean().default(true),
  /**
   * Embedding vector size of the configured model. Must be known without loading the model
   * (the vector table is created at startup). 768 = EmbeddingGemma-300M. Changing it for a
   * different model requires rebuilding vectors.db.
   */
  dimensions: z.number().int().positive().default(768),
  /** Model URI or file path for node-llama-cpp. Empty = built-in default (EmbeddingGemma-300M Q8_0). */
  model: z.string().default(""),
});

export const MemorySyncConfigSchema = z.object({
  /**
   * Background re-index period in minutes (0 = disabled). Only changed files (by size and mtime)
   * are re-embedded. Search also syncs changed files right before it runs. Default: 30.
   */
  intervalMinutes: z.number().nonnegative().default(30),
  /** Re-index (debounced) on every change in MEMORY.md and memory/. Wakes the model often. Default: false. */
  watch: z.boolean().default(false),
  /**
   * Minimum seconds between "sync changed files before search" checks. The check only compares
   * size and mtime of the knowledge files, so 0 (check on every search) is cheap. Default: 0.
   */
  beforeSearchMinIntervalSeconds: z.number().nonnegative().default(0),
});

export const MemoryConfigSchema = z.object({
  search: SearchConfigSchema,
  extraPaths: z.array(z.string()),
  indexDailyLogs: z.boolean().default(true),
  dailyLogRetentionDays: z.number().int().positive().default(90),
  embedding: EmbeddingConfigSchema.default(() => EmbeddingConfigSchema.parse({})),
  sync: MemorySyncConfigSchema.default(() => MemorySyncConfigSchema.parse({})),
});

export const McpServerConfigSchema = z.record(z.string(), z.unknown());

export const McpConfigSchema = z.object({
  httpServer: z.object({
    /** Start PA's localhost HTTP MCP service even when the active backend is not Codex. */
    enabled: z.boolean().default(false),
  }).default(() => ({ enabled: false })),
});

export const ReflectionConfigSchema = z.object({
  enabled: z.boolean().default(true),
  schedule: z.string().default("0 7 * * *"),
  maxDailyLogEntries: z.number().int().positive().default(500),
  episodeSignals: z.object({
    enabled: z.boolean().default(false),
    maxRecentEpisodes: z.number().int().positive().max(5000).default(200),
    maxTopItems: z.number().int().positive().max(20).default(3),
  }).default(() => ({
    enabled: false,
    maxRecentEpisodes: 200,
    maxTopItems: 3,
  })),
  weeklyEnabled: z.boolean().default(true),
  /** Cron expression for weekly synthesis. Default: Monday 7:05 AM (after daily reflection). */
  weeklySchedule: z.string().default("5 7 * * 1"),
  /**
   * Days after which daily reflection files are automatically deleted.
   * Daily files are cleaned up during the weekly synthesis run once they
   * exceed this age. Set to 0 to disable cleanup. Default: 21 days.
   */
  dailyRetentionDays: z.number().int().nonnegative().default(21),
});

export const IntegApiContentFilterConfigSchema = z.object({
  redactPatterns: z.array(z.string()).default([]),
  maxBodyLength: z.number().int().positive().default(50000),
});

export const IntegApiServiceConfigSchema = z.object({
  enabled: z.boolean().default(false),
  scopes: z.array(z.string()).default([]),
});

export const IntegApiGmailServiceConfigSchema = IntegApiServiceConfigSchema.extend({
  /** User's email addresses for TO/CC detection across Gmail accounts. */
  userEmails: z.array(z.string().email()).default([]),
});

export const IntegApiServicesConfigSchema = z.object({
  gmail: IntegApiGmailServiceConfigSchema.default(() => IntegApiGmailServiceConfigSchema.parse({})),
  calendar: IntegApiServiceConfigSchema.default(() => IntegApiServiceConfigSchema.parse({})),
  slack: IntegApiServiceConfigSchema.default(() => IntegApiServiceConfigSchema.parse({})),
});

export const IntegApiConfigSchema = z.object({
  enabled: z.boolean().default(false),
  port: z.number().int().positive().default(19100),
  bind: z.string().default("127.0.0.1"),
  inboundRateLimit: z.number().int().positive().default(100),
  /**
   * Start the integ-api child process on the first request and stop it after it is idle,
   * instead of keeping it running all the time. The daemon listens on `port` and forwards
   * connections to the child on an internal port, so clients do not change. Default: true.
   */
  lazyStart: z.object({
    enabled: z.boolean().default(true),
    /** Stop the child after this many minutes without open connections. Default: 15. */
    idleMinutes: z.number().positive().default(15),
  }).default(() => ({ enabled: true, idleMinutes: 15 })),
  contentFilter: IntegApiContentFilterConfigSchema.default(() =>
    IntegApiContentFilterConfigSchema.parse({}),
  ),
  services: IntegApiServicesConfigSchema.default(() => IntegApiServicesConfigSchema.parse({})),
});

export type IntegApiConfig = z.infer<typeof IntegApiConfigSchema>;

export const HabitPillarSchema = z.object({
  id: z.string(),
  label: z.string(),
  autoDetect: z.boolean().default(false),
  detectionCommand: z.string().optional(),
});

export const HabitsConfigSchema = z.object({
  enabled: z.boolean().default(false),
  pillars: z.array(HabitPillarSchema).default([]),
});

export const DraftsConfigSchema = z.object({
  enabled: z.boolean().default(false),
  ttlHours: z.number().int().positive().default(24),
  autoScan: z.boolean().default(false),
});

/** Optional tmux-backed project agent sessions (`agent_session_*` MCP tools). Disabled by default. */
export const TmuxAgentsConfigSchema = z.object({
  enabled: z.boolean().default(false),
  tmuxBinary: z.string().min(1).default("tmux"),
  /** "" = derived `<dataDir>/tmux-agents/tmux.sock`; otherwise an absolute path (below about 100 characters). */
  socketPath: z.string().default(""),
  sessionPrefix: z.literal("pa-").default("pa-"),
  /** Absolute directories where agents may start. Should lie OUTSIDE every directory the assistant can write. */
  allowedRoots: z.array(z.string()).default([]),
  /** Subset of allowedRoots that may lie under security.workspace or security.additionalWriteDirs. */
  trustedRoots: z.array(z.string()).default([]),
  enabledKinds: z.array(z.enum(["claude"])).default(["claude"]),
  /** Absolute path of the agent program per kind (`~` allowed in settings). Default: the kind's program from the PATH. */
  agentBinaries: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,31}$/), z.string().min(1)).default({}),
  allowPermissionBypass: z.boolean().default(false),
  allowAnswerPrompts: z.boolean().default(false),
  maxSessions: z.number().int().min(1).max(10).default(3),
  minStartIntervalMs: z.number().int().min(0).default(10_000),
  minSendIntervalMs: z.number().int().min(0).default(1_500),
  maxInputChars: z.number().int().min(1).max(20_000).default(4_000),
  defaultOutputLines: z.number().int().min(1).max(300).default(80),
  maxOutputLines: z.number().int().min(1).max(300).default(300),
  maxWaitMs: z.number().int().min(0).max(300_000).default(120_000),
  stopGraceMs: z.number().int().min(1_000).max(60_000).default(10_000),
  /** Stop idle sessions after this many minutes without input. 0 = off. */
  idleReapMinutes: z.number().int().min(0).default(0),
  envAllowlist: z.array(z.string().regex(/^[A-Z_][A-Z0-9_]*$/)).default([]),
});

export type TmuxAgentsConfig = z.infer<typeof TmuxAgentsConfigSchema>;

/** Slack specifics of the remote session communication. */
export const ClaudeCodeRemoteSlackConfigSchema = z.object({
  /** Edited progress message (tool lines) in Slack. Off: reactions only. */
  progress: z.boolean().default(false),
  /** Turn status reactions on the user's message. */
  reactions: z.boolean().default(true),
  /** `mrkdwn`: small markdown converter. `plain`: escaped text only. */
  format: z.enum(["mrkdwn", "plain"]).default("mrkdwn"),
});

/** Terminal window that shows a session started by `/cc new` (needs a display on the daemon host). */
export const ClaudeCodeRemoteTerminalConfigSchema = z.object({
  /** `auto`: first known terminal when a display exists. `none`: headless only. `custom`: `command`. */
  mode: z.enum(["auto", "none", "custom"]).default("auto"),
  /** Argv for `custom`. The element `{attach}` is replaced by the tmux attach command (several elements). */
  command: z.array(z.string().min(1)).optional(),
});

/** `/cc new` and `/cc exit`: sessions started by the daemon in tmux (own socket), shown in a terminal window. */
export const ClaudeCodeRemoteNewSessionConfigSchema = z.object({
  /** Separate opt-in: a chat message starts a session that may skip permission prompts. */
  enabled: z.boolean().default(false),
  /** Program and arguments (argv, no shell). `--name <label>` is added for the `claude` program when a label is given. */
  command: z.array(z.string().min(1)).min(1).default(["claude", "--dangerously-skip-permissions"]),
  /** Working directory. "" = `security.workspace` (of the host the daemon runs on). Chat text never sets it. */
  cwd: z.string().default(""),
  tmuxBinary: z.string().min(1).default("tmux"),
  maxSessions: z.number().int().min(1).max(10).default(3),
  minStartIntervalMs: z.number().int().min(0).default(10_000),
  /** How long `new` waits for the session to register (first hook poll). */
  registerTimeoutMs: z.number().int().min(1_000).default(45_000),
  /** How long `exit` waits after `/exit` before the tmux session is killed. */
  stopGraceMs: z.number().int().min(500).default(8_000),
  terminal: ClaudeCodeRemoteTerminalConfigSchema.default(() => ClaudeCodeRemoteTerminalConfigSchema.parse({})),
});

/** Remote interactive session communication (Telegram <-> live Claude Code session). */
export const ClaudeCodeRemoteConfigSchema = z.object({
  enabled: z.boolean().default(false),
  /** Detach the session after this many minutes without Telegram traffic. */
  idleDetachMinutes: z.number().int().positive().default(480),
  /** A forwarded message not taken by the session within this time gets a "not delivered" notice. */
  deliveryTimeoutMs: z.number().int().positive().default(20_000),
  /** Show progress (tool calls, assistant text) in one edited Telegram message. */
  progress: z.boolean().default(true),
  maxMessageChars: z.number().int().positive().default(4000),
  maxMessagesPerMinute: z.number().int().positive().default(20),
  /** Reserved: send reasoning text in progress. */
  reasoning: z.boolean().default(false),
  /** Channel used by MCP tools and `pa remote` without `channel`. Unset: telegram when enabled, else slack. */
  defaultChannel: z.enum(["telegram", "slack"]).optional(),
  slack: ClaudeCodeRemoteSlackConfigSchema.default(() => ClaudeCodeRemoteSlackConfigSchema.parse({})),
  newSession: ClaudeCodeRemoteNewSessionConfigSchema.default(() => ClaudeCodeRemoteNewSessionConfigSchema.parse({})),
});

export type ClaudeCodeRemoteNewSessionConfig = z.infer<typeof ClaudeCodeRemoteNewSessionConfigSchema>;

export const ClaudeCodeConfigSchema = z.object({
  remote: ClaudeCodeRemoteConfigSchema.default(() => ClaudeCodeRemoteConfigSchema.parse({})),
});

export type ClaudeCodeRemoteConfig = z.infer<typeof ClaudeCodeRemoteConfigSchema>;

export const AvatarConfigSchema = z.object({
  /** Language of speech output. "auto" selects Czech or English for each sentence. */
  language: z.enum(["auto", "cs", "en"]).default("auto"),
  /** Supertonic voice id. */
  voice: z.number().int().min(0).max(9).default(0),
  speed: z.number().min(0.5).max(2).default(1.05),
  /** Built-in character variant id. */
  character: z.string().min(1).default("brown-red-dress"),
  /** Exchanges of the last conversation given to the agent as context. 0 = always a fresh start. */
  historyExchanges: z.number().int().min(0).default(10),
  /** Speech models directory. null = <dataDir>/models. */
  modelsDir: z.string().nullable().default(null),
  /** Silence that ends the user turn. */
  endOfSpeechSilenceMs: z.number().int().min(200).max(5000).default(700),
  /** Continuous user speech that stops the spoken answer. */
  bargeInMs: z.number().int().min(50).max(5000).default(250),
  /** Release the speech models after this time in the collapsed state. */
  unloadAfterIdleMinutes: z.number().int().min(1).default(10),
  /** CPU threads for the speech models. */
  threads: z.number().int().min(1).max(32).default(4),
  /** Agent model for avatar mode. null = agent.model. */
  model: z.string().nullable().default(null),
});

export type AvatarConfig = z.infer<typeof AvatarConfigSchema>;

export const ConfigSchema = z.object({
  security: SecurityConfigSchema,
  adapters: AdaptersConfigSchema,
  heartbeat: HeartbeatConfigSchema,
  gateway: GatewayConfigSchema,
  agent: AgentConfigSchema,
  session: SessionConfigSchema,
  memory: MemoryConfigSchema,
  mcp: McpConfigSchema.default(() => ({ httpServer: { enabled: false } })),
  mcpServers: McpServerConfigSchema,
  codex: CodexConfigSchema,
  reflection: ReflectionConfigSchema.default(() => ReflectionConfigSchema.parse({})),
  integApi: IntegApiConfigSchema.default(() => IntegApiConfigSchema.parse({})),
  habits: HabitsConfigSchema.default(() => HabitsConfigSchema.parse({})),
  drafts: DraftsConfigSchema.default(() => DraftsConfigSchema.parse({})),
  tmuxAgents: TmuxAgentsConfigSchema.default(() => TmuxAgentsConfigSchema.parse({})),
  claudeCode: ClaudeCodeConfigSchema.default(() => ClaudeCodeConfigSchema.parse({})),
  avatar: AvatarConfigSchema.default(() => AvatarConfigSchema.parse({})),
});

export type Config = z.infer<typeof ConfigSchema>;

// ---------------------------------------------------------------------------
// Adapter types
// ---------------------------------------------------------------------------

/** Message flowing through the gateway between adapters and the agent. */
export interface AdapterMessage {
  /** Which adapter produced this message (e.g. "telegram", "slack", "terminal"). */
  source: string;
  /** Adapter-specific identifier for routing the response back. */
  sourceId: string;
  /** The user's text content. */
  text: string;
  /** Arbitrary adapter-specific metadata. */
  metadata?: Record<string, unknown>;
}

/** Adapter contract – every chat adapter must implement this. */
export interface Adapter {
  /** Human-readable adapter name (e.g. "telegram"). */
  name: string;
  /** Start listening for incoming messages. */
  start(): Promise<void>;
  /** Gracefully stop the adapter. */
  stop(): Promise<void>;
  /** Deliver a response back to the user via this adapter. */
  sendResponse(message: AdapterMessage): Promise<void>;

  /**
   * Create a processing message in the user's chat/thread.
   * Returns a platform-specific message ID for later updates.
   * Optional — only adapters that support streaming implement this.
   */
  createProcessingMessage?(
    sourceId: string,
    text: string,
    metadata?: Record<string, unknown>,
  ): Promise<string>;

  /**
   * Update an existing processing message with new content.
   * Optional — only adapters that support streaming implement this.
   */
  updateProcessingMessage?(
    sourceId: string,
    messageId: string,
    text: string,
    metadata?: Record<string, unknown>,
  ): Promise<void>;
}

// ---------------------------------------------------------------------------
// Memory / search types
// ---------------------------------------------------------------------------

/** A single result from hybrid (vector + keyword) search. */
export interface SearchResult {
  /** File path relative to workspace root. */
  path: string;
  /** The matching text snippet. */
  snippet: string;
  /** First line of the chunk in the source file. */
  startLine: number;
  /** Last line of the chunk in the source file. */
  endLine: number;
  /** Combined relevance score (0..1). */
  score: number;
}

// ---------------------------------------------------------------------------
// Heartbeat / system event types
// ---------------------------------------------------------------------------

/** An event produced by cron jobs or background exec completions. */
export interface SystemEvent {
  /** Discriminator for the event source. */
  type: "cron" | "exec" | "system";
  /** Human-readable description of the event. */
  text: string;
  /** ISO-8601 timestamp when the event was created. */
  timestamp: string;
}

// ---------------------------------------------------------------------------
// Cron types
// ---------------------------------------------------------------------------

/** Zod schema for cron schedule types. */
export const CronScheduleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cron"), expression: z.string().min(1), timezone: z.string().min(1).optional() }),
  z.object({ type: z.literal("oneshot"), iso: z.string().min(1) }),
  z.object({ type: z.literal("interval"), everyMs: z.number().int().positive() }),
]);

/** Supported schedule types for a cron job. */
export type CronSchedule = z.infer<typeof CronScheduleSchema>;

/** Zod schema for cron payload. */
export const CronPayloadSchema = z.object({
  text: z.string().min(1),
});

/** Payload delivered when a cron job fires. */
export type CronPayload = z.infer<typeof CronPayloadSchema>;

/** Zod schema for a persisted cron job. */
export const CronJobSchema = z.object({
  id: z.string(),
  label: z.string(),
  schedule: CronScheduleSchema,
  payload: CronPayloadSchema,
  createdAt: z.string(),
  lastFiredAt: z.string().nullable(),
  enabled: z.boolean(),
});

/** A persisted cron job (stored in cron-jobs.json). */
export type CronJob = z.infer<typeof CronJobSchema>;

// ---------------------------------------------------------------------------
// Exec / process types
// ---------------------------------------------------------------------------

/** Tracks a background process spawned by the exec tool. */
export interface ProcessSession {
  /** Process ID. */
  pid: number;
  /** The command that was executed. */
  command: string;
  /** Captured stdout + stderr (combined). */
  output: string;
  /** Exit code, or null if still running. */
  exitCode: number | null;
  /** ISO-8601 timestamp when the process was started. */
  startedAt: string;
  /** ISO-8601 timestamp when the process exited, or null. */
  exitedAt: string | null;
}

// ---------------------------------------------------------------------------
// Session types
// ---------------------------------------------------------------------------

/** Zod schema for a session message. */
export const SessionMessageSchema = z.object({
  role: z.enum(["user", "assistant", "tool_use", "tool_result", "compaction"]),
  content: z.string(),
  timestamp: z.string(),
  toolName: z.string().optional(),
  error: z.string().optional(),
});

/** A single message in a session transcript (JSONL). */
export type SessionMessage = z.infer<typeof SessionMessageSchema>;

// ---------------------------------------------------------------------------
// Audit log types
// ---------------------------------------------------------------------------

/** Optional structured work identity preserved in audit entries. */
export const AuditTaskContextSchema = z
  .object({
    projectName: z.string().optional(),
    jobName: z.string().optional(),
    issueId: z.string().optional(),
    pullRequestId: z.string().optional(),
    detailedMemoryFile: z.string().optional(),
    category: z.string().optional(),
  })
  .catchall(z.unknown());

/** Structured work identity attached to an audit entry when available. */
export type AuditTaskContext = z.infer<typeof AuditTaskContextSchema>;

/** Zod schema for an audit log entry. */
export const AuditEntrySchema = z.object({
  timestamp: z.string(),
  source: z.string(),
  sessionKey: z.string(),
  type: z.enum(["interaction", "tool_call", "error"]),
  userMessage: z.string().optional(),
  assistantResponse: z.string().optional(),
  toolName: z.string().optional(),
  toolInput: z.unknown().optional(),
  toolResult: z.unknown().optional(),
  durationMs: z.number().optional(),
  errorMessage: z.string().optional(),
  stack: z.string().optional(),
  context: z.string().optional(),
  taskContext: AuditTaskContextSchema.optional(),
});

/** A single entry in the daily audit log (JSONL). */
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
