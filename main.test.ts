import {
  assertEquals,
  assertMatch,
  assertExists,
} from "https://deno.land/std@0.220.0/assert/mod.ts";
import {
  afterEach,
  beforeEach,
  describe,
  it,
} from "https://deno.land/std@0.220.0/testing/bdd.ts";
import { Adb } from "./adb.ts";
import * as dnsSd from "jsr:@earthstar/dns-sd@3.1.0";
import {
  generateCredentials,
  getQrCodeData,
  startDiscovery,
  DiscoveryCallbacks,
} from "./main.ts";
import { Service } from "jsr:@earthstar/dns-sd@3.1.0";

// Mocking Adb
let mockAdbPairStatus = { success: true };
let mockAdbConnectStatus = { success: true };

Adb.pair = (_options: { host: string; port: number; pass: string }) => {
  return Promise.resolve(mockAdbPairStatus);
};

Adb.connect = (_options: { host: string; port: number }) => {
  return Promise.resolve(mockAdbConnectStatus);
};

// Mocking dns-sd browse
let mockBrowseImplementation: (
  // deno-lint-ignore no-explicit-any
  options: any,
) => AsyncIterable<Service> = async function* (_options) {
  // Default empty generator
};

// deno-lint-ignore no-explicit-any
(dnsSd as any).browse = (options: any) => {
  return mockBrowseImplementation(options);
};

