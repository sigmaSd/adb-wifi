#!/usr/bin/env node
import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import QRCode from "qrcode";
import { Session } from "./core.ts";
import { startServer } from "./server.ts";

const { values } = parseArgs({
  allowNegative: true,
  options: {
    cli: { type: "boolean", default: false },
    port: { type: "string", short: "p", default: "3000" },
    open: { type: "boolean", default: true },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  console.log(`adb-wifi - pair and connect Android devices over WiFi

Usage: adb-wifi [options]

  --cli          Terminal mode: print the QR code in the terminal (no web UI)
  -p, --port N   Web UI port (default 3000)
  --no-open      Don't open the web UI in the browser
  -h, --help     Show this help`);
  process.exit(0);
}

if (values.cli) {
  const session = new Session();
  console.log(`Generated Name: ${session.name}`);
  console.log(`Generated Pass: ${session.pass}`);
  console.log(await QRCode.toString(session.qrPayload, { type: "terminal", small: true }));
  session.on("log", (line) => console.log(line));
  session.start();
  process.on("SIGINT", () => {
    session.stop();
    process.exit(0);
  });
} else {
  const { url } = await startServer({ port: Number(values.port) });
  console.log(`adb-wifi running at ${url}`);
  if (values.open) {
    const opener =
      process.platform === "darwin"
        ? "open"
        : process.platform === "win32"
          ? "explorer"
          : "xdg-open";
    spawn(opener, [url], { stdio: "ignore", detached: true })
      .on("error", () => {})
      .unref();
  }
}
