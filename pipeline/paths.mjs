// Is a path inside a folder? One check for every script that refuses to write into the repository or the data.
// Paths are compared as they really are on disk: the nearest existing parent is resolved with realpath, so a junction
// or a link that leads into the folder counts as inside (for example a workspaces folder on C: that points to D:).
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** The real path of `p`, also when it does not exist yet: its nearest existing parent resolved, plus the rest. */
export function realPath(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const up = dirname(cur);
    if (up === cur) break;
    rest.unshift(basename(cur));
    cur = up;
  }
  let real = cur;
  try {
    real = realpathSync.native(cur);
  } catch {
    /* keep the resolved path */
  }
  return rest.length ? join(real, ...rest) : real;
}

const norm = (p) => (process.platform === "win32" ? realPath(p).toLowerCase() : realPath(p));

/** True when `child` is `parent` or anywhere below it. A folder whose name starts with ".." is below, not above. */
export function isInside(child, parent) {
  const rel = relative(norm(parent), norm(child));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}
