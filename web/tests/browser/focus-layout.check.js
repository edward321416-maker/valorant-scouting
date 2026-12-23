// Layout check for an open habit on the match-prep map (run in a browser, not by `npm test`: it needs the page with
// real data). For every habit of every match in matches.json and every screen size it opens ?match=<series>&habit=<id>
// (several pages side by side), then measures what is drawn:
// the spike tags, the site letters and the open marker must not cover each other and must stay inside the map's frame.
// Prints the problems; an empty list is a pass.
//
// It is a Playwright function `async (page) => ...`. Start the page (see web/vite.config.ts and web/README.md) and run it with
// Playwright's page, for example through the Playwright MCP tool "browser_run_code" with this file, after setting
// PREP_BASE below to the page's address. No data is in this file.
async (page) => {
  const PREP_BASE = globalThis.PREP_BASE ?? "http://localhost:5173";
  const SIZES = [[1440, 900], [1280, 720], [1206, 929]];
  const PAGES = 6;
  await page.goto(`${PREP_BASE}/prep.html`);
  const habits = await page.evaluate(async () => {
    const list = await (await fetch("/prep-data/matches.json")).json();
    const key = (h) => [h.player.id, h.map, h.side, h.ability.key, h.area, h.window.index].join("|");
    const out = [];
    for (const m of list) {
      const c = await (await fetch(`/prep-data/${m.series}/reminder_candidates.json`)).json();
      for (const h of c.candidates) out.push({ series: m.series, id: key(h) });
    }
    return out;
  });
  const problems = [];
  let checked = 0;
  let withStarts = 0;
  const jobs = SIZES.flatMap(([w, h]) => habits.map((x) => ({ w, h, ...x })));
  const one = async (page, { w, h, series, id }) => {
    {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`${PREP_BASE}/prep.html?match=${series}&habit=${encodeURIComponent(id)}`);
      await page.waitForSelector(".mv__frame .mk", { timeout: 10000 });
      await page.waitForFunction(() => document.querySelectorAll(".mv__site").length > 0, null, { timeout: 10000 }).catch(() => {});
      const r = await page.evaluate(() => {
        const box = (el) => {
          const b = el.getBoundingClientRect();
          return { x: b.left, y: b.top, w: b.width, h: b.height };
        };
        // the letter as drawn (its glyph), not the element's line box
        const glyph = (el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const b = range.getBoundingClientRect();
          return { x: b.left, y: b.top + b.height * 0.2, w: b.width, h: b.height * 0.6 };
        };
        const frame = box(document.querySelector(".mv__frame"));
        const tags = [...document.querySelectorAll(".spk")].map((el) => ({ name: `tag ${el.dataset.site}`, b: box(el), forced: el.dataset.forced === "1" }));
        const sites = [...document.querySelectorAll(".mv__site")].map((el) => ({ name: `letter ${el.textContent}`, b: glyph(el) }));
        const marks = [...document.querySelectorAll(".mv__frame .mk")].map((el) => ({ name: "marker", b: box(el) }));
        const labels = document.querySelectorAll(".mv__frame .lbl, .mv__frame .mv__area").length;
        return { frame, tags, sites, marks, labels, focus: document.querySelectorAll(".mate").length };
      });
      checked++;
      const where = `${w}x${h} ${series} ${id}`;
      if (!r.focus) return; // no round starts for this habit: the page is as before
      withStarts++;
      if (r.marks.length !== 1) problems.push(`${where}: ${r.marks.length} markers, want only the open one`);
      if (r.labels) problems.push(`${where}: ${r.labels} labels still shown`);
      const all = [...r.tags, ...r.sites, ...r.marks];
      const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      for (const t of r.tags) if (t.forced) problems.push(`${where}: ${t.name} had no free spot`);
      for (const a of all) {
        const f = r.frame;
        if (a.b.x < f.x || a.b.y < f.y || a.b.x + a.b.w > f.x + f.w || a.b.y + a.b.h > f.y + f.h) problems.push(`${where}: ${a.name} leaves the frame`);
      }
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) {
          if (all[i].name.startsWith("letter") && all[j].name.startsWith("letter")) continue;
          if (over(all[i].b, all[j].b)) problems.push(`${where}: ${all[i].name} covers ${all[j].name}`);
        }
    }
  };
  const pages = [page, ...(await Promise.all(Array.from({ length: PAGES - 1 }, () => page.context().newPage())))];
  await Promise.all(
    pages.map(async (p) => {
      for (let job = jobs.shift(); job; job = jobs.shift()) await one(p, job);
    }),
  );
  await Promise.all(pages.slice(1).map((p) => p.close()));
  return { checked, withStarts, problems };
}
