// "Try again" on the veto screen: two controls (the line "For us" and the open panel) share one request, both are busy together,
// the focus stays on the pressed button while it waits and when the try fails, and when the games arrive it moves to what took the
// button's place (the line, the panel title, the title of the reasons) only if the button held it when it went. Never moved: after a
// tab away, a click elsewhere, a panel closed meanwhile, another match, Back, a late answer. Synthetic made-up data only (the dev
// server on 5199 serving made-up.mjs and made-up-record.mjs output); answers are held, failed or passed on with page.route.
// Playwright function `async (page) => ...`. An empty problem list is a pass; the last part is a negative control: the same check run
// against a page whose button is `disabled` (as before) must report a lost focus.
async (page) => {
  const BASE = globalThis.PATH_BASE ?? "http://127.0.0.1:5199";
  const LOOKS = globalThis.PATH_LOOKS ?? ["white", "black"];
  const SIZES = (globalThis.PATH_SIZES ?? [[1440, 900, "desktop"], [390, 844, "phone"]]);
  const problems = [];
  const notes = [];
  const bad = (tag, what, detail = "") => problems.push(`${tag} ${what}${detail ? `: ${detail}` : ""}`);
  const matches = await (await page.request.get(`${BASE}/prep-data/matches.json`)).json();
  const [A, B] = matches.map((m) => m.series);
  const openMap = "bind";
  const url = (s) => `**/prep-data/${s}/match_record.json`;
  const NEGATIVE = globalThis.PATH_NEGATIVE === true; // the control: buttons are made `disabled` by a script while busy, as before

  for (const look of LOOKS) for (const [W, H, kind] of SIZES) {
    const tag = `${look} ${kind}`;
    const ctx = await page.context().browser().newContext({ viewport: { width: W, height: H }, colorScheme: look === "black" ? "dark" : "light" });
    await ctx.addInitScript((l) => { try { localStorage.setItem("opponent-scout:look", l); } catch {} }, look);
    const errors = [];
    // A script of answers for A's record: "fail" (503), "pass" (the real file), "hold" (waits for release(), then the real file).
    let steps = []; let n = 0; const holds = [];
    const script = (...s) => { steps = s; n = 0; holds.length = 0; };
    await ctx.route(url(A), async (r) => {
      const step = steps[n++] ?? "pass";
      if (step === "fail") return r.fulfill({ status: 503, body: "later" });
      if (step === "hold-fail") { await new Promise((ok) => holds.push(ok)); return r.fulfill({ status: 503, body: "later" }); }
      if (step === "hold") await new Promise((ok) => holds.push(ok));
      return r.fallback();
    });
    if (NEGATIVE) await ctx.addInitScript(() => { new MutationObserver(() => document.querySelectorAll('.retry__btn[aria-disabled="true"]').forEach((b) => { if (!b.disabled) b.disabled = true; })).observe(document, { subtree: true, attributes: true, childList: true }); });
    const release = async (p) => { while (holds.length) holds.shift()(); await p.waitForTimeout(350); };
    const open = async (q) => {
      const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.setDefaultNavigationTimeout(30000);
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_FAILED|503/.test(m.text()) && errors.push(m.text()));
      await p.goto(`${BASE}/path.html${q}`, { waitUntil: "networkidle" }); await p.waitForSelector("main h1", { state: "attached" }); await p.waitForTimeout(200);
      return p;
    };
    // What holds the focus, in words: the pressed button by its place, or the element that took over, or the page.
    const at = (p) => p.evaluate(() => {
      const a = document.activeElement; if (!a || a === document.body) return "page";
      if (a.matches(".retry__btn")) return a.closest(".vpanel") ? "button:panel" : a.closest(".vline__for") ? "button:line" : "button:why";
      if (a.matches(".vfor")) return "line";
      if (a.matches(".vpanel__title")) return "panel-title";
      if (a.matches("h1")) return "h1";
      return a.tagName.toLowerCase() + "." + String(a.className).split(" ")[0];
    });
    const ui = (p) => p.evaluate(() => ({
      btns: [...document.querySelectorAll(".retry__btn")].map((b) => ({ where: b.closest(".vpanel") ? "panel" : b.closest(".vline__for") ? "line" : "why", off: b.getAttribute("aria-disabled") === "true", dis: b.disabled, inDom: b.isConnected })),
      texts: [...document.querySelectorAll(".retry__text")].map((e) => e.textContent),
      title: document.querySelector(".vpanel__title")?.textContent ?? null, vfor: document.querySelector(".vfor")?.textContent ?? null,
      url: location.search, hist: history.length,
    }));
    const expect = (cond, what, detail) => { if (!cond) bad(tag, what, typeof detail === "string" ? detail : JSON.stringify(detail)); };

    try {
    // ---- 1. keyboard on the panel's button: busy together, one request, focus kept, failure, then success to the panel title
    script("fail", "hold-fail", "fail", "pass");
    let p = await open(`?match=${A}&open=${openMap}`);
    let s = await ui(p);
    expect(s.btns.length === 2 && s.texts.every((t) => /503/.test(t)), "1 two controls with the cause", s);
    await p.locator(".vpanel .retry__btn").focus(); expect((await at(p)) === "button:panel", "1 focus on the panel's button", await at(p));
    await p.keyboard.press("Enter"); await p.waitForTimeout(250);
    s = await ui(p);
    expect(s.btns.length === 2 && s.btns.every((b) => b.off) && s.texts.every((t) => t === "Loading games"), "1 both busy together", s);
    expect(s.btns.every((b) => !b.dis), "1 busy buttons are not `disabled` (that drops the focus)", s);
    expect((await at(p)) === "button:panel", "1 focus stays on the pressed button while busy", await at(p));
    await p.keyboard.press("Enter"); await p.keyboard.press("Space"); await p.locator(".vline__for .retry__btn").dispatchEvent("click"); // the other control, pressed without moving the focus (a real click would move it, which is its own press) await p.waitForTimeout(150);
    expect(n === 2, "1 presses while busy make no request", `${n} requests`);
    await release(p);
    s = await ui(p);
    expect(s.btns.length === 2 && s.btns.every((b) => !b.off) && s.texts.every((t) => /503/.test(t)), "1 after the failure: notice with the cause, buttons on again", s);
    expect((await at(p)) === "button:panel", "1 the focus is still on the same button after a failure", await at(p));
    await p.keyboard.press("Enter"); await p.waitForTimeout(500);
    expect(n === 3, "1 one press one request", `${n}`);
    expect((await at(p)) === "button:panel", "1 failed again: focus kept", await at(p));
    await p.keyboard.press("Space"); await p.waitForTimeout(600); s = await ui(p);
    expect(n === 4 && s.btns.length === 0 && s.title && s.vfor, "1 success: the games are drawn in both places", { n, s });
    expect((await at(p)) === "panel-title", "1 success: focus on the panel title", await at(p));
    expect(s.url === `?match=${A}&open=${openMap}`, "1 address unchanged", s.url);
    await p.close();

    // ---- 2. the line's button with the mouse: success moves to the line "For us" (the button had the focus after a click)
    script("fail", "pass");
    p = await open(`?match=${A}&open=${openMap}`);
    await p.locator(".vline__for .retry__btn").click(); await p.waitForTimeout(600); s = await ui(p);
    expect(s.btns.length === 0 && s.vfor, "2 success with the mouse on the line's button", s);
    expect((await at(p)) === "line", "2 focus on the line For us", await at(p));
    await p.close();

    // ---- 3. no focus theft: the focus left the button for a card before the answer came; a click on empty page; a tab away
    for (const away of ["card", "blank", "tab"]) {
      script("fail", "hold");
      p = await open(`?match=${A}&open=${openMap}`);
      await p.locator(".vpanel .retry__btn").focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
      if (away === "card") await p.locator("a.vcard").first().focus();
      if (away === "blank") await p.mouse.click(2, H - 3);
      if (away === "tab") await p.keyboard.press("Tab");
      const before = await at(p);
      await release(p); s = await ui(p);
      const after = await at(p);
      expect(s.btns.length === 0 && s.title, `3 ${away}: the games were drawn`, s);
      expect(after === before && !/^(line|panel-title|h1)$/.test(after), `3 ${away}: the focus did not move`, `${before} -> ${after}`);
      await p.close();
    }

    // ---- 4. the panel closed while the button waits (a card pressed), then the answer: no move
    script("fail", "hold");
    p = await open(`?match=${A}&open=${openMap}`);
    await p.locator(".vpanel .retry__btn").focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(200);
    await p.locator("a.vcard[aria-current]").click(); await p.waitForTimeout(250);
    const closed = await at(p);
    await release(p);
    expect((await at(p)) === closed && closed !== "line", "4 panel closed meanwhile: the focus stays where the press put it", `${closed} -> ${await at(p)}`);
    await p.close();

    // ---- 5. Back with the button focused and the answer late, then forward again: nothing moves, nothing stale
    script("fail", "hold");
    p = await open(`?match=${A}`);
    await p.locator("a.vcard").nth(1).click(); await p.waitForTimeout(300);
    await p.locator(".vline__for .retry__btn").focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(200);
    await p.goBack(); await p.waitForTimeout(250); await p.goForward(); await p.waitForTimeout(250);
    await release(p);
    const aft5 = await at(p);
    expect(!/^(line|panel-title)$/.test(aft5) || aft5 === "page", "5 back and forward with a late answer: no theft", aft5);
    await p.close();

    // ---- 6. a match switch with the answer of the first one late: never taken over by the other screen
    script("fail", "hold");
    p = await open(`?match=${A}&open=${openMap}`);
    await p.locator(".vline__for .retry__btn").focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(200);
    await p.locator(".crumb a").first().click(); await p.waitForTimeout(400);
    const lists = await p.evaluate(() => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")).filter((h) => /match=/.test(h) && !/&/.test(h.replace(/^.*match=\d+/, ""))));
    const toB = lists.find((h) => h.includes(`match=${B}`));
    if (toB) { await p.locator(`a[href$="${toB.replace(/^.*path\.html/, "")}"]`).first().click(); await p.waitForTimeout(500); }
    else notes.push(`${tag}: no direct link to B on the list, the switch went by the list only`);
    const before6 = await at(p);
    await release(p);
    expect((await at(p)) === before6, "6 a late answer of the other match moves nothing", `${before6} -> ${await at(p)}`);
    expect(new URL(p.url()).searchParams.get("match") === (toB ? B : null), "6 (address)", p.url());
    await p.close();

    // ---- 7. direct link to the reasons screen: failure kept on focus, success to the title
    script("fail", "fail", "pass");
    p = await open(`?match=${A}&show=why`);
    await p.locator(".retry__btn").focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(500);
    expect((await at(p)) === "button:why", "7 reasons screen: failure keeps the focus", await at(p));
    await p.keyboard.press("Enter"); await p.waitForTimeout(600); s = await ui(p);
    expect(s.btns.length === 0 && (await p.locator("table").count()) > 0, "7 reasons screen: the table is drawn", s);
    expect((await at(p)) === "h1", "7 reasons screen: focus on the title", await at(p));
    await p.close();

    // ---- 8. a direct link to a ready record never moves the focus; the first draw takes none
    script("pass");
    p = await open(`?match=${A}&open=${openMap}`);
    expect((await at(p)) === "page", "8 direct link: the focus is not taken", await at(p));
    await p.close();

    expect(errors.length === 0, "console or page errors", errors.join(" | "));
    } catch (e) { bad(tag, "the check stopped", String(e.message).split("\n")[0]); }
    finally { while (holds.length) holds.shift()(); await ctx.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {}); await ctx.close(); }
  }
  return JSON.stringify({ negative: NEGATIVE, problems, notes }, null, 1);
}
