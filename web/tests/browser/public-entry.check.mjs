// Browser acceptance on a synthetic built site. No dev server, network, personal profiles or real inputs.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { encodeLink, makePayload } from "../../src/prep/link.ts";
import { draftFor } from "../../src/prep/noteSync.ts";
import { storeKey } from "../../src/prep/store.ts";
import { encodeScrimLink } from "../../src/path/scrims/link.ts";
import { fixtureKey } from "../../src/path/coachDraft.ts";
import { startBook } from "../../src/path/coachPlan.ts";
import { sheetFromPlan } from "../../src/path/coachSheet.ts";
import { sheetKey, writeSheets } from "../../src/path/coachSheetDraft.ts";
import { syntheticRecord } from "../record-fixture.ts";
import { captureRun } from "./capture.mjs";

const origin = "https://release.test";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const link = (p, name) => p.getByRole("link", { name, exact: true });
const button = (p, name) => p.getByRole("button", { name, exact: true });
const status = (p, before) => p.locator(before ? '.cc-top [role="status"]' : '.vtool [role="status"]');
const contrast = (locator) => locator.evaluate((el) => {
  const color = (s) => (s.match(/\d+/g) ?? []).map(Number);
  const luminance = (s) => color(s).slice(0, 3).map((n) => n / 255).reduce((total, n, i) =>
    total + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4), 0);
  let node = el, bg;
  while (node) {
    const style = getComputedStyle(node);
    if (style.backgroundImage !== "none" || style.opacity !== "1") throw Error("Non-solid background");
    bg = style.backgroundColor;
    if (bg.startsWith("rgb(")) break;
    if (color(bg)[3] !== 0) throw Error("Translucent background");
    node = node.parentElement;
  }
  if (!node) throw Error("No painted background");
  const fg = getComputedStyle(el).color;
  const a = luminance(fg), b = luminance(bg);
  return { fg, bg, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
});

