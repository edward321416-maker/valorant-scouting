// Browser acceptance against a synthetic public build. The caller supplies isolated
// contexts, a synthetic match and its calls, plus a capture/layout assertion callback.
import assert from "node:assert/strict";

// A change is saved under an asynchronous browser lock (coachDraft.ts); in a freshly started browser the first lock request
// can take several hundred milliseconds. Going away or reloading before "Saving…" is over would lose the change, so wait for it.
const quiet = p => p.waitForFunction(() => !document.body.innerText.includes("Saving…"), null, { polling: 50 });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const text = (page, name) => page.getByText(name, { exact: true });
async function confirmMap(p, action, map) {
  await button(p, "Select " + map).click();
  await button(p, action + " " + map + " →").click();
}
const side = (p, label) => p.getByRole("button", { name: new RegExp("^" + label + " →") });
async function start(p, url, format = "bo3") {
  await p.goto(url + "&coach=veto");
  await p.getByLabel("Format", { exact: true }).waitFor();
  if (format !== "bo3") await p.getByLabel("Format", { exact: true }).selectOption(format);
}
async function bans(p, second = "Icebox") {
  await confirmMap(p, "Ban", "Sunset");
  await confirmMap(p, "Ban", second);
}
async function finish(p, long) {
  await confirmMap(p, long ? "Pick" : "Ban", "Haven");
  if (long) await side(p, "They start Attack").click();
  await confirmMap(p, long ? "Pick" : "Ban", "Ascent");
  if (long) await side(p, "We start Attack").click();
  await text(p, "Corrode is the decider. " + (long ? "Emberline" : "Cloud9") + " chooses the side.").waitFor();
  await side(p, long ? "They start Defense" : "We start Attack").click();
  await link(p, "Prepare sets →").click();
  await text(p, "Our five").waitFor();
}
async function fillBrief(p, maps, calls) {
  for (const [i, map] of maps.entries()) {
    await p.getByRole("button", { name: new RegExp("^Set " + (i + 1) + " ") }).click();
    await button(p, "Load example five").click();
    for (const key of ["attack", "defense"]) {
      await p.getByLabel(key + " call", { exact: false }).fill(calls[map][key] ?? "");
    }
  }
  await link(p, "Open brief →").click();
  await link(p, "Back to set prep").waitFor();
  assert.equal(await p.getByRole("article").count(), maps.length);
  assert.equal(await text(p, "Example").count(), maps.length);
}
async function scenes({ context, url, capture, calls }, look) {
  const c = await context({ look });
  const p = await c.newPage();
  const shot = name => capture(p, name, look);
  try {
    await p.goto(url);
    await button(p, "Data and notices").click();
    const notice = await p.locator("#about").innerText();
    for (const rules of ["Pacific SEA Opens 2027", "Challengers SEA 2026", "NA Open 2026", "Esports World Cup 2026"]) assert.ok(notice.includes(rules));
    await button(p, "Close").click();
    await link(p, "Lotus stats").click();
    await text(p, "Lotus record").waitFor();
    await shot("03-stats-panel");
    await link(p, "Bind stats").click();
    await link(p, "Next: agents on Bind →").click();
    await button(p, "Load example five").click();
    await text(p, "Example five & scrims").waitFor();
    await shot("14-map-agents");
    await link(p, "Start Plan A veto →").click();
    await bans(p);
    await confirmMap(p, "Pick", "Bind");
    await shot("01-side-choice");
    await side(p, "They start Attack").focus();
    await p.keyboard.press("Enter");
    await confirmMap(p, "Pick", "Lotus");
    await shot("19-side-choice-ours");
    await side(p, "We start Defense").click();
    await finish(p, false);
    await shot("06-prep-first-visit");
    await button(p, "Choose agents myself").click();
    await button(p, "Jett").click();
    await button(p, "Sage").click();
    await shot("17-picker-fill");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => document.activeElement.dataset.slot === "our-1");
    await button(p, "Load example five").click();
    await quiet(p);
    await p.reload();
    await text(p, "Example five & scrims").waitFor();
    await shot("07-prep-example");
    await button(p, "our slot 5 Cypher").press("Enter");
    await button(p, "Neon").press("Enter");
    await shot("09-agent-picker");
    const saved = await draft(p);
    await button(p, "Cancel").click();
    await button(p, "our slot 5 Cypher").waitFor();
    await text(p, "Example five & scrims").waitFor();
    assert.deepEqual(await draft(p), saved);
    await button(p, "our slot 5 Cypher").press("Enter");
    await button(p, "Neon").press("Enter");
    await button(p, "Use Neon").press("Enter");
    await button(p, "our slot 5 Neon").waitFor();
    await p.waitForFunction(() => document.activeElement.dataset.slot === "our-5");
    assert.equal(await text(p, "Example five & scrims").count(), 0);
    await button(p, "Clear five").click();
    await fillBrief(p, ["Bind", "Lotus", "Corrode"], calls);
    await shot("18-brief-bo3");
    await link(p, "Map veto").click();
    p.once("dialog", d => d.accept());
    await button(p, "Copy to Plan B").click();
    await button(p, "Plan A").click();
    p.once("dialog", d => d.accept());
    await button(p, "Reset plan").click();
    await bans(p, "Lotus");
    await confirmMap(p, "Pick", "Icebox");
    await shot("02-side-choice-no-rounds");
    assert.equal(await text(p, "No games").count() >= 2, true);
    p.once("dialog", d => d.accept());
    await button(p, "Reset plan").click();
    const format = p.getByLabel("Format", { exact: true });
    await format.selectOption("upper-bo5");
    await p.getByLabel("Upper bracket").selectOption("them");
    await shot("05-veto-upper-bracket");
    await format.selectOption("bo5");
    await bans(p);
    await confirmMap(p, "Pick", "Bind");
    await side(p, "They start Attack").click();
    await confirmMap(p, "Pick", "Lotus");
    await side(p, "We start Defense").click();
    await button(p, "Select Haven").click();
    await shot("04-veto-bo5");
    await finish(p, true);
    await fillBrief(p, ["Bind", "Lotus", "Haven", "Ascent", "Corrode"], calls);
    await shot("08-brief-bo5");
    await ownScrims(p, shot, calls);
  } finally {
    await c.close();
  }
}
export async function checkPrep(options) {
  const mode = options.mode;
  if (!mode || mode === "joint") await joined(options);
  if (!mode || mode === "toolbar") await checkToolbar(options);
  if (!mode || mode === "edge" || mode === "history") await edgeCases(options);
  for (const look of ["white", "black"]) if (!mode || mode === look) await scenes(options, look);
}

