import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createAvatarHistory, buildContextPreamble } from "./history.js";

describe("avatar history", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "avatar-history-"));
    file = path.join(dir, "avatar", "history.jsonl");
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const ex = (i: number) => ({ user: `question ${i}`, assistant: `answer ${i}`, at: `2026-11-27T10:00:${String(i).padStart(2, "0")}Z` });

  it("returns the last n exchanges in order", async () => {
    const history = createAvatarHistory(file);
    for (let i = 1; i <= 5; i++) await history.append(ex(i));
    expect(await history.loadLast(2)).toEqual([ex(4), ex(5)]);
  });

  it("returns nothing for n = 0 and for a missing file", async () => {
    const history = createAvatarHistory(file);
    expect(await history.loadLast(10)).toEqual([]);
    await history.append(ex(1));
    expect(await history.loadLast(0)).toEqual([]);
  });

  it("skips broken lines", async () => {
    const history = createAvatarHistory(file);
    await history.append(ex(1));
    fs.appendFileSync(file, "{not json\n\n{\"user\":1}\n");
    await history.append(ex(2));
    expect(await history.loadLast(10)).toEqual([ex(1), ex(2)]);
  });

  it("keeps only the last 200 exchanges in the file", async () => {
    const history = createAvatarHistory(file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Array.from({ length: 205 }, (_, i) => JSON.stringify(ex(i))).join("\n") + "\n");
    await history.append(ex(999));
    const lines = fs.readFileSync(file, "utf8").trim().split("\n");
    expect(lines).toHaveLength(200);
    expect(JSON.parse(lines[199]!)).toEqual(ex(999));
    expect(JSON.parse(lines[0]!)).toEqual(ex(6));
  });
});

describe("buildContextPreamble", () => {
  it("is empty for no exchanges", () => {
    expect(buildContextPreamble([])).toBe("");
  });

  it("lists the exchanges between the context markers", () => {
    const text = buildContextPreamble([
      { user: "Kolik je hodin?", assistant: "Je deset.", at: "x" },
      { user: "Díky", assistant: "Není zač.", at: "y" },
    ]);
    expect(text).toBe(
      "[Context: the last messages of our previous voice conversation]\n" +
        "User: Kolik je hodin?\nAssistant: Je deset.\nUser: Díky\nAssistant: Není zač.\n" +
        "[End of context. The new conversation starts now.]\n\n",
    );
  });
});
