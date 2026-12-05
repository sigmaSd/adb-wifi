// Where adb-wifi's own files are, the same from the checkout (`node app/main.ts`, the tests) and from the
// installed app (Electron, its code packed into dist/app/ inside app.asar): the nearest folder up from this
// code with a package.json. The page is built into app/ui/dist/ there (`vp build`).

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** adb-wifi's folder: the checkout, or app.asar. */
export const APP_DIR = (() => {
  let folder = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(folder, "package.json"))) {
    const up = dirname(folder);
    if (up === folder) throw new Error("adb-wifi's package.json not found");
    folder = up;
  }
  return folder;
})();

/** The built page (`vp build`). */
export const UI_DIR = join(APP_DIR, "app", "ui", "dist");
