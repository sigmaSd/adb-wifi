// The whole toolchain, through Vite+ (`vp`):
//   vp build   the window's page (app/ui/index.html and its script) → app/ui/dist/
//   vp pack    Electron's main process, with the server and every dependency bundled in → dist/app/electron.mjs
//              (the package has no node_modules; Electron is the runtime)
//   vp check   format (Oxfmt), lint (Oxlint) and type-check (TypeScript 7) — at commit (.vite-hooks/pre-commit)
//   vp lint    lint and type-check, no formatting: while editing
//   vp test    the tests (Vitest), tests/*.test.ts
// main.ts and adb.ts at the root are the legacy Deno script: left out of all of it, byte for byte.

import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";

const ui = fileURLToPath(new URL("./app/ui/", import.meta.url));

export default defineConfig({
  root: ui,
  base: "/",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "chrome140", // Electron's Chromium, and any recent browser
  },

  fmt: {
    printWidth: 110,
    ignorePatterns: ["app/ui/dist/**", "dist/**", "pnpm-lock.yaml", "*.md", "/main.ts", "/adb.ts"],
  },
  lint: {
    ignorePatterns: ["app/ui/dist/**", "dist/**", "/main.ts", "/adb.ts"],
    options: { typeAware: true, typeCheck: true },
    rules: {
      // deliberate here: the page starts work it doesn't wait for (each catches its own errors)
      "typescript/no-floating-promises": "off",
    },
  },
  staged: { "*": "vp check --fix" },
  test: {
    root: fileURLToPath(new URL(".", import.meta.url)), // not .pathname: "/C:/…" on Windows
    include: ["tests/*.test.ts"],
  },
  pack: {
    entry: { electron: "shell/electron/main.ts" },
    outDir: "dist/app",
    format: "esm",
    platform: "node",
    target: "node24",
    clean: true,
    dts: false,
    deps: { alwaysBundle: [/.*/], neverBundle: ["electron"], onlyBundle: false },
  },
});
