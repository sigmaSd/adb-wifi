import { describe, expect, test } from "vite-plus/test";
import { parseDeviceList, parseInfo } from "../src/adb.ts";

describe("parseDeviceList", () => {
  test("parses serial, state and model; keeps stale offline entries", () => {
    const out = `List of devices attached
192.168.1.82:35427     offline product:pond_global model:2409BRN2CA device:pond transport_id:67
adb-QSQ-huz._adb-tls-connect._tcp device product:pond_global model:Pixel_7 device:pond transport_id:68

`;
    expect(parseDeviceList(out)).toEqual([
      { serial: "192.168.1.82:35427", state: "offline", model: "2409BRN2CA" },
      { serial: "adb-QSQ-huz._adb-tls-connect._tcp", state: "device", model: "Pixel 7" },
    ]);
  });

  test("no devices", () => {
    expect(parseDeviceList("List of devices attached\n\n")).toEqual([]);
  });

  test("ignores adb daemon chatter", () => {
    const out = "List of devices attached\n";
    expect(parseDeviceList(out)).toEqual([]);
  });
});

describe("parseInfo", () => {
  test("parses props and battery", () => {
    const out = `Xiaomi
2409BRN2CA
16
HW123
  AC powered: false
  USB powered: true
  Wireless powered: false
  level: 56`;
    expect(parseInfo(out)).toEqual({
      manufacturer: "Xiaomi",
      model: "2409BRN2CA",
      android: "16",
      hwSerial: "HW123",
      battery: 56,
      charging: true,
    });
  });

  test("not charging, missing serial and battery", () => {
    const info = parseInfo("Google\nPixel\n14\n\n  AC powered: false");
    expect(info.hwSerial).toBeUndefined();
    expect(info.battery).toBeUndefined();
    expect(info.charging).toBe(false);
  });
});