const ourFive = ["raze", "fade", "brimstone", "viper", "cypher"];
const draft = async p => { await quiet(p); return p.evaluate(() => JSON.parse(localStorage.getItem(
  Object.keys(localStorage).find(k => k.startsWith("coach-plan:v1:"))
))?.book); };
async function seed(p, map, count, wins) {
  await p.evaluate(({ map, count, wins, five }) => {
    const changedAt = "2026-12-27T00:00:00.000Z";
    const store = (key, version, value) => localStorage.setItem("c9path.our-scrims:" + key, JSON.stringify({ version, value }));
    for (let i = 0; i < count; i++) {
      const id = map + "-" + i;
      store("scrim:" + id, 1, { id, changedAt, date: "2026-12-27", opponent: "Test team", map,
        ours: i < wins ? 13 : 9, theirs: i < wins ? 9 : 13, five });
    }
    if (map === "bind") store("wanted:bind", 2, { changedAt, five, status: "testing",
      players: { raze: "Lake", fade: "Snow", brimstone: "North", viper: "Scout", cypher: "Trail" } });
  }, { map, count, wins, five: ourFive });
}
async function ownScrims(p, shot, calls) {
  await button(p, "+ Add defense call").first().click();
  await p.waitForFunction(() => document.activeElement.dataset.call === "defense");
  await p.keyboard.type("Stay together");
  await button(p, "Use my scrims").click();
  await button(p, "Load example five").waitFor();
  const book = await draft(p);
  for (const plan of [book.A, book.B]) {
    assert.equal(plan.notes["0:bind"].attack, calls.Bind.attack);
    assert.ok(Object.values(plan.notes).every(n => !n.example && n.Main.every(a => !a)));
  }
  assert.equal(book.A.notes["4:corrode"].defense, "Stay together");
  await p.getByRole("button", { name: /^Set 1 / }).click();
  await seed(p, "lotus", 7, 5);
  await quiet(p);
  await p.reload();
  await text(p, "None of our scrims are on Bind yet").waitFor();
  assert.equal(await button(p, "Load example five").count(), 0);
  await seed(p, "bind", 5, 3);
  await quiet(p);
  await p.reload();
  await button(p, "Load our five").waitFor();
  await shot("15-load-our-five");
  await button(p, "Load our five").click();
  await text(p, "Testing in scrims").waitFor();
  await text(p, "Lake").waitFor();
  assert.ok((await p.locator(".cc-pair").innerText()).includes("3W–2L"));
  await shot("16-own-record-read");
  await quiet(p);
  await p.reload();
  await button(p, "Read our scrims").waitFor();
  assert.equal(await text(p, "Lake").count(), 0);
  await button(p, "Read our scrims").click();
  await text(p, "Lake").waitFor();
  await link(p, "Map veto").click();
  await link(p, "Lotus stats").click();
  await link(p, "Our scrims on Lotus: 5W-2L").waitFor();
  await shot("probe-stats-veto");
  const q = await p.context().newPage();
  await quiet(q);
  await q.goto(p.url().split("&")[0]);
  await link(q, "Lotus stats").click();
  await link(q, "Our scrims on Lotus: 5W-2L").waitFor();
  await q.evaluate(() => localStorage.removeItem("c9path.our-scrims:scrim:lotus-0"));
  await link(p, "Our scrims on Lotus: 4W-2L").waitFor();
  await link(p, "Close record").click();
  await start(q, p.url().split("&")[0]);
  await button(q, "Undo").click();
  await side(p, "They start Attack").waitFor();
  await q.close();
}

