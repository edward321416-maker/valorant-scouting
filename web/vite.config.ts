// One app, two pages: the team app (index.html) and match prep (prep.html). `npm run build` builds both.
//
// Match prep reads an as-of snapshot of one match. It is GRID data and lives OUTSIDE the repo: the dev server
// serves it from PREP_DATA_DIR at /prep-data/<file>.json, and only the six file names below. It is never copied
// into the repo, web/public or dist (the plugin runs only in `vite` dev, not in `vite build`).
// Without PREP_DATA_DIR the team app works as before: /prep-data/* answers 404, so it shows no match prep link.
//
//   PREP_DATA_DIR=D:/path/to/2843069 npm run dev
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The only files /prep-data serves (match_scenes.json and match_starts.json are optional). */
export const PREP_FILES = new Set([
  "match_prep.json",
  "reminder_candidates.json",
  "match_outcome.json",
  "reminder_outcome.json",
  "match_scenes.json",
  "match_starts.json",
]);

function prepData(): Plugin {
  return {
    name: "prep-data-from-env",
    apply: "serve",
    configureServer(server) {
      const dir = loadEnv(server.config.mode, server.config.envDir || server.config.root, "PREP_DATA_DIR").PREP_DATA_DIR;
      if (!dir) server.config.logger.info("PREP_DATA_DIR is not set: match prep has no data, and the team app shows no link to it.");
      server.middlewares.use(`${server.config.base.replace(/\/$/, "")}/prep-data`, async (req, res) => {
        const name = ((req as { url?: string }).url ?? "").replace(/^\//, "").split("?")[0];
        if (!dir || !PREP_FILES.has(name)) {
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

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  plugins: [react(), prepData()],
  build: {
    rolldownOptions: {
      input: { main: page("./index.html"), prep: page("./prep.html") },
    },
  },
});
