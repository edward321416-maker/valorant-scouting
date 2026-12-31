// Browser acceptance of the opponent's agents under the veto cards and on the agents page. Synthetic public build only.
import assert from "node:assert/strict";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const nameOf = (page, i) => page.locator(".cc-vagents li > span > b").nth(i).evaluate(b => b.firstChild.textContent);
const live = page => page.locator(".cc-vagents [role=status]");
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
      await row(p).waitFor();
      const none = await box(p);
      assert.ok(none.row, "the box is there before a map is chosen");
      assert.equal(await row(p).locator("[role=status] p").innerText(), "Select a map to see Emberline's agents there.");
      assert.equal(none.page, height);
      if (look === "white" && width === 1366) await shot("20-veto-agents-none");
      // A map with ten agents, then with one game, then without games, then with five agents: nothing moves.
      const xs = [];
      const cases = [
        ["Lotus", "Emberline on Lotus", 10, "Omen67%·6G", "Omen, won 4 of 6 games"],
        ["Sunset", "Emberline on Sunset", 5, "Breach0%·1G", "Breach, won 0 of 1 game"],
        ["Ascent", "Emberline on Ascent", 8, "Jett75%·4G", "Jett, won 3 of 4 games"],
        ["Haven", "Emberline on Haven", 5, "Breach60%·5G", "Breach, won 3 of 5 games"],
      ];
      const sub = "Win rate with each agent";
      for (const [map, title, count, first, spoken] of cases) {
        await button(p, "Select " + map).click();
        const now = await box(p);
        assert.deepEqual(now.deck, none.deck, map + ": the cards did not move");
        assert.equal(now.row.top, none.row.top);
        assert.equal(now.row.height, none.row.height);
        assert.equal(now.page, none.page);
        assert.equal(await row(p).locator(".cc-vagents__who > div > b").innerText(), title);
        assert.equal(await row(p).locator(".cc-vagents__who > div > span").innerText(), sub);
        assert.equal(await row(p).locator("ul").getAttribute("data-count"), String(count));
        // Name and win rate on their own, so the check also holds when the pictures are blocked: bold percent, then " · N G".
        assert.equal((await nameOf(p, 0)) + (await row(p).locator("li > span > span[aria-hidden]").first().innerText()).replace(/\s+/g, ""), first);
        assert.equal(await row(p).locator("li > span > b > .sr").first().textContent(), spoken, "a screen reader hears the words");
        assert.equal(await row(p).locator("li > span > span[aria-hidden] > b").first().evaluate(b => getComputedStyle(b).color !== getComputedStyle(b.parentElement).color), true, "the percent is in the text colour, the rest muted");
        assert.equal(await row(p).locator("ul > li").count(), count);
        await lineCheck(p);
        const x = await p.evaluate(() => Math.round(document.querySelector(".cc-vagents__list img, .cc-vagents__list li > span[aria-hidden]").getBoundingClientRect().left));
        xs.push(x);
        assert.equal(new Set(xs).size, 1, "the list starts at the same x for every map: " + xs);
        if (width === 1366 && (map === "Lotus" || map === "Sunset" || map === "Haven")) await shot("21-veto-agents-" + map.toLowerCase());
      }
      // The agents are named in the order: most games first, then by name.
      await button(p, "Select Lotus").click();
      const names = await row(p).locator("li > span > b").evaluateAll(b => b.map(e => e.firstChild.textContent));
      assert.deepEqual(names, ["Omen", "Raze", "Fade", "Viper", "Killjoy", "Jett", "Neon", "Sage", "Sova", "Yoru"]);
      // The change is announced once, in one live region of the box.
      assert.equal(await row(p).getByRole("status").count(), 1);
      assert.equal(await p.locator(".cc-vagents [aria-live]").count(), 0);
      assert.equal((await live(p).innerText()).replace(/\s+/g, " "), "Emberline on Lotus Win rate with each agent");
      assert.equal(await row(p).getByRole("list").count(), 1);
      assert.equal(await row(p).getByRole("list", { name: "Emberline on Lotus" }).count(), 1, "the list is named by the title");
      assert.equal(await live(p).locator("li").count(), 0, "the list stands outside the live region");
      // No games on the map.
      await button(p, "Select Icebox").click();
      assert.equal(await row(p).locator("[role=status] p").innerText(), "Emberline has no official games on Icebox.");
      assert.equal((await box(p)).row.height, none.row.height);
      if (width === 1366) await shot("22-veto-agents-no-games");
      // Live region: one element that stays mounted, its text changes with every choice, in all four states.
      await p.evaluate(() => { window.__live = document.querySelector(".cc-vagents [role=status]"); });
      const states = [];
      for (const map of ["Lotus", "Icebox", "Lotus", "Haven"]) {
        await button(p, "Select " + map).click();
        states.push((await live(p).innerText()).replace(/\s+/g, " "));
        assert.ok(await p.evaluate(() => window.__live === document.querySelector(".cc-vagents [role=status]") && window.__live.isConnected), "same element, still mounted");
      }
      assert.deepEqual(states, ["Emberline on Lotus Win rate with each agent", "Emberline has no official games on Icebox.", "Emberline on Lotus Win rate with each agent", "Emberline on Haven Win rate with each agent"]);
      const snap = await row(p).ariaSnapshot();
      assert.match(snap, /region "Emberline agents on the selected map"/);
      assert.match(snap, /status/);
      assert.match(snap, /list "Emberline on Haven"/);
      assert.match(snap, /Breach, won 3 of 5 games/, "the words are in the accessibility tree");
      assert.doesNotMatch(snap, /60% · 5 G/, "the short form is hidden from a screen reader");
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
    assert.ok(text.includes("No single most used five · Win rate with each agent"), "one sentence names the list");
    assert.ok(text.indexOf("No single most used five") < text.indexOf("Brimstone"), "the list is below the tie sentence");
    assert.equal(await section.locator("ul.cc-agents--counts").getAttribute("aria-label"), "Win rate with each agent");
    // Two games, two fives with four agents in common: all six agents are listed, none cut off.
    const tiles = section.locator(".cc-agents--counts li");
    assert.equal(await tiles.count(), 6);
    const names = await tiles.locator(".cc-static").evaluateAll(n => n.map(e => e.lastChild.textContent));
    const counts = await tiles.locator("strong[aria-hidden]").allInnerTexts();
    assert.deepEqual(names.map((n, i) => n.trim() + " " + counts[i]), ["Brimstone 50% · 2 games", "Cypher 50% · 2 games", "Raze 50% · 2 games", "Viper 50% · 2 games", "Jett 100% · 1 game", "Skye 0% · 1 game"]);
    // A tie never fills in a five by itself.
    assert.equal(await section.locator(".cc-agents:not(.cc-agents--counts)").count(), 0);
    assert.ok(!(await section.locator("h2").innerText()).includes("Most used five"));
    assert.equal(await p.evaluate(() => document.documentElement.scrollHeight), 768, "the page keeps its height");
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

