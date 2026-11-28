// Avatar shell: page logic. Shows the character, the buttons and the text; handles the microphone and playback.
import { rigFor, DEFAULT_CHARACTER } from "./character.js";
import { createAudio } from "./audio.js";

const api = window.avatar;
const query = new URLSearchParams(location.search);
const demo = query.get("demo");

const face = document.getElementById("face");
const bubble = document.getElementById("bubble");
const chat = document.getElementById("chat");
const muteButton = document.getElementById("mute");
const showButton = document.getElementById("show");
const finishButton = document.getElementById("finish");
const composer = document.getElementById("composer");
const messageInput = document.getElementById("message");
const sendButton = document.getElementById("send");

/** A pointer press that moves less than this is a click, not a drag. */
const CLICK_SLOP_PX = 4;
/** The answer text stays this long after she stopped speaking. */
const BUBBLE_HIDE_MS = 2500;
const STATUS_TEXT = { loading: "Loading speech models…", thinking: "", working: "Working…", listening: "", idle: "", speaking: "" };

let expanded = false;
let muted = false;
let chatOpen = false;
let avatarState = "idle";
let answerText = "";
let statusText = "";
let errorText = "";
let playing = false;
let hideTimer = 0;
let currentLayout = "collapsed";
/** The active character: drawing, mouth shapes and motion. */
let rig = rigFor(DEFAULT_CHARACTER);
/** Elements of the animated parts, by class name. Reset when the character changes. */
const partNodes = new Map();
const messageNodes = new Map();

const audio = createAudio({
  onFrame: (samples) => api.send({ type: "pcm", samples }),
  onPlayback: (state) => {
    playing = state === "started";
    api.send({ type: "playback", state });
    renderText();
  },
  onError: (text) => {
    errorText = text;
    renderText();
  },
});

// ---------------------------------------------------------------------------
// Layout, microphone, text
// ---------------------------------------------------------------------------

function bubbleContent() {
  if (errorText) return { text: errorText, kind: "error" };
  if (answerText) return { text: answerText, kind: "" };
  if (statusText) return { text: statusText, kind: "status" };
  return null;
}

function renderText() {
  const content = bubbleContent();
  bubble.textContent = content ? content.text : "";
  bubble.className = content ? content.kind : "";
  // Long answers: keep the newest lines in view.
  bubble.scrollTop = bubble.scrollHeight;

  const layout = !expanded ? "collapsed" : chatOpen ? "chat" : content ? "bubble" : "card";
  if (layout !== currentLayout) {
    currentLayout = layout;
    document.body.dataset.layout = layout;
    api.setLayout(layout);
  }

  // The answer text stays for the full answer, and a short time after it.
  clearTimeout(hideTimer);
  if (answerText && !playing && avatarState === "idle") {
    hideTimer = setTimeout(() => {
      answerText = "";
      renderText();
    }, BUBBLE_HIDE_MS);
  }
}

function updateMic() {
  if (expanded && !muted) void audio.startMic();
  else audio.stopMic();
}

function setExpanded(value) {
  if (expanded === value) return;
  expanded = value;
  if (!expanded) {
    audio.stop();
    chatOpen = false;
    showButton.setAttribute("aria-pressed", "false");
  }
  api.send({ type: "expanded", value });
  updateMic();
  renderText();
}

function setState(value, detail) {
  avatarState = value;
  face.dataset.state = value;
  if (value !== "error") errorText = "";
  statusText = value === "working" && detail ? `Working: ${detail}…` : STATUS_TEXT[value] || "";
  renderText();
}

function addChatLine(role, text, extraClass) {
  const p = document.createElement("p");
  p.className = `${role}${extraClass ? ` ${extraClass}` : ""}`;
  const who = document.createElement("span");
  who.className = "who";
  who.textContent = role === "user" ? "You" : "Avatar";
  const body = document.createElement("span");
  body.className = "text";
  body.textContent = text;
  p.append(who, body);
  chat.querySelector(".empty")?.remove();
  chat.append(p);
  chat.scrollTop = chat.scrollHeight;
  return body;
}

function showMessage(msg) {
  const known = messageNodes.get(msg.id);
  if (known) known.textContent = msg.text;
  else messageNodes.set(msg.id, addChatLine(msg.role, msg.text));
  chat.scrollTop = chat.scrollHeight;
  if (msg.role === "user") {
    // A new turn: the old answer text goes away.
    answerText = "";
    errorText = "";
  } else {
    answerText = msg.text;
  }
  renderText();
}

function init(msg) {
  rig = rigFor(msg.character || DEFAULT_CHARACTER);
  face.innerHTML = rig.svg;
  partNodes.clear();
  applyMouth(0, 0);
  chat.textContent = "";
  messageNodes.clear();
  const earlier = Array.isArray(msg.earlier) ? msg.earlier : [];
  for (const exchange of earlier) {
    addChatLine("user", exchange.user, "earlier");
    addChatLine("assistant", exchange.assistant, "earlier");
  }
  const note = document.createElement("p");
  note.className = earlier.length ? "divider" : "empty";
  note.textContent = earlier.length ? "Earlier conversation above" : "The conversation is shown here.";
  chat.append(note);
}

api.onMessage((msg) => {
  switch (msg.type) {
    case "init": init(msg); break;
    case "expand": setExpanded(true); break;
    case "typeText":
      // Test support: use the real input and form.
      if (!chatOpen) showButton.click();
      messageInput.value = String(msg.text);
      messageInput.dispatchEvent(new Event("input"));
      composer.requestSubmit();
      break;
    case "state": setState(msg.value, msg.detail); break;
    case "message": showMessage(msg); break;
    case "audio": if (expanded) audio.play(msg.samples, msg.sampleRate); break;
    case "stop": audio.stop(); break;
    case "error": errorText = msg.text; renderText(); break;
    case "progress": statusText = msg.text; renderText(); break;
  }
});

