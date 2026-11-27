/**
 * LiveAgent: the agent as the avatar conversation needs it - one conversation, turns that can be interrupted.
 */

import type { StreamEvent } from "../../core/agent-runner.js";

export interface LiveAgent {
  /**
   * Run one turn. The stream ends with a `result` or an `error` event.
   * After `interrupt()` it ends with `result` and `partial: true`.
   */
  runTurn(message: string): AsyncGenerator<StreamEvent>;
  /** Stop the running turn. Does nothing when no turn runs. */
  interrupt(): Promise<void>;
  close(): Promise<void>;
}
