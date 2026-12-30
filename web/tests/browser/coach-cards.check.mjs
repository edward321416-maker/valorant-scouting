// Exercise a completed synthetic Plan A in an offline Playwright context.
// The caller intercepts all requests and supplies only invented match and scrim records.
import assert from "node:assert/strict";

export async function verify({ p, c, app, mode, responses, shot, cleanContext }) {
  const scout = app + "?match=900001";
  const prep = scout + "&coach=prep";
  const record = mode === "public" ? "match_record_summary.json" : "match_record.json";
  const url = "**/900001/" + record;
  const good = responses["900001/" + record];
  const main = () => p.locator("main").innerText();
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const read = (tab) => tab.evaluate(() => window.practiceReads);
  const attack = (tab) => tab.getByLabel("Attack call");
  const saved = (tab) => tab.getByText("Saved · This browser", { exact: true }).waitFor();
  const noPractice = async (tab) => {
    await tab.getByText("Scrims not loaded", { exact: true }).waitFor();
    assert.equal(await read(tab), 0);
    assert.doesNotMatch(await tab.locator("main").innerText(), /No sample|1W 1L|0 scrims/);
  };
  const issues = [];
  const secret = "Private test call";
  c.on("request", (r) => {
    if ([r.url(), r.postData(), ...Object.values(r.headers())].some((s) => s && decodeURI(s).includes(secret))) issues.push("request");
  });
  c.on("console", (message) => { if (message.text().includes(secret)) issues.push("console"); });
  const draft = () => p.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("coach-plan:")));

  // Load blockers must neither initialize a new draft nor replace a manual edit.
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  await p.route(url, async (route) => { await wait; await route.fulfill({ json: good }); });
  await p.goto(scout);
  await p.locator(".cc-deck").waitFor();
  assert.equal(await p.locator(".cc-rate small").filter({ hasText: "Loading" }).count(), 14);
  assert.equal(await p.locator(".why,.cc-rate strong").count(), 0);
  await shot("pending");
  await p.getByRole("link", { name: "Set prep", exact: true }).click();
  await noPractice(p);
  assert.match(await main(), /Loading/);
  await click("Opponent slot 1 empty");
  await click("Raze");
  await attack(p).fill(secret);
  await saved(p);
  release();
  await p.getByText(/Official map wins · 67%/).waitFor();
  await p.getByRole("button", { name: "Opponent slot 1 Raze" }).waitFor();
  assert.equal(await attack(p).inputValue(), secret);
  assert.equal((await draft()).length, 1);
  assert.doesNotMatch((await draft())[0][1], /"rate"|"games"|Dummy|scrim|permission|consent|summary|composition|record/i);
  assert.equal(await p.evaluate((s) => [...document.links, location].some((a) => decodeURI(a.href).includes(s)), secret), false);
  await p.unroute(url);
  await p.reload();
  await noPractice(p);
  assert.equal(await attack(p).inputValue(), secret);
  await p.getByRole("button", { name: "Opponent slot 1 Raze" }).waitFor();
  await click("Restore auto");
  await saved(p);
  await p.evaluate(() => { window.blockPractice = true; });
  await click("Read local scrims");
  await p.getByText("Storage unavailable", { exact: true }).waitFor();
  await p.evaluate(() => { window.blockPractice = false; });
  await click("Read local scrims");
  assert.match(await main(), /33% · 3 scrims/);
  await p.getByRole("link", { name: "Brief", exact: true }).click();
  assert.match(await main(), /Private test call/);
  await p.goBack();
  await p.getByText("Scrims not loaded", { exact: true }).waitFor();
  await p.reload();
  await noPractice(p);

  // A reopened tab shares drafts. Independent browsers and view-only links do not.
  const repeat = await c.newPage();
  await repeat.bringToFront();
  await repeat.goto(prep);
  await noPractice(repeat);
  assert.equal(await attack(repeat).inputValue(), secret);
  await repeat.getByRole("button", { name: "Our slot 1 Jett" }).waitFor();
  await repeat.close();
  // Re-create a browser context from just the origin's synthetic localStorage in memory.
  // No cookies, exported profiles, session storage or cached application state.
  const state = await c.storageState();
  const reopened = await cleanContext({ cookies: [], origins: state.origins });
  const restored = await reopened.newPage();
  await restored.bringToFront();
  await restored.goto(prep);
  await noPractice(restored);
  assert.equal(await attack(restored).inputValue(), secret);
  await restored.getByRole("button", { name: "Our slot 1 Jett" }).waitFor();
  await reopened.close();
  const clean = await cleanContext();
  const viewer = await clean.newPage();
  await viewer.bringToFront();
  await viewer.goto(prep);
  await viewer.locator(".cc-turns").waitFor();
  assert.equal(await attack(viewer).count(), 0);
  assert.equal(await read(viewer), 0);
  assert.equal(new URL(viewer.url()).search, "?match=900001&coach=veto");
  await clean.close();
  await p.bringToFront();
  await p.goto(app + "?scrims=");
  const copy = p.getByRole("button", { name: "Copy view-only link", exact: true });
  await p.evaluate(() => {
    navigator.clipboard.writeText = async (str) => { window.copiedLink = str; };
  });
  await copy.click();
  await p.waitForFunction(() => window.copiedLink);
  const receiver = await p.evaluate(() => window.copiedLink);
  assert.ok(receiver.startsWith(app + "#s="));
  await p.goto(receiver);
  await p.locator(".bar__view").waitFor();
  assert.doesNotMatch(await main(), /Private test call|Plan A|Read local scrims/);
  assert.equal(await read(p), 0);

  // Current evidence wins over a previously computed automatic five.
  for (const kind of ["tie", "empty", "unknown", "changed"]) {
    const data = structuredClone(good);
    if (mode === "public") {
      const cell = data.them.maps.haven;
      if (kind === "tie") cell.composition = "tie";
      if (kind === "empty") data.them.maps.haven = { games: 0, rate: null };
      if (kind === "unknown") delete cell.composition;
      if (kind === "changed") cell.composition = ["neon", "sage", "sova", "viper", "omen"];
    } else {
      const games = data.them.games.filter((g) => g.map === "haven");
      if (kind === "tie") games.forEach((g, i) => { g.five[0].agent = i < 3 ? "omen" : "fade"; });
      if (kind === "empty") data.them.games = data.them.games.filter((g) => g.map !== "haven");
      if (kind === "unknown") games[0].five[0].agent = "jett";
      if (kind === "changed") games.forEach((g) => { g.five[1].agent = "neon"; });
    }
    await p.route(url, (r) => r.fulfill({ json: data }));
    await p.goto(prep);
    await noPractice(p);
    const label = { tie: "Tie · Manual", empty: "No history · Manual", unknown: "Unknown · Manual", changed: "Most used" }[kind];
    await p.getByText(label, { exact: true }).waitFor();
    assert.equal(await attack(p).inputValue(), secret);
    if (kind === "changed") {
      await p.getByRole("button", { name: "Opponent slot 1 Neon" }).waitFor();
    } else {
      assert.equal(await p.getByRole("button", { name: /Opponent slot .* empty/ }).count(), 5);
      if (kind === "tie") {
        await shot("tie");
        await click("Opponent slot 1 empty");
        await click("Raze");
        await p.getByRole("link", { name: "Brief", exact: true }).click();
        assert.match(await main(), /Coach draft[\s\S]*Raze \(1\/5\)/);
        await p.getByRole("link", { name: "Back to set prep" }).click();
        await p.locator(".cc-pair section").first().getByRole("button", { name: "Clear five" }).click();
        await saved(p);
        await p.getByText(label, { exact: true }).waitFor();
      }
    }
    if (kind !== "empty") assert.match(await main(), /67% · 6 games/);
    await p.unroute(url);
  }

  // Legacy team links and direct links share the same fixture guard before any subview.
  const prepUrl = "**/900001/match_prep.json";
  const fixture = responses["900001/match_prep.json"];
  const team = fixture.teams.them.team_id;
  for (const field of ["us", "them", "cutoff"]) {
    const bad = structuredClone(fixture);
    if (field === "cutoff") bad.as_of.cutoff_utc = new Date(Date.parse(fixture.as_of.cutoff_utc) + 1).toISOString();
    else bad.teams[field].team_id = "999999";
    await p.route(prepUrl, (r) => r.fulfill({ json: bad }));
    const pages = field === "cutoff" ? ["?match=900001&coach=brief", "?match=900001&show=why", "?match=900001&open=bind",
      "?match=900001&map=bind", "?match=900001&view=sheet", "?team=" + team] : ["?match=900001&coach=prep"];
    for (const path of pages) {
      await p.goto(app + path);
      await p.getByText("This report does not match the selected fixture.").waitFor();
      assert.equal(await p.locator(".cc,.why,.vpanel,.rates,.five,.paper").count(), 0);
      assert.equal(await read(p), 0);
    }
    if (field === "cutoff") {
      await shot("mismatch");
      await p.locator(".bar__home").click();
      await p.locator('a[href="?match=900002"]').click();
      await p.locator(".cc-deck").waitFor();
      assert.equal(await read(p), 0);
      await p.locator(".bar__scrims").click();
      await p.locator(".screen--scrims").waitFor();
      await p.goto(scout);
      await p.locator(".state[role=alert]").waitFor();
    }
    await p.unroute(prepUrl);
    await click("Try again");
    await p.locator(".cc").waitFor();
  }
  const offset = structuredClone(fixture);
  offset.as_of.cutoff_utc = new Date(Date.parse(fixture.as_of.cutoff_utc)).toISOString().replace("Z", "+00:00");
  await p.route(prepUrl, (r) => r.fulfill({ json: offset }));
  await p.goto(prep);
  await noPractice(p);
  assert.equal(await attack(p).inputValue(), secret);
  await p.unroute(prepUrl);

  const empty = structuredClone(good);
  if (mode === "public") empty.them.maps = {};
  else empty.them.games = [];
  await p.route(url, (route) => route.fulfill({ json: empty }));
  await p.goto(scout);
  await p.locator(".vfor").waitFor();
  assert.equal(await p.locator(".why,.cc-advice").count(), 0);
  await p.unroute(url);
  await p.goto(scout);
  await p.locator(".cc-advice").waitFor();
  assert.equal(await p.locator('.cc-rate[data-team="us"] strong').filter({ hasText: /^0%$/ }).count(), 1);

  // Exercise blocked and quota-limited storage without touching scrim keys.
  for (const problem of ["blocked", "quota"]) {
    const other = await cleanContext();
    const tab = await other.newPage();
    await tab.bringToFront();
    await tab.addInitScript((failure) => {
      const method = failure === "blocked" ? "getItem" : "setItem";
      const native = Storage.prototype[method];
      Storage.prototype[method] = function (key, ...args) {
        if (key.startsWith("coach-plan:")) throw new DOMException(failure, "QuotaExceededError");
        return native.call(this, key, ...args);
      };
    }, problem);
    await tab.goto(scout + "&coach=veto");
    await tab.getByRole("button", { name: "Select Bind" }).click();
    await tab.getByRole("button", { name: "Ban Bind →" }).click();
    await tab.getByText("Not saved · In memory only").waitFor();
    await tab.getByRole("link", { name: "Opponents", exact: true }).click();
    await tab.goBack();
    await tab.locator(".cc-turns li").first().getByText("Bind").waitFor();
    assert.equal(await read(tab), 0);
    await other.close();
  }

  // Remote reset must win even when the receiving tab misses all storage events.
  await p.bringToFront();
  await p.addInitScript(() => window.addEventListener("storage", (e) => e.stopImmediatePropagation(), true));
  await p.goto(prep);
  await noPractice(p);
  const other = await c.newPage();
  await other.bringToFront();
  await other.goto(scout + "&coach=veto");
  const reset = async () => {
    other.once("dialog", (d) => d.accept());
    await other.getByRole("button", { name: "Reset plan" }).click();
  };
  await reset();
  await saved(other);
  await other.getByRole("button", { name: "Plan B", exact: true }).click();
  await reset();
  await other.getByText("Autosave · This browser").waitFor();
  await other.close();
  await p.bringToFront();
  // The stale handler itself is exercised in coachDraft.test.ts even if the browser refreshed the page on focus.
  if (await attack(p).count()) await attack(p).fill("Stale write");
  await p.locator(".cc-turns li").first().getByText(/Choosing/).waitFor();
  assert.equal((await draft()).length, 0);
  await p.reload();
  await p.locator(".cc-turns li").first().getByText(/Choosing/).waitFor();
  assert.equal(await attack(p).count(), 0);
  assert.equal(await read(p), 0);
  assert.deepEqual(issues, []);
}
