import { createServer, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { Session } from "./core.ts";

const indexHtml = fileURLToPath(new URL("../public/index.html", import.meta.url));

export async function startServer({ port = 3000 }: { port?: number } = {}): Promise<{
  url: string;
  port: number;
  close: () => void;
}> {
  const session = new Session();
  const qr = await QRCode.toString(session.qrPayload, { type: "svg", margin: 1 });
  const clients = new Set<ServerResponse>();

  const send = (event: string, data: unknown) => {
    for (const res of clients) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };
  session.on("device", (d) => send("device", d));
  session.on("gone", (id) => send("gone", id));
  session.on("log", (l) => send("log", l));
  session.on("connected", (c) => send("connected", c));

  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path === "/") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(await readFile(indexHtml));
    } else if (path === "/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      res.write(
        `event: init\ndata: ${JSON.stringify({
          name: session.name,
          pass: session.pass,
          qr,
          devices: [...session.devices.values()],
        })}\n\n`,
      );
      clients.add(res);
      req.on("close", () => clients.delete(res));
    } else if (path === "/api/disconnect" && req.method === "POST") {
      // The custom header forces a CORS preflight, so other websites can't trigger this.
      if (req.headers["x-adb-wifi"] !== "1") return void res.writeHead(403).end();
      const serial = new URL(req.url ?? "/", "http://localhost").searchParams.get("serial");
      if (serial) await session.disconnect(serial);
      res.writeHead(204).end();
    } else {
      res.writeHead(404).end("not found");
    }
  });

  // Bind to loopback only: the page exposes the pairing password.
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  session.start();

  const actual = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${actual}`,
    port: actual,
    close() {
      session.stop();
      for (const res of clients) res.end();
      server.close();
    },
  };
}
