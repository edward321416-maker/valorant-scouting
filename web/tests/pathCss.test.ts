import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const PATH_DIR = new URL("../src/path/", import.meta.url);
const CSS = ["path.css", "coachExtras.css"].map(file => readFileSync(new URL(file, PATH_DIR), "utf8")).join("\n");

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;

function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, "");
}

function stripRootBlocks(css: string): string {
  return css.replace(/:root(?:\[data-look="black"\])?\s*\{[^}]*\}/g, "");
}

test("colours appear only inside the :root blocks (white and black look) of path styles and nowhere in web/src/path/*.ts(x)", () => {
  const outsideRoot = stripRootBlocks(stripComments(CSS));
  assert.equal(COLOR_RE.test(outsideRoot), false, `Found colour outside :root in path styles: ${outsideRoot.match(COLOR_RE)?.[0]}`);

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

test("every CSS class used in web/src/path/*.tsx is defined in path styles", () => {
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
    assert.ok(defined.has(cls), `Class ".${cls}" used in src/path/*.tsx is not in path styles`);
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

/** Both looks' variables. The black look is the white one with the variables of its own block laid over. */
function looks(): Record<"white" | "black", Record<string, string>> {
  const css = stripComments(CSS);
  const grab = (block: string) => {
    const out: Record<string, string> = {};
    for (const m of block.matchAll(/--([a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]] = m[2];
    return out;
  };
  const white = grab(css.match(/:root\s*\{[^}]*\}/)![0]);
  const black = { ...white, ...grab(css.match(/:root\[data-look="black"\]\s*\{[^}]*\}/)![0]) };
  return { white, black };
}

// [words or shape, what it stands on]. Words need 4.5 (spec section 8); marks and large shapes need 3.0. A full colour is never
// a word on a surface: words on it are ink on its tint.
const WORDS: [string, string][] = [
  ["ink", "page"], ["ink", "card"], ["ink", "light"], ["soft", "page"], ["soft", "card"], ["soft", "light"],
  ["ink", "us-tint"], ["ink", "them-tint"], ["ink", "even-tint"],
  ["on-btn", "btn"], ["on-btn", "them"], ["on-picture", "plan"], ["on-picture", "logo"],
];
const SHAPES: [string, string][] = [
  ["us", "page"], ["us", "card"], ["them", "page"], ["them", "card"], ["behind", "page"], ["strong", "page"], ["strong", "card"],
  ["them", "plan"], ["behind", "plan"],
];

// Q7, option B (owner choice, item 65): every hue of the spec's palette stays; what failed is carried by dark words and keylines.
// The pairs below are measured, nothing is waived: the open pairs of the earlier slices are now asserted as passing, and the
// rules that carry them are pinned in the CSS text, so a keyline cannot be dropped without a failure here.
const rule = (selector: string): string => {
  const css = stripComments(CSS);
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `no rule for ${selector}`);
  return css.slice(at, css.indexOf("}", at));
};

test("Q7 B: dark words on the red label are 4.5 or more in both looks, and the label rules use them", () => {
  const { white, black } = looks();
  for (const v of [white, black]) {
    assert.ok(contrast(v["on-btn"], v["them"]) >= 4.5, `on-btn on them ${contrast(v["on-btn"], v["them"]).toFixed(2)}`);
    assert.ok(contrast(v["them"], v["plan"]) >= 3, "the red label stands out from the board");
  }
  for (const sel of [".mark__place", ".near__name--own", ".rounds__all > .rounds__yes"]) {
    const r = rule(sel);
    assert.ok(/color: var\(--on-btn\)/.test(r), sel);
    assert.ok(/inset 0 0 0 0\.09em var\(--on-btn\)/.test(r), `${sel} keeps its dark keyline`);
    assert.ok(/0 0 0 0\.13em var\(--on-picture\)/.test(r), `${sel} keeps its halo`);
  }
});

test("Q7 B: the hues that stayed under 3.0 in the white look are the spec's own, and each one is carried by a keyline that passes", () => {
  const { white, black } = looks();
  const stayed: [string, string][] = [["even", "page"], ["here", "page"], ["here", "card"], ["weak-edge", "page"], ["weak-edge", "card"]];
  // The hues did not move (spec section 8).
  assert.deepEqual([white["even"], white["here"], white["weak-edge"], black["weak-edge"], white["them"], white["base"]], ["#8c97a0", "#00aeef", "#acb6be", "#55606b", "#e04b45", "#c3ccd3"]);
  assert.deepEqual(stayed.filter(([fg, bg]) => contrast(white[fg], white[bg]) >= 3), [], "a hue now passes by itself: its keyline may go");
  for (const v of [white, black]) {
    for (const bg of ["page", "card", "light"]) assert.ok(contrast(v["soft"], v[bg]) >= 4.5, `soft keyline on ${bg}`);
    for (const bg of ["page", "card"]) assert.ok(contrast(v["ink"], v[bg]) >= 4.5, `ink keyline on ${bg}`);
  }
  // The keylines are in the CSS: even and weak squares, the dot, the current step (two places) and the current face.
  assert.ok(/inset 0 0 0 0\.1em var\(--soft\)/.test(rule(".square--even")));
  assert.ok(/inset 0 0 0 0\.1em var\(--soft\)/.test(rule(".square--weak")));
  assert.ok(/background: var\(--soft\)/.test(rule(".square--few::before")));
  assert.ok(/box-shadow: 0 0 0 1px var\(--ink\)/.test(rule(".group--first > h2::before")));
  assert.ok(/box-shadow: 0 0 0 1px var\(--ink\)/.test(rule(".way__now::before")));
  assert.ok(/box-shadow: 0 0 0 1px var\(--ink\), inset 0 0 0 1px var\(--ink\)/.test(rule(".faces a[aria-current]")));
  for (const v of [white, black]) {
    assert.ok(contrast(v["behind"], v["card"]) >= 3);
    assert.ok(contrast(v["behind"], v["ink"]) >= 3);
  }
  assert.ok(rule(".win-track").includes("background: var(--behind)"));
  assert.ok(rule(".win-track > span").includes("background: var(--ink)"));
  assert.ok(/border: 0\.1em solid var\(--soft\)/.test(rule(".vword--few")));
});

test("Q7 B: no rule leaves --weak-edge, --base or --here as the only mark of a meaningful shape", () => {
  const css = stripComments(CSS);
  // --weak-edge may stay defined, but nothing draws a mark with it any more.
  assert.equal(/var\(--weak-edge\)/.test(css), false, "--weak-edge is used by a rule");
  // The dot of "few games" is not drawn in --base.
  assert.equal(/\.square--few::before[^}]*var\(--base\)/.test(css), false);
});

test("both looks: words meet 4.5 and marks meet 3.0 on what they stand on", () => {
  const all = looks();
  for (const look of ["white", "black"] as const) {
    const vars = all[look];
    const check = (pairs: [string, string][], need: number) => {
      for (const [fg, bg] of pairs) {
        assert.ok(vars[fg], `Missing --${fg} in the ${look} look`);
        assert.ok(vars[bg], `Missing --${bg} in the ${look} look`);
        const ratio = contrast(vars[fg], vars[bg]);
        assert.ok(ratio >= need, `${look}: --${fg} (${vars[fg]}) on --${bg} (${vars[bg]}) has contrast ${ratio.toFixed(2)} < ${need}`);
      }
    };
    check(WORDS, 4.5);
    check(SHAPES, 3.0);
  }
});

test("the black look overrides only names the white look has, and every name of section 8 is in the white look", () => {
  const { white, black } = looks();
  for (const name of Object.keys(black)) assert.ok(name in white, `--${name}`);
  for (const name of ["page", "card", "light", "ink", "soft", "rule", "hair", "base", "strong", "weak-edge", "plate", "logo", "plan", "us", "us-tint", "them", "them-tint", "even", "even-tint", "behind", "here", "btn", "on-btn", "on-picture"]) {
    assert.ok(name in white || CSS.includes(`--${name}:`), `--${name} is not defined`);
  }
});

test("print is white: the black look lives in an @media screen block only", () => {
  const i = CSS.indexOf(':root[data-look="black"]');
  assert.ok(i > 0);
  assert.ok(/^@media screen/.test(CSS.slice(CSS.lastIndexOf("@media", i), i)));
});

test("round clip links keep >= 4.5:1 contrast on hover in both looks", () => {
  const { white, black } = looks();
  const hover = rule(".rounds__all > a:hover");
  assert.ok(/background: var\(--ink\)/.test(hover), ".rounds__all > a:hover uses --ink background");
  assert.ok(/color: var\(--page\)/.test(hover), ".rounds__all > a:hover uses --page icon colour");
  for (const [name, vars] of [["white", white], ["black", black]] as const) {
    const ratio = contrast(vars["page"], vars["ink"]);
    assert.ok(ratio >= 4.5, `${name}: --page on --ink hover has contrast ${ratio.toFixed(2)} < 4.5`);
  }
});
