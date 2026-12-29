import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { LOOK_KEY, readStored, resolveLook, writeStored, type Look } from "../src/path/look.ts";

const store = (v: string | null) => ({ getItem: (k: string) => (k === LOOK_KEY ? v : null) });

test("the key is the one of the plan", () => assert.equal(LOOK_KEY, "opponent-scout:look"));

test("readStored takes white and black only, and survives storage that throws or is missing", () => {
  assert.equal(readStored(store("white")), "white");
  assert.equal(readStored(store("black")), "black");
  for (const bad of [null, "", "dark", "Black", "1"]) assert.equal(readStored(store(bad)), null);
  assert.equal(readStored(null), null);
  assert.equal(readStored({ getItem: () => { throw new Error("blocked"); } }), null);
});

test("resolveLook: a stored choice wins over the device, else the device decides", () => {
  assert.equal(resolveLook("white", true), "white");
  assert.equal(resolveLook("black", false), "black");
  assert.equal(resolveLook(null, true), "black");
  assert.equal(resolveLook(null, false), "white");
});

test("writeStored says false when the browser refuses, and writes the key otherwise", () => {
  const seen: string[][] = [];
  assert.equal(writeStored({ setItem: (k, v) => void seen.push([k, v]) }, "black"), true);
  assert.deepEqual(seen, [[LOOK_KEY, "black"]]);
  assert.equal(writeStored({ setItem: () => { throw new Error("full"); } }, "white"), false);
  assert.equal(writeStored(null, "white"), false);
});

/** Run the inline script of path.html against a fake page and say what it set. */
function headScript(opts: { stored: string | null; dark: boolean; hash?: string; throws?: boolean }) {
  const html = readFileSync(new URL("../path.html", import.meta.url), "utf8");
  const code = html.match(/<script>([\s\S]*?)<\/script>/)![1];
  const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
  const metas: { name: string; content: string }[] = [];
  const document = {
    documentElement: root,
    head: { appendChild: (m: { name: string; content: string }) => void metas.push(m) },
    createElement: () => ({ name: "", content: "" }),
  };
  const window = {
    localStorage: { getItem: () => { if (opts.throws) throw new Error("blocked"); return opts.stored; } },
    matchMedia: () => ({ matches: opts.dark }),
    location: { hash: opts.hash ?? "" },
  };
  runInNewContext(code, { document, window });
  return { look: root.dataset.look, scheme: root.style.colorScheme, meta: metas[0] };
}

test("the head script of path.html sets the same look as look.ts before the first paint", () => {
  for (const stored of [null, "white", "black", "junk"]) {
    for (const dark of [false, true]) {
      const want: Look = resolveLook(readStored(store(stored)), dark);
      const got = headScript({ stored, dark });
      assert.equal(got.look, want, `stored ${stored}, device dark ${dark}`);
      assert.equal(got.scheme, want === "black" ? "dark" : "light");
      assert.equal(got.meta.name, "theme-color");
      assert.equal(got.meta.content, want === "black" ? "#0e1116" : "#ffffff");
    }
  }
  assert.equal(headScript({ stored: "black", dark: false, throws: true }).look, "white");
});

test("a player's link page (#p=) follows the device in the head script and ignores the stored look", () => {
  assert.equal(headScript({ stored: "black", dark: false, hash: "#p=abc" }).look, "white");
  assert.equal(headScript({ stored: "white", dark: true, hash: "#p=abc" }).look, "black");
});

test("the page colours of the head script are the page colours of path.css", () => {
  const css = readFileSync(new URL("../src/path/path.css", import.meta.url), "utf8");
  const white = css.match(/:root\s*\{[^}]*--page:\s*(#[0-9a-f]{6})/i)![1];
  const black = css.match(/:root\[data-look="black"\]\s*\{[^}]*--page:\s*(#[0-9a-f]{6})/i)![1];
  assert.equal(headScript({ stored: "white", dark: false }).meta.content, white);
  assert.equal(headScript({ stored: "black", dark: false }).meta.content, black);
});
