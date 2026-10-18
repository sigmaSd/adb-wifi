import { spawn } from "node:child_process";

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

function run(args: string[]): Promise<AdbResult & { code: number | null }> {
  return new Promise((resolve) => {
    const child = spawn("adb", args);
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (err) => {
      const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
      resolve({
        success: false,
        code: null,
        output: missing ? "adb not found in PATH" : String(err),
      });
    });
    child.on("close", (code) => resolve({ success: code === 0, code, output: output.trim() }));
  });
}

export const Adb = {
  async pair({
    host,
    port,
    pass,
  }: {
    host: string;
    port: number;
    pass: string;
  }): Promise<AdbResult> {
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

  /** Devices adb currently knows about (`adb devices -l`). */
  async list(): Promise<AdbDevice[]> {
    const { output } = await run(["devices", "-l"]);
    return parseDeviceList(output);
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
      return { serial, state, model: model?.replaceAll("_", " ") };
    });
}

/** Parses the output of the shell command run by `Adb.info`. */
export function parseInfo(output: string): AdbDeviceInfo {
  const [manufacturer, model, android, hwSerial, ...battery] = output
    .split("\n")
    .map((l) => l.trim());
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
