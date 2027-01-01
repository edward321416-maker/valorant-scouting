// node web/tests/browser/run-coach.mjs <public build with --base /scout/> <capture folder> [suite]
// Resolve playwright-core from the caller, or set PLAYWRIGHT_MODULE to its absolute index.mjs.
// CHROME_PATH and ART_CACHE are optional. Never serve a real data directory.
import assert from "node:assert/strict";
import fs from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { checkBar } from "./bar.check.mjs";
import { syntheticSummary } from "../summary-fixture.ts";
import { madeUp } from "./made-up.mjs";
import { coachScene, calls } from "./coach-scene.mjs";
import { checkPrep } from "./coach-prep.check.mjs";
import { checkSheet } from "./sheet.check.mjs";
import { checkAgentsPage, checkCrowded, checkWrapped, checkOlderSummary, checkUnavailable, checkVetoAgents } from "./veto-agents.check.mjs";

const [, , build, output, suite] = process.argv;
const suites = ["sheet", "bar", "joint", "toolbar", "white", "black", "history", "edge", "agents", "scrim-extras", "scrim-share"];
if (suite && !suites.includes(suite)) throw Error("Unknown suite: " + suite);
if (!build || !output) throw Error("Supply a public build folder and a capture folder");
fs.mkdirSync(output, { recursive: true });
const { PLAYWRIGHT_MODULE, CHROME_PATH, ART_CACHE, NO_ART } = process.env; // NO_ART=1: every picture request is refused
const { chromium } = await import(PLAYWRIGHT_MODULE ? pathToFileURL(resolve(PLAYWRIGHT_MODULE)) : "playwright-core");
const browser = await chromium.launch({ executablePath: CHROME_PATH, args: ["--disable-gpu", "--disable-background-networking", "--disable-sync"] });
const origin = "https://prep.test";
const url = origin + "/scout/?match=900001";
const problems = [], hosts = new Set();

async function context({ blocked = false, missing = false, roundProbe = false, noAgents = false, stress = false, fifteen = false, partial = false, team, pool, outcome, noVetoes = false, habits = false } = {}) {
  // habits: the made-up match with its habit data (match_path.json), for the sheet for the players and the old step line.
  const made = habits ? madeUp()[0] : null;
  const { entry, prep, summary } = made ? { entry: made.entry, prep: made.files["match_prep.json"],
    summary: syntheticSummary({ maps: made.files["match_prep.json"].maps.map(({ map }) => ({ map })) }) } : coachScene();
  if (pool === "unknown") prep.pool = { status: "unknown", stage: "Stage 2", maps: [] };
  if (pool === "nine") prep.pool.maps = [...prep.pool.maps, "abyss", "pearl"]; // known, but not a pool that can be planned
  if (pool === "announced" || pool === "partial") {
    prep.pool.source_series_id = null;
    prep.pool.announced = { url: "https://example.test/primer", published: "2031-01-02" };
    for (const row of prep.maps) {
      const observed = pool === "partial" && row.map === "bind" ? 1 : 0;
      row.veto_this_stage.them = { vetoes_seen: observed, banned: observed, picked: 0 };
    }
  }
  if (noVetoes) for (const row of prep.maps) row.veto_this_stage.them = { vetoes_seen: 0, banned: 0, picked: 0 };
  const result = outcome && madeUp()[0].files["match_outcome.json"];
  if (team) entry.them.name = prep.teams.them.name = team;
  if (missing) {
    delete summary.them.maps.bind.rounds;
    // A real tie: two games, two different fives that share four agents (six agents in all).
    Object.assign(summary.them.maps.bind, { games: 2, rate: 50, composition: "tie",
      agents: { brimstone: { played: 2, won: 1 }, cypher: { played: 2, won: 1 }, jett: { played: 1, won: 1 }, raze: { played: 2, won: 1 }, skye: { played: 1, won: 0 }, viper: { played: 2, won: 1 } } });
  }
  if (stress) { // ten agents with the ten longest names on a long team name
    summary.them.maps.lotus.composition = "tie";
    summary.them.maps.lotus.agents = Object.fromEntries(["breach", "brimstone", "chamber", "cypher", "deadlock", "harbor", "killjoy", "phoenix", "reyna", "waylay"].map(a => [a, { played: 3, won: 2 }]));
  }
  if (fifteen) { // fifteen agents in six games (a tie of three different fives)
    summary.them.maps.lotus.composition = "tie";
    summary.them.maps.lotus.agents = Object.fromEntries(["breach", "brimstone", "chamber", "cypher", "deadlock", "fade", "harbor", "jett", "killjoy", "omen", "phoenix", "reyna", "sova", "viper", "waylay"].map((a, i) => [a, { played: 2, won: i % 3 === 0 ? 2 : 1 }])); // 5 agents won both games, 10 won one: 20 wins in all
  }
  if (partial) for (const map of ["sunset", "haven"]) delete summary.them.maps[map].agents; // games, but no agents for these maps
  if (noAgents) for (const cell of Object.values(summary.them.maps)) delete cell.agents;
  if (roundProbe) for (const map of ["bind", "lotus", "corrode"]) {
    delete summary.them.maps[map].agents; // the probe changes the games, and the counts would no longer add up
    Object.assign(summary.them.maps[map], { games: 2, rate: 50, rounds: {
      attack: { won: 8, played: 20 }, defense: { won: 14, played: 24 },
    } });
    Object.assign(summary.us.maps[map], { games: 3, rate: 67, rounds: {
      attack: { won: 24, played: 34 }, defense: { won: 13, played: 33 },
    } });
  }
  const c = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: "block" });
  c.setDefaultTimeout(8000);
  c.on("page", p => p.on("pageerror", e => problems.push(e.message)));
  if (blocked) await c.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw Error("blocked"); } });
  });
  await c.route("**/*", async route => {
    const u = new URL(route.request().url());
    hosts.add(u.hostname);
    if (u.protocol === "https:" && ["valorant-api.com", "media.valorant-api.com"].includes(u.hostname)) {
      if (NO_ART) return route.abort();
      if (!ART_CACHE) return route.continue();
      const file = join(ART_CACHE, encodeURIComponent(u.href));
      if (!fs.existsSync(file)) {
        problems.push("Missing art " + u.pathname);
        return route.abort();
      }
      return route.fulfill({ body: fs.readFileSync(file), contentType: u.pathname.endsWith(".png") ? "image/png" : "application/json",
        headers: { "access-control-allow-origin": "*" } });
    }
    if (u.origin !== origin || !u.pathname.startsWith("/scout/")) {
      problems.push(u.origin);
      return route.abort();
    }
    const file = u.pathname.slice(7) || "index.html";
    if (file === "prep-data/matches.json") return route.fulfill({ json: [entry] });
    if (result && file.endsWith("/match_outcome.json")) return route.fulfill({ json: result });
    const extra = made?.files[file.replace(`prep-data/${entry.series}/`, "")];
    if (extra && !file.endsWith("/match_prep.json")) return route.fulfill({ json: extra });
    if (file.endsWith("/match_prep.json")) return route.fulfill({ json: prep });
    if (file.endsWith("/match_record_summary.json")) return route.fulfill({ json: summary });
    if (!/^(?:index\.html|path\.html|assets\/[\w.-]+)$/.test(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ path: join(build, file) });
  });
  return c;
}

