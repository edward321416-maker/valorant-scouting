// PC desktop only. Browser check of the opponent veto in the owner's scope (selection, veto with the selected map's record, direct
// meetings, expected fives): SYNTHETIC records and preps served by page.route from each match's own prep (no real data).
//  1. unknown pool: the way to try again stays also with the panel closed; with the panel open there is one; no legend for squares that
//     are not drawn; the card words never say "does not play it" for games that exist but cannot be read
//  2. per-map denominators: counts and the title follow each map's own count of vetoes seen
//  3. Back and in-app Back from the agents screen: the panel of the chosen map and the focus on its card come back (A to B, then Back
//     with the record answered, delayed, and failed)
//  4. the awaited record of a match is cancelled when another match is chosen, and a map change of the same match asks nothing more
//  5. contrast of every text of these screens on what lies under it, in both looks
// Run in Playwright with {"PATH_BASE": "...", "PATH_LOOKS": [...]}. An empty problem list is a pass.
async (page) => {
  const BASE = globalThis.PATH_BASE ?? "http://127.0.0.1:5199";
  const LOOKS = globalThis.PATH_LOOKS ?? ["white", "black"];
  const problems = [];
  const bad = (tag, what, detail = "") => problems.push(`${tag} ${what}${detail ? `: ${detail}` : ""}`);
  const notes = [];
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const matches = await (await page.request.get(`${BASE}/prep-data/matches.json`)).json();
  const preps = {};
  for (const m of matches) preps[m.series] = await (await page.request.get(`${BASE}/prep-data/${m.series}/match_prep.json`)).json();
  const K = matches.map((m) => m.series).filter((s) => preps[s].pool.status === "known");
  const A = K[0], B = K[1];
  const U = matches.map((m) => m.series).find((s) => preps[s].pool.status !== "known");
  if (!A || !B || !U) return { problems: ["needs two known-pool matches and one unknown-pool match in the data folder"] };
  const five = (tag) => Array.from({ length: 5 }, (_, i) => ({ id: `${tag}${i + 1}`, name: `${tag}-p${i + 1}`, agent: "omen" }));
  let nextGame = 0; // every game of a side has its own number: the reader refuses the same game twice
  const game = (map, won, score, f, name, date) => ({ series_id: "8001", game_number: (nextGame += 1), date, map, opponent: { id: "r1", name }, score, won, five: f });
  const recordFor = (prep) => {
    const U5 = five("us"), T5 = five("them");
    const rep = (n, f) => Array.from({ length: n }, f);
    const maps = prep.maps.map((m) => m.map);
    const day = new Date(Date.parse(prep.as_of.cutoff_utc) - 86_400_000).toISOString().slice(0, 10); // a day before THIS match's cutoff
    const mk = (id, f, leftOut) => ({ team_id: String(id), left_out: leftOut, lineup: { date: day, players: f.map(({ id, name }) => ({ id, name })) }, games: maps.slice(0, 2).flatMap((map) => rep(3, () => game(map, true, [13, 8], f, "Rivals", day))) });
    return { schema_version: 1, kind: "match_record", target_series_id: prep.as_of.target_series_id, as_of: { cutoff_utc: prep.as_of.cutoff_utc }, us: mk(prep.teams.us.team_id, U5, {}), them: mk(prep.teams.them.team_id, T5, { [maps[2]]: 2 }) };
  };
  const json = (o) => ({ status: 200, contentType: "application/json", body: JSON.stringify(o) });
  const recUrl = (s) => `**/prep-data/${s}/match_record.json`;

  for (const look of LOOKS) {
    const tag = `${look} desktop`;
    const ctx = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 }, colorScheme: look === "black" ? "dark" : "light" });
    await ctx.addInitScript((l) => { try { localStorage.setItem("opponent-scout:look", l); } catch {} }, look);
    const errors = [];
    const aborted = [];
    const reqs = [];
    const open = async () => {
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_FAILED|ERR_ABORTED/.test(m.text()) && errors.push(m.text()));
      p.on("request", (q) => /match_record\.json/.test(q.url()) && reqs.push(q.url().match(/prep-data\/(\d+)\//)[1]));
      p.on("requestfailed", (q) => /match_record\.json/.test(q.url()) && /ABORTED|aborted/i.test(q.failure()?.errorText ?? "") && aborted.push(q.url().match(/prep-data\/(\d+)\//)[1]));
      return p;
    };
    const goto = async (p, q) => { await p.goto(`${BASE}/path.html${q}`, { waitUntil: "domcontentloaded" }); await p.waitForSelector("main h1", { state: "attached" }); await p.waitForTimeout(200); };
    const reset = async () => { for (const s of [A, B, U]) await ctx.unroute(recUrl(s)).catch(() => {}); reqs.length = 0; aborted.length = 0; };
    const focusOf = (p) => p.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}|${a.className}|${(a.textContent || "").slice(0, 24).replace(/\s+/g, " ")}` : null; });
    const panelOf = (p) => p.evaluate(() => document.querySelector("#vpanel .vpanel__title")?.textContent ?? null);
    const lookup = async (p, extra = {}) => p.evaluate(() => ({
      retry: [...document.querySelectorAll(".retry")].map((n) => ({ text: n.querySelector(".retry__text")?.textContent, btn: !!n.querySelector("button") })),
      legend: !!document.querySelector(".vkey"),
      counts: [...document.querySelectorAll("a.vcard")].map((a) => [a.querySelector(".cc-name")?.textContent.trim(), a.querySelector(".cc-rate[data-team=them] > span:last-child")?.textContent]),
      squares: [...document.querySelectorAll("a.vcard")].map((a) => [a.querySelector(".cc-name")?.textContent.trim(), a.querySelectorAll(".square").length]),
      words: [...document.querySelectorAll("a.vcard")].map((a) => [a.querySelector(".cc-name")?.textContent.trim(), a.querySelector(".cc-rate[data-team=them] small")?.textContent ?? null]),
      title: document.querySelector(".cc-heading p")?.textContent,
      forUs: document.querySelector(".vline > span")?.textContent ?? null,
    }));

    let p, s, fails, calls;
    try {
      { const SECTION = "1 unknown pool"; try {
      // ---- 1. unknown pool
      await reset();
      fails = 0;
      await ctx.route(recUrl(U), (r) => { fails++; return fails === 1 ? r.fulfill({ status: 500, body: "boom" }) : r.fulfill(json(recordFor(preps[U]))); });
      p = await open();
      await goto(p, `?match=${U}`);
      await p.waitForSelector(".retry button");
      s = await lookup(p);
      if (s.retry.length !== 1 || !s.retry[0].btn) bad(tag, "unknown pool, panel closed: no way to try again", JSON.stringify(s.retry));
      if (s.legend) bad(tag, "unknown pool: the legend of squares is shown with no squares");
      if (s.squares.some(([, n]) => n > 0)) bad(tag, "unknown pool: squares are drawn");
      if (s.forUs !== "Season maps · Pool unknown" || await p.locator(".why").count()) bad(tag, "unknown pool: the line", s.forUs);
      await globalThis.PATH_CAPTURE?.(p, `unknown-pool-failed-${look}.png`);
      await p.click(".retry button");
      await p.waitForFunction(() => !document.querySelector(".retry"));
      s = await lookup(p);
      if (s.retry.length) bad(tag, "the notice stays after a good answer");
      const f1 = await focusOf(p);
      if (!/vfor/.test(f1)) bad(tag, "after Try again the focus is not on the line", f1);
      await globalThis.PATH_CAPTURE?.(p, `unknown-pool-ready-${look}.png`);
      if (s.words[2]?.[1] !== "No verified sample" || await p.locator(".cc-advice, .why").count())
        bad(tag, "unverified map or unsupported advice", JSON.stringify(s.words));
      await p.close();
      } catch (e) { bad(tag, "CRASH in " + SECTION, `${String(e.message).split("\n")[0]} at ${String(e.stack).split("\n").find((l) => /<anonymous>:\d+/.test(l))?.trim()}`); await ctx.pages().reduce(async (a, q) => { await a; if (q !== page) await q.close().catch(() => {}); }, Promise.resolve()); } }
      { const SECTION = "1b unknown pool, panel open"; try {
      // with the panel open: one way to try again, in the panel
      await reset();
      fails = 0;
      await ctx.route(recUrl(U), (r) => r.fulfill({ status: 500, body: "boom" }));
      p = await open();
      const uMap = preps[U].maps[0].map;
      await goto(p, `?match=${U}&open=${uMap}`);
      await p.waitForSelector("#vpanel .retry button");
      s = await lookup(p);
      if (s.retry.length !== 1) bad(tag, "unknown pool, panel open: not exactly one way to try again", JSON.stringify(s.retry));
      await p.close();

      } catch (e) { bad(tag, "CRASH in " + SECTION, `${String(e.message).split("\n")[0]} at ${String(e.stack).split("\n").find((l) => /<anonymous>:\d+/.test(l))?.trim()}`); await ctx.pages().reduce(async (a, q) => { await a; if (q !== page) await q.close().catch(() => {}); }, Promise.resolve()); } }
      { const SECTION = "2 per-map denominators"; try {
      // ---- 2. per-map denominators (a prep of A with its own counts per map, served by the test)
      await reset();
      const prepA = clone(preps[A]);
      const mapsA = prepA.maps.map((m) => m.map);
      prepA.maps[0].veto_this_stage.them = { vetoes_seen: 3, picked: 0, banned: 2 };
      prepA.maps[1].veto_this_stage.them = { vetoes_seen: 6, picked: 0, banned: 2 };
      for (const m of prepA.maps.slice(2)) m.veto_this_stage.them = { vetoes_seen: 6, picked: 0, banned: 0 };
      await ctx.route(`**/prep-data/${A}/match_prep.json`, (r) => r.fulfill(json(prepA)));
      await ctx.route(recUrl(A), (r) => r.fulfill(json(recordFor(prepA))));
      p = await open();
      await goto(p, `?match=${A}`);
      await p.waitForSelector("a.vcard");
      s = await lookup(p);
      const sq = Object.fromEntries(s.counts.map(([n, c]) => [n.toLowerCase(), c]));
      if (sq[mapsA[0]] !== "Pick 0/3Ban 2/3" || sq[mapsA[1]] !== "Pick 0/6Ban 2/6") bad(tag, "counts are not per map", JSON.stringify(sq));
      if (s.legend || s.squares.some(([, n]) => n)) bad(tag, "obsolete legend or squares");
      const name = (m) => m.charAt(0).toUpperCase() + m.slice(1);
      if (!new RegExp(`ban ${name(mapsA[0])}\\.`).test(s.title) || new RegExp(name(mapsA[1])).test(s.title)) bad(tag, "title: 2 of 3 bans counts, 2 of 6 does not", s.title);
      await p.close();
      await ctx.unroute(`**/prep-data/${A}/match_prep.json`);

      } catch (e) { bad(tag, "CRASH in " + SECTION, `${String(e.message).split("\n")[0]} at ${String(e.stack).split("\n").find((l) => /<anonymous>:\d+/.test(l))?.trim()}`); await ctx.pages().reduce(async (a, q) => { await a; if (q !== page) await q.close().catch(() => {}); }, Promise.resolve()); } }
      { const SECTION = "3 Back"; try {
      // ---- 3. Back restores the chosen map's panel and the focus on its card
      for (const mode of ["answered", "held", "failed"]) {
        await reset();
        let release;
        const gate = new Promise((res) => (release = res));
        for (const sid of [A, B]) await ctx.route(recUrl(sid), async (r) => {
          if (mode === "held" && sid === B) await gate;
          return mode === "failed" && sid === B ? r.fulfill({ status: 500, body: "boom" }) : r.fulfill(json(recordFor(preps[sid])));
        });
        p = await open();
        await goto(p, `?match=${A}&open=${preps[A].maps[1].map}`);
        await p.waitForSelector("#vpanel .vpanel__title");
        await p.click('nav[aria-label="Where you are"] a');
        await p.waitForSelector("main h1");
        await p.click(`a[href^="?match=${B}"]`);
        await p.waitForSelector("a.vcard");
        const card = (await p.$$("a.vcard"))[2];
        const chosen = (await card.$eval(".cc-name", (e) => e.textContent.trim())).toLowerCase();
        await card.click();
        await p.waitForFunction((m) => new URLSearchParams(location.search).get("open") === m, chosen);
        await p.click(".cc-links > a:last-child");
        await p.waitForSelector(".steps__back");
        const back = (cond) => p.waitForFunction((m) => new URLSearchParams(location.search).get("open") === m && !!document.querySelector("#vpanel"), chosen).then(() => p.waitForTimeout(200));
        // browser Back
        await p.goBack();
        await back();
        let f = await focusOf(p);
        if (!await p.evaluate(() => document.activeElement.matches(".cc-stats[aria-expanded=true]"))) bad(`${tag} ${mode}`, "browser Back: the focus is not on the chosen card", f);
        if (mode === "answered" && !(await panelOf(p))) bad(`${tag} ${mode}`, "browser Back: the panel has no record");
        if (mode === "failed" && !(await p.$("#vpanel .retry button"))) bad(`${tag} ${mode}`, "browser Back: no way to try again in the panel");
        await p.goForward();
        await p.waitForSelector(".steps__back");
        const href = await p.getAttribute(".steps__back", "href");
        if (!new RegExp(`open=${chosen}$`).test(href)) bad(`${tag} ${mode}`, "in-app back does not lead to the chosen map's panel", href);
        await p.click(".steps__back");
        await back();
        f = await focusOf(p);
        if (!await p.evaluate(() => document.activeElement.matches(".cc-stats[aria-expanded=true]"))) bad(`${tag} ${mode}`, "in-app Back: the focus is not on the chosen card", f);
        if (mode === "held") {
          release();
          await p.waitForSelector("#vpanel .vpanel__title");
          f = await focusOf(p);
          if (!await p.evaluate(() => document.activeElement.matches(".cc-stats[aria-expanded=true]"))) bad(`${tag} held`, "the late answer took the focus from the card", f);
        }
        await p.close();
        release?.();
      }

      } catch (e) { bad(tag, "CRASH in " + SECTION, `${String(e.message).split("\n")[0]} at ${String(e.stack).split("\n").find((l) => /<anonymous>:\d+/.test(l))?.trim()}`); await ctx.pages().reduce(async (a, q) => { await a; if (q !== page) await q.close().catch(() => {}); }, Promise.resolve()); } }
      { const SECTION = "4 cancel"; try {
      // ---- 4. cancel the awaited record of a match when another is chosen; a map change of the same match asks nothing more
      await reset();
      calls = 0;
      let releaseA;
      const gateA = new Promise((res) => (releaseA = res));
      await ctx.route(recUrl(A), async (r) => { calls++; if (calls === 1) { await gateA.catch(() => {}); return r.abort().catch(() => {}); } return r.fulfill(json(recordFor(preps[A]))); });
      await ctx.route(recUrl(B), (r) => r.fulfill(json(recordFor(preps[B]))));
      p = await open();
      await goto(p, `?match=${A}`);
      await p.waitForTimeout(300);
      // another match is chosen while A's record is awaited
      await p.click('nav[aria-label="Where you are"] a');
      await p.waitForSelector("main h1");
      await p.click(`a[href^="?match=${B}"]`);
      await p.waitForSelector("a.vcard");
      await p.waitForTimeout(400);
      releaseA();
      await p.waitForTimeout(300);
      if (!aborted.includes(A)) bad(tag, "A's awaited record was not cancelled when B was chosen", `aborted=${aborted}`);
      // back to A: a second request, its answer fills it
      await p.goBack();
      await p.goBack();
      await p.waitForSelector("a.vcard");
      await p.waitForFunction(() => !!document.querySelector(".vfor") && !document.querySelector(".retry"), null, { timeout: 8000 }).catch(() => bad(tag, "A did not fill after coming back"));
      if (reqs.filter((x) => x === A).length !== 2) bad(tag, "A was asked for", `${reqs.filter((x) => x === A).length} times, wanted 2`);
      // map changes inside A: no more requests
      const before = reqs.length;
      for (const c of (await p.$$("a.vcard")).slice(0, 3)) { await c.click(); await p.waitForTimeout(120); }
      if (reqs.length !== before) bad(tag, "a map change of the same match asked for the record again", `${reqs.length - before} requests`);
      notes.push(`${tag}: cancelled ${aborted.join(",")}; requests for A ${reqs.filter((x) => x === A).length}`);
      await p.close();

      } catch (e) { bad(tag, "CRASH in " + SECTION, `${String(e.message).split("\n")[0]} at ${String(e.stack).split("\n").find((l) => /<anonymous>:\d+/.test(l))?.trim()}`); await ctx.pages().reduce(async (a, q) => { await a; if (q !== page) await q.close().catch(() => {}); }, Promise.resolve()); } }
      // ---- 5. contrast and screens
      await reset();
      for (const sid of [A, B, U]) await ctx.route(recUrl(sid), (r) => r.fulfill(json(recordFor(preps[sid]))));
      for (const [name, q] of [["veto", `?match=${A}`], ["veto-panel", `?match=${A}&open=${preps[A].maps[0].map}`], ["unknown-pool-panel", `?match=${U}&open=${preps[U].maps[0].map}`]]) {
        p = await open();
        await goto(p, q);
        await p.waitForSelector("a.vcard");
        await p.waitForTimeout(300);
        const c = await p.evaluate(() => {
          const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); const x = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: x[0], g: x[1], b: x[2], a: x[3] ?? 1 }; };
          const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
          const lum = (c) => { const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b); };
          const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
          const under = (el) => { const chain = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) chain.push(c); if (c.a === 1) break; } let b = { r: 255, g: 255, b: 255, a: 1 }; const root = parse(getComputedStyle(document.documentElement).backgroundColor); if (root.a) b = root; for (const c of chain.reverse()) b = over(c, b); return b; };
          const out = [];
          for (const el of document.querySelectorAll("main *, .bar *")) {
            const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
            if (!own || el.closest(".sr")) continue;
            const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); if (r.width < 1 || cs.visibility === "hidden") continue;
            const bg = under(el); const fg = over(parse(cs.color), bg); const px = parseFloat(cs.fontSize); const large = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700);
            out.push({ t: own.slice(0, 26), r: +ratio(fg, bg).toFixed(2), need: large ? 3 : 4.5 });
          }
          return out;
        });
        const low = c.filter((x) => x.r < x.need);
        if (low.length) bad(`${tag} ${name}`, "text under its contrast", low.slice(0, 5).map((x) => `${x.r}<${x.need} "${x.t}"`).join(" | "));
        notes.push(`${tag} ${name}: ${c.length} texts, min contrast ${Math.min(...c.map((x) => x.r))}`);
        await globalThis.PATH_CAPTURE?.(p, `${name}-${look}.png`);
        await p.close();
      }
      if (errors.length) bad(tag, "console or page errors", errors.slice(0, 2).join(" | "));
    } catch (e) {
      bad(tag, "CRASH", `${String(e.message).split("\n")[0]} at ${String(e.stack).split("\n").find((l) => /<anonymous>:\d+/.test(l))?.trim()}`);
    } finally {
      await ctx.close();
    }
  }
  return { problems, notes };
};
