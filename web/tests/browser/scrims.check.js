// Browser check for the Our scrims screens (issue #52): white and black looks in parallel,
// isolated per-case error collection, blended contrast, 3:1 chosen frames, full keyboard Tab+Enter walk,
// Back/Forward after Save, Delete, crumb and bar links, separate second-tab cases with clear step messages,
// conflict headline stability on repeat Save, double "Saved." live announcements, five-group aria,
// aligned label/legend lefts, files, storage full/blocked, 200-row cap, and 40-letter names.
// Phone (390px) checks stay in this file and run only when globalThis.SCRIM_PHONE = true.
// Run with globalThis.PATH_BASE = "http://127.0.0.1:<port>" (and optional globalThis.PATH_CAPTURE = captureRun(scratchDirectory)).
async (page) => {
  const origin = (globalThis.PATH_BASE || "http://127.0.0.1:5173").replace(/\/+$/, "");
  const base = `${origin}/path.html`;
  const shots = globalThis.PATH_CAPTURE || null;
  const phone = Boolean(globalThis.SCRIM_PHONE);
  const t0 = Date.now();
  const problems = [];
  let screens = 0;

  const bad = (where, msg) => problems.push(`${where}: ${msg}`);

  const waitStep = async (fn, msg) => {
    try {
      return await fn();
    } catch {
      throw new Error(msg);
    }
  };

  const poll = async (p, predicate, arg, step) => {
    // Evaluate from Node so background tabs do not need animation frames or timers.
    const deadline = Date.now() + 10_000;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(step)), 10_000);
    });
    try {
      do {
        const ready = await Promise.race([timeout, p.evaluate(predicate, arg).catch((e) => {
          if (!/Execution context was destroyed|Cannot find context/.test(e.message)) throw e;
          return false;
        })]);
        if (ready) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      } while (Date.now() < deadline);
      throw new Error(step);
    } finally {
      clearTimeout(timer);
    }
  };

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
      for (const el of document.querySelectorAll(".scrim-map-btn--chosen, .scrim-slot--active, .scrim-roster__btn--picked")) {
        const st = getComputedStyle(el);
        const parentBg = realBg(el.parentElement || el);
        const borderCol = parse(st.borderTopColor);
        const shadowColors = [...(st.boxShadow || "").matchAll(/rgba?\(\d+,\s*\d+,\s*\d+(?:,\s*[\d.]+)?\)/g)].map((m) => parse(m[0])).filter(Boolean);
        const candidates = [borderCol, ...shadowColors].filter(Boolean);
        const best = Math.max(0, ...candidates.map((c) => ratio(c, parentBg)));
        if (best < 3.0) errs.push(`chosen frame contrast ${best.toFixed(2)} < 3.0 on ${el.className}`);
      }
      for (const row of document.querySelectorAll(".scrim-five-inline")) {
        const rings = [...row.querySelectorAll(".scrim-face--ring")].map((el) => el.getBoundingClientRect());
        for (let i = 1; i < rings.length; i++) {
          const prev = rings[i - 1], cur = rings[i];
          if (Math.abs(prev.top - cur.top) < 6) {
            const gap = cur.left - prev.right - 3;
            if (gap < 1.9) errs.push(`ringed faces too close (${gap.toFixed(1)}px < 2px)`);
          }
        }
      }
      return errs;
    }, fitHeight);
    for (const e of res) bad(where, e);
    if (shots && shotName) {
      await shots(p, `${shotName}.png`, { fullPage });
    }
  };

  const browser = page.context().browser();
  const clearScrims = async (p) => {
    await p.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith("c9path.our-scrims:")) localStorage.removeItem(k);
    });
  };
  const seedOwn = async (p, scrims, wanted = {}) => {
    await p.evaluate(({ scrims: list, wanted: w }) => {
      for (const k of Object.keys(localStorage)) if (k.startsWith("c9path.our-scrims:")) localStorage.removeItem(k);
      localStorage.setItem("c9path.our-scrims:started", JSON.stringify({ version: 1, value: true }));
      for (const s of list) {
        localStorage.setItem(`c9path.our-scrims:scrim:${s.id}`, JSON.stringify({ version: 1, value: s }));
      }
      for (const [m, entry] of Object.entries(w)) {
        localStorage.setItem(`c9path.our-scrims:wanted:${m}`, JSON.stringify({ version: 1, value: entry }));
      }
    }, { scrims, wanted });
  };
  const havenBase = (id, opponent = "Night Cats", changedAt = "2026-12-28T00:00:00.000Z") => ({
    id,
    date: "2026-12-27",
    opponent,
    map: "haven",
    ours: 13,
    theirs: 10,
    attack: { won: 7, lost: 5 },
    defense: { won: 6, lost: 5 },
    five: ["omen", "cypher", "sova", "breach", "neon"],
    changedAt,
  });

  const runLook = async (look) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((l) => { localStorage.setItem("opponent-scout:look", l); }, look);
    const p = await ctx.newPage();
    p.setDefaultTimeout(10_000);
    const consoleErrors = [];
    const prepReqs = [];
    const OPTIONAL_ART = /\/prep-data\/art\/[a-z]+\.webp$/;
    p.on("console", (m) => {
      const from = m.location()?.url ?? "";
      if (m.type() === "error" && !(OPTIONAL_ART.test(from) && m.text().includes("404"))) {
        consoleErrors.push(from ? `${m.text()} (${from})` : m.text());
      }
    });
    p.on("pageerror", (e) => consoleErrors.push(e.message));
    p.on("request", (req) => { if (p.url().includes("scrims=") && req.url().includes("/prep-data/")) prepReqs.push(req.url()); });

    const runCase = async (name, fn) => {
      try { await fn(); } catch (e) {
        // The first line says what timed out, the last one what Playwright was waiting for.
        const lines = e.message.split("\n").map((l) => l.replace(/\u001b\[\d+m/g, "").trim()).filter(Boolean);
        bad(`${look}/${name}`, lines.length > 1 ? `${lines[0]} (last: ${lines.at(-1)})` : lines[0]);
      }
    };

    try {
      await runCase("opponents-and-teams-bar", async () => {
        await p.goto(base, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".title"), "Opponents screen did not render title");
        await inspect(p, `opponents-${look}-1440`, { fitHeight: true, shotName: `opponents-after-${look}-1440` });
        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.goto(`${base}?teams=`, { waitUntil: "domcontentloaded" });
          await waitStep(() => p.waitForSelector(".bar__scrims"), "Teams screen missing Our scrims bar link at 390");
          await inspect(p, `teams-bar-${look}-390`, { shotName: `bar-teams-after-${look}-390` });
          await p.setViewportSize({ width: 1440, height: 900 });
        }
      });

      await runCase("example-maps", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await clearScrims(p);
        await p.reload({ waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-maps"), "All maps example table did not appear");
        const text = await p.locator("main").textContent();
        if (!text?.includes("64 example scrims")) bad(`${look}/example`, "missing '64 example scrims'");
        if (text?.includes("Save a copy to a file")) bad(`${look}/example`, "Save a copy shown on example");
        if (text?.includes("If you closed the page")) bad(`${look}/example`, "load retry hint still on screen");
        await inspect(p, `maps-example-${look}-1440`, { fitHeight: true, shotName: `maps-example-${look}-1440` });
        await p.setViewportSize({ width: 1210, height: 760 });
        await p.waitForTimeout(50);
        await inspect(p, `maps-example-${look}-1210`, { fitHeight: true, shotName: `maps-example-${look}-1210` });
        await p.setViewportSize({ width: 1280, height: 720 });
        await p.waitForTimeout(50);
        await inspect(p, `maps-example-${look}-1280`, { fitHeight: true });
        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.waitForTimeout(50);
          const phoneCheck = await p.evaluate(() => {
            const faces = [...document.querySelectorAll(".scrim-maps tbody tr:first-child .scrim-maps__phone-five .scrim-face")];
            const oneRow = faces.length === 5 && faces.every((f) => Math.abs(f.getBoundingClientRect().top - faces[0].getBoundingClientRect().top) < 3);
            return { oneRow };
          });
          if (!phoneCheck.oneRow) bad(`${look}/phone-maps`, "five faces not in one row");
          await inspect(p, `maps-example-${look}-390`, { shotName: `maps-example-${look}-390`, fullPage: true });
          // All example maps now have a Main. Check the empty label on a separate own map.
          await seedOwn(p, [havenBase("no-wanted")]);
          await p.reload({ waitUntil: "domcontentloaded" });
          await p.waitForSelector(".scrim-maps__phone-five .quiet");
          const noneSoft = await p.evaluate(() => {
            const noneEl = [...document.querySelectorAll(".scrim-maps__phone-five .quiet")].find((e) => e.textContent?.includes("None chosen"));
            return noneEl && parseInt(getComputedStyle(noneEl).fontWeight, 10) < 600;
          });
          if (!noneSoft) bad(`${look}/phone-maps`, "'None chosen' is bold");
          await clearScrims(p);
        }
        await p.setViewportSize({ width: 1440, height: 900 });
      });

      await runCase("example-one-map-and-by-date", async () => {
        await p.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-list"), "Haven example list did not appear");
        await inspect(p, `map-${look}-1440`, { fitHeight: true, shotName: `map-${look}-1440` });
        await p.setViewportSize({ width: 1210, height: 760 });
        await p.waitForTimeout(50);
        await inspect(p, `map-${look}-1210`, { fitHeight: true, shotName: `map-${look}-1210` });
        await p.setViewportSize({ width: 1280, height: 720 });
        await p.waitForTimeout(50);
        await inspect(p, `map-${look}-1280`, { fitHeight: true });
        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.waitForTimeout(50);
          const metaText = await p.locator(".scrim-list tbody tr").nth(5).locator(".scrim-list__meta").textContent();
          if (!metaText?.includes("Attack") || !metaText?.includes("Defense") || !metaText?.includes("Different five")) {
            bad(`${look}/phone-list`, `unexpected phone meta line: "${metaText}"`);
          }
          await inspect(p, `map-${look}-390`, { shotName: `map-${look}-390`, fullPage: true });
        }
        await p.setViewportSize({ width: 1440, height: 900 });

        await p.goto(`${base}?scrims=all`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-list"), "All scrims by date list did not appear");
        await inspect(p, `all-${look}-1440`, { shotName: `all-${look}-1440` });
        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.waitForTimeout(50);
          await inspect(p, `all-${look}-390`, { shotName: `all-${look}-390` });
          await p.setViewportSize({ width: 1440, height: 900 });
        }
      });

      await runCase("form-empty-mistakes-a11y-and-legend-alignment", async () => {
        await p.goto(`${base}?scrims=add`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Add form did not render opponent input");
        if ((await p.locator("#scrim-opponents option").count()) !== 0) bad(`${look}/form`, "example opponent leaked");

        // Label and legend text alignment: "When?", "Which map?" and "What was the score?" start on the same x line.
        const textLefts = await p.evaluate(() => {
          const textStart = (el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getBoundingClientRect().left;
          };
          const when = document.querySelector('label[for="scrim-date"]');
          const legends = [...document.querySelectorAll(".scrim-fieldset legend")];
          return {
            when: when ? textStart(when) : null,
            legends: legends.map((l) => ({ text: l.textContent?.trim(), x: textStart(l) })),
          };
        });
        for (const leg of textLefts.legends) {
          if (textLefts.when === null || Math.abs(leg.x - textLefts.when) > 0.5) {
            bad(`${look}/legend-align`, `"${leg.text}" text left (${leg.x.toFixed(2)}) differs from "When?" (${textLefts.when?.toFixed(2)})`);
          }
        }

        await inspect(p, `form-empty-${look}-1440`, { fitHeight: true, shotName: `form-empty-${look}-1440` });
        await p.setViewportSize({ width: 1210, height: 760 });
        await p.waitForTimeout(50);
        await inspect(p, `form-empty-${look}-1210`, { fitHeight: true, shotName: `form-empty-${look}-1210` });
        await p.setViewportSize({ width: 1280, height: 720 });
        await p.waitForTimeout(50);
        await inspect(p, `form-empty-${look}-1280`, { fitHeight: true });
        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.waitForTimeout(50);
          await inspect(p, `form-empty-${look}-390`, { shotName: `form-empty-${look}-390`, fullPage: true });
        }
        await p.setViewportSize({ width: 1440, height: 900 });

        await p.getByRole("button", { name: "Save", exact: true }).click();
        await p.waitForTimeout(60);
        const a11y = await p.evaluate(() => {
          const opp = document.querySelector("#scrim-opponent");
          const mapFieldset = document.querySelector(".scrim-fieldset");
          const right = document.querySelector(".scrim-form__right");
          const slots = document.querySelector('.scrim-slots[role="group"]');
          return {
            oppDesc: opp?.getAttribute("aria-describedby"),
            oppInv: opp?.getAttribute("aria-invalid"),
            fsDesc: mapFieldset?.getAttribute("aria-describedby"),
            fsInv: mapFieldset?.getAttribute("aria-invalid"),
            rightDesc: right?.getAttribute("aria-describedby"),
            rightInv: right?.getAttribute("aria-invalid"),
            slotsDesc: slots?.getAttribute("aria-describedby"),
          };
        });
        if (a11y.oppDesc !== "scrim-err-opponent" || a11y.oppInv !== "true") {
          bad(`${look}/a11y`, `opponent missing aria-describedby/invalid: ${a11y.oppDesc}/${a11y.oppInv}`);
        }
        if (a11y.fsDesc !== "scrim-err-map" || a11y.fsInv !== null) {
          bad(`${look}/a11y`, `map fieldset should have aria-describedby="scrim-err-map" and no aria-invalid, got ${a11y.fsDesc}/${a11y.fsInv}`);
        }
        if (a11y.rightDesc !== null || a11y.rightInv !== null) {
          bad(`${look}/a11y`, `.scrim-form__right should have no aria-describedby/invalid, got ${a11y.rightDesc}/${a11y.rightInv}`);
        }
        if (a11y.slotsDesc !== "scrim-err-five") {
          bad(`${look}/a11y`, `.scrim-slots[role="group"] missing aria-describedby="scrim-err-five": ${a11y.slotsDesc}`);
        }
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

      await runCase("empty-screen-picker-keyboard-full-form-and-double-saved", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await clearScrims(p);
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.getByRole("button", { name: "Start with your own." }).click();
        await waitStep(() => p.waitForSelector(".scrim-empty-grid"), "Empty screen map grid did not appear");
        await inspect(p, `empty-${look}-1440`, { fitHeight: true, shotName: `empty-${look}-1440` });
        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.waitForTimeout(50);
          await inspect(p, `empty-${look}-390`, { shotName: `empty-${look}-390`, fullPage: true });
          await p.setViewportSize({ width: 1440, height: 900 });
        }

        // D6 (S-13): picker opened from empty screen returns to all maps
        await p.locator(".scrim-empty-grid a", { hasText: "Lotus" }).click();
        await waitStep(() => p.waitForSelector(".scrim-slots"), "Wanted five picker did not open from empty screen");
        for (const ag of ["Omen", "Viper", "Fade", "Raze", "Killjoy"]) {
          await p.getByRole("button", { name: ag, exact: true }).click();
        }
        await inspect(p, `picker-${look}-1440`, { fitHeight: true, shotName: `picker-${look}-1440` });
        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.waitForTimeout(50);
          await inspect(p, `picker-${look}-390`, { shotName: `picker-${look}-390`, fullPage: true });
          await p.setViewportSize({ width: 1440, height: 900 });
        }
        await p.getByRole("button", { name: "Save", exact: true }).click();
        await waitStep(() => p.waitForSelector(".scrim-maps"), "Saving picker from empty screen did not return to all maps");
        if (!p.url().endsWith("?scrims=")) bad(`${look}/D6-empty-picker`, `expected return to ?scrims=, got ${p.url()}`);

        // Full keyboard-only walk from date to Save: Tab, typing, Enter on map, score, five, and Save, with visible focus at every stop.
        await p.getByRole("link", { name: "Add a scrim" }).click();
        await waitStep(() => p.waitForSelector("#scrim-date"), "Add form did not open from empty/all maps");
        await p.locator("#scrim-date").focus();
        const checkVisibleFocus = async (label) => {
          const ok = await p.evaluate(() => {
            const el = document.activeElement;
            if (!el || el === document.body) return false;
            const st = getComputedStyle(el);
            return st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0;
          });
          if (!ok) bad(`${look}/keyboard-focus`, `no visible focus outline at ${label}`);
        };
        const tabUntil = async (pred, maxSteps, stepName) => {
          for (let i = 0; i < maxSteps; i++) {
            await p.keyboard.press("Tab");
            const info = await p.evaluate(() => {
              const el = document.activeElement;
              const st = el ? getComputedStyle(el) : null;
              return {
                id: el?.id || "",
                tag: el?.tagName || "",
                label: el?.getAttribute("aria-label") || "",
                text: el?.textContent?.trim() || "",
                cls: el?.className || "",
                outlineOk: Boolean(st && st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0),
              };
            });
            if (info.id !== "scrim-date" && !info.outlineOk) bad(`${look}/keyboard-focus`, `no visible focus at ${info.tag}#${info.id || info.label || info.text} while moving to ${stepName}`);
            if (pred(info)) return info;
          }
          throw new Error(`Tab never reached ${stepName}`);
        };

        await checkVisibleFocus("#scrim-date");
        await tabUntil((i) => i.id === "scrim-opponent", 6, "opponent input");
        await p.keyboard.type("Keyboard Owls");
        await tabUntil((i) => i.text === "Haven", 16, "Haven map button");
        await p.keyboard.press("Enter");
        await tabUntil((i) => i.label === "Our rounds", 16, "Our rounds input");
        await p.keyboard.type("13");
        await tabUntil((i) => i.label === "Their rounds", 3, "Their rounds input");
        await p.keyboard.type("9");
        // Tab through optional Attack/Defense + 5 slots into the roster and pick 5 agents with Enter.
        for (let picked = 0; picked < 5; picked++) {
          await tabUntil((i) => typeof i.cls === "string" && i.cls.includes("scrim-roster__btn"), 20, `roster agent ${picked + 1}`);
          await p.keyboard.press("Enter");
        }
        await tabUntil((i) => i.tag === "BUTTON" && i.text === "Save", 35, "Save button");
        await p.keyboard.press("Enter");
        await waitStep(() => p.waitForSelector(".scrim-maps"), "Keyboard Enter on Save did not return to all maps");
        await waitStep(() => p.waitForSelector(".scrim-banner"), "Saved. banner missing after keyboard Save");

        // Bug 3: banner clears on next navigation step
        await p.getByRole("link", { name: /Haven/ }).click();
        await waitStep(() => p.waitForSelector(".scrim-list"), "Haven list did not open after keyboard Save");
        if ((await p.locator(".scrim-banner").count()) !== 0) bad(`${look}/Bug3`, "Saved. banner did not clear on next step");
        const oppCell = await p.locator(".scrim-list__opp").first().textContent();
        if (oppCell?.trim() !== "Keyboard Owls") bad(`${look}/keyboard-save`, `expected Keyboard Owls in Haven list, got "${oppCell}"`);

        // Save and add another: persistent hidden role="status" announces "Saved." TWICE in a row, visible banner has no role="status",
        // double click within 500ms does not show mistakes, and Save double click stores only 1 scrim (N5).
        await p.getByRole("link", { name: /Add a scrim/ }).click();
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Add form did not open from Haven");
        await p.evaluate(() => {
          window.__savedAnnouncements = [];
          const el = document.querySelector('.sr[role="status"]');
          if (!el) return;
          const obs = new MutationObserver(() => {
            const t = el.textContent?.trim();
            if (t === "Saved.") window.__savedAnnouncements.push(Date.now());
          });
          obs.observe(el, { childList: true, characterData: true, subtree: true });
        });
        const addAnotherBtn = p.getByRole("button", { name: "Save and add another" });
        await p.fill("#scrim-opponent", "Repeat Status Cats");
        await p.getByLabel("Our rounds").fill("13");
        await p.getByLabel("Their rounds").fill("7");
        await addAnotherBtn.click();
        await p.waitForTimeout(80);
        const activeAfter = await p.evaluate(() => document.activeElement?.textContent?.trim());
        if (activeAfter !== "Abyss") bad(`${look}/focus`, `expected Abyss focused after Save and add another, got "${activeAfter}"`);
        const visibleBannerRole = await p.locator(".scrim-banner").getAttribute("role");
        if (visibleBannerRole !== null) bad(`${look}/live-status`, `visible Saved. banner should have no role, got "${visibleBannerRole}"`);
        // Immediate second click (within 500ms cooldown) must not show mistakes
        await addAnotherBtn.click();
        await p.waitForTimeout(80);
        if ((await p.locator(".scrim-err").count()) > 0) bad(`${look}/D7-add-another`, "double click on Save and add another showed mistakes");
        // Wait past 500ms cooldown, fill a second scrim, and press Save and add another a second time -> hidden status must announce "Saved." again.
        await p.waitForTimeout(500);
        await p.getByRole("button", { name: "Haven" }).click();
        await p.getByLabel("Our rounds").fill("13");
        await p.getByLabel("Their rounds").fill("6");
        await addAnotherBtn.click();
        await p.waitForTimeout(100);
        const annCount = await p.evaluate(() => (window.__savedAnnouncements || []).length);
        if (annCount < 2) bad(`${look}/live-status-twice`, `hidden role="status" announced "Saved." ${annCount} time(s), expected at least 2`);

        // Double click on Save must store only 1 scrim (N5) -> total 4 rows on Haven (Keyboard Owls + 2 add-another + 1 Save)
        await p.getByRole("button", { name: "Haven" }).click();
        await p.getByLabel("Our rounds").fill("10");
        await p.getByLabel("Their rounds").fill("13");
        const saveBtn = p.getByRole("button", { name: "Save", exact: true });
        // Both clicks before the page can react. Two separate clicks race: the second one waits for a button that is gone.
        await saveBtn.evaluate((b) => { b.click(); b.click(); });
        await waitStep(() => p.waitForSelector(".scrim-list"), "Double-clicked Save did not return to Haven list");
        const havenRows = await p.locator(".scrim-list tbody tr").count();
        if (havenRows !== 4) bad(`${look}/N5-double-save`, `double click on Save stored wrong count: expected 4 rows on Haven, got ${havenRows}`);
      });

      await runCase("back-forward-after-save-delete-crumb-bar-and-reload", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await seedOwn(p, [havenBase("bf-1", "History Owls"), havenBase("bf-2", "History Cats")]);
        await p.reload({ waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-maps"), "All maps did not render for Back/Forward case");

        // 1. After Save: All maps -> Haven -> Add -> Save -> Haven; Back -> All maps (never Add); Forward -> Haven
        await p.getByRole("link", { name: /Haven/ }).click();
        await waitStep(() => p.waitForSelector(".scrim-list"), "Haven did not open before Save Back/Forward check");
        await p.getByRole("link", { name: /Add a scrim/ }).click();
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Add form did not open before Save Back/Forward check");
        await p.fill("#scrim-opponent", "Saved Once");
        await p.getByLabel("Our rounds").fill("13");
        await p.getByLabel("Their rounds").fill("8");
        await p.getByRole("button", { name: "Save", exact: true }).click();
        await waitStep(() => p.waitForSelector(".scrim-list"), "Save did not return to Haven");
        await p.goBack();
        await p.waitForTimeout(100);
        if (p.url().includes("scrims=add") || !p.url().endsWith("?scrims=")) {
          bad(`${look}/back-after-save`, `Back after Save went to ${p.url()}, expected ?scrims=`);
        }
        await p.goForward();
        await p.waitForTimeout(100);
        if (!p.url().includes("scrims=map&map=haven")) {
          bad(`${look}/forward-after-save`, `Forward after Save went to ${p.url()}, expected Haven`);
        }

        // 2. After Delete this scrim: Haven -> Edit -> Delete -> Haven; Back -> All maps (never Edit); Forward -> Haven
        await p.getByRole("link", { name: /^Edit/ }).first().click();
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Edit form did not open before Delete Back/Forward check");
        await p.getByRole("button", { name: "Delete this scrim" }).click();
        await waitStep(() => p.waitForSelector(".scrim-list"), "Delete did not return to Haven");
        await p.goBack();
        await p.waitForTimeout(100);
        if (p.url().includes("scrims=edit") || !p.url().endsWith("?scrims=")) {
          bad(`${look}/back-after-delete`, `Back after Delete went to ${p.url()}, expected ?scrims=`);
        }
        await p.goForward();
        await p.waitForTimeout(100);
        if (!p.url().includes("scrims=map&map=haven")) {
          bad(`${look}/forward-after-delete`, `Forward after Delete went to ${p.url()}, expected Haven`);
        }

        // 3. Leaving by the crumb: Haven -> Add -> crumb "Our scrims" -> ?scrims=; Back -> Haven (never Add); Forward -> ?scrims=
        await p.getByRole("link", { name: /Add a scrim/ }).click();
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Add form did not open before crumb check");
        await p.locator(".crumb a:visible, .scrim-back:visible", { hasText: "Our scrims" }).click();
        await waitStep(() => p.waitForSelector(".scrim-maps"), "Crumb Our scrims did not open all maps");
        await p.goBack();
        await p.waitForTimeout(100);
        if (p.url().includes("scrims=add") || !p.url().includes("scrims=map&map=haven")) {
          bad(`${look}/D4-crumb`, `Back after crumb went to ${p.url()}, expected Haven`);
        }
        await p.goForward();
        await p.waitForTimeout(100);
        if (!p.url().endsWith("?scrims=")) {
          bad(`${look}/D4-crumb-fwd`, `Forward after crumb went to ${p.url()}, expected ?scrims=`);
        }

        // 4. Leaving by the bar: All maps -> Haven -> Add -> bar "All 160 teams" -> ?teams=; Back -> Haven (never Add); Forward -> ?teams=
        await p.getByRole("link", { name: /Haven/ }).click();
        await waitStep(() => p.waitForSelector(".scrim-list"), "Haven did not open before bar link check");
        await p.getByRole("link", { name: /Add a scrim/ }).click();
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Add form did not open before bar link check");
        await p.locator("header a", { hasText: "All 160 teams" }).click();
        await waitStep(() => p.waitForSelector(".title"), "Bar link All 160 teams did not open teams page");
        await p.goBack();
        await p.waitForTimeout(100);
        if (p.url().includes("scrims=add") || !p.url().includes("scrims=map&map=haven")) {
          bad(`${look}/D4-bar`, `Back after bar link went to ${p.url()}, expected Haven`);
        }
        await p.goForward();
        await p.waitForTimeout(100);
        if (!p.url().includes("teams=")) {
          bad(`${look}/D4-bar-fwd`, `Forward after bar link went to ${p.url()}, expected ?teams=`);
        }

        // 5. D6 (S-14): reload inside ?scrims=add&map=haven -> Cancel returns to Haven
        await p.goto(`${base}?scrims=add&map=haven`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Add form did not render before reload");
        await p.reload({ waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Add form did not render after reload");
        await p.getByRole("button", { name: "Cancel" }).click();
        await waitStep(() => p.waitForSelector(".scrim-list"), "Cancel after reload did not open Haven");
        if (!p.url().includes("scrims=map&map=haven")) bad(`${look}/D6-reload`, `Cancel after reload went to ${p.url()}`);
      });

      // --- Five independent second-tab cases, each with its own clean start and clear step error messages ---

      await runCase("second-tab-add", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await seedOwn(p, [havenBase("t-add-1", "First Owls")]);
        await p.goto(`${base}?scrims=map&map=haven`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-list"), "tab A Haven list did not open");
        const tabB = await ctx.newPage();
        tabB.setDefaultTimeout(10_000);
        try {
          await tabB.goto(`${base}?scrims=add&map=haven`, { waitUntil: "domcontentloaded" });
          await waitStep(() => tabB.waitForSelector("#scrim-opponent"), "tab B Add form did not open");
          await tabB.fill("#scrim-opponent", "Live Tab Cats");
          await tabB.getByLabel("Our rounds").fill("13");
          await tabB.getByLabel("Their rounds").fill("11");
          await tabB.getByRole("button", { name: "Save", exact: true }).click();
          await waitStep(() => tabB.waitForSelector(".scrim-banner"), "tab B Save did not finish");
          await p.bringToFront();
          await poll(p, () => document.querySelectorAll(".scrim-list tbody tr").length === 2, null,
            "tab A's list did not show the scrim tab B saved",
          );
        } finally {
          await tabB.close();
        }
      });

      await runCase("second-tab-changed-and-once-more", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await seedOwn(p, [havenBase("t-chg-1", "Start Cats")]);
        await p.goto(`${base}?scrims=edit&id=t-chg-1`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "tab A edit form did not open");
        await inspect(p, `edit-${look}-1440`, { fitHeight: true, shotName: `edit-${look}-1440` });
        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.waitForTimeout(50);
          await inspect(p, `edit-${look}-390`, { shotName: `edit-${look}-390`, fullPage: true });
          await p.setViewportSize({ width: 1440, height: 900 });
        }

        const tabB = await ctx.newPage();
        tabB.setDefaultTimeout(10_000);
        try {
          await tabB.goto(`${base}?scrims=edit&id=t-chg-1`, { waitUntil: "domcontentloaded" });
          await waitStep(() => tabB.waitForSelector("#scrim-opponent"), "tab B edit form did not open");
          await tabB.fill("#scrim-opponent", "Tab B First");
          await tabB.getByRole("button", { name: "Save", exact: true }).click();
          await waitStep(() => tabB.waitForSelector(".scrim-banner"), "tab B first edit did not save");

          await p.bringToFront();
          await p.fill("#scrim-opponent", "Tab A Draft");
          await p.getByRole("button", { name: "Save", exact: true }).click();
          await poll(p, () => Boolean(document.querySelector(".scrim-conflict")), null, "tab A did not show conflict after tab B edited the scrim");
          const h1 = await p.locator(".scrim-conflict strong").textContent();
          const c1 = await p.locator(".scrim-conflict").textContent();
          if (h1?.trim() !== "This scrim was changed in another tab.") bad(`${look}/conflict-first`, `wrong first conflict headline: "${h1}"`);
          if (!c1?.includes("What is saved now:")) bad(`${look}/E3`, `conflict missing 'What is saved now:': "${c1}"`);
          await inspect(p, `conflict-${look}-1440`, { shotName: `conflict-${look}-1440` });

          // Pressing ordinary "Save" a second time with no new change must keep the exact same headline (NOT "once more").
          await p.getByRole("button", { name: "Save", exact: true }).click();
          await p.waitForTimeout(100);
          const hRepeat = await p.locator(".scrim-conflict strong").textContent();
          if (hRepeat?.trim() !== "This scrim was changed in another tab.") {
            bad(`${look}/conflict-repeat-save`, `repeat Save changed headline to "${hRepeat}" even though nothing changed`);
          }

          // Tab B changes it a second time -> "Save mine" must show "once more".
          await tabB.bringToFront();
          await tabB.goto(`${base}?scrims=edit&id=t-chg-1`, { waitUntil: "domcontentloaded" });
          await waitStep(() => tabB.waitForSelector("#scrim-opponent"), "tab B edit form did not reopen for second edit");
          await tabB.fill("#scrim-opponent", "Tab B Second");
          await tabB.getByRole("button", { name: "Save", exact: true }).click();
          await waitStep(() => tabB.waitForSelector(".scrim-banner"), "tab B second edit did not save");

          await p.bringToFront();
          await p.getByRole("button", { name: "Save mine" }).click();
          await poll(p, () => document.querySelector(".scrim-conflict strong")?.textContent?.includes("once more"), null,
            "Save mine did not show 'changed once more' after tab B's second edit",
          );
          await inspect(p, `conflict-again-${look}-1440`, { shotName: `conflict-again-${look}-1440` });
        } finally {
          await tabB.close();
        }
      });

      await runCase("second-tab-deleted-and-brought-back", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await seedOwn(p, [havenBase("t-del-1", "Delete Cats")]);
        await p.goto(`${base}?scrims=edit&id=t-del-1`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "tab A edit form did not open for delete conflict");
        await p.fill("#scrim-opponent", "Draft Before Delete");

        const tabB = await ctx.newPage();
        tabB.setDefaultTimeout(10_000);
        try {
          await tabB.goto(`${base}?scrims=edit&id=t-del-1`, { waitUntil: "domcontentloaded" });
          await waitStep(() => tabB.waitForSelector("#scrim-opponent"), "tab B edit form did not open for delete");
          await tabB.getByRole("button", { name: "Delete this scrim" }).click();
          await waitStep(() => tabB.waitForSelector(".scrim-banner"), "tab B delete banner did not appear");
          const delTxt = await tabB.locator(".scrim-banner").textContent();
          if (!delTxt?.includes("Deleted:") || !delTxt?.includes("vs Delete Cats")) bad(`${look}/D10`, `unexpected delete banner: "${delTxt}"`);

          // M2: tab A edit form must stay open with draft intact
          await p.bringToFront();
          await p.waitForTimeout(200);
          if (!p.url().includes("scrims=edit")) {
            throw new Error("tab A's edit form closed when tab B deleted the scrim");
          }
          if ((await p.locator("#scrim-opponent").inputValue()) !== "Draft Before Delete") {
            throw new Error("tab A's edit form lost the typed draft when tab B deleted the scrim");
          }
          await p.getByRole("button", { name: "Save", exact: true }).click();
          await poll(p, () => Boolean(document.querySelector(".scrim-conflict")), null, "tab A did not show deleted-elsewhere conflict");

          // D5: tab B clicks Undo -> focus moves to H1
          await tabB.bringToFront();
          await tabB.getByRole("button", { name: "Undo" }).click();
          await waitStep(() => tabB.waitForFunction(() => document.activeElement?.tagName === "H1", null, { timeout: 3000 }), "focus did not move to H1 after Undo");

          // N3: tab A clicks "Save it again" -> must switch to changed conflict without duplicating
          await p.bringToFront();
          await p.getByRole("button", { name: "Save it again" }).click();
          await poll(p, () => document.querySelector(".scrim-conflict")?.textContent?.includes("What is saved now:"), null,
            "Save it again did not switch to changed conflict after tab B undid the delete",
          );
        } finally {
          await tabB.close();
        }
      });

      await runCase("second-tab-wanted-five", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await seedOwn(p, [], {
          lotus: { five: ["omen", "viper", "fade", "raze", "killjoy"], changedAt: "2026-12-28T00:00:00.000Z" },
        });
        await p.goto(`${base}?scrims=five&map=lotus`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-slots"), "tab A Lotus picker did not open");

        const tabB = await ctx.newPage();
        tabB.setDefaultTimeout(10_000);
        try {
          await tabB.goto(`${base}?scrims=five&map=lotus`, { waitUntil: "domcontentloaded" });
          await waitStep(() => tabB.waitForSelector(".scrim-slots"), "tab B Lotus picker did not open");
          await tabB.getByRole("button", { name: "Astra", exact: true }).click();
          await tabB.getByRole("button", { name: "Save", exact: true }).click();
          await waitStep(() => tabB.waitForSelector(".scrim-banner"), "tab B wanted five save did not finish");

          await p.bringToFront();
          await p.getByRole("button", { name: "Jett", exact: true }).click();
          await p.getByRole("button", { name: "Save", exact: true }).click();
          await poll(p, () => Boolean(document.querySelector(".scrim-conflict")), null, "tab A picker did not show conflict after tab B changed the five");
          const h1 = await p.locator(".scrim-conflict strong").textContent();
          const cf = await p.locator(".scrim-conflict").textContent();
          if (h1?.trim() !== "The five we want on Lotus was changed in another tab.") bad(`${look}/D2-five-conflict`, `wrong five conflict headline: "${h1}"`);
          if (!cf?.includes("What is saved now:")) bad(`${look}/D2-five-conflict`, `five conflict missing 'What is saved now:': "${cf}"`);
          await inspect(p, `conflict-five-${look}-1440`, { shotName: `conflict-five-${look}-1440` });

          // Pressing ordinary "Save" a second time on the same conflict must keep the headline (NOT "once more").
          await p.getByRole("button", { name: "Save", exact: true }).click();
          await p.waitForTimeout(100);
          const hRepeat = await p.locator(".scrim-conflict strong").textContent();
          if (hRepeat?.trim() !== "The five we want on Lotus was changed in another tab.") {
            bad(`${look}/five-conflict-repeat-save`, `repeat Save on picker changed headline to "${hRepeat}" even though nothing changed`);
          }
        } finally {
          await tabB.close();
        }
      });

      await runCase("second-tab-undo-back-already", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await seedOwn(p, [havenBase("t-undo-1", "Undo Cats")]);
        await p.goto(`${base}?scrims=edit&id=t-undo-1`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "edit form did not open for undo-back-already");
        await p.getByRole("button", { name: "Delete this scrim" }).click();
        await waitStep(() => p.waitForSelector(".scrim-banner"), "delete banner did not appear before undo-back-already");

        const tabB = await ctx.newPage();
        tabB.setDefaultTimeout(10_000);
        try {
          await tabB.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
          await tabB.evaluate(() => {
            const futureTs = new Date(Date.now() + 60_000).toISOString();
            localStorage.setItem("c9path.our-scrims:scrim:t-undo-1", JSON.stringify({
              version: 1,
              value: {
                id: "t-undo-1", date: "2026-12-27", opponent: "Revived Cats", map: "haven",
                ours: 13, theirs: 9, five: ["omen", "cypher", "sova", "breach", "neon"], changedAt: futureTs,
              },
            }));
            localStorage.removeItem("c9path.our-scrims:deleted:t-undo-1");
          });
          await p.bringToFront();
          await p.getByRole("button", { name: "Undo" }).click();
          await poll(p, () => document.querySelector(".scrim-banner")?.textContent?.includes("It is back already."), null,
            "Undo did not say 'It is back already.' after another tab brought the scrim back",
          );
        } finally {
          await tabB.close();
        }
      });

      await runCase("files-200-cap-and-40-char-name", async () => {
        await p.goto(`${base}?scrims=`, { waitUntil: "domcontentloaded" });
        await seedOwn(p, [havenBase("f-1", "Base Cats")]);
        await p.reload({ waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-maps"), "All maps did not render before file import");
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
        await waitStep(() => p.waitForSelector(".scrim-banner"), "File import did not show summary banner");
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

        await p.goto(`${base}?scrims=map&map=ascent`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-list"), "Ascent 220-scrim list did not render");
        if ((await p.locator(".scrim-list tbody tr").count()) !== 200) bad(`${look}/E9-cap`, `expected 200 rows, got ${await p.locator(".scrim-list tbody tr").count()}`);
        const hasLong1440 = await p.evaluate((ln) => {
          const cell = [...document.querySelectorAll(".scrim-list__opp")].find((e) => e.textContent?.trim() === ln);
          return Boolean(cell && cell.scrollWidth <= cell.clientWidth + 2);
        }, longName);
        if (!hasLong1440) bad(`${look}/long-name-1440`, "40-letter name missing or clipped at 1440");
        await inspect(p, `many-200-${look}-1440`, { shotName: `many-200-${look}-1440` });

        await p.goto(`${base}?scrims=all`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector(".scrim-more button"), "Show all button missing on >200 scrims list");
        await inspect(p, `all-over200-${look}-1440`, { shotName: `all-over200-${look}-1440`, scrollBottom: true });
        await p.locator(".scrim-more button").click();
        await p.waitForTimeout(80);
        if ((await p.locator(".scrim-list tbody tr").count()) <= 200) bad(`${look}/E9-expand`, "Show all button did not expand list");

        if (phone) {
          await p.setViewportSize({ width: 390, height: 844 });
          await p.goto(`${base}?scrims=map&map=ascent`, { waitUntil: "domcontentloaded" });
          await waitStep(() => p.waitForSelector(".scrim-list"), "Ascent list did not render at 390");
          const longOk390 = await p.evaluate((ln) => {
            const cell = [...document.querySelectorAll(".scrim-list__opp")].find((e) => e.textContent?.trim() === ln);
            if (!cell) return false;
            cell.scrollIntoView({ block: "center" });
            return cell.scrollWidth <= cell.clientWidth + 2;
          }, longName);
          if (!longOk390) bad(`${look}/long-name-390`, "40-letter name missing or clipped at 390");
          await inspect(p, `long-name-${look}-390`, { shotName: `long-name-${look}-390` });
          await p.setViewportSize({ width: 1440, height: 900 });
        }
      });

      await runCase("storage-full", async () => {
        await p.goto(`${base}?scrims=add`, { waitUntil: "domcontentloaded" });
        await waitStep(() => p.waitForSelector("#scrim-opponent"), "Add form did not open for storage-full");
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
        await waitStep(() => p.waitForSelector(".scrim-banner--error"), "Storage-full error banner did not appear");
        const role = await p.locator(".scrim-banner--error").getAttribute("role");
        const msg = await p.locator(".scrim-banner--error").textContent();
        const kept = await p.locator("#scrim-opponent").inputValue();
        if (role !== "alert") bad(`${look}/storage-full-role`, `failed save banner should have role="alert", got "${role}"`);
        if (!msg?.includes("This browser has no room left")) bad(`${look}/storage-full`, `wrong message: "${msg}"`);
        if (kept !== "Full Storage Test") bad(`${look}/storage-full`, `typed opponent lost: "${kept}"`);
        await inspect(p, `storage-full-${look}-1440`, { shotName: `storage-full-${look}-1440` });
      });

      await runCase("storage-blocked", async () => {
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
          await waitStep(() => bp.waitForSelector(".scrim-notice"), "Storage-blocked notice did not appear on all maps");
          const notice = await bp.locator(".scrim-notice").textContent();
          if (!notice?.includes("This browser does not allow saving here.")) bad(`${look}/storage-blocked`, `wrong notice: "${notice}"`);
          await inspect(bp, `storage-blocked-${look}-1440`, { shotName: `storage-blocked-${look}-1440` });

          await bp.goto(`${base}?scrims=add`, { waitUntil: "domcontentloaded" });
          await waitStep(() => bp.waitForSelector("#scrim-opponent"), "Add form did not open under blocked storage");
          await bp.fill("#scrim-opponent", "Blocked Storage Cats");
          await bp.getByRole("button", { name: "Haven" }).click();
          await bp.getByLabel("Our rounds").fill("13");
          await bp.getByLabel("Their rounds").fill("9");
          for (const ag of ["Omen", "Cypher", "Sova", "Breach", "Neon"]) {
            await bp.getByRole("button", { name: ag, exact: true }).click();
          }
          await bp.getByRole("button", { name: "Save", exact: true }).click();
          await waitStep(() => bp.waitForSelector(".scrim-banner--error"), "Storage-blocked error banner did not appear after Save");
          const err = await bp.locator(".scrim-banner--error").textContent();
          const kept = await bp.locator("#scrim-opponent").inputValue();
          if (!err?.includes("This browser does not allow saving here.")) bad(`${look}/storage-blocked-save`, `wrong error: "${err}"`);
          if (kept !== "Blocked Storage Cats") bad(`${look}/storage-blocked-save`, `typed opponent lost: "${kept}"`);
        } finally {
          await blockedCtx.close();
        }
      });

      if (consoleErrors.length) bad(`${look}/console`, consoleErrors.join("; "));
      if (prepReqs.length) bad(`${look}/network`, `scrims fetched match data: ${prepReqs.join(", ")}`);
    } finally {
      await ctx.close();
    }
  };

  await Promise.all([runLook("white"), runLook("black")]);
  return { problems, screens, seconds: Math.round((Date.now() - t0) / 1000) };
};
