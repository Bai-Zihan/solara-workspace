import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { PUBLIC_ASSETS } from "./desktop/release-policy.mjs";

export default defineConfig(({ command, mode }) => ({
  publicDir: command === "serve" ? "public" : false,
  plugins: [react(), {
    name: "solara-public-assets",
    apply: "build",
    async closeBundle() {
      for (const name of PUBLIC_ASSETS) {
        const destination = path.resolve(mode === "release" ? "work/public-dist" : "dist", name);
        await mkdir(path.dirname(destination), { recursive: true });
        await cp(path.resolve("public", name), destination);
      }
    }
  }],
  build: { outDir: mode === "release" ? "work/public-dist" : "dist" },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:4174"
    }
  }
}));