async function switchLook(page, desired) {
  const toggle = page.getByRole("button", { name: "Black mode" });
  await toggle.waitFor();
  const check = async () => {
    const state = await toggle.evaluate(b => ({
      look: document.documentElement.dataset.look, selected: b.getAttribute("aria-pressed"),
      lit: [...b.querySelectorAll("svg")].filter(s => getComputedStyle(s).fill !== "none" && getComputedStyle(s).opacity === "1")
        .map(s => s.classList.contains("look__moon") ? "black" : "white"),
    }));
    assert.deepEqual(state.lit, [state.look]);
    assert.equal(state.selected, String(state.look === "black"));
    return state.look;
  };
  const initial = await check();
  await toggle.click();
  assert.notEqual(await check(), initial);
  if (desired === initial) await toggle.click();
  assert.equal(await check(), desired);
}

// `hold` puts back what moving the mouse and switching the look take away, a card that is pointed at.
async function capture(p, name, look, hold) {
  await switchLook(p, look);
  if (!NO_ART) await p.waitForFunction(() => !document.querySelector(".cc-art svg, .scrim-face > span")
    && [...document.images].every(i => i.naturalWidth > 0));
  await p.evaluate(async (art) => { await document.fonts.ready; if (art) await Promise.all([...document.images].map(i => i.decode())); }, !NO_ART);
  for (const [width, height] of [[1366, 768], [1440, 900]]) {
    await p.setViewportSize({ width, height });
    await p.mouse.move(2, 2);
    if (hold) await hold();
    const stats = await p.evaluate(async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const errors = new Set(), ratios = { text: 99, border: 99 };
      function lum(c) {
        const [r, g, b] = c.match(/[\d.]+/g).map(x => Number(x) / 255)
          .map(a => a <= .04045 ? a / 12.92 : ((a + .055) / 1.055) ** 2.4);
        return r * .2126 + g * .7152 + b * .0722;
      }
      function background(el) {
        const color = getComputedStyle(el).backgroundColor;
        return el.parentElement && color.endsWith(", 0)") ? background(el.parentElement) : color;
      }
      function check(type, color, bg, el) {
        const a = lum(color), b = lum(bg);
        const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        ratios[type] = Math.min(ratios[type], ratio);
        if (ratio < (type === "text" ? 4.5 : 3)) errors.add(type + " " + el.className + " " + color + " / " + bg);
      }
      for (const el of document.querySelectorAll("body *")) {
        if (!el.offsetWidth || el.classList.contains("sr")) continue;
        const style = getComputedStyle(el), bounds = el.getBoundingClientRect();
        // Full character art is deliberately zoomed to show the upper body.
        // Measure the portrait frame and ensure its image covers it in both axes.
        if (el.matches(".scrim-slot__pic img")) {
          const frame = el.parentElement.getBoundingClientRect();
          if (bounds.left > frame.left || bounds.top > frame.top || bounds.right < frame.right || bounds.bottom < frame.bottom) {
            errors.add("portrait does not cover its frame");
          }
          continue;
        }
        const portrait = el.matches(".scrim-slot__pic");
        // Text may extend outside a tight line box without being clipped.
        if (!portrait && style.overflowX !== "visible" && el.clientWidth && el.scrollWidth > el.clientWidth + 2 ||
            bounds.right > innerWidth + 1 || bounds.left < 0 ||
            !portrait && style.overflowY !== "visible" && el.clientHeight && el.scrollHeight > el.clientHeight + 2 && !el.matches("input,select")) {
          errors.add("clip " + el.tagName + "." + el.className + " " + el.scrollWidth + "/" + el.clientWidth +
            " " + el.scrollHeight + "/" + el.clientHeight);
        }
        const bg = background(el), outside = background(el.parentElement);
        if (el.matches(".win-track > span,.cc-turns li[aria-current],.cc-action:not(:disabled),.cc-example")) {
          check("border", bg, outside, el);
        }
        if ([...el.childNodes].some(t => t.nodeType === 3 && t.textContent.trim()) || el.matches("input,select,textarea")) {
          check("text", style.color, bg, el);
        }
        for (const side of ["Top", "Bottom", "Left", "Right"]) {
          const color = style["border" + side + "Color"];
          if (!parseFloat(style["border" + side + "Width"]) || color.endsWith(", 0)")) continue;
          // The hairlines between the rows of the answer sheet and above a card's Stats are decoration.
          if ((side === "Top" || side === "Bottom") && el.matches(".vsheet li, .vmap__stats")) continue;
          // A solid inset keyline touches the border instead of the card fill.
          const inset = style.boxShadow.includes("inset") && style.boxShadow.match(/^rgb\([^)]+\) 0px 0px 0px [1-9]/);
          const inside = inset ? style.boxShadow.split(")")[0] + ")" : bg;
          for (const adjacent of new Set([inside, outside])) if (color !== adjacent) check("border", color, adjacent, el);
        }
      }
      const images = [...document.images];
      return {
        width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
        ratios, errors: [...errors], images: images.length, bad: images.filter(i => !i.src.includes("media.valorant-api.com")).length,
      };
    });
    console.log(name, look, JSON.stringify(stats));
    assert.equal(stats.bad, 0);
    assert.equal(stats.width, width);
    assert.equal(stats.height, height);
    if (stats.errors.length) problems.push({ name, look, width, errors: stats.errors });
    if (width === 1366 && !name.startsWith("probe")) {
      await p.screenshot({ path: join(output, name + (look === "black" ? "-black" : "") + ".png"), animations: "disabled" });
    }
  }
  await p.setViewportSize({ width: 1366, height: 768 });
}

