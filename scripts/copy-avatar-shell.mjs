// Build step: the avatar shell (Electron main, preload, page) is plain JavaScript and is copied to dist as it is.
import { cpSync, rmSync } from "node:fs";

const from = new URL("../src/avatar/shell/", import.meta.url);
const to = new URL("../dist/avatar/shell/", import.meta.url);
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true, filter: (source) => !/\.test\.[cm]?[jt]s$/.test(source) });
