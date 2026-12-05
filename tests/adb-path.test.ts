// Finding adb: an app started from the desktop menu doesn't get the shell's PATH, so the usual install places
// are looked at too, on each system.

import { expect, test } from "vite-plus/test";
import { adbCandidates } from "../src/adb.ts";

test("adb: ADB_WIFI_ADB first, then PATH, then the Android SDK", () => {
  const all = adbCandidates({ ADB_WIFI_ADB: "/opt/x/adb", PATH: "/usr/bin:/home/a/bin" }, "linux", "/home/a");
  expect(all[0]).toBe("/opt/x/adb");
  expect(all.indexOf("/home/a/bin/adb")).toBeLessThan(all.indexOf("/home/a/Android/Sdk/platform-tools/adb"));
  expect(new Set(all).size).toBe(all.length); // /usr/bin only once
});

test("adb: macOS looks where Homebrew and Android Studio put it", () => {
  const all = adbCandidates({ PATH: "/usr/bin" }, "darwin", "/Users/a");
  expect(all).toContain("/opt/homebrew/bin/adb");
  expect(all).toContain("/Users/a/Library/Android/sdk/platform-tools/adb");
});

test("adb: Windows reads its own PATH and looks for adb.exe where winget puts it", () => {
  const all = adbCandidates(
    { Path: "C:\\Tools;C:\\Windows", LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" },
    "win32",
    "C:\\Users\\a",
  );
  expect(all[0]).toBe("C:\\Tools\\adb.exe");
  expect(all).toContain("C:\\Users\\a\\AppData\\Local\\Microsoft\\WinGet\\Links\\adb.exe");
  expect(all).toContain("C:\\Users\\a\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe");
});
