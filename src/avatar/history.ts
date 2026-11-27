/**
 * Avatar exchange log: user text + final answer text of each voice turn.
 * It gives the next `pa avatar` conversation the last exchanges as context.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";

export interface Exchange {
  user: string;
  assistant: string;
  /** ISO timestamp. */
  at: string;
}

export interface AvatarHistory {
  append(exchange: Exchange): Promise<void>;
  /** The last `n` exchanges, oldest first. */
  loadLast(n: number): Promise<Exchange[]>;
}

const MAX_STORED_EXCHANGES = 200;

function parseLine(line: string): Exchange | null {
  try {
    const value = JSON.parse(line) as Partial<Exchange>;
    if (typeof value.user === "string" && typeof value.assistant === "string" && typeof value.at === "string") {
      return { user: value.user, assistant: value.assistant, at: value.at };
    }
  } catch {
    // Broken line: skip.
  }
  return null;
}

export function createAvatarHistory(filePath: string): AvatarHistory {
  async function readAll(): Promise<Exchange[]> {
    let raw: string;
    try {
      raw = await fs.readFile(filePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
    return raw
      .split("\n")
      .map((line) => (line.trim() ? parseLine(line) : null))
      .filter((e): e is Exchange => e !== null);
  }

  return {
    async append(exchange: Exchange): Promise<void> {
      const all = [...(await readAll()), exchange].slice(-MAX_STORED_EXCHANGES);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.tmp`;
      await fs.writeFile(tmp, all.map((e) => JSON.stringify(e)).join("\n") + "\n", { mode: 0o600 });
      await fs.rename(tmp, filePath);
    },
    async loadLast(n: number): Promise<Exchange[]> {
      if (n <= 0) return [];
      return (await readAll()).slice(-n);
    },
  };
}

/** Text put before the first user message of a new conversation. Empty for no exchanges. */
export function buildContextPreamble(exchanges: Exchange[]): string {
  if (exchanges.length === 0) return "";
  const lines = exchanges.map((e) => `User: ${e.user}\nAssistant: ${e.assistant}`).join("\n");
  return (
    "[Context: the last messages of our previous voice conversation]\n" +
    `${lines}\n` +
    "[End of context. The new conversation starts now.]\n\n"
  );
}
