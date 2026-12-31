// Run against the Vite dev server with PATH_BASE. PATH_CAPTURE optionally saves three white screenshots.
async (page) => {
  const base = (globalThis.PATH_BASE || "http://127.0.0.1:5173").replace(/\/+$/, "") + "/path.html";
  const origin = new URL(base).origin;
  const browser = page.context().browser();
  const start = Date.now();
  const problems = [];
  let screens = 0;
  const viewports = [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1210, height: 760 }];
  const maps = "?scrims=";
  const haven = "?scrims=map&map=haven";
  const all = "?scrims=all";
  const copyName = "Copy view-only link";
  const copied = "Link copied. Anyone with the link can see these scrims. After new scrims, send a new link.";
  const blocked = "The browser blocked copying. Copy this link:";
  const damaged = "This link is incomplete or damaged. Ask your coach for a new one.";
  const refused = "This link would not open, so it was not copied. Save a copy to a file instead.";
  const fileError = "This file is damaged. Nothing was loaded.";
  const banner = ".scrim-banner";
  const live = '[role="status"][aria-live="polite"][aria-atomic="true"]';
  const fileInput = 'input[type="file"]';
  const heading = "main h1";
  const rowCount = "table.scrim-list tbody tr";
  const activeHeading = () => document.activeElement === document.querySelector("main h1");
  const require = (condition, step) => { if (!condition) throw new Error(step); };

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
  const waitText = (p, selector, text, step) => poll(p, ([sel, expected]) =>
    [...document.querySelectorAll(sel)].some((el) => el.textContent.trim() === expected),
  [selector, text], step);
  const navigation = { waitUntil: "commit", timeout: 10_000 };
  const navigate = async (action, step) => {
    try {
      await action(navigation);
    } catch (e) {
      // Avoid putting a whole fragment in an error when the target is a link.
      throw new Error(step + " (" + e.name + ")");
    }
  };
  const open = (p, address, step) => navigate((options) => p.goto(address, options), step);
  const reload = (p, step) => navigate((options) => p.reload(options), step);
  const back = (p, step) => navigate((options) => p.goBack(options), step);
  const forward = (p, step) => navigate((options) => p.goForward(options), step);
  const pasteHash = async (p, hash, step) => {
    await p.evaluate((value) => {
      window.scrimCheckOldDocument = true;
      location.hash = value;
    }, hash);
    await poll(p, (value) => location.hash === value && !window.scrimCheckOldDocument, hash, step);
  };
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const link = (p, name) => p.getByRole("link", { name, exact: true });
  const copy = (p) => p.getByRole("button", { name: /^(Copy view-only link|Link copied)$/ });
  const upload = (p, text) => p.locator(fileInput).setInputFiles({
    name: "fictional-scrims.json", mimeType: "application/json", buffer: Buffer.from(text),
  });

  const watchLive = (p) => p.evaluate((selector) => {
    const status = document.querySelector(selector);
    if (!status) throw new Error("The polite, atomic scrim status region is missing");
    window.scrimAnnouncements = [];
    window.scrimObserver?.disconnect();
    window.scrimObserver = new MutationObserver(() => window.scrimAnnouncements.push(status.textContent.trim()));
    window.scrimObserver.observe(status, { childList: true, characterData: true, subtree: true });
  }, live);
  const announced = (p, text, step, repeated = false) => poll(p, ([expected, requireClear]) => {
    const lines = window.scrimAnnouncements ?? [];
    return (!requireClear || lines.includes("")) && lines.at(-1) === expected;
  }, [text, repeated], step);
  const onlyBanner = async (p, text) => {
    const lines = await p.locator(banner).allTextContents();
    require(lines.length === 1 && lines[0].startsWith(text), "Expected a single banner saying " + text);
  };
  const selected = (p, step) => poll(p, () => {
    const field = document.querySelector(".scrim-copy-box input");
    return field && field.readOnly && field.value.includes("/path.html#s=1.") &&
      document.activeElement === field && field.selectionStart === 0 && field.selectionEnd === field.value.length;
  }, null, step);
  const copyCleared = (p, step) => poll(p, () =>
    [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Copy view-only link") &&
    !document.querySelector(".scrim-banner") &&
    !document.querySelector('[aria-live="polite"]')?.textContent.trim(),
  null, step);
  const snapshot = (p) => p.evaluate(() => {
    const normalized = (text) => text.replace(/\s+/g, " ").trim();
    return {
      headline: document.querySelector("main h1")?.textContent.trim(),
      tables: Array.from(document.querySelectorAll("main table"), (table) =>
        Array.from(table.rows, (row) =>
          Array.from(row.cells).filter((cell) => !cell.classList.contains("scrim-list__act")).map((cell) => {
            const words = cell.cloneNode(true);
            words.querySelectorAll(".scrim-face").forEach((face) => face.remove());
            return [normalized(words.textContent), cell.getAttribute("aria-label"),
              [...cell.querySelectorAll(".scrim-face")].map((face) => face.title)];
          }))),
      mapDetails: [...document.querySelectorAll(".scrim-map-layout .scrim-stat, .scrim-map-layout .scrim-wanted-grid li")]
        .map((el) => normalized(el.innerText)),
    };
  });

  const inspect = async (p, where, singleLine = false) => {
    for (const size of viewports) {
      await p.setViewportSize(size);
      const issues = await p.evaluate((exampleTitle) => {
        const errors = [];
        const visible = (el) => {
          const box = el.getBoundingClientRect();
          return box.width > 1 && box.height > 1 && getComputedStyle(el).visibility === "visible";
        };
        if (document.documentElement.scrollWidth > innerWidth + 1) errors.push("page is wider than the viewport");
        for (const el of document.querySelectorAll("header *, main *, footer *")) {
          if (!visible(el) || el.closest(".sr")) continue;
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          if (box.left < -1 || box.right > innerWidth + 1) {
            errors.push("element extends past the viewport: " + el.outerHTML.slice(0, 70));
            break;
          }
          if (el.tagName !== "INPUT" && (
            (/hidden|clip/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1) ||
            (/hidden|clip/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1)
          )) {
            errors.push("clipped element: " + el.outerHTML.slice(0, 70));
            break;
          }
        }
        if (exampleTitle) {
          const title = document.querySelector("main h1");
          const range = document.createRange();
          range.selectNodeContents(title);
          const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
          if (lines.size !== 1) errors.push("example headline wraps");
        }

        const rgba = (color) => color.match(/[\d.]+/g).map(Number);
        const over = (top, under) => under.map((channel, i) => channel + (top[i] - channel) * (top[3] ?? 1));
        const luminance = (color) => color.map((value) => {
          const v = value / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const newText = ".bar__view, .scrim-head__actions button, .scrim-banner span, .scrim-banner__extra, " +
          ".scrim-copy-box input, .scrim-head__main .lead, main [role=alert] h1";
        for (const el of document.querySelectorAll(newText)) {
          if (!visible(el)) continue;
          const layers = [];
          for (let ancestor = el; ancestor; ancestor = ancestor.parentElement) {
            layers.unshift(rgba(getComputedStyle(ancestor).backgroundColor));
          }
          const bg = layers.reduce((under, top) => over(top, under), [255, 255, 255]);
          const fg = over(rgba(getComputedStyle(el).color), bg);
          const values = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
          const contrast = (values[1] + 0.05) / (values[0] + 0.05);
          if (contrast < 4.5) errors.push("contrast " + contrast.toFixed(2) + ":1: " + (el.textContent || el.tagName).trim());
        }
        return errors;
      }, singleLine);
      screens++;
      issues.forEach((issue) => problems.push(where + "/" + size.width + ": " + issue));
    }
    await p.setViewportSize(viewports[0]);
  };

  const takeShot = async (p, look, name) => {
    if (look !== "white" || !globalThis.PATH_CAPTURE) return;
    await p.evaluate(() => {
      for (const img of document.images) img.loading = "eager";
    });
    await poll(p, () => {
      for (const img of document.images) img.loading = "eager";
      return document.fonts.status === "loaded" &&
        !document.querySelector(".map__pic:not(:has(img)), .board__pic:not(:has(img)), .scrim-face:not(:has(img))") &&
        [...document.images].every((img) => img.complete && img.naturalWidth > 0);
    }, null, name + ": images or fonts did not load");
    await poll(p, async () => {
      try {
        await Promise.all([...document.images].map((img) => img.decode()));
        return true;
      } catch {
        return false;
      }
    }, null, name + ": images did not decode");
    await globalThis.PATH_CAPTURE(p, name + ".png", { timeout: 10_000 });
  };

  // The two looks run together. The system clipboard and keyboard focus are shared.
  let inputQueue = Promise.resolve();
  const withForeground = (p, action) => {
    const next = inputQueue.then(async () => {
      await p.bringToFront();
      return action();
    });
    inputQueue = next.catch(() => {});
    return next;
  };
  const readClipboard = (p) => p.evaluate(() => navigator.clipboard.readText());
  const copyLink = (p, { repeat = false, extra = false } = {}) => withForeground(p, async () => {
    for (let press = 0; press < (repeat ? 2 : 1); press++) {
      await watchLive(p);
      await copy(p).click();
      await poll(p, (selector) => document.querySelector(selector)?.textContent.trim().startsWith("Link copied."),
        banner, "Copy did not show its success banner");
      // Including the origin, even a regular fixture can cross the warning boundary.
      const length = (await readClipboard(p)).length;
      const expected = length > 1900
        ? copied + " This link has " + length.toLocaleString("en-US") + " characters, so it may not fit into one Discord message."
        : copied;
      if (extra) require(length > 1900, "Expected the long-link warning");
      await announced(p, expected, press === 0 ? "Copied link was not announced" : "Repeated copy was not announced again", press > 0);
      require(await button(p, "Link copied").count() === 1, "Copy button did not say Link copied");
      await onlyBanner(p, copied);
    }
    const url = await readClipboard(p);
    require(url.startsWith(base + "#s=1.") && /^[A-Za-z0-9_-]+$/.test(url.split("#s=1.")[1]),
      "Clipboard did not contain a view-only address without the coach query");
    return url;
  });

  const save = async (p, opponent) => {
    await p.locator("#scrim-opponent").fill(opponent);
    await p.getByLabel("Our rounds").fill("13");
    await p.getByLabel("Their rounds").fill("8");
    await button(p, "Save").click();
    await waitText(p, banner, "Saved.", "Scrim form did not show Saved.");
    await waitText(p, live, "Saved.", "Saved. was not announced");
  };

  const storage = (p) => p.evaluate(() => [localStorage, sessionStorage].map((store) =>
    JSON.stringify(Object.keys(store).sort().map((key) => [key, store.getItem(key)]))));

  const checkReader = async (p, hash) => {
    const name = /^(Add a scrim|Edit\b.*|Change|Choose|Save a copy to a file|Load a file|Copy view-only link|Undo)$/;
    for (const role of ["button", "link"]) {
      const names = await p.getByRole(role, { name }).allTextContents();
      require(!names.length, "Reader shows a writing control: " + names[0]?.trim());
    }
    require(await p.locator(fileInput).count() === 0, "Reader has a file picker");
    const bar = await p.locator("header.bar").innerText();
    require(bar.includes("View only") && !/Our scrims|All 160 teams/.test(bar), "Reader toolbar has the wrong links or label");
    const hrefs = await p.locator("a[href]").evaluateAll((anchors) => anchors.map((a) => a.hash));
    require(hrefs.every((target) => target === hash), "A reader link dropped or changed the #s= payload");
  };

  const runLook = async (look) => {
    const coachContext = await browser.newContext({ viewport: viewports[0], timezoneId: "Asia/Seoul" });
    const readerContext = await browser.newContext({ viewport: viewports[0], timezoneId: "Asia/Seoul" });
    let step = "setup";
    try {
      await coachContext.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
      for (const context of [coachContext, readerContext]) {
        await context.addInitScript((value) => {
          if (localStorage.getItem("opponent-scout:look") === null) localStorage.setItem("opponent-scout:look", value);
        }, look);
        context.setDefaultTimeout(10_000);
      }
      const coach = await coachContext.newPage();
      const reader = await readerContext.newPage();
      const errors = [];
      for (const p of [coach, reader]) {
        p.on("pageerror", (e) => errors.push(e.message));
        p.on("console", (m) => {
          const source = m.location().url;
          if (m.type() === "error" && (!source || source.startsWith(origin + "/"))) errors.push(m.text());
        });
      }

      step = "coach example and empty";
      await open(coach, base + maps, "Open coach maps");
      await waitText(coach, heading, "We win most on Haven and Lotus.", "Example headline did not open");
      require(await copy(coach).count() === 0, "Example lets the coach copy a link");
      await inspect(coach, look + "/coach example", true);
      await button(coach, "Start with your own.").click();
      await waitText(coach, heading, "Write down your first scrim.", "Empty coach screen did not open");
      require(await copy(coach).count() === 0, "Empty scrims let the coach copy a link");
      await inspect(coach, look + "/coach empty");

      const fixtures = await coach.evaluate(async () => {
        const { EXAMPLE_SCRIMS } = await import("/src/path/scrims/example.ts");
        const { makeScrimFile } = await import("/src/path/scrims/file.ts");
        const { encodeLink } = await import("/src/prep/link.ts");
        const date = new Date("2026-12-29T00:00:00Z");
        const wanted = Object.fromEntries(Object.entries(EXAMPLE_SCRIMS.wanted).map(([map, five]) =>
          [map, { five, changedAt: date.toISOString() }]));
        const backup = (scrims, choices = wanted) => {
          const encoded = makeScrimFile({ scrims, wanted: choices, deleted: [] }, date);
          if (!encoded.ok) throw new Error("Could not make the fictional backup");
          return encoded.value.text;
        };
        const exampleRows = EXAMPLE_SCRIMS.scrims.map((scrim, i) => ({ ...scrim, id: "fictional-" + String(i).padStart(2, "0") }));
        const [one, two] = exampleRows;
        const variant = { ...one, opponent: "Second Link Owls" };
        return {
          first: backup(exampleRows),
          onlyFives: backup([]),
          variant: backup([variant]),
          reader: backup([{ ...one, opponent: "Reader's Cats" }, { ...two, opponent: "Reader's Otters" }], {}),
          playerHash: await encodeLink({ v: 1, player: "Link Player", opponent: "Night Cats", match: "Exhibition",
            made: "2026-12-29", reminders: [] }),
          exampleRows,
        };
      });

      step = "coach fives and main link";
      await upload(coach, fixtures.onlyFives);
      await poll(coach, () => Boolean(document.querySelector(".scrim-maps")), null, "Wanted-only coach maps did not open");
      require(await button(coach, copyName).count() === 1, "Coach cannot share wanted fives without scrims");
      const fivesUrl = await copyLink(coach);
      await upload(coach, fixtures.first);
      await waitText(coach, ".lead", "64 scrims recorded in this browser", "Coach did not load all 64 scrims");
      const coachMaps = await snapshot(coach);
      const urlA = await copyLink(coach, { repeat: true });
      const hashA = new URL(urlA).hash;
      const sent = await coach.evaluate(() =>
        "Sent " + new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date()) + " · 64 scrims");
      await inspect(coach, look + "/coach copied");
      await link(coach, "Haven").click();
      await poll(coach, () => Boolean(document.querySelector(".scrim-map-layout")), null, "Coach Haven did not open");
      const coachHaven = await snapshot(coach);
      await inspect(coach, look + "/coach Haven");
      await back(coach, "Coach Back from Haven");
      await copyCleared(coach, "Copy banner or button state survived visiting a map and Back");
      await link(coach, "All scrims by date").click();
      await waitText(coach, heading, "All scrims by date", "Coach all dates did not open");
      const coachAll = await snapshot(coach);
      await inspect(coach, look + "/coach all dates");
      await back(coach, "Coach Back from all dates");

      step = "reader isolation and history";
      await open(reader, base + maps, "Open reader's own maps");
      await waitText(reader, heading, coachMaps.headline, "Reader's example did not open");
      await upload(reader, fixtures.reader);
      await waitText(reader, ".lead", "2 scrims recorded in this browser", "Reader's two own scrims did not load");
      await reader.evaluate(() => sessionStorage.setItem("scrims-link-check", "kept across receiver visits"));
      const before = await storage(reader);
      const requests = [];
      const unreadableRequests = [];
      const payloads = new Set([hashA, new URL(fivesUrl).hash, fixtures.playerHash]);
      readerContext.on("request", (request) => {
        requests.push((async () => [
          request.url(), JSON.stringify(await request.allHeaders()), request.postDataBuffer()?.toString("latin1") || "",
        ])().catch((e) => {
          unreadableRequests.push(e.name);
          return [];
        }));
      });

      const receiverAt = async (query, expected, label) => {
        await poll(reader, ([path, title]) => location.search === path &&
          document.querySelector("main h1")?.textContent.trim() === title &&
          document.querySelector(".bar__view")?.textContent.trim() === "View only",
        [query, expected.headline], "Reader did not reach " + label);
        await checkReader(reader, hashA);
        require(JSON.stringify(await snapshot(reader)) === JSON.stringify(expected), label + " headline or table contents differ from the coach");
        if (query !== haven) await waitText(reader, ".lead", sent, "Reader " + label + " sent date or scrim count is wrong");
      };
      await open(reader, urlA, "Open copied link as reader");
      await receiverAt(maps, coachMaps, "maps");
      await inspect(reader, look + "/reader maps", true);
      await reload(reader, "Reload reader maps");
      await receiverAt(maps, coachMaps, "reloaded maps");

      const tabTo = async (p, name) => {
        const target = link(p, name);
        for (let i = 0; i < 24; i++) {
          await p.keyboard.press("Tab");
          if (await target.evaluate((el) => document.activeElement === el)) {
            await p.keyboard.press("Enter");
            return;
          }
        }
        throw new Error("Tab could not reach " + name);
      };
      await withForeground(reader, async () => {
        await tabTo(reader, "Haven");
        await receiverAt(haven, coachHaven, "Haven from keyboard");
        await poll(reader, activeHeading, null, "Keyboard navigation into Haven did not focus its heading");
        await tabTo(reader, "All scrim maps");
        await receiverAt(maps, coachMaps, "maps from keyboard");
        await poll(reader, activeHeading, null, "Keyboard navigation out of Haven did not focus the maps heading");
      });
      await back(reader, "Reader Back to Haven");
      await receiverAt(haven, coachHaven, "Haven after Back");
      await inspect(reader, look + "/reader Haven");
      await reload(reader, "Reload reader Haven");
      await receiverAt(haven, coachHaven, "reloaded Haven");
      await forward(reader, "Reader Forward to maps");
      await receiverAt(maps, coachMaps, "maps after Forward");
      await link(reader, "All scrims by date").click();
      await receiverAt(all, coachAll, "all dates");
      require(await reader.locator(rowCount).count() === 64, "Reader does not show all 64 rows");
      await inspect(reader, look + "/reader all dates");
      await reload(reader, "Reload reader all dates");
      await receiverAt(all, coachAll, "reloaded all dates");
      await back(reader, "Reader Back from all dates");
      await receiverAt(maps, coachMaps, "maps after Back");
      await forward(reader, "Reader Forward to all dates");
      await receiverAt(all, coachAll, "all dates after Forward");

      step = "reader route settling";
      for (const address of ["add&map=haven", "edit&id=fictional-00", "five&map=haven", "map&map=wrong", "nonsense"]) {
        // Observe the browser's initial navigation separately from the app's replaceState.
        const initialLength = await reader.evaluate(() => history.length);
        await open(reader, base + maps + address + hashA, "Open reader address " + address);
        await receiverAt(maps, coachMaps, "settled " + address);
        require(await reader.evaluate(() => history.length) === initialLength + 1, address + " added a history step when it settled");
      }

      step = "reader same-tab replacement";
      await open(coach, base + maps, "Open coach maps before alternate backup");
      await poll(coach, () => Boolean(document.querySelector(".scrim-maps")), null, "Coach maps did not finish loading");
      await coach.evaluate(() => {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith("c9path.our-scrims:")) localStorage.removeItem(key);
        }
      });
      await reload(coach, "Reset coach for alternate backup");
      await waitText(coach, ".lead", "64 example scrims", "Coach did not return to example after reset");
      await upload(coach, fixtures.variant);
      await waitText(coach, ".lead", "1 scrim recorded in this browser", "Coach alternate backup has the wrong count");
      const urlB = await copyLink(coach);
      const hashB = new URL(urlB).hash;
      payloads.add(hashB);
      const newMapLink = async () => {
        await poll(reader, () => document.querySelector(".lead")?.textContent.trim().endsWith("· 1 scrim"),
          null, "Same-tab maps still show the previous link");
        await checkReader(reader, hashB);
        require(!(await reader.locator("main").innerText()).includes("64 scrims"), "Same-tab maps kept the old count");
      };
      await pasteHash(reader, hashB, "Replacing the maps hash did not open a new receiver document");
      await newMapLink();
      await open(reader, base + haven + hashA, "Open first link on Haven");
      await receiverAt(haven, coachHaven, "first Haven link");
      await pasteHash(reader, hashB, "Replacing the Haven hash did not open a new receiver document");
      await waitText(reader, ".scrim-list__opp", "Second Link Owls", "Same-tab Haven still shows the previous link");
      require(await reader.locator(rowCount).count() === 1, "Same-tab Haven kept old rows");
      await checkReader(reader, hashB);
      await open(reader, urlA, "Paste first link exactly as copied over Haven");
      await receiverAt(maps, coachMaps, "maps from pasted link");
      await open(reader, urlB, "Paste second link exactly as copied over maps");
      await newMapLink();
      await pasteHash(reader, fixtures.playerHash, "Replacing the scrim hash did not open a new player document");
      await poll(reader, () => document.querySelector("main.screen--player h1")?.textContent.includes("Link Player"),
        null, "Player link did not replace the scrim receiver");

      step = "damaged and wanted-only links";
      const at = 25;
      const flipped = hashA.slice(0, at) + (hashA[at] === "A" ? "B" : "A") + hashA.slice(at + 1);
      for (const [label, hash] of [["changed character", flipped], ["cut link", hashA.slice(0, -14)], ["new version", hashA.replace("#s=1.", "#s=2.")]]) {
        payloads.add(hash);
        await pasteHash(reader, hash, "Opening " + label + " did not reload the receiver");
        await waitText(reader, "main [role=alert]", damaged, label + " did not show the damage message");
        require((await reader.locator("main").innerText()).trim() === damaged, label + " shows text besides the damage message");
        await checkReader(reader, hash);
        if (label === "changed character") await inspect(reader, look + "/reader damaged");
      }
      await open(reader, fivesUrl, "Open wanted-only link");
      await waitText(reader, heading, "No scrims yet.", "Wanted-only link has the wrong headline");
      await checkReader(reader, new URL(fivesUrl).hash);
      require(!/write down|choose the five we want|start with your own/i.test(await reader.locator("main").innerText()),
        "Wanted-only reader asks the reader to write");
      await inspect(reader, look + "/reader fives");
      await takeShot(reader, look, "receiver-fives");

      step = "coach blocked clipboard";
      await link(coach, "Add a scrim").click();
      await button(coach, "Haven").click();
      await save(coach, "Just Saved Cats");
      await coach.evaluate(() => {
        navigator.clipboard.writeText = () => Promise.reject(new Error("Clipboard blocked for this check"));
      });
      for (let press = 0; press < 2; press++) {
        await watchLive(coach);
        await button(coach, copyName).click();
        await selected(coach, "Blocked copy press " + (press + 1) + " did not focus and select the entire link");
        await announced(coach, blocked, "Blocked copy press " + (press + 1) + " was not announced", press > 0);
        await onlyBanner(coach, blocked);
        await coach.locator(".scrim-copy-box input").evaluate((field) => field.setSelectionRange(1, 2));
      }
      await inspect(coach, look + "/coach blocked");
      // Reselect for the picture after deliberately disturbing selection in the repeat test.
      await coach.locator(".scrim-copy-box input").evaluate((field) => field.select());
      await takeShot(coach, look, "coach-blocked");
      await watchLive(coach);
      await upload(coach, '{"format":"our-scrims",');
      await waitText(coach, banner, fileError, "Damaged backup did not replace the blocked copy banner");
      await announced(coach, fileError, "Damaged backup after blocked copy was not announced");
      await onlyBanner(coach, fileError);
      require(await coach.locator(".scrim-copy-box input").count() === 0, "Blocked copy field survived the damaged backup");
      await inspect(coach, look + "/coach damaged backup");
      await reload(coach, "Restore native clipboard for long link");
      await waitText(coach, ".lead", "2 scrims recorded in this browser", "Coach did not return after damaged backup");

      step = "coach long and oversized links";
      const manyScrims = (number) => Array.from({ length: number }, (_, i) => {
        // Distinct fictional teams rather than repeating rows that gzip could collapse.
        const mix = (n) => (Math.imul(i + n, 0x9e3779b1) >>> 0).toString(36);
        return { ...fixtures.exampleRows[i % fixtures.exampleRows.length], id: "many-" + i, opponent: "Club " + mix(1) + " " + mix(284) };
      });
      const seedMany = async (rows) => {
        await coach.evaluate((scrims) => {
          const prefix = "c9path.our-scrims:";
          for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
          localStorage.setItem(prefix + "started", JSON.stringify({ version: 1, value: true }));
          for (const scrim of scrims) {
            localStorage.setItem(prefix + "scrim:" + scrim.id, JSON.stringify({ version: 1, value: scrim }));
          }
        }, rows);
        await reload(coach, "Reload coach maps with " + rows.length + " scrims");
        await waitText(coach, ".lead", rows.length + " scrims recorded in this browser", "Coach missed some seeded scrims");
      };
      const longRows = manyScrims(180);
      await seedMany(longRows);
      const longUrl = await copyLink(coach, { extra: true });
      require(longUrl.length > 1900, "Long-link fixture is under the Discord limit");
      const longLine = "This link has " + longUrl.length.toLocaleString("en-US") + " characters, so it may not fit into one Discord message.";
      await waitText(coach, ".scrim-banner__extra", longLine, "Long-link banner does not report the exact clipboard length");
      await waitText(coach, live, copied + " " + longLine, "Long-link warning was not announced");
      await inspect(coach, look + "/coach long");
      await takeShot(coach, look, "coach-long");
      const longHash = new URL(longUrl).hash;
      payloads.add(longHash);
      await open(reader, base + all + longHash, "Open all rows of the long link");
      await waitText(reader, heading, "All scrims by date", "Long link did not open");
      const names = await reader.locator(".scrim-list__opp").allTextContents();
      require(JSON.stringify(names.sort()) === JSON.stringify(longRows.map((row) => row.opponent).sort()), "Long link lost or changed scrims");
      await checkReader(reader, longHash);
      await inspect(reader, look + "/reader long");
      await seedMany(manyScrims(2000));
      await withForeground(coach, async () => {
        await coach.evaluate(() => navigator.clipboard.writeText("Clipboard before oversized scrim link"));
        await watchLive(coach);
        await button(coach, copyName).click();
        await waitText(coach, banner, refused, "Oversized book did not show the link refusal");
        await announced(coach, refused, "Oversized link refusal was not announced");
        require(await readClipboard(coach) === "Clipboard before oversized scrim link", "Oversized link changed the clipboard");
      });
      await inspect(coach, look + "/coach oversized");

      step = "reader storage and requests";
      require(JSON.stringify(await storage(reader)) === JSON.stringify(before), "Reader storage changed byte for byte");
      const fragments = new Set();
      for (const hash of payloads) {
        const body = hash.slice(hash.indexOf(".") + 1);
        for (let i = 0; i + 16 <= body.length; i++) fragments.add(body.slice(i, i + 16));
      }
      const captured = await Promise.all(requests);
      require(captured.length > 0 && !unreadableRequests.length, "Reader request monitor could not inspect every request");
      for (const fields of captured) {
        for (const field of fields) {
          for (let i = 0; i + 16 <= field.length; i++) {
            require(!fragments.has(field.slice(i, i + 16)), "A reader request carried at least 16 characters of a link payload");
          }
        }
      }
      await reader.close();

      step = "coach copy reset from another tab";
      await seedMany(fixtures.exampleRows);
      await copyLink(coach);
      const otherTab = await coachContext.newPage();
      await otherTab.bringToFront();
      await open(otherTab, base + "?scrims=add&map=haven", "Open add form in another coach tab");
      await poll(otherTab, () => Boolean(document.querySelector("#scrim-opponent")), null, "Other coach tab's add form did not appear");
      await save(otherTab, "Other Tab Cats");
      await coach.bringToFront();
      await waitText(coach, ".lead", "65 scrims recorded in this browser", "First coach tab did not see the other tab's save");
      await copyCleared(coach, "Copy banner or button state survived another tab saving");
      require(!errors.length, "App console errors: " + errors.join(" | "));
    } catch (e) {
      problems.push(look + "/" + step + ": " + e.message);
    } finally {
      await Promise.all([coachContext.close(), readerContext.close()]);
    }
  };

  // The caller supplies a page for browser access. Close it to cap the two lanes at four open pages.
  await page.close();
  await Promise.all(["white", "black"].map(runLook));
  return { problems, screens, seconds: Math.round((Date.now() - start) / 1000) };
};
