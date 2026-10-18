// Optional desktop wrapper: starts the local server and shows it in a window.
// No top-level await: Electron won't become ready until this module finishes evaluating.
import { app, BrowserWindow, nativeTheme } from "electron";
import { startServer } from "../src/server.ts";

// Keep in sync with --bg / --fg in public/index.html
const overlay = () =>
  nativeTheme.shouldUseDarkColors
    ? { color: "#141416", symbolColor: "#ececf1", height: 40 }
    : { color: "#fafafa", symbolColor: "#1b1b1f", height: 40 };

// Must match StartupWMClass / the .desktop file name in distro/ so the launcher icon groups the window.
app.setName("adb-wifi");
app.setDesktopName("adb-wifi.desktop");

app.whenReady().then(async () => {
  const server = await startServer({ port: 0 });

  const win = new BrowserWindow({
    width: 1100,
    height: 900,
    autoHideMenuBar: true,
    // Hide the native title bar but keep the native window controls on top of the page.
    titleBarStyle: "hidden",
    titleBarOverlay: overlay(),
    backgroundColor: overlay().color,
  });
  win.loadURL(server.url);

  nativeTheme.on("updated", () => win.setTitleBarOverlay(overlay()));

  app.on("window-all-closed", () => {
    server.close();
    app.quit();
  });
});
