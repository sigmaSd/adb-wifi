import type { AdbDeviceInfo } from "./adb.ts";

export type DeviceKind = "pairing" | "connect";
export type DeviceState = "discovered" | "working" | "paired" | "connected" | "failed";

/** A phone seen advertising wireless debugging over mDNS. */
export type Device = {
  id: string;
  name: string;
  host: string;
  port: number;
  kind: DeviceKind;
  state: DeviceState;
};

/** A phone adb currently has a transport to. */
export type ConnectedDevice = AdbDeviceInfo & {
  serial: string;
  /** adb state: device, offline, unauthorized, ... */
  state: string;
  transport: "wifi" | "usb";
  /** Other adb serials that reach the same phone (e.g. the mDNS name and ip:port). */
  aliases: string[];
};

export const mdnsSerial = (name: string) => `${name}._adb-tls-connect._tcp`;

/** mDNS-style serials (adb-XXXX._adb-tls-connect._tcp) are also WiFi. */
export function transportOf(serial: string): "wifi" | "usb" {
  return serial.includes(":") || serial.startsWith("adb-") ? "wifi" : "usb";
}

/**
 * One phone can show up under several adb transports (adb's own mDNS auto-connect
 * plus an `ip:port` connect, or a stale transport left after toggling wireless
 * debugging). Collapse them into one row per phone; the other serials become aliases.
 */
export function mergeTransports(all: ConnectedDevice[]): ConnectedDevice[] {
  const merged: ConnectedDevice[] = [];
  // Prefer ip:port over the mDNS name as the primary: `adb disconnect` accepts it reliably.
  const sorted = [...all].sort(
    (a, b) => +a.serial.startsWith("adb-") - +b.serial.startsWith("adb-"),
  );
  for (const d of sorted) {
    const same = d.hwSerial && merged.find((m) => m.hwSerial === d.hwSerial);
    if (same) same.aliases.push(d.serial);
    else merged.push({ ...d, aliases: [...d.aliases] });
  }
  // A stale transport is reported offline and can't tell us its hardware serial,
  // so fold it into a live device of the same model and transport kind.
  const norm = (m?: string) => m?.toLowerCase().replace(/[^a-z0-9]/g, "");
  return merged.filter((d) => {
    if (d.state === "device") return true;
    const live = merged.find(
      (o) =>
        o.state === "device" &&
        o.transport === d.transport &&
        norm(o.model) &&
        norm(o.model) === norm(d.model),
    );
    live?.aliases.push(d.serial, ...d.aliases);
    return !live;
  });
}

/** Is this discovered service already online in adb, under any of its serials? */
export function isLive(device: Device, connected: ConnectedDevice[]): boolean {
  return connected.some(
    (d) =>
      d.state === "device" &&
      [d.serial, ...d.aliases].some(
        (s) => s === mdnsSerial(device.name) || s === `${device.host}:${device.port}`,
      ),
  );
}

/**
 * adb connects on its own too, so trust what adb reports over our own attempts.
 * Returns the state changes to apply.
 */
export function reconcile(
  devices: Iterable<Device>,
  connected: ConnectedDevice[],
): [Device, DeviceState][] {
  const changes: [Device, DeviceState][] = [];
  for (const device of devices) {
    if (device.kind !== "connect") continue;
    const live = isLive(device, connected);
    if (live && device.state !== "connected") changes.push([device, "connected"]);
    else if (!live && device.state === "connected") changes.push([device, "discovered"]);
  }
  return changes;
}

export type ServiceInfo = { name: string; host: string; port: number };

/**
 * Records a discovered service. Devices are keyed by the phone's stable service
 * name, because the port changes every time wireless debugging is toggled.
 */
export function upsertService(
  devices: Map<string, Device>,
  kind: DeviceKind,
  { name, host, port }: ServiceInfo,
): { device: Device; change: "new" | "moved" | "same" } {
  const id = `${kind}:${name}`;
  const device = devices.get(id);
  if (!device) {
    const created: Device = { id, name, host, port, kind, state: "discovered" };
    devices.set(id, created);
    return { device: created, change: "new" };
  }
  if (device.host !== host || device.port !== port) {
    // Same phone, new address: it needs pairing/connecting again.
    Object.assign(device, { host, port, state: "discovered" });
    return { device, change: "moved" };
  }
  return { device, change: "same" };
}

/** Removes a service its phone says is going away. Returns the removed id, if any. */
export function removeService(
  devices: Map<string, Device>,
  kind: DeviceKind,
  { name }: { name: string },
): string | undefined {
  const id = `${kind}:${name}`;
  return devices.delete(id) ? id : undefined;
}
