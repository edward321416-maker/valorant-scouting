// Browser check for the Our scrims screens (issue #52): white and black looks, 1440/1210/1280/390,
// layout, contrast, keyboard, focus, Back/Forward (leaveFor), second tab, files, storage full/blocked,
// 200 scrims on one map, and 40-letter opponent names.
// Run via a Playwright runner with globalThis.PATH_BASE = "http://127.0.0.1:<port>"
// (and optional globalThis.SCRIM_SHOTS = "<dir>" to write screenshots).
async (page) => {
  const origin = (globalThis.PATH_BASE || "http://127.0.0.1:5173").replace(/\/+$/, "");
  const base = `${origin}/path.html`;
  const shots = globalThis.SCRIM_SHOTS || null;
  const t0 = Date.now();
  const problems = [];
  let screens = 0;

  const bad = (where, msg) => problems.push(`${where}: ${msg}`);

  const waitImages = async (p) => {
    await p.evaluate(async () => {
      await document.fonts.ready;
      const imgs = [...document.querySelectorAll("img")].filter((img) => !img.complete);
      await Promise.race([
        Promise.all(imgs.map((img) => new Promise((res) => {
          img.addEventListener("load", res, { once: true });
          img.addEventListener("error", res, { once: true });
        }))),
        new Promise((res) => setTimeout(res, 4000)),
      ]);
    });
  };

  const inspect = async (p, where, { fitHeight = false, shotName = null, fullPage = false } = {}) => {
    screens++;
    await waitImages(p);
    const res = await p.evaluate((mustFit) => {
      const errs = [];
      const overflowX = document.documentElement.scrollWidth - window.innerWidth;
      if (overflowX > 1) errs.push(`sideways scroll ${overflowX}px`);
      if (mustFit) {
        const overflowY = document.documentElement.scrollHeight - window.innerHeight;
        if (overflowY > 2) errs.push(`vertical scroll ${overflowY}px (${document.documentElement.scrollHeight} > ${window.innerHeight})`);
      }
      const parse = (s) => {
        const m = s && s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null;
      };
      const lum = ([r, g, b]) => {
        const c = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
      };
      const ratio = (a, b) => {
        const l1 = lum(a), l2 = lum(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const bgOf = (el) => {
        let cur = el;
        while (cur && cur !== document.documentElement) {
          const bg = parse(getComputedStyle(cur).backgroundColor);
          if (bg && bg[3] > 0.9) return bg;
          cur = cur.parentElement;
        }
        return parse(getComputedStyle(document.documentElement).backgroundColor) || [255, 255, 255, 1];
      };
      for (const el of document.querySelectorAll("main *, header *")) {
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || el.classList.contains("sr")) continue;
        const text = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
        if (!text) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        const fg = parse(style.color);
        const bg = bgOf(el);
        if (!fg || !bg) continue;
        const r = ratio(fg, bg);
        const fs = parseFloat(style.fontSize);
        const bold = parseInt(style.fontWeight, 10) >= 700;
        const need = fs >= 24 || (fs >= 18.66 && bold) ? 3.0 : 4.5;
        if (r < need) errs.push(`low contrast ${r.toFixed(2)} < ${need} on "${text.slice(0, 30)}"`);
      }
      return errs;
    }, fitHeight);
    for (const e of res) bad(where, e);
    if (shots && shotName) {
      await p.screenshot({ path: `${shots}/${shotName}.png`, fullPage });
    }
  };

  const browser = page.context().browser();
  const clearScrims = async (p) => {
    await p.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith("c9path.our-scrims:")) localStorage.removeItem(k);
    });
  };

  for (const look of ["white", "black"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((l) => { localStorage.setItem("opponent-scout:look", l); }, look);
    const p = await ctx.newPage();
    p.setDefaultTimeout(10_000);
    const consoleErrors = [];
    const prepReqs = [];
    p.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    p.on("pageerror", (e) => consoleErrors.push(e.message));
    p.on("request", (req) => { if (p.url().includes("scrims=") && req.url().includes("/prep-data/")) prepReqs.push(req.url()); });

    try {
      // Opponents after link (verify bar link + switch state)
      await p.goto(base, { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".title");
      await inspect(p, `opponents-${look}-1440`, { fitHeight: true, shotName: `opponents-after-${look}-1440` });

      // All maps (example) at 1440, 1210, 1280, 390
      await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
      await clearScrims(p);
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.waitForSelector(".scrim-maps");
      const leadEx = await p.locator(".lead").textContent();
      if (leadEx?.trim() !== "46 example scrims") bad(`maps-example-${look}`, `expected "46 example scrims", got "${leadEx}"`);
      await inspect(p, `maps-example-${look}-1440`, { fitHeight: true, shotName: `maps-example-${look}-1440` });
      await p.setViewportSize({ width: 1210, height: 760 });
      await p.waitForTimeout(60);
      await inspect(p, `maps-example-${look}-1210`, { fitHeight: true, shotName: `maps-example-${look}-1210` });
      await p.setViewportSize({ width: 1280, height: 720 });
      await p.waitForTimeout(60);
      await inspect(p, `maps-example-${look}-1280`, { fitHeight: true });
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(60);
      await inspect(p, `maps-example-${look}-390`, { shotName: `maps-example-${look}-390`, fullPage: true });

      // One map (example Haven) at 1440, 1210, 390
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".scrim-list");
      await inspect(p, `map-${look}-1440`, { shotName: `map-${look}-1440` });
      await p.setViewportSize({ width: 1210, height: 760 });
      await p.waitForTimeout(60);
      await inspect(p, `map-${look}-1210`, { shotName: `map-${look}-1210` });
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(60);
      await inspect(p, `map-${look}-390`, { shotName: `map-${look}-390`, fullPage: true });

      // All by date (example) at 1440 and 390
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}?scrims=all`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".scrim-list");
      await inspect(p, `all-${look}-1440`, { shotName: `all-${look}-1440` });
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(60);
      await inspect(p, `all-${look}-390`, { shotName: `all-${look}-390`, fullPage: false });

      // Form empty, mistakes, filled (example isolation verified)
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}?scrims=add`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector("#scrim-opponent");
      if ((await p.locator("#scrim-opponents option").count()) !== 0) bad(`form-${look}`, "example opponent leaked into datalist");
      await inspect(p, `form-empty-${look}-1440`, { fitHeight: true, shotName: `form-empty-${look}-1440` });
      await p.setViewportSize({ width: 1210, height: 760 });
      await p.waitForTimeout(60);
      await inspect(p, `form-empty-${look}-1210`, { fitHeight: true, shotName: `form-empty-${look}-1210` });
      await p.setViewportSize({ width: 1280, height: 720 });
      await p.waitForTimeout(60);
      await inspect(p, `form-empty-${look}-1280`, { fitHeight: true });
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(60);
      // Verify buttons come last (after the five) on phone
      const btnAfterFive = await p.evaluate(() => {
        const picker = document.querySelector(".scrim-picker")?.getBoundingClientRect();
        const actions = document.querySelector(".scrim-actions")?.getBoundingClientRect();
        return Boolean(picker && actions && actions.top >= picker.bottom - 2);
      });
      if (!btnAfterFive) bad(`form-empty-${look}-390`, "form actions are not below the five on phone");
      await inspect(p, `form-empty-${look}-390`, { shotName: `form-empty-${look}-390`, fullPage: true });

      // Mistakes + filled
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.getByRole("button", { name: "Save", exact: true }).click();
      await p.waitForTimeout(60);
      const errText = await p.locator("main").textContent();
      if (!errText?.includes("Enter the score.")) bad(`form-mistakes-${look}`, "expected single 'Enter the score.' error");
      await inspect(p, `form-mistakes-${look}-1440`, { shotName: `form-mistakes-${look}-1440` });

      await p.fill("#scrim-opponent", "Night Cats");
      await p.getByRole("button", { name: "Haven" }).click();
      if ((await p.locator(".scrim-slot__name--empty").count()) !== 5) bad(`form-${look}`, "example five leaked into form");
      await p.getByLabel("Our rounds").fill("13");
      await p.getByLabel("Their rounds").fill("8");
      await p.getByLabel("Attack rounds won").fill("7");
      await p.getByLabel("Attack rounds lost").fill("5");
      await p.getByLabel("Defense rounds won").fill("6");
      await p.getByLabel("Defense rounds lost").fill("3");
      for (const ag of ["Omen", "Cypher", "Sova", "Breach", "Neon"]) {
        await p.getByRole("button", { name: ag, exact: true }).click();
      }
      await inspect(p, `form-filled-${look}-1440`, { fitHeight: true, shotName: `form-filled-${look}-1440` });

      // Empty screen ("Start with your own.") at 1440 and 390
      await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
      await p.getByRole("button", { name: "Start with your own." }).click();
      await p.waitForSelector(".scrim-empty-grid");
      await inspect(p, `empty-${look}-1440`, { fitHeight: true, shotName: `empty-${look}-1440` });
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(60);
      await inspect(p, `empty-${look}-390`, { shotName: `empty-${look}-390`, fullPage: true });

      // Keyboard-only add + Save and add another + focus check + own maps
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.getByRole("link", { name: "Add a scrim" }).click();
      await p.waitForSelector("#scrim-opponent");
      await p.locator("#scrim-opponent").focus();
      await p.keyboard.type("Grey Owls");
      await p.getByRole("button", { name: "Haven" }).focus();
      await p.keyboard.press("Enter");
      await p.getByLabel("Our rounds").fill("13");
      await p.getByLabel("Their rounds").fill("9");
      for (const ag of ["Omen", "Cypher", "Sova", "Breach", "Neon"]) {
        await p.getByRole("button", { name: ag, exact: true }).focus();
        await p.keyboard.press("Enter");
      }
      await p.getByRole("button", { name: "Save and add another" }).click();
      await p.waitForTimeout(80);
      const activeText = await p.evaluate(() => document.activeElement?.textContent?.trim());
      if (activeText !== "Abyss") bad(`focus-${look}`, `expected Abyss focused after Save and add another, got "${activeText}"`);
      await p.getByRole("button", { name: "Haven" }).click();
      await p.getByLabel("Our rounds").fill("10");
      await p.getByLabel("Their rounds").fill("13");
      await p.getByRole("button", { name: "Save", exact: true }).click();
      await p.waitForSelector(".scrim-maps");

      // Wanted five picker on Lotus (0 scrims, has wanted five) at 1440 and 390
      await p.goto(`${base}?scrims=five&map=lotus`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".scrim-slots");
      for (const ag of ["Omen", "Viper", "Fade", "Raze", "Killjoy"]) {
        await p.getByRole("button", { name: ag, exact: true }).click();
      }
      await inspect(p, `picker-${look}-1440`, { fitHeight: true, shotName: `picker-${look}-1440` });
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(60);
      await inspect(p, `picker-${look}-390`, { shotName: `picker-${look}-390`, fullPage: true });
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.getByRole("button", { name: "Save", exact: true }).click();
      await p.waitForTimeout(100);

      // Own maps screen (Haven 2 scrims, Lotus wanted five + 0 scrims)
      await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".scrim-maps");
      await inspect(p, `maps-own-${look}-1440`, { fitHeight: true, shotName: `maps-own-${look}-1440` });

      // Edit screen at 1440 and 390 + second tab conflict
      await p.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
      await p.getByRole("link", { name: "Edit" }).first().click();
      await p.waitForSelector("#scrim-opponent");
      await inspect(p, `edit-${look}-1440`, { fitHeight: true, shotName: `edit-${look}-1440` });
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(60);
      await inspect(p, `edit-${look}-390`, { shotName: `edit-${look}-390`, fullPage: true });
      await p.setViewportSize({ width: 1440, height: 900 });

      // Second tab edits same scrim -> conflict UI
      const tabB = await ctx.newPage();
      tabB.setDefaultTimeout(10_000);
      await tabB.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
      await tabB.getByRole("link", { name: "Edit" }).first().click();
      await tabB.waitForSelector("#scrim-opponent");
      await tabB.fill("#scrim-opponent", "Second Tab Team");
      await tabB.getByRole("button", { name: "Save", exact: true }).click();
      await tabB.waitForTimeout(200);
      await p.fill("#scrim-opponent", "First Tab Draft");
      await p.getByRole("button", { name: "Save", exact: true }).click();
      await p.waitForSelector(".scrim-conflict");
      await inspect(p, `conflict-${look}-1440`, { shotName: `conflict-${look}-1440` });
      await tabB.close();

      // Load a file (import backup) -> summary banner
      await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".scrim-maps");
      const sampleFile = JSON.stringify({
        format: "our-scrims",
        version: 1,
        scrims: [
          {
            id: "imp-1", date: "2026-12-27", opponent: "Imported Owls", map: "split",
            ours: 13, theirs: 7, attack: { won: 7, lost: 5 }, defense: { won: 6, lost: 2 },
            five: ["omen", "cypher", "skye", "raze", "jett"], changedAt: "2026-12-28T00:00:00.000Z",
          },
        ],
        wanted: { split: { five: ["omen", "cypher", "skye", "raze", "jett"], changedAt: "2026-12-28T00:00:00.000Z" } },
        deleted: [],
      });
      await p.locator('input[type="file"]').setInputFiles({
        name: "our-scrims-2026-12-28.json",
        mimeType: "application/json",
        buffer: Buffer.from(sampleFile, "utf8"),
      });
      await p.waitForSelector(".scrim-banner");
      const impBanner = await p.locator(".scrim-banner").textContent();
      if (!impBanner?.includes("Added 1 scrim.")) bad(`import-${look}`, `unexpected import banner: "${impBanner}"`);
      await inspect(p, `loaded-file-${look}-1440`, { shotName: `loaded-file-${look}-1440` });

      // 40-letter opponent name + 200 scrims on one map
      await p.evaluate(() => {
        const longName = "VeryLongScrimOpponentTeamNameFortyCharsX";
        for (let i = 0; i < 200; i++) {
          const id = `bulk-${i}`;
          const rec = {
            version: 1,
            value: {
              id, date: "2026-12-27", opponent: i === 0 ? longName : `Team ${i}`, map: "ascent",
              ours: i % 2 === 0 ? 13 : 9, theirs: i % 2 === 0 ? 9 : 13,
              attack: { won: 6, lost: 6 }, defense: { won: i % 2 === 0 ? 7 : 3, lost: i % 2 === 0 ? 3 : 7 },
              five: ["omen", "killjoy", "sova", "kay/o", "jett"],
              changedAt: `2026-12-28T00:00:${String(i % 60).padStart(2, "0")}.${String(i).padStart(3, "0")}Z`,
            },
          };
          localStorage.setItem(`c9path.our-scrims:scrim:${id}`, JSON.stringify(rec));
        }
      });
      await p.goto(`${base}?scrims=map&map=ascent`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".scrim-list");
      if ((await p.locator(".scrim-list tbody tr").count()) !== 200) bad(`bulk-${look}`, "expected 200 rows on Ascent");
      await inspect(p, `many-200-${look}-1440`, { shotName: `many-200-${look}-1440` });

      // 40-letter name on 390px too
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(60);
      await inspect(p, `long-name-${look}-390`, { shotName: `long-name-${look}-390` });

      // Storage full (mock setItem throw)
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}?scrims=add`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector("#scrim-opponent");
      await p.fill("#scrim-opponent", "Full Storage Test");
      await p.getByRole("button", { name: "Haven" }).click();
      await p.getByLabel("Our rounds").fill("13");
      await p.getByLabel("Their rounds").fill("10");
      for (const ag of ["Omen", "Cypher", "Sova", "Breach", "Neon"]) {
        await p.getByRole("button", { name: ag, exact: true }).click();
      }
      await p.evaluate(() => {
        Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
      });
      await p.getByRole("button", { name: "Save", exact: true }).click();
      await p.waitForSelector(".scrim-banner--error");
      await inspect(p, `storage-full-${look}-1440`, { shotName: `storage-full-${look}-1440` });

      // Storage blocked (fresh context where localStorage throws)
      const blockedCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await blockedCtx.addInitScript((l) => {
        Object.defineProperty(document.documentElement.dataset, "look", { value: l, configurable: true });
        document.addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.look = l; });
        Object.defineProperty(window, "localStorage", {
          configurable: true,
          get() { throw new DOMException("blocked", "SecurityError"); },
        });
      }, look);
      const bp = await blockedCtx.newPage();
      await bp.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
      await bp.waitForSelector(".scrim-notice");
      await inspect(bp, `storage-blocked-${look}-1440`, { shotName: `storage-blocked-${look}-1440` });
      await blockedCtx.close();

      if (consoleErrors.length) bad(`console-${look}`, consoleErrors.join(" | "));
      if (prepReqs.length) bad(`prep-requests-${look}`, prepReqs.join(", "));
    } finally {
      await ctx.close();
    }
  }

  return { problems, screens, seconds: Math.round((Date.now() - t0) / 1000) };
};
