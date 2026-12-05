# ADB WiFi

Connect Android phones to ADB over WiFi without a USB cable. Scan a QR code, and the app finds the phone,
pairs with it and connects.

![ADB WiFi's window (sample data)](docs/screenshot.webp)

## Download

Get the latest version for Linux, Windows or macOS from the
[releases page](https://github.com/sigmaSd/adb-wifi/releases/latest):

- **Linux**: `.rpm` (Fedora), `.deb` (Debian, Ubuntu) or `.AppImage` (any Linux; it updates itself)
- **Windows**: `-setup.exe` (not signed: "More info" → "Run anyway")
- **macOS**: `.dmg`, `arm64` (Apple Silicon) or `x64` (Intel) (not signed by Apple: right-click → Open the
  first time)

## Features

- Pair by scanning a QR code, no typing of IPs, ports or pairing codes
- Connected phones (model, Android version, battery, WiFi/USB) and phones nearby that still need pairing or
  connecting
- One-click disconnect
- Light and dark, following the system
- Updates itself (AppImage, Windows, macOS); the .rpm and .deb say when a new version is out
- Terminal mode (`--cli`) for when you don't want a window

## Prerequisites

- `adb` installed: Fedora `sudo dnf install android-tools`, Debian/Ubuntu `sudo apt install adb`, macOS
  `brew install android-platform-tools`, Windows `winget install Google.PlatformTools`. The app looks in
  `PATH` and in the usual Android SDK and package manager places; `ADB_WIFI_ADB` names the program outright.
- An Android phone with Developer options and Wireless debugging enabled, on the same network

## Usage

1. Start ADB WiFi. It generates a random name and password and shows a QR code.
2. On the phone: Settings → Developer options → Wireless debugging → "Pair device with QR code", then scan.
3. The app detects the phone, pairs and connects.
4. If it doesn't connect after pairing, toggle wireless debugging off and on so the phone announces itself
   again.

Discovery over mDNS can take a few seconds.

## From source

Needs Node 24+ and pnpm (or [Vite+](https://viteplus.dev), `vp`).

```bash
pnpm install
pnpm dev       # the desktop app, from the checkout
pnpm start     # the same page in your browser
pnpm cli       # terminal mode: QR code printed in the terminal
```

`node app/main.ts --help` lists the browser/terminal options (`-p, --port N`, `--no-open`, `--cli`). The
server binds to `127.0.0.1` only and lets in only the window (or the tab it opened): the page shows the pairing
password.

## Deno version (legacy)

The original single-file Deno script is still in the repo (`main.ts` and `adb.ts` at the root) and is kept
unchanged, so existing workflows keep working, including running it straight from GitHub:

```bash
deno -NS --unstable-net --allow-run=adb main.ts

# or with no setup
deno -NS --unstable-net --allow-run=adb https://raw.githubusercontent.com/sigmaSd/adb-wifi/refs/heads/master/main.ts
```

It is the terminal-only flow (QR code in the terminal) and doesn't get the app or the fixes described below.

## How it works

The app uses mDNS (multicast DNS) to find phones advertising ADB over WiFi. It watches two service types:

- `adb-tls-pairing`: a phone showing the pairing QR screen, paired with the generated password
- `adb-tls-connect`: a phone ready to connect, connected with `adb connect`

Some details that matter in practice:

- **Phones are tracked by service name, not address.** The port changes every time wireless debugging is
  toggled.
- **adb connects on its own too.** Its background mDNS auto-connect often wins the race, so after each poll
  the window is reconciled with `adb devices -l` rather than trusting only our own attempts.
- **One phone can have several adb transports** (the mDNS name, `ip:port`, or a stale offline entry from an
  earlier session). They are merged into one row by hardware serial, or by model for stale offline entries.
- **Port 5353 is shared.** Avahi, browsers and adb itself usually listen on it, so the mDNS socket is opened
  with `reuseAddr`.

## Development

```
src/core.ts          Session: mDNS discovery, pair/connect, polling adb
src/devices.ts       pure device logic (merging transports, reconciling state)
src/adb.ts           finding adb, running it, parsing its output
src/server.ts        local HTTP server: the page, QR code, server-sent events, actions
src/guard.ts         who may use the server (per-launch secret cookie, Host/Origin checks, CSP)
src/mdns-driver.ts   multicast socket driver (with reuseAddr)
app/ui/              the window's page (index.html, index.ts, style.css), built by `vp build`
app/main.ts          browser and terminal modes (no Electron)
shell/electron/      the desktop app: main process, window, menus, updates, builder.yml
tools/               release notes, screenshots, install, packaging checks
tests/               vp test
main.ts, adb.ts      legacy Deno script (unchanged)
```

```bash
vp lint     # lint and type-check
vp test     # tests
vp check    # format, lint, types (the pre-commit hook runs it: `vp hooks enable` once)
```

Packaging and releases: [docs/packaging.md](docs/packaging.md). Each release has hand-written notes in
[docs/releases/](docs/releases/).
