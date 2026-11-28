// Avatar character: an illustrated woman drawn as SVG layers. Pure functions, no DOM access.
// The classic variants share one drawing and differ in hair, colours, glasses and outfit.
// `rigFor(id)` gives the drawing with its motion (a "rig"): the classic one, or the detailed one of `character-detailed.js`.
import { DETAILED_ID, detailedRig } from "./character-detailed.js";

export const DEFAULT_CHARACTER = "brown-red-dress";

const BLONDE = ["#f6d98a", "#d9a84a", "#fbeebb"];
const BROWN = ["#a9784d", "#7a5230", "#c99c72"];
const RED_DRESS = ["#d6283b", "#a3162a"];

export const CHARACTERS = {
  "blonde-red-dress": { hair: BLONDE, style: "wavy", eye: "#3f7fbf", skin: ["#fbdcc6", "#f1bfa2"], outfit: "dress",
    oc: RED_DRESS, bg: ["#fde9ea", "#f4c9cf"], lip: "#c8364a" },
  "brunette-navy-blazer": { hair: ["#6b4027", "#40230f", "#8d5a3a"], style: "bob", eye: "#6a4326", skin: ["#f8d3b8", "#eab594"],
    outfit: "blazer", oc: ["#22335c", "#141f3d"], bg: ["#e4eafc", "#bcc8f2"], lip: "#b8475a", glasses: true },
  "redhead-green-top": { hair: ["#c8562a", "#93320f", "#e58a55"], style: "bun", eye: "#3f8a5a", skin: ["#fde1cf", "#f3c4a8"],
    outfit: "top", oc: ["#1f7a5c", "#135541"], bg: ["#e3f4ec", "#b9e0cf"], lip: "#c2504d" },
  "dark-white-blouse": { hair: ["#3a2a2a", "#171012", "#5c4646"], style: "straight", eye: "#4a2f1e", skin: ["#f6d0b4", "#e6b08e"],
    outfit: "blazer", oc: ["#f7f7fa", "#d9dbe6"], bg: ["#efe6f7", "#d3c2ea"], lip: "#a83a52", blouse: "#f7f7fa", lapel: "#8a8fa6" },
  "blonde-blue-suit": { hair: ["#f3d58a", "#cf9f45", "#fbeebb"], style: "bob2", eye: "#4a7a9f", skin: ["#fbdcc6", "#f1bfa2"],
    outfit: "blazer", oc: ["#2b4fa8", "#1a3276"], bg: ["#e8ecf5", "#c2cbe0"], lip: "#c2485c", glasses: true },
  "brown-yellow-sweater": { hair: BROWN, style: "wavy", eye: "#5f7f95", skin: ["#f9d7be", "#edb99a"], outfit: "top",
    oc: ["#e2a72e", "#b98112"], bg: ["#fdf3dc", "#f3dca6"], lip: "#bf5560" },
  "brown-red-dress": { hair: BROWN, style: "wavy", eye: "#5f7f95", skin: ["#f9d7be", "#edb99a"], outfit: "dress",
    oc: RED_DRESS, bg: ["#fbeee6", "#f0d3c4"], lip: "#bf4a58" },
};

const HAIR_BACK = {
  wavy: "M56 138C46 52 194 52 184 138C192 176 204 214 196 250C190 276 172 286 160 282L80 282C68 286 50 276 44 250C36 214 48 176 56 138Z",
  bob: "M58 138C50 54 190 54 182 138C186 172 186 198 174 214C160 220 150 212 148 200L92 200C90 212 80 220 66 214C54 198 54 172 58 138Z",
  bob2: "M56 136C46 50 194 50 184 136C190 166 192 190 180 206C166 214 152 206 150 194L90 194C88 206 74 214 60 206C48 190 50 166 56 136Z",
  bun: "M64 134C58 62 182 62 176 134C176 150 172 160 168 166L72 166C68 160 64 150 64 134Z",
  straight: "M58 138C50 54 190 54 182 138C186 190 190 250 186 296L54 296C50 250 54 190 58 138Z",
};

const HAIR_FRONT = {
  wavy: "M68 134C62 84 108 62 138 68C170 72 180 108 172 138C168 116 156 100 138 92C118 104 86 108 68 134Z",
  bob: "M67 132C62 80 100 66 120 66C140 66 178 80 173 132C170 120 164 112 156 108C130 116 96 114 80 108C74 114 69 122 67 132Z",
  bob2: "M66 134C58 82 104 60 136 66C172 70 182 106 174 136C170 114 158 98 140 90C120 104 88 110 66 134Z",
  bun: "M67 132C64 86 104 68 130 70C150 72 170 86 173 132C166 108 150 92 128 88C104 92 80 104 67 132Z",
  straight: "M120 70C92 70 68 92 67 140C76 116 98 96 120 78C142 96 164 116 173 140C172 92 148 70 120 70Z",
};

function gradient(id, from, to, diagonal) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="${diagonal ? 1 : 0}" y2="1">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
}