async function upperBracket({ context, url, capture }) {
  for (const first of ["us", "them"]) for (const upper of ["us", "them"]) {
    const blocked = first === "them" && upper === "us";
    const c = await context({ blocked });
    const p = await c.newPage();
    try {
      await start(p, url, "upper-bo5");
      await p.getByLabel("Team A").selectOption(first);
      await p.getByLabel("Upper bracket").selectOption(upper);
      const ban = upper === "us" ? "Our" : "Their";
      await text(p, ban + " first ban").waitFor();
      await confirmMap(p, "Ban", "Sunset");
      await text(p, ban + " second ban").waitFor();
      if (blocked) await text(p, "Not saved · In memory only").waitFor();
      assert.equal(await p.locator(".cc-toolbar select:disabled").count(), 3);
      await confirmMap(p, "Ban", "Icebox");
      const maps = ["Bind", "Lotus", "Haven", "Ascent"];
      for (const [i, map] of maps.entries()) {
        const ours = (first === "us") === (i % 2 === 0);
        await text(p, (ours ? "Our" : "Their") + " pick · Set " + (i + 1)).waitFor();
        await confirmMap(p, "Pick", map);
        if (!i && first === upper) await capture(p, "probe-locked-upper", "white");
        await side(p, (ours ? "They" : "We") + " start Defense").click();
      }
      await side(p, (first === "us" ? "They" : "We") + " start Attack").click();
      await link(p, "Prepare sets →").click();
      await text(p, "Our five").waitFor();
      assert.equal(await p.locator(".cc-sets button").count(), 5);
      if (blocked) await text(p, "Storage unavailable").waitFor();
      await link(p, "Open brief →").click();
      await p.locator("article").nth(4).waitFor();
    } finally { await c.close(); }
  }
}

