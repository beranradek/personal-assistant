import { describe, it, expect } from "vitest";
// @ts-expect-error plain JavaScript module of the Electron shell (no type declarations)
import { CHARACTERS, DEFAULT_CHARACTER, characterSvg, mouthPaths, rigFor } from "./character.js";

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
  describe("rig", () => {
    const STATES = ["idle", "listening", "thinking", "working", "speaking", "loading", "error"];
    const ALL_IDS = [...Object.keys(CHARACTERS), "blonde-lace-top"];

    it("gives the classic rig for the classic ids and the default for an unknown id", () => {
      for (const id of Object.keys(CHARACTERS)) {
        expect(rigFor(id).id).toBe(id);
        expect(rigFor(id).svg).toBe(characterSvg(id));
      }
      expect(rigFor("no-such-character").id).toBe("brown-red-dress");
      expect(rigFor("").id).toBe("brown-red-dress");
      expect(rigFor(undefined).id).toBe("brown-red-dress");
    });

    it("keeps the rest mouth of the classic drawing", () => {
      const rig = rigFor("brown-red-dress");
      expect(rig.mouthRest("listening")).toEqual({ open: 0, wide: 0.35 });
      expect(rig.mouthRest("idle")).toEqual({ open: 0, wide: 0.35 });
      expect(rig.mouthRest("speaking")).toEqual({ open: 0, wide: 0 });
      expect(rig.mouthPaths(0.4, 0.2)).toEqual(mouthPaths(0.4, 0.2));
    });

    it("keeps the motion numbers of the classic drawing", () => {
      const now = 1000;
      const pose = rigFor("brown-red-dress").pose({ now, state: "thinking", mouthOpen: 0.5, mouthWide: 0, blink: 0.5 });
      const sway = Math.sin(now / 1700) * 1.3 + 0.5 * 1.2;
      const nod = Math.sin(now / 500) * 0.6;
      expect(pose).toEqual({
        head: { transform: `rotate(${(sway + nod).toFixed(2)} 120 280) translate(0 ${Math.sin(now / 1100).toFixed(2)})` },
        eye: { transform: "scale(1 0.50)" },
        brows: { transform: "translate(0 1.50)" },
      });
      const listening = rigFor("brown-red-dress").pose({ now, state: "listening", mouthOpen: 0, mouthWide: 0, blink: 0 });
      expect(listening.eye.transform).toBe("scale(1 0.08)");
      expect(listening.brows.transform).toBe("translate(0 -3.00)");
      const speaking = rigFor("brown-red-dress").pose({ now, state: "speaking", mouthOpen: 0.5, mouthWide: 0, blink: 1 });
      expect(speaking.brows.transform).toBe("translate(0 -1.00)");
    });

    it("names only parts that are in the drawing, with valid numbers for limit inputs", () => {
      for (const id of ALL_IDS) {
        const rig = rigFor(id);
        for (const name of Object.keys(rig.mouthPaths(1, 1))) expect(rig.svg, `${id} ${name}`).toContain(`class="${name}"`);
        for (const state of STATES) {
          for (const now of [0, 1234.5, 1e12, Number.NaN, Number.POSITIVE_INFINITY]) {
            for (const blink of [0, 1, Number.NaN]) {
              const pose = rig.pose({ now, state, mouthOpen: Number.isNaN(blink) ? Number.NaN : 0.6, mouthWide: 0.3, blink });
              for (const [name, attrs] of Object.entries(pose)) {
                expect(rig.svg, `${id} ${name}`).toContain(`class="${name}"`);
                for (const value of Object.values(attrs as Record<string, string>)) {
                  expect(String(value), `${id} ${state} ${name}`).not.toMatch(/NaN|undefined|Infinity/);
                }
              }
            }
          }
          const rest = rig.mouthRest(state);
          expect(Number.isFinite(rest.open) && Number.isFinite(rest.wide)).toBe(true);
        }
      }
    });
  });
});
