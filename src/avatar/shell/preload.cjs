// Avatar shell: preload script. The only bridge between the sandboxed page and the main process.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("avatar", {
  /** Send a message to the host. */
  send: (msg) => ipcRenderer.send("avatar:to-host", msg),
  /** Receive messages from the host. */
  onMessage: (callback) => ipcRenderer.on("avatar:from-host", (_event, msg) => callback(msg)),
  /** Move the window by a number of screen pixels. */
  move: (dx, dy) => ipcRenderer.send("avatar:move", dx, dy),
  /** Select the window layout: "collapsed", "card", "bubble" or "chat". */
  setLayout: (name) => ipcRenderer.send("avatar:layout", name),
});
