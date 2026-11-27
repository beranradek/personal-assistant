import { describe, it, expect } from "vitest";
import { toSpeechText, detectLanguage } from "./speech-text.js";

describe("toSpeechText", () => {
  it("removes markdown marks, inline code marks, emoji and bare URLs", () => {
    expect(toSpeechText("**Hotovo** - viz `x.ts` 🙂 https://a.b")).toBe("Hotovo - viz x.ts");
  });

  it("gives an empty string for a code block only", () => {
    expect(toSpeechText("```js\na\n```")).toBe("");
  });

  it("keeps the label of a markdown link", () => {
    expect(toSpeechText("Open [the report](https://example.com/r?id=1) now.")).toBe("Open the report now.");
  });

  it("removes headings, quotes, list bullets and table pipes", () => {
    expect(toSpeechText("## Plan\n> note\n- first\n* second\n1. third\n| a | b |")).toBe("Plan note first second third a b");
  });

  it("gives an empty string when no letter or digit is left", () => {
    expect(toSpeechText("--- ✅ ***")).toBe("");
  });

  it("keeps underscores inside words but removes emphasis underscores", () => {
    expect(toSpeechText("_important_ file my_file")).toBe("important file my_file");
  });
});

describe("detectLanguage", () => {
  it("detects Czech from diacritics", () => {
    expect(detectLanguage("Podívám se na to.", "en")).toBe("cs");
  });

  it("detects Czech from common words without diacritics", () => {
    expect(detectLanguage("To je ale moc dobre", "en")).toBe("cs");
  });

  it("detects English from common words", () => {
    expect(detectLanguage("Sure, I will check that for you.", "cs")).toBe("en");
  });

  it("uses the fallback for unclear text", () => {
    expect(detectLanguage("OK", "cs")).toBe("cs");
    expect(detectLanguage("Kubernetes Docker", "en")).toBe("en");
  });
});
