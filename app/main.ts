// adb-wifi without the desktop app, from the checkout (`pnpm start`, `pnpm cli`): the same page in a browser
// tab, or the terminal mode (the QR code printed in the terminal, no page at all). The desktop app is
// shell/electron/main.ts.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import QRCode from "qrcode";
import { Session } from "../src/core.ts";
import { entryUrl, newSecret } from "../src/guard.ts";
import { APP_DIR } from "../src/place.ts";
import { startServer } from "../src/server.ts";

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
  console.log(`adb-wifi - pair and connect Android phones over WiFi

Usage: node app/main.ts [options]

  --cli          Terminal mode: print the QR code in the terminal (no page)
  -p, --port N   The page's port (default 3000; 0 for any free one)
  --no-open      Don't open the page in the browser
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
  const { version } = JSON.parse(readFileSync(join(APP_DIR, "package.json"), "utf8")) as { version: string };
  const secret = newSecret();
  const server = await startServer({ port: Number(values.port), secret, version });
  // the key lets this tab in (the guard turns it into a cookie): the page shows the pairing password
  const url = entryUrl(server.port, secret);
  console.log(`adb-wifi running at ${url}`);
  if (values.open) {
    const [cmd, args] =
      process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
    spawn(cmd, args, { stdio: "ignore", detached: true })
      .on("error", () => {})
      .unref();
  }
  process.on("SIGINT", () => {
    server.close();
    process.exit(0);
  });
}
