// A TEST-ONLY build of the summary-only path preview (tests/browser/summary-preview). It is not the site's build: it has its own
// two inputs (the preview and a negative control that asks for the detailed record) and writes OUTSIDE the repository
// (SUMMARY_OUT). The production vite.config.ts is not read or changed.
//   SUMMARY_OUT="<new absolute temporary directory>" npx vite build -c vite.summary.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { isAbsolute } from "node:path";

const out = process.env.SUMMARY_OUT;
if (!out || !isAbsolute(out)) throw new Error("Set SUMMARY_OUT to an absolute folder outside the repository.");
const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  root: page("./tests/browser/summary-preview"),
  base: "./",
  plugins: [react()],
  build: {
    outDir: out,
    emptyOutDir: true,
    rolldownOptions: { input: { preview: page("./tests/browser/summary-preview/index.html"), control: page("./tests/browser/summary-preview/control.html") } },
  },
});
