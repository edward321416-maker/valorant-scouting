// Check of Back, Forward, position and focus between the steps of match prep (run in a browser, not by `npm test`: it
// needs the page with real data). For every match in matches.json and two screen sizes (a phone and a short PC
// window) it walks the cases below and measures where the page is scrolled and what has the focus:
//  - step 1 scrolled, a card: step 2 at its top with the focus on its heading; the same with the match files 1.5 s late
//  - step 2 scrolled, a map, Back: step 2 where it was; Forward: the map at its top; the map scrolled, Back, Forward:
//    the map where it was
//  - step 2 scrolled, a map, then Sheet (After the match, a player's page), Back: step 2 where it was, focus on its heading
//  - step 2, map A, All maps, map B, history.go(-2): map A where it was with the focus on its heading, and a view switch
//    afterwards does not move the page
//  - the Sheet, After the match or a map's panel scrolled (on a PC they scroll on their own), "Match prep", Back:
//    the same view where it was, with the focus on its heading
//  - "Try again" while the first answer is 9.5 s late (and the second never comes): the maps show
//  - "Match prep" twice on step 1 adds no entry
// Prints the problems; an empty list is a pass. `notes` lists cases that had nothing to scroll (a step that fits the
// window), where the position part says little.
//
// It is a Playwright function `async (page) => ...`. Start the page (see web/vite.config.ts and web/README.md) and run it
// with Playwright's page, for example through the Playwright MCP tool "browser_run_code" with this file, after setting
// PREP_BASE below to the page's address. No data is in this file.
async (page) => {
  const PREP_BASE = globalThis.PREP_BASE ?? "http://localhost:5173";
  const SIZES = [[390, 844], [1440, 700]];
  const SCROLL = 700;
  const TOL = 2;
  await page.goto(`${PREP_BASE}/prep.html`);
  const matches = await page.evaluate(async () => (await (await fetch("/prep-data/matches.json")).json()).map((m) => m.series));
  const problems = [];
  const notes = [];
  let cases = 0;

  // Two frames and a little time: the step is drawn and its effects have run.
  const settle = async () => {
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForTimeout(150);
  };
  // Where the page is: the window and the step's own scrolling part (the grid on a PC).
  const pos = () => page.evaluate(() => ({ y: Math.round(window.scrollY), inner: Math.round(document.querySelector("[data-scroll]")?.scrollTop ?? 0) }));
  const scroll = async (to) => {
    await page.evaluate((to) => {
      window.scrollTo(0, to);
      const el = document.querySelector("[data-scroll]");
      if (el) el.scrollTop = to;
    }, to);
    await page.waitForTimeout(120); // the page keeps the position on scroll
    return pos();
  };
  const focus = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      const h = document.querySelector("[data-step-heading]");
      return { onHeading: !!h && a === h, what: a ? `${a.tagName.toLowerCase()} "${(a.textContent ?? "").trim().slice(0, 30)}"` : "none" };
    });
  const same = (a, b) => Math.abs(a.y - b.y) <= TOL && Math.abs(a.inner - b.inner) <= TOL;
  const show = (p) => `y ${p.y}, grid ${p.inner}`;
  const expect = async (where, want, heading) => {
    await settle();
    const p = await pos();
    const f = await focus();
    cases++;
    if (!same(p, want)) problems.push(`${where}: at ${show(p)}, want ${show(want)}`);
    if (!f.onHeading) problems.push(`${where}: focus on ${f.what}, want the step's heading`);
    if (heading) {
      const text = await page.evaluate(() => document.querySelector("[data-step-heading]")?.textContent ?? "");
      if (!text.includes(heading)) problems.push(`${where}: heading "${text.trim()}", want "${heading}"`);
    }
  };
  const TOP = { y: 0, inner: 0 };
  const scrolled = (where, p) => {
    if (p.y === 0 && p.inner === 0) notes.push(`${where}: nothing to scroll`);
  };
  const open = async (url) => {
    await page.goto(`${PREP_BASE}/prep.html${url}`);
    await page.waitForSelector("[data-step-heading]", { timeout: 15000 });
    await settle();
  };
  // `drawn`: what shows that the click's step or view is on screen.
  const click = async (selector, text, drawn = "[data-step-heading]") => {
    const l = text ? page.locator(selector, { hasText: text }).first() : page.locator(selector).first();
    // A click by script: Playwright's own click would first scroll the element into view.
    await l.evaluate((el) => el.click());
    await page.waitForSelector(drawn, { timeout: 15000 });
  };
  // A case that cannot go on (a page that never shows) is a problem too, and the other cases still run.
  const run = async (where, fn) => {
    try {
      await fn();
    } catch (e) {
      problems.push(`${where}: stopped: ${String(e.message ?? e).split("\n")[0]}`);
    }
  };
  const back = async (drawn) => (await page.goBack(), page.waitForSelector(drawn, { timeout: 15000 }));
  const forward = async (drawn) => (await page.goForward(), page.waitForSelector(drawn, { timeout: 15000 }));
  const mapNames = () => page.$$eval(".mapc .mapc__name", (xs) => xs.map((x) => x.textContent.trim()));
  const VIEW_DRAWN = { Sheet: ".paper", "After the match": ".after", Maps: ".maps__grid, .strip" };
  const view = (label) => click(`.hd__view button`, label, VIEW_DRAWN[label]);
  const prepLink = () => click(".appbar a", "Match prep");

  for (const [w, h] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    // "Match prep" twice on step 1.
    await open("");
    const before = await page.evaluate(() => history.length);
    await prepLink();
    await prepLink();
    await settle();
    const after = await page.evaluate(() => history.length);
    cases++;
    if (after !== before) problems.push(`${w}x${h}: "Match prep" twice on step 1: history ${before} -> ${after}`);

    // "Try again" while the first answer is late: the first requests answer after 9.5 s, the later ones never. The
    // late data of the first attempt is still used, so the maps show. One match is enough.
    await run(`${w}x${h} ${matches[0]} late first answer, Try again`, async () => {
      const seen = new Set();
      await page.route(`**/prep-data/${matches[0]}/*`, async (r) => {
        const f = r.request().url();
        if (seen.has(f)) return; // never answers
        seen.add(f);
        await new Promise((x) => setTimeout(x, 9500));
        await r.continue();
      });
      try {
        await page.goto(`${PREP_BASE}/prep.html?match=${matches[0]}`);
        await page.waitForTimeout(8000);
        const again = page.getByRole("button", { name: "Try again" });
        await again.waitFor({ timeout: 2000 });
        await again.evaluate((el) => el.click());
        await page.waitForSelector(".maps__grid", { timeout: 6000 });
        cases++;
      } finally {
        await page.unroute(`**/prep-data/${matches[0]}/*`);
      }
    });

    for (const series of matches) {
      const at = `${w}x${h} ${series}`;
      for (const late of [false, true])
        await run(`${at} step 1 -> card${late ? " (late)" : ""}`, async () => {
          if (late) await page.route(`**/prep-data/${series}/*`, async (r) => (await new Promise((x) => setTimeout(x, 1500)), r.continue()));
          try {
            await open("");
            scrolled(`${at} step 1`, await scroll(SCROLL));
            await click(`.opp[href*="match=${series}"]`, null, ".maps__grid");
            await expect(`${at} step 1 -> card${late ? " (files 1.5 s late)" : ""}`, TOP, "Choose a map");
          } finally {
            if (late) await page.unroute(`**/prep-data/${series}/*`);
          }
        });

      await open(`?match=${series}`);
      const maps = await mapNames();
      // The map with the most habits: its panel is the likeliest to scroll.
      const busiest = await page.$$eval(".mapc", (cs) =>
        cs
          .map((c) => ({ name: c.querySelector(".mapc__name").textContent.trim(), n: parseInt(c.querySelector(".mapc__habits").textContent, 10) || 0 }))
          .sort((a, b) => b.n - a.n)[0].name,
      );

      // Back and Forward between step 2 and a map.
      await run(`${at} step 2 <-> map`, async () => {
        await open(`?match=${series}`);
        const p2 = await scroll(SCROLL);
        scrolled(`${at} step 2`, p2);
        await click(".mapc", maps[0], ".strip");
        await back(".maps__grid");
        await expect(`${at} step 2 -> ${maps[0]} -> Back`, p2, "Choose a map");
        await forward(".strip");
        await expect(`${at} -> Forward`, TOP, maps[0]);
        const p3 = await scroll(400);
        await back(".maps__grid");
        await settle();
        await forward(".strip");
        await expect(`${at} ${maps[0]} scrolled -> Back -> Forward`, p3, maps[0]);
      });

      // Back from a view without a step: the Sheet, After the match, a player's page.
      for (const v of ["Sheet", "After the match", "player"])
        await run(`${at} ${v} -> Back`, async () => {
          await open(`?match=${series}`);
          const p = await scroll(SCROLL);
          await click(".mapc", maps[0], ".strip");
          if (v === "player") await click(".chip-btn", null, ".pp");
          else await view(v);
          await settle();
          await back(".maps__grid");
          await expect(`${at} step 2 -> ${maps[0]} -> ${v} -> Back`, p, "Choose a map");
        });

      // Map A, All maps, map B, two entries back.
      if (maps.length > 1)
        await run(`${at} go(-2)`, async () => {
          await open(`?match=${series}`);
          await click(".mapc", maps[0], ".strip");
          const pa = await scroll(300);
          await click(".strip__all", null, ".maps__grid");
          await click(".mapc", maps[1], ".strip");
          await page.evaluate(() => history.go(-2));
          await page.waitForFunction((name) => document.querySelector(".tools h2")?.textContent?.includes(name), maps[0], { timeout: 15000 });
          await expect(`${at} ${maps[0]} -> All maps -> ${maps[1]} -> go(-2)`, pa, maps[0]);
          const p = await pos();
          await view("Sheet");
          await settle();
          await view("Maps");
          await settle();
          const q = await pos();
          const f = await focus();
          cases++;
          if (!same(p, q)) problems.push(`${at} after go(-2), Sheet and Maps: the page moved from ${show(p)} to ${show(q)}`);
          if (f.onHeading) problems.push(`${at} after go(-2), Sheet and Maps: the focus jumped to the heading`);
        });

      // The Sheet, After the match and a map's panel scroll on their own on a PC: "Match prep", Back finds them where
      // they were, with the focus on their heading.
      for (const v of ["Sheet", "After the match", "panel"])
        await run(`${at} ${v} -> Match prep -> Back`, async () => {
          await open(`?match=${series}`);
          if (v === "panel") await click(".mapc", busiest, ".strip");
          else await view(v);
          await settle();
          const p = await scroll(200);
          scrolled(`${at} ${v}`, p);
          await click(".appbar a", "Match prep", ".opps");
          await back(v === "Sheet" ? ".paper" : v === "panel" ? ".strip" : ".after");
          await expect(`${at} ${v} -> Match prep -> Back`, p, v === "Sheet" ? "vs" : v === "panel" ? busiest : "What happened");
        });
    }
  }
  return { matches: matches.length, cases, problems, notes };
}
