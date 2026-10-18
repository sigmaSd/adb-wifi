import { createSocket, type RemoteInfo, type Socket } from "node:dgram";
import { networkInterfaces } from "node:os";
import { hostname } from "node:os";
import type { MulticastDriver } from "@earthstar/dns-sd";

const MDNS_PORT = 5353;
const MDNS_IPV4 = "224.0.0.251";

type Packet = [Uint8Array, { hostname: string; port: number }];

// The stock Node driver binds without `reuseAddr`, which fails with EADDRINUSE
// as soon as avahi, a browser or adb itself is already listening on 5353.
export class MdnsDriver implements MulticastDriver {
  family = "IPv4" as const;
  hostname = hostname();
  #socket: Socket = createSocket({ type: "udp4", reuseAddr: true });
  #queue: Packet[] = [];
  #waiting: ((p: Packet) => void) | undefined;

  constructor() {
    this.#socket.on("message", (msg: Uint8Array, rinfo: RemoteInfo) => {
      const packet: Packet = [msg, { hostname: rinfo.address, port: rinfo.port }];
      if (this.#waiting) {
        const resolve = this.#waiting;
        this.#waiting = undefined;
        resolve(packet);
      } else {
        this.#queue.push(packet);
      }
    });
    this.#socket.on("error", (err) => console.error("mdns socket error:", err));
    this.#socket.bind(MDNS_PORT, () => {
      this.#socket.addMembership(MDNS_IPV4);
    });
  }

  send(message: Uint8Array): Promise<void> {
    return new Promise((resolve) => {
      this.#socket.send(message, MDNS_PORT, MDNS_IPV4, () => resolve());
    });
  }

  setTTL(ttl: number): Promise<void> {
    this.#socket.setMulticastTTL(ttl);
    return Promise.resolve();
  }

  setLoopback(loopback: boolean): Promise<void> {
    this.#socket.setMulticastLoopback(loopback);
    return Promise.resolve();
  }

  receive(): Promise<Packet> {
    const next = this.#queue.shift();
    if (next) return Promise.resolve(next);
    return new Promise((resolve) => {
      this.#waiting = resolve;
    });
  }

  isOwnAddress(address: string): boolean {
    return Object.values(networkInterfaces()).some((addrs) =>
      addrs?.some((a) => a.address === address),
    );
  }

  close(): void {
    this.#socket.close();
  }
}
