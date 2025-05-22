import {
  browse,
  MulticastInterface,
  Service,
} from "jsr:@earthstar/dns-sd@3.1.0";
import { DriverDeno } from "jsr:@earthstar/dns-sd@3.1.0/deno";
import qrcode from "npm:qrcode-terminal@0.12.0";
import { Adb } from "./adb.ts";

// Function to generate a random string
function generateRandomString(length: number) {
  const randomBytes = crypto.getRandomValues(new Uint8Array(length)); // Use the global crypto object
  return Array.from(randomBytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function generateCredentials() {
  // Generate a random name (e.g., 8 hex characters)
  const name = `debug-${generateRandomString(4)}`;

  // Generate a strong, random password (e.g., 16 hex characters - 128 bits of entropy)
  const pass = generateRandomString(8);
  return { name, pass };
}

export function getQrCodeData({ name, pass }: { name: string; pass: string }): string {
  return `WIFI:T:ADB;S:${name};P:${pass};;`;
}

export interface DiscoveryCallbacks {
  onServiceDiscovered?: (service: Service, type: "pairing" | "connect") => void;
  onPairingAttempt?: (service: Service) => void;
  onPairingResult?: (service: Service, success: boolean) => void;
  onConnectionAttempt?: (service: Service) => void;
  onConnectionResult?: (service: Service, success: boolean) => void;
  onDiscoveryFinished?: () => void;
  onDiscoveryStarted?: () => void;
}

export async function startDiscovery(
  { pass }: { pass: string },
  callbacks: DiscoveryCallbacks = {},
) {
  callbacks.onDiscoveryStarted?.();

  const pairingBrowser = browse({
    multicastInterface: new MulticastInterface(new DriverDeno("IPv4")),
    service: {
      protocol: "tcp",
      type: "adb-tls-pairing",
    },
  });

  const connectBrowser = browse({
    multicastInterface: new MulticastInterface(new DriverDeno("IPv4")),
    service: {
      protocol: "tcp",
      type: "adb-tls-connect",
    },
  });

  const handlePairingService = async (service: Service) => {
    if (service.isActive) {
      callbacks.onServiceDiscovered?.(service, "pairing");
      callbacks.onPairingAttempt?.(service);
      const status = await Adb.pair({
        host: service.host,
        port: service.port,
        pass,
      });
      callbacks.onPairingResult?.(service, status.success);
    }
  };
  const handleConnectService = async (service: Service) => {
    if (service.isActive) {
      callbacks.onServiceDiscovered?.(service, "connect");
      callbacks.onConnectionAttempt?.(service);
      const status = await Adb.connect({
        host: service.host,
        port: service.port,
      });
      callbacks.onConnectionResult?.(service, status.success);
    }
  };

  // Use Promise.all to handle both streams concurrently
  await Promise.all([
    (async () => {
      for await (const service of pairingBrowser) {
        await handlePairingService(service);
      }
    })(),
    (async () => {
      for await (const service of connectBrowser) {
        await handleConnectService(service);
      }
    })(),
  ]);
  callbacks.onDiscoveryFinished?.();
import { parse } from "https://deno.land/std/flags/mod.ts";

}

if (import.meta.main) {
  const flags = parse(Deno.args, { boolean: ["gui"] });

  if (flags.gui) {
    console.log("Launching GUI mode...");
    try {
      const { main: runGui } = await import("./gui.ts");
      await runGui();
    } catch (error) {
      console.error("Failed to launch GUI:", error);
      // Potentially exit or provide further instructions
      Deno.exit(1);
    }
  } else {
    // Existing CLI logic
    console.log("Launching CLI mode...");
    const { name, pass } = generateCredentials();

    console.log(`Generated Name: ${name}`);
    console.log(`Generated Pass: ${pass}`); // Display the password for manual entry if needed

    const qrData = getQrCodeData({ name, pass });
    qrcode.generate(qrData);

    startDiscovery({ pass }, {
      onDiscoveryStarted: () => {
        console.log("Starting concurrent discovery...");
      },
      onServiceDiscovered: (service, type) => {
        console.log(
          `📡 ${service.name} - ${service.host}:${service.port} (${
            type === "pairing" ? "Pairing" : "Connect"
          })`,
        );
      },
      onPairingAttempt: (service) => {
        console.log(`Pairing with ${service.host}:${service.port}`);
      },
      onPairingResult: (_service, success) => { // service parameter is not used in the new log
        if (success) {
          console.log("Pairing successful.");
        } else {
          console.log("Pairing failed.");
        }
      },
      onConnectionAttempt: (service) => {
        console.log(`Connecting to ${service.host}:${service.port}`);
      },
      onConnectionResult: (_service, success) => { // service parameter is not used in the new log
        if (success) {
          console.log("Connection successful!");
        } else {
          console.log("Connection failed.");
        }
      },
      onDiscoveryFinished: () => {
        console.log("Discovery finished.");
      },
    });
  }
}
