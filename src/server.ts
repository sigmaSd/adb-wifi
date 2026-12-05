// adb-wifi's local server, on 127.0.0.1: the page (app/ui/dist, built by `vp build`), the QR code to scan
// (/qr.svg), the live state as server-sent events (/events), and the page's actions (disconnect a phone,
// install a new version). Only the app's own window gets in (src/guard.ts): the page shows the pairing
// password. Started by the desktop app in its main process (shell/electron/main.ts), or by `node app/main.ts`
// for a browser tab.

import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import QRCode from "qrcode";
import { Session } from "./core.ts";
import { CSP, guard } from "./guard.ts";
import { serve } from "./http.ts";
import { UI_DIR } from "./place.ts";

/** A new version of the desktop app, as its window shows it (a bar under the top bar). */
export type Update = {
  version: string;
  /** Downloaded and verified: restarting installs it. Otherwise only published (a .rpm or .deb). */
  ready: boolean;
};

export type ServerOptions = {
  /** 0: a free one. */
  port: number;
  /** What the page must hold (the guard's cookie). */
  secret: string;
  /** The app's version, shown next to its name. */
  version: string;
  /** The built page (default: app/ui/dist). */
  ui?: string;
  /** The desktop app's hands for a new version (shell/electron/updates.ts): with them, the page offers it. */
  updates?: { install(): void; download(): void };
  /** The pairing session (default: a new one, started with the server). */
  session?: Session;
};

export type AppServer = {
  port: number;
  origin: string;
  session: Session;
  /** A new version found: the page shows it. */
  setUpdate(update: Update): void;
  close(): void;
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

/** The last lines of the log, sent to a page that opens (or reloads) later. */
const LOG_KEPT = 300;

export async function startServer(options: ServerOptions): Promise<AppServer> {
  const ui = options.ui ?? UI_DIR;
  const session = options.session ?? new Session();
  const qr = await QRCode.toString(session.qrPayload, { type: "svg", margin: 1 });
  const log: string[] = [];
  let update: Update | null = null;
  let port = 0;

  // the open pages' event streams
  const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const encoder = new TextEncoder();
  const event = (name: string, data: unknown) =>
    encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  const broadcast = (name: string, data: unknown) => {
    const chunk = event(name, data);
    for (const s of streams) {
      try {
        s.enqueue(chunk);
      } catch {
        streams.delete(s); // closed meanwhile
      }
    }
  };
  session.on("device", (d) => broadcast("device", d));
  session.on("gone", (id) => broadcast("gone", id));
  session.on("connected", (c) => broadcast("connected", c));
  session.on("adb", (found) => broadcast("adb", found));
  session.on("log", (line) => {
    log.push(line);
    if (log.length > LOG_KEPT) log.shift();
    broadcast("log", line);
  });

  function events(): Response {
    let me: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        me = controller;
        controller.enqueue(
          event("init", {
            name: session.name,
            pass: session.pass,
            version: options.version,
            adb: session.adbFound,
            devices: [...session.devices.values()],
            connected: session.connected,
            log,
            update,
          }),
        );
        streams.add(controller);
      },
      cancel: () => void streams.delete(me),
    });
    return new Response(body, {
      headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
    });
  }

  async function file(pathname: string): Promise<Response> {
    const path = normalize(join(ui, pathname === "/" ? "index.html" : decodeURIComponent(pathname)));
    if (!path.startsWith(ui + sep)) return new Response("not found", { status: 404 });
    let body: Buffer;
    try {
      body = await readFile(path);
    } catch {
      return new Response("not found", { status: 404 });
    }
    const type = TYPES[extname(path)] ?? "application/octet-stream";
    const headers: Record<string, string> = { "content-type": type };
    if (type.startsWith("text/html")) {
      headers["content-security-policy"] = CSP;
      headers["cache-control"] = "no-store";
    }
    return new Response(new Uint8Array(body), { headers });
  }

  async function answer(req: Request): Promise<Response> {
    const refused = guard(req, { secret: options.secret, port: () => port });
    if (refused) return refused;
    const url = new URL(req.url);
    const route = `${req.method} ${url.pathname}`;
    switch (route) {
      case "GET /events":
        return events();
      case "GET /qr.svg":
        return new Response(qr, {
          headers: { "content-type": "image/svg+xml", "cache-control": "no-store" },
        });
      case "POST /api/disconnect": {
        const serial = url.searchParams.get("serial");
        if (serial) await session.disconnect(serial);
        return new Response(null, { status: 204 });
      }
      case "POST /api/update":
        if (!update || !options.updates) return new Response(null, { status: 404 });
        if (update.ready) options.updates.install();
        else options.updates.download();
        return new Response(null, { status: 204 });
    }
    if (req.method === "GET" || req.method === "HEAD") return file(url.pathname);
    return new Response("not found", { status: 404 });
  }

  const served = await serve(answer, { hostname: "127.0.0.1", port: options.port }); // loopback only
  port = served.port;
  if (!options.session) session.start();
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    session,
    setUpdate(next) {
      update = next;
      broadcast("update", update);
    },
    close() {
      session.stop();
      for (const s of streams) {
        try {
          s.close();
        } catch {
          /* already closed */
        }
      }
      served.close();
    },
  };
}
