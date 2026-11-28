// Avatar character "blonde-lace-top": a detailed drawing with its own motion. Pure functions, no DOM access.
// Blonde wavy hair with a fringe, green eyes, burgundy lace top, hexagon amber pendant and earrings.
// Coordinate space 240 x 320, the same as the classic drawing, so the two crop the same way.

export const DETAILED_ID = "blonde-lace-top";

const ID = `av-${DETAILED_ID}-`;
const url = (name) => `url(#${ID}${name})`;

const SKIN = { light: "#fbe1cd", mid: "#f3c8ac", edge: "#e7b092", shade: "#d49c7d", lid: "#f0c3a6" };
const HAIR = { root: "#a67a3e", mid: "#e2b962", light: "#f5db98", shine: "#fdf1c8", dark: "#bb8d47", under: "#a57a3c" };
const TOP = { base: "#6b1f33", dark: "#47111f", light: "#8c3349" };
const AMBER = { light: "#f9d66e", mid: "#e3a52a", dark: "#b07a18", flake: "#8f5c10", glint: "#fff3c4" };
const EYE = { light: "#93cf70", mid: "#4a9a52", rim: "#225733" };
const LASH = "#4b3222";
const LIP = { upper: "#c25f6f", lower: "#d17886" };

const r1 = (n) => Math.round(n * 10) / 10;
/** Number for an SVG attribute: 2 decimals, and 0 for a value that is not finite. */
const n2 = (n) => (Number.isFinite(n) ? n : 0).toFixed(2);
const clamp = (value, min, max, fallback = 0) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const lerp = (a, b, u) => a + (b - a) * u;

/** Mirror a path at the vertical centre line (x = 120). Only for paths with absolute M, L, C, Q and Z commands. */
function mirror(d) {
  let index = 0;
  return d.replace(/[A-Za-z]|-?\d+(?:\.\d+)?/g, (token) => {
    if (/[A-Za-z]/.test(token)) {
      index = 0;
      return token;
    }
    return index++ % 2 === 0 ? String(r1(240 - Number(token))) : token;
  });
}

/** Corner points of a hexagon with a corner at the top. */
function hexagon(cx, cy, r) {
  const points = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    points.push(`${r1(cx + r * Math.cos(a))},${r1(cy + r * Math.sin(a))}`);
  }
  return points.join(" ");
}