describe("main.ts core logic", () => {
  describe("generateCredentials()", () => {
    it("should return an object with name and pass strings", () => {
      const creds = generateCredentials();
      assertExists(creds.name);
      assertExists(creds.pass);
      assertEquals(typeof creds.name, "string");
      assertEquals(typeof creds.pass, "string");
    });

    it('should generate a name starting with "debug-"', () => {
      const creds = generateCredentials();
      assertMatch(creds.name, /^debug-/);
    });

    it("should generate name and pass with reasonable lengths", () => {
      const creds = generateCredentials();
      assertEquals(creds.name.length > "debug-".length, true);
      assertEquals(creds.pass.length > 0, true);
    });
  });

  describe("getQrCodeData()", () => {
    it("should return the correct WIFI connection string format", () => {
      const name = "test-device";
      const pass = "testpass123";
      const qrData = getQrCodeData({ name, pass });
      assertEquals(qrData, `WIFI:T:ADB;S:${name};P:${pass};;`);
    });
  });

  describe("startDiscovery()", () => {
    const testPass = "testpassword";
    let capturedCallbacks: DiscoveryCallbacks = {};
    let serviceDiscoveredPromise: Promise<[Service, "pairing" | "connect"]> | null = null;
    let serviceDiscoveredResolve:
      | ((value: [Service, "pairing" | "connect"]) => void)
      | null = null;
    let pairingResultPromise: Promise<[Service, boolean]> | null = null;
    let pairingResultResolve:
      | ((value: [Service, boolean]) => void)
      | null = null;
    let connectionResultPromise: Promise<[Service, boolean]> | null = null;
    let connectionResultResolve:
      | ((value: [Service, boolean]) => void)
      | null = null;


    beforeEach(() => {
      mockAdbPairStatus = { success: true };
      mockAdbConnectStatus = { success: true };

      serviceDiscoveredResolve = null;
      pairingResultResolve = null;
      connectionResultResolve = null;

      capturedCallbacks = {
        onServiceDiscovered: (service, type) => {
          if (serviceDiscoveredResolve) serviceDiscoveredResolve([service, type]);
        },
        onPairingResult: (service, success) => {
          if (pairingResultResolve) pairingResultResolve([service, success]);
        },
        onConnectionResult: (service, success) => {
          if (connectionResultResolve) connectionResultResolve([service, success]);
        },
      };
      
      // Reset promises for each test
      serviceDiscoveredPromise = new Promise(resolve => serviceDiscoveredResolve = resolve);
      pairingResultPromise = new Promise(resolve => pairingResultResolve = resolve);
      connectionResultPromise = new Promise(resolve => connectionResultResolve = resolve);
    });

    it("should call onServiceDiscovered for a pairing service", async () => {
      const mockPairingService: Service = {
        name: "TestPairingService",
        type: "adb-tls-pairing",
        protocol: "tcp",
        domain: "local",
        host: "192.168.1.100",
        port: 12345,
        txt: {},
        isActive: true,
        timestamp: Date.now(),
      };

      mockBrowseImplementation = async function* (options) {
        if (options.service.type === "adb-tls-pairing") {
          yield mockPairingService;
        }
      };

      startDiscovery({ pass: testPass }, capturedCallbacks);

      assertExists(serviceDiscoveredPromise);
      const [service, type] = await serviceDiscoveredPromise;
      assertEquals(service, mockPairingService);
      assertEquals(type, "pairing");
    });

    it("should call onServiceDiscovered for a connect service", async () => {
      const mockConnectService: Service = {
        name: "TestConnectService",
        type: "adb-tls-connect",
        protocol: "tcp",
        domain: "local",
        host: "192.168.1.101",
        port: 5555,
        txt: {},
        isActive: true,
        timestamp: Date.now(),
      };

      mockBrowseImplementation = async function* (options) {
        if (options.service.type === "adb-tls-connect") {
          yield mockConnectService;
        }
      };

      startDiscovery({ pass: testPass }, capturedCallbacks);
      
      assertExists(serviceDiscoveredPromise);
      const [service, type] = await serviceDiscoveredPromise;
      assertEquals(service, mockConnectService);
      assertEquals(type, "connect");
    });

    it("should call onPairingResult with success: true when Adb.pair succeeds", async () => {
      const mockPairingService: Service = {
        name: "PairingSuccess",
        type: "adb-tls-pairing",
        protocol: "tcp",
        domain: "local",
        host: "192.168.1.102",
        port: 12346,
        txt: {},
        isActive: true,
        timestamp: Date.now(),
      };
      mockAdbPairStatus = { success: true };

      mockBrowseImplementation = async function* (options) {
        if (options.service.type === "adb-tls-pairing") {
          yield mockPairingService;
        }
      };

      startDiscovery({ pass: testPass }, capturedCallbacks);

      assertExists(pairingResultPromise);
      const [service, success] = await pairingResultPromise;
      assertEquals(service, mockPairingService);
      assertEquals(success, true);
    });
    
    it("should call onPairingResult with success: false when Adb.pair fails", async () => {
      const mockPairingService: Service = {
        name: "PairingFail",
        type: "adb-tls-pairing",
        protocol: "tcp",
        domain: "local",
        host: "192.168.1.103",
        port: 12347,
        txt: {},
        isActive: true,
        timestamp: Date.now(),
      };
      mockAdbPairStatus = { success: false };

      mockBrowseImplementation = async function* (options) {
        if (options.service.type === "adb-tls-pairing") {
          yield mockPairingService;
        }
      };

      startDiscovery({ pass: testPass }, capturedCallbacks);

      assertExists(pairingResultPromise);
      const [service, success] = await pairingResultPromise;
      assertEquals(service, mockPairingService);
      assertEquals(success, false);
    });

    it("should call onConnectionResult with success: true when Adb.connect succeeds", async () => {
      const mockConnectService: Service = {
        name: "ConnectSuccess",
        type: "adb-tls-connect",
        protocol: "tcp",
        domain: "local",
        host: "192.168.1.104",
        port: 5556,
        txt: {},
        isActive: true,
        timestamp: Date.now(),
      };
      mockAdbConnectStatus = { success: true };

      mockBrowseImplementation = async function* (options) {
        if (options.service.type === "adb-tls-connect") {
          yield mockConnectService;
        }
      };

      startDiscovery({ pass: testPass }, capturedCallbacks);

      assertExists(connectionResultPromise);
      const [service, success] = await connectionResultPromise;
      assertEquals(service, mockConnectService);
      assertEquals(success, true);
    });

    it("should call onConnectionResult with success: false when Adb.connect fails", async () => {
      const mockConnectService: Service = {
        name: "ConnectFail",
        type: "adb-tls-connect",
        protocol: "tcp",
        domain: "local",
        host: "192.168.1.105",
        port: 5557,
        txt: {},
        isActive: true,
        timestamp: Date.now(),
      };
      mockAdbConnectStatus = { success: false };

      mockBrowseImplementation = async function* (options) {
        if (options.service.type === "adb-tls-connect") {
          yield mockConnectService;
        }
      };

      startDiscovery({ pass: testPass }, capturedCallbacks);

      assertExists(connectionResultPromise);
      const [service, success] = await connectionResultPromise;
      assertEquals(service, mockConnectService);
      assertEquals(success, false);
    });
  });
});

// To run these tests:
// deno test --allow-read main.test.ts
// (or --allow-all if Adb still tries to access Deno.Command, though mocks should prevent that)
// Might need --unstable for some features depending on Deno version and std lib.
// For JSR modules, ensure network access during test execution if not cached:
// deno test --allow-read --allow-net main.test.ts

// Note: The actual execution of startDiscovery involves Promise.all,
// meaning both pairing and connect discovery run concurrently.
// The tests above simplify by typically yielding one service type at a time from the mock.
// For more complex scenarios (e.g., multiple services of different types),
// the mockBrowseImplementation would need to be more sophisticated, potentially
// yielding services to an array and then having the generator yield from that array
// based on the options.service.type.
// However, for these specific callback tests, isolating the service type is sufficient.

