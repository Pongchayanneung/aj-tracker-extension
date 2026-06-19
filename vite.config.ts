import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./src/manifest.json" with { type: "json" };

export default defineConfig({
  plugins: [crx({ manifest })],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: "src/ui/popup.html",
        options: "src/ui/options.html",
        offscreen: "src/offscreen/offscreen.html",
      },
    },
  },
  legacy: {
    skipWebSocketTokenCheck: true,
  },
});