/** A hexagon amber stone with gold flakes and a glint. */
function amberStone(cx, cy, r) {
  const flakes = [[-0.42, -0.18, 0.2], [0.3, -0.36, 0.16], [0.1, 0.12, 0.22], [-0.3, 0.4, 0.15], [0.44, 0.3, 0.17], [-0.05, -0.5, 0.12]]
    .map(([dx, dy, s], i) => {
      const x = cx + dx * r;
      const y = cy + dy * r;
      const k = s * r;
      const fill = i % 2 === 0 ? AMBER.flake : AMBER.glint;
      return `<path d="M${r1(x - k)} ${r1(y)}L${r1(x + k * 0.3)} ${r1(y - k)}L${r1(x + k)} ${r1(y + k * 0.5)}Z" fill="${fill}" opacity=".8"/>`;
    }).join("");
  return `<polygon points="${hexagon(cx, cy, r)}" fill="${url("stone")}" stroke="${AMBER.dark}" stroke-width=".9" stroke-linejoin="round"/>` +
    flakes +
    `<path d="M${r1(cx - r * 0.62)} ${r1(cy - r * 0.2)}L${r1(cx - r * 0.1)} ${r1(cy - r * 0.72)}" stroke="#fff" ` +
    `stroke-width="${r1(r * 0.16)}" ` +
    'stroke-linecap="round" opacity=".7"/>';
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const FACE = "M68 134C68 86 172 86 172 134C172 168 162 197 142 207.5C129 214 111 214 98 207.5C78 197 68 168 68 134Z";

const HAIR_BACK = "M120 47C72 45 49 84 54 130C49 148 39 158 44 174C37 188 47 199 45 209C51 222 66 223 72 212C79 217 85 211 86 203" +
  "Q120 210 154 203C155 211 161 217 168 212C174 223 189 222 195 209C193 199 203 188 196 174C201 158 191 148 186 130C191 84 168 45 120 47Z";

const CURL_LEFT = "M64 106C52 115 50 131 52 145C44 154 40 166 46 176C38 186 40 200 48 208C52 218 66 220 72 210C80 206 80 196 76 190" +
  "C82 182 80 172 74 166C78 156 76 144 72 136C74 126 72 114 64 106Z";
const CURL_LEFT_DARK = ["M59 118C52 134 58 148 52 162C46 175 52 190 55 202", "M68 140C70 152 64 162 68 174C72 186 66 196 68 206"];
const CURL_LEFT_LIGHT = ["M65 122C60 138 67 150 61 165C56 178 65 188 62 204", "M54 150C48 162 50 172 48 184"];

// The fringe: the lower edge is a row of thin locks with pointed ends of different lengths.
const FRINGE = "M63 138C56 94 84 57 122 57C160 57 184 94 177 138C177 124 173 114 167 107Q166 116 160 121Q160 112 155 107" +
  "Q154 118 147 123Q147 112 141 106Q140 117 132 121Q133 111 127 105Q125 117 116 122Q118 111 111 105Q109 116 100 120" +
  "Q102 110 96 105Q94 114 86 118Q88 110 83 106Q79 114 73 122Q69 128 63 138Z";
const FRINGE_DARK = ["M137 60C121 70 101 86 87 112", "M145 60C148 78 150 94 148 116", "M127 59C101 62 77 82 68 124",
  "M141 60C136 78 124 96 117 116", "M152 61C164 74 170 92 171 112"];
const FRINGE_LIGHT = ["M139 60C130 76 113 94 101 114", "M132 59C109 65 86 84 75 116", "M149 60C160 72 164 92 161 116",
  "M143 60C142 80 136 98 133 116"];

const BODY = "M6 322C8 276 42 250 92 236Q120 258 148 236C198 250 232 276 234 322Z";
const NECKLINE = "M92 236Q120 258 148 236";

function gradients() {
  const stops = (list) => list.map(([offset, color, opacity]) =>
    `<stop offset="${offset}" stop-color="${color}"${opacity === undefined ? "" : ` stop-opacity="${opacity}"`}/>`).join("");
  const linear = (name, y1, y2, list) =>
    `<linearGradient id="${ID}${name}" gradientUnits="userSpaceOnUse" x1="0" y1="${y1}" x2="0" y2="${y2}">${stops(list)}</linearGradient>`;
  const radial = (name, cx, cy, r, list) =>
    `<radialGradient id="${ID}${name}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">${stops(list)}</radialGradient>`;
  return linear("bg", 0, 320, [[0, "#f8f1e4"], [1, "#e7d5ba"]]) +
    radial("glow", 120, 130, 120, [[0, "#fffaf0", 0.9], [1, "#fffaf0", 0]]) +
    linear("hair", 46, 222, [[0, HAIR.root], [0.16, HAIR.dark], [0.34, HAIR.mid], [0.66, HAIR.light], [1, HAIR.mid]]) +
    radial("skin", 120, 138, 80, [[0, SKIN.light], [0.68, SKIN.mid], [1, SKIN.edge]]) +
    linear("neck", 196, 248, [[0, SKIN.shade], [0.45, SKIN.edge], [1, SKIN.mid]]) +
    linear("sheer", 232, 302, [[0, TOP.dark, 0.5], [0.55, TOP.dark, 0.72], [1, TOP.dark, 0.95]]) +
    `<radialGradient id="${ID}iris" cx=".5" cy=".42" r=".6">${stops([[0, EYE.light], [0.62, EYE.mid], [1, EYE.rim]])}</radialGradient>` +
    `<radialGradient id="${ID}blush">${stops([[0, "#ef8f8f", 0.42], [1, "#ef8f8f", 0]])}</radialGradient>` +
    `<radialGradient id="${ID}stone" cx=".4" cy=".35" r=".75">${stops([[0, AMBER.light], [0.6, AMBER.mid], [1, AMBER.dark]])}</radialGradient>`;
}

/** Lace: flowers with five petals, leaves and thin threads on a tile that repeats. */
function lacePattern() {
  const flower = (cx, cy, r) => {
    let petals = "";
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
      petals += `<circle cx="${r1(cx + r * Math.cos(a))}" cy="${r1(cy + r * Math.sin(a))}" r="${r1(r * 0.78)}"/>`;
    }
    return petals + `<circle cx="${cx}" cy="${cy}" r="${r1(r * 0.55)}" fill="${TOP.light}"/>`;
  };
  return `<pattern id="${ID}lace" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(12)">` +
    `<g fill="${TOP.base}">${flower(7, 7, 4.2)}${flower(20, 20, 4.2)}` +
    '<ellipse cx="19.5" cy="6.5" rx="4.6" ry="2.3" transform="rotate(-38 19.5 6.5)"/>' +
    '<ellipse cx="6.5" cy="19.5" rx="4.6" ry="2.3" transform="rotate(-38 6.5 19.5)"/>' +
    '<circle cx="13" cy="13" r="1.7"/><circle cx="13" cy="0" r="1.4"/><circle cx="13" cy="26" r="1.4"/>' +
    '<circle cx="0" cy="13" r="1.4"/><circle cx="26" cy="13" r="1.4"/></g>' +
    `<path d="M7 7L19.5 6.5L20 20L6.5 19.5ZM7 7L13 13L20 20M19.5 6.5L13 13L6.5 19.5M0 0L7 7M26 26L20 20M26 0L19.5 6.5M0 26L6.5 19.5" ` +
    `fill="none" stroke="${TOP.base}" stroke-width="1.1"/>` +
    `<path d="M16.5 5.4Q19.5 4.6 22.5 7.4M3.5 18.4Q6.5 17.6 9.5 20.4" fill="none" stroke="${TOP.light}" stroke-width=".7" opacity=".8"/>` +
    "</pattern>";
}

