// Check of the new screens: the opponents, a match's maps, the five on a map, and the numbers behind both (run in a
// browser, not by `npm test`: it needs the page with match data). Every screen of every match at seven window sizes. On
// each it looks for:
//  - text that is cut, leaves its box or the window, or lies on other text
//  - sideways scrolling; wider than 1000 px also any scrolling, since a screen there is as high as the window
//  - pictures that did not load or are tiny, and console errors, "undefined" or "NaN"
//  - too much to read at first: 60 words and 6 numbers at most (dates and names are not counted as numbers; the two
//    "Why we say this" screens may say more)
//  - the focus on the screen's title, a page title of its own, and links that lead to a screen of the page
// Then, once each: from the opponents to the last map with the keyboard alone, Back and Forward, wrong addresses (they
// open the closest screen above and correct the address), a match without match_path.json, a failed file and "Try again",
// and pictures that never come.
// Prints the problems; an empty list is a pass.
//
// It is a Playwright function `async (page) => ...` like teams-screens.check.js. Make matches with
// `node tests/browser/made-up.mjs <folder outside the repo>` (or use real ones), start the page with PREP_DATA_DIR set to
// that folder, set PATH_BASE below to its address, and run this file with Playwright's page. No data is in this file.
async (page) => {
  const BASE = globalThis.PATH_BASE ?? "http://127.0.0.1:5173";
  const SIZES = [[1440, 900], [1210, 760], [390, 844], [1920, 1080], [1366, 650], [1024, 768], [820, 1180]];
  const PAGES = 6;
  const MOST = { words: 60, numbers: 6 };
  const started = Date.now();
  const problems = [];
  const bad = (where, what) => problems.push(`${where}: ${what}`);

  // ---- every screen there is, from the files
  await page.goto(`${BASE}/path.html`);
  const get = (name) =>
    page.evaluate(async (n) => {
      const res = await fetch(`prep-data/${n}`);
      return res.ok ? res.json() : null;
    }, name);
  const list = await get("matches.json");
  const screens = [{ at: "?", kind: "opponents" }];
  const mapsOf = new Map();
  for (const m of list) {
    const prep = await get(`${m.series}/match_prep.json`);
    const path = await get(`${m.series}/match_path.json`);
    const q = `?match=${m.series}`;
    mapsOf.set(m.series, prep.maps.map((x) => x.map));
    screens.push({ at: q, kind: "maps" }, { at: `${q}&show=why`, kind: "numbers" });
    for (const { map } of prep.maps) {
      screens.push({ at: `${q}&map=${map}`, kind: "five" });
      if (path?.maps[map]?.games) screens.push({ at: `${q}&map=${map}&show=why`, kind: "numbers" });
    }
  }
  const known = new Set(screens.map((s) => s.at));

  // ---- what every screen has to pass; runs inside the page
  const look = () => {
    const W = document.documentElement.clientWidth;
    const H = window.innerHeight;
    const wide = W > 1000;
    const app = document.querySelector(".app");
    const main = document.querySelector("main");
    const out = [];
    const short = (s) => s.trim().slice(0, 40);
    const boxOf = (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const hidden = (el) => el.closest(".sr, [popover]");
    // Text that leaves its block or the window.
    const walk = document.createTreeWalker(app, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.textContent.trim() || hidden(t.parentElement)) continue;
      let block = t.parentElement;
      while (getComputedStyle(block).display === "inline") block = block.parentElement;
      const r = boxOf(t);
      const b = block.getBoundingClientRect();
      if (r.right > b.right + 2 || r.left < b.left - 2 || r.right > W + 1 || (wide && r.bottom > H + 1)) out.push(`text leaves its place: "${short(t.textContent)}"`);
      if (getComputedStyle(block).textOverflow === "ellipsis" && block.scrollWidth > block.clientWidth + 1) out.push(`cut: "${short(t.textContent)}"`);
    }
    // Two pieces of text on top of each other.
    const texts = [...app.querySelectorAll("h1, h2, p, b, time, th, td, a.btn, a.why, .map__line, .five__who, .steps__back, .crumb")].filter((e) => !hidden(e) && e.textContent.trim());
    const boxes = texts.map(boxOf);
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        if (texts[i].contains(texts[j]) || texts[j].contains(texts[i])) continue;
        const [a, b] = [boxes[i], boxes[j]];
        const high = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        // Line boxes of large type are higher than its letters: only a real overlap counts.
        if (a.left < b.right - 2 && b.left < a.right - 2 && high > 0.3 * Math.min(a.height, b.height)) out.push(`on top of each other: "${short(texts[i].textContent)}" and "${short(texts[j].textContent)}"`);
      }
    }
    if (document.documentElement.scrollWidth > W + 1) out.push("scrolls sideways");
    if (wide && document.documentElement.scrollHeight > H + 1) out.push("does not fit the window");
    const end = main.getBoundingClientRect().bottom;
    if (wide && [...main.children].some((e) => e.getBoundingClientRect().bottom > end + 1)) out.push("runs out of the screen at the bottom");
    for (const img of main.querySelectorAll("img")) {
      const r = img.getBoundingClientRect();
      if (!img.naturalWidth) out.push(`picture did not load: ${img.src}`);
      else if (r.width < 24 || r.height < 24) out.push(`tiny picture: ${img.src}`);
    }
    const said = main.innerText;
    for (const w of ["undefined", "NaN", "null"]) if (new RegExp(`\\b${w}\\b`).test(said)) out.push(`says "${w}"`);
    const seen = main.cloneNode(true);
    seen.querySelectorAll(".sr").forEach((e) => e.remove());
    const pieces = (root) => [...root.querySelectorAll("*")].flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent)).join(" ");
    const words = pieces(seen).split(/\s+/).filter((x) => /[A-Za-z0-9]/.test(x)).length;
    seen.querySelectorAll("time, [data-name]").forEach((e) => e.remove());
    const numbers = (pieces(seen).match(/\d+/g) ?? []).length;
    const focus = document.activeElement?.hasAttribute("data-step-heading") ?? false;
    const links = [...app.querySelectorAll("a")].map((a) => ({ to: a.getAttribute("href"), name: a.textContent.trim() }));
    return { out: [...new Set(out)], words, numbers, focus, links, h1: main.querySelectorAll("h1").length, title: document.title };
  };

  const settled = (p) =>
    p.evaluate(async () => {
      await document.fonts.ready;
      const waiting = () => [...document.images].filter((i) => !i.complete);
      for (let i = 0; i < 100 && waiting().length; i++) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
  const where = (p) => p.evaluate(() => window.location.search || "?");
  // Another screen of the same page, as Back or Forward would open it: one page load for many screens. Every screen has
  // a page title of its own, so a new one says that the screen has changed. False: the page was there already.
  const show = async (p, at) => {
    const before = await p.title();
    const move = (await where(p)) !== at;
    if (move) {
      await p.evaluate((to) => {
        window.history.pushState({}, "", to);
        window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
      }, at);
      await p.waitForFunction((t) => document.title !== t && !!document.querySelector("main h1"), before, { timeout: 10000 }).catch(() => bad(at, "the screen or its page title did not change"));
    }
    await settled(p);
    return move;
  };
  const listen = (p, at) => {
    p.on("console", (m) => m.type() === "error" && bad(at(), `console: ${m.text()} ${m.location()?.url ?? ""}`));
    p.on("pageerror", (e) => bad(at(), `page error: ${e.message}`));
  };

  // ---- every screen at every size
  const queue = [...screens];
  const titles = new Map();
  await Promise.all(
    Array.from({ length: PAGES }, async () => {
      const p = await page.context().newPage();
      let at = "start";
      listen(p, () => at);
      await p.goto(`${BASE}/path.html`);
      await p.waitForSelector("main h1");
      for (let s = queue.shift(); s; s = queue.shift()) {
        at = s.at;
        const moved = await show(p, s.at);
        for (const [width, height] of SIZES) {
          await p.setViewportSize({ width, height });
          await settled(p);
          const r = await p.evaluate(look);
          const view = `${s.at} ${width}x${height}`;
          for (const x of r.out) bad(view, x);
          if (s.kind !== "numbers" && (r.words > MOST.words || r.numbers > MOST.numbers)) bad(view, `${r.words} words, ${r.numbers} numbers`);
          if (width !== SIZES[0][0]) continue;
          if (moved && !r.focus) bad(s.at, "the focus is not on the title");
          if (r.h1 !== 1) bad(s.at, `${r.h1} titles`);
          if (!/Opponent Scout$/.test(r.title) || titles.has(r.title)) bad(s.at, `page title "${r.title}" ${titles.has(r.title) ? `is also that of ${titles.get(r.title)}` : ""}`);
          titles.set(r.title, s.at);
          for (const l of r.links) {
            if (!l.name) bad(s.at, `a link without words: ${l.to}`);
            if (!known.has(l.to) && l.name !== "All 160 teams") bad(s.at, `"${l.name}" leads to ${l.to}`);
          }
        }
      }
      await p.close();
    }),
  );

  // ---- once each
  const once = async (name, run) => {
    const p = await page.context().newPage();
    p.setDefaultTimeout(8000);
    await p.setViewportSize({ width: 1440, height: 900 });
    try {
      await run(p);
    } catch (e) {
      bad(name, String(e.message ?? e).split("\n")[0]);
    }
    await p.close();
  };
  const say = (p) => p.evaluate(() => document.querySelector("main h1")?.textContent ?? "");
  const expect = (name, got, want) => got === want || bad(name, `"${got}" instead of "${want}"`);
  /** Tab until the element is reached, then Enter: nothing may be out of the keyboard's reach. */
  const press = async (p, selector) => {
    for (let i = 0; i < 60; i++) {
      await p.keyboard.press("Tab");
      if (await p.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) {
        const before = await where(p);
        await p.keyboard.press("Enter");
        await p.waitForFunction((b) => (window.location.search || "?") !== b && document.activeElement?.hasAttribute("data-step-heading"), before, { timeout: 5000 });
        return;
      }
    }
    throw new Error(`the keyboard does not reach ${selector}`);
  };
  const first = list[0].series;
  const some = mapsOf.get(first)[0];

  await once("keyboard", async (p) => {
    await p.goto(`${BASE}/path.html`);
    await p.waitForSelector("main h1");
    await press(p, "a.next");
    expect("keyboard, the next opponent", await where(p), `?match=${first}`);
    await press(p, "a.why");
    expect("keyboard, why these maps", await where(p), `?match=${first}&show=why`);
    await press(p, "a.steps__back");
    await press(p, "a.map");
    const been = [];
    for (;;) {
      const at = await where(p);
      if (been.includes(at)) throw new Error(`"Next map" comes back to ${at}`);
      been.push(at);
      if (!(await p.$(".steps a.btn"))) break;
      await press(p, ".steps a.btn");
    }
    const last = await say(p);
    if (await p.$("a.why")) {
      await press(p, "a.why");
      expect("keyboard, why these five", await where(p), `${been.at(-1)}&show=why`);
      expect("the title stays on why these five", await say(p), last);
    }
    await p.goBack();
    await p.goBack();
    if (been.length > 1) expect("Back twice", await where(p), been.at(-2));
    await p.goForward();
    expect("Forward", await where(p), been.at(-1));
    await p.waitForFunction((t) => document.querySelector("main h1")?.textContent === t, last, { timeout: 5000 });
  });

  await once("wrong addresses", async (p) => {
    for (const [from, to] of [
      ["?match=1", "?"],
      ["?match=nrg", "?"],
      ["?map=lotus", "?"],
      ["?show=why", "?"],
      [`?match=${first}&map=nowhere`, `?match=${first}`],
      [`?match=${first}&map=${some.toUpperCase()}`, `?match=${first}&map=${some}`],
      [`?match=${first}&map=${some}&show=other`, `?match=${first}&map=${some}`],
    ]) {
      await p.goto(`${BASE}/path.html${from}`);
      await p.waitForSelector("main h1");
      await p.waitForFunction((t) => (window.location.search || "?") === t, to, { timeout: 3000 }).catch(() => {});
      expect(`address ${from}`, await where(p), to);
    }
  });

  await once("no match_path.json", async (p) => {
    await p.route("**/match_path.json", (r) => r.fulfill({ status: 404, body: "not found" }));
    await p.goto(`${BASE}/path.html?match=${first}`);
    await p.waitForSelector("main h1");
    if (/to watch/.test(await p.innerText("main"))) bad("no match_path.json", "the maps still name players to watch");
    await p.goto(`${BASE}/path.html?match=${first}&map=${some}&show=why`);
    await p.waitForSelector("main h1");
    if (!/^We have no line-ups for /.test(await say(p))) bad("no match_path.json", `the five say "${await say(p)}"`);
    expect("no match_path.json", await where(p), `?match=${first}&map=${some}`);
    if (await p.$("a.why")) bad("no match_path.json", "a reason without line-ups");
    if (!(await p.$(".steps a.btn"))) bad("no match_path.json", "no next map");
  });

  await once("a failed file", async (p) => {
    await p.route("**/match_prep.json", (r) => r.fulfill({ status: 500, body: "" }));
    await p.goto(`${BASE}/path.html?match=${first}`);
    await p.waitForSelector("[role=alert] h1");
    expect("a failed file", await say(p), "Could not load the match data.");
    await p.unroute("**/match_prep.json");
    await p.click("[role=alert] button");
    await p.waitForSelector(".screen--maps h1");
  });

  await once("no pictures", async (p) => {
    let crash = "";
    p.on("pageerror", (e) => (crash = e.message));
    await p.route("**/*valorant-api.com/**", (r) => r.abort());
    for (const at of ["?", `?match=${first}`, `?match=${first}&map=${some}`]) {
      await p.goto(`${BASE}/path.html${at}`);
      await p.waitForSelector("main h1");
      await p.waitForTimeout(300);
      const r = await p.evaluate(look);
      for (const x of r.out) if (!/^picture did not load/.test(x)) bad(`${at} without pictures`, x);
    }
    if (crash) bad("no pictures", crash);
  });

  return { problems, screens: screens.length, views: screens.length * SIZES.length, seconds: Math.round((Date.now() - started) / 1000) };
};
