import { existsSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
const licensed = fileURLToPath(
  new URL("./src/nexa-local/index.tsx", import.meta.url),
);
const useNexa =
  process.env.SF_STANDARD_UI !== "1" &&
  existsSync(licensed) &&
  existsSync(new URL("./src/nexa-local/blocks.tsx", import.meta.url));
export default defineConfig({
  base: "/workspace/",
  envDir: false,
  publicDir: false,
  server: {
    fs: {
      allow: [
        "./src",
        "./node_modules",
        "./index.html",
        "./preview.html",
        "../src/workspaceRegister.js",
        "../src/projectSession.js",
        "../src/projectInbox.js",
        "../src/attioComparison.js",
      ].map((file) => fileURLToPath(new URL(file, import.meta.url))),
    },
  },
  plugins: [react(), tailwind()],
  resolve: {
    alias: {
      "sitefinder-theme.css": fileURLToPath(
        new URL(useNexa ? "./src/licensed.css" : "./src/index.css", import.meta.url),
      ),
      "sitefinder-ui": useNexa
        ? licensed
        : fileURLToPath(new URL("./src/standard-ui.tsx", import.meta.url)),
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
