import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const PATH_DIR = new URL("../src/path/", import.meta.url);
const CSS = readFileSync(new URL("../src/path/path.css", import.meta.url), "utf8");

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;

function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, "");
}

function stripRootBlocks(css: string): string {
  return css.replace(/:root\s*\{[^}]*\}/g, "");
}

test("colours appear only inside :root blocks of path.css and nowhere in web/src/path/*.ts(x)", () => {
  const outsideRoot = stripRootBlocks(stripComments(CSS));
  assert.equal(COLOR_RE.test(outsideRoot), false, `Found colour outside :root in path.css: ${outsideRoot.match(COLOR_RE)?.[0]}`);

  const codeFiles = readdirSync(PATH_DIR, { recursive: true })
    .map((f) => String(f).replace(/\\/g, "/"))
    .filter((f) => /\.(ts|tsx)$/.test(f));
  assert.ok(codeFiles.length > 0);
  for (const file of codeFiles) {
    const src = readFileSync(new URL(file, PATH_DIR), "utf8");
    const m = src.match(COLOR_RE);
    assert.equal(m, null, `Found colour literal ${m?.[0]} in src/path/${file}`);
  }
});

test("every CSS class used in web/src/path/*.tsx is defined in path.css", () => {
  const cleanCss = stripComments(CSS);
  const defined = new Set<string>();
  for (const m of cleanCss.matchAll(/\.([a-zA-Z_][\w-]*)/g)) defined.add(m[1]);

  const tsxFiles = readdirSync(PATH_DIR, { recursive: true })
    .map((f) => String(f).replace(/\\/g, "/"))
    .filter((f) => f.endsWith(".tsx"));
  assert.ok(tsxFiles.length > 0);

  // Extract class names from className="...", className={`...`}, className={cond ? "a" : "b"}, and class maps like SHELF_CLS.
  const used = new Set<string>();
  const addTokens = (raw: string) => {
    for (const token of raw.trim().split(/\s+/)) {
      if (token) used.add(token);
    }
  };
  // Derive all block names from path.css and check string literals using block__elem or block--mod.
  const blocks = [...new Set([...defined].map((c) => c.split(/--|__/)[0]))].filter(Boolean);
  const blockModifierRe = new RegExp(`"((?:${blocks.join("|")})(?:--|__)[a-z0-9_-]+)"`, "g");

  for (const file of tsxFiles) {
    const src = readFileSync(new URL(file, PATH_DIR), "utf8");
    for (const m of src.matchAll(/className="([^"]+)"/g)) addTokens(m[1]);
    for (const m of src.matchAll(/className=\{`([^`]+)`\}/g)) {
      // Drop tokens that contain an interpolation (e.g. `screen--${kind}` is a test/landmark hook, not a CSS rule).
      const staticParts = m[1].replace(/\S*\$\{[^}]+\}\S*/g, " ");
      addTokens(staticParts);
    }
    for (const m of src.matchAll(/className=\{([^`][^}]*)\}/g)) {
      for (const s of m[1].matchAll(/"([^"]+)"/g)) addTokens(s[1]);
    }
    // Also check class-name string literals stored in maps/variables (e.g. SHELF_CLS, five__gone, five__watch).
    for (const m of src.matchAll(blockModifierRe)) {
      used.add(m[1]);
    }
  }
  assert.ok(used.size > 0);
  for (const cls of used) {
    assert.ok(defined.has(cls), `Class ".${cls}" used in src/path/*.tsx is not in path.css`);
  }
});

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace(/^#/, "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function luminance([r, g, b]: [number, number, number]): number {
  const chan = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}

function contrast(fg: string, bg: string): number {
  const l1 = luminance(parseHex(fg));
  const l2 = luminance(parseHex(bg));
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

test("text and accent colours meet WCAG AA contrast (>= 4.5)", () => {
  const vars: Record<string, string> = {};
  for (const m of CSS.matchAll(/--([a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) vars[m[1]] = m[2];
  const pairs: [string, string][] = [
    ["ink", "page"],
    ["ink", "card"],
    ["ink", "light"],
    ["soft", "page"],
    ["soft", "card"],
    ["soft", "light"],
    ["us", "page"],
    ["us", "card"],
    ["them", "card"],
  ];
  for (const [fg, bg] of pairs) {
    assert.ok(vars[fg], `Missing --${fg}`);
    assert.ok(vars[bg], `Missing --${bg}`);
    const ratio = contrast(vars[fg], vars[bg]);
    assert.ok(ratio >= 4.5, `--${fg} (${vars[fg]}) on --${bg} (${vars[bg]}) has contrast ${ratio.toFixed(2)} < 4.5`);
  }
});
