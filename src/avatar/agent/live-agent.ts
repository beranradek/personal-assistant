/**
 * LiveAgent: the agent as the avatar conversation needs it - one conversation, turns that can be interrupted.
 */

import type { StreamEvent } from "../../core/agent-runner.js";
import type { AgentBackend } from "../../backends/interface.js";

export interface LiveAgent {
  /**
   * Run one turn. The stream ends with a `result` or an `error` event.
   * After `interrupt()` it ends with `result` and `partial: true`.
   */
  runTurn(message: string): AsyncGenerator<StreamEvent>;
  /** Start the agent session now, so that the first turn does not wait for it. */
  prepare?(): void;
  /** Stop the running turn. Does nothing when no turn runs. */
  interrupt(): Promise<void>;
  close(): Promise<void>;
}


const INTERRUPTED: unique symbol = Symbol("interrupted");

/**
 * LiveAgent on any AgentBackend (used for Codex).
 * An interrupt ends the turn for the caller at once. The backend has no cancel call, so its turn can
 * continue in the background until its next event.
 */
export function createBackendLiveAgent(backend: AgentBackend, sessionKey: string): LiveAgent {
  let onInterrupt: (() => void) | null = null;

  return {
    async *runTurn(message: string): AsyncGenerator<StreamEvent> {
      const turn = backend.runTurn(message, sessionKey);
      const interrupted = new Promise<typeof INTERRUPTED>((resolve) => (onInterrupt = () => resolve(INTERRUPTED)));
      try {
        for (;;) {
          const next = await Promise.race([turn.next(), interrupted]);
          if (next === INTERRUPTED) {
            // Do not wait: the generator can only stop at its next event.
            void turn.return(undefined).catch(() => undefined);
            yield { type: "result", response: "", messages: [], partial: true };
            return;
          }
          if (next.done) return;
          yield next.value;
        }
      } finally {
        onInterrupt = null;
      }
    },
    async interrupt(): Promise<void> {
      onInterrupt?.();
    },
    async close(): Promise<void> {
      onInterrupt?.();
      if (backend.close) await backend.close();
    },
  };
}
