// The match sheet's styles must not touch the other screens: a class it defines (in the "match sheet" part of
// prep.css) may be used only by MatchSheet.tsx. (A shared ".num" once broke the After the match table.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const SRC = new URL("../src/", import.meta.url);
const css = readFileSync(new URL("prep/prep.css", SRC), "utf8");
const start = css.indexOf("/* ---------- match sheet");
// The part ends where the next part of prep.css begins (the narrow screens part comes after it).
const nextPart = css.indexOf("/* ---------- ", start + 1);
const end = nextPart < 0 ? css.length : nextPart;
// The page frame, which printing hides around the paper on purpose.
const SHARED = new Set(["prep"]);

test("the match sheet's classes are used by no other screen", () => {
  assert.ok(start > 0, "the match sheet part of prep.css is marked");
  const own = new Set([...css.slice(start, end).matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]).filter((c) => !/^\d/.test(c) && !SHARED.has(c)));
  // path.html is a page of its own and loads only path.css.
  const files = readdirSync(SRC, { recursive: true })
    .map(String)
    .filter((f: string) => f.endsWith(".tsx") && !f.endsWith("MatchSheet.tsx") && !/^path[\\/]/.test(f));
  const clashes: string[] = [];
  for (const f of files) {
    const code = readFileSync(new URL(f.replaceAll("\\", "/"), SRC), "utf8");
    const used = new Set([...code.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)].flatMap((m) => (m[1] ?? m[2]).split(/\s+/)));
    for (const c of own) if (used.has(c) || [...used].some((u) => u.startsWith(`${c}--`) || u === `${c}--\${side}`)) clashes.push(`${c} in ${f}`);
  }
  const before = new Set([...css.slice(0, start).matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]));
  for (const c of own) if (before.has(c)) clashes.push(`${c} also styled above in prep.css`);
  assert.deepEqual(clashes, []);
});

test("path.html imports only ./path.css (in main.tsx), never prep.css or styles.css", () => {
  const pathDir = new URL("path/", SRC);
  const pathFiles = readdirSync(pathDir, { recursive: true })
    .map((f) => String(f).replaceAll("\\", "/"))
    .filter((f) => /\.(ts|tsx)$/.test(f));
  const cssImports: string[] = [];
  for (const f of pathFiles) {
    const code = readFileSync(new URL(f, pathDir), "utf8");
    for (const m of code.matchAll(/import\s+(?:[^'"]+\s+from\s+)?["']([^"']+\.css)["']/g)) {
      cssImports.push(`${f}:${m[1]}`);
    }
  }
  assert.deepEqual(cssImports, ["main.tsx:./path.css"]);
});

test("printing resets the dark page on :root, where styles.css sets it, so the sheet prints white with background graphics on", () => {
  const print = css.slice(css.indexOf("{", css.indexOf("@media print")) + 1);
  const rule = print.match(/([^{}]*)\{([^{}]*background: #fff[^{}]*)\}/);
  assert.ok(rule, "a print rule sets a white background");
  assert.ok(rule[1].split(",").map((x) => x.trim()).includes(":root"), "it applies to :root");
  assert.ok(/color-scheme:\s*light/.test(rule[2]), "and turns off the dark color scheme");
});
