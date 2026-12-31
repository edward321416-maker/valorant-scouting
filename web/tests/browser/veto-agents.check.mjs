// Browser acceptance of the opponent's agents under the veto cards and on the agents page. Synthetic public build only.
import assert from "node:assert/strict";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const row = page => page.getByRole("region", { name: "Emberline agents on the selected map" });
const box = async page => page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height }; };
  const section = document.querySelector(".cc-vagents");
  return { page: document.documentElement.scrollHeight, deck: r(document.querySelector(".cc-deck")), row: section && r(section) };
});

async function lineCheck(p) {
  // One line, nothing cut off, no scrollbar in the box, nothing wrapped.
  const m = await p.evaluate(() => {
    const section = document.querySelector(".cc-vagents");
    const tops = new Set([...section.querySelectorAll(".cc-vagents__list > li")].map(li => Math.round(li.getBoundingClientRect().top)));
    const cut = [...section.querySelectorAll("li > span > b, .cc-vagents__who > div > b")].filter(b => b.scrollWidth > b.clientWidth).length;
    const lis = [...section.querySelectorAll(".cc-vagents__list > li")].map(li => li.getBoundingClientRect());
    const rect = section.getBoundingClientRect();
    return { lines: tops.size, cut, overflowX: section.scrollWidth - section.clientWidth, overflowY: section.scrollHeight - section.clientHeight,
      outside: lis.filter(b => b.right > rect.right + 0.5 || b.left < rect.left - 0.5).length, overflow: getComputedStyle(section).overflow };
  });
  assert.deepEqual({ lines: m.lines <= 1, cut: m.cut, x: m.overflowX <= 0, y: m.overflowY <= 0, outside: m.outside },
    { lines: true, cut: 0, x: true, y: true, outside: 0 }, JSON.stringify(m));
}

export async function checkVetoAgents({ context, url, capture }, look) {
  const c = await context({ look });
  const p = await c.newPage();
  const shot = name => capture(p, name, look);
  try {
    for (const [width, height] of [[1366, 768], [1440, 900]]) {
      await p.setViewportSize({ width, height });
      await p.goto(url + "&coach=veto");
      await p.getByLabel("Format", { exact: true }).waitFor();
      // Nothing selected: same box, one line.
      const none = await box(p);
      assert.ok(none.row, "the box is there before a map is chosen");
      assert.equal(await row(p).locator("p:not(.sr)").innerText(), "Select a map to see Emberline's agents there.");
      assert.equal(none.page, height);
      if (look === "white" && width === 1366) await shot("20-veto-agents-none");
      // A map with ten agents, then with one game, then without games, then with five agents: nothing moves.
      const xs = [];
      const cases = [
        ["Lotus", "Emberline on Lotus", "Agents in 6 games", 10, "Omen6 of 6"],
        ["Sunset", "Emberline on Sunset", "Agents in 1 game", 5, "Breach1 of 1"],
        ["Ascent", "Emberline on Ascent", "Agents in 4 games", 8, "Jett4 of 4"],
        ["Haven", "Emberline on Haven", "Agents in 5 games", 5, "Breach5 of 5"],
      ];
      for (const [map, title, sub, count, first] of cases) {
        await button(p, "Select " + map).click();
        const now = await box(p);
        assert.deepEqual(now.deck, none.deck, map + ": the cards did not move");
        assert.equal(now.row.top, none.row.top);
        assert.equal(now.row.height, none.row.height);
        assert.equal(now.page, none.page);
        assert.equal(await row(p).locator(".cc-vagents__who > div > b").innerText(), title);
        assert.equal(await row(p).locator(".cc-vagents__who > div > span").innerText(), sub);
        assert.equal(await row(p).locator("ul").getAttribute("data-count"), String(count));
        assert.equal((await row(p).locator("li").first().innerText()).replace(/\s+/g, ""), first.replace(/\s+/g, ""));
        assert.equal(await row(p).locator("ul > li").count(), count);
        await lineCheck(p);
        const x = await p.evaluate(() => Math.round(document.querySelector(".cc-vagents__list img, .cc-vagents__list li > span[aria-hidden]").getBoundingClientRect().left));
        xs.push(x);
        assert.equal(new Set(xs).size, 1, "the list starts at the same x for every map: " + xs);
        if (width === 1366 && (map === "Lotus" || map === "Sunset" || map === "Haven")) await shot("21-veto-agents-" + map.toLowerCase());
      }
      // The agents are named in the order: most games first, then by name.
      await button(p, "Select Lotus").click();
      const names = await row(p).locator("li > span > b").allInnerTexts();
      assert.deepEqual(names, ["Omen", "Raze", "Fade", "Viper", "Killjoy", "Jett", "Neon", "Sage", "Sova", "Yoru"]);
      // The change is announced once, in one live region of the box.
      assert.equal(await row(p).getByRole("status").count(), 1);
      assert.equal(await p.locator(".cc-vagents [aria-live]").count(), 0);
      assert.match(await row(p).getByRole("status").innerText(), /^Emberline on Lotus\. Agents in 6 games: Omen 6 of 6, Raze 6 of 6/);
      assert.equal(await row(p).getByRole("list").count(), 1);
      // No games on the map.
      await button(p, "Select Icebox").click();
      assert.equal(await row(p).locator("p:not(.sr)").innerText(), "Emberline has no official games on Icebox.");
      assert.equal((await box(p)).row.height, none.row.height);
      if (width === 1366) await shot("22-veto-agents-no-games");
      // Stats open: the row goes. Closing brings it back.
      await link(p, "Lotus stats").click();
      await p.getByText("Lotus record").waitFor();
      assert.equal(await p.locator(".cc-vagents").count(), 0);
      if (width === 1366) await shot("23-veto-agents-stats-open");
      await link(p, "Close record").click();
      await row(p).waitFor();
    }
    // The side step and the end of the veto have no row.
    await p.setViewportSize({ width: 1366, height: 768 });
    for (const map of ["Sunset", "Icebox", "Haven"]) {
      await button(p, "Select " + map).click();
      await button(p, (map === "Haven" ? "Pick" : "Ban") + " " + map + " →").click();
    }
    await p.getByRole("button", { name: /^They start Attack →/ }).waitFor();
    assert.equal(await p.locator(".cc-vagents").count(), 0);
    if (look === "white") await shot("24-veto-agents-side-step");
    await p.getByRole("button", { name: /^They start Attack →/ }).click();
    await button(p, "Select Ascent").click();
    await button(p, "Pick Ascent →").click();
    await p.getByRole("button", { name: /^We start Attack →/ }).waitFor();
    assert.equal(await p.locator(".cc-vagents").count(), 0);
    await p.getByRole("button", { name: /^We start Attack →/ }).click();
    assert.equal(await p.locator(".cc-vagents").count(), 1, "back to choosing: the row is back");
    for (const map of ["Bind", "Lotus"]) {
      await button(p, "Select " + map).click();
      await button(p, "Ban " + map + " →").click();
    }
    await p.getByRole("button", { name: /^We start Attack →/ }).click();
    await link(p, "Prepare sets →").waitFor();
    assert.equal(await p.locator(".cc-vagents").count(), 0, "a finished veto has no row");
  } finally { await c.close(); }
}

