// One app, three pages: the team app (index.html), match prep (prep.html) and path screens (path.html). `npm run build` builds all three.
//
// Match prep reads as-of snapshots of matches. They are GRID data and live OUTSIDE the repo: PREP_DATA_DIR is the
// folder of all matches (written by pipeline/build_opponents.mjs), and the dev server serves only these paths of it:
//   /prep-data/matches.json                 the list of matches
//   /prep-data/<series>/<one of PREP_FILES> one match
//   /prep-data/paths/<team id>.json         one team's season path
//   /prep-data/art/<map>.webp               map pictures (optional, pipeline/build_map_art.py; Riot's art, never in git)
// Everything else answers 404. Nothing of it is copied into the repo, web/public or dist (the plugin runs only in
// `vite` dev, not in `vite build`). Without PREP_DATA_DIR the team app works as before: no match prep link.
//
//   PREP_DATA_DIR=D:/path/to/matches npm run dev
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The only files of a match that /prep-data serves (match_scenes, match_starts, match_path, example_lines and match_record are optional). */
export const PREP_FILES = new Set([
  "match_prep.json",
  "reminder_candidates.json",
  "match_outcome.json",
  "reminder_outcome.json",
  "match_scenes.json",
  "match_starts.json",
  "match_path.json",
  "example_lines.json",
  "match_record.json",
]);

/**
 * The file under PREP_DATA_DIR that a /prep-data request may read, as path parts, or null (404). The request path is
 * never decoded, so "%2e%2e", a backslash or any other character outside these patterns is simply not found.
 */
export function prepDataFile(url: string): { parts: string[]; type: string } | null {
  const path = url.replace(/^\//, "").split(/[?#]/)[0];
  if (path === "matches.json") return { parts: [path], type: "application/json" };
  const match = /^(\d{1,12})\/([a-z_]+\.json)$/.exec(path);
  if (match && PREP_FILES.has(match[2])) return { parts: [match[1], match[2]], type: "application/json" };
  const teamPath = /^paths\/(\d{1,12})\.json$/.exec(path);
  if (teamPath) return { parts: ["paths", `${teamPath[1]}.json`], type: "application/json" };
  const art = /^art\/([a-z][a-z0-9-]{0,30})\.webp$/.exec(path);
  if (art) return { parts: ["art", `${art[1]}.webp`], type: "image/webp" };
  return null;
}

function prepData(): Plugin {
  return {
    name: "prep-data-from-env",
    apply: "serve",
    configureServer(server) {
      const dir = loadEnv(server.config.mode, server.config.envDir || server.config.root, "PREP_DATA_DIR").PREP_DATA_DIR;
      if (!dir) server.config.logger.info("PREP_DATA_DIR is not set: match prep has no data, and the team app shows no link to it.");
      else if (existsSync(join(dir, "match_prep.json")) && !existsSync(join(dir, "matches.json")))
        server.config.logger.warn(
          `PREP_DATA_DIR (${dir}) is one match's folder. Point it at the folder of all matches, the one with matches.json and a folder per match (pipeline/build_opponents.mjs --out).`,
        );
      server.middlewares.use(`${server.config.base.replace(/\/$/, "")}/prep-data`, async (req, res) => {
        const file = prepDataFile((req as { url?: string }).url ?? "");
        if (!dir || !file) {
          res.statusCode = 404;
          res.end("not found");
          return;
        }
        try {
          const body = await readFile(join(dir, ...file.parts));
          res.setHeader("Content-Type", file.type);
          res.setHeader("Cache-Control", file.type === "image/webp" ? "max-age=3600" : "no-store");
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
      input: { main: page("./index.html"), prep: page("./prep.html"), path: page("./path.html") },
    },
  },
});
