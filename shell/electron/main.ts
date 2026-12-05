// ADB WiFi as a desktop app. The main process runs adb-wifi's local server (src/server.ts: the page, the QR
// code, mDNS discovery and adb) on a free port of 127.0.0.1, and its one window shows it. Only that window gets
// in: the server's secret is set as a cookie in the window's session here, never in an address. All the
// Electron code is in this folder; the rest of adb-wifi doesn't know it's there (`pnpm start` runs the same
// server for a browser tab).
//
//   --dev        also print a link that opens the page in a normal browser (testing)
//   --no-window  start without the window (testing, screenshots; stop it with Ctrl+C)
// ADB_WIFI_USERDATA moves Electron's own files (the window's place, journal.log): tests and screenshots set it.

import { app, type BrowserWindow, dialog, Menu, session, shell } from "electron";
import { createWriteStream, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Session } from "../../src/core.ts";
import { cookieName, entryUrl, newSecret } from "../../src/guard.ts";
import { APP_DIR } from "../../src/place.ts";
import { startServer } from "../../src/server.ts";
import { appMenu } from "./menu.ts";
import { DOWNLOADS, installNow, watchUpdates } from "./updates.ts";
import { openWindow } from "./windows.ts";

const DEV = process.argv.includes("--dev");
const NO_WINDOW = process.argv.includes("--no-window");
const ICON = join(APP_DIR, "app", "icon.png");

if (process.env.ADB_WIFI_USERDATA) app.setPath("userData", process.env.ADB_WIFI_USERDATA);
// Chromium's own log lines: only fatal ones in the package (on GNOME's Wayland it writes one every few frames)
if (app.isPackaged) app.commandLine.appendSwitch("log-level", "3");

let mainWindow: BrowserWindow | null = null;
let quitting = false;

/**
 * The main process's output, kept for when something goes wrong (userData/journal.log, restarted past 5 MB):
 * a desktop app's stderr goes nowhere anyone looks. Still printed too, from a terminal.
 */
function journal() {
  const path = join(app.getPath("userData"), "journal.log");
  let big = false;
  try {
    big = statSync(path).size > 5_000_000;
  } catch {
    // none yet
  }
  mkdirSync(app.getPath("userData"), { recursive: true });
  const out = createWriteStream(path, { flags: big ? "w" : "a" });
  out.write(`\n--- ${new Date().toISOString()} adb-wifi ${app.getVersion()}\n`);
  for (const level of ["log", "warn", "error"] as const) {
    const print = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      out.write(`${args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : String(a))).join(" ")}\n`);
      print(...args);
    };
  }
}

function createWindow(origin: string) {
  const win = openWindow(origin, ICON); // windows.ts: our own title bar, locked down, remembered place
  win.on("closed", () => {
    mainWindow = null;
    if (!quitting) app.quit();
  });
  return win;
}

async function main() {
  journal();
  Menu.setApplicationMenu(appMenu());
  const ses = session.defaultSession;
  // nothing is asked for: the page only shows what the server sends
  ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  ses.setPermissionCheckHandler(() => false);

  const secret = newSecret();
  const pairing = new Session();
  pairing.on("log", (line) => console.log(line)); // in journal.log too
  const server = await startServer({
    session: pairing,
    port: 0,
    secret,
    version: app.getVersion(),
    // a new version: offered in the window's bar (app/ui/index.ts)
    updates: { install: installNow, download: () => void shell.openExternal(DOWNLOADS) },
  });
  await ses.cookies.set({
    url: server.origin,
    name: cookieName(server.port),
    value: secret,
    httpOnly: true,
    sameSite: "strict",
  });
  console.log(`adb-wifi ${app.getVersion()} on ${server.origin}`);
  pairing.start();

  watchUpdates(
    (version) => server.setUpdate({ version, ready: true }), // "Restart now"
    (version) => server.setUpdate({ version, ready: false }), // .rpm/.deb: "x.y.z is out", Download
  );

  app.on("before-quit", () => {
    quitting = true;
    server.close();
  });
  app.on("second-instance", () => {
    if (!mainWindow) mainWindow = createWindow(server.origin);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  if (DEV) console.log(`adb-wifi: ${entryUrl(server.port, secret)}`);
  if (!NO_WINDOW) mainWindow = createWindow(server.origin);
}

// one adb-wifi: a second launch brings the first forward (two would fight over the phones)
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("window-all-closed", () => {
    if (!NO_WINDOW) app.quit();
  });
  app
    .whenReady()
    .then(main)
    .catch((e: Error) => {
      console.error(e);
      dialog.showErrorBox("ADB WiFi", `ADB WiFi could not start: ${e.message}`);
      app.quit();
    });
}
