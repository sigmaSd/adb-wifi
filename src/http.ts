// node:http for a handler written with the web's Request / Response: each request becomes a Request, each
// Response is written back as it streams (the page's server-sent events stay open), and the page going away
// cancels it.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";

export type Handler = (req: Request) => Promise<Response> | Response;

function toRequest(msg: IncomingMessage, signal: AbortSignal): Request {
  const headers = new Headers();
  for (let i = 0; i < msg.rawHeaders.length; i += 2)
    headers.append(msg.rawHeaders[i]!, msg.rawHeaders[i + 1]!);
  const body =
    msg.method === "GET" || msg.method === "HEAD"
      ? undefined
      : (Readable.toWeb(msg) as ReadableStream<Uint8Array>);
  return new Request(`http://${msg.headers.host ?? "127.0.0.1"}${msg.url ?? "/"}`, {
    method: msg.method,
    headers,
    body,
    signal,
    duplex: "half", // Node needs it to send a stream as a request body
  } as RequestInit);
}

async function send(res: ServerResponse, response: Response) {
  const headers: Record<string, string | string[]> = {};
  response.headers.forEach((v, k) => {
    if (k !== "set-cookie") headers[k] = v;
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) headers["set-cookie"] = cookies;
  res.writeHead(response.status, headers);
  if (!response.body) return void res.end();
  const reader = response.body.getReader();
  res.on("close", () => void reader.cancel().catch(() => {})); // the page went away (an event stream)
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) await new Promise((r) => res.once("drain", r));
    }
  } catch {
    /* cancelled */
  }
  res.end();
}

/** Listen on `hostname:port` (port 0: any free one) and answer with `handler`. */
export function serve(handler: Handler, opts: { hostname: string; port: number }) {
  const server = createServer(async (msg, res) => {
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    let response: Response;
    try {
      response = await handler(toRequest(msg, abort.signal));
    } catch (e) {
      console.error(e);
      response = Response.json({ error: (e as Error).message }, { status: 500 });
    }
    await send(res, response);
  });
  return new Promise<{ port: number; close(): void }>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, opts.hostname, () => {
      const address = server.address();
      resolve({
        port: typeof address === "object" && address ? address.port : opts.port,
        close() {
          server.close();
          server.closeAllConnections(); // the event streams never end on their own
        },
      });
    });
  });
}
