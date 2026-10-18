import { describe, expect, test } from "vite-plus/test";
import {
  type ConnectedDevice,
  type Device,
  isLive,
  mergeTransports,
  reconcile,
  removeService,
  upsertService,
} from "./devices.ts";

const MDNS = "adb-ABC123-xyz._adb-tls-connect._tcp";

function conn(over: Partial<ConnectedDevice> & { serial: string }): ConnectedDevice {
  return {
    state: "device",
    transport: over.serial.includes(":") || over.serial.startsWith("adb-") ? "wifi" : "usb",
    aliases: [],
    ...over,
  };
}

function device(over: Partial<Device> = {}): Device {
  return {
    id: "connect:adb-ABC123-xyz",
    name: "adb-ABC123-xyz",
    host: "192.168.1.82",
    port: 40000,
    kind: "connect",
    state: "discovered",
    ...over,
  };
}

describe("mergeTransports", () => {
  test("same phone via mDNS name and ip:port is one row (duplicate-device bug)", () => {
    const rows = mergeTransports([
      conn({ serial: MDNS, hwSerial: "HW1", model: "Pixel" }),
      conn({ serial: "192.168.1.82:35427", hwSerial: "HW1", model: "Pixel" }),
    ]);
    expect(rows).toHaveLength(1);
    // ip:port is primary because `adb disconnect` accepts it reliably
    expect(rows[0].serial).toBe("192.168.1.82:35427");
    expect(rows[0].aliases).toEqual([MDNS]);
  });

  test("a stale offline transport folds into the live one with the same model", () => {
    // After toggling wireless debugging the old ip:port stays around as "offline"
    const rows = mergeTransports([
      conn({ serial: "192.168.1.82:35427", state: "offline", model: "2409BRN2CA" }),
      conn({ serial: MDNS, hwSerial: "HW1", model: "2409BRN2CA" }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].serial).toBe(MDNS);
    expect(rows[0].aliases).toEqual(["192.168.1.82:35427"]);
  });

  test("model matching ignores case and punctuation (adb -l uses underscores)", () => {
    const rows = mergeTransports([
      conn({ serial: "10.0.0.2:1", state: "offline", model: "Pixel 7" }),
      conn({ serial: MDNS, hwSerial: "HW1", model: "pixel_7" }),
    ]);
    expect(rows).toHaveLength(1);
  });

  test("two different phones stay separate", () => {
    const rows = mergeTransports([
      conn({ serial: "10.0.0.2:1", hwSerial: "HW1", model: "Pixel 7" }),
      conn({ serial: "10.0.0.3:1", hwSerial: "HW2", model: "Pixel 7" }),
    ]);
    expect(rows).toHaveLength(2);
  });

  test("an offline device with no live match is kept", () => {
    const rows = mergeTransports([conn({ serial: "10.0.0.2:1", state: "offline", model: "A" })]);
    expect(rows).toHaveLength(1);
  });

  test("an offline wifi entry is not folded into a USB device of the same model", () => {
    const rows = mergeTransports([
      conn({ serial: "10.0.0.2:1", state: "offline", model: "Pixel" }),
      conn({ serial: "R5CT1234", hwSerial: "HW1", model: "Pixel" }),
    ]);
    expect(rows).toHaveLength(2);
  });

  test("devices without a hardware serial are not merged with each other", () => {
    const rows = mergeTransports([
      conn({ serial: "10.0.0.2:1", model: "A" }),
      conn({ serial: "10.0.0.3:1", model: "A" }),
    ]);
    expect(rows).toHaveLength(2);
  });

  test("does not mutate its input", () => {
    const input = [
      conn({ serial: MDNS, hwSerial: "HW1" }),
      conn({ serial: "10.0.0.2:1", hwSerial: "HW1" }),
    ];
    mergeTransports(input);
    expect(input.every((d) => d.aliases.length === 0)).toBe(true);
  });
});

describe("upsertService", () => {
  const svc = { name: "adb-ABC123-xyz", host: "192.168.1.82", port: 40000 };

  test("the same phone on a new port is one entry, not a duplicate", () => {
    const devices = new Map<string, Device>();
    upsertService(devices, "connect", svc);
    upsertService(devices, "connect", { ...svc, port: 43519 });
    upsertService(devices, "connect", { ...svc, port: 42479 });
    expect(devices.size).toBe(1);
    expect([...devices.values()][0].port).toBe(42479);
  });

  test("reports new / same / moved", () => {
    const devices = new Map<string, Device>();
    expect(upsertService(devices, "connect", svc).change).toBe("new");
    expect(upsertService(devices, "connect", svc).change).toBe("same");
    expect(upsertService(devices, "connect", { ...svc, port: 1 }).change).toBe("moved");
  });

  test("a moved phone is reset so it gets paired/connected again", () => {
    const devices = new Map<string, Device>();
    upsertService(devices, "connect", svc).device.state = "failed";
    const { device } = upsertService(devices, "connect", { ...svc, port: 1 });
    expect(device.state).toBe("discovered");
  });

  test("pairing and connect services of one phone are separate entries", () => {
    const devices = new Map<string, Device>();
    upsertService(devices, "pairing", svc);
    upsertService(devices, "connect", svc);
    expect(devices.size).toBe(2);
  });
});

describe("removeService", () => {
  test("a phone announcing it is going away is removed", () => {
    const devices = new Map<string, Device>();
    upsertService(devices, "connect", { name: "p", host: "h", port: 1 });
    expect(removeService(devices, "connect", { name: "p" })).toBe("connect:p");
    expect(devices.size).toBe(0);
  });

  test("removing something unknown is a no-op", () => {
    expect(removeService(new Map(), "connect", { name: "nope" })).toBeUndefined();
  });
});

describe("isLive / reconcile", () => {
  test("live via the mDNS name even though we only know ip:port", () => {
    expect(isLive(device(), [conn({ serial: MDNS })])).toBe(true);
  });

  test("live via ip:port", () => {
    expect(isLive(device(), [conn({ serial: "192.168.1.82:40000" })])).toBe(true);
  });

  test("live via an alias", () => {
    expect(isLive(device(), [conn({ serial: "10.9.9.9:1", aliases: [MDNS] })])).toBe(true);
  });

  test("an offline transport is not live", () => {
    expect(isLive(device(), [conn({ serial: MDNS, state: "offline" })])).toBe(false);
  });

  test("a failed attempt becomes connected when adb connected on its own (stuck 'failed' bug)", () => {
    const d = device({ state: "failed" });
    expect(reconcile([d], [conn({ serial: MDNS })])).toEqual([[d, "connected"]]);
  });

  test("connected becomes found again after a disconnect", () => {
    const d = device({ state: "connected" });
    expect(reconcile([d], [])).toEqual([[d, "discovered"]]);
  });

  test("no change when state already matches", () => {
    expect(reconcile([device({ state: "connected" })], [conn({ serial: MDNS })])).toEqual([]);
    expect(reconcile([device({ state: "discovered" })], [])).toEqual([]);
  });

  test("an in-flight attempt is not clobbered while the phone is not online", () => {
    expect(reconcile([device({ state: "working" })], [])).toEqual([]);
  });

  test("pairing services are ignored", () => {
    expect(reconcile([device({ kind: "pairing", state: "paired" })], [])).toEqual([]);
  });
});
