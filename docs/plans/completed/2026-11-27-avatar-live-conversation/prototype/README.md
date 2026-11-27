# Throwaway prototype (reference only)

Not product code. No tests, weak security settings. Kept as the reference for the character drawing (`gallery.html`, variant 7),
the mouth animation, the audio capture worklet and the sherpa-onnx model configuration.

To run: `npm i electron sherpa-onnx-node` in this folder, put the 3 models in `../models` (see `main.cjs`), then
`node_modules/.bin/electron --ozone-platform=x11 main.cjs`.