export async function checkEntry({ browser, site, bundle = site, scratch, mode, base = "/", width, height, look }) {
  const first = read(join(site, "prep-data/matches.json"))[0];
  assert.equal(first.series, "900001");
  assert.equal(read(join(site, "data/index.json")).is_example, true);
  const before = mode === "before", local = mode === "local";
  const root = origin + base;
  const chooser = before || local ? "path.html" : "";
  const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: "block" });
  const shot = captureRun(scratch);
  const result = { mode, width, height, look, base, shots: [], colors: [], checks: 0 };
  const errors = [], requests = [];
  const player = await encodeLink(makePayload("Player Q", "Red Foxes", "Round Q", "2031-08-01", []));
  const scrim = await encodeScrimLink({ scrims: [], wanted: { bind: ["omen", "jett", "sage", "viper", "sova"] } }, "2031-08-01");
  c.on("page", (page) => page.on("pageerror", (e) => errors.push(e.name)));
  c.on("request", (r) => {
    if ([player, scrim].some((s) => [r.url(), r.postData(), ...Object.values(r.headers())].some((v) => v?.includes(s.slice(5))))) errors.push("share data in request");
  });
  await c.addInitScript((theme) => {
    if (location.protocol === "https:") localStorage.setItem("opponent-scout:look", theme);
  }, look);
  await c.route("**/*", async (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== origin) return r.abort();
    if (!url.pathname.startsWith(base)) { errors.push("outside base"); return r.abort(); }
    const name = url.pathname.slice(base.length) || "index.html";
    if (!/^[a-zA-Z0-9_./-]+$/.test(name) || name.includes("..")) return r.abort();
    if (!local && name.endsWith("/match_record.json")) errors.push("detail request");
    requests.push(name);
    if (/^prep-data\/art\/[a-z]+\.webp$/.test(name)) {
      return r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" fill="#88b6bc"/></svg>' });
    }
    if (local && name.endsWith("/match_record.json")) {
      return r.fulfill({ json: syntheticRecord(read(join(site, name.replace("match_record", "match_prep")))) });
    }
    const file = join(/^(prep-data|data)\//.test(name) ? site : bundle, name);
    if (!existsSync(file)) return r.fulfill({ status: 404, body: "" });
    return r.fulfill({ path: file });
  });
  try {
    const p = await c.newPage();
    p.setDefaultTimeout(4500);
    const goto = async (url, selector, destination = url.split(/[?#]/)[0]) => {
      await p.goto("about:blank");
      await p.goto(root + url, { waitUntil: "commit" });
      await p.locator(selector).first().waitFor();
      assert.equal(new URL(p.url()).pathname, base + destination);
      result.checks++;
    };
    const picture = async (name) => {
      await p.evaluate(() => document.fonts.ready);
      result.shots.push(await shot(p, name + ".png"));
      const fits = await p.evaluate(() => ({
        horizontal: document.documentElement.scrollWidth <= innerWidth + 1,
        vertical: document.documentElement.scrollHeight <= innerHeight + 1,
        cut: [...document.querySelectorAll('.cc-top > *, .vtool > *, .cc-pair p')].some((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1),
      }));
      assert.ok(fits.horizontal && !fits.cut, name + " clipped");
      if (["stale", "clear", "single", "cards"].includes(name)) assert.ok(fits.vertical, name + " too tall");
    };
    const measure = async (el) => {
      const sample = await contrast(el);
      assert.ok(sample.ratio >= 4.5);
      result.colors.push(sample);
    };
    await goto("", local || before ? ".tm-board" : ".screen--opponents");
    await picture("root");
    await goto("prep.html?example=1", ".appbar");
    const board = local || before ? "" : "teams.html";
    assert.equal(await link(p, "Teams").getAttribute("href"), base + board);
    assert.equal(await link(p, "Opponent Scout").getAttribute("href"), base + board);
    await measure(link(p, "Teams"));
    await picture("prep-link");
    await link(p, "Teams").click();
    await p.locator(".tm-board").waitFor();
    assert.equal(new URL(p.url()).pathname, base + board);
    await p.goBack();
    await p.locator(".appbar").waitFor();
    assert.equal(new URL(p.url()).pathname, base + "prep.html");
    if (!local && !before) {
      await goto("index.html", ".screen--opponents");
      await link(p, "All 160 teams").click();
      await p.locator(".screen--table").waitFor();
      assert.equal(new URL(p.url()).pathname, base + "index.html");
      await p.goBack();
      await p.locator(".screen--opponents").waitFor();
      await p.evaluate(() => { location.hash = "team=6101"; });
      await p.locator(".tm-hero__name").waitFor();
      assert.equal(new URL(p.url()).pathname, base + board);
      await p.goBack();
      await p.locator(".screen--opponents").waitFor();
      await goto("#league=Game+Changers+Brazil", ".tm-board", board);
      assert.equal(await p.locator('.tm-leagues [aria-current="page"]').innerText(), "GC Brazil 30");
      await goto("index.html#team=6101", ".tm-hero__name", board);
      assert.match(await p.locator("h1").innerText(), /Copper Jays/);
      await goto("#team=6101&map=haven", ".tabs", board);
      assert.match(await p.locator(".tabs .on").innerText(), /Haven/);
      await picture("legacy-map");
      assert.equal(await link(p, "Teams").getAttribute("href"), base + "teams.html");
      await link(p, "Teams").click();
      await p.locator(".tm-board").waitFor();
      assert.equal(new URL(p.url()).pathname, base + board);
      await goto("teams.html#team=6101", ".tm-hero__name");
      await goto("path.html?example=1", ".screen--opponents");
      await goto("prep.html?match=900001&map=bind", ".appbar");
      await goto("prep.html" + player, "body :text('Player Q')");
      for (const entry of ["?example=1", "?map=bind", "?side=defense", "?win=setup", "?match=900001&map=bind&side=defense", "?match=900001&map=bind&side=defense&win=setup"]) {
        const forwarded = p.waitForRequest(root + "prep.html" + entry);
        await goto(entry, ".appbar", "prep.html");
        await forwarded;
        if (entry.startsWith("?match")) {
          await p.getByRole("region", { name: "Bind minimap" }).waitFor();
          assert.equal(new URL(p.url()).searchParams.get("map"), "bind");
          // Prep itself selects the best side/time for a bare side (startOf). Timed links are explicit.
          if (entry.includes("win=")) assert.equal(new URL(p.url()).searchParams.get("side"), "defense");
        }
      }
      await goto("?match=900001&map=bind&win=setup#keep%20me", ".grid--map", "prep.html");
      await p.waitForFunction(() => location.search.includes("win=setup"));
      assert.equal(new URL(p.url()).hash, "#keep%20me");
      await goto("?match=900001&map=bind", ".screen--five");
      // Without an existing note or match_path the modern router settles the sheet to Scout.
      await goto("?match=900001&view=sheet", ".screen--veto");
      const sample = read(join(site, "prep-data/900001/reminder_candidates.json")).candidates[0];
      const note = draftFor(sample, first.them.id, { text: "Synthetic line", forPlayer: "OXY", drill: null });
      await p.evaluate(([key, n]) => localStorage.setItem(key, JSON.stringify({ version: 1, copied: {}, notes: [n] })),
        [storeKey(first.series, first.them.id), note]);
      await goto("?match=900001&view=sheet", ".screen--sheet");
      result.sheet = await p.locator("main").getAttribute("class");
      await goto("?teams=", ".screen--table");
      await goto("?scrims=map&map=bind", ".screen--scrims");
      await p.evaluate((hash) => { location.hash = hash; }, player);
      await p.locator(".screen--player").waitFor();
      await p.evaluate((hash) => { location.hash = hash; }, scrim);
      await p.locator(".screen--scrims").waitFor();
      await p.locator(".bar__view").waitFor();
      assert.equal(new URL(p.url()).hash, scrim);
      for (const page of ["", "index.html?example=1", "path.html"]) {
        for (const hash of [player, scrim]) {
          requests.length = 0;
          await goto(page + hash, hash === player ? ".screen--player" : ".screen--scrims");
          if (hash === scrim) await p.locator(".bar__view").waitFor();
          assert.equal(new URL(p.url()).hash, hash);
          // A shared scrim link draws the picture of its map and nothing else of the match data; a player link takes nothing.
          assert.deepEqual(requests.filter((n) => n.startsWith("prep-data/") && !(hash === scrim && n === "prep-data/art/bind.webp")), []);
        }
      }
    }
    const match = chooser + "?match=900001";
    await goto(match + "&open=bind", ".vpanel__title");
    assert.equal(await p.locator("a.vcard").count(), 7);
    result.hidden = await p.locator("a.vcard img").evaluateAll((imgs) => imgs.filter((i) => !i.complete || i.naturalWidth < 2).length);
    await link(p, "Bind close stats").click();
    await p.locator("#vpanel").waitFor({ state: "detached" });
    const pictures = p.locator("a.vcard img:visible");
    assert.equal(await pictures.count(), 7);
    await pictures.evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())));
    assert.equal(await pictures.evaluateAll((imgs) => imgs.filter((i) => !i.complete || i.naturalWidth < 2).length), 0);
    await picture("cards");
    await pictures.first().evaluate((img) => { img.src = "data:image/png;base64,bad"; });
    await p.waitForFunction(() => document.querySelectorAll("a.vcard img").length < 7);
    assert.notEqual(await pictures.count(), 7);
    const fixture = { series: first.series, cutoff: Date.parse(first.cutoff_utc), us: first.us.id, them: first.them.id, pool: first.maps };
    const key = fixtureKey(fixture);
    const book = startBook();
    book.A.moves = [{ map: "ascent" }, { map: "haven" }, { map: "bind" }, { side: "Defense" }, { map: "icebox" }, { side: "Attack" }, { map: "lotus" }, { map: "pearl" }, { side: "Attack" }];
    await p.evaluate(([k, b]) => localStorage.setItem(k, JSON.stringify({ version: 1, fixture: k, book: b })), [key, book]);
    await goto(match + "&coach=prep", ".cc-pair");
    const rate = p.getByText(/^Official map wins · 100% · 1 games?$/);
    await rate.waitFor();
    assert.equal(await rate.innerText(), "Official map wins · 100% · 1 " + (before ? "games" : "game"));
    await measure(rate);
    await picture("single");
    const veto = match + "&coach=veto";
    await p.addInitScript(() => window.addEventListener("storage", (e) => e.stopImmediatePropagation(), true));
    if (before) {
      await goto(veto, ".cc-turns");
      const other = await c.newPage();
      await other.bringToFront();
      await other.goto(root + veto);
      await button(other, "Undo").click();
      await other.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).book.A.moves.length === 8, key);
      await status(other, true).filter({ hasText: "Saved · This browser" }).waitFor();
      await p.bringToFront();
      await p.getByRole("heading", { name: "Veto complete" }).waitFor();
      await button(p, "Undo").press("Enter");
      await p.waitForFunction(() => document.querySelector(".cc-turns") && document.activeElement?.tagName === "H1");
      await status(p, true).filter({ hasText: "Saved · This browser" }).waitFor();
      await measure(status(p, true));
      await picture("stale");
      await other.bringToFront();
      other.once("dialog", (dialog) => dialog.accept());
      await button(other, "Reset plan").click();
      await status(other, true).filter({ hasText: "Autosave · This browser" }).waitFor();
      await p.bringToFront();
      await button(p, "Undo").press("Enter");
      await status(p, true).filter({ hasText: "Autosave · This browser" }).waitFor();
      assert.equal(await p.evaluate((k) => localStorage.getItem(k), key), null);
      await measure(status(p, true));
      await picture("clear");
      await button(p, "Select Bind").press("Enter");
      await button(p, "Ban Bind →").press("Enter");
      await status(p, true).filter({ hasText: "Saved · This browser" }).waitFor();
      await p.waitForFunction(() => document.activeElement?.tagName === "H1");
    } else {
      // Seed the new sheet key (without the legacy entry) so Reset removes it cleanly for the cleared-tab check.
      const skey = sheetKey(fixture);
      const sheets = { active: "A", A: sheetFromPlan(book.A, first.maps), B: sheetFromPlan(book.B, first.maps) };
      await p.evaluate(([oldK, newK, raw]) => {
        localStorage.removeItem(oldK);
        localStorage.setItem(newK, raw);
      }, [key, skey, writeSheets(sheets, fixture)]);
      await goto(veto, ".vsheet");
      const other = await c.newPage();
      await other.bringToFront();
      await other.goto(root + veto);
      await other.locator(".vif button.vln").filter({ hasText: "Set 3" }).click();
      await other.locator(".vif .vopen").getByRole("button", { name: "Defense", exact: true }).click();
      await status(other, false).filter({ hasText: "Saved · This browser" }).waitFor();
      await p.bringToFront();
      await p.locator(".vif button.vln").filter({ hasText: "Set 3" }).click();
      await p.locator(".vif .vopen").getByRole("button", { name: "Defense", exact: true }).press("Enter");
      await status(p, false).filter({ hasText: "Another tab changed the draft · Edit not saved" }).waitFor();
      assert.ok(await p.locator(".vtitle h1").evaluate(el => el === document.activeElement), "focus after changed draft");
      await measure(status(p, false));
      await picture("stale");
      await other.bringToFront();
      other.once("dialog", (dialog) => dialog.accept());
      await button(other, "Reset plan").click();
      await status(other, false).filter({ hasText: "Autosave · This browser" }).waitFor();
      await p.bringToFront();
      await p.locator(".vif button.vln").filter({ hasText: "Set 1" }).click();
      await p.locator(".vif .vopen").getByRole("button", { name: "Defense", exact: true }).press("Enter");
      await status(p, false).filter({ hasText: "Another tab cleared the draft · Edit not saved" }).waitFor();
      assert.ok(await p.locator(".vtitle h1").evaluate(el => el === document.activeElement), "focus after cleared draft");
      assert.equal(await p.evaluate((k) => localStorage.getItem(k), skey), null);
      await measure(status(p, false));
      await picture("clear");
      await button(p, "Choose Bind").press("Enter");
      await status(p, false).filter({ hasText: "Saved · This browser" }).waitFor();
      await p.waitForFunction(() => document.activeElement?.tagName === "H1");
    }
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await c.close();
  }
}
