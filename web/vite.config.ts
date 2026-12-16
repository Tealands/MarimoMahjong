import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readFile } from "node:fs";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "debug-page",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split("?")[0] !== "/debug.html") return next();
          readFile(fileURLToPath(new URL("../debug.html", import.meta.url)), (error, content) => {
            if (error) return next(error);
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end(content);
          });
        });
      },
    },
  ],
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
