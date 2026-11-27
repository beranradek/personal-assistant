/**
 * Long-lived Claude session for the avatar.
 *
 * One SDK `query()` in streaming-input mode serves the full conversation, so a turn does not start a new
 * process, the answer streams token by token, and a turn can be interrupted while the session keeps what
 * the agent already did.
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Options, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { createSdkEventMapper, type AgentOptions, type StreamEvent } from "../../core/agent-runner.js";
import type { Config, SessionMessage } from "../../core/types.js";
import { saveInteraction } from "../../session/manager.js";
import { appendAuditEntry } from "../../memory/daily-log.js";
import { appendPromptLog } from "../../core/prompt-log.js";
import { REMOTE_HOOKS_DISABLE_ENV } from "../../remote/protocol.js";
import { createLogger } from "../../core/logger.js";
import type { LiveAgent } from "./live-agent.js";

const log = createLogger("avatar-claude-live");

/** Added to the system prompt in avatar mode: the answer is spoken, not read. */
export const VOICE_STYLE_PROMPT = [
  "## Voice conversation mode",
  "",
  "You are in a live voice conversation. The user speaks to you and hears your answer through text-to-speech.",
  "The user message is a speech transcript and can contain recognition errors: use the most probable meaning.",
  "",
  "- Answer in the language of the user: Czech or English.",
  "- Use a natural spoken style. Give 1 to 3 short sentences, unless the user asks for more detail.",
  "- Do not use markdown, lists, tables, code, URLs or emoji. Everything you write is read aloud.",
  "- Write numbers, times and units in a form that is easy to say.",
  "- Before tool work that can take long, say first in one short sentence what you will do.",
  "- Do not read file contents or long tool output aloud. Give a short summary and offer more detail.",
  "- If the request is not clear, ask one short question.",
].join("\n");

/** When the SDK does not end an interrupted turn in this time, the query is closed and resumed later. */
const INTERRUPT_GRACE_MS = 5000;
/** The start of the SDK process with MCP servers takes 10 to 20 s. Longer than this is a hang. */
const START_LIMIT_MS = 60_000;

export interface ClaudeLiveAgentArgs {
  agentOptions: AgentOptions;
  config: Config;
  sessionKey: string;
  appendSystemPrompt: string;
  /** Model for this mode. null = the model in `agentOptions`. */
  model: string | null;
  redact?: (text: string) => string;
  queryFn?: typeof query;
  interruptGraceMs?: number;
  /** An interrupted session that has not completed its start after this time is dropped. */
  startLimitMs?: number;
}

