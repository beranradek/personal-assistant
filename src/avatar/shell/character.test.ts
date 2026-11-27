import { describe, it, expect } from "vitest";
// @ts-expect-error plain JavaScript module of the Electron shell (no type declarations)
import { CHARACTERS, DEFAULT_CHARACTER, characterSvg, mouthPaths } from "./character.js";

describe("avatar character", () => {
  it("has the seven variants with the default one", () => {
    expect(Object.keys(CHARACTERS).sort()).toEqual([
      "blonde-blue-suit", "blonde-red-dress", "brown-red-dress", "brown-yellow-sweater", "brunette-navy-blazer",
      "dark-white-blouse", "redhead-green-top",
    ]);
    expect(DEFAULT_CHARACTER).toBe("brown-red-dress");
  });

  it("draws every variant with an upper and a lower lip, eyes and brows", () => {
    for (const id of Object.keys(CHARACTERS)) {
      const svg = characterSvg(id) as string;
      expect(svg.startsWith("<svg")).toBe(true);
      for (const part of ['class="lipU"', 'class="lipL"', 'class="eye"', 'class="brows"', 'class="head"']) {
        expect(svg, `${id} ${part}`).toContain(part);
      }
      expect(svg).not.toMatch(/undefined|NaN/);
    }
  });

  it("falls back to the default character for an unknown id", () => {
    expect(characterSvg("no-such-character")).toBe(characterSvg("brown-red-dress"));
  });

  it("gives ids that are unique per variant so two characters can be on one page", () => {
    expect(characterSvg("blonde-red-dress")).not.toBe(characterSvg("brown-red-dress"));
  });

  it("moves the lower lip down when the mouth opens, with no invalid numbers", () => {
    const closed = mouthPaths(0, 0);
    const open = mouthPaths(1, 1);
    expect(open.lipL).not.toBe(closed.lipL);
    expect(closed.teeth).toBe("");
    expect(open.teeth).not.toBe("");
    for (const paths of [closed, open, mouthPaths(5, -5), mouthPaths(Number.NaN, Number.NaN)]) {
      for (const d of Object.values(paths)) expect(d).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});