async function edgeCases(options) {
  const { context, url, capture } = options;
  if (options.mode !== "history") await upperBracket(options);
  const c = await context({ missing: true });
  const p = await c.newPage();
  async function checkBack(target, previous) {
    await target.waitFor();
    await quiet(p);
    await p.reload();
    await target.waitFor();
    await quiet(p);
    await p.goBack();
    await previous.waitFor();
    await quiet(p);
    await p.goForward();
    await target.waitFor();
  }
  try {
    await start(p, url);
    await link(p, "Scout").click();
    const format = p.getByLabel("Format", { exact: true });
    await checkBack(link(p, "Start Plan A veto →"), format);
    await link(p, "Bind stats").click();
    await checkBack(text(p, "Bind record"), link(p, "Start Plan A veto →"));
    await text(p, "No round data").first().waitFor();
    assert.equal(await p.getByText(/^Our scrims on /).count(), 0);
    await link(p, "Next: agents on Bind →").click();
    await checkBack(text(p, "No single most used five · Win rate with each agent"), text(p, "Bind record"));
    await link(p, "Start Plan A veto →").click();
    await checkBack(format, text(p, "No single most used five · Win rate with each agent"));
    await bans(p);
    await confirmMap(p, "Pick", "Bind");
    await checkBack(side(p, "They start Attack"), link(p, "Review Plan A veto →"));
    assert.equal(await text(p, "No round data").count(), 2);
    const fixture = 'coach-plan:v1:' + JSON.stringify(["900001", "79", "97", Date.parse("2031-08-29T21:00:00Z"),
      ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"]]);
    const moves = [{ map: "sunset" }, { map: "icebox" }, { map: "bind" }, { side: "Attack" },
      { map: "lotus" }, { side: "Defense" }, { map: "haven" }, { map: "ascent" }, { side: "Attack" }];
    const notes = Object.fromEntries(["bind", "lotus", "corrode"].map((map, i) => [i + ":" + map, {
      Main: ourFive, Sub: ["jett", "sova", "omen", "sage", "viper"], attack: "Attack " + i, defense: "Defense " + i, tier: "Main",
    }]));
    const plan = { first: "us", moves, notes, set: 0 };
    const book = { active: "A", A: plan, B: plan };
    await p.evaluate(data => localStorage.setItem(data.fixture, JSON.stringify(data)), { version: 1, fixture, book });
    await quiet(p);
    await p.reload();
    await link(p, "Prepare sets →").click();
    await checkBack(text(p, "Our five"), link(p, "Prepare sets →"));
    assert.deepEqual(await draft(p), book);
    await p.getByText("No single most used five. Choose agents manually.").waitFor();
    assert.equal(await p.getByLabel("Attack call").inputValue(), "Attack 0");
    await button(p, "Sub").click();
    await button(p, "our slot 1 Jett").waitFor();
    await button(p, "their slot 1 empty").press("Enter");
    await checkBack(button(p, "Use these agents"), text(p, "Our five"));
    await p.waitForFunction(() => document.activeElement.matches("h1"));
    const before = await draft(p);
    await p.keyboard.press("Tab");
    assert.ok(await button(p, "Cancel").evaluate(b => b === document.activeElement));
    await p.keyboard.press("Tab");
    await p.keyboard.press("Space");
    await p.keyboard.press("Space");
    for (const name of ["Sage", "Omen", "Jett", "Sova", "Viper"]) await button(p, name).press("Space");
    assert.deepEqual(await draft(p), before);
    assert.ok(await button(p, "Cypher").isDisabled());
    await button(p, "Use these agents").press("Enter");
    await button(p, "their slot 1 Jett").waitFor();
    await link(p, "Open brief →").click();
    await checkBack(link(p, "Back to set prep"), text(p, "Our five"));
    assert.equal(await text(p, "Defense 2").count(), 1);
    await capture(p, "probe-legacy", "white");
  } finally { await c.close(); }
}

async function assertSides(p, ours) {
  const we = ["Cloud9 attack 71% · 34 rounds", "Cloud9 defense 39% · 33 rounds"];
  const they = ["Emberline attack 40% · 20 rounds", "Emberline defense 58% · 24 rounds"];
  for (const [i, start] of ["Attack", "Defense"].entries()) {
    const heading = (ours ? "We" : "They") + " start " + start;
    const choice = side(p, heading);
    await choice.waitFor();
    const lines = await choice.locator(":scope > *").evaluateAll(nodes =>
      nodes.map(n => n.innerText.replace(/\s+/g, " ").trim()));
    assert.deepEqual(lines, [heading + " →", (ours ? we : they)[i], (ours ? they : we)[1 - i]]);
  }
}

async function joined({ context, url }) {
  const c = await context({ roundProbe: true });
  const p = await c.newPage();
  const scrims = url.split("?")[0] + "?scrims=";
  const stored = async () => { await quiet(p); return p.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => /^(coach-plan:|c9path\.)/.test(key)).sort()); };
  try {
    await start(p, url);
    await bans(p);
    await confirmMap(p, "Pick", "Bind");
    await assertSides(p, false);
    await side(p, "They start Attack").click();
    await confirmMap(p, "Pick", "Lotus");
    await assertSides(p, true);
    await side(p, "We start Defense").click();
    await confirmMap(p, "Ban", "Haven");
    await confirmMap(p, "Ban", "Ascent");
    await assertSides(p, true);
    await side(p, "We start Attack").click();
    await link(p, "Prepare sets →").click();
    await button(p, "Load example five").waitFor();
    const before = await stored();
    await button(p, "Load example five").click();
    await button(p, "Clear five").waitFor();
    const own = entries => entries.filter(([k]) => k.startsWith("c9path."));
    assert.deepEqual(own(await stored()), own(before));
    await button(p, "Clear five").click();
    await seed(p, "lotus", 7, 5);
    await quiet(p);
    await p.goto(scrims);
    await button(p, "See the example").click();
    await button(p, "Back to your own.").waitFor();
    await quiet(p);
    await p.goto(url + "&coach=prep");
    await link(p, "Add a scrim on Bind").click();
    assert.equal(await button(p, "Bind").getAttribute("aria-pressed"), "true");
    await quiet(p);
    await p.goBack();
    await text(p, "None of our scrims are on Bind yet").waitFor();
    await link(p, "Scout").click();
    await link(p, "Lotus stats").click();
    await link(p, "Our scrims on Lotus: 5W-2L").waitFor();
    assert.deepEqual(await p.getByRole("table").getByRole("row").evaluateAll(rows =>
      rows.map(row => [...row.cells].map(cell => cell.innerText))), [
      ["Team", "Map wins", "Attack rounds won", "Defense rounds won"],
      ["Emberline", "50% · 2 games", "40% · 20 rounds", "58% · 24 rounds"],
      ["Cloud9", "67% · 3 games", "71% · 34 rounds", "39% · 33 rounds"],
    ]);
    await link(p, "Our scrims on Lotus: 5W-2L").click();
    await p.getByRole("complementary", { name: "The five we want on Lotus" }).waitFor();
    assert.equal(await p.locator(".scrim-list__score").count(), 7);
    await quiet(p);
    await p.goBack();
    await link(p, "Our scrims on Lotus: 5W-2L").waitFor();
    await link(p, "Bind stats").click();
    await link(p, "Next: agents on Bind →").click();
    await link(p, "Open Bind scrims →").click();
    await p.getByRole("complementary", { name: "The five we want on Bind" }).waitFor();
    await quiet(p);
    await p.goBack();
    await link(p, "Edit wanted five").click();
    await p.waitForURL("**?scrims=five&map=bind");
    for (const agent of ["Raze", "Fade", "Brimstone", "Viper", "Cypher"]) await button(p, agent).click();
    await button(p, "Match ready").click();
    await p.locator("#scrim-player-4").fill("Test assignment");
    await button(p, "Save").click();
    await text(p, "Main · Match ready").waitFor();
    await quiet(p);
    await p.goBack();
    await link(p, "Review Plan A veto →").waitFor();
    await quiet(p);
    await p.goto(url + "&coach=prep");
    await seedResults(p);
    await quiet(p);
    await p.goto(scrims);
    await button(p, "See the example").click();
    await button(p, "Back to your own.").waitFor();
    await quiet(p);
    await p.goto(url + "&coach=prep");
    await button(p, "Load our five").click();
    await text(p, "Match ready").waitFor();
    await text(p, "Test assignment").waitFor();
    await p.getByText(/1W–1L · 2 scrims/).waitFor();
    await button(p, "our slot 1 Raze").click();
    await button(p, "Jett").click();
    await button(p, "Use Jett").click();
    await button(p, "Read our scrims").waitFor();
    assert.equal(await text(p, "Test assignment").count(), 0);
    assert.equal(await text(p, "Match ready").count(), 0);
    await quiet(p);
    await p.goto(scrims);
    await button(p, "Back to your own.").click();
    await p.evaluate(() => { navigator.clipboard.writeText = async value => { window.snapshot = value; }; });
    await button(p, "Copy view-only link").click();
    await p.waitForFunction(() => window.snapshot);
    const local = await stored();
    const hash = await p.evaluate(() => new URL(window.snapshot).hash);
    await quiet(p);
    await p.goto(scrims + "map&map=bind" + hash);
    await text(p, "View only").waitFor();
    await text(p, "Review this").waitFor();
    assert.deepEqual(await stored(), local);
  } finally { await c.close(); }
}

