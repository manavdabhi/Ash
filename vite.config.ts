import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Tauri expects a fixed dev port and doesn't want Vite clearing the terminal.
// Two pages: the always-on-top overlay (index.html) and the settings window.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  resolve: { alias: { "@": resolve(__dirname, "src") } },
  server: { port: 1420, strictPort: true, host: "127.0.0.1" },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "es2022",
    minify: "esbuild",
    sourcemap: false,
    cssCodeSplit: true,
    rollupOptions: {
      input: {
        overlay: resolve(__dirname, "index.html"),
        settings: resolve(__dirname, "settings.html"),
      },
    },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
