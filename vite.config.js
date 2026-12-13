import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import digitalCatalog from "./shared/digital-catalog.json";

const requestLimitMb = Math.ceil(digitalCatalog.limits.requestBytes / (1024 * 1024));

export default defineConfig(({ mode }) => ({
  plugins: [{
    name: "digital-upload-size-limit",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const uploadPath = /^\/api\/digital\/(?:upload|preview)(?:\?|$)/.test(req.url || "");
        const contentLength = Number(req.headers["content-length"]);
        if (req.method === "POST" && uploadPath && Number.isFinite(contentLength) && contentLength > digitalCatalog.limits.uploadBytes) {
          res.statusCode = 413;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "too_large" }));
          return;
        }
        next();
      });
    },
  }, react(), tailwindcss()],
  esbuild:
    mode === "production"
      ? { pure: ["console.log", "console.debug", "console.info"] }
      : {},
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
    hmr: {
      port: 3000,
    },
    proxy: {
      "/api": { target: "http://localhost:8787", changeOrigin: true, limit: `${requestLimitMb}mb`, proxyTimeout: 120000, timeout: 120000 },
      "/previews": { target: "http://localhost:8787", changeOrigin: true, proxyTimeout: 120000, timeout: 120000 },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          charts: ["recharts"],
          icons: ["lucide-react"],
          state: ["zustand"],
        },
      },
    },
  },
}));
