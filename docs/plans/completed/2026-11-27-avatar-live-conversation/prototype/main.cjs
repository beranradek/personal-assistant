// THROWAWAY SPIKE - not product code
const { app, BrowserWindow, ipcMain, session, screen } = require('electron');
const { spawn } = require('child_process');
const s = require('sherpa-onnx-node');
const M = __dirname + '/../models/';
const SID = Number(process.env.SID || 0);
const SMALL = { w: 84, h: 84 }, BIG = { w: 640, h: 440 };
let win, expanded = false, turn = 0, speaking = false, muted = false, child = null, history = [];

const T = M + 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11/';
const tts = new s.OfflineTts({ model: { supertonic: {
  durationPredictor: T+'duration_predictor.int8.onnx', textEncoder: T+'text_encoder.int8.onnx',
  vectorEstimator: T+'vector_estimator.int8.onnx', vocoder: T+'vocoder.int8.onnx',
  ttsJson: T+'tts.json', unicodeIndexer: T+'unicode_indexer.bin', voiceStyle: T+'voice.bin' },
  numThreads: 4, provider: 'cpu' }, maxNumSentences: 1 });
const P = M + 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/';
const asr = new s.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: {
  transducer: { encoder: P+'encoder.int8.onnx', decoder: P+'decoder.int8.onnx', joiner: P+'joiner.int8.onnx' },
  tokens: P+'tokens.txt', numThreads: 4, provider: 'cpu', modelType: 'nemo_transducer' } });
const vad = new s.Vad({ sileroVad: { model: M+'silero_vad.onnx', threshold: 0.5, minSpeechDuration: 0.25,
  minSilenceDuration: 0.5, windowSize: 512 }, sampleRate: 16000, numThreads: 1 }, 60);

const send = (ch, ...a) => win && !win.isDestroyed() && win.webContents.send(ch, ...a);
const log = (m) => { console.log(m); send('log', m); };
const isCs = (t) => /[ěščřžýáíéúůďťň]/i.test(t) || /\b(je|se|na|to|že|jsem|jak|co|prosím|ano|ne)\b/i.test(t);

function ask(prompt) {
  return new Promise((res) => {
    const sys = 'You are a voice assistant avatar. Answer in the language of the user (Czech or English). ' +
      'Spoken style, 1-3 short sentences, no markdown, no lists, no emoji.';
    const hist = history.slice(-12).map(h => `${h.r}: ${h.t}`).join('\n');
    child = spawn('claude', ['-p', '--model', 'haiku', '--tools', '', '--append-system-prompt', sys,
      (hist ? 'Conversation so far:\n' + hist + '\n\n' : '') + 'User: ' + prompt], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => console.error(String(d)));
    child.on('close', () => res(out.trim())); child.on('error', () => res(''));
  });
}

async function onUtterance(samples) {
  const my = ++turn; let t0 = Date.now();
  const st = asr.createStream(); st.acceptWaveform({ samples, sampleRate: 16000 }); asr.decode(st);
  const text = asr.getResult(st).text.trim(); const tAsr = Date.now() - t0; console.log('heard:', text);
  if (text.length < 2) return;
  send('msg', 'user', text); history.push({ r: 'User', t: text });
  send('state', 'thinking'); t0 = Date.now();
  const reply = (await ask(text)) || (isCs(text) ? 'Omlouvám se, něco se nepovedlo.' : 'Sorry, something went wrong.');
  const tLlm = Date.now() - t0;
  if (my !== turn) return;
  send('msg', 'bot', reply); history.push({ r: 'Assistant', t: reply });
  const parts = reply.match(/[^.!?…]+[.!?…]*\s*/g) || [reply]; let first = true;
  for (const p of parts) {
    if (!p.trim()) continue; t0 = Date.now();
    const a = await tts.generateAsync({ text: p.trim(), sid: SID, speed: 1.05, enableExternalBuffer: false,
      generationConfig: { sid: SID, speed: 1.05, numSteps: 5, extra: { lang: isCs(p) ? 'cs' : 'en' } } });
    if (my !== turn) return;
    if (first) { log(`timing: stt ${tAsr} ms | agent ${tLlm} ms | first tts ${Date.now() - t0} ms`); first = false; }
    speaking = true; send('audio', my, a.samples, a.sampleRate);
  }
}

let hot = 0;
ipcMain.on('pcm', (_e, buf) => {
  if (muted) return;
  if (process.env.TEST_WAV) return;
  feed(new Float32Array(buf));
});
function feed(f) { vad.acceptWaveform(f);
  if (vad.isDetected()) { hot++; if (speaking && hot === 8) { turn++; speaking = false; child && child.kill(); send('stop'); log('barge-in'); }
    if (hot === 3 && !speaking) send('state', 'listening'); } else hot = 0;
  while (!vad.isEmpty()) { const seg = vad.front(false); vad.pop(); console.log('segment', seg.samples.length); onUtterance(seg.samples).catch(e => console.error('ERR', e)); }
}
if (process.env.TEST_WAV) setTimeout(() => { ipcMain.emit('toggle'); const w = s.readWave(process.env.TEST_WAV, false); const pad = new Float32Array(w.samples.length + 24000); pad.set(w.samples, 4000); console.log('feeding', pad.length); for (let i = 0; i + 512 <= pad.length; i += 512) feed(pad.slice(i, i + 512)); vad.flush(); feed(new Float32Array(512)); }, 4000);
if (process.env.TEST_WAV) setTimeout(async () => { const img = await win.webContents.capturePage(); require('fs').writeFileSync('out/shot.png', img.toPNG()); console.log('shot'); }, 20000);
ipcMain.on('idle', () => { speaking = false; });
ipcMain.on('mute', (_e, m) => { muted = m; vad.reset(); });
ipcMain.on('quit', () => app.quit());
ipcMain.on('move', (_e, dx, dy) => { const [x, y] = win.getPosition(); win.setPosition(x + dx, y + dy); });
ipcMain.on('toggle', () => {
  expanded = !expanded; const b = win.getBounds(), n = expanded ? BIG : SMALL;
  win.setBounds({ x: b.x + b.width - n.w, y: b.y + b.height - n.h, width: n.w, height: n.h }); send('expanded', expanded);
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => perm === 'media');
  const wa = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({ width: SMALL.w, height: SMALL.h, x: wa.x + wa.width - SMALL.w - 40, y: wa.y + wa.height - SMALL.h - 40,
    frame: false, transparent: true, resizable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } });
  win.setAlwaysOnTop(true, 'screen-saver'); win.setVisibleOnAllWorkspaces(true);
  win.loadFile('index.html');
  win.webContents.on('console-message', (e) => console.log('[renderer]', e.message));
});
app.on('window-all-closed', () => app.quit());
