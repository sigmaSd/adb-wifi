# Packaging and releasing

ADB WiFi is an Electron app: the main process runs the local server (`src/server.ts`) and one window shows its
page. electron-builder packages it (`shell/electron/builder.yml`), and GitHub Actions builds and publishes the
packages for Linux, Windows and macOS when a version is tagged (`.github/workflows/release.yml`).

## Building

```bash
vp build && vp pack
npx electron-builder --config shell/electron/builder.yml --linux AppImage rpm deb --x64 --publish never
```

Everything lands in `dist/packages/`: the AppImage, .rpm, .deb, and `latest-linux.yml` (what installed apps
read to find a new version: the files' names, sizes and sha512). `vp run dist` checks the .rpm's tools first
(`tools/dist-check.ts`); `vp run appimage` builds the AppImage alone; `vp run install-app` also installs it for
the current user (`tools/install.ts`). Build the AppImage before the rpm/deb when run separately: only the
rpm/deb carry `resources/package-type`, which tells electron-updater not to update them itself.

## Releasing

1. Raise `version` in `package.json`. Write `docs/releases/v<version>.md` by hand for the people who use the
   app (what changed for them, in their words), with screenshots from the real page on sample data
   (`vp build && electron tools/screenshots.ts`, captioned "sample data"). `vp test` fails until the notes
   are there. Check `vp outdated` and `vp pm audit`. Commit, push, wait for Check to pass on all three systems.
2. `git tag v<version> && git push origin v<version>`: the release workflow checks the tag matches
   `version`, creates a draft release with the notes (no notes, no release), builds every system, uploads the
   packages **with the update files** (`latest-linux.yml`, `latest.yml`, `latest-mac.yml`, `*.blockmap`), then
   publishes the release.

Caveats:

- Upload a `latest*.yml` together with the packages it describes, never one without the other: it carries
  their sizes and hashes, and an update whose hash doesn't match is refused.
- A tag push starts the workflow, which rebuilds and `--clobber`s anything uploaded by hand under the same
  names.
- The release stays a draft until every build passed. A flaky job: `gh run rerun <id> --failed`.

## Updates, as the user sees them

- AppImage, Windows, macOS: downloads a new version, checks its hash, and the window offers "Restart now";
  otherwise it installs when the app is closed.
- .rpm / .deb: the window says "ADB WiFi x.y.z is out" with a Download button to the releases page
  (installing needs root: the package manager's job).
- A copy started from the checkout (`electron .`) never asks.

## What has been tried where

- Linux (Fedora 45, 5 December 2026): the checkout (`electron .`, with its window), the browser mode, and the
  AppImage built here (`--dev --no-window`: page served from app.asar, guard, update check against GitHub).
  The .deb and .rpm are built by CI (Ubuntu); here they need `rpm-build` and `libxcrypt-compat` first.
- Windows and macOS packages are built by CI only and **haven't been run** on those systems yet. None is
  signed (macOS ad-hoc). mDNS discovery shares port 5353 with the system's own responder (`reuseAddr`), which
  is what may behave differently there.
