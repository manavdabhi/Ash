import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, createReadStream, existsSync } from "node:fs";
import { join, normalize, resolve } from "node:path";

const root = import.meta.dirname;

/** What PDFs may need besides letters of their own: standard fonts, Asian
 * letters, and the decoders of a few kinds of pictures. Loaded when needed. */
function pdfParts(): Plugin {
  const from = resolve(root, "node_modules/pdfjs-dist");
  const parts = ["cmaps", "standard_fonts", "wasm", "iccs"];
  let out = "dist";
  return {
    name: "pdf-parts",
    configResolved: (c) => void (out = resolve(root, c.build.outDir)),
    configureServer(server) {
      server.middlewares.use("/pdfjs", (req, res, next) => {
        const path = normalize(join(from, decodeURIComponent((req.url ?? "").split("?")[0])));
        if (!parts.some((p) => path.startsWith(join(from, p))) || !existsSync(path)) return next();
        if (path.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
        createReadStream(path).pipe(res);
      });
    },
    closeBundle() {
      for (const p of parts) cpSync(join(from, p), join(out, "pdfjs", p), { recursive: true });
    },
  };
}

// Tauri expects a fixed dev port and doesn't want Vite clearing the terminal.
// Three pages: the always-on-top overlay (index.html), the settings window and
// the wall of the Video card.
export default defineConfig({
  plugins: [react(), pdfParts()],
  clearScreen: false,
  resolve: { alias: { "@": resolve(root, "src") } },
  server: { port: 1420, strictPort: true, host: "127.0.0.1" },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "es2022",
    sourcemap: false,
    cssCodeSplit: true,
    rollupOptions: {
      input: {
        overlay: resolve(root, "index.html"),
        settings: resolve(root, "settings.html"),
        video: resolve(root, "video.html"),
      },
    },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
