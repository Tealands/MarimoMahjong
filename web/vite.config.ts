import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      allow: [".", "../assets/images", "../assets/sounds/se", "../assets/sounds/bgm"],
    },
    proxy: {
      "/lobby/ws": { target: "ws://127.0.0.1:8787", ws: true },
    },
  },
  test: {
    environment: "node",
  },
});