const eyeShape = (x) => `M${x - 12} 142Q${x - 1} 130.5 ${x + 12} 141Q${x} 149.5 ${x - 12} 142Z`;

/** One eye. `x` is the centre, `flip` mirrors the shape for the right eye (the outer corner is then on the right). */
function eye(x, flip) {
  const side = flip ? "R" : "L";
  const m = flip ? (d) => mirror(d) : (d) => d;
  // The paths are written for the left eye at x = 96. The right eye is its mirror image (centre 144).
  const lx = 96;
  return `<g clip-path="${url(`eye${side}`)}">` +
    `<path d="${m(eyeShape(lx))}" fill="#fff"/>` +
    `<path d="${m(`M${lx - 12} 142Q${lx - 1} 130.5 ${lx + 12} 141L${lx + 12} 136L${lx - 12} 136Z`)}" fill="#8c6a5c" opacity=".16"/>` +
    `<g class="iris"><circle cx="${x}" cy="140.4" r="6.5" fill="${url("iris")}"/>` +
    `<circle cx="${x}" cy="140.4" r="6.5" fill="none" stroke="${EYE.rim}" stroke-width=".9" opacity=".8"/>` +
    `<circle cx="${x}" cy="140.4" r="2.8" fill="#161312"/>` +
    `<circle cx="${x + 2.2}" cy="138.2" r="1.7" fill="#fff"/><circle cx="${x - 2.2}" cy="142.6" r=".8" fill="#fff" opacity=".75"/></g>` +
    `<g class="lid"><path d="${m(`M${lx - 14} 116L${lx + 14} 116L${lx + 14} 142Q${lx} 151 ${lx - 14} 143Z`)}" fill="${SKIN.lid}"/></g>` +
    "</g>" +
    `<path d="${m(`M${lx - 10.5} 136.4Q${lx - 1} 127.2 ${lx + 10.5} 135.6`)}" fill="none" stroke="${SKIN.shade}" stroke-width="1.1" ` +
    'stroke-linecap="round" opacity=".55"/>' +
    `<path d="${m(`M${lx - 10} 145Q${lx} 150 ${lx + 10} 144`)}" fill="none" stroke="${SKIN.shade}" stroke-width=".9" ` +
    'stroke-linecap="round" opacity=".6"/>' +
    `<g class="lashU" fill="none" stroke="${LASH}" stroke-linecap="round">` +
    `<path d="${m(`M${lx - 13} 142.6Q${lx - 1} 129.6 ${lx + 12.5} 141`)}" stroke-width="2.3"/>` +
    `<path d="${m(`M${lx - 12.6} 142L${lx - 15} 140.2M${lx - 10.6} 139L${lx - 12.6} 136.6`)}" stroke-width="1.1"/></g>` +
    `<path class="lashC" d="${m(`M${lx - 12.5} 142.4Q${lx} 150 ${lx + 12.3} 141.5`)}" fill="none" stroke="${LASH}" stroke-width="2.1" ` +
    'stroke-linecap="round" opacity="0"/>';
}