async function scrimCheck(name) {
  const c = await context();
  try {
    globalThis.PATH_BASE = origin + "/scout";
    globalThis.PATH_CAPTURE = async (page, scene) => {
      if (!/^(1[0-3]-|reader-map)/.test(scene)) return;
      await capture(page, scene, "white");
      await capture(page, scene, "black");
      await switchLook(page, "white");
    };
    const file = new URL(name + ".check.js", import.meta.url);
    const run = vm.runInThisContext(fs.readFileSync(file, "utf8"), { filename: file.pathname });
    assert.equal(await run(await c.newPage()), "passed");
    console.log(name, "passed");
  } finally { await c.close(); }
}

try {
  if (!suite || suite === "sheet") await checkSheet({ context, url, capture });
  if (!suite || suite === "bar") await checkBar({ context, url, capture });
  if (!suite || ["joint", "toolbar", "white", "black", "history", "edge"].includes(suite)) {
    await checkPrep({ context, url, capture, calls, mode: suite });
  }
  if (!suite || suite === "agents") {
    for (const look of ["white", "black"]) {
      await checkVetoAgents({ context, url, capture }, look);
      await checkAgentsPage({ context, url, capture }, look);
    }
    await checkOlderSummary({ context, url });
    await checkCrowded({ context, url });
    await checkWrapped({ context, url });
    await checkUnavailable({ context, url });
  }
  for (const name of ["scrim-extras", "scrim-share"]) if (!suite || suite === name) await scrimCheck(name);
  console.log("hosts", [...hosts]);
  assert.deepEqual(problems, []);
  console.log("Passed suites:", suite || suites.join(", "));
} finally { await browser.close(); }
