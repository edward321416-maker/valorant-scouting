// Standalone public production build: aliases recordAdapter to publicRecordAdapter (strict summary-only, rate + games per map),
// disables source maps, and never bundles detail record loaders or match prep data.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const here = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  publicDir: false, // The staging command admits only approved board and model assets.
  define: { "import.meta.env.PUBLIC_CHOOSER": "true" },
  plugins: [react(), {
    name: "public-chooser",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const board = bundle["index.html"], chooser = bundle["path.html"];
        if (board?.type !== "asset" || chooser?.type !== "asset" || bundle["teams.html"]) {
          this.error("Expected the board and chooser HTML entries");
        }
        this.emitFile({ type: "asset", fileName: "teams.html", source: board.source });
        board.source = chooser.source;
      },
    },
  }],
  resolve: {
    alias: [
      { find: /^\.\/recordAdapter(?:\.ts)?$/, replacement: here("./src/path/publicRecordAdapter.ts") },
    ],
  },
  build: {
    outDir: process.env.PUBLIC_OUT || "dist-public",
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: {
      input: { main: here("./index.html"), prep: here("./prep.html"), path: here("./path.html") },
    },
  },
});