function earring(x, name) {
  return `<g class="${name}"><path d="M${x} 165L${x} 172.4" stroke="#b9bdc8" stroke-width="1.1" stroke-linecap="round"/>` +
    `<circle cx="${x}" cy="172.6" r="1" fill="#d6d9e0"/>` +
    amberStone(x, 179, 6) + "</g>";
}

function strands(paths, color, width, opacity) {
  return `<path d="${paths.join("")}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" opacity="${opacity}"/>`;
}

function curl(name, flip) {
  const m = flip ? mirror : (d) => d;
  return `<g class="${name}"><path d="${m(CURL_LEFT)}" fill="${url("hair")}"/>` +
    strands(CURL_LEFT_DARK.map(m), HAIR.dark, 1.3, 0.7) + strands(CURL_LEFT_LIGHT.map(m), HAIR.shine, 1.3, 0.75) + "</g>";
}

function buildSvg() {
  const defs = "<defs>" + gradients() + lacePattern() +
    `<clipPath id="${ID}eyeL"><path d="${eyeShape(96)}"/></clipPath>` +
    `<clipPath id="${ID}eyeR"><path d="${mirror(eyeShape(96))}"/></clipPath></defs>`;

  const background = `<rect x="0" y="0" width="240" height="320" fill="${url("bg")}"/>` +
    `<ellipse cx="120" cy="130" rx="120" ry="120" fill="${url("glow")}"/>`;

  const headBack = '<g class="headBack">' +
    `<path d="${HAIR_BACK}" fill="${url("hair")}"/>` +
    `<path d="M76 150L164 150C164 180 160 197 153 203.5Q120 210 87 203.5C80 197 76 180 76 150Z" fill="${HAIR.under}"/>` +
    "</g>";

  const body = '<g class="body">' +
    `<path d="M102 194L102 224C99 233 91 237 82 240L158 240C149 237 141 233 138 224L138 194Z" fill="${url("neck")}"/>` +
    `<ellipse cx="120" cy="241" rx="34" ry="11" fill="${SKIN.mid}"/>` +
    `<path d="M102 207Q120 224 138 207L138 196L102 196Z" fill="#7a4a36" opacity=".22"/>` +
    `<path d="${BODY}" fill="${SKIN.mid}"/>` +
    `<path d="${BODY}" fill="${url("sheer")}"/>` +
    `<path d="${BODY}" fill="${url("lace")}"/>` +
    // Soft shade at the two sides gives the shoulders a round form.
    `<path d="M6 322C8 276 42 250 92 236C66 256 44 284 40 322Z" fill="${TOP.dark}" opacity=".3"/>` +
    `<path d="M234 322C232 276 198 250 148 236C174 256 196 284 200 322Z" fill="${TOP.dark}" opacity=".3"/>` +
    `<path d="${NECKLINE}" fill="none" stroke="${TOP.dark}" stroke-width="3.4" stroke-linecap="round"/>` +
    `<path d="M93 238.6Q120 261 147 238.6" fill="none" stroke="${TOP.base}" stroke-width="4.2" stroke-linecap="round" ` +
    'stroke-dasharray=".1 5.1"/>' +
    '<g class="necklace">' +
    '<path d="M104 225Q110 243 120 257Q130 243 136 225" fill="none" stroke="#1d1a1c" stroke-width="1.5" stroke-linecap="round" ' +
    'stroke-linejoin="round"/>' +
    '<rect x="118.3" y="255.2" width="3.4" height="5.6" rx="1.3" fill="#d6d9e0" stroke="#8d93a0" stroke-width=".5"/>' +
    amberStone(120, 269.5, 9.5) +
    "</g></g>";

  const face = `<path d="${FACE}" fill="${url("skin")}"/>` +
    `<path d="${FRINGE}" fill="#a8683f" opacity=".2" transform="translate(0 3.5)"/>` +
    `<g class="cheeks"><ellipse cx="87" cy="169" rx="14" ry="9" fill="${url("blush")}"/>` +
    `<ellipse cx="153" cy="169" rx="14" ry="9" fill="${url("blush")}"/></g>` +
    `<path d="M97 171Q93.5 179 96.5 187M143 171Q146.5 179 143.5 187" fill="none" stroke="${SKIN.shade}" stroke-width="1" ` +
    'stroke-linecap="round" opacity=".3"/>' +
    `<path d="M117.4 158Q114.4 167 117.6 170.6Q120.6 172.8 124.2 171" fill="none" stroke="${SKIN.shade}" stroke-width="1.6" ` +
    'stroke-linecap="round" opacity=".85"/>' +
    '<ellipse cx="119.6" cy="159" rx="1.8" ry="7" fill="#fff" opacity=".2"/><circle cx="120.2" cy="167" r="2.6" fill="#fff" opacity=".22"/>' +
    eye(96, false) + eye(144, true) +
    `<g class="brows" fill="none" stroke="#a37a43" stroke-width="3" stroke-linecap="round" opacity=".92">` +
    '<path d="M83 127Q95 120 109 125"/><path d="M131 125Q145 120 157 127"/></g>' +
    '<path class="inner" fill="#5a1622"/><path class="teeth" fill="#fffdf8"/><path class="tongue" fill="#d8697a"/>' +
    `<path class="lipU" fill="${LIP.upper}"/><path class="lipL" fill="${LIP.lower}"/><path class="lipShine" fill="#fff" opacity=".32"/>`;

  const frontHair = `<path d="${FRINGE}" fill="${url("hair")}"/>` +
    `<ellipse cx="138" cy="60" rx="20" ry="5" fill="${HAIR.root}" opacity=".4"/>` +
    strands(FRINGE_DARK, HAIR.dark, 1.2, 0.5) + strands(FRINGE_LIGHT, HAIR.shine, 1.2, 0.6);

  const head = '<g class="head">' + curl("curlL", false) + curl("curlR", true) + face + frontHair +
    earring(68, "earL") + earring(172, "earR") + "</g>";

  return `<svg viewBox="15 22 210 274" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" ` +
    `data-character="${DETAILED_ID}">` + defs + background + '<g class="fig">' + headBack + body + head + "</g></svg>";
}

