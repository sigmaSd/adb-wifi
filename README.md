# ADB WiFi

Connect Android devices to ADB over WiFi without a USB cable. Scan a QR code, and the tool finds the phone, pairs with it and connects.

![ADB WiFi web UI](docs/screenshot.png)

## Features

- Pair by scanning a QR code, no typing of IPs, ports or pairing codes
- Local web UI showing connected devices (model, Android version, battery, WiFi/USB) and phones nearby that still need pairing or connecting
- One-click disconnect
- Terminal mode (`--cli`) for when you don't want a UI
- Optional Electron window, which is just the same web UI in an app window

## Prerequisites

- Node.js 22.18+ (or 24+)
- `adb` in your `PATH`
- An Android device with Developer options and Wireless debugging enabled

## Usage

```bash
npm install
npm start            # web UI, opens in your browser
npm run cli          # terminal mode, QR code printed in the terminal
npm run electron     # optional: the web UI in an Electron window
```

To get an app-menu entry and icon for the Electron window (Linux), run `sh distro/install.sh` (remove it with `--uninstall`). It writes a `.desktop` file for this checkout's path into `~/.local/share/applications`.

Options: `-p, --port N` (default 3000), `--no-open`, `--cli`, `-h`.

The web UI binds to `127.0.0.1` only, since the page shows the pairing password.

1. Start the tool. It generates a random name and password and shows a QR code.
2. On the phone: Settings → Developer options → Wireless debugging → "Pair device with QR code", then scan.
3. The tool detects the phone, pairs and connects.
4. If it doesn't connect after pairing, toggle wireless debugging off and on so the phone announces itself again.

Discovery over mDNS can take 10s of seconds.

## Deno version (legacy)

The original single-file Deno script is still in the repo (`main.ts` and `adb.ts` at the root) and is kept unchanged, so existing workflows keep working, including running it straight from GitHub:

```bash
deno -NS --unstable-net --allow-run=adb main.ts

# or with no setup
deno -NS --unstable-net --allow-run=adb https://raw.githubusercontent.com/sigmaSd/adb-wifi/refs/heads/master/main.ts
```

It is the terminal-only flow (QR code in the terminal) and doesn't get the web UI or the fixes described below. New work happens in `src/`.

## How it works

The tool uses mDNS (multicast DNS) to find phones advertising ADB over WiFi. It watches two service types:

- `adb-tls-pairing`: a phone showing the pairing QR screen, paired with the generated password
- `adb-tls-connect`: a phone ready to connect, connected with `adb connect`

Some details that matter in practice:

- **Phones are tracked by service name, not address.** The port changes every time wireless debugging is toggled.
- **adb connects on its own too.** Its background mDNS auto-connect often wins the race, so after each poll the UI is reconciled with `adb devices -l` rather than trusting only our own attempts.
- **One phone can have several adb transports** (the mDNS name, `ip:port`, or a stale offline entry from an earlier session). They are merged into one row by hardware serial, or by model for stale offline entries.
- **Port 5353 is shared.** Avahi, browsers and adb itself usually listen on it, so the mDNS socket is opened with `reuseAddr`.

## Development

```
src/main.ts         entry point: CLI flags, web UI or terminal mode
src/core.ts         Session: mDNS discovery, pair/connect, polling adb
src/devices.ts      pure device logic (merging transports, reconciling state)
src/adb.ts          adb wrapper and output parsers
src/server.ts       local HTTP server + SSE for the web UI
src/mdns-driver.ts  multicast socket driver (with reuseAddr)
public/index.html   the web UI, a single static page with no build step
electron/main.js    optional Electron wrapper
distro/             desktop entry, icon and install script (Linux)
main.ts, adb.ts     legacy Deno script (unchanged)
```

Tooling is [Vite+](https://viteplus.dev):

```bash
npx vp check       # format, lint
npx vp test run    # tests (plain `vp test` starts watch mode)
```
