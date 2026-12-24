// Check of the Teams screens (run in a browser, not by `npm test`: it needs the page with its data). Every league's
// board (with "Show more" pressed too) and every team's page at three sizes (1440x900, 1024x768, 390x844), on several
// pages at once. On each it looks for:
//  - console errors (a 404 of /prep-data/ is counted apart: without PREP_DATA_DIR every one answers 404, and with it a
//    map without a small picture does, before the page takes the game's picture)
//  - "undefined" or "NaN" in the text
//  - sideways scrolling of the page
//  - pictures that did not load (all lazy pictures are loaded first)
//  - cut text: an element whose text is wider than its box (names that end in "…" on purpose are listed apart)
//  - on the board: every square's link opens a map the team has, every name's link a team that exists
// Prints the problems; an empty list is a pass.
//
// It is a Playwright function `async (page) => ...`. Start the page (web/README.md) and run it with Playwright's page,
// for example through the Playwright MCP tool "browser_run_code" with this file, after setting TEAMS_BASE below to the
// page's address. Run it once with PREP_DATA_DIR and once without. No data is in this file.
async (page) => {
  const BASE = globalThis.TEAMS_BASE ?? "http://127.0.0.1:5193";
  const SIZES = [[1440, 900], [1024, 768], [390, 844]];
  const PAGES = 6;
  const started = Date.now();
  await page.goto(`${BASE}/`);
  const index = await page.evaluate(async () => (await fetch("/data/index.json")).json());
  const mapsOf = new Map(index.teams.map((t) => [t.team_id, new Set(t.maps.map((m) => m.map))]));
  const jobs = [];
  for (const [w, h] of SIZES) {
    for (const c of index.categories) {
      jobs.push({ url: `#${new URLSearchParams({ league: c })}`, w, h, board: true, more: false });
      jobs.push({ url: `#${new URLSearchParams({ league: c })}`, w, h, board: true, more: true });
    }
    for (const t of index.teams) jobs.push({ url: `#team=${t.team_id}`, w, h, board: false });
  }
  const problems = [];
  const apart = { prepData404: 0, ellipsis: new Set() };
  let done = 0;

  async function check(p, job) {
    const errors = [];
    const onConsole = (m) => {
      if (m.type() !== "error") return;
      const where = m.location()?.url ?? "";
      if (/\/prep-data\//.test(where) && /404/.test(m.text())) apart.prepData404++;
      else errors.push(`${m.text()} ${where}`);
    };
    const onError = (e) => errors.push(`page error: ${e.message}`);
    p.on("console", onConsole);
    p.on("pageerror", onError);
    await p.setViewportSize({ width: job.w, height: job.h });
    await p.goto(`${BASE}/${job.url}`);
    // A hash-only change does not reload the page: reload so each job starts fresh.
    await p.reload();
    await p.waitForSelector(job.board ? ".tm-head h1" : ".tm-hero__name", { timeout: 15000 });
    if (job.more && (await p.locator(".tm-few").count())) await p.click(".tm-few");
    if (!job.board) await p.waitForSelector(".tm-list, .tm-two p.muted:not(:has-text('Loading'))", { timeout: 15000 }).catch(() => {});
    await p.evaluate(() => document.querySelectorAll("img[loading=lazy]").forEach((i) => (i.loading = "eager")));
    await p.waitForLoadState("networkidle").catch(() => {});
    await p.waitForTimeout(150);
    const r = await p.evaluate(() => {
      const out = { words: [], wide: false, broken: [], cut: [], ellipsis: [], squares: [], teams: [] };
      const text = document.body.innerText;
      for (const w of ["undefined", "NaN"]) if (new RegExp(`\\b${w}\\b`).test(text)) out.words.push(w);
      out.wide = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
      for (const i of document.images) if (i.currentSrc && i.complete && i.naturalWidth === 0) out.broken.push(i.currentSrc);
      for (const el of document.querySelectorAll(".app *")) {
        if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const s = getComputedStyle(el);
        if (s.display === "none" || el.closest("[hidden], .tm-sr, .tm-board[style*='none']") || !el.getClientRects().length) continue;
        if (el.scrollWidth > el.clientWidth + 1 && s.overflowX !== "visible") (s.textOverflow === "ellipsis" ? out.ellipsis : out.cut).push(el.textContent.trim().slice(0, 40));
      }
      for (const a of document.querySelectorAll("a.tm-sq")) out.squares.push(a.getAttribute("href"));
      for (const a of document.querySelectorAll("a.tm-bteam, a.tm-bl")) out.teams.push(a.getAttribute("href"));
      return out;
    });
    const where = `${job.url} at ${job.w}x${job.h}${job.more ? " (more)" : ""}`;
    for (const e of errors) problems.push(`${where}: ${e}`);
    if (r.words.length) problems.push(`${where}: text has ${r.words.join(", ")}`);
    if (r.wide) problems.push(`${where}: scrolls sideways`);
    for (const b of r.broken) problems.push(`${where}: picture did not load: ${b}`);
    for (const c of r.cut) problems.push(`${where}: cut text "${c}"`);
    for (const c of r.ellipsis) apart.ellipsis.add(c);
    for (const h of r.squares) {
      const q = new URLSearchParams(h.slice(1));
      if (!mapsOf.get(q.get("team"))?.has(q.get("map"))) problems.push(`${where}: square ${h} opens no map`);
    }
    for (const h of r.teams) if (!mapsOf.has(new URLSearchParams(h.slice(1)).get("team"))) problems.push(`${where}: link ${h} opens no team`);
    p.off("console", onConsole);
    p.off("pageerror", onError);
    done++;
  }

  const pages = [page, ...(await Promise.all(Array.from({ length: PAGES - 1 }, () => page.context().newPage())))];
  let next = 0;
  await Promise.all(
    pages.map(async (p) => {
      while (next < jobs.length) {
        const job = jobs[next++];
        try {
          await check(p, job);
        } catch (e) {
          problems.push(`${job.url} at ${job.w}x${job.h}: ${String(e).split("\n")[0]}`);
        }
      }
    }),
  );
  for (const p of pages.slice(1)) await p.close();
  return {
    pages: done,
    seconds: Math.round((Date.now() - started) / 1000),
    problems,
    notes: { prepData404: apart.prepData404, namesEndingInEllipsis: [...apart.ellipsis].slice(0, 30) },
  };
}
