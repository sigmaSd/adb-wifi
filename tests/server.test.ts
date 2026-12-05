// The local server and its guard: only the app's own window (holding the launch's secret) gets the page, the
// pairing password and the actions; the page is served with its CSP; the state comes as events.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { Session } from "../src/core.ts";
import { cookieName, guard } from "../src/guard.ts";
import { type AppServer, startServer } from "../src/server.ts";

const ui = join(
  fileURLToPath(new URL("../node_modules/.cache/adb-wifi-tests/", import.meta.url)),
  `ui-${process.env.VITEST_POOL_ID ?? 0}`,
);
const SECRET = "s3cret";
let server: AppServer;
let installs = 0;

beforeAll(async () => {
  mkdirSync(ui, { recursive: true });
  writeFileSync(join(ui, "index.html"), "<!doctype html><title>ADB WiFi</title>");
  server = await startServer({
    port: 0,
    secret: SECRET,
    version: "9.9.9",
    ui,
    session: new Session(), // not started: no mDNS, no adb
    updates: { install: () => installs++, download: () => {} },
  });
});
afterAll(() => server.close());

/** The right secret, under another launch's cookie name: not ours. */
const otherPort = { cookie: `${cookieName(1)}=${SECRET}` };
const get = (path: string, headers: Record<string, string> = {}) =>
  fetch(`${server.origin}${path}`, { headers, redirect: "manual" });
const ours = () => ({ cookie: `${cookieName(server.port)}=${SECRET}` });

test("server: without the secret, nothing — not the page, not the password", async () => {
  expect((await get("/")).status).toBe(403);
  expect((await get("/events")).status).toBe(403);
  expect((await get("/", otherPort)).status).toBe(403);
  expect((await fetch(`${server.origin}/api/disconnect?serial=x`, { method: "POST" })).status).toBe(403);
});

test("server: the key in the address becomes the cookie, and leaves the address", async () => {
  const res = await get(`/?k=${SECRET}`);
  expect(res.status).toBe(303);
  expect(res.headers.get("location")).toBe("/");
  expect(res.headers.get("set-cookie")).toContain(`${cookieName(server.port)}=${SECRET}`);
  expect(res.headers.get("set-cookie")).toContain("HttpOnly");
  expect((await get("/?k=wrong")).status).toBe(403);
});

test("server: the page, with its CSP, for the window holding the cookie", async () => {
  const res = await get("/", ours());
  expect(res.status).toBe(200);
  expect(res.headers.get("content-security-policy")).toContain("script-src 'self'");
  expect(await res.text()).toContain("ADB WiFi");
  expect((await get("/../package.json", ours())).status).toBe(404);
  expect((await get("/%2e%2e/package.json", ours())).status).toBe(404);
});

test("server: the QR code carries the session's name and password", async () => {
  const res = await get("/qr.svg", ours());
  expect(res.headers.get("content-type")).toBe("image/svg+xml");
  expect(await res.text()).toContain("<svg");
  expect(server.session.qrPayload).toBe(`WIFI:T:ADB;S:${server.session.name};P:${server.session.pass};;`);
});

test("server: the events start with the whole state, then follow it", async () => {
  const abort = new AbortController();
  const res = await fetch(`${server.origin}/events`, { headers: ours(), signal: abort.signal });
  expect(res.headers.get("content-type")).toBe("text/event-stream");
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const until = async (word: string) => {
    while (!text.includes(word)) text += decoder.decode((await reader.read()).value);
  };
  await until("\n\n");
  expect(text).toMatch(/^event: init\n/);
  const init = JSON.parse(text.split("\n")[1]!.slice(6)) as { pass: string; version: string };
  expect(init.pass).toBe(server.session.pass);
  expect(init.version).toBe("9.9.9");

  server.setUpdate({ version: "10.0.0", ready: true });
  await until("event: update");
  expect(text).toContain('"version":"10.0.0"');
  abort.abort();
});

test("server: a ready update is installed when the page asks", async () => {
  server.setUpdate({ version: "10.0.0", ready: true });
  const res = await fetch(`${server.origin}/api/update`, { method: "POST", headers: ours() });
  expect(res.status).toBe(204);
  expect(installs).toBe(1);
});

test("guard: another site's address for this machine is refused (DNS rebinding)", () => {
  const req = new Request("http://evil.example:5000/", { headers: { host: "evil.example:5000" } });
  expect(guard(req, { secret: SECRET, port: () => 5000 })?.status).toBe(403);
});

test("guard: a write from another origin is refused, even with the cookie", () => {
  const req = new Request("http://127.0.0.1:5000/api/disconnect", {
    method: "POST",
    headers: {
      host: "127.0.0.1:5000",
      origin: "https://evil.example",
      cookie: `${cookieName(5000)}=${SECRET}`,
    },
  });
  expect(guard(req, { secret: SECRET, port: () => 5000 })?.status).toBe(403);
});
