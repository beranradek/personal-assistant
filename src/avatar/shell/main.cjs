// Avatar shell: Electron main process. Plain CommonJS (Electron is not a dependency of the project).
// It shows the window and relays messages between the renderer and the host (the `pa avatar` Node process).
"use strict";

const { app, BrowserWindow, ipcMain, session, screen } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

// Window size for each layout. The window is kept as small as the visible content,
// because the transparent part of a window still takes mouse clicks.
const LAYOUTS = {
  collapsed: { width: 84, height: 84 },
  card: { width: 254, height: 366 },
  bubble: { width: 600, height: 366 },
  chat: { width: 640, height: 470 },
};
const SCREEN_MARGIN = 40;
const TO_HOST_TYPES = new Set(["ready", "expanded", "muted", "pcm", "playback", "text", "finish"]);
const DEMO = process.env.PA_AVATAR_DEMO === "1";
const INDEX_FILE = path.join(__dirname, "index.html");
const INDEX_URL = pathToFileURL(INDEX_FILE).href;

let win = null;
let layout = "collapsed";
/** Bottom-right corner of the window: it stays fixed when the layout changes. */
let anchor = null;
let positionTimer = null;

function toHost(msg) {
  if (!process.send) return;
  if (msg.type === "pcm") {
    const s = msg.samples;
    if (!(s instanceof Float32Array)) return;
    process.send({ type: "pcm", samples: Buffer.from(s.buffer, s.byteOffset, s.byteLength).toString("base64") });
  } else {
    process.send(msg);
  }
}

function fromHost(msg) {
  if (!win || win.isDestroyed() || !msg || typeof msg.type !== "string") return;
  if (msg.type === "init") {
    if (msg.position && Number.isFinite(msg.position.x) && Number.isFinite(msg.position.y)) {
      anchor = { x: msg.position.x, y: msg.position.y };
      applyLayout();
    }
    if (!win.isVisible()) win.showInactive();
  }
  if (msg.type === "audio" && typeof msg.samples === "string") {
    const bytes = Buffer.from(msg.samples, "base64");
    msg = { ...msg, samples: new Float32Array(new Uint8Array(bytes).buffer) };
  }
  win.webContents.send("avatar:from-host", msg);
}

function defaultAnchor() {
  const area = screen.getPrimaryDisplay().workArea;
  return { x: area.x + area.width - SCREEN_MARGIN, y: area.y + area.height - SCREEN_MARGIN };
}

/** Set the window bounds for the current layout, with the anchor inside the work area of its display. */
function applyLayout() {
  if (!win || win.isDestroyed()) return;
  const size = LAYOUTS[layout];
  const area = screen.getDisplayNearestPoint(anchor).workArea;
  const x = Math.min(Math.max(anchor.x - size.width, area.x), area.x + area.width - size.width);
  const y = Math.min(Math.max(anchor.y - size.height, area.y), area.y + area.height - size.height);
  win.setBounds({ x: Math.round(x), y: Math.round(y), width: size.width, height: size.height });
}

function reportPosition() {
  clearTimeout(positionTimer);
  positionTimer = setTimeout(() => toHost({ type: "position", x: anchor.x, y: anchor.y }), 400);
}

function createWindow() {
  anchor = defaultAnchor();
  const size = LAYOUTS.collapsed;
  win = new BrowserWindow({
    width: size.width,
    height: size.height,
    x: anchor.x - size.width,
    y: anchor.y - size.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    title: "Personal Assistant Avatar",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true);
  win.setMenu(null);

  // Local page only: no navigation, no new windows.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.on("console-message", (event) => {
    if (event.level === "error" || event.level === "warning") console.error(`[avatar-shell] ${event.message}`);
  });
  // A crashed page would leave an invisible window and a host that waits: stop, the host then ends the conversation.
  win.webContents.on("render-process-gone", () => app.quit());
  win.on("closed", () => {
    win = null;
    app.quit();
  });
  const demoQuery = {
    demo: process.env.PA_AVATAR_DEMO_LAYOUT || "bubble",
    character: process.env.PA_AVATAR_DEMO_CHARACTER || "",
    typed: process.env.PA_AVATAR_DEMO_TYPED || "",
  };
  win.loadFile(INDEX_FILE, DEMO ? { query: demoQuery } : {});
  if (DEMO && process.env.PA_AVATAR_DEMO_SHOT) {
    // Visual check support: save a picture of the page and stop.
    setTimeout(async () => {
      const image = await win.webContents.capturePage();
      require("node:fs").writeFileSync(process.env.PA_AVATAR_DEMO_SHOT, image.toPNG());
      app.quit();
    }, 2500);
  }
  // The host sends "init" with the stored position. Do not stay hidden when it does not come.
  setTimeout(() => win && !win.isDestroyed() && !win.isVisible() && win.showInactive(), DEMO ? 0 : 3000);
}

function fromRenderer(event) {
  if (!win || win.isDestroyed() || event.sender !== win.webContents) return false;
  return !!event.senderFrame && event.senderFrame.url.startsWith(INDEX_URL);
}

app.whenReady().then(() => {
  // The page may use the microphone. Nothing else.
  const isOurPage = (url) => typeof url === "string" && url.startsWith(INDEX_URL);
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(permission === "media" && isOurPage(wc.getURL()));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) => permission === "media" && !!wc && isOurPage(wc.getURL()));

  ipcMain.on("avatar:to-host", (event, msg) => {
    if (!fromRenderer(event) || !msg || !TO_HOST_TYPES.has(msg.type)) return;
    // The host needs a moment to stop the agent: do not stay on the screen in that time.
    if (msg.type === "finish") win.hide();
    toHost(msg);
  });
  ipcMain.on("avatar:move", (event, dx, dy) => {
    if (!fromRenderer(event) || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    anchor = { x: anchor.x + Math.round(dx), y: anchor.y + Math.round(dy) };
    applyLayout();
    // The work area can stop the window: keep the anchor where the window really is.
    const b = win.getBounds();
    anchor = { x: b.x + b.width, y: b.y + b.height };
    reportPosition();
  });
  ipcMain.on("avatar:layout", (event, name) => {
    if (!fromRenderer(event) || !Object.prototype.hasOwnProperty.call(LAYOUTS, name)) return;
    layout = name;
    applyLayout();
  });
  process.on("message", fromHost);
  // The host is gone: do not stay on the screen as an orphan.
  process.on("disconnect", () => app.quit());

  createWindow();
});

app.on("window-all-closed", () => app.quit());
