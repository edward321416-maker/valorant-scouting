// Browser check of the map veto screen and its reasons with match_record.json working, failing, retried and switched (spec 12,
// 04-record-failure-acceptance T1 to T5 for slice C). The dev server serves a made-up folder (node web/tests/browser/made-up.mjs <dir>;
// PREP_DATA_DIR=<dir> npm run dev); page.route answers match_record.json with SYNTHETIC records built here from each match's own
// match_prep.json (no schema beyond web/src/path/record.ts, no real data). For each look (white, black) at 1440x900 and 390x844:
//  - with a good record: the words on the cards, the line for us, "Why we say this", the record under a pressed map, equal to what the
//    page's own pure functions say for that record (and to hand-written expectations for three maps); nothing cut, no scrolling
//    sideways, no scrolling at 1440x900, no console error
//  - one failed load each (404, 500, aborted, HTML with status 200, empty, invalid JSON, another match's record, another cutoff, another
//    kind, four in a five): the notice with the file and the cause where the part stands, "Try again"; groups, title, counts, pictures,
//    back, next and the way as with a good record; none of a word of a card, a percentage, "For us", "Why we say this", a game; the
//    address unchanged; the only failing request is the record's
//  - retry: one press one request, the button off while waiting, presses meanwhile ask nothing, a second failure keeps the notice, a good
//    answer fills the part in place with address and open panel unchanged and a polite announcement; no new request afterwards
//  - a held answer and a switch of map (the panel of the map now open is filled, history entry replaced); a switch of opponent (the late
//    answer never shows in the other match; back shows the first one's own state); another match's file as the answer (unreadable)
//  - Back and Forward with a panel open; the independent screens of the match (habit five, sheet, after) draw with the record blocked and
//    never ask for it; the reasons screen shows its title and the notice
//  - contrast of every text on what lies under it, and of the shapes (tracks, tints, edges) against what touches them
// Prints the problems and the measured contrast; an empty problem list is a pass. It is a Playwright function `async (page) => ...`;
// set globalThis.PATH_BASE. No data is in this file.
async (page) => {
  const BASE = globalThis.PATH_BASE ?? "http://127.0.0.1:5199";
  const LOOKS = globalThis.PATH_LOOKS ?? ["white", "black"];
  const SIZES = [[1440, 900, "desktop"], [390, 844, "phone"]].filter((s) => (globalThis.PATH_DESKTOP_ONLY ? s[2] === "desktop" : true)); // PC-only scope (owner): PATH_DESKTOP_ONLY skips the phone size, the code stays
  const problems = [];
  const bad = (tag, what, detail = "") => problems.push(`${tag} ${what}${detail ? `: ${detail}` : ""}`);
  const contrastRows = [];
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // The synthetic record of a match, from its prep: today's five are the lineup; maps by design (see the table in the comment above).
  const five = (tag, n = 5, from = 1) => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i + from}`, name: `${tag}-p${i + from}`, agent: "omen" }));
  let nextGame = 0; // every game of a side has its own number: the reader refuses the same game twice
  const game = (map, won, score, f, name = "Rivals") => ({ series_id: "8001", game_number: (nextGame += 1), date: "2031-08-01", map, opponent: { id: "r1", name }, score, won, five: f });
  const recordFor = (prep, over = {}) => {
    const U = five("us");
    const T = five("them");
    const O = five("them", 5, 2); // another five (one player different)
    const rep = (n, f) => Array.from({ length: n }, f);
    const us = { team_id: String(prep.teams.us.team_id), left_out: { bind: 1 }, lineup: { date: "2031-08-01", players: U.map(({ id, name }) => ({ id, name })) }, games: [
      ...rep(3, () => game("ascent", true, [13, 5], U)), ...rep(2, () => game("bind", true, [13, 11], U)), ...rep(2, () => game("bind", false, [8, 13], U)), game("haven", true, [13, 9], U), game("haven", false, [9, 13], U),
      game("pearl", true, [13, 5], U), ...rep(2, () => game("split", true, [13, 9], U)),
    ] };
    const them = { team_id: String(prep.teams.them.team_id), left_out: { ascent: 2 }, lineup: { date: "2031-08-01", players: T.map(({ id, name }) => ({ id, name })) }, games: [
      ...rep(2, () => game("ascent", true, [13, 11], T, "Moss")), game("ascent", false, [5, 13], T, "Moss"), game("bind", true, [13, 5], T, "Ash"), game("bind", true, [13, 5], T, "Elm"), game("bind", false, [8, 13], T, "Fern"),
      game("haven", false, [9, 13], T, "Reed"), game("haven", true, [13, 9], T, "Reed"), game("icebox", true, [13, 2], T, "Ivy"),
      game("pearl", true, [13, 9], T), game("split", true, [13, 1], O, "Sage"), game("split", false, [1, 13], O, "Thyme"),
    ] };
    return { schema_version: 1, kind: "match_record", target_series_id: prep.as_of.target_series_id, as_of: { cutoff_utc: prep.as_of.cutoff_utc }, us, them, ...over };
  };
  // The expected words and records are asked of the page's own pure functions, and three are written by hand below.
  const EXPECT_WORD = { ascent: "We win more", bind: "They win more", haven: "Even", icebox: "We don't play it", lotus: "Neither plays it", pearl: "Too few games", split: "Too few games" };

  const matches = await (await page.request.get(`${BASE}/prep-data/matches.json`)).json();
  const preps = {};
  for (const m of matches) preps[m.series] = await (await page.request.get(`${BASE}/prep-data/${m.series}/match_prep.json`)).json();
  const [A, B] = matches.map((m) => m.series);
  const okRecord = { [A]: recordFor(preps[A]), [B]: recordFor(preps[B]) };
  const mapsA = preps[A].maps.map((m) => m.map);
  const openMap = "bind";
  const url = (s) => `**/prep-data/${s}/match_record.json`;
  const json = (o) => ({ status: 200, contentType: "application/json", body: JSON.stringify(o) });

  const broken = {
    "404": (r) => r.fulfill({ status: 404, body: "not found" }),
    "500": (r) => r.fulfill({ status: 500, body: "boom" }),
    "aborted": (r) => r.abort(),
    "html 200": (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>x</title>" }),
    "empty": (r) => r.fulfill({ status: 200, body: "" }),
    "invalid json": (r) => r.fulfill({ status: 200, body: '{"kind":' }),
    "another match": (r) => r.fulfill(json(okRecord[B])),
    "another cutoff": (r) => r.fulfill(json(recordFor(preps[A], { as_of: { cutoff_utc: "2031-01-01T00:00:00.000Z" } }))),
    "another kind": (r) => r.fulfill(json(recordFor(preps[A], { kind: "match_path" }))),
    "four in a five": (r) => { const o = clone(okRecord[A]); o.them.games[0].five.pop(); return r.fulfill(json(o)); },
  };

  for (const look of LOOKS) {
    for (const [W, H, kind] of SIZES) {
      const tag = `${look} ${kind}`;
      const ctx = await page.context().browser().newContext({ viewport: { width: W, height: H }, colorScheme: look === "black" ? "dark" : "light" });
      await ctx.addInitScript((l) => { try { localStorage.setItem("opponent-scout:look", l); } catch {} }, look);
      const errors = [];
      const recordReqs = [];
      const otherFail = [];
      const open = async () => {
        const p = await ctx.newPage();
        p.setDefaultTimeout(8000);
        p.setDefaultNavigationTimeout(30000);
        p.on("pageerror", (e) => errors.push(e.message));
        p.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_FAILED/.test(m.text()) && errors.push(m.text()));
        p.on("request", (q) => /match_record\.json/.test(q.url()) && recordReqs.push(q.url()));
        p.on("response", (r) => r.status() >= 400 && !/match_record\.json|favicon|\/models\/|\/art\//.test(r.url()) && otherFail.push(`${r.status()} ${r.url()}`));
        return p;
      };
      const goto = async (p, q) => { await p.goto(`${BASE}/path.html${q}`, { waitUntil: "networkidle" }); await p.waitForSelector("main h1", { state: "attached" }); await p.waitForTimeout(150); };
      const route = (p, s, handler) => ctx.route(url(s), handler);
      const clear = async () => { await ctx.unroute(url(A)); await ctx.unroute(url(B)); recordReqs.length = 0; };
      const snap = (p) => p.evaluate(() => ({
        title: document.querySelector(".cc-heading p, main:not(:has(.cc)) h1")?.textContent,
        groups: [...document.querySelectorAll(".cc-deck > li .cc-name")].map((h) => h.textContent.trim()),
        cards: [...document.querySelectorAll("a.vcard")].map((a) => ({
          name: a.querySelector(".cc-name").textContent.trim(),
          word: [...a.querySelectorAll(".cc-rate strong")].map((n) => n.textContent).join(),
          counts: [...a.querySelectorAll(".cc-rate > span:last-child")].map((n) => n.textContent),
          img: !!a.querySelector(".cc-art :is(img,svg)"),
        })),
        notices: [...document.querySelectorAll(".retry")].map((n) => ({ text: n.querySelector(".retry__text")?.textContent, btn: n.querySelector("button") ? (n.querySelector("button").getAttribute("aria-disabled") === "true" ? "off" : "on") : "none" })),
        forUs: document.querySelector(".cc-advice")?.firstChild.textContent.trim() ?? null,
        why: !!document.querySelector(".cc-advice a.why"),
        panel: document.querySelector("#vpanel")?.innerText ?? null,
        headline: document.querySelector(".vpanel__title") ? document.querySelector("main p.sr")?.textContent : null,
        next: document.querySelector(".cc-links > a:last-child")?.textContent.trim() ?? document.querySelector(".vhint")?.textContent ?? null,
        way: [...document.querySelectorAll(".way li")].map((l) => l.className),
        url: location.search,
        hist: history.length,
        sr: document.querySelector("main p.sr")?.textContent ?? "",
        body: document.querySelector("main").innerText,
      }));
      const mapOf = (s, m) => s.cards.find((c) => c.name.toLowerCase() === m);

      // ---- 1. a good record
      await clear();
      await ctx.route(url(A), (r) => r.fulfill(json(okRecord[A])));
      let p = await open();
      await goto(p, `?match=${A}&open=${openMap}`);
      let s = await snap(p);
      const good = s;
      const exp = await p.evaluate(async ({ rec, prep, map }) => {
        const R = await import("/src/path/record.ts");
        const V = await import("/src/path/veto.ts");
        const words = new Map(prep.maps.map((m) => [m.map, R.wordOf(rec.us, rec.them, m.map)]));
        const rates = Object.fromEntries(prep.maps.map(({ map: m }) => [m, [rec.them, rec.us]
          .map((side) => R.mapRate(side, m)).filter(Boolean).map((rate) => rate.pct + "%").join()]));
        return { rates, words: Object.fromEntries([...words].map(([m, w]) => [m, w.text])), advice: V.adviceOf(prep, words).text, rec: R.recordOf(rec.them, map, "Red Foxes"), title: V.titleOf(prep, "Red Foxes") };
      }, { rec: okRecord[A], prep: preps[A], map: openMap });
      for (const m of mapsA) {
        if (mapOf(s, m)?.word !== exp.rates[m]) bad(tag, `card rates on ${m}`, `${mapOf(s, m)?.word} vs ${exp.rates[m]}`);
        if (EXPECT_WORD[m] && exp.words[m] !== EXPECT_WORD[m]) bad(tag, `the pure word of ${m} is not what the design table says`, `${exp.words[m]} vs ${EXPECT_WORD[m]}`);
      }
      if (s.cards.length !== mapsA.length || s.cards.some((card) => !card.img || card.counts.length !== 2)) bad(tag, "incomplete map deck");
      if (s.forUs !== exp.advice) bad(tag, "line for us", `${s.forUs} vs ${exp.advice}`);
      if (!s.why) bad(tag, "no Why we say this with a good record");
      if (s.headline !== exp.rec.headline) bad(tag, "panel headline", `${s.headline} vs ${exp.rec.headline}`);
      if (s.title !== exp.title) bad(tag, "title", `${s.title} vs ${exp.title}`);
      if (s.notices.length) bad(tag, "a notice with a good record", JSON.stringify(s.notices));
      if (!/^Next: agents on Bind/.test(s.next ?? "")) bad(tag, "next", s.next);
      if (JSON.stringify(s.way) !== JSON.stringify(["way__now", "way__link", "way__off"]) && !s.way.every((c, i) => c === ["way__now", "way__link", "way__link"][i] || c === ["way__now", "way__link", "way__off"][i])) bad(tag, "the way", s.way.join(","));
      const fit = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight }));
      if (fit.sw > fit.iw + 1) bad(tag, "sideways scrolling", `${fit.sw} > ${fit.iw}`);
      if (kind === "desktop" && fit.sh > fit.ih + 1) bad(tag, "scrolling at 1440x900 with a panel open", `${fit.sh} > ${fit.ih}`);
      const cut = await p.evaluate(() => [...document.querySelectorAll(".cc-name, .cc-rate, .vpanel__title, .vgame__name, .retry, .vfor, .title")].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className + ":" + e.textContent.slice(0, 20)));
      if (cut.length) bad(tag, "text cut or outside the window", cut.join(" | "));
      // The open record hides lazy art. Close it, then require one visible, decoded picture per map.
      await p.getByRole("link", { name: "Bind close stats", exact: true }).click();
      await p.locator("#vpanel").waitFor({ state: "detached" });
      const imgs = await p.locator("a.vcard").evaluateAll(async (cards, count) => {
        const broken = await Promise.all(cards.map(async (card) => {
          const img = card.querySelector(".cc-art img");
          if (!img?.checkVisibility()) return true;
          try { await img.decode(); } catch { return true; }
          return !img.complete || img.naturalWidth < 2 || !img.checkVisibility();
        }));
        return Math.abs(count - cards.length) + broken.filter(Boolean).length;
      }, mapsA.length);
      if (imgs) bad(tag, "map pictures not loaded", String(imgs));
      // a panel for each map of the match, with their records (same function) and the closing press
      for (const m of mapsA) {
        await goto(p, `?match=${A}&open=${m}`);
        const side = okRecord[A].them;
        const ids = side.lineup.players.map((x) => x.id).sort().join();
        const all = side.games.filter((g) => g.map === m);
        const kept = all.filter((g) => g.five.map((x) => x.id).sort().join() === ids);
        const panel = await p.locator(".win-side:last-child").innerText();
        const pct = Math.round(100 * kept.filter((g) => g.won).length / kept.length);
        if (kept.length ? !panel.includes(pct + "%") : panel.includes("%")) bad(tag, "wrong rate on " + m, panel);
        if (await p.locator(".vgame").count() !== kept.length) bad(tag, "wrong sample on " + m);
        if (all.length > kept.length && !panel.includes((all.length - kept.length) + " other roster")) bad(tag, "other roster on " + m);
        if (side.left_out[m] && !panel.includes(side.left_out[m] + " unknown")) bad(tag, "unknown roster on " + m);
      }
      // contrast on the open panel and the groups
      await goto(p, `?match=${A}&open=${openMap}`);
      const c = await p.evaluate(() => {
        const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const x = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: x[0], g: x[1], b: x[2], a: x[3] ?? 1 }; };
        const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
        const lum = (c) => { const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b); };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const under = (el) => { const chain = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); const c = parse(cs.backgroundColor); if (c && c.a > 0) chain.push(c); if (c && c.a === 1) break; } let base = { r: 255, g: 255, b: 255, a: 1 }; const root = parse(getComputedStyle(document.documentElement).backgroundColor); if (root && root.a) base = root; for (const c of chain.reverse()) base = over(c, base); return base; };
        const text = [];
        for (const el of document.querySelectorAll("main *, .bar *")) {
          const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
          if (!own) continue; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); if (r.width < 1 || cs.visibility === "hidden" || el.closest(".sr")) continue;
          const bg = under(el); const fg = over(parse(cs.color), bg); const px = parseFloat(cs.fontSize); const large = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700);
          text.push({ t: own.slice(0, 28), r: +ratio(fg, bg).toFixed(2), need: large ? 3 : 4.5 });
        }
        const shapes = [];
        const q = (sel, prop, label, need) => { const el = document.querySelector(sel); if (!el) return; const cs = getComputedStyle(el); const edge = parse(prop === "border" ? cs.borderTopColor : cs[prop]); const bg = under(el.parentElement); shapes.push({ label, r: +ratio(over(edge, bg), bg).toFixed(2), need }); };
        q(".vpanel .win-track", "backgroundColor", "track vs panel", 3);
        q(".vpanel .win-track > span", "backgroundColor", "fill vs track", 3);
        q(".cc-rate[data-team=us] .win-track > span", "backgroundColor", "us vs track", 3);
        q(".cc-rate[data-team=them] .win-track > span", "backgroundColor", "them vs track", 3);
        q(".cc-empty", "border", "no sample edge vs card", 3);
        q(".vgame__score", "border", "score edge vs panel", 3);
        return { text, shapes };
      });
      const lowText = c.text.filter((x) => x.r < x.need);
      if (lowText.length) bad(tag, "text under its contrast", lowText.slice(0, 6).map((x) => `${x.r}:1<${x.need} "${x.t}"`).join(" | "));
      for (const sh of c.shapes) if (sh.r < sh.need) bad(tag, "shape under contrast", `${sh.label} ${sh.r}:1 < ${sh.need}`);
      contrastRows.push({ tag, minText: Math.min(...c.text.map((x) => x.r)), n: c.text.length, shapes: Object.fromEntries(c.shapes.map((x) => [x.label, x.r])) });
      await globalThis.PATH_CAPTURE?.(p, `after-${look}-${kind}-open.png`, { fullPage: kind === "phone" });
      await goto(p, `?match=${A}`);
      await globalThis.PATH_CAPTURE?.(p, `after-${look}-${kind}.png`, { fullPage: kind === "phone" });
      await goto(p, `?match=${A}&show=why`);
      s = await snap(p);
      for (const word of Object.values(exp.words)) if (!s.body.includes(word)) bad(tag, "missing judgement in rationale", word);
      if (!/Map win rates/.test(s.title) || !/We say/.test(s.body)) bad(tag, "reasons screen with a good record", s.body.slice(0, 80));
      if (!/3 games of Red Foxes are left out|2 games of Red Foxes are left out/.test(s.body)) bad(tag, "left-out sentence on the reasons screen", s.body.slice(-160));
      const fitW = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
      if (!fitW) bad(tag, "reasons screen scrolls sideways");
      await globalThis.PATH_CAPTURE?.(p, `after-${look}-${kind}-why.png`, { fullPage: kind === "phone" });
      await p.close();

      // ---- 2. a failed load, each way, on every address of the veto
      for (const [name, handler] of Object.entries(broken)) {
        await clear();
        await ctx.route(url(A), handler);
        p = await open();
        for (const q of [`?match=${A}`, `?match=${A}&open=${openMap}`, `?match=${A}&open=icebox`]) {
          recordReqs.length = 0; otherFail.length = 0;
          await goto(p, q);
          s = await snap(p);
          const msg = name === "404" ? `404: ${A}/match_record.json` : name === "500" ? `500: ${A}/match_record.json` : name === "aborted" ? `No answer: ${A}/match_record.json` : `Not readable: ${A}/match_record.json`;
          const t = `${tag} [${name}] ${q}`;
          if (s.url !== q) bad(t, "address changed", s.url);
          if (!s.notices.length || !s.notices.every((n) => n.text === msg && n.btn === "on")) bad(t, "notice", JSON.stringify(s.notices));
          const wantNotices = q.includes("open=") ? 2 : 1;
          if (s.notices.length !== wantNotices) bad(t, "notices", `${s.notices.length} of ${wantNotices}`);
          if (s.cards.some((c) => c.word)) bad(t, "a word on a card", JSON.stringify(s.cards.map((c) => c.word)));
          if (s.why) bad(t, "Why we say this shown");
          if (/For us|%|Even|Too few games|0 games|win more|games? won|\d+ of \d+/.test(s.body.replace(msg, ""))) bad(t, "a made-up or stale word in the body", s.body.replace(/\s+/g, " ").slice(0, 160));
          if (s.groups.join() !== good.groups.join() || s.title !== good.title) bad(t, "groups or title differ from the good record", `${s.groups}|${s.title}`);
          if (JSON.stringify(s.cards.map((c) => [c.name, c.counts, c.img])) !== JSON.stringify(good.cards.map((c) => [c.name, c.counts, c.img]))) bad(t, "cards differ from the good record");
          if (otherFail.length) bad(t, "another request failed", otherFail.join(", "));
          if (recordReqs.length !== 1) bad(t, "record requests", String(recordReqs.length));
          if (q.includes("open=icebox") === false && q.includes("open=") && !/Next: agents/.test(s.next ?? "")) bad(t, "next");
        }
        await p.close();
      }
      {
        await clear();
        await ctx.route(url(A), (r) => r.fulfill({ status: 404, body: "x" }));
        p = await open();
        await goto(p, `?match=${A}&show=why`);
        s = await snap(p);
        if (!/Map win rates/.test(s.title) || s.notices.length !== 1 || /%|We say/.test(s.body)) bad(tag, "reasons screen with the record failing", s.body.replace(/\s+/g, " ").slice(0, 160));
        recordReqs.length = 0;
        await goto(p, `?match=${A}&map=ascent`);
        if (recordReqs.length !== 1 || await p.locator(".five li").count() !== 5 || !await p.locator(".retry button").count())
          bad(tag, "the independent opponent five or retry control is missing");
        // the screens that do not need the record draw and never ask for it
        for (const q of [`?match=${A}&view=sheet`, `?match=${A}&view=after`, `?match=${A}&view=after-maps`, `?`, `?teams=`]) {
          recordReqs.length = 0;
          await goto(p, q);
          if (recordReqs.length) bad(tag, `${q} asked for the record`, String(recordReqs.length));
          const h1 = await p.evaluate(() => document.querySelector("h1")?.textContent ?? "");
          if (!h1) bad(tag, `${q} did not draw`);
        }
        await p.close();
      }

      // ---- 3. retry: fail N times, then good; one press one request
      for (const fails of [1, 2]) {
        await clear();
        let n = 0; let hold = null;
        await ctx.route(url(A), async (r) => { n++; if (n <= fails) return r.fulfill({ status: 503, body: "later" }); if (n === fails + 1) await new Promise((ok) => (hold = ok)); return r.fulfill(json(okRecord[A])); });
        p = await open();
        await goto(p, `?match=${A}&open=${openMap}`);
        for (let i = 1; i < fails; i++) { await p.locator(".vpanel .retry__btn").click(); await p.waitForTimeout(300); }
        s = await snap(p);
        if (!s.notices.every((x) => x.text === `503: ${A}/match_record.json`)) bad(tag, `retry ${fails}: notice before the press`, JSON.stringify(s.notices));
        const histBefore = s.hist;
        await p.locator(".vpanel .retry__btn").click();
        await p.waitForTimeout(250);
        s = await snap(p);
        if (!s.notices.every((x) => x.btn === "off" && x.text === "Loading games")) bad(tag, `retry ${fails}: busy state`, JSON.stringify(s.notices));
        await p.locator(".vpanel .retry__btn").click({ force: true, timeout: 1000 }).catch(() => {});
        await p.locator(".vline__for .retry__btn").click({ force: true, timeout: 1000 }).catch(() => {});
        await p.waitForTimeout(200);
        if (n !== fails + 1) bad(tag, `retry ${fails}: requests`, `${n} (one per press expected ${fails + 1})`);
        hold?.();
        await p.waitForSelector(".vpanel__title", { timeout: 5000 }).catch(() => bad(tag, `retry ${fails}: the panel did not fill`));
        await p.waitForTimeout(300);
        s = await snap(p);
        if (s.headline !== exp.rec.headline) bad(tag, `retry ${fails}: panel after the good answer`, `${s.headline}`);
        if (s.url !== `?match=${A}&open=${openMap}` || s.hist !== histBefore) bad(tag, `retry ${fails}: address or history changed`, `${s.url} ${s.hist}/${histBefore}`);
        if (s.notices.length || s.cards.some((c) => c.word !== exp.rates[c.name.toLowerCase()])) bad(tag, `retry ${fails}: cards after the good answer`, s.cards.map((c) => c.word).join());
        if (s.sr !== exp.rec.headline && !/games are there/.test(s.sr + (await p.evaluate(() => [...document.querySelectorAll("main p.sr")].map((e) => e.textContent).join(" "))))) bad(tag, `retry ${fails}: no announcement`);
        const before = n;
        // In the page (no reload): the reasons and back again do not ask for a record that is ready.
        await p.locator(".cc-advice a.why").click();
        await p.waitForSelector(".rates--veto");
        await p.locator(".steps__back").click();
        await p.waitForSelector("a.vcard");
        await p.waitForTimeout(300);
        if (n !== before) bad(tag, `retry ${fails}: a ready record was asked for again`, `${n} vs ${before}`);
        await p.close();
      }

      // ---- 4. a held answer: switch of map in the same match, then of opponent; another match's file as an answer
      {
        await clear();
        let calls = 0; let release = null;
        await ctx.route(url(A), async (r) => { calls++; if (calls === 1) return r.fulfill({ status: 500, body: "x" }); await new Promise((ok) => (release = ok)); return r.fulfill(json(okRecord[A])); });
        p = await open();
        await goto(p, `?match=${A}&open=ascent`);
        await p.locator(".vpanel .retry__btn").click();
        await p.waitForTimeout(250);
        const h0 = (await snap(p)).hist;
        await p.locator("a.vcard", { hasText: "Haven" }).click();
        await p.waitForTimeout(200);
        s = await snap(p);
        if (s.url !== `?match=${A}&open=haven` || s.hist !== h0) bad(tag, "switch of map: address or history (replace expected)", `${s.url} ${s.hist}/${h0}`);
        if (!(await p.evaluate(() => document.activeElement?.classList.contains("vcard")))) bad(tag, "switch of map: focus left the card");
        release?.();
        await p.waitForSelector(".vpanel__title");
        s = await snap(p);
        if (!/on Haven$|Haven/.test(s.headline ?? "") || /Ascent/.test(s.headline ?? "")) bad(tag, "switch of map: the late answer filled the wrong panel", s.headline);
        if (calls !== 2) bad(tag, "switch of map: requests", String(calls));
        await p.close();
      }
      {
        await clear();
        let relA = null; let callsA = 0;
        await ctx.route(url(A), async (r) => { callsA++; if (callsA === 1) return r.fulfill({ status: 500, body: "x" }); if (callsA === 2) await new Promise((ok) => (relA = ok)); return r.fulfill(json(okRecord[A])); });
        await ctx.route(url(B), (r) => r.fulfill(json(okRecord[B])));
        p = await open();
        await goto(p, `?match=${A}&open=ascent`);
        await p.locator(".vpanel .retry__btn").click();
        await p.waitForTimeout(200);
        const mapB = preps[B].maps[0].map;
        await p.evaluate(async (href) => (await import("/src/prep/nav.ts")).navigate(href), `?match=${B}&open=${mapB}`);
        await p.waitForSelector(".vpanel__title", { timeout: 5000 }).catch(() => {});
        s = await snap(p);
        if (s.notices.length || !new RegExp(mapB, "i").test(s.headline ?? "")) bad(tag, "switch of opponent: B shows no record of its own", JSON.stringify(s.notices) + " " + s.headline);
        relA?.();
        await p.waitForTimeout(500);
        const s2 = await snap(p);
        if (s2.headline !== s.headline || s2.url !== s.url || s2.notices.length) bad(tag, "switch of opponent: B changed when A answered late", `${s2.headline} | ${s.headline}`);
        await p.goBack();
        await p.waitForTimeout(400);
        s = await snap(p);
        if (s.url !== `?match=${A}&open=ascent` || !/Ascent/i.test(s.headline ?? "") || s.notices.length || callsA !== 3) bad(tag, "back to A shows its own record", `${s.url} ${s.headline} ${JSON.stringify(s.notices)}`);
        await p.close();
      }
      {
        await clear();
        await ctx.route(url(A), (r) => r.fulfill(json(okRecord[B])));
        p = await open();
        await goto(p, `?match=${A}&open=ascent`);
        s = await snap(p);
        if (!s.notices.length || s.cards.some((c) => c.word) || s.headline) bad(tag, "another match's file shown under this match", JSON.stringify(s.notices));
        await p.close();
      }

      // ---- 5. Back and Forward with a panel open
      {
        await clear();
        await ctx.route(url(A), (r) => r.fulfill(json(okRecord[A])));
        p = await open();
        await goto(p, `?`);
        await goto(p, `?match=${A}`);
        const histStart = await p.evaluate(() => history.length);
        await p.locator("a.vcard", { hasText: "Ascent" }).click();
        await p.waitForTimeout(200);
        let u = await p.evaluate(() => location.search);
        if (u !== `?match=${A}&open=ascent`) bad(tag, "first press", u);
        await p.locator("a.vcard", { hasText: "Bind" }).click();
        await p.waitForTimeout(200);
        const h1 = await p.evaluate(() => history.length);
        if (h1 !== histStart + 1) bad(tag, "the first press adds one step and another map replaces it", `${h1} vs ${histStart + 1}`);
        await p.goBack(); await p.waitForTimeout(250);
        u = await p.evaluate(() => location.search);
        if (u !== `?match=${A}`) bad(tag, "Back closes the panel", u);
        if (await p.$(".vpanel")) bad(tag, "panel still open after Back");
        await p.goBack(); await p.waitForTimeout(250);
        u = await p.evaluate(() => location.search);
        if (u !== `?` && u !== "") bad(tag, "Back again leaves the screen", u);
        await p.goForward(); await p.waitForTimeout(500); await p.goForward(); await p.waitForTimeout(500);
        u = await p.evaluate(() => location.search);
        if (u !== `?match=${A}&open=bind`) bad(tag, "Forward reopens the panel of the open map", u);
        // keyboard: Enter on a card opens it, the card keeps the focus
        await p.locator("a.vcard", { hasText: "Haven" }).focus();
        await p.keyboard.press("Enter");
        await p.waitForTimeout(200);
        const kf = await p.evaluate(() => [location.search, document.activeElement?.textContent ?? ""]);
        if (kf[0] !== `?match=${A}&open=haven` || !/Haven/.test(kf[1])) bad(tag, "keyboard: Enter on a card", JSON.stringify(kf));
        // the same card again closes
        await p.keyboard.press("Enter");
        await p.waitForTimeout(200);
        if ((await p.evaluate(() => location.search)) !== `?match=${A}`) bad(tag, "pressing the open card again closes it");
        await p.close();
      }
      if (errors.length) bad(tag, "console or page errors", [...new Set(errors)].slice(0, 3).join(" | "));
      await ctx.close();
    }
  }
  return { problems, contrast: contrastRows };
}
