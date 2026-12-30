import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `npm run dev` shows the pages with instant refresh and passes everything else to Api.js
const server = process.env.API || "http://localhost:3000";
const page = (req) => (req.method === "GET" && req.headers.accept?.includes("text/html") ? "/index.html" : undefined);
const passed = ["/api", "/auth", "/login", "/logout", "/verify-token", "/send-otp", "/verify-otp", "/forgot-password", "/reset-password",
  "/save-code", "/saved-codes", "/get-code", "/delete-code", "/rename-code", "/share-code", "/shared-data", "/lint", "/admin-login"];

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    fs: { allow: [".."] },
    proxy: {
      ...Object.fromEntries(passed.map((path) => [path, { target: server, bypass: path === "/auth" ? undefined : page }])),
      "/frontend/": server,
      "/studio-frame": server,
      "/app/": { target: server, ws: true },
      "/terminal": { target: server, ws: true },
    },
  },
  build: {
    outDir: "dist",
    target: "es2022",
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined), // the server allows no fonts inside the CSS
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return "react";
          if (/node_modules[\\/](gsap|@gsap|lenis)[\\/]/.test(id)) return "motion";
          if (/node_modules[\\/](@codemirror|@lezer|@marijn|crelt|style-mod|w3c-keyname)[\\/]/.test(id)) return "codemirror";
          return undefined;
        },
      },
    },
  },
});
