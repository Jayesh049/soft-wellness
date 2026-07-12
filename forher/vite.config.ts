import { defineConfig } from "vite";

// Standalone love-site. `base: "./"` keeps asset paths relative so the built
// dist/ works both when deployed to a host root and when served from a subfolder.
export default defineConfig({
  base: "./",
  server: { port: 5180, open: true, host: true },
  build: { outDir: "dist", assetsInlineLimit: 0 },
});
