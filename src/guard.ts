// Who may talk to the local server: only adb-wifi's own window (or the browser tab it opened). The page shows
// the pairing password and can disconnect phones, so nothing else on this machine may read or drive it.
// - Host: requests addressed to 127.0.0.1 / localhost on our port only — a website can't point a name of its
//   own at this machine (DNS rebinding) and reach the server.
// - A secret per launch: Electron sets it as a cookie in the window's session; a browser tab (`node
//   app/main.ts`) opens /?k=<secret>, which the server turns into the cookie (HttpOnly, SameSite=Strict) and
//   drops from the address. Any request without the cookie is refused, so another program, or a page from
//   another site, gets nothing.
// - Writes: refused when they say they come from another origin.

import { timingSafeEqual } from "node:crypto";

export interface GuardOptions {
  secret: string;
  port: () => number; // the port we listen on (known once listening)
}

/** A random secret for this launch. */
export const newSecret = () => crypto.randomUUID().replaceAll("-", "");

/** The cookie holding the secret: one per port (cookies ignore ports), so two launches don't overwrite each other. */
export const cookieName = (port: number) => `adb-wifi_${port}`;

/** The address a browser tab opens first, to be given the cookie. */
export const entryUrl = (port: number, secret: string, path = "/") =>
  `http://127.0.0.1:${port}${path}${path.includes("?") ? "&" : "?"}k=${secret}`;

const HOSTS = ["127.0.0.1", "localhost", "[::1]"];
const READS = ["GET", "HEAD"];

const same = (a: string, b: string) => {
  const x = new TextEncoder().encode(a),
    y = new TextEncoder().encode(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function cookie(req: Request, name: string): string {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

const refuse = (req: Request, why: string) =>
  (req.headers.get("accept") ?? "").includes("text/html")
    ? new Response(
        `<!doctype html><meta charset="utf-8"><title>ADB WiFi</title>` +
          `<p style="font:16px sans-serif;margin:3em">ADB WiFi opens only in its own window: start the app.</p>`,
        { status: 403, headers: { "content-type": "text/html; charset=utf-8" } },
      )
    : Response.json({ error: `Access refused (${why})` }, { status: 403 });

/** null when the request may go on; else the answer to give instead (a refusal, or the cookie being set). */
export function guard(req: Request, opts: GuardOptions): Response | null {
  const port = opts.port();
  const url = new URL(req.url);

  const host = req.headers.get("host") ?? url.host;
  if (!HOSTS.some((h) => host === `${h}:${port}`)) return refuse(req, "host");

  const origin = req.headers.get("origin");
  if (origin && !HOSTS.some((h) => origin === `http://${h}:${port}`)) return refuse(req, "origin");
  if (!READS.includes(req.method) && req.headers.get("sec-fetch-site") === "cross-site") {
    return refuse(req, "origin");
  }

  const name = cookieName(port);
  const k = url.searchParams.get("k");
  if (k !== null) {
    if (!READS.includes(req.method) || !same(k, opts.secret)) return refuse(req, "key");
    url.searchParams.delete("k");
    return new Response(null, {
      status: 303,
      headers: {
        location: url.pathname + url.search,
        "set-cookie": `${name}=${opts.secret}; Path=/; HttpOnly; SameSite=Strict`,
        "cache-control": "no-store",
      },
    });
  }
  if (!same(cookie(req, name), opts.secret)) return refuse(req, "key");
  return null;
}

/**
 * What the page may load (Content-Security-Policy): only from the server itself — no inline script, nothing
 * from elsewhere. Inline styles stay allowed.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
