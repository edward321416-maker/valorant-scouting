// Only the public chooser owns old root bookmarks. Explicit pages keep their own routers.
export function legacyDestination(url: URL): string | null {
  if (!/\/(?:index\.html)?$/.test(url.pathname) || /^#(?:p|s)=/.test(url.hash)) return null;
  const has = (...keys: string[]) => keys.some((key) => url.searchParams.has(key));
  const board = /^#(?:league|team)=/.test(url.hash);
  const prep = !has("team", "teams", "scrims") && (has("example", "side", "win") ||
    (!has("match") && has("map", "habit", "player", "view")));
  if (!board && !prep) return null;
  // Resolve a constant sibling against the actual document, even under a nested base.
  const target = new URL(board ? "teams.html" : "prep.html", url);
  target.search = url.search;
  target.hash = url.hash;
  return target.href;
}
