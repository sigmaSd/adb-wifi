// Screenshots of the window's page, for the README and the release notes: the real page and server, on sample
// phones (a session that isn't started: no mDNS, no adb, nothing of this machine's shown), captured by Electron
// offscreen (no window on screen), light and dark, at 2× for sharp text.
//   vp build && electron tools/screenshots.ts [out-dir]          (default: docs/releases/images)
// Only the page is captured, not the window's buttons around it. Edit SHOTS for the release at hand.
// No top-level await before app is ready: Electron's ESM entry would hang (app.whenReady().then(main)).

import { app, BrowserWindow, nativeTheme, session } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Session } from "../src/core.ts";
import { cookieName, newSecret } from "../src/guard.ts";
import { APP_DIR } from "../src/place.ts";
import { startServer } from "../src/server.ts";

const SHOTS = [
  { name: "0.1.0-light", theme: "light" },
  { name: "0.1.0-dark", theme: "dark" },
] as const;
const WIDTH = 1000,
  HEIGHT = 720,
  ZOOM = 2; // the page laid out at WIDTH×HEIGHT CSS px, captured at ZOOM×
const out =
  process.argv.slice(2).find((a) => !a.startsWith("-") && !a.endsWith(".ts")) ?? "docs/releases/images";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Two phones connected (one over WiFi, one by USB) and one nearby, waiting to pair. */
function sample(): Session {
  const s = new Session();
  s.adbFound = true;
  s.connected = [
    {
      serial: "192.168.1.42:37145",
      state: "device",
      transport: "wifi",
      aliases: ["adb-2A281FDH3008K1-yHbWkZ._adb-tls-connect._tcp"],
      manufacturer: "Google",
      model: "Pixel 8",
      android: "16",
      battery: 82,
      charging: false,
    },
    {
      serial: "R5CW31XYZ9A",
      state: "device",
      transport: "usb",
      aliases: [],
      manufacturer: "samsung",
      model: "SM-S921B",
      android: "15",
      battery: 47,
      charging: true,
    },
  ];
  const nearby = { id: "pairing:adb-RFCX20B7LQM-9ckP2c", name: "adb-RFCX20B7LQM-9ckP2c" };
  s.devices.set(nearby.id, {
    ...nearby,
    host: "192.168.1.57",
    port: 41823,
    kind: "pairing",
    state: "working",
  });
  return s;
}

async function main() {
  mkdirSync(out, { recursive: true });
  const { version } = JSON.parse(readFileSync(join(APP_DIR, "package.json"), "utf8")) as { version: string };
  const secret = newSecret();
  const s = sample();
  const server = await startServer({ port: 0, secret, version, session: s });
  await session.defaultSession.cookies.set({
    url: server.origin,
    name: cookieName(server.port),
    value: secret,
    httpOnly: true,
    sameSite: "strict",
  });
  for (const line of [
    "Starting discovery...",
    "📡 adb-2A281FDH3008K1-yHbWkZ - 192.168.1.42:37145 (connect)",
    "Connecting to 192.168.1.42:37145",
    "connected to 192.168.1.42:37145",
    "📡 adb-RFCX20B7LQM-9ckP2c - 192.168.1.57:41823 (pairing)",
    "Pairing with 192.168.1.57:41823",
  ])
    s.log(line); // the server keeps them for the page (said once it listens)

  const win = new BrowserWindow({
    show: false,
    width: WIDTH * ZOOM,
    height: HEIGHT * ZOOM,
    webPreferences: { offscreen: true, zoomFactor: ZOOM, sandbox: true, contextIsolation: true },
  });
  win.setContentSize(WIDTH * ZOOM, HEIGHT * ZOOM); // the constructor clamps the size to the screen's
  for (const shot of SHOTS) {
    nativeTheme.themeSource = shot.theme; // the page's prefers-color-scheme
    await win.loadURL(`${server.origin}/`);
    await sleep(1500); // events in, fonts and the QR code drawn
    const image = await win.webContents.capturePage();
    const file = join(out, `${shot.name}.png`); // then `magick x.png -quality 88 x.webp`: smaller in the repository
    writeFileSync(file, image.toPNG());
    console.log(file);
  }
  server.close();
  app.quit();
}

app
  .whenReady()
  .then(main)
  .catch((e: Error) => {
    console.error(e);
    app.exit(1);
  });
