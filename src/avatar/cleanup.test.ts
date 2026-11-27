import { describe, it, expect } from "vitest";
import { runWithCleanup } from "./cleanup.js";

describe("runWithCleanup", () => {
  it("runs the registered clean-up steps in reverse order after a normal end", async () => {
    const order: string[] = [];
    await runWithCleanup(async (onCleanup) => {
      onCleanup("session", () => void order.push("session"));
      onCleanup("agent", async () => void order.push("agent"));
      onCleanup("shell", () => void order.push("shell"));
      order.push("work");
    });
    expect(order).toEqual(["work", "shell", "agent", "session"]);
  });

  it("runs the clean-up steps registered before a failure, then gives the original error", async () => {
    const order: string[] = [];
    const failure = new Error("history file is a directory");
    await expect(
      runWithCleanup(async (onCleanup) => {
        onCleanup("session", () => void order.push("session"));
        onCleanup("agent", () => void order.push("agent"));
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(order).toEqual(["agent", "session"]);
  });

  it("continues with the other steps when one clean-up step fails, and reports it", async () => {
    const order: string[] = [];
    const failed: string[] = [];
    await runWithCleanup(
      async (onCleanup) => {
        onCleanup("session", () => void order.push("session"));
        onCleanup("agent", async () => {
          throw new Error("agent close failed");
        });
        onCleanup("shell", () => void order.push("shell"));
      },
      { onCleanupError: (name) => failed.push(name) },
    );
    expect(order).toEqual(["shell", "session"]);
    expect(failed).toEqual(["agent"]);
  });

  it("does not wait without limit for a clean-up step that hangs", async () => {
    const order: string[] = [];
    const failed: string[] = [];
    await runWithCleanup(
      async (onCleanup) => {
        onCleanup("session", () => void order.push("session"));
        onCleanup("agent", () => new Promise<void>(() => {}));
      },
      { stepTimeoutMs: 20, onCleanupError: (name) => failed.push(name) },
    );
    expect(order).toEqual(["session"]);
    expect(failed).toEqual(["agent"]);
  });

  it("runs each step one time only", async () => {
    let runs = 0;
    await runWithCleanup(async (onCleanup) => {
      onCleanup("once", () => void runs++);
    });
    expect(runs).toBe(1);
  });
});
