import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// The bar is on every coach screen, so its styles reach all the other components. It was first called "bar", which is
// also the map pool chart's bar in Overview.tsx: the chart took the header's height and vanished in print.
test("the top bar's class names are its own", () => {
  const src = new URL("../src/", import.meta.url);
  const classesOf = (file: string) =>
    new Set(
      [...readFileSync(new URL(file, src), "utf8").matchAll(/className=(\{[^}]*\}|"[^"]*")/g)]
        .flatMap((m) => [...m[1].matchAll(/["'`]([^"'`]*)["'`]/g)])
        .flatMap((q) => q[1].split(/\s+/).filter(Boolean)),
    );
  const own = classesOf("components/TopBar.tsx");
  assert.ok(own.size >= 5, [...own].join(" "));
  const others = readdirSync(src, { recursive: true }).map((f) => String(f).replace(/\\/g, "/")).filter((f) => f.endsWith(".tsx") && f !== "components/TopBar.tsx");
  assert.ok(others.includes("components/MapSections.tsx"));
  for (const f of others) for (const c of classesOf(f)) assert.ok(!own.has(c), `${f} also uses the top bar's class "${c}"`);
});