function outfitSvg(v, fill) {
  if (v.outfit === "dress") {
    return `<path d="M94 236L120 290L146 236Z" fill="${v.skin[1]}"/>` +
      `<path d="M28 320C30 262 66 244 96 238L120 286L144 238C174 244 210 262 212 320Z" fill="${fill}"/>` +
      `<path d="M96 238L120 286L144 238" fill="none" stroke="${v.oc[1]}" stroke-width="2"/>`;
  }
  if (v.outfit === "top") {
    return `<path d="M28 320C30 262 66 242 98 236C108 248 132 248 142 236C174 242 210 262 212 320Z" fill="${fill}"/>` +
      `<path d="M98 236C108 250 132 250 142 236" fill="none" stroke="${v.oc[1]}" stroke-width="5" stroke-linecap="round"/>`;
  }
  return `<path d="M28 320C30 262 66 244 98 238L120 300L142 238C174 244 210 262 212 320Z" fill="${fill}"/>` +
    `<path d="M100 236L120 290L140 236L132 232L120 262L108 232Z" fill="${v.blouse || "#fff"}"/>` +
    `<path d="M98 238L88 262L104 268L120 300Z M142 238L152 262L136 268L120 300Z" fill="${v.lapel || v.oc[1]}"/>`;
}

function eyeSvg(v, x) {
  return `<g class="eye" style="transform-origin:${x}px 139px">` +
    `<path d="M${x - 12} 140Q${x} 128 ${x + 12} 140Q${x} 149 ${x - 12} 140Z" fill="#fff"/>` +
    `<circle cx="${x}" cy="139.5" r="6" fill="${v.eye}"/><circle cx="${x}" cy="139.5" r="2.8" fill="#1a1414"/>` +
    `<circle cx="${x + 2}" cy="137.5" r="1.5" fill="#fff"/></g>` +
    `<path d="M${x - 13} 140Q${x} 126 ${x + 13} 139" fill="none" stroke="#3a2420" stroke-width="2.6" stroke-linecap="round"/>`;
}

const GLASSES = '<g fill="none" stroke="#2a2733" stroke-width="2.8">' +
  '<rect x="76" y="124" width="40" height="31" rx="13" fill="#fff" fill-opacity=".12"/>' +
  '<rect x="124" y="124" width="40" height="31" rx="13" fill="#fff" fill-opacity=".12"/>' +
  '<path d="M116 137Q120 134 124 137M76 136L68 132M164 136L172 132"/></g>';

/**
 * SVG markup of a character. The mouth paths (.lipU, .lipL, .inner, .teeth, .tongue) are empty:
 * set them with `mouthPaths`. Animated parts: .head, .eye, .brows.
 */
export function characterSvg(id) {
  const key = Object.prototype.hasOwnProperty.call(CHARACTERS, id) ? id : DEFAULT_CHARACTER;
  const v = CHARACTERS[key];
  const g = (name) => `av-${key}-${name}`;
  const url = (name) => `url(#${g(name)})`;
  const bun = v.style === "bun"
    ? `<circle cx="120" cy="50" r="27" fill="${url("h")}"/>` +
      `<path d="M102 44Q120 30 138 44" fill="none" stroke="${v.hair[2]}" stroke-width="3" opacity=".6" stroke-linecap="round"/>`
    : "";
  const shine = v.style === "straight" ? "M92 96Q104 84 118 80" : "M92 92Q116 76 146 82";
  return `<svg viewBox="15 22 210 274" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" data-character="${key}">` +
    "<defs>" + gradient(g("b"), v.bg[0], v.bg[1]) + gradient(g("h"), v.hair[0], v.hair[1], true) +
    gradient(g("s"), v.skin[0], v.skin[1]) + gradient(g("o"), v.oc[0], v.oc[1]) + "</defs>" +
    `<rect x="0" y="0" width="240" height="320" fill="${url("b")}"/>` +
    '<g class="head">' + bun +
    `<path d="${HAIR_BACK[v.style]}" fill="${url("h")}"/>` +
    `<path d="M103 196L103 240C108 252 132 252 137 240L137 196Z" fill="${v.skin[1]}"/>` +
    '<path d="M103 212Q120 226 137 212L137 200L103 200Z" fill="#000" opacity=".12"/>' +
    outfitSvg(v, url("o")) +
    `<ellipse cx="68" cy="146" rx="7" ry="11" fill="${v.skin[1]}"/><ellipse cx="172" cy="146" rx="7" ry="11" fill="${v.skin[1]}"/>` +
    `<path d="M68 132C68 84 172 84 172 132C172 172 150 210 120 210C90 210 68 172 68 132Z" fill="${url("s")}"/>` +
    '<ellipse cx="88" cy="166" rx="11" ry="7" fill="#f08a8a" opacity=".28"/><ellipse cx="152" cy="166" rx="11" ry="7" fill="#f08a8a" opacity=".28"/>' +
    `<g class="brows" fill="none" stroke="${v.hair[1]}" stroke-width="3.6" stroke-linecap="round">` +
    '<path d="M83 124Q96 116 109 122"/><path d="M131 122Q144 116 157 124"/></g>' +
    eyeSvg(v, 96) + eyeSvg(v, 144) + (v.glasses ? GLASSES : "") +
    `<path d="M117 150Q112 166 118 170Q121 172 125 170" fill="none" stroke="${v.skin[1]}" stroke-width="2.6" stroke-linecap="round" style="filter:brightness(.86)"/>` +
    '<path class="inner" fill="#5c1420"/><path class="teeth" fill="#fff"/><path class="tongue" fill="#d9697a"/>' +
    `<path class="lipU" fill="${v.lip}"/><path class="lipL" fill="${v.lip}" style="filter:brightness(1.1)"/>` +
    `<path d="${HAIR_FRONT[v.style]}" fill="${url("h")}"/>` +
    `<path d="${shine}" fill="none" stroke="${v.hair[2]}" stroke-width="4" stroke-linecap="round" opacity=".55"/>` +
    "</g></svg>";
}

