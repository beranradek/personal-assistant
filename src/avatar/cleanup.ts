/**
 * Ordered clean-up for a start sequence that creates resources step by step.
 * Each created resource registers its clean-up. All registered steps run in reverse order when the work
 * ends - with success or with an error at any point - so no resource stays open after a failed start.
 */

export type CleanupStep = () => void | Promise<void>;
export type RegisterCleanup = (name: string, step: CleanupStep) => void;

export interface CleanupOptions {
  /** Longest wait for one clean-up step. A step that hangs must not block the exit. */
  stepTimeoutMs?: number;
  onCleanupError?: (name: string, error: unknown) => void;
}

const STEP_TIMEOUT_MS = 10_000;

export async function runWithCleanup(
  work: (onCleanup: RegisterCleanup) => Promise<void>,
  options: CleanupOptions = {},
): Promise<void> {
  const steps: Array<{ name: string; step: CleanupStep }> = [];
  const timeoutMs = options.stepTimeoutMs ?? STEP_TIMEOUT_MS;
  try {
    await work((name, step) => void steps.push({ name, step }));
  } finally {
    for (const { name, step } of steps.reverse()) {
      let timer: NodeJS.Timeout | undefined;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`clean-up step "${name}" did not end in ${timeoutMs} ms`)), timeoutMs);
          timer.unref?.();
        });
        await Promise.race([Promise.resolve().then(step), timeout]);
      } catch (err) {
        options.onCleanupError?.(name, err);
      } finally {
        clearTimeout(timer);
      }
    }
  }
}