// ---------------------------------------------------------------------------
// Mouth
// ---------------------------------------------------------------------------

/**
 * Path data of the mouth.
 * open: 0 (closed) to 1 (wide open). wide: -1 (round, "o") to 1 (smile: wider, with the corners up).
 */
function mouthPaths(open, wide) {
  const o = clamp(open, 0, 1);
  const w = clamp(wide, -1, 1);
  const cx = 120;
  const y = 187.5;
  const hw = 16.5 + 5.5 * w - 2.5 * o;
  const L = r1(cx - hw);
  const R = r1(cx + hw);
  const cy = r1(y - 3.6 * w);
  const top = y - 1.5 * o;
  const peak = r1(top - 5.2);
  const uBot = top + 1.2 - 0.6 * o;
  const gap = 15 * o;
  const lTop = y + 1.2 + gap;
  const lBot = y + 8 + gap * 1.05;
  const tooth = Math.min(5, 0.6 + gap * 0.5);
  const shine = (cy + lTop + 1.5) / 2 + 1.6;
  return {
    lipU: `M${L} ${cy}Q${cx - 8} ${r1(peak - 2.5)} ${cx - 3} ${peak}Q${cx} ${r1(peak + 1.6)} ${cx + 3} ${peak}` +
      `Q${cx + 8} ${r1(peak - 2.5)} ${R} ${cy}Q${cx} ${r1(uBot + 2.5)} ${L} ${cy}Z`,
    lipL: `M${L} ${cy}Q${cx} ${r1(lTop + 1.5)} ${R} ${cy}Q${cx} ${r1(lBot + 3)} ${L} ${cy}Z`,
    inner: `M${r1(L + 1.5)} ${cy}Q${cx} ${r1(uBot + 1)} ${r1(R - 1.5)} ${cy}Q${cx} ${r1(lTop + 3)} ${r1(L + 1.5)} ${cy}Z`,
    teeth: o > 0.06
      ? `M${r1(L + 4.5)} ${r1(cy + 0.4)}Q${cx} ${r1(uBot + 1.6)} ${r1(R - 4.5)} ${r1(cy + 0.4)}` +
        `Q${cx} ${r1(uBot + 1.6 + 2 * tooth)} ${r1(L + 4.5)} ${r1(cy + 0.4)}Z`
      : "",
    tongue: o > 0.45
      ? `M${cx - 7} ${r1(lTop - 1)}Q${cx} ${r1(lTop - 6 * o)} ${cx + 7} ${r1(lTop - 1)}Q${cx} ${r1(lTop + 3)} ${cx - 7} ${r1(lTop - 1)}Z`
      : "",
    lipShine: `M${cx - 6} ${r1(shine)}Q${cx} ${r1(shine + 2.4)} ${cx + 6} ${r1(shine)}Q${cx} ${r1(shine + 4)} ${cx - 6} ${r1(shine)}Z`,
  };
}

