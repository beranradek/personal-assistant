import { describe, it, expect } from "vitest";
import { createSentenceSplitter } from "./sentences.js";

function all(...deltas: string[]): string[] {
  const s = createSentenceSplitter();
  const out: string[] = [];
  for (const d of deltas) out.push(...s.push(d));
  out.push(...s.flush());
  return out;
}

describe("createSentenceSplitter", () => {
  it("returns a sentence only when it is complete across streamed deltas", () => {
    const s = createSentenceSplitter();
    expect(s.push("Ahoj, j")).toEqual([]);
    expect(s.push("ak se máš? Dob")).toEqual(["Ahoj, jak se máš?"]);
    expect(s.push("ře.")).toEqual([]);
    expect(s.flush()).toEqual(["Dobře."]);
  });

  it("does not split a time or decimal number", () => {
    expect(all("Oběd je ve 12.30. Potom máte volno.")).toEqual(["Oběd je ve 12.30.", "Potom máte volno."]);
  });

  it("does not split after an abbreviation", () => {
    expect(all("Mám např. dvě možnosti pro vás. Vyberte si jednu.")).toEqual([
      "Mám např. dvě možnosti pro vás.",
      "Vyberte si jednu.",
    ]);
    expect(all("Ask Dr. Smith about it today. He knows.")).toEqual(["Ask Dr. Smith about it today.", "He knows."]);
  });

  it("joins a very short fragment with the next sentence", () => {
    expect(all("Ano. Hned se na to podívám.")).toEqual(["Ano. Hned se na to podívám."]);
  });

  it("splits at exclamation mark, ellipsis, colon and newline", () => {
    expect(all("To je skvělá zpráva! Počkejte chvilku… Tady je výsledek hledání:\nNašla jsem tři soubory")).toEqual([
      "To je skvělá zpráva!",
      "Počkejte chvilku…",
      "Tady je výsledek hledání:",
      "Našla jsem tři soubory",
    ]);
  });

  it("does not split inside a fenced code block", () => {
    expect(all("Tady je ukázka kódu pro vás:\n```js\nconst a = 1. b;\nfoo. bar\n```\nA to je všechno k tomu.")).toEqual([
      "Tady je ukázka kódu pro vás:",
      "```js\nconst a = 1. b;\nfoo. bar\n```",
      "A to je všechno k tomu.",
    ]);
  });

  it("does not split after a Czech ordinal number", () => {
    expect(all("Schůzka je 12. listopadu v Praze. Přijdete?")).toEqual(["Schůzka je 12. listopadu v Praze.", "Přijdete?"]);
  });

  it("flush returns nothing for whitespace only", () => {
    expect(all("  \n ")).toEqual([]);
  });
});