// More agents than the smallest sizes fit on one line: nothing is cut off. The list wraps and the box grows (8 px, 34 px); when the window
// is wide again the approved sizes and one line come back. Geometry: every tile lies inside the box, every name is read to its last letter.
async function wrapGeometry(p) {
  return p.evaluate(() => {
    const section = document.querySelector(".cc-vagents"), list = section.querySelector(".cc-vagents__list");
    const box = section.getBoundingClientRect(), lis = [...list.querySelectorAll(":scope > li")];
    const inside = r => r.left >= box.left - .5 && r.right <= box.right + .5 && r.top >= box.top - .5 && r.bottom <= box.bottom + .5;
    const pic = list.querySelector("img, li > span[aria-hidden]").getBoundingClientRect().width;
    const texts = [...list.querySelectorAll("li > span b, li > span > span[aria-hidden]")];
    return { wrap: section.dataset.wrap === "true", lines: new Set(lis.map(li => Math.round(li.getBoundingClientRect().top))).size, count: lis.length,
      outside: lis.filter(li => !inside(li.getBoundingClientRect())).length, cut: texts.filter(t => t.scrollWidth > t.clientWidth).length,
      textOutside: texts.filter(t => !inside(t.getBoundingClientRect())).length, scrollbar: section.scrollHeight - section.clientHeight, scrollW: section.scrollWidth - section.clientWidth,
      em: parseFloat(getComputedStyle(section).fontSize), gap: parseFloat(getComputedStyle(list).columnGap), pic, overflow: getComputedStyle(list).overflow, height: box.height, page: document.documentElement.scrollHeight,
      sidewards: document.documentElement.scrollWidth - innerWidth, lastRight: lis.length ? lis[lis.length - 1].getBoundingClientRect().right : 0, boxRight: box.right };
  });
}
function assertShown(m, count) {
  assert.equal(m.count, count);
  assert.deepEqual({ outside: m.outside, cut: m.cut, textOutside: m.textOutside, scrollbar: m.scrollbar <= 0, scrollW: m.scrollW <= 0, sidewards: m.sidewards <= 0 },
    { outside: 0, cut: 0, textOutside: 0, scrollbar: true, scrollW: true, sidewards: true }, JSON.stringify(m));
  assert.ok(m.lastRight <= m.boxRight, "the last agent is inside the box");
}

