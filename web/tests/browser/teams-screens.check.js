// Check of the Teams screens (run in a browser, not by `npm test`: it needs the page with its data). Every league's
// board (with "Show more" pressed too) and every team's page at three sizes (1440x900, 1024x768, 390x844), on several
// pages at once. On each it looks for:
//  - console errors (a 404 of /prep-data/ is counted apart: without PREP_DATA_DIR every one answers 404, and with it a
//    map without a small picture does, before the page takes the game's picture)
//  - "undefined" or "NaN" in the text
//  - sideways scrolling of the page
//  - pictures that did not load (all lazy pictures are loaded first)
//  - cut text: an element whose text is wider than its box (names that end in "…" on purpose are listed apart)
//  - on the board: every square's link opens a map the team has, every name's link a team that exists; at 1024 and
//    1440 px no team name is cut (two lines at most) and every map name fits its column
// Then, once each: a failed team file (on a map page, and moving from the team page to a map), "Try again" loads only
// what failed, "Teams" and Enter during a search, "Overview" then Back, "Show more" (rows added at the end, columns
// unchanged, focus on the first added team), the chosen league in view on a phone, a search on a map page (team look,
// not under the bar, no link colours) and on a failed file (only the results), the failure message on a map page in
// the team look, and no focus ring on a map page's heading opened by keyboard.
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
      out.names = [];
      if (innerWidth >= 1024) {
        for (const n of document.querySelectorAll(".tm-bteam > span")) if (n.scrollHeight > n.clientHeight + 1) out.names.push(`team name "${n.textContent}"`);
        for (const n of document.querySelectorAll(".tm-bmap > span")) {
          const r = document.createRange();
          r.selectNodeContents(n);
          if (r.getBoundingClientRect().width > n.closest("th").getBoundingClientRect().width - 2) out.names.push(`map name "${n.textContent}"`);
        }
      }
      for (const a of document.querySelectorAll("a.tm-bteam, a.tm-bl")) out.teams.push(a.getAttribute("href"));
      return out;
    });
    const where = `${job.url} at ${job.w}x${job.h}${job.more ? " (more)" : ""}`;
    for (const e of errors) problems.push(`${where}: ${e}`);
    if (r.words.length) problems.push(`${where}: text has ${r.words.join(", ")}`);
    if (r.wide) problems.push(`${where}: scrolls sideways`);
    for (const b of r.broken) problems.push(`${where}: picture did not load: ${b}`);
    for (const c of r.cut) problems.push(`${where}: cut text "${c}"`);
    for (const c of r.names) problems.push(`${where}: cut ${c}`);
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

  // ---- single cases
  const fresh = async (url, w = 1440, h = 900) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${BASE}/prep.html`);
    await page.goto(`${BASE}/${url}`);
  };
  const settle = () => page.waitForTimeout(400);
  const text = () => page.evaluate(() => document.querySelector(".app").innerText);
  const focused = () => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()} ${(a.textContent ?? "").trim().slice(0, 40)}` : "none"; });
  const one = async (name, fn) => {
    try {
      const bad = await fn();
      if (bad) problems.push(`${name}: ${bad}`);
    } catch (e) {
      problems.push(`${name}: ${String(e).split("\n")[0]}`);
    }
  };
  const nrg = index.teams.find((t) => t.team_id === "97") ? "97" : index.teams[0].team_id;
  const nrgMap = index.teams.find((t) => t.team_id === nrg).maps[0].map;
  const failTeam = () => page.route(`**/data/teams/${nrg}.json`, (r) => r.fulfill({ status: 500, body: "no" }));
  const unfail = () => page.unroute(`**/data/teams/${nrg}.json`);
  const message = async () => {
    const t = await text();
    if (!(await page.locator(".tm-fail button", { hasText: "Try again" }).count())) return "no message with Try again";
    if (/Loading…/.test(t)) return "Loading… under the message";
    return null;
  };

  await one("1a failed team file, map page with a normalised address", async () => {
    await failTeam();
    await fresh(`#team=${nrg}&map=${nrgMap[0].toUpperCase()}${nrgMap.slice(1)}`);
    await settle();
    const bad = await message();
    const backs = await page.locator(".tm-fail a.tm-back").count();
    await unfail();
    return bad ?? (backs === 1 ? null : `"All teams" ${backs} times in the message`);
  });
  await one("1b failed team file, team page then a map card", async () => {
    await failTeam();
    await fresh(`#team=${nrg}`);
    await settle();
    const first = await message();
    const backs = await page.locator("a.tm-back").count();
    await page.locator("a.tm-mc").first().click();
    await settle();
    const after = await message();
    await unfail();
    return first ? `team page: ${first}` : backs !== 1 ? `team page has "All teams" ${backs} times` : after ? `map page: ${after}` : null;
  });
  await one("4 Try again loads only what failed", async () => {
    await failTeam();
    await fresh(`#team=${nrg}`);
    await settle();
    let asked = 0;
    const count = (req) => req.url().endsWith("/data/index.json") && asked++;
    page.on("request", count);
    await unfail();
    await page.click(".tm-fail button");
    await page.waitForSelector(".tm-list", { timeout: 10000 });
    page.off("request", count);
    return asked ? "the list of teams was fetched again" : (await page.locator(".tm-fail").count()) ? "the message stayed" : null;
  });
  await one("5 Teams during a search", async () => {
    await fresh(`#league=VCT+Americas`);
    await page.waitForSelector(".tm-board");
    await page.fill(".tm-find input", "cloud");
    await page.click(".appbar__link:has-text('Teams')");
    await settle();
    if (!(await page.locator(".tm-board").count())) return "the results stayed";
    const f = await focused();
    return f.startsWith("h1") ? null : `focus on ${f}`;
  });
  await one("5 Enter on the team that is open", async () => {
    await fresh(`#team=${nrg}`);
    await page.waitForSelector(".tm-hero");
    const name = await page.locator(".tm-hero__name").textContent();
    await page.fill(".tm-find input", name);
    await page.press(".tm-find input", "Enter");
    await settle();
    const f = await focused();
    return (await page.locator(".tm-hero").count()) && f.startsWith("h1") ? null : `focus on ${f}`;
  });
  await one("6 Overview, then Back", async () => {
    await fresh(``);
    await page.waitForSelector(".tm-board");
    await page.click(`a.tm-bteam[href="#team=${nrg}"]`);
    await page.waitForSelector(".tm-hero");
    await page.locator("a.tm-mc").first().click();
    await page.waitForSelector(".tabs");
    const mapUrl = page.url();
    await page.click(".tab:has-text('Overview')");
    await page.waitForSelector(".tm-hero");
    const f = await focused();
    await page.goBack();
    await settle();
    return page.url() !== mapUrl ? `Back went to ${page.url()}` : !f.startsWith("h1") ? `focus after Overview on ${f}` : null;
  });
  await one("9 Show more", async () => {
    const league = index.categories.find((c) => {
      const ts = index.teams.filter((t) => t.category === c);
      return ts.some((t) => t.n_games >= 10) && ts.some((t) => t.n_games < 10);
    });
    if (!league) return null;
    await fresh(`#${new URLSearchParams({ league })}`);
    await page.waitForSelector(".tm-board");
    const cols = await page.locator(".tm-bmap > span").allTextContents();
    const before = await page.locator(".tm-board tbody tr").count();
    await page.click(".tm-few");
    await settle();
    const after = await page.evaluate(() => [...document.querySelectorAll(".tm-board tbody tr")].map((r) => r.querySelector(".tm-brec").textContent));
    const added = after.slice(before).map((r) => r.split("–").reduce((a, b) => +a + +b));
    const f = await focused();
    const cols2 = await page.locator(".tm-bmap > span").allTextContents();
    if (added.some((n) => n >= 10)) return "added rows include teams with 10 or more maps";
    if (after.slice(0, before).map((r) => r.split("–").reduce((a, b) => +a + +b)).slice(1).some((n) => n < 10)) return "a small team among the first rows";
    if (cols.join() !== cols2.join()) return "the columns changed";
    const firstAdded = await page.evaluate((i) => document.querySelectorAll(".tm-board tbody tr")[i].querySelector(".tm-bteam").textContent, before);
    return f.includes(firstAdded.trim()) ? null : `focus on ${f}, want ${firstAdded}`;
  });
  await one("10 the chosen league in view on a phone", async () => {
    const last = index.categories.at(-2) ?? index.categories[0];
    const inView = () => page.evaluate(() => { const row = document.querySelector(".tm-leagues").getBoundingClientRect(); const b = document.querySelector(".tm-lg--on").getBoundingClientRect(); return b.left >= row.left - 1 && b.right <= row.right + 1 && scrollX === 0; });
    await fresh(`#${new URLSearchParams({ league: last })}`, 390, 844);
    await page.waitForSelector(".tm-blist");
    if (!(await inView())) return "opening the league";
    await page.locator("a.tm-bl").first().click();
    await page.waitForSelector(".tm-hero");
    await page.goBack();
    await settle();
    return (await inView()) ? null : "after Back from a team";
  });
  const look = () =>
    page.evaluate(() => {
      const app = document.querySelector(".app");
      const bar = document.querySelector(".appbar").getBoundingClientRect().bottom;
      const hit = document.querySelector(".tm-hit");
      return { team: app.classList.contains("tm-page"), gap: hit ? hit.getBoundingClientRect().top - bar : null, color: hit ? getComputedStyle(hit).color : null };
    });
  const linkColours = /^rgb\((0, 0, 238|85, 26, 139)\)$/;
  await one("1 search on a map page", async () => {
    await fresh(`#team=${nrg}&map=${nrgMap}`);
    await page.waitForSelector(".tabs");
    if ((await look()).team) return "the map page itself has the team look";
    await page.fill(".tm-find input", "kru");
    await page.waitForSelector(".tm-hit");
    const l = await look();
    return !l.team ? "results without the team look" : l.gap < 16 ? `results ${Math.round(l.gap)} px under the bar` : linkColours.test(l.color) ? `results in link colour ${l.color}` : null;
  });
  await one("1 failed team file on a map page has the team look", async () => {
    await failTeam();
    await fresh(`#team=${nrg}&map=${nrgMap}`);
    await settle();
    const l = await look();
    const bad = await message();
    await unfail();
    return bad ?? (l.team ? null : "the message without the team look");
  });
  await one("2 during a search only the results show", async () => {
    await failTeam();
    await fresh(`#team=${nrg}`);
    await settle();
    await page.fill(".tm-find input", "kru");
    await page.waitForSelector(".tm-hit");
    const during = await page.locator(".tm-fail").count();
    await page.fill(".tm-find input", "");
    await settle();
    const after = await page.locator(".tm-fail").count();
    await unfail();
    return during ? "the failure message above the results" : !after ? "the message did not come back after the search" : null;
  });
  await one("3 no ring on the map page's heading", async () => {
    await fresh(`#team=${nrg}`);
    await page.waitForSelector(".tm-hero");
    await page.locator("a.tm-mc").first().focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector(".tabs");
    await settle();
    const r = await page.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, ring: getComputedStyle(a).outlineStyle }; });
    return r.tag !== "H1" ? `focus on ${r.tag}` : r.ring !== "none" ? `heading has a ${r.ring} ring` : null;
  });
  return {
    pages: done,
    seconds: Math.round((Date.now() - started) / 1000),
    problems,
    notes: { prepData404: apart.prepData404, namesEndingInEllipsis: [...apart.ellipsis].slice(0, 30) },
  };
}
