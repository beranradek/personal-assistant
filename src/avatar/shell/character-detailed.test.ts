import { describe, it, expect } from "vitest";
// @ts-expect-error plain JavaScript module of the Electron shell (no type declarations)
import { DETAILED_ID, detailedRig } from "./character-detailed.js";
// @ts-expect-error plain JavaScript module of the Electron shell (no type declarations)
import { CHARACTERS, DEFAULT_CHARACTER, rigFor } from "./character.js";

const ANIMATED = ["fig", "headBack", "head", "body", "necklace", "curlL", "curlR", "earL", "earR", "iris", "lid", "lashU", "lashC",
  "brows", "cheeks"];
const MOUTH = ["lipU", "lipL", "inner", "teeth", "tongue", "lipShine"];
const input = { now: 5000, state: "idle", mouthOpen: 0, mouthWide: 0.5, blink: 1 };

describe("detailed avatar character", () => {
  const svg = detailedRig.svg as string;

  it("is selected by its id and does not change the classic variants or the default", () => {
    expect(DETAILED_ID).toBe("blonde-lace-top");
    expect(rigFor("blonde-lace-top")).toBe(detailedRig);
    expect(detailedRig.id).toBe("blonde-lace-top");
    expect(Object.keys(CHARACTERS)).toHaveLength(7);
    expect(Object.keys(CHARACTERS)).not.toContain("blonde-lace-top");
    expect(DEFAULT_CHARACTER).toBe("brown-red-dress");
  });

  it("draws all parts: lace, two eyes with green irises, hexagon stones, animated groups", () => {
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('data-character="blonde-lace-top"');
    expect(svg).toContain('viewBox="15 22 210 274"');
    expect(svg).toContain("<pattern");
    expect(svg.match(/<clipPath/g)).toHaveLength(2);
    expect(svg.match(/class="iris"/g)).toHaveLength(2);
    expect(svg.match(/<polygon/g)).toHaveLength(3); // pendant and two earrings
    expect(svg).toContain("#4a9a52"); // green iris
    for (const name of [...ANIMATED, ...MOUTH]) expect(svg, name).toContain(`class="${name}"`);
    expect(svg).not.toMatch(/undefined|NaN/);
  });

  it("uses only its own ids, with the character prefix", () => {
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.startsWith("av-blonde-lace-top-")).toBe(true);
    for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids, ref).toContain(ref);
  });

  it("gives a pose for exactly the animated parts", () => {
    expect(Object.keys(detailedRig.pose(input)).sort()).toEqual([...ANIMATED].sort());
    expect(Object.keys(detailedRig.mouthPaths(0.5, 0.5)).sort()).toEqual([...MOUTH].sort());
  });

  it("smiles at rest, with teeth only when the lips are apart", () => {
    const rest = detailedRig.mouthRest("idle");
    expect(rest.wide).toBeGreaterThan(0.5);
    expect(detailedRig.mouthRest("listening")).toEqual(rest);
    expect(detailedRig.mouthPaths(rest.open, rest.wide).teeth).not.toBe("");
    expect(detailedRig.mouthPaths(0, 0).teeth).toBe("");
    expect(detailedRig.mouthPaths(0.2, 0).tongue).toBe("");
    expect(detailedRig.mouthPaths(1, 0).tongue).not.toBe("");
    for (const paths of [detailedRig.mouthPaths(5, -5), detailedRig.mouthPaths(Number.NaN, Number.NaN)]) {
      for (const d of Object.values(paths)) expect(d).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it("closes the eyelids for the blink and keeps the back hair with the head", () => {
    const open = detailedRig.pose(input);
    const closed = detailedRig.pose({ ...input, blink: 0 });
    expect(closed.lid.transform).toBe("translate(0 0.00)");
    expect(open.lid.transform).toBe("translate(0 -16.00)");
    expect(open.lashU.opacity).toBe("1.00");
    expect(closed.lashC.opacity).toBe("1.00");
    expect(open.head.transform).toBe(open.headBack.transform);
    // A blink value that is not a number must not close the eyes.
    expect(detailedRig.pose({ ...input, blink: Number.NaN }).lid.transform).toBe(open.lid.transform);
  });

  it("is pure and moves with time", () => {
    expect(detailedRig.pose(input)).toEqual(detailedRig.pose({ ...input }));
    const later = detailedRig.pose({ ...input, now: 5600 });
    for (const name of ["head", "body", "earL", "curlL", "necklace"]) {
      expect(later[name].transform, name).not.toBe(detailedRig.pose(input)[name].transform);
    }
  });

  it("reacts to the mood: eased values from the page win over the state", () => {
    const idle = detailedRig.pose(input);
    const listening = detailedRig.pose({ ...input, state: "listening" });
    expect(listening.brows.transform).toBe("translate(0 -2.40)");
    expect(listening.iris.transform).toBe("translate(0.00 0.00)");
    expect(detailedRig.pose({ ...input, state: "thinking" }).head.transform).not.toBe(idle.head.transform);
    expect(detailedRig.pose({ ...input, state: "listening", mix: { listening: 0, busy: 0 } })).toEqual(idle);
  });

  it("keeps the parts that hang inside their limits", () => {
    for (let now = 0; now < 60000; now += 137) {
      const pose = detailedRig.pose({ ...input, now, state: "thinking", mouthOpen: 1 });
      const angle = (name: string) => Math.abs(Number(/rotate\((-?[\d.]+)/.exec(pose[name].transform)?.[1]));
      expect(angle("earL")).toBeLessThanOrEqual(12);
      expect(angle("curlR")).toBeLessThanOrEqual(4);
      expect(angle("necklace")).toBeLessThanOrEqual(4);
    }
  });
});
