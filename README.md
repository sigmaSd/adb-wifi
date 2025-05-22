# ADB WiFi Connect Tool

This tool simplifies the process of connecting to Android devices over WiFi using ADB (Android Debug Bridge), supporting both a command-line interface (CLI) and a graphical user interface (GUI).

## Features

- **Multiple Interfaces**: Choose between a traditional Command-Line Interface (CLI) or an intuitive Graphical User Interface (GUI) built with Slint.
- **Automatic Discovery**: Automatically discovers Android devices on your local network advertising ADB over WiFi (mDNS).
- **QR Code Pairing**: Generates a QR code for easy and secure pairing with your Android device.
- **Status Updates**: Provides real-time status updates for device discovery, pairing, and connection processes.
- **Credential Generation**: Automatically generates a secure name and password for the ADB pairing process.

## Prerequisites

- **Deno Runtime**: Ensure Deno is installed. (https://deno.land/)
- **Android Debug Bridge (ADB)**: ADB must be installed on your system and accessible in your PATH. This tool orchestrates ADB commands but does not install ADB itself.
- **Android Device Setup**:
    - Developer Options enabled on your Android device.
    - Wireless Debugging enabled within Developer Options.

## Usage

You can run the tool in either CLI or GUI mode.

### GUI Mode

The GUI provides a visual way to see the QR code, generated credentials, discovered devices, and their status.

**Command:**
```bash
deno run --allow-net --allow-run --allow-read --allow-env --unstable main.ts --gui
```

**Operation:**
1.  Launch the application using the command above.
2.  The GUI window will display:
    *   A QR code to scan.
    *   The generated device name and password.
    *   A list of discovered devices and their current status (e.g., "Discovered", "Pairing", "Connected").
    *   Overall status messages.
3.  On your Android device:
    *   Go to Settings → Developer options → Wireless debugging.
    *   Tap "Pair device with QR code."
    *   Scan the QR code displayed in the GUI.
4.  The application will automatically attempt to pair and connect to your device.

### CLI Mode

The CLI offers a terminal-based experience.

**Command:**
```bash
deno run --allow-net --allow-run --allow-read main.ts
```

**Operation:**
1.  Run the script using the command above.
2.  The script will:
    *   Generate and display a random name and password for the connection.
    *   Display a QR code in the terminal.
    *   Log discovered devices, pairing attempts, and connection statuses.
3.  On your Android device:
    *   Go to Settings → Developer options → Wireless debugging.
    *   Tap "Pair device with QR code."
    *   Scan the QR code displayed in your terminal.
4.  The script will automatically detect your device and attempt to pair and connect to it.

**Note on Discovery:** Discovering devices via mDNS can sometimes take a few moments. If your device isn't found immediately, ensure it's on the same network and Wireless Debugging is active. After successful pairing, if connection issues arise, toggling Wireless Debugging off and on on the phone can sometimes help the device re-advertise its connection service.

## Permissions

The tool requires the following Deno permissions:

-   `--allow-net`: For network discovery (mDNS) and establishing ADB connections over the network.
-   `--allow-run`: To execute `adb` commands locally for pairing and connecting.
-   `--allow-read`:
    -   For CLI mode: Potentially if any local configuration files were to be read in the future (not currently used for basic operation but good practice for general file system access if the script evolves).
    -   For GUI mode: To read the `gui.slint` UI definition file.
-   `--allow-env`: (Primarily for GUI mode) Slint UI may require access to environment variables for theming, font discovery, or other system interactions.
-   `--unstable`: (Primarily for GUI mode) Slint integration with Deno might use unstable Deno APIs. Also, mDNS discovery has historically used unstable APIs.

## Testing

The core logic of this application (credential generation, QR code data generation, service discovery handling) is covered by unit tests located in `main.test.ts`. This helps ensure the reliability and correctness of the underlying functionality.

To run the tests:
```bash
deno test --allow-read --allow-net main.test.ts
```
*(Adjust permissions if tests evolve to require more, e.g., `--allow-env`)*

## License

This project is released under the MIT License. See the `LICENSE` file for details (though a separate LICENSE file was not explicitly created in this project, MIT is the stated license).
