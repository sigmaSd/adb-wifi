// The window's page: the QR code to scan, the phones adb has connected, the ones nearby still to pair or
// connect, and the log, all kept live by the server's events (src/server.ts /events). A new version of the
// desktop app shows as a bar under the top bar.

import "./desktop.ts";
import "./style.css";
import type { ConnectedDevice, Device } from "../../src/core.ts";
import type { Update } from "../../src/server.ts";

type Init = {
  name: string;
  pass: string;
  version: string;
  adb: boolean | null;
  devices: Device[];
  connected: ConnectedDevice[];
  log: string[];
  update: Update | null;
};

const $ = (id: string) => document.getElementById(id)!;
const found = new Map<string, Device>();
let connected: ConnectedDevice[] = [];

/** Device names come from the network: nodes built with textContent only. */
function el(tag: string, className = "", text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const empty = (text: string) => el("li", "empty", text);

function renderConnected() {
  const list = $("connected");
  list.replaceChildren();
  if (!connected.length) {
    list.append(empty("No phone connected."));
    return;
  }
  for (const d of connected) {
    const li = el("li", "card");
    const left = el("div", "info");
    const name = [d.manufacturer, d.model].filter(Boolean).join(" ") || d.serial;
    left.append(el("div", "title", name), el("div", "sub", d.serial));
    const tags = el("div", "tags");
    tags.append(el("span", "tag", d.transport === "wifi" ? "WiFi" : "USB"));
    if (d.android) tags.append(el("span", "tag", `Android ${d.android}`));
    if (d.battery !== undefined) tags.append(el("span", "tag", `${d.battery}%${d.charging ? " ⚡" : ""}`));
    left.append(tags);

    const right = el("div", "side");
    right.append(el("span", `badge ${d.state}`, d.state === "device" ? "online" : d.state));
    if (d.transport === "wifi") {
      const button = el("button", "", "Disconnect") as HTMLButtonElement;
      button.addEventListener("click", async () => {
        button.disabled = true;
        await fetch(`/api/disconnect?serial=${encodeURIComponent(d.serial)}`, { method: "POST" }).catch(
          () => {},
        );
      });
      right.append(button);
    }
    li.append(left, right);
    list.append(li);
  }
}

const LABELS: Record<Device["state"], string> = {
  discovered: "found",
  working: "working…",
  paired: "paired",
  connected: "connected",
  failed: "failed",
};

/** Connected phones are already listed above. */
const nearby = () => [...found.values()].filter((d) => d.state !== "connected");

function renderFound() {
  const list = $("devices");
  list.replaceChildren();
  const phones = nearby();
  if (!phones.length) {
    list.append(empty("Nothing nearby yet. Finding a phone can take a few seconds."));
    return;
  }
  for (const d of phones) {
    const li = el("li", "card");
    const left = el("div", "info");
    const what = d.kind === "pairing" ? "waiting to pair" : "ready to connect";
    left.append(el("div", "title", d.name), el("div", "sub", `${d.host}:${d.port} · ${what}`));
    li.append(left, el("span", `badge ${d.state}`, LABELS[d.state] ?? d.state));
    list.append(li);
  }
}

function render() {
  renderConnected();
  renderFound();
  const online = connected.filter((d) => d.state === "device").length;
  $("summary").textContent = `${online} connected · ${nearby().length} nearby`;
}

function addLog(lines: string[]) {
  const log = $("log");
  const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
  log.textContent = [...log.textContent.split("\n").filter(Boolean), ...lines].slice(-500).join("\n");
  if (atEnd) log.scrollTop = log.scrollHeight;
}

/** The new version's bar: "x.y.z is ready — Restart now", or for a .rpm/.deb "x.y.z is out — Download". */
let dismissed = "";
function showUpdate(update: Update | null) {
  const bar = $("update");
  const key = update ? `${update.version}${update.ready ? "+" : ""}` : "";
  bar.hidden = !update || dismissed === key;
  if (!update) {
    bar.replaceChildren();
    return;
  }
  const what = el("span");
  what.append(
    el("strong", "", `ADB WiFi ${update.version}`),
    update.ready ? " is ready: it's installed when you close the app." : " is out.",
  );
  const go = el("button", "go", update.ready ? "Restart now" : "Download") as HTMLButtonElement;
  go.addEventListener("click", async () => {
    go.disabled = true;
    await fetch("/api/update", { method: "POST" }).catch(() => {});
    go.disabled = false;
  });
  const later = el("button", "later", "×");
  later.title = "Not now";
  later.setAttribute("aria-label", "Not now");
  later.addEventListener("click", () => {
    dismissed = key;
    bar.hidden = true;
  });
  bar.replaceChildren(what, go, later);
}

const events = new EventSource("/events");
const on = <T>(name: string, handle: (data: T) => void) =>
  events.addEventListener(name, (e) => handle(JSON.parse((e as MessageEvent<string>).data) as T));

on<Init>("init", (s) => {
  ($("qr") as HTMLImageElement).src = `/qr.svg?${s.name}`;
  $("name").textContent = s.name;
  $("pass").textContent = s.pass;
  $("version").textContent = s.version;
  $("no-adb").hidden = s.adb !== false;
  found.clear();
  for (const d of s.devices) found.set(d.id, d);
  connected = s.connected;
  $("log").textContent = "";
  addLog(s.log);
  showUpdate(s.update);
  render();
});
on<Device>("device", (d) => {
  found.set(d.id, d);
  render();
});
on<string>("gone", (id) => {
  found.delete(id);
  render();
});
on<ConnectedDevice[]>("connected", (c) => {
  connected = c;
  render();
});
on<boolean>("adb", (ok) => ($("no-adb").hidden = ok));
on<string>("log", (line) => addLog([line]));
on<Update | null>("update", showUpdate);
