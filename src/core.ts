// One pairing session: a random name and password (the QR code the phone scans), mDNS discovery of the phones
// that announce wireless debugging (adb-tls-pairing, adb-tls-connect), pairing and connecting them with adb,
// and what adb has connected (polled every 4 s). The server (src/server.ts) and the terminal mode (app/main.ts)
// show its events.

import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import { browse, MulticastInterface, type Service } from "@earthstar/dns-sd";
import { Adb } from "./adb.ts";
import {
  type ConnectedDevice,
  type Device,
  type DeviceKind,
  type DeviceState,
  isLive,
  mergeTransports,
  reconcile,
  removeService,
  transportOf,
  upsertService,
} from "./devices.ts";
import { MdnsDriver } from "./mdns-driver.ts";

export type { ConnectedDevice, Device, DeviceKind, DeviceState };

export type SessionEvents = {
  device: [Device];
  gone: [string];
  connected: [ConnectedDevice[]];
  log: [string];
  /** Whether adb is installed (false: nothing can be paired until it is). */
  adb: [boolean];
};

export class Session extends EventEmitter<SessionEvents> {
  readonly name = `debug-${randomBytes(4).toString("hex")}`;
  readonly pass = randomBytes(8).toString("hex");
  readonly devices = new Map<string, Device>();
  connected: ConnectedDevice[] = [];
  /** adb found (null: not asked yet). */
  adbFound: boolean | null = null;
  #abort = new AbortController();
  #poller: ReturnType<typeof setInterval> | undefined;
  /** The multicast socket on port 5353: opened by start(), closed by stop(). */
  #driver: MdnsDriver | undefined;
  #mdns: MulticastInterface | undefined;

  /** The string encoded in the QR code that the phone scans. */
  get qrPayload(): string {
    return `WIFI:T:ADB;S:${this.name};P:${this.pass};;`;
  }

  start(): void {
    this.#driver = new MdnsDriver();
    this.#mdns = new MulticastInterface(this.#driver);
    this.log("Starting discovery...");
    void this.#watch("pairing");
    void this.#watch("connect");
    void this.#poll();
    this.#poller = setInterval(() => void this.#poll(), 4000);
  }

  stop(): void {
    this.#abort.abort();
    clearInterval(this.#poller);
    try {
      this.#driver?.close();
    } catch {
      /* not open */
    }
  }

  async disconnect(serial: string): Promise<void> {
    if (!this.connected.some((d) => d.serial === serial)) return;
    const device = this.connected.find((d) => d.serial === serial);
    for (const target of [serial, ...(device?.aliases ?? [])]) {
      const res = await Adb.disconnect(target);
      this.log(res.output || `Disconnected ${target}`);
    }
    await this.#poll();
  }

  async #poll(): Promise<void> {
    const listed = await Adb.list();
    if ((listed !== null) !== this.adbFound) {
      this.adbFound = listed !== null;
      if (!this.adbFound) this.log("adb not found: install Android's platform tools");
      this.emit("adb", this.adbFound);
    }
    if (!listed) return;
    const all = await Promise.all(
      listed.map(async ({ serial, state, model }): Promise<ConnectedDevice> => {
        const info = state === "device" ? await Adb.info(serial) : {};
        return {
          serial,
          state,
          transport: transportOf(serial),
          aliases: [],
          ...info,
          model: info.model || model,
        };
      }),
    );
    this.#publish(mergeTransports(all));
  }

  #publish(connected: ConnectedDevice[]): void {
    if (this.#abort.signal.aborted) return;
    for (const [device, state] of reconcile(this.devices.values(), connected)) {
      this.#update(device, state);
    }
    if (JSON.stringify(connected) !== JSON.stringify(this.connected)) {
      this.connected = connected;
      this.emit("connected", connected);
    }
  }

  log(line: string): void {
    this.emit("log", line);
  }

  #update(device: Device, state: DeviceState): void {
    device.state = state;
    this.emit("device", { ...device });
  }

  async #watch(kind: DeviceKind): Promise<void> {
    const browser = browse({
      multicastInterface: this.#mdns!,
      service: { protocol: "tcp", type: `adb-tls-${kind}` },
      signal: this.#abort.signal,
    });
    try {
      for await (const service of browser) {
        if (service.isActive) await this.#handle(kind, service);
        else this.#forget(kind, service);
      }
    } catch (err) {
      if (!this.#abort.signal.aborted) this.log(`Discovery error: ${(err as Error).message ?? String(err)}`);
    }
  }

  #forget(kind: DeviceKind, service: Service): void {
    const id = removeService(this.devices, kind, service);
    if (id) this.emit("gone", id);
  }

  async #handle(kind: DeviceKind, service: Service): Promise<void> {
    const { name, host, port } = service;
    const { device, change } = upsertService(this.devices, kind, service);
    if (change === "new") {
      this.log(`📡 ${name} - ${host}:${port} (${kind})`);
      this.emit("device", { ...device });
    } else if (change === "moved") {
      this.log(`📡 ${name} moved to ${host}:${port}`);
      this.emit("device", { ...device });
    }
    // Services are re-announced often; only retry after a failure.
    if (device.state !== "discovered" && device.state !== "failed") return;

    this.#update(device, "working");
    if (kind === "pairing") {
      this.log(`Pairing with ${host}:${port}`);
      const res = await Adb.pair({ host, port, pass: this.pass });
      this.log(res.output || (res.success ? "Pairing successful." : "Pairing failed."));
      this.#update(device, res.success ? "paired" : "failed");
    } else {
      // adb's own mDNS auto-connect may have beaten us to it; connecting again
      // would add a second transport for the same phone.
      await this.#poll();
      if (isLive(device, this.connected)) {
        this.log(`${name} is already connected`);
        this.#update(device, "connected");
        return;
      }
      this.log(`Connecting to ${host}:${port}`);
      const res = await Adb.connect({ host, port });
      this.log(res.output || (res.success ? "Connection successful!" : "Connection failed."));
      this.#update(device, res.success ? "connected" : "failed");
    }
  }
}
