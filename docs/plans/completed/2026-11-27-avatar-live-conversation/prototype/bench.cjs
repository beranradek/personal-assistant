const s = require('sherpa-onnx-node');
const M = __dirname + '/../models/';
const T = M + 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11/';
let t = Date.now();
const tts = new s.OfflineTts({ model: { supertonic: {
  durationPredictor: T+'duration_predictor.int8.onnx', textEncoder: T+'text_encoder.int8.onnx',
  vectorEstimator: T+'vector_estimator.int8.onnx', vocoder: T+'vocoder.int8.onnx',
  ttsJson: T+'tts.json', unicodeIndexer: T+'unicode_indexer.bin', voiceStyle: T+'voice.bin' },
  numThreads: 4, debug: false, provider: 'cpu' }, maxNumSentences: 1 });
console.log('tts load ms', Date.now()-t, 'speakers', tts.numSpeakers, 'sr', tts.sampleRate);
const P = M + 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/';
t = Date.now();
const asr = new s.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: {
  transducer: { encoder: P+'encoder.int8.onnx', decoder: P+'decoder.int8.onnx', joiner: P+'joiner.int8.onnx' },
  tokens: P+'tokens.txt', numThreads: 4, provider: 'cpu', debug: 0, modelType: 'nemo_transducer' } });
console.log('asr load ms', Date.now()-t);
const texts = { cs: ['Jasně, podívám se na to.', 'Otevřela jsem váš kalendář a zítra v devět hodin máte poradu s týmem, potom už jen oběd ve dvanáct třicet.'],
  en: ['Sure, I will check that for you right now.'] };
const sids = (process.argv[2] || '0').split(',').map(Number);
for (const sid of sids) for (const lang of Object.keys(texts)) texts[lang].forEach((text, i) => {
  for (const steps of [5]) {
    t = Date.now();
    const a = tts.generate({ text, sid, speed: 1.05, generationConfig: { sid, speed: 1.05, numSteps: steps, extra: { lang } } });
    const ms = Date.now()-t, dur = a.samples.length / a.sampleRate;
    const f = `out/st_${lang}${i}_sid${sid}.wav`;
    s.writeWave(f, { samples: a.samples, sampleRate: a.sampleRate });
    t = Date.now();
    const st = asr.createStream(); st.acceptWaveform({ samples: a.samples, sampleRate: a.sampleRate });
    asr.decode(st); const r = asr.getResult(st).text;
    console.log(`sid${sid} ${lang}${i} steps${steps}: tts ${ms}ms for ${dur.toFixed(1)}s audio | asr ${Date.now()-t}ms -> "${r}"`);
  }
});