function clamp(value, min, max) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : 0;
}

const r1 = (n) => Math.round(n * 10) / 10;

/**
 * Path data of the mouth.
 * open: 0 (closed) to 1 (wide open). wide: -1 (round, "o") to 1 (smile, "e").
 */
export function mouthPaths(open, wide) {
  const o = clamp(open, 0, 1);
  const w = clamp(wide, -1, 1);
  const cx = 120;
  const y = 184;
  const hw = 15 + w * 3 - o * 2;
  const L = r1(cx - hw);
  const R = r1(cx + hw);
  const up = y - 1.2 * o;
  const cy = r1(y - w * 1.5);
  const uBot = up + 2.5 - 1.5 * o;
  const lTop = y + 2 + 13 * o;
  const lBot = y + 8.5 + 15 * o;
  return {
    lipU: `M${L} ${cy}Q${cx - 8} ${r1(up - 7.5)} ${cx - 3} ${r1(up - 4.5)}Q${cx} ${r1(up - 3)} ${cx + 3} ${r1(up - 4.5)}` +
      `Q${cx + 8} ${r1(up - 7.5)} ${R} ${cy}Q${cx} ${r1(uBot + 2)} ${L} ${cy}Z`,
    lipL: `M${L} ${cy}Q${cx} ${r1(lTop + 2)} ${R} ${cy}Q${cx} ${r1(lBot + 5)} ${L} ${cy}Z`,
    inner: `M${r1(L + 1)} ${cy}Q${cx} ${r1(uBot)} ${r1(R - 1)} ${cy}Q${cx} ${r1(lTop + 4)} ${r1(L + 1)} ${cy}Z`,
    teeth: o > 0.18
      ? `M${r1(L + 5)} ${r1(cy + 0.5)}Q${cx} ${r1(uBot + 1.5)} ${r1(R - 5)} ${r1(cy + 0.5)}Q${cx} ${r1(uBot + 2 + 5 * o)} ${r1(L + 5)} ${r1(cy + 0.5)}Z`
      : "",
    tongue: o > 0.45
      ? `M${cx - 7} ${r1(lTop - 1)}Q${cx} ${r1(lTop - 6 * o)} ${cx + 7} ${r1(lTop - 1)}Q${cx} ${r1(lTop + 3)} ${cx - 7} ${r1(lTop - 1)}Z`
      : "",
  };
}

/** Number for an SVG attribute: 2 decimals, and 0 for a value that is not finite. */
const n2 = (n) => (Number.isFinite(n) ? n : 0).toFixed(2);

/** Motion of the classic drawing: head sway and nod, eye squash for the blink, brows by state. */
function classicPose({ now, state, mouthOpen, blink }) {
  const t = Number.isFinite(now) ? now : 0;
  const open = clamp(mouthOpen, 0, 1);
  const busy = state === "thinking" || state === "working";
  const sway = Math.sin(t / 1700) * 1.3 + open * 1.2;
  const nod = busy ? Math.sin(t / 500) * 0.6 : 0;
  const browShift = state === "listening" ? -3 : busy ? 1.5 : -open * 2;
  return {
    head: { transform: `rotate(${n2(sway + nod)} 120 280) translate(0 ${n2(Math.sin(t / 1100))})` },
    eye: { transform: `scale(1 ${n2(Math.max(0.08, clamp(blink, 0, 1)))})` },
    brows: { transform: `translate(0 ${n2(browShift)})` },
  };
}

function classicMouthRest(state) {
  return { open: 0, wide: state === "listening" || state === "idle" ? 0.35 : 0 };
}

/**
 * The rig of a character: `{ id, svg, mouthPaths(open, wide), mouthRest(state), pose(input) }`.
 * `pose({ now, state, mouthOpen, mouthWide, blink })` gives a map: class name of a part -> attribute name -> value.
 * An unknown id gives the default character.
 */
export function rigFor(id) {
  if (id === DETAILED_ID) return detailedRig;
  const key = Object.prototype.hasOwnProperty.call(CHARACTERS, id) ? id : DEFAULT_CHARACTER;
  return { id: key, svg: characterSvg(key), mouthPaths, mouthRest: classicMouthRest, pose: classicPose };
}