export async function checkWrapped({ context, url }) {
  // Ten of the longest names at 1200x768: too wide even at the smallest sizes.
  let c = await context({ stress: true, team: "Leviatán Esports" });
  let p = await c.newPage();
  try {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(url + "&coach=veto");
    await p.getByLabel("Format", { exact: true }).waitFor();
    await button(p, "Select Lotus").click();
    await p.locator(".cc-vagents").waitFor();
    const one = await wrapGeometry(p);
    assert.equal(one.wrap, false);
    assert.equal(one.lines, 1);
    assertShown(one, 10);
    await p.setViewportSize({ width: 1200, height: 768 });
    await p.waitForTimeout(400); // the fit runs after the resize
    const narrow = await wrapGeometry(p);
    console.log("wrapped-ten", JSON.stringify(narrow));
    assertShown(narrow, 10);
    assert.ok(narrow.lines >= 2, "the list wraps");
    assert.ok(Math.abs(narrow.gap - 8 * narrow.em / 15) < .2 && Math.abs(narrow.pic - 34 * narrow.em / 15) < .2, "8 px and the full portrait (at 15 px text): " + narrow.gap + " " + narrow.pic + " " + narrow.em);
    assert.notEqual(narrow.overflow, "hidden");
    assertShown(narrow, 10);
    // And wide again: the same as a fresh load.
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.waitForFunction(() => document.querySelector(".cc-vagents").dataset.wrap !== "true");
    const back = await wrapGeometry(p);
    assert.deepEqual({ wrap: back.wrap, lines: back.lines, gap: back.gap, pic: back.pic, height: back.height, page: back.page },
      { wrap: one.wrap, lines: one.lines, gap: one.gap, pic: one.pic, height: one.height, page: one.page });
    assertShown(back, 10);
  } finally { await c.close(); }
  // Fifteen agents (three different fives) in six games at 1366x768.
  c = await context({ fifteen: true });
  p = await c.newPage();
  try {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(url + "&coach=veto");
    await p.getByLabel("Format", { exact: true }).waitFor();
    await button(p, "Select Lotus").click();
    await p.locator(".cc-vagents").waitFor();
    await p.waitForTimeout(400); // the fit runs after the resize
    const fifteen = await wrapGeometry(p);
    console.log("wrapped-fifteen", JSON.stringify(fifteen));
    assertShown(fifteen, 15);
    assert.ok(fifteen.lines >= 2);
    assertShown(fifteen, 15);
    await p.setViewportSize({ width: 900, height: 768 }); // narrow window: the old wrapping
    await p.waitForTimeout(150);
    assertShown(await wrapGeometry(p), 15);
    await p.setViewportSize({ width: 2600, height: 1000 }); // wide: one line at the approved gap
    await p.waitForFunction(() => document.querySelector(".cc-vagents").dataset.wrap !== "true");
    const wide = await wrapGeometry(p);
    assert.equal(wide.lines, 1);
    assert.ok(wide.gap > 8, "the approved gap is back: " + wide.gap);
    assertShown(wide, 15);
    await p.setViewportSize({ width: 1366, height: 768 }); // and narrow again
    await p.waitForTimeout(400); // the fit runs after the resize
    assertShown(await wrapGeometry(p), 15);
    // Another map without so many agents: the box is the fixed one again.
    await button(p, "Select Haven").click();
    await p.waitForFunction(() => document.querySelector(".cc-vagents").dataset.wrap !== "true");
    const haven = await wrapGeometry(p);
    assert.equal(haven.lines, 1);
    assert.equal(haven.page, 768);
  } finally { await c.close(); }
}

// A map with games but no agents in the file: the sentence, with the team and map before it for a screen reader, so that choosing
// two such maps one after the other is announced.
export async function checkUnavailable({ context, url }) {
  const c = await context({ partial: true });
  const p = await c.newPage();
  try {
    await p.goto(url + "&coach=veto");
    await p.getByLabel("Format", { exact: true }).waitFor();
    const texts = [];
    for (const map of ["Sunset", "Haven", "Lotus"]) {
      await button(p, "Select " + map).click();
      texts.push((await live(p).innerText()).replace(/\s+/g, " "));
    }
    assert.deepEqual(texts, ["Emberline on Sunset. Agents unavailable for this map.", "Emberline on Haven. Agents unavailable for this map.", "Emberline on Lotus Win rate with each agent"]);
    assert.equal(await p.locator(".cc-vagents__who .sr").count(), 0, "the hidden prefix is only in the message state");
    await button(p, "Select Sunset").click();
    assert.equal(await p.locator(".cc-vagents__who .sr").count(), 1);
    assert.equal(await p.locator(".cc-vagents__who p").evaluate(e => getComputedStyle(e.querySelector(".sr")).clipPath !== "none"), true, "the prefix is not shown");
  } finally { await c.close(); }
}
