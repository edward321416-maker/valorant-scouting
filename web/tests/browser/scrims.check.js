// Browser check for the Our scrims screens (issue #52): white and black looks in parallel,
// isolated per-case error collection, blended contrast, 3:1 chosen frames, keyboard Tab walk,
// Back/Forward & transient form links, second-tab live updates & conflicts (scrim + wanted five),
// undo focus & "It is back already.", double-click guard, files, storage full/blocked, 200-row cap,
// phone 3-line cards, ring spacing, and 40-letter opponent names.
// Run with globalThis.PATH_BASE = "http://127.0.0.1:<port>" (and optional globalThis.SCRIM_SHOTS = "<dir>").
async (page) => {
  const origin = (globalThis.PATH_BASE || "http://127.0.0.1:5173").replace(/\/+$/, "");
  const base = `${origin}/path.html`;
  const shots = globalThis.SCRIM_SHOTS || null;
  const t0 = Date.now();
  const problems = [];
  let screens = 0;

  const bad = (where, msg) => problems.push(`${where}: ${msg}`);

  const waitImages = async (p, fullPage = false) => {
    await p.evaluate(async (all) => {
      await document.fonts.ready;
      const inView = (el) => {
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden") return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        return all || (r.bottom > 0 && r.top < window.innerHeight);
      };
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        if (all) {
          for (const img of document.querySelectorAll('img[loading="lazy"]')) img.loading = "eager";
        }
        const pendingFallback =
          [...document.querySelectorAll(".scrim-face--text")].some(inView) ||
          [...document.querySelectorAll(".map__pic")].some((el) => inView(el) && !el.querySelector("img"));
        const imgs = [...document.querySelectorAll("img")].filter(inView);
        if (!pendingFallback && imgs.every((img) => img.complete && img.naturalWidth > 0)) {
          await Promise.all(imgs.map((img) => img.decode().catch(() => {})));
          break;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
    }, fullPage);
  };

  const inspect = async (p, where, { fitHeight = false, shotName = null, fullPage = false, scrollBottom = false } = {}) => {
    screens++;
    if (scrollBottom) await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await waitImages(p, fullPage);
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
      const blend = (top, under) => {
        const a = top[3];
        return [
          Math.round(top[0] * a + under[0] * (1 - a)),
          Math.round(top[1] * a + under[1] * (1 - a)),
          Math.round(top[2] * a + under[2] * (1 - a)),
          1,
        ];
      };
      const lum = ([r, g, b]) => {
        const c = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
      };
      const ratio = (a, b) => {
        const l1 = lum(a), l2 = lum(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      // Blend every semi-transparent ancestor background over the real page background.
      const realBg = (el) => {
        const chain = [];
        let cur = el;
        while (cur && cur !== document.documentElement) {
          const bg = parse(getComputedStyle(cur).backgroundColor);
          if (bg && bg[3] > 0) chain.push(bg);
          cur = cur.parentElement;
        }
        let col = parse(getComputedStyle(document.documentElement).backgroundColor) || [255, 255, 255, 1];
        for (let i = chain.length - 1; i >= 0; i--) col = blend(chain[i], col);
        return col;
      };
      for (const el of document.querySelectorAll("main *, header *")) {
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || el.classList.contains("sr")) continue;
        const text = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
        if (!text) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        const fg = parse(style.color);
        const bg = realBg(el);
        if (!fg || !bg) continue;
        const r = ratio(fg, bg);
        const fs = parseFloat(style.fontSize);
        const bold = parseInt(style.fontWeight, 10) >= 700;
        const need = fs >= 24 || (fs >= 18.66 && bold) ? 3.0 : 4.5;
        if (r < need) errs.push(`low contrast ${r.toFixed(2)} < ${need} on "${text.slice(0, 30)}"`);
      }
      // Check chosen frames (map, slot, roster) reach >= 3.0 via their border or ink keyline shadow.
      for (const el of document.querySelectorAll(".scrim-map-btn--chosen, .scrim-slot--active, .scrim-roster__btn--picked")) {
        const st = getComputedStyle(el);
        const parentBg = realBg(el.parentElement || el);
        const borderCol = parse(st.borderTopColor);
        const shadowColors = [...(st.boxShadow || "").matchAll(/rgba?\(\d+,\s*\d+,\s*\d+(?:,\s*[\d.]+)?\)/g)].map((m) => parse(m[0])).filter(Boolean);
        const candidates = [borderCol, ...shadowColors].filter(Boolean);
        const best = Math.max(0, ...candidates.map((c) => ratio(c, parentBg)));
        if (best < 3.0) errs.push(`chosen frame contrast ${best.toFixed(2)} < 3.0 on ${el.className}`);
      }
      // Check adjacent ringed faces leave >= 2px gap between outer rings.
      for (const row of document.querySelectorAll(".scrim-five-inline")) {
        const rings = [...row.querySelectorAll(".scrim-face--ring")].map((el) => el.getBoundingClientRect());
        for (let i = 1; i < rings.length; i++) {
          const prev = rings[i - 1], cur = rings[i];
          if (Math.abs(prev.top - cur.top) < 6) {
            // Outer box-shadow is 1.5px on each side (3px combined).
            const gap = cur.left - prev.right - 3;
            if (gap < 1.9) errs.push(`ringed faces too close (${gap.toFixed(1)}px < 2px)`);
          }
        }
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

  const runLook = async (look) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((l) => { localStorage.setItem("opponent-scout:look", l); }, look);
    const p = await ctx.newPage();
    p.setDefaultTimeout(10_000);
    const consoleErrors = [];
    const prepReqs = [];
    p.on("console", (m) => { if (m.type() === "error" && p.url().includes("scrims=")) consoleErrors.push(m.text()); });
    p.on("pageerror", (e) => consoleErrors.push(e.message));
    p.on("request", (req) => { if (p.url().includes("scrims=") && req.url().includes("/prep-data/")) prepReqs.push(req.url()); });

    const runCase = async (name, fn) => {
      try { await fn(); } catch (e) { bad(`${look}/${name}`, e.message.split("\n")[0]); }
    };

    try {
      await runCase("opponents-and-teams-bar", async () => {
        await p.goto(base, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".title");
        await inspect(p, `opponents-${look}-1440`, { fitHeight: true, shotName: `opponents-after-${look}-1440` });
        // S-20: ?teams= bar at 390
        await p.setViewportSize({ width: 390, height: 844 });
        await p.goto(`${base}?teams=`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".bar__scrims");
        await inspect(p, `teams-bar-${look}-390`, { shotName: `bar-teams-after-${look}-390` });
        await p.setViewportSize({ width: 1440, height: 900 });
      });

      await runCase("example-maps-and-phone", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await clearScrims(p);
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.waitForSelector(".scrim-maps");
        // E1: no Save a copy on example; E2: no retry hint on screen
        const text = await p.locator("main").textContent();
        if (!text?.includes("46 example scrims")) bad(`${look}/example`, "missing '46 example scrims'");
        if (text?.includes("Save a copy to a file")) bad(`${look}/example`, "Save a copy shown on example");
        if (text?.includes("If you closed the page")) bad(`${look}/example`, "load retry hint still on screen");
        await inspect(p, `maps-example-${look}-1440`, { fitHeight: true, shotName: `maps-example-${look}-1440` });
        await p.setViewportSize({ width: 1210, height: 760 });
        await p.waitForTimeout(50);
        await inspect(p, `maps-example-${look}-1210`, { fitHeight: true, shotName: `maps-example-${look}-1210` });
        await p.setViewportSize({ width: 1280, height: 720 });
        await p.waitForTimeout(50);
        await inspect(p, `maps-example-${look}-1280`, { fitHeight: true });
        await p.setViewportSize({ width: 390, height: 844 });
        await p.waitForTimeout(50);
        // E5: five faces in one row, None chosen not bold
        const phoneCheck = await p.evaluate(() => {
          const faces = [...document.querySelectorAll(".scrim-maps tbody tr:first-child .scrim-maps__phone-five .scrim-face")];
          const oneRow = faces.length === 5 && faces.every((f) => Math.abs(f.getBoundingClientRect().top - faces[0].getBoundingClientRect().top) < 3);
          const noneEl = [...document.querySelectorAll(".scrim-maps__phone-five .quiet")].find((e) => e.textContent?.includes("None chosen"));
          const noneSoft = noneEl ? parseInt(getComputedStyle(noneEl).fontWeight, 10) < 600 : false;
          return { oneRow, noneSoft };
        });
        if (!phoneCheck.oneRow) bad(`${look}/phone-maps`, "five faces not in one row");
        if (!phoneCheck.noneSoft) bad(`${look}/phone-maps`, "'None chosen' is bold");
        await inspect(p, `maps-example-${look}-390`, { shotName: `maps-example-${look}-390`, fullPage: true });
        await p.setViewportSize({ width: 1440, height: 900 });
      });

      await runCase("example-one-map-and-by-date", async () => {
        await p.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".scrim-list");
        // E4: fits 1440x900, 1210x760, 1280x720 without scrolling
        await inspect(p, `map-${look}-1440`, { fitHeight: true, shotName: `map-${look}-1440` });
        await p.setViewportSize({ width: 1210, height: 760 });
        await p.waitForTimeout(50);
        await inspect(p, `map-${look}-1210`, { fitHeight: true, shotName: `map-${look}-1210` });
        await p.setViewportSize({ width: 1280, height: 720 });
        await p.waitForTimeout(50);
        await inspect(p, `map-${look}-1280`, { fitHeight: true });
        await p.setViewportSize({ width: 390, height: 844 });
        await p.waitForTimeout(50);
        // E6: phone third line has "Attack ... · Defense ..." and "Different five"
        const metaText = await p.locator(".scrim-list tbody tr").nth(5).locator(".scrim-list__meta").textContent();
        if (!metaText?.includes("Attack") || !metaText?.includes("Defense") || !metaText?.includes("Different five")) {
          bad(`${look}/phone-list`, `unexpected phone meta line: "${metaText}"`);
        }
        await inspect(p, `map-${look}-390`, { shotName: `map-${look}-390`, fullPage: true });
        await p.setViewportSize({ width: 1440, height: 900 });

        await p.goto(`${base}?scrims=all`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".scrim-list");
        await inspect(p, `all-${look}-1440`, { shotName: `all-${look}-1440` });
        await p.setViewportSize({ width: 390, height: 844 });
        await p.waitForTimeout(50);
        await inspect(p, `all-${look}-390`, { shotName: `all-${look}-390` });
        await p.setViewportSize({ width: 1440, height: 900 });
      });

      await runCase("form-empty-mistakes-filled-and-a11y", async () => {
        await p.goto(`${base}?scrims=add`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector("#scrim-opponent");
        if ((await p.locator("#scrim-opponents option").count()) !== 0) bad(`${look}/form`, "example opponent leaked");
        await inspect(p, `form-empty-${look}-1440`, { fitHeight: true, shotName: `form-empty-${look}-1440` });
        await p.setViewportSize({ width: 1210, height: 760 });
        await p.waitForTimeout(50);
        await inspect(p, `form-empty-${look}-1210`, { fitHeight: true, shotName: `form-empty-${look}-1210` });
        await p.setViewportSize({ width: 1280, height: 720 });
        await p.waitForTimeout(50);
        await inspect(p, `form-empty-${look}-1280`, { fitHeight: true });
        await p.setViewportSize({ width: 390, height: 844 });
        await p.waitForTimeout(50);
        await inspect(p, `form-empty-${look}-390`, { shotName: `form-empty-${look}-390`, fullPage: true });
        await p.setViewportSize({ width: 1440, height: 900 });

        await p.getByRole("button", { name: "Save", exact: true }).click();
        await p.waitForTimeout(60);
        // E10 (S-18): aria-describedby + aria-invalid on offending fields
        const oppDesc = await p.locator("#scrim-opponent").getAttribute("aria-describedby");
        const oppInv = await p.locator("#scrim-opponent").getAttribute("aria-invalid");
        if (oppDesc !== "scrim-err-opponent" || oppInv !== "true") bad(`${look}/a11y`, `opponent missing aria-describedby/invalid: ${oppDesc}/${oppInv}`);
        await inspect(p, `form-mistakes-${look}-1440`, { shotName: `form-mistakes-${look}-1440` });

        await p.fill("#scrim-opponent", "Night Cats");
        await p.getByRole("button", { name: "Haven" }).click();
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
      });

      await runCase("empty-screen-and-keyboard-tab-add", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await p.getByRole("button", { name: "Start with your own." }).click();
        await p.waitForSelector(".scrim-empty-grid");
        await inspect(p, `empty-${look}-1440`, { fitHeight: true, shotName: `empty-${look}-1440` });
        await p.setViewportSize({ width: 390, height: 844 });
        await p.waitForTimeout(50);
        await inspect(p, `empty-${look}-390`, { shotName: `empty-${look}-390`, fullPage: true });
        await p.setViewportSize({ width: 1440, height: 900 });

        // D6 (S-13): picker opened from empty screen returns to all maps
        await p.locator(".scrim-empty-grid a", { hasText: "Lotus" }).click();
        await p.waitForSelector(".scrim-slots");
        for (const ag of ["Omen", "Viper", "Fade", "Raze", "Killjoy"]) {
          await p.getByRole("button", { name: ag, exact: true }).click();
        }
        await inspect(p, `picker-${look}-1440`, { fitHeight: true, shotName: `picker-${look}-1440` });
        await p.setViewportSize({ width: 390, height: 844 });
        await p.waitForTimeout(50);
        await inspect(p, `picker-${look}-390`, { shotName: `picker-${look}-390`, fullPage: true });
        await p.setViewportSize({ width: 1440, height: 900 });
        await p.getByRole("button", { name: "Save", exact: true }).click();
        await p.waitForSelector(".scrim-maps");
        if (!p.url().endsWith("?scrims=")) bad(`${look}/D6-empty-picker`, `expected return to ?scrims=, got ${p.url()}`);

        // Real Tab walk through Add form + visible focus check (<input type="date"> has internal segment Tab stops)
        await p.getByRole("link", { name: "Add a scrim" }).click();
        await p.waitForSelector("#scrim-date");
        await p.locator("#scrim-date").focus();
        let hitOpp = false;
        for (let i = 0; i < 6; i++) {
          await p.keyboard.press("Tab");
          if ((await p.evaluate(() => document.activeElement?.id)) === "scrim-opponent") { hitOpp = true; break; }
        }
        if (!hitOpp) bad(`${look}/keyboard`, "Tab from date never reached opponent input");
        await p.keyboard.type("Grey Owls");
        // Tab through maps until Haven is focused and press Enter
        let hitHaven = false;
        for (let i = 0; i < 16; i++) {
          await p.keyboard.press("Tab");
          const cur = await p.evaluate(() => ({
            text: document.activeElement?.textContent?.trim(),
            outline: getComputedStyle(document.activeElement).outlineStyle,
          }));
          if (cur.text === "Haven") {
            if (cur.outline === "none") bad(`${look}/keyboard`, "no visible focus outline on Haven map button");
            await p.keyboard.press("Enter");
            hitHaven = true;
            break;
          }
        }
        if (!hitHaven) bad(`${look}/keyboard`, "Tab never reached Haven map button");
        await p.getByLabel("Our rounds").fill("13");
        await p.getByLabel("Their rounds").fill("9");
        for (const ag of ["Omen", "Cypher", "Sova", "Breach", "Neon"]) {
          await p.getByRole("button", { name: ag, exact: true }).click();
        }
        // D7: Save and add another focuses first map (Abyss), and a second click within 500ms does not show mistakes
        const addAnotherBtn = p.getByRole("button", { name: "Save and add another" });
        await addAnotherBtn.click();
        await p.waitForTimeout(80);
        const activeAfter = await p.evaluate(() => document.activeElement?.textContent?.trim());
        if (activeAfter !== "Abyss") bad(`${look}/focus`, `expected Abyss focused, got "${activeAfter}"`);
        await addAnotherBtn.click();
        await p.waitForTimeout(80);
        if ((await p.locator(".scrim-err").count()) > 0) bad(`${look}/D7-add-another`, "double click on Save and add another showed mistakes");

        // Save second scrim on Haven (double click on Save must store only 1 copy -> total 2 on Haven)
        await p.getByRole("button", { name: "Haven" }).click();
        await p.getByLabel("Our rounds").fill("10");
        await p.getByLabel("Their rounds").fill("13");
        const saveBtn = p.getByRole("button", { name: "Save", exact: true });
        await Promise.all([saveBtn.click(), saveBtn.click()]);
        await p.waitForSelector(".scrim-maps");
        await inspect(p, `maps-own-${look}-1440`, { fitHeight: true, shotName: `maps-own-${look}-1440` });

        // Bug 3: banner clears on next step
        if ((await p.locator(".scrim-banner").count()) === 0) bad(`${look}/Bug3`, "Saved. banner missing");
        await p.getByRole("link", { name: /Haven/ }).click();
        await p.waitForSelector(".scrim-list");
        if ((await p.locator(".scrim-banner").count()) !== 0) bad(`${look}/Bug3`, "Saved. banner did not clear on next step");
        if ((await p.locator(".scrim-list tbody tr").count()) !== 2) bad(`${look}/D7-save`, `expected 2 rows on Haven, got ${await p.locator(".scrim-list tbody tr").count()}`);
      });

      await runCase("nav-leaveFor-crumb-reload-and-back-forward", async () => {
        // D4 (S-4): leaving Add form via crumb "Our scrims" leaves no form step in Back
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await p.getByRole("link", { name: /Haven/ }).click();
        await p.waitForSelector(".scrim-list");
        await p.getByRole("link", { name: /Add a scrim/ }).click();
        await p.waitForSelector("#scrim-opponent");
        await p.locator(".crumb a", { hasText: "Our scrims" }).click();
        await p.waitForSelector(".scrim-maps");
        await p.goBack();
        await p.waitForTimeout(100);
        if (p.url().includes("scrims=add")) bad(`${look}/D4-crumb`, `Back opened old form: ${p.url()}`);

        // D6 (S-14): reload inside ?scrims=add&map=haven -> Cancel returns to Haven
        await p.goto(`${base}?scrims=add&map=haven`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector("#scrim-opponent");
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.waitForSelector("#scrim-opponent");
        await p.getByRole("button", { name: "Cancel" }).click();
        await p.waitForSelector(".scrim-list");
        if (!p.url().includes("scrims=map&map=haven")) bad(`${look}/D6-reload`, `Cancel after reload went to ${p.url()}`);
      });

      await runCase("second-tab-live-conflicts-undo-and-focus", async () => {
        const tabB = await ctx.newPage();
        tabB.setDefaultTimeout(10_000);
        try {
          // Live update: tab B adds a scrim -> tab A's open Haven list shows 3 rows without reload
          await p.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
          await p.waitForSelector(".scrim-list");
          await tabB.goto(`${base}?scrims=add&map=haven`, { waitUntil: "domcontentloaded" });
          await tabB.fill("#scrim-opponent", "Live Tab Cats");
          await tabB.getByLabel("Our rounds").fill("13");
          await tabB.getByLabel("Their rounds").fill("11");
          await tabB.getByRole("button", { name: "Save", exact: true }).click();
          await p.waitForFunction(() => document.querySelectorAll(".scrim-list tbody tr").length === 3, null, { timeout: 3000 });

          // Edit screen shots at 1440 and 390
          await p.getByRole("link", { name: /^Edit/ }).first().click();
          await p.waitForSelector("#scrim-opponent");
          await inspect(p, `edit-${look}-1440`, { fitHeight: true, shotName: `edit-${look}-1440` });
          await p.setViewportSize({ width: 390, height: 844 });
          await p.waitForTimeout(50);
          await inspect(p, `edit-${look}-390`, { shotName: `edit-${look}-390`, fullPage: true });
          await p.setViewportSize({ width: 1440, height: 900 });

          // D1 (S-10): changed-elsewhere -> then B changes again -> Save mine shows "changed once more"
          await tabB.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
          await tabB.getByRole("link", { name: /^Edit/ }).first().click();
          await tabB.waitForSelector("#scrim-opponent");
          await tabB.fill("#scrim-opponent", "Tab B First");
          await tabB.getByRole("button", { name: "Save", exact: true }).click();
          await tabB.waitForSelector(".scrim-banner");
          await p.fill("#scrim-opponent", "Tab A Draft");
          await p.getByRole("button", { name: "Save", exact: true }).click();
          await p.waitForSelector(".scrim-conflict");
          const c1 = await p.locator(".scrim-conflict").textContent();
          if (!c1?.includes("What is saved now:")) bad(`${look}/E3`, `conflict missing 'What is saved now:': "${c1}"`);
          await inspect(p, `conflict-${look}-1440`, { shotName: `conflict-${look}-1440` });

          await tabB.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
          await tabB.getByRole("link", { name: /^Edit/ }).first().click();
          await tabB.waitForSelector("#scrim-opponent");
          await tabB.fill("#scrim-opponent", "Tab B Second");
          await tabB.getByRole("button", { name: "Save", exact: true }).click();
          await tabB.waitForSelector(".scrim-banner");
          await p.getByRole("button", { name: "Save mine" }).click();
          await p.waitForTimeout(120);
          const c2 = await p.locator(".scrim-conflict").textContent();
          if (!c2?.includes("This scrim was changed once more in another tab.")) bad(`${look}/D1-again`, `expected 'changed once more', got "${c2}"`);
          await inspect(p, `conflict-again-${look}-1440`, { shotName: `conflict-again-${look}-1440` });

          // D1 (S-1) + Bug 2: delete in B keeps edit form open; B undoes; A clicks Save -> deleted-elsewhere? No, first A sees deleted-elsewhere, then B undoes, then A clicks Save it again -> switches to changed conflict without duplicating!
          await p.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
          await p.getByRole("link", { name: /^Edit/ }).first().click();
          await p.waitForSelector("#scrim-opponent");
          await p.fill("#scrim-opponent", "Draft Before Delete");
          await tabB.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
          await tabB.getByRole("link", { name: /^Edit/ }).first().click();
          await tabB.waitForSelector("#scrim-opponent");
          await tabB.getByRole("button", { name: "Delete this scrim" }).click();
          await tabB.waitForSelector(".scrim-banner");
          // D10: banner names deleted scrim
          const delTxt = await tabB.locator(".scrim-banner").textContent();
          if (!delTxt?.includes("Deleted:") || !delTxt?.includes("vs ")) bad(`${look}/D10`, `unexpected delete banner: "${delTxt}"`);
          await p.waitForTimeout(200);
          if (!p.url().includes("scrims=edit") || (await p.locator("#scrim-opponent").inputValue()) !== "Draft Before Delete") {
            bad(`${look}/Bug2`, "edit form closed or lost draft on delete elsewhere");
          }
          await p.getByRole("button", { name: "Save", exact: true }).click();
          await p.waitForSelector(".scrim-conflict");
          // Now B clicks Undo (D5 focus check on B too!)
          await tabB.getByRole("button", { name: "Undo" }).click();
          await tabB.waitForTimeout(150);
          const focusAfterUndo = await tabB.evaluate(() => document.activeElement?.tagName);
          if (focusAfterUndo !== "H1") bad(`${look}/D5-undo-focus`, `focus after Undo was ${focusAfterUndo}, expected H1`);
          // Now A clicks "Save it again" -> must switch to changed conflict, NOT duplicate!
          await p.getByRole("button", { name: "Save it again" }).click();
          await p.waitForTimeout(120);
          const c3 = await p.locator(".scrim-conflict").textContent();
          if (!c3?.includes("What is saved now:")) bad(`${look}/D1-save-again`, `Save it again did not switch to changed conflict: "${c3}"`);

          // D2 (S-2): wanted five conflict in picker
          await p.goto(`${base}?scrims=five&map=lotus`, { waitUntil: "domcontentloaded" });
          await p.waitForSelector(".scrim-slots");
          await tabB.goto(`${base}?scrims=five&map=lotus`, { waitUntil: "domcontentloaded" });
          await tabB.waitForSelector(".scrim-slots");
          await tabB.getByRole("button", { name: "Astra", exact: true }).click();
          await tabB.getByRole("button", { name: "Save", exact: true }).click();
          await tabB.waitForSelector(".scrim-banner");
          await p.getByRole("button", { name: "Jett", exact: true }).click();
          await p.getByRole("button", { name: "Save", exact: true }).click();
          await p.waitForSelector(".scrim-conflict");
          const cf = await p.locator(".scrim-conflict").textContent();
          if (!cf?.includes("The five we want on Lotus was changed in another tab.") || !cf?.includes("What is saved now:")) {
            bad(`${look}/D2-five-conflict`, `unexpected five conflict: "${cf}"`);
          }
          await inspect(p, `conflict-five-${look}-1440`, { shotName: `conflict-five-${look}-1440` });

          // D3 (S-3): delete in A, B imports newer copy of same scrim, A clicks Undo -> "It is back already."
          await p.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
          await p.getByRole("link", { name: /^Edit/ }).first().click();
          await p.waitForSelector("#scrim-opponent");
          const editId = new URL(p.url()).searchParams.get("id");
          await p.getByRole("button", { name: "Delete this scrim" }).click();
          await p.waitForSelector(".scrim-banner");
          await tabB.evaluate((id) => {
            const key = `c9path.our-scrims:scrim:${id}`;
            const delKey = `c9path.our-scrims:deleted:${id}`;
            const futureTs = new Date(Date.now() + 60_000).toISOString();
            localStorage.setItem(key, JSON.stringify({
              version: 1,
              value: { id, date: "2026-12-27", opponent: "Revived Cats", map: "haven", ours: 13, theirs: 9, five: ["omen", "cypher", "sova", "breach", "neon"], changedAt: futureTs },
            }));
            localStorage.removeItem(delKey);
          }, editId);
          await p.getByRole("button", { name: "Undo" }).click();
          await p.waitForTimeout(120);
          const undoTxt = await p.locator(".scrim-banner").textContent();
          if (!undoTxt?.includes("It is back already.")) bad(`${look}/D3-undo-back`, `expected 'It is back already.', got "${undoTxt}"`);
        } finally {
          await tabB.close();
        }
      });

      await runCase("files-200-cap-and-40-char-name", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".scrim-maps");
        const sampleFile = JSON.stringify({
          format: "our-scrims",
          version: 1,
          scrims: [{
            id: "imp-1", date: "2026-12-27", opponent: "Imported Owls", map: "split",
            ours: 13, theirs: 7, attack: { won: 7, lost: 5 }, defense: { won: 6, lost: 2 },
            five: ["omen", "cypher", "skye", "raze", "jett"], changedAt: "2026-12-28T00:00:00.000Z",
          }],
          wanted: { split: { five: ["omen", "cypher", "skye", "raze", "jett"], changedAt: "2026-12-28T00:00:00.000Z" } },
          deleted: [],
        });
        await p.locator('input[type="file"]').setInputFiles({
          name: "our-scrims-2026-12-28.json",
          mimeType: "application/json",
          buffer: Buffer.from(sampleFile, "utf8"),
        });
        await p.waitForSelector(".scrim-banner");
        await inspect(p, `loaded-file-${look}-1440`, { shotName: `loaded-file-${look}-1440` });

        // 220 scrims on Ascent + 40-letter opponent name at the top (newest)
        const longName = "VeryLongScrimOpponentTeamNameFortyCharsX";
        await p.evaluate((ln) => {
          for (let i = 0; i < 220; i++) {
            const id = `bulk-${i}`;
            const rec = {
              version: 1,
              value: {
                id, date: "2026-12-27", opponent: i === 219 ? ln : `Team ${i}`, map: "ascent",
                ours: i % 2 === 0 ? 13 : 9, theirs: i % 2 === 0 ? 9 : 13,
                attack: { won: 6, lost: 6 }, defense: { won: i % 2 === 0 ? 7 : 3, lost: i % 2 === 0 ? 3 : 7 },
                five: ["omen", "killjoy", "sova", "kay/o", "jett"],
                changedAt: `2026-12-28T00:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000Z`,
              },
            };
            localStorage.setItem(`c9path.our-scrims:scrim:${id}`, JSON.stringify(rec));
          }
        }, longName);

        // E9: Ascent shows 200 rows + "Show all 220 scrims"
        await p.goto(`${base}?scrims=map&map=ascent`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".scrim-list");
        if ((await p.locator(".scrim-list tbody tr").count()) !== 200) bad(`${look}/E9-cap`, `expected 200 rows, got ${await p.locator(".scrim-list tbody tr").count()}`);
        const hasLong1440 = await p.evaluate((ln) => {
          const cell = [...document.querySelectorAll(".scrim-list__opp")].find((e) => e.textContent?.trim() === ln);
          return Boolean(cell && cell.scrollWidth <= cell.clientWidth + 2);
        }, longName);
        if (!hasLong1440) bad(`${look}/long-name-1440`, "40-letter name missing or clipped at 1440");
        await inspect(p, `many-200-${look}-1440`, { shotName: `many-200-${look}-1440` });

        // By date with >200 scrims (scroll to bottom to show "Show all ..." button)
        await p.goto(`${base}?scrims=all`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".scrim-more button");
        await inspect(p, `all-over200-${look}-1440`, { shotName: `all-over200-${look}-1440`, scrollBottom: true });
        await p.locator(".scrim-more button").click();
        await p.waitForTimeout(80);
        if ((await p.locator(".scrim-list tbody tr").count()) <= 200) bad(`${look}/E9-expand`, "Show all button did not expand list");

        // 40-letter name at 390px, scrolled directly to the long name
        await p.setViewportSize({ width: 390, height: 844 });
        await p.goto(`${base}?scrims=map&map=ascent`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".scrim-list");
        const longOk390 = await p.evaluate((ln) => {
          const cell = [...document.querySelectorAll(".scrim-list__opp")].find((e) => e.textContent?.trim() === ln);
          if (!cell) return false;
          cell.scrollIntoView({ block: "center" });
          return cell.scrollWidth <= cell.clientWidth + 2;
        }, longName);
        if (!longOk390) bad(`${look}/long-name-390`, "40-letter name missing or clipped at 390");
        await inspect(p, `long-name-${look}-390`, { shotName: `long-name-${look}-390` });
        await p.setViewportSize({ width: 1440, height: 900 });
      });

      await runCase("storage-full", async () => {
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
        const msg = await p.locator(".scrim-banner--error").textContent();
        const kept = await p.locator("#scrim-opponent").inputValue();
        if (!msg?.includes("This browser has no room left")) bad(`${look}/storage-full`, `wrong message: "${msg}"`);
        if (kept !== "Full Storage Test") bad(`${look}/storage-full`, `typed opponent lost: "${kept}"`);
        await inspect(p, `storage-full-${look}-1440`, { shotName: `storage-full-${look}-1440` });
      });

      await runCase("storage-blocked", async () => {
        // S-6 fix: redefine ONLY localStorage (no document.documentElement access in initScript!), use colorScheme for look.
        const blockedCtx = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          colorScheme: look === "black" ? "dark" : "light",
        });
        await blockedCtx.addInitScript(() => {
          Object.defineProperty(window, "localStorage", {
            configurable: true,
            get() { throw new DOMException("blocked", "SecurityError"); },
          });
        });
        const bp = await blockedCtx.newPage();
        bp.setDefaultTimeout(10_000);
        try {
          await bp.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
          await bp.waitForSelector(".scrim-notice");
          const notice = await bp.locator(".scrim-notice").textContent();
          if (!notice?.includes("This browser does not allow saving here.")) bad(`${look}/storage-blocked`, `wrong notice: "${notice}"`);
          await inspect(bp, `storage-blocked-${look}-1440`, { shotName: `storage-blocked-${look}-1440` });

          await bp.goto(`${base}?scrims=add`, { waitUntil: "domcontentloaded" });
          await bp.waitForSelector("#scrim-opponent");
          await bp.fill("#scrim-opponent", "Blocked Storage Cats");
          await bp.getByRole("button", { name: "Haven" }).click();
          await bp.getByLabel("Our rounds").fill("13");
          await bp.getByLabel("Their rounds").fill("10");
          for (const ag of ["Omen", "Cypher", "Sova", "Breach", "Neon"]) {
            await bp.getByRole("button", { name: ag, exact: true }).click();
          }
          await bp.getByRole("button", { name: "Save", exact: true }).click();
          await bp.waitForSelector(".scrim-banner--error");
          const err = await bp.locator(".scrim-banner--error").textContent();
          const kept = await bp.locator("#scrim-opponent").inputValue();
          if (!err?.includes("This browser does not allow saving here.")) bad(`${look}/storage-blocked-form`, `wrong form error: "${err}"`);
          if (kept !== "Blocked Storage Cats") bad(`${look}/storage-blocked-form`, `typed opponent lost: "${kept}"`);
        } finally {
          await blockedCtx.close();
        }
      });

      if (consoleErrors.length) bad(`console-${look}`, consoleErrors.join(" | "));
      if (prepReqs.length) bad(`prep-requests-${look}`, prepReqs.join(", "));
    } finally {
      await ctx.close();
    }
  };

  await Promise.all(["white", "black"].map(runLook));
  return { problems, screens, seconds: Math.round((Date.now() - t0) / 1000) };
};
