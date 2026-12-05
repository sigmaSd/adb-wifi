// ADB WiFi's window, as in digest's shell/electron/windows.ts: our own title bar (the page's top bar, with the
// window's buttons drawn over its end: app/ui/style.css .topbar), locked down (no Node in the page, Chromium's
// sandbox, navigation only within the window's server, other links in the system browser), and its size and
// position remembered (userData/window.json).

import { app, BrowserWindow, nativeTheme, screen, shell } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { contextMenu } from "./menu.ts";

/**
 * No system title bar: the page's top bar takes its place (dragged to move the window, app/ui/style.css
 * .topbar), with the window's buttons drawn over its end in the bar's colours (--panel, --text).
 * macOS keeps its own buttons, on the left.
 */
const TOPBAR_HEIGHT = 47; // the top bar (48 px) without its bottom line, left visible under the buttons
const titleBar = () =>
  nativeTheme.shouldUseDarkColors
    ? { color: "#1d2129", symbolColor: "#e4e7ec", height: TOPBAR_HEIGHT }
    : { color: "#ffffff", symbolColor: "#1d2330", height: TOPBAR_HEIGHT };

/** The page's --bg, behind it while it loads: no flash. */
const background = () => (nativeTheme.shouldUseDarkColors ? "#15181e" : "#f5f6f8");

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized?: boolean;
}

const placeFile = () => join(app.getPath("userData"), "window.json");

/** Where the window was last time, if that's still on a screen. */
function lastPlace(): Place | undefined {
  let p: Place;
  try {
    p = JSON.parse(readFileSync(placeFile(), "utf8")) as Place;
  } catch {
    return undefined; // first start
  }
  const area = screen.getDisplayMatching(p).workArea;
  const visible =
    p.x < area.x + area.width - 100 &&
    p.x + p.width > area.x + 100 &&
    p.y >= area.y - 20 &&
    p.y < area.y + area.height - 100;
  return visible ? p : undefined;
}

function remember(win: BrowserWindow) {
  try {
    writeFileSync(placeFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  } catch {
    /* not worth failing for */
  }
}

let themed: BrowserWindow | null = null;
nativeTheme.on("updated", () => {
  // light ↔ dark: the window's buttons follow the top bar
  if (!themed || themed.isDestroyed()) return;
  themed.setBackgroundColor(background());
  if (process.platform !== "darwin") themed.setTitleBarOverlay(titleBar());
});

/** The main window, showing the server's page. */
export function openWindow(origin: string, icon: string): BrowserWindow {
  const place = lastPlace();
  const win = new BrowserWindow({
    width: 1000,
    height: 760,
    ...(place ? { x: place.x, y: place.y, width: place.width, height: place.height } : {}),
    minWidth: 420,
    minHeight: 420,
    title: "ADB WiFi",
    icon,
    show: false,
    backgroundColor: background(),
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    // macOS: its own buttons, on the left, centred in the top bar (the page leaves them room: html.mac)
    ...(process.platform === "darwin"
      ? { trafficLightPosition: { x: 18, y: Math.round(TOPBAR_HEIGHT / 2) - 8 } }
      : { titleBarOverlay: titleBar() }),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true },
  });
  themed = win;
  if (place?.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());

  let timer: ReturnType<typeof setTimeout> | undefined;
  const keep = () => {
    clearTimeout(timer);
    timer = setTimeout(() => !win.isDestroyed() && remember(win), 500);
  };
  for (const ev of ["resize", "move", "maximize", "unmaximize"] as const) win.on(ev as "resize", keep);

  const wc = win.webContents;
  const ours = (url: string) => url === origin || url.startsWith(`${origin}/`);
  const external = (url: string) => /^https?:\/\//.test(url) && void shell.openExternal(url);
  wc.setWindowOpenHandler(({ url }) => {
    if (!ours(url)) external(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, url) => {
    if (ours(url)) return;
    e.preventDefault(); // a dropped file, a link: never in place of the page
    external(url);
  });
  wc.on("context-menu", (_e, params) => contextMenu(wc, params)?.popup({ window: win }));
  void win.loadURL(`${origin}/`);
  return win;
}