/** The mouth when she does not speak: a smile with a thin line of teeth while she listens or waits. */
function mouthRest(state) {
  if (state === "listening" || state === "idle") return { open: 0.2, wide: 0.85 };
  if (state === "thinking" || state === "working" || state === "loading") return { open: 0, wide: 0.15 };
  return { open: 0, wide: 0.4 };
}

// ---------------------------------------------------------------------------
// Motion
// ---------------------------------------------------------------------------

/** Angle of the free head motion (degrees) at a time. The parts that hang use its value at an earlier time. */
const headSway = (t) => Math.sin(t / 1700) * 1.3 + Math.sin(t / 2900 + 1.3) * 0.7;
const figSway = (t) => Math.sin(t / 2300) * 0.6;

const GAZE_PERIOD_MS = 2400;
const GAZE_MOVE_MS = 140;
const noise = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Where the eyes look in one period: most times at the user, sometimes a little to the side. */
function gazeTarget(period) {
  if (noise(period) < 0.55) return [0, 0];
  return [(noise(period + 0.31) - 0.5) * 3.4, (noise(period + 0.67) - 0.5) * 1.4];
}

function gaze(t) {
  const period = Math.floor(t / GAZE_PERIOD_MS);
  const u = clamp((t - period * GAZE_PERIOD_MS) / GAZE_MOVE_MS, 0, 1);
  const eased = u * u * (3 - 2 * u);
  const from = gazeTarget(period - 1);
  const to = gazeTarget(period);
  return [lerp(from[0], to[0], eased), lerp(from[1], to[1], eased)];
}

