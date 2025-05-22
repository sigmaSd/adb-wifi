import * as slint from "slint-ui";
import { qrPng } from "qrpng";
import { decode } from "png_decoder";
import {
  generateCredentials,
  startDiscovery,
  DiscoveryCallbacks,
  // getQrCodeData, // Not directly used if qrpng generates the WIFI string
} from "./main.ts"; // Assuming main.ts exports these
import { Service } from "jsr:@earthstar/dns-sd@3.1.0"; // Import Service type

// Load the .slint UI file
let MainWindow: slint.ComponentConstructor<MainWindowUI>;
try {
  MainWindow = slint.loadFile("gui.slint")!;
  if (!MainWindow) {
    throw new Error("Failed to load gui.slint");
  }
} catch (e) {
  console.error("Error loading Slint UI:", e);
  Deno.exit(1);
}

interface MainWindowUI extends slint.Window {
  qr_code_image: slint.Image;
  device_name_text: string;
  password_text: string;
  discovered_devices_model: slint.VecModel<DiscoveredDeviceUI>;
  status_message_text: string;
}

interface DiscoveredDeviceUI extends slint.Struct {
  name: string;
  address: string; // host:port
  status: string; // e.g., Idle, Pairing, Connecting, Paired, Connected, Failed
  type: "pairing" | "connect";
}

async function main() {
  const window = new MainWindow();

  try {
    // 1. Generate Credentials
    const { name, pass } = generateCredentials();
    window.device_name_text = name;
    window.password_text = pass;
    window.status_message_text = "Credentials generated.";

    // 2. Generate and Display QR Code
    const qrDataContent = `WIFI:T:ADB;S:${name};P:${pass};;`;
    const pngData = qrPng(qrDataContent, {
      level: "M", // Error correction level
      size: 6, // Module size in pixels (adjust for desired QR code size)
    });

    const decodedPng = await decode(pngData);
    if (!decodedPng) {
      throw new Error("Failed to decode QR code PNG");
    }

    const slintImageData = slint.ImageData.fromRGBA8(
      new Uint8Array(decodedPng.data),
      decodedPng.width,
      decodedPng.height,
    );
    window.qr_code_image = slintImageData;
    window.status_message_text = "QR code generated and displayed.";

    // 3. Initialize discovered_devices_model
    const discoveredDevices: DiscoveredDeviceUI[] = [];
    window.discovered_devices_model = new slint.VecModel(discoveredDevices);

    // 4. Implement DiscoveryCallbacks
    const discoveryCallbacks: DiscoveryCallbacks = {
      onDiscoveryStarted: () => {
        window.status_message_text = "Starting service discovery...";
      },
      onServiceDiscovered: (service: Service, type: "pairing" | "connect") => {
        const deviceId = `${service.host}:${service.port}`;
        const existingDevice = window.discovered_devices_model.find(
          (d) => d.address === deviceId && d.type === type,
        );
        if (!existingDevice) {
          window.discovered_devices_model.push({
            name: service.name,
            address: deviceId,
            status: "Discovered",
            type: type,
          });
          window.status_message_text =
            `Discovered ${type} service: ${service.name} at ${deviceId}`;
        }
      },
      onPairingAttempt: (service: Service) => {
        const deviceId = `${service.host}:${service.port}`;
        const deviceIndex = window.discovered_devices_model.findIndex(
          (d) => d.address === deviceId && d.type === "pairing",
        );
        if (deviceIndex !== -1) {
          const currentDevice = window.discovered_devices_model.row_data(deviceIndex)!;
          currentDevice.status = "Pairing...";
          window.discovered_devices_model.set_row_data(deviceIndex, currentDevice);
          window.status_message_text = `Attempting to pair with ${service.name}...`;
        }
      },
      onPairingResult: (service: Service, success: boolean) => {
        const deviceId = `${service.host}:${service.port}`;
        const deviceIndex = window.discovered_devices_model.findIndex(
          (d) => d.address === deviceId && d.type === "pairing",
        );
        if (deviceIndex !== -1) {
          const currentDevice = window.discovered_devices_model.row_data(deviceIndex)!;
          currentDevice.status = success ? "Paired" : "Pairing Failed";
          window.discovered_devices_model.set_row_data(deviceIndex, currentDevice);
          window.status_message_text =
            `Pairing with ${service.name} ${success ? "succeeded" : "failed"}.`;
        }
      },
      onConnectionAttempt: (service: Service) => {
        const deviceId = `${service.host}:${service.port}`;
        const deviceIndex = window.discovered_devices_model.findIndex(
          (d) => d.address === deviceId && d.type === "connect",
        );
        if (deviceIndex !== -1) {
          const currentDevice = window.discovered_devices_model.row_data(deviceIndex)!;
          currentDevice.status = "Connecting...";
          window.discovered_devices_model.set_row_data(deviceIndex, currentDevice);
          window.status_message_text =
            `Attempting to connect to ${service.name}...`;
        }
      },
      onConnectionResult: (service: Service, success: boolean) => {
        const deviceId = `${service.host}:${service.port}`;
        const deviceIndex = window.discovered_devices_model.findIndex(
          (d) => d.address === deviceId && d.type === "connect",
        );
        if (deviceIndex !== -1) {
          const currentDevice = window.discovered_devices_model.row_data(deviceIndex)!;
          currentDevice.status = success ? "Connected" : "Connection Failed";
          window.discovered_devices_model.set_row_data(deviceIndex, currentDevice);
          window.status_message_text =
            `Connection to ${service.name} ${success ? "succeeded" : "failed"}.`;
        }
      },
      onDiscoveryFinished: () => {
        window.status_message_text = "Service discovery finished.";
      },
    };

    // 5. Start Discovery
    startDiscovery({ pass }, discoveryCallbacks);

    // 6. Run UI
    await window.run();
  } catch (err) {
    console.error("Error in GUI main function:", err);
    window.status_message_text = `Error: ${err.message}`;
    // Keep the window running if it's already initialized,
    // otherwise, this error won't be visible if it happens before run().
    // If window is not valid, Deno.exit(1) might be preferable earlier.
    if (window && typeof window.run === "function" && !window.running) {
        await window.run(); // Allow user to see the error in the UI
    } else if (!window || !window.running) {
        Deno.exit(1);
    }
  }
}

main().catch((e) => {
  console.error("Unhandled error in main:", e);
  Deno.exit(1);
});
