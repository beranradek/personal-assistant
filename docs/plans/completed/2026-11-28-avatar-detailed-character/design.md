# Avatar: detailed character `blonde-lace-top` - design

Date: 2026-11-28. Status: approved and implemented.

## Intent

The avatar has 7 character variants. They share one simple drawing. The user wants one more visual representation that is more
detailed, has more motion, and is modelled on a reference photo of a woman. The user selects it in configuration. The current
drawings stay available and the default does not change.

## Goals

- New character id `blonde-lace-top`, selected with `avatar.character` in `settings.json` (the existing switch).
- A stylised likeness of the reference photo:
  - Blonde wavy hair to the chin, darker roots, a soft fringe that is swept to the side, loose curls at the two sides.
  - Green eyes (decision of the user), lashes, soft lids, light brows.
  - Warm smile at rest, rounded face, light rosy cheeks.
  - Burgundy lace top with a round neckline. Skin shows through the lace at the shoulders and the upper chest.
  - Thin black cord with a hexagon amber pendant with gold flakes. Hexagon amber earrings.
  - Warm cream background.
- More motion than the current drawing:
  - Breathing: shoulders and chest rise and fall slowly.
  - Head: sway and nod as today, plus a small tilt.
  - Hair: the side curls follow the head with a small delay.
  - Earrings and pendant: swing as pendulums, driven by the head motion.
  - Eyes: eyelids close for the blink (not a vertical squash of the eye), irises make small gaze shifts.
  - Mouth: lip sync from the played audio as today, with a smile shape at rest and an upper tooth row that shows in the smile.
  - Brows and cheeks react to the state (listening, thinking, working, speaking).
- Correct look in the two sizes: the 72 px circle (face only) and the 230 x 300 px card (face, shoulders, pendant).

## Non-goals

- No photo-real portrait. No raster image. No new dependency.
- No change of the 7 current variants or of the default `brown-red-dress`.
- No new configuration key. No change of the host, the protocol or the speech pipeline.
- No viseme data from TTS. The mouth stays driven by the audio level, as today.

## Anti-goals

- The reference photo must not go into the repository, and no personal name must be in code, tests or documents.
- The current characters must not change their look or motion.
- The drawing must not look uncanny. A clean illustration is better than a near-photo.

## Constraints

- The shell is plain JavaScript, copied to `dist` by `scripts/copy-avatar-shell.mjs`. No build step, no bundler.
- The page CSP permits no inline scripts and no remote resources. All is inline SVG that the modules make.
- Drawing modules are pure functions with no DOM access, so vitest can test them in Node.
- Line length about 140 characters. Path data can be longer only if a split makes it less clear.

## Approaches

1. **SVG drawn in code (selected).** Vector layers with gradients, a lace `<pattern>`, and named groups for the animated parts.
   Sharp at all sizes, small, testable, no dependency, no photo in the repository. The likeness is stylised.
2. **Raster illustration cut into layers.** Closer likeness. Rejected: the supplied image is a photo, not an illustration. It has
   an open smile with teeth, so there is no closed-mouth base for lip sync, and the hair covers parts that must move. An image
   model must first make a clean illustration and separate layers. The asset is large and the mouth motion looks pasted on.
3. **Warp of the photo itself.** Rejected: not an illustration, uncanny result, the photo of a real person goes into the product.

## Design

### Structure (builder call)

Each drawing becomes a "rig" with the same three functions. `app.js` does not know which drawing is active.

- `svg(id)` - markup of the character.
- `mouthPaths(open, wide)` - path data of the mouth parts for this drawing.
- `pose(input)` - pure function. Input: time, avatar state, mouth opening, blink value. Output: a map from a part class name to
  attribute values (for example `{ head: { transform: "..." }, earL: { transform: "..." } }`).

Files in `src/avatar/shell/`:

- `character.js` - stays the entry point. Keeps `CHARACTERS`, `DEFAULT_CHARACTER`, `characterSvg`, `mouthPaths` for the classic
  drawing. Adds `rigFor(id)`, which gives the classic rig or the detailed rig. An unknown id gives the default, as today.
- `character-detailed.js` - new. The drawing, the mouth and the pose of `blonde-lace-top`.
- `app.js` - the frame loop uses the rig: computes mouth and blink as today, calls `pose`, applies the result to the elements.
  The motion of the classic drawing moves into its `pose` function with the same numbers, so its look does not change.
- `scripts/copy-avatar-shell.mjs` - include the new file if the script has a file list.

Pendulum motion (earrings, pendant, curls) is computed from the time only (phase-shifted sines of the head motion), so `pose`
stays pure and needs no state between frames.

### Drawing

- Same coordinate space and `viewBox` as the classic drawing (240 x 320, `xMidYMid slice`), so the circle and the card crop the
  same way and the CSS does not change.
- Layer order, back to front: background, back hair, neck with shadow, body with lace, cord and pendant, ears and earrings, face,
  cheeks, eyes (white, iris, pupil, highlight, lid, lashes), brows, nose, mouth, front hair and fringe, hair highlights.
- Lace: a burgundy base with a `<pattern>` of small flower shapes. On the shoulders and upper chest the base is partly
  transparent over a skin layer.
- Gradient and pattern ids have the character id as a prefix, as today.

### Configuration and documents

- `avatar.character: "blonde-lace-top"` selects it. The schema stays `z.string()`. The id list in the documents gets the new id.
- `PA_AVATAR_DEMO_CHARACTER` and `?character=` in demo mode work with the new id with no change.

### Tests and verification

- Unit tests: the rig of each id has all parts; the detailed SVG has the classes that its `pose` and `mouthPaths` name; no
  `NaN` or `undefined` in the output for limit inputs; the classic `pose` gives the same transforms as the current code.
- Visual check in the real Electron shell in demo mode: collapsed circle, card, bubble and chat layouts, states listening,
  thinking and speaking, mouth closed and open. Compare with the reference photo for likeness. Pixel-level care for the crop in
  the circle, the lace edge at the neckline and the hair edges.

## Left to the builder

- Exact path data, colours and motion amplitudes. Tune them by eye in demo mode.
- The exact shape of the `pose` output and how `app.js` caches the elements.
