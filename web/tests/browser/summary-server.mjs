// A tiny local static server for the summary-path browser check: the TEST build folder at / and a SYNTHETIC data folder at
// /data/. It records every request (GET /__log, POST /__reset) so the check can see what the page really asked for.
//   node web/tests/browser/summary-server.mjs <build folder> <synthetic data folder> [port]
// Loopback only, read only, never serves anything outside the two folders.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, normalize, resolve, sep } from "node:path";

const [dist, data, port = "5290"] = process.argv.slice(2);
if (!dist || !data) {
  console.error("Usage: node summary-server.mjs <build folder> <synthetic data folder> [port]");
  process.exit(1);
}
const roots = { "/data/": resolve(data), "/": resolve(dist) };
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };
let log = [];

createServer(async (req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  if (u.pathname === "/__log") return res.end(JSON.stringify(log));
  if (u.pathname === "/__reset") { log = []; return res.end("ok"); }
  log.push(`${req.method} ${req.url}`); // the whole address, query included: a leak in a query string must show
  const base = u.pathname.startsWith("/data/") ? "/data/" : "/";
  const rel = decodeURIComponent(u.pathname.slice(base.length)) || "index.html";
  const file = normalize(join(roots[base], rel));
  if (!file.startsWith(roots[base] + sep)) { res.statusCode = 403; return res.end("no"); }
  try {
    const body = await readFile(file);
    res.setHeader("content-type", types[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream");
    res.setHeader("cache-control", "no-store");
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end("not found");
  }
}).listen(Number(port), "127.0.0.1", () => console.log(`summary server on 127.0.0.1:${port}`));
