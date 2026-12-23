// Dev-only config for the match-prep screen drafts (prep.html).
// The as-of snapshot lives OUTSIDE the repo. It is served from PREP_DATA_DIR at /prep-data/<file>.json
// and never copied into the repo or web/public/data. Only six known file names are served (match_scenes.json and match_starts.json are optional).
//
//   PREP_DATA_DIR=D:/Temp/c9-asof-run/2843069 npx vite --config vite.prep.config.ts
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const FILES = new Set(["match_prep.json", "reminder_candidates.json", "match_outcome.json", "reminder_outcome.json", "match_scenes.json", "match_starts.json"]);

function prepData(): Plugin {
  return {
    name: "prep-data-from-env",
    apply: "serve",
    configureServer(server) {
      const dir = process.env.PREP_DATA_DIR;
      if (!dir) server.config.logger.warn("PREP_DATA_DIR is not set: /prep-data/* will answer 404.");
      server.middlewares.use("/prep-data", async (req, res) => {
        const name = (req.url ?? "").replace(/^\//, "").split("?")[0];
        if (!dir || !FILES.has(name)) {
          res.statusCode = 404;
          res.end("not found");
          return;
        }
        try {
          const body = await readFile(join(dir, name));
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(body);
        } catch {
          res.statusCode = 404;
          res.end("not found");
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), prepData()],
  server: { port: 5174, strictPort: true },
});