async function seedResults(p) {
  await p.evaluate(five => {
    for (const win of [true, false]) {
      const value = { id: "result-" + win, date: "2026-12-27", changedAt: "2026-12-27T00:00:00.000Z",
        opponent: "Test team", map: "bind", ours: win ? 13 : 9, theirs: win ? 9 : 13, five,
        ...(win && { memo: "Review this", video: "https://example.test/watch" }) };
      localStorage.setItem("c9path.our-scrims:scrim:" + value.id, JSON.stringify({ version: win ? 2 : 1, value }));
    }
  }, ourFive);
}

async function checkToolbar({ context, url, capture }) {
  const team = "Northern Example Warriors";
  const c = await context({ team });
  const p = await c.newPage();
  try {
    await start(p, url, "upper-bo5");
    for (const label of ["Team A", "Upper bracket"]) await p.getByLabel(label).selectOption("them");
    for (const locked of [false, true]) {
      if (locked) {
        await bans(p);
        await confirmMap(p, "Pick", "Bind");
        await side(p, "We start Attack").waitFor();
      }
      await capture(p, "probe-wide-" + locked, "white");
      const selects = await p.getByRole("combobox").evaluateAll(elements => elements.map(el => {
        const ctx = document.createElement("canvas").getContext("2d");
        const style = getComputedStyle(el);
        ctx.font = style.font;
        const value = el.selectedOptions[0].text;
        const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 15;
        return { value, fits: room >= ctx.measureText(value).width - 1 };
      }));
      assert.deepEqual(selects.map(s => s.value), ["Upper-bracket Bo5", team, team]);
      assert.ok(selects.every(s => s.fits), JSON.stringify(selects));
    }
  } finally { await c.close(); }
}