// ---------------------------------------------------------------------------
// Input: drag or click on the avatar, buttons
// ---------------------------------------------------------------------------

let press = null;
face.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  press = { x: event.screenX, y: event.screenY, moved: false };
  face.setPointerCapture(event.pointerId);
});
face.addEventListener("pointermove", (event) => {
  if (!press) return;
  const dx = event.screenX - press.x;
  const dy = event.screenY - press.y;
  if (!press.moved && Math.abs(dx) + Math.abs(dy) < CLICK_SLOP_PX) return;
  press.moved = true;
  press.x = event.screenX;
  press.y = event.screenY;
  api.move(dx, dy);
});
face.addEventListener("pointerup", () => {
  if (press && !press.moved) setExpanded(!expanded);
  press = null;
});
face.addEventListener("pointercancel", () => (press = null));
face.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    setExpanded(!expanded);
  }
});

muteButton.addEventListener("click", () => {
  muted = !muted;
  muteButton.setAttribute("aria-pressed", String(muted));
  muteButton.title = muted ? "Unmute microphone" : "Mute microphone";
  muteButton.setAttribute("aria-label", muteButton.title);
  api.send({ type: "muted", value: muted });
  updateMic();
});
showButton.addEventListener("click", () => {
  chatOpen = !chatOpen;
  showButton.setAttribute("aria-pressed", String(chatOpen));
  showButton.title = chatOpen ? "Hide conversation" : "Show conversation";
  showButton.setAttribute("aria-label", showButton.title);
  renderText();
  chat.scrollTop = chat.scrollHeight;
});
// Typed message: for text that is hard to say (a URL, a name). She answers it like a spoken message.
messageInput.addEventListener("input", () => {
  sendButton.disabled = messageInput.value.trim() === "";
});
composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  api.send({ type: "text", text });
  messageInput.value = "";
  sendButton.disabled = true;
  messageInput.focus();
});

finishButton.addEventListener("click", () => {
  audio.stop();
  audio.stopMic();
  api.send({ type: "finish" });
});

// ---------------------------------------------------------------------------
// Animation: mouth from the played audio and blink timing here; the motion of the parts comes from the rig
// ---------------------------------------------------------------------------

let mouthOpen = 0;
let mouthWide = 0;
let blinkAt = performance.now() + 2000;
let demoMouth = null;
/** Eased weight of each mood (0 to 1), so a state change does not make the parts jump. */
const mix = { listening: 0, busy: 0 };

function parts(name) {
  let nodes = partNodes.get(name);
  if (!nodes) {
    nodes = [...face.querySelectorAll(`.${name}`)];
    partNodes.set(name, nodes);
  }
  return nodes;
}

function applyMouth(open, wide) {
  for (const [name, d] of Object.entries(rig.mouthPaths(open, wide))) {
    for (const node of parts(name)) node.setAttribute("d", d);
  }
}

function frame(now) {
  const target = demoMouth || audio.mouth();
  const rest = rig.mouthRest(avatarState);
  const speaking = target.open > 0.02;
  mouthOpen += (Math.max(target.open, rest.open) - mouthOpen) * 0.45;
  mouthWide += ((speaking ? target.wide : rest.wide) - mouthWide) * 0.3;
  applyMouth(mouthOpen, mouthWide);

  let blink = 1;
  if (now > blinkAt) {
    const d = now - blinkAt;
    blink = d < 70 ? 1 - d / 70 : d < 150 ? (d - 70) / 80 : 1;
    if (d > 150) blinkAt = now + 1800 + Math.random() * 3500;
  }

  const busy = avatarState === "thinking" || avatarState === "working" || avatarState === "loading";
  mix.listening += ((avatarState === "listening" ? 1 : 0) - mix.listening) * 0.12;
  mix.busy += ((busy ? 1 : 0) - mix.busy) * 0.12;

  const pose = rig.pose({ now, state: avatarState, mouthOpen, mouthWide, blink, mix });
  for (const [name, attributes] of Object.entries(pose)) {
    for (const node of parts(name)) {
      for (const [attribute, value] of Object.entries(attributes)) node.setAttribute(attribute, value);
    }
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

init({ character: DEFAULT_CHARACTER, earlier: [] });
requestAnimationFrame(frame);
api.send({ type: "ready" });

if (demo) {
  // Demo mode (no host): show one layout for a visual check.
  const layouts = { collapsed: 0, card: 1, bubble: 2, chat: 3 };
  const step = layouts[demo] ?? 2;
  init({ character: query.get("character") || DEFAULT_CHARACTER, earlier: [{ user: "Co mám dnes v kalendáři?", assistant: "Dnes máte jednu poradu v deset hodin." }] });
  if (step >= 1) {
    expanded = true;
    setState(step === 1 ? "listening" : "speaking");
  }
  if (step >= 2) {
    demoMouth = { open: 0.55, wide: 0.3 };
    showMessage({ role: "user", text: "A co zítra?", id: "u1" });
    showMessage({ role: "assistant", text: "Jasně, podívám se na to. Zítra v devět hodin máte poradu s týmem a potom oběd ve dvanáct třicet.", id: "a1" });
  }
  if (step === 3) {
    showButton.click();
    if (query.get("typed")) {
      messageInput.value = query.get("typed");
      messageInput.dispatchEvent(new Event("input"));
    }
  }
  renderText();
}
