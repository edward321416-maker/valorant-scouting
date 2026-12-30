// Browser check of the record panel when a side's newest roster cannot be read. SYNTHETIC records are
// served by page.route from each match's own prep (no real data). Variants of the opponent's side, same view (bind panel open), in both
// looks at 1440x900 and 390x844:
//  - "before": the last verifiable five, no day (lineup.date null) = the panel as it was before the line existed
//  - "dated": the same five with its day: one more line, "Five last confirmed <day>." and nothing else changes
//  - "unknown": no five could be read (roster_unknown): the headline only, no rate, no list, no confirmed line; card says "Five unknown"
//  - "none": no earlier games (no_prior_games): its own headline; our side, the line for us and the other screens stay whole
//  - "ours": our side without a five: the opponent's panel (with its own day) stays whole
// Measures the text of every panel, that the panel never shows a made-up day, contrast of the new line on its card, nothing cut, no
// sideways scrolling
// Playwright function `async (page) => ...`; set globalThis.PATH_BASE. An empty problem list is a pass.
async (page) => {
  const BASE = globalThis.PATH_BASE ?? "http://127.0.0.1:5199";
  const LOOKS = globalThis.PATH_LOOKS ?? ["white", "black"];
  const SIZES = [[1440, 900, "desktop"], [390, 844, "phone"]].filter((s) => (globalThis.PATH_DESKTOP_ONLY ? s[2] === "desktop" : true)); // PC-only scope (owner): PATH_DESKTOP_ONLY skips the phone size, the code stays
  const problems = [];
  const bad = (tag, what, detail = "") => problems.push(`${tag} ${what}${detail ? `: ${detail}` : ""}`);
  const measured = [];
  const five = (tag, from = 1) => Array.from({ length: 5 }, (_, i) => ({ id: `${tag}${i + from}`, name: `${tag}-p${i + from}`, agent: "omen" }));
  let nextGame = 0; // every game of a side has its own number: the reader refuses the same game twice
  const game = (map, won, score, f, name) => ({ series_id: "8001", game_number: (nextGame += 1), date: "2031-08-01", map, opponent: { id: "r1", name }, score, won, five: f });
  const recordFor = (prep) => {
    const U = five("us"), T = five("them");
    const rep = (n, f) => Array.from({ length: n }, f);
    return {
      schema_version: 1, kind: "match_record", target_series_id: prep.as_of.target_series_id, as_of: { cutoff_utc: prep.as_of.cutoff_utc },
      us: { team_id: String(prep.teams.us.team_id), left_out: {}, lineup: { date: "2031-08-01", players: U.map(({ id, name }) => ({ id, name })) }, games: [game("bind", true, [13, 11], U, "Rivals"), ...rep(2, () => game("bind", false, [11, 13], U, "Rivals"))] },
      them: { team_id: String(prep.teams.them.team_id), left_out: { bind: 1 }, lineup: { date: "2031-08-01", players: T.map(({ id, name }) => ({ id, name })) }, games: [game("bind", true, [13, 5], T, "Ash"), game("bind", true, [13, 5], T, "Elm"), game("bind", false, [8, 13], T, "Fern")] },
    };
  };
  const matches = await (await page.request.get(`${BASE}/prep-data/matches.json`)).json();
  const A = matches[0].series;
  const prep = await (await page.request.get(`${BASE}/prep-data/${A}/match_prep.json`)).json();
  const base = recordFor(prep);
  const variant = (name) => {
    const r = JSON.parse(JSON.stringify(base));
    if (name === "before") r.them.lineup.date = null;
    if (name === "dated") r.them.lineup.date = "2031-07-29";
    if (name === "unknown") r.them = { team_id: r.them.team_id, left_out: { bind: 3 }, lineup: null, games: [], lineup_missing: "roster_unknown" };
    if (name === "none") r.them = { team_id: r.them.team_id, left_out: {}, lineup: null, games: [], lineup_missing: "no_prior_games" };
    if (name === "ours") r.us = { team_id: r.us.team_id, left_out: { bind: 2 }, lineup: null, games: [], lineup_missing: "roster_unknown" };
    return r;
  };
  const VARIANTS = ["before", "dated", "unknown", "none", "ours"];
  const EXPECT = {
    before: { head: /^Red Foxes won 2 of 3 on Bind$/, line: null, games: 3, word: "67%" },
    dated: { head: /^Red Foxes won 2 of 3 on Bind$/, line: "Five last confirmed 2031-07-29.", games: 3 },
    unknown: { head: /their five cannot be read from their games$/, line: null, games: 0, word: "Five unknown" },
    none: { head: /have no earlier games this season$/, line: null, games: 0, word: "No earlier games" },
    ours: { head: /^Red Foxes won 2 of 3 on Bind$/, line: "Five last confirmed 2031-08-01.", games: 3, word: "Five unknown" },
  };
  const shots = {};
  for (const look of LOOKS) {
    for (const [W, H, kind] of SIZES) {
      const tag0 = `${look} ${kind}`;
      const ctx = await page.context().browser().newContext({ viewport: { width: W, height: H }, colorScheme: look === "black" ? "dark" : "light" });
      await ctx.addInitScript((l) => { try { localStorage.setItem("opponent-scout:look", l); } catch {} }, look);
      const errors = [];
      try {
        for (const v of VARIANTS) {
          const tag = `${tag0} ${v}`;
          await ctx.unroute(`**/prep-data/${A}/match_record.json`).catch(() => {});
          const rec = variant(v);
          await ctx.route(`**/prep-data/${A}/match_record.json`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rec) }));
          const p = await ctx.newPage();
          p.setDefaultTimeout(8000);
          p.on("pageerror", (e) => errors.push(e.message));
          p.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_FAILED/.test(m.text()) && errors.push(m.text()));
          await p.goto(`${BASE}/path.html?match=${A}&open=bind`, { waitUntil: "networkidle" });
          await p.waitForSelector(".vpanel__title", { timeout: 8000 }).catch(() => bad(tag, "no open panel"));
          await p.waitForTimeout(150);
          const s = await p.evaluate(() => {
            const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); const x = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: x[0], g: x[1], b: x[2], a: x[3] ?? 1 }; };
            const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
            const lum = (c) => { const ch = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b); };
            const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
            const under = (el) => { const chain = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) chain.push(c); if (c.a === 1) break; } let b = { r: 255, g: 255, b: 255, a: 1 }; const root = parse(getComputedStyle(document.documentElement).backgroundColor); if (root.a) b = root; for (const c of chain.reverse()) b = over(c, b); return b; };
            const other = document.querySelector(".win-side:last-child");
            const others = [...other.querySelectorAll("small")];
            const cr = (el) => { const bg = under(el); return +ratio(over(parse(getComputedStyle(el).color), bg), bg).toFixed(2); };
            return {
              head: document.querySelector("main [role=status].sr")?.textContent ?? null,
              lines: others.map((e) => e.textContent),
              contrast: others.map((e) => ({ t: e.textContent.slice(0, 30), r: cr(e), px: parseFloat(getComputedStyle(e).fontSize) })),
              games: document.querySelectorAll(".vgame").length,
              word: document.querySelector("a.vcard[aria-current] .cc-rate[data-team=them] :is(small,strong)")?.textContent,
              oursWord: document.querySelector("a.vcard[aria-current] .cc-rate[data-team=us] :is(small,strong)")?.textContent,
              forUs: document.querySelector(".vfor")?.textContent ?? null,
              sw: document.documentElement.scrollWidth, iw: innerWidth,
              cut: [...document.querySelectorAll(".vpanel *:not(.sr)")].filter((e) => !e.closest(".sr") && e.scrollWidth > e.clientWidth + 1).map((e) => e.className).slice(0, 3),
              panel: other.innerText,
              ours: document.querySelector(".win-side:first-child").innerText,
            };
          });
          const ex = EXPECT[v];
          if (!s.head || !ex.head.test(s.head)) bad(tag, "headline", String(s.head));
          const line = s.lines.find((x) => /last confirmed/.test(x)) ?? null;
          if (line !== ex.line) bad(tag, "confirmed line", `${line} vs ${ex.line}`);
          if (s.games !== ex.games) bad(tag, "games listed", `${s.games} vs ${ex.games}`);
          if (ex.word && (v === "ours" ? s.oursWord : s.word) !== ex.word) bad(tag, "card evidence on Bind", String(s.word));
          if (/NaN|undefined|null|Invalid/.test(s.panel)) bad(tag, "an unfilled value in the panel", s.panel.slice(0, 80));
          if ((v === "unknown" || v === "none") && /\d{4}-\d{2}-\d{2}/.test(s.panel)) bad(tag, "a day in the panel that no record gave", s.panel.slice(0, 120));
          if ((v === "unknown" || v === "none") && /With the players|With other|more game|%/.test(s.panel)) bad(tag, "a rate or a list for a side with no five", s.panel.slice(0, 120));
          if (v !== "ours" && !s.ours.includes("33%")) bad(tag, "lost our rate");
          if (v === "ours" && /%/.test(s.ours)) bad(tag, "invented our rate");
          if (ex.games && !s.panel.includes("67%")) bad(tag, "wrong map win rate");
          if (s.sw > s.iw + 1) bad(tag, "sideways scrolling", `${s.sw} > ${s.iw}`);
          if (s.cut.length) bad(tag, "text cut", s.cut.join(","));
          for (const c of s.contrast) if (c.r < 4.5 && c.px < 24) bad(tag, "text under 4.5:1", `${c.r} "${c.t}"`);
          measured.push({ tag, head: s.head, lines: s.lines, minContrast: s.contrast.length ? Math.min(...s.contrast.map((c) => c.r)) : null });
          if (["before", "dated", "unknown", "none"].includes(v)) {
            await globalThis.PATH_CAPTURE?.(p, `${v}-${look}-${kind}.png`, { fullPage: kind === "phone" });
            shots[`${v}-${look}-${kind}`] = true;
          }
          await p.close();
        }
        if (errors.length) bad(tag0, "console or page error", errors.slice(0, 2).join(" | "));
      } finally {
        await ctx.close();
      }
    }
  }
  return { problems, measured: measured.length, sample: measured.filter((m) => m.lines.length || /read|earlier/.test(m.head ?? "")).slice(0, 8), shots: Object.keys(shots).length };
};
