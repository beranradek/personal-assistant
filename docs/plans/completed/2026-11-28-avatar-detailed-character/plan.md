# Avatar Detailed Character Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Add the detailed, animated avatar character `blonde-lace-top`, selected with `avatar.character`.

**Architecture:** Each drawing is a "rig" with `svg`, `mouthPaths`, `mouthRest` and a pure `pose` function. `app.js` computes mouth
and blink, calls `pose`, and applies the returned attributes to the elements by class name. The classic drawing keeps its numbers.

**Tech Stack:** Plain ES modules in the Electron shell (`src/avatar/shell`), inline SVG, vitest.

**Status:** completed 2026-11-28. Additions during the build: the page gives eased mood values (`mix`) to `pose`, so a state
change does not make the parts jump; the upper lash line moves down with the eyelid (class `lashC` is the closed-eye lash line).

**Spec:** `docs/plans/active/2026-11-28-avatar-detailed-character/design.md`

## Global Constraints

- No raster image, no new dependency, no new configuration key.
- The reference photo and personal names do not go into the repository.
- The 7 current variants and the default `brown-red-dress` keep their look and motion.
- Drawing modules are pure (no DOM access). No inline scripts (page CSP).
- `viewBox="15 22 210 274"`, `preserveAspectRatio="xMidYMid slice"`, coordinate space 240 x 320, as the classic drawing.
- Gradient, pattern and clip ids start with `av-<character id>-`.
- Lines about 140 characters maximum. Short dashes only.

## Review Focus

- Unknown or empty `character` id: the default classic character shows, with its classic motion.
- `pose` input with `NaN` or very large time: the output has no `NaN`, `undefined` or `Infinity`.
- `init` called two times (demo mode does this): the element cache is reset, the second character animates.
- Collapsed 72 px circle: the face is in the centre and no part is cut in a bad place.
- A `pose` key with no element in the SVG (or the reverse): nothing throws, and a test finds the mismatch.

---

### Task 1: Rig interface and classic rig

**Files:**
- Modify: `src/avatar/shell/character.js`, `src/avatar/shell/app.js` (frame loop, `init`, `applyMouth`)
- Test: `src/avatar/shell/character.test.ts`

**Interfaces - produces:**

```js
/** @returns {{ id: string, svg: string, mouthPaths(open, wide): Record<string,string>,
 *   mouthRest(state): { open: number, wide: number },
 *   pose(input: { now: number, state: string, mouthOpen: number, mouthWide: number, blink: number })
 *     : Record<string, Record<string,string>> }}   // class name -> attribute name -> value
 */
export function rigFor(id)
```

- [x] **Step 1: Failing tests** in `character.test.ts`:
  - `rigFor("no-such-character").id === "brown-red-dress"`; `rigFor(id).svg === characterSvg(id)` for the 7 classic ids.
  - Classic `mouthRest`: `{ open: 0, wide: 0.35 }` for `listening` and `idle`, `{ open: 0, wide: 0 }` for other states.
  - Classic `pose({ now: 1000, state: "thinking", mouthOpen: 0.5, mouthWide: 0, blink: 0.5 })` equals the transforms that the
    current `frame()` code makes: `head.transform`, `eye.transform === "scale(1 0.50)"`, `brows.transform === "translate(0 1.50)"`.
  - For each rig and each state: each `pose` key and each `mouthPaths` key is a `class="..."` in `svg`; no `NaN|undefined|Infinity`
    for `now` in `[0, 1e12, NaN]`.
- [x] **Step 2:** `npx vitest run src/avatar/shell/character.test.ts` - the new tests fail.
- [x] **Step 3:** Implement `rigFor` and the classic rig in `character.js`. Non-finite `now` is used as 0.
- [x] **Step 4:** `app.js`: keep one `rig` (set in `init`), a per-`init` element cache, `mouthRest` for the rest shape
  (`open` target = `max(audio open, rest open)`), and apply `rig.pose(...)` with `setAttribute`. Remove the fixed head, eye and
  brows code.
- [x] **Step 5:** Tests pass. Demo screenshot of `brown-red-dress` looks as before (see Task 3 for the command).

### Task 2: Detailed drawing `blonde-lace-top`

**Files:**
- Create: `src/avatar/shell/character-detailed.js`
- Modify: `src/avatar/shell/character.js` (`rigFor` gives the detailed rig for `blonde-lace-top`)
- Test: `src/avatar/shell/character-detailed.test.ts`

**Interfaces - produces:** `export const DETAILED_ID = "blonde-lace-top"`, `export const detailedRig` (rig shape of Task 1).

Animated classes: `fig` (whole figure), `headBack` and `head` (same transform), `body` (breathing), `necklace`, `curlL`, `curlR`,
`earL`, `earR`, `iris`, `lid`, `lashU`, `brows`, `cheeks`. Mouth classes: `lipU`, `lipL`, `inner`, `teeth`, `tongue`, `lipShine`.

- [x] **Step 1: Failing tests:**
  - The SVG has `data-character="blonde-lace-top"`, all animated and mouth classes, a `<pattern` (lace), 2 `<clipPath` (eyes),
    ids with the prefix `av-blonde-lace-top-`, and the green iris colour.
  - `mouthRest("idle")` has `wide > 0.5` (smile); `mouthPaths(0.1, 0.7).teeth !== ""`; `mouthPaths(0, 0).teeth === ""`.
  - `pose` with `blink: 0.08` gives a `lid` transform different from `blink: 1`; `head` and `headBack` transforms are equal.
  - `pose` is pure: two calls with the same input give equal output.
  - `CHARACTERS` still has only the 7 classic ids; `rigFor("blonde-lace-top").id === "blonde-lace-top"`.
- [x] **Step 2:** Tests fail.
- [x] **Step 3:** Implement the drawing (layer order of the spec), `mouthPaths`, `mouthRest` and `pose`. Pendulum parts use the
  head angle at an earlier time (`angle(now - delay) - angle(now)`), so `pose` needs no state.
- [x] **Step 4:** Tests pass.

### Task 3: Visual tuning, documents

**Files:** `README.md` (the `character` row), `CLAUDE.md` (avatar row: mention the rig files), this plan folder.

- [x] **Step 1:** Build and take demo screenshots for `collapsed`, `card`, `bubble`, `chat`:
  set `PA_AVATAR_DEMO=1`, `PA_AVATAR_DEMO_LAYOUT=<layout>`, `PA_AVATAR_DEMO_CHARACTER=blonde-lace-top`, `PA_AVATAR_DEMO_SHOT=<png>`
  and run `electron --ozone-platform=x11 dist/avatar/shell/main.cjs` (Electron is in `<dataDir>/avatar/runtime`).
- [x] **Step 2:** Make a pose sheet (blink closed, mouth shapes, each state) and examine it. Tune paths, colours and amplitudes.
  Compare with the reference photo. Examine the circle crop, the neckline lace edge and the hair edges.
- [x] **Step 3:** Update `README.md` and `CLAUDE.md`. Run the full test suite and the build.
- [x] **Step 4:** Move this folder to `docs/plans/completed/`.
