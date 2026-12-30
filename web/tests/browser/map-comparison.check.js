// PC Playwright check. Run only against the local made-up.mjs + made-up-record.mjs server.
// The fixture intentionally includes the same display name with a different ID, and a renamed direct rival.
async (page) => {
  const base = globalThis.PATH_BASE ?? "http://127.0.0.1:5199";
  const url = base + "/path.html?match=900001";
  const raw = await (await page.request.get(base + "/prep-data/900001/match_record.json")).json();
  const problems = [], measures = [];
  for (const look of ["white", "black"]) {
    const p = await page.context().browser().newPage({ viewport: { width: 1440, height: 900 }, colorScheme: look === "white" ? "light" : "dark" });
    p.setDefaultTimeout(5000);
    const check = (condition, message) => { if (!condition) problems.push(look + " " + message); };
    p.on("pageerror", (error) => problems.push(error.message));
    let fail = false, calls = 0, partial = false;
    await p.route("**/900001/match_record.json", (route) => {
      calls++;
      if (fail) return route.fulfill({ status: 503, body: "later" });
      const record = structuredClone(raw);
      for (const key of ["us", "them"]) {
        const side = record[key];
        const five = side.lineup.players.map((player, i) => ({ ...player, agent: ["omen", "viper", "raze", "fade", "gekko"][i] }));
        const scores = key === "them" ? [[13,5],[13,5],[8,13]] : [[5,13],[13,10],[13,7],[10,13]];
        side.games = scores.map((score, i) => ({
          map: "bind", score, won: score[0] > score[1], five, date: "2031-08-0" + (6 - i),
          opponent: i ? { id: "x", name: "Cloud9" } : { id: record[key === "us" ? "them" : "us"].team_id, name: "New name" },
          series_id: i ? key + i : "shared", game_number: 1,
        }));
        const old = { ...side.games[0], series_id: key + "old", opponent: { id: "y", name: "Old" }, date: "2031-08-08",
          five: [{ id: "sub", agent: "sage", name: "Sub" }, ...five.slice(1)] };
        side.games.push(old);
        side.lineup.date = "2031-08-12";
        side.left_out = { bind: 1 };
      }
      if (partial) {
        record.them.games = [record.them.games[2]];
        record.us = { team_id: record.us.team_id, lineup: null, games: [], lineup_missing: "roster_unknown", left_out: { bind: 2 } };
      }
      return route.fulfill({ json: record });
    });
    const measure = async (view, expected) => {
      const result = await p.evaluate(() => {
        const lum = (s) => s.match(/[\d.]+/g).slice(0,3).map(Number).map((x) => x / 255)
          .map((x) => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
          .reduce((a, x, i) => a + x * [.2126,.7152,.0722][i], 0);
        const ratio = (a, b) => (Math.max(lum(a),lum(b)) + .05) / (Math.min(lum(a),lum(b)) + .05);
        const bg = (el) => {
          const color = getComputedStyle(el).backgroundColor;
          return color === "rgba(0, 0, 0, 0)" ? bg(el.parentElement) : color;
        };
        const bars = [...document.querySelectorAll(".vpanel .win-track, main:not(:has(.vpanel)) .win-track")].map((e) => {
          const width = e.getBoundingClientRect().width;
          return { width, fraction: e.firstChild.getBoundingClientRect().width / width,
            track: ratio(bg(e), bg(e.parentElement)), fill: ratio(bg(e.firstChild), bg(e)) };
        });
        const texts = [...document.querySelectorAll("main *, header *")].filter((e) => !e.closest(".sr") &&
          e.getBoundingClientRect().width && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
        return { bars, count: texts.length, minText: Math.min(...texts.map((e) => ratio(getComputedStyle(e).color, bg(e)))) };
      });
      measures.push({ look, view, ...result });
      check(result.count && result.minText >= 4.5, view + " text");
      check(result.bars.length === expected.length && result.bars.every((b, i) =>
        Math.abs(b.width - result.bars[0].width) < 0.1 && Math.abs(b.fraction - expected[i]) < .001 && b.track >= 3 && b.fill >= 3), view + " bars");
    };
    try {
      await p.goto(base + "/path.html");
      await p.getByRole("link", { name: /Get ready/ }).click();
      await p.getByRole("link", { name: "Bind stats", exact: true }).click();
      await p.locator(".vpanel").getByText("67%", { exact: true }).waitFor();
      const rows = p.locator(".vgame");
      check(await rows.count() === 3 && await rows.filter({ hasText: "Head-to-head" }).count() === 1 &&
        await rows.filter({ hasText: "New name" }).filter({ hasText: "Head-to-head" }).count() === 1, "direct meeting ID and distinct rows");
      check(await rows.filter({ hasText: "W · 13–5" }).count() === 2 && await rows.filter({ hasText: "L · 8–13" }).count() === 1, "scores");
      check(await p.getByText("Excluded · 1 other roster · 1 unknown").count() === 2, "exclusions");
      await measure("bind", [.5, 2/3]);
      await p.getByRole("link", { name: "Why we say this" }).click();
      await p.getByText("Map win rates", { exact: true }).waitFor();
      await measure("why", [2/3, .5]);
      const back = async () => {
        await p.getByRole("link", { name: "Maps", exact: true }).click();
        await p.getByText("Bind record", { exact: true }).waitFor();
        check(await p.evaluate(() => document.activeElement.matches("a.cc-stats[aria-expanded=true]")), "restored focus");
      };
      await back();
      await p.getByRole("link", { name: /Next: agents/ }).click();
      await p.getByRole("heading", { name: "Expected agents on Bind" }).waitFor();
      check(await p.locator(".five li").count() === 10 && await p.getByText("Sub", { exact: true }).count() === 2, "last map five including substitutes");
      check(await p.getByText("67%", { exact: true }).count() === 1 && await p.getByText("50%", { exact: true }).count() === 1, "rates independent of composition");
      await measure("agents", [.5, 2/3]);
      await back();
      check(calls === 1, "cached record");
      fail = true;
      await p.goto(url + "&map=bind");
      const retry = p.getByRole("button", { name: "Try again" });
      await retry.waitFor();
      check(await p.locator(".five li").count() === 5 && !await p.locator(".win-track").count(), "independent opponent five");
      fail = false;
      partial = true;
      await retry.click();
      await p.getByText("0%", { exact: true }).waitFor();
      check(await p.evaluate(() => document.activeElement.dataset.retryTarget === "composition"), "retry focus");
      check(await p.getByText("Five unknown").count() === 1 && calls === 3, "unknown side");
      await measure("zero vs unknown", [0]);
    } catch (e) { problems.push(look + " " + e.message); }
    finally { await p.close(); }
  }
  return { problems, measures };
}