/** How much of each mood is active (0 to 1). The page gives eased values; without them the state gives 0 or 1. */
function moods(state, mix) {
  const busy = state === "thinking" || state === "working" || state === "loading";
  return {
    listening: clamp(mix?.listening, 0, 1, state === "listening" ? 1 : 0),
    busy: clamp(mix?.busy, 0, 1, busy ? 1 : 0),
  };
}

/**
 * Attributes of the animated parts at a time. Pure: the same input gives the same output.
 * Input: `{ now, state, mouthOpen, mouthWide, blink, mix }`; `blink` is 1 for an open eye and 0 for a closed eye.
 */
function pose({ now, state, mouthOpen, mouthWide, blink, mix }) {
  const t = Number.isFinite(now) ? now : 0;
  const open = clamp(mouthOpen, 0, 1);
  const smile = clamp(mouthWide, 0, 1);
  const lidOpen = clamp(blink, 0, 1, 1);
  // The upper lash line goes down with the lid. Near the closed position the lash line of the closed eye replaces it.
  const lashOpen = Math.min(1, lidOpen / 0.3);
  const { listening, busy } = moods(state, mix);

  const breath = Math.sin(t / 750);
  const fig = figSway(t);
  const sway = headSway(t);
  const headAngle = sway + open * 0.9 + listening * 1.6 - busy * 2 + busy * Math.sin(t / 500) * 0.5;
  const headShift = Math.sin(t / 1100) * 0.5 - Math.sin((t - 250) / 750) * 0.45;
  const headTransform = `rotate(${n2(headAngle)} 120 212) translate(0 ${n2(headShift)})`;

  // Parts that hang: they stay vertical and follow the head with a delay.
  const curlAngle = (delay, phase) => clamp((headSway(t - delay) - sway) * 1.6 + Math.sin(t / 1300 + phase) * 0.5, -4, 4);
  const earAngle = (delay) => clamp(-(headAngle + fig) * 0.9 + (headSway(t - delay) - sway) * 3, -12, 12);
  const necklaceAngle = clamp(-fig + (figSway(t - 320) - fig) * 4 + Math.sin(t / 900) * 0.35, -4, 4);

  const [gx, gy] = gaze(t);
  const calm = 1 - listening;
  const irisX = gx * calm - busy * 1.2;
  const irisY = gy * calm - busy * 0.9;
  const browShift = -2.4 * listening + 1.2 * busy - open * 1.6 * calm * (1 - busy);

  return {
    fig: { transform: `rotate(${n2(fig)} 120 330)` },
    headBack: { transform: headTransform },
    head: { transform: headTransform },
    body: { transform: `translate(0 ${n2(-0.7 * breath)})` },
    necklace: { transform: `rotate(${n2(necklaceAngle)} 120 226)` },
    curlL: { transform: `rotate(${n2(curlAngle(240, 0))} 62 110)` },
    curlR: { transform: `rotate(${n2(curlAngle(280, 2.1))} 178 110)` },
    earL: { transform: `rotate(${n2(earAngle(300))} 68 165)` },
    earR: { transform: `rotate(${n2(earAngle(340))} 172 165)` },
    iris: { transform: `translate(${n2(irisX)} ${n2(irisY)})` },
    lid: { transform: `translate(0 ${n2(-16 * lidOpen)})` },
    lashU: { transform: `translate(0 ${n2(7 * (1 - lidOpen))})`, opacity: n2(lashOpen) },
    lashC: { opacity: n2(1 - lashOpen) },
    brows: { transform: `translate(0 ${n2(browShift)})` },
    cheeks: { transform: `translate(0 ${n2(-1.4 * smile)})` },
  };
}

export const detailedRig = { id: DETAILED_ID, svg: buildSvg(), mouthPaths, mouthRest, pose };
