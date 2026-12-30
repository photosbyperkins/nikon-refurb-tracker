/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const staticDir = fileURLToPath(new URL("../src/nikon_tracker/web/static", import.meta.url));

export default defineConfig({
  // FastAPI serves the build from /static, and index.html from /.
  base: "/static/",
  plugins: [react()],
  build: {
    outDir: staticDir,
    emptyOutDir: true,
    // Fixed names keep the committed build's diffs readable. The server sends no-cache, so
    // browsers still pick up a new build.
    rollupOptions: {
      output: {
        entryFileNames: "assets/app.js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".css"))
            ? "assets/app.css"
            : "assets/[name][extname]",
      },
    },
    assetsInlineLimit: 0,
  },
  server: {
    proxy: { "/api": "http://127.0.0.1:8470" },
  },
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"],
    restoreMocks: true,
    env: { TZ: "UTC" },
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/api/generated/**", "src/main.tsx"],
      reporter: ["text-summary", "text"],
    },
  },
});