/** Async stream of user messages that the SDK query reads. */
function createInputStream() {
  const queue: SDKUserMessage[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  return {
    push(msg: SDKUserMessage): void {
      queue.push(msg);
      wake?.();
    },
    close(): void {
      closed = true;
      wake?.();
    },
    async *[Symbol.asyncIterator](): AsyncGenerator<SDKUserMessage> {
      for (;;) {
        while (queue.length === 0 && !closed) await new Promise<void>((resolve) => (wake = resolve));
        wake = null;
        if (queue.length === 0) return;
        yield queue.shift()!;
      }
    },
  };
}

type LiveQuery = AsyncIterator<unknown> & { interrupt?: () => Promise<unknown>; close?: () => void };

interface LiveSession {
  query: LiveQuery;
  input: ReturnType<typeof createInputStream>;
  /** The SDK process sent its first message: the start (MCP servers and so on) is complete. */
  initialized: boolean;
  /** Resolves when this session is dropped: releases a reader that waits for the next SDK message. */
  dropped: Promise<typeof DROPPED>;
  drop(): void;
}

const DROPPED: unique symbol = Symbol("dropped");

export function createClaudeLiveAgent(args: ClaudeLiveAgentArgs): LiveAgent {
  const queryFn = args.queryFn ?? query;
  const graceMs = args.interruptGraceMs ?? INTERRUPT_GRACE_MS;
  const startLimitMs = args.startLimitMs ?? START_LIMIT_MS;
  let closed = false;
  let live: LiveSession | null = null;
  let sdkSessionId: string | null = null;
  let turnActive = false;
  let turnId = 0;
  let interrupted = false;

  function buildOptions(): Options {
    const base = args.agentOptions;
    const callerEnv = (base as { env?: Record<string, string | undefined> }).env;
    return {
      ...base,
      systemPrompt: { ...base.systemPrompt, append: `${base.systemPrompt.append}\n\n${args.appendSystemPrompt}` },
      model: args.model ?? base.model,
      includePartialMessages: true,
      // PA's own SDK turns must not run the remote session hooks. The SDK env replaces process.env, so merge both.
      env: { ...process.env, ...callerEnv, [REMOTE_HOOKS_DISABLE_ENV]: "off" },
      ...(sdkSessionId ? { resume: sdkSessionId } : {}),
    } as unknown as Options;
  }

  function ensureQuery(): LiveSession {
    if (live) return live;
    const input = createInputStream();
    const q = queryFn({ prompt: input as unknown as AsyncIterable<SDKUserMessage>, options: buildOptions() });
    const iterator = (q as unknown as AsyncIterable<unknown>)[Symbol.asyncIterator]() as LiveQuery;
    iterator.interrupt = (q as unknown as LiveQuery).interrupt?.bind(q);
    iterator.close = (q as unknown as LiveQuery).close?.bind(q);
    let drop: () => void = () => {};
    const dropped = new Promise<typeof DROPPED>((resolve) => (drop = () => resolve(DROPPED)));
    live = { query: iterator, input, initialized: false, dropped, drop };
    return live;
  }

  function dropQuery(): void {
    const current = live;
    live = null;
    if (!current) return;
    current.drop();
    current.input.close();
    try {
      current.query.close?.();
    } catch {
      // Already closed.
    }
  }

  async function persist(message: string, responseText: string, startedAt: string): Promise<SessionMessage[]> {
    const messages: SessionMessage[] = [
      { role: "user", content: message, timestamp: startedAt },
      { role: "assistant", content: responseText, timestamp: new Date().toISOString() },
    ];
    try {
      await saveInteraction(args.sessionKey, messages, args.config, args.redact);
      await appendAuditEntry(
        args.config.security.workspace,
        {
          timestamp: new Date().toISOString(),
          source: args.sessionKey.split("--")[0],
          sessionKey: args.sessionKey,
          type: "interaction",
          userMessage: message,
          assistantResponse: responseText,
        } as const,
        args.redact,
      );
    } catch (err) {
      log.warn({ err }, "could not save the avatar turn");
    }
    return messages;
  }

  return {
    async *runTurn(message: string): AsyncGenerator<StreamEvent> {
      if (closed) {
        yield { type: "error", error: "The agent session is closed." };
        return;
      }
      const startedAt = new Date().toISOString();
      const mapper = createSdkEventMapper();
      const responseSoFar = () => mapper.responseText + mapper.pendingText;
      interrupted = false;
      turnActive = true;
      turnId++;
      let failure: string | null = null;

      try {
        const session = ensureQuery();
        const { query: q, input } = session;
        await appendPromptLog(
          args.config.security.dataDir,
          {
            timestamp: startedAt,
            kind: "turn_start",
            backend: "claude",
            sessionKey: args.sessionKey,
            systemPrompt: {
              type: args.agentOptions.systemPrompt.type,
              preset: args.agentOptions.systemPrompt.preset,
              append: `${args.agentOptions.systemPrompt.append}\n\n${args.appendSystemPrompt}`,
            },
            userMessage: message,
          },
          args.redact,
        ).catch(() => undefined);
        input.push({
          type: "user",
          message: { role: "user", content: message },
          parent_tool_use_id: null,
          session_id: sdkSessionId ?? "",
        } as unknown as SDKUserMessage);

        for (;;) {
          const next = await Promise.race([q.next(), session.dropped]);
          if (next === DROPPED) break;
          session.initialized = true;
          if (next.done) {
            // The SDK process ended. The next turn starts a new query and resumes the session.
            dropQuery();
            if (!interrupted && !responseSoFar()) failure = "The agent session ended unexpectedly.";
            break;
          }
          const msg = next.value as { type?: string; session_id?: string };
          log.debug({ type: msg.type, subtype: (msg as { subtype?: string }).subtype }, "sdk message");
          if (msg.session_id) sdkSessionId = msg.session_id;
          if (msg.type === "result") break;
          for (const event of mapper.map(msg)) yield event;
        }
      } catch (err) {
        dropQuery();
        if (!interrupted && !responseSoFar()) {
          const text = err instanceof Error ? err.message : String(err);
          failure = args.redact ? args.redact(text) : text;
        }
      } finally {
        turnActive = false;
      }

      if (failure !== null) {
        yield { type: "error", error: failure };
        return;
      }
      const responseText = responseSoFar();
      const messages = responseText ? await persist(message, responseText, startedAt) : [];
      yield { type: "result", response: responseText, messages, partial: interrupted };
    },

    async interrupt(): Promise<void> {
      if (!turnActive || !live || interrupted) return;
      interrupted = true;
      const current = live;
      const interruptedTurn = turnId;
      const interruptedAt = Date.now();
      const check = () => {
        if (!turnActive || turnId !== interruptedTurn || live !== current) return;
        if (!current.initialized && Date.now() - interruptedAt < startLimitMs) {
          // The SDK process still starts. It handles the interrupt when the start is complete: do not kill it.
          setTimeout(check, graceMs).unref?.();
          return;
        }
        log.warn("interrupted turn did not end; closing the SDK query");
        dropQuery();
      };
      setTimeout(check, graceMs).unref?.();
      try {
        await current.query.interrupt?.();
      } catch (err) {
        log.warn({ err }, "SDK interrupt failed; closing the SDK query");
        if (live === current) dropQuery();
      }
    },

    prepare(): void {
      if (closed) return;
      try {
        ensureQuery();
      } catch (err) {
        log.warn({ err }, "could not start the agent session early");
      }
    },

    async close(): Promise<void> {
      closed = true;
      dropQuery();
    },
  };
}