export async function checkOlderSummary({ context, url }) {
  const c = await context({ noAgents: true });
  const p = await c.newPage();
  try {
    await p.goto(url + "&coach=veto");
    await p.getByLabel("Format", { exact: true }).waitFor();
    await button(p, "Select Lotus").click();
    assert.equal(await p.locator(".cc-vagents").count(), 0, "a summary without agents leaves the box out");
    assert.equal(await p.locator(".cc-deck").count(), 1);
  } finally { await c.close(); }
}

export async function checkAgentsPage({ context, url, capture }, look) {
  const c = await context({ look, missing: true });
  const p = await c.newPage();
  try {
    await p.goto(url + "&map=bind");
    await p.getByText("No single most used five").waitFor();
    const section = p.locator(".cc-pair section").first();
    const text = await section.innerText();
    assert.ok(text.indexOf("No single most used five") < text.indexOf("3 of 3"), "the list is below the tie sentence");
    assert.equal(await section.locator(".cc-agents--counts li").count(), 5);
    assert.equal((await section.locator(".cc-agents--counts strong").allInnerTexts()).join("|"), "3 of 3|3 of 3|3 of 3|3 of 3|3 of 3");
    // A tie never fills in a five by itself.
    assert.equal(await section.locator(".cc-agents:not(.cc-agents--counts)").count(), 0);
    assert.ok(!(await section.locator("h2").innerText()).includes("Most used five"));
    await capture(p, "25-agents-page-tie", look);
  } finally { await c.close(); }
}

// Ten agents with the ten longest names on a long team name, at 1366x768: the approved sizes if they fit, else less space first,
// then smaller portraits; one line, no name cut, text size never changes.
export async function checkCrowded({ context, url }) {
  const c = await context({ stress: true, team: "Leviatán Esports" });
  const p = await c.newPage();
  try {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(url + "&coach=veto");
    await p.getByLabel("Format", { exact: true }).waitFor();
    await button(p, "Select Lotus").click();
    const m = await p.evaluate(() => {
      const list = document.querySelector(".cc-vagents__list");
      const pic = list.querySelector("img, li > span[aria-hidden]").getBoundingClientRect();
      const names = [...list.querySelectorAll("li > span > b")];
      return { gap: parseFloat(getComputedStyle(list).columnGap), pic: pic.width, fit: list.scrollWidth <= list.clientWidth,
        font: names.map(n => getComputedStyle(n).fontSize)[0], count: names.length, page: document.documentElement.scrollHeight,
        title: document.querySelector(".cc-vagents__who > div > b").innerText };
    });
    console.log("crowded", JSON.stringify(m));
    assert.equal(m.title, "Leviatán on Lotus");
    assert.equal(m.count, 10);
    assert.ok(m.fit, "fits on one line");
    assert.ok(m.gap >= 8 - .1 && m.gap < 18, "the space shrank first: " + m.gap);
    assert.ok(m.pic >= 28 - .1 && m.pic <= 34 + .1);
    assert.equal(m.page, 768);
    await lineCheck(p);
  } finally { await c.close(); }
}
