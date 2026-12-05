// The adb command: finding it, running it, and reading what it prints. adb-wifi doesn't ship adb; it uses the
// one installed (Android's platform tools). An app started from the desktop menu doesn't get the PATH of the
// user's shell (macOS gives it almost none), so besides PATH the usual places of the Android SDK and of the
// package managers are looked at too (adbCandidates). ADB_WIFI_ADB names the program outright.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";

export type AdbDevice = { serial: string; state: string; model?: string };
export type AdbDeviceInfo = {
  manufacturer?: string;
  model?: string;
  android?: string;
  /** ro.serialno: identifies one phone across several adb transports */
  hwSerial?: string;
  battery?: number;
  charging?: boolean;
};

export type AdbResult = { success: boolean; output: string };

/** Where adb may be, in the order it is looked for (see the top). */
export function adbCandidates(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
): string[] {
  const { join, delimiter } = platform === "win32" ? win32 : posix; // the target system's paths, also in tests
  const exe = platform === "win32" ? "adb.exe" : "adb";
  const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
  for (const sdk of [env.ANDROID_HOME, env.ANDROID_SDK_ROOT]) if (sdk) dirs.push(join(sdk, "platform-tools"));
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || join(home, "AppData", "Local");
    dirs.push(
      join(local, "Android", "Sdk", "platform-tools"),
      // winget install Google.PlatformTools
      join(local, "Microsoft", "WinGet", "Links"),
      join(home, "scoop", "shims"),
      "C:\\ProgramData\\chocolatey\\bin",
    );
  } else if (platform === "darwin") {
    dirs.push(
      join(home, "Library", "Android", "sdk", "platform-tools"),
      "/opt/homebrew/bin", // brew install android-platform-tools (Apple Silicon)
      "/usr/local/bin", // (Intel)
    );
  } else {
    dirs.push(join(home, "Android", "Sdk", "platform-tools"), "/usr/bin", "/usr/local/bin");
  }
  const all = dirs.map((dir) => join(dir, exe));
  if (env.ADB_WIFI_ADB) all.unshift(env.ADB_WIFI_ADB);
  return [...new Set(all)];
}

/** The adb program to run: the first candidate that exists, or null when there is none. */
export function findAdb(): string | null {
  return adbCandidates().find((path) => existsSync(path)) ?? null;
}

/** Looked for again while it is missing: the user may install it while the app is open. */
let adbPath: string | null = null;

function run(args: string[]): Promise<AdbResult & { missing: boolean }> {
  adbPath ??= findAdb();
  const program = adbPath;
  if (!program) return Promise.resolve({ success: false, missing: true, output: "adb not found" });
  return new Promise((resolve) => {
    const child = spawn(program, args, { windowsHide: true });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (err) => {
      const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
      if (missing) adbPath = null; // removed since: look again next time
      resolve({ success: false, missing, output: missing ? "adb not found" : String(err) });
    });
    child.on("close", (code) => resolve({ success: code === 0, missing: false, output: output.trim() }));
  });
}

export const Adb = {
  async pair({ host, port, pass }: { host: string; port: number; pass: string }): Promise<AdbResult> {
    const { success, output } = await run(["pair", `${host}:${port}`, pass]);
    return { success: success && !/failed/i.test(output), output };
  },

  async connect({ host, port }: { host: string; port: number }): Promise<AdbResult> {
    const { success, output } = await run(["connect", `${host}:${port}`]);
    // adb connect doesn't set the exit code correctly, so inspect the output
    return { success: success && !output.includes("failed"), output };
  },

  async disconnect(target: string): Promise<AdbResult> {
    const { success, output } = await run(["disconnect", target]);
    return { success, output };
  },

  /** Devices adb currently knows about (`adb devices -l`); null when adb isn't installed. */
  async list(): Promise<AdbDevice[] | null> {
    const { output, missing } = await run(["devices", "-l"]);
    return missing ? null : parseDeviceList(output);
  },

  /** Manufacturer, model, Android version and battery of an online device. */
  async info(serial: string): Promise<AdbDeviceInfo> {
    const { output } = await run([
      "-s",
      serial,
      "shell",
      "getprop ro.product.manufacturer; getprop ro.product.model; " +
        "getprop ro.build.version.release; getprop ro.serialno; " +
        'dumpsys battery | grep -E "^ *(level|AC powered|USB powered|Wireless powered):"',
    ]);
    return parseInfo(output);
  },
};

/** Parses `adb devices -l`. */
export function parseDeviceList(output: string): AdbDevice[] {
  return output
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state)
    .map(([serial, state, ...rest]) => {
      const model = rest.find((r) => r.startsWith("model:"))?.slice(6);
      return { serial: serial!, state: state!, model: model?.replaceAll("_", " ") };
    });
}

/** Parses the output of the shell command run by `Adb.info`. */
export function parseInfo(output: string): AdbDeviceInfo {
  const [manufacturer, model, android, hwSerial, ...battery] = output.split("\n").map((l) => l.trim());
  const level = battery
    .find((l) => l.startsWith("level:"))
    ?.slice(6)
    .trim();
  return {
    manufacturer,
    model,
    android,
    hwSerial: hwSerial || undefined,
    battery: level ? Number(level) : undefined,
    charging: battery.some((l) => l.includes("powered: true")),
  };
}
