// Supply captureRun(scratchDirectory) as PATH_CAPTURE when evaluating a browser check.
// With no callback the checks run without writing screenshots.
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";

export function captureRun(parent) {
  const root = realpathSync(parent);
  const rel = relative(realpathSync(tmpdir()), root);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep)) {
    throw new Error("Use a scratch directory within the configured temporary directory");
  }
  const folder = mkdtempSync(join(root, "shots-"));
  return async (page, name, options = {}) => {
    if (!/^[\w.-]+\.png$/.test(name) || "path" in options) throw new Error("Expected a PNG basename");
    const file = join(folder, name);
    writeFileSync(file, await page.screenshot(options), { flag: "wx" });
    return file;
  };
}