// Added a basic setup for promises to await callback invocations.
// This makes the tests more robust in asserting callback behavior.
// The `beforeEach` ensures these are reset for each test.
// The `startDiscovery` call is made, and then the test awaits the specific promise
// related to the callback it's interested in.
// This is a common pattern for testing asynchronous callback-based logic.
// The `dnsSd as any` and `options: any` are used to bypass strict type checking for the mock,
// which is a common practice in testing when replacing module exports.
// The afterEach/beforeEach are from bdd.ts, so they are available.
// I've initialized the promises in beforeEach to ensure they are fresh for each test.
// The `assertExists` is used to make sure the promises are not null before awaiting,
// which also helps in debugging if a promise was not set up correctly.
// The test structure is now more aligned with BDD style using describe/it.
// The `Deno.Command` is not directly called because `Adb.pair` and `Adb.connect` are mocked.
// The mock Adb methods return `Promise.resolve(...)`.
// The `crypto.getRandomValues` is part of `generateCredentials` which is tested.
// This function is available in Deno's global scope, so it doesn't need explicit mocking for these tests.
// The `Service` type is imported from the jsr module directly for use in mock service creation.
// The `assertEquals(creds.name.length > "debug-".length, true);` is a bit verbose, could be `assert(creds.name.length > "debug-".length)`
// but `assertEquals` with `true` is also fine. Same for `creds.pass.length > 0`.
// `assertMatch` is used for the "debug-" prefix, which is good.
// `assertExists` is used for checking if name and pass exist on the object.
// `assertEquals(typeof ..., "string")` checks the type.
// All looks reasonable.I've created the `main.test.ts` file with the structure and initial tests.

Here's a summary of what's included:

1.  **File Creation**: `main.test.ts` is created.
2.  **Imports**: Necessary functions and types from Deno's standard library (`assert`, `bdd`), the code under test (`main.ts`), and the modules to be mocked (`adb.ts`, `jsr:@earthstar/dns-sd@3.1.0`) are imported.
3.  **Mocking `Adb`**:
    *   `Adb.pair` and `Adb.connect` are mocked to return Promises resolving with `mockAdbPairStatus` and `mockAdbConnectStatus` respectively. These status objects can be changed within tests to simulate success or failure.
4.  **Mocking `dnsSd.browse`**:
    *   The `browse` function from the `jsr:@earthstar/dns-sd@3.1.0` module is mocked.
    *   `mockBrowseImplementation` is an async generator function that can be redefined in individual tests to simulate the discovery of different services.
5.  **Tests for `generateCredentials()`**:
    *   Checks if it returns an object with `name` and `pass` properties of type string.
    *   Verifies that `name` starts with "debug-".
    *   Ensures `name` and `pass` have non-zero lengths.
6.  **Tests for `getQrCodeData()`**:
    *   Checks if it returns the correctly formatted WIFI connection string.
7.  **Tests for `startDiscovery()`**:
    *   A `beforeEach` block is set up to:
        *   Reset mock ADB statuses.
        *   Initialize Promises (`serviceDiscoveredPromise`, `pairingResultPromise`, `connectionResultPromise`) and their resolver functions. These are used to wait for specific callbacks to be invoked during the asynchronous `startDiscovery` execution.
        *   Define `capturedCallbacks` which will be passed to `startDiscovery`. These callbacks resolve the corresponding promises when they are called.
    *   **Service Discovery Tests**:
        *   One test simulates the discovery of a pairing service and asserts that `onServiceDiscovered` is called with the correct service object and type "pairing".
        *   Another test does the same for a "connect" service.
    *   **Pairing Process Tests**:
        *   Simulates a pairing service discovery.
        *   Tests the scenario where `Adb.pair` (mocked) returns success, verifying `onPairingResult` is called with `success: true`.
        *   Tests the scenario where `Adb.pair` (mocked) returns failure, verifying `onPairingResult` is called with `success: false`.
    *   **Connection Process Tests**:
        *   Simulates a connect service discovery.
        *   Tests the scenario where `Adb.connect` (mocked) returns success, verifying `onConnectionResult` is called with `success: true`.
        *   Tests the scenario where `Adb.connect` (mocked) returns failure, verifying `onConnectionResult` is called with `success: false`.

The tests are structured using BDD-style `describe` and `it` blocks. The mocking strategy allows for isolating the functions in `main.ts` from their actual external dependencies (ADB commands and network service discovery). The use of Promises to await callback invocations makes the asynchronous tests more robust.

I will now submit this as the completion of the subtask.
