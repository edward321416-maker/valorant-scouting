// Map veto as an answer sheet, with real clicks against a synthetic public build (coachScene(): Cloud9 against Emberline).
// This part covers Bo3 with us as Team A in detail; the other orders only have to work and keep what is saved.
import assert from "node:assert/strict";

const quiet = p => p.waitForFunction(() => !document.body.innerText.includes("Saving…"), null, { polling: 50 });
const button = (p, name) => p.getByRole("button", { name, exact: true });
const link = (p, name) => p.getByRole("link", { name, exact: true });
const card = (p, map) => button(p, "Choose " + map);
const title = p => p.locator(".vtitle h1");
const column = (p, i) => p.locator(".vsheet .vcol").nth(i);
const row = (p, i, map) => column(p, i).locator("button.vrow").filter({ has: p.locator(".vrow__map b").getByText(map, { exact: true }) });
const right = p => p.locator(".vsheet .vif");
const status = p => p.locator(".vtool [role=status]");
const firstBan = p => p.locator(".vfirst__pick");

async function says(locator, expected, message) {
  await locator.page().waitForFunction(([el, want]) => el.innerText.replace(/\s+/g, " ").trim() === want,
    [await locator.elementHandle(), expected], { timeout: 4000 }).catch(() => {});
  assert.equal((await locator.innerText()).replace(/\s+/g, " ").trim(), expected, message);
}
/** "Icebox 5 of 8 Bind" for every row of a column: map, count and our answer. */
const rows = (p, i) => column(p, i).locator("button.vrow").evaluateAll(list =>
  list.map(el => [...el.children].map(c => c.textContent.trim()).join(" | ")));
const setLines = p => right(p).locator("ol > li").evaluateAll(list => list.map(el => el.innerText.replace(/\s+/g, " ").trim()));
const focused = (p, selector) => p.waitForFunction(s => document.activeElement?.matches(s), selector, { timeout: 4000 });
const onTitle = p => focused(p, ".vtitle h1");
const barReason = async p => (await p.locator(".prep-steps small").count())
  ? (await p.locator(".prep-steps small").innerText()).replace(/\s+/g, " ") : null;

const stored = async (p, prefix = "coach-sheets:v1:") => {
  await quiet(p);
  return p.evaluate(start => {
    const key = Object.keys(localStorage).find(k => k.startsWith(start));
    return key ? localStorage.getItem(key) : null;
  }, prefix);
};
const book = async p => { const raw = await stored(p); return raw && JSON.parse(raw).book; };

async function open(p, url) {
  await p.goto(url + "&coach=veto");
  await p.locator(".vsheet").waitFor();
  await p.getByText("Official map wins", { exact: false }).waitFor();
}
/** Answers a dialog and returns its words. */
async function dialog(p, act, accept = true) {
  let message = "";
  p.once("dialog", d => { message = d.message(); return accept ? d.accept() : d.dismiss(); });
  await act();
  return message;
}

/** The text boxes of neighbours do not overlap (the hidden spoken text aside). */
async function apart(p, name) {
  const hits = await p.evaluate(() => {
    const boxes = [];
    const walker = document.createTreeWalker(document.querySelector(".cc"), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!node.textContent.trim() || el.closest(".sr, option") || !el.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width > 1) boxes.push({ text: node.textContent.trim(), node, r });
    }
    const out = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.node === b.node) continue;
      const wide = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const high = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      // Two lines set close share a little of their font boxes (the agents row, as before); letters do not meet there.
      if (wide > 1 && high > Math.min(a.r.height, b.r.height) / 4) out.push(a.text + " × " + b.text);
    }
    return out;
  });
  assert.deepEqual(hits, [], name + ": text boxes overlap");
}

// Inspect the painted edges, including shadows that are not CSS borders. Runs inside the page.
function contrast(el, state) {
  const lum = c => {
    const [r, g, b] = c.match(/[\d.]+/g).map(x => Number(x) / 255)
      .map(a => a <= .04045 ? a / 12.92 : ((a + .055) / 1.055) ** 2.4);
    return r * .2126 + g * .7152 + b * .0722;
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
  const background = node => {
    const color = getComputedStyle(node).backgroundColor;
    return node.parentElement && color.endsWith(", 0)") ? background(node.parentElement) : color;
  };
  const out = [];
  function edge(label, color, node) {
    if (!color) return out.push(state + " missing " + label);
    for (const against of new Set([background(node), background(node.parentElement)])) {
      const value = ratio(color, against);
      if (value < 3) out.push(`${state} ${label} ${value.toFixed(2)} against ${against}`);
    }
  }
  const nodes = [el, ...el.querySelectorAll("*")];
  if (el.matches(".vmap__face, .vmap__stats")) nodes.push(el.parentElement);
  for (const node of nodes) {
    const style = getComputedStyle(node);
    if ([...node.childNodes].some(t => t.nodeType === 3 && t.textContent.trim())) {
      const value = ratio(style.color, background(node));
      if (value < 4.5) out.push(`${state} text ${node.textContent.trim()} ${value.toFixed(2)}`);
    }
    if (node.matches(".vrow[aria-current], .vrow__answer[data-asked], .vcards > li[data-current], .vfirst__pick[aria-current]")) {
      edge(node.className + " shadow", style.boxShadow.match(/rgba?\([^)]+\)/)?.[0], node);
    }
    if (!node.matches("button, select, .vrow__answer, .vcards > li")) continue;
    for (const side of ["Top", "Bottom", "Left", "Right"]) {
      const color = style["border" + side + "Color"];
      if (parseFloat(style["border" + side + "Width"]) && !color.endsWith(", 0)")) edge(node.className + " border", color, node);
    }
  }
  if (state === "focus") {
    const style = getComputedStyle(el);
    if (!el.matches(":focus-visible") || style.outlineStyle === "none" || !parseFloat(style.outlineWidth)) out.push("no focus ring");
    else edge("focus ring", style.outlineColor, el);
  }
  return out;
}

/** Text at least 4.5 and the focus ring at least 3 while the control is at rest, pointed at and focused by keyboard. */
async function readable(p, locator, name) {
  for (const state of ["rest", "hover", "focus"]) {
    if (state === "hover") await locator.hover();
    else await p.mouse.move(2, 2);
    if (state === "focus") {
      await locator.focus();
      await p.keyboard.press("Shift+Tab");
      await p.keyboard.press("Tab");
    }
    const low = await locator.evaluate(contrast, state);
    assert.deepEqual(low, [], name);
  }
  await p.mouse.move(2, 2);
}

/** Bo3 from the first ban to the last side, Set prep, reload, another line, copy, reset and a second tab. */
async function whole({ context, url, capture }) {
  const c = await context();
  const p = await c.newPage();
  try {
    await open(p, url);
    await says(title(p), "Which map do we ban first?");
    assert.equal(await barReason(p), "Still open: our first ban");
    await says(status(p), "Autosave · This browser");
    assert.equal(await stored(p), null, "opening the page writes nothing");
    assert.equal(await p.locator(".vcol .vwait").count(), 2);
    await says(p.locator(".vfoot__say"), "5 of 8 = banned or picked in 5 of their 8 observed vetoes this stage");
    assert.equal(await button(p, "Undo").isDisabled(), true);

    await card(p, "Corrode").click();
    await says(title(p), "If Emberline bans Icebox, we pick…");
    await onTitle(p);
    assert.equal(await card(p, "Corrode").isDisabled(), true);
    assert.equal(await card(p, "Icebox").isDisabled(), true);
    assert.deepEqual(await rows(p, 0), ["Icebox | 5 of 8 | Choose", "Bind | 4 of 8 | Choose", "Sunset | 3 of 8 | Choose",
      "Ascent | 1 of 8 | Choose", "Haven | 0 of 8 | Choose", "Lotus | 0 of 8 | Choose"]);
    await says(p.locator(".vtitle__end"), "0 of 6 first bans answered");
    await says(column(p, 1).locator(".vwait"), "Choose our answer first.");

    await card(p, "Bind").click();
    await says(title(p), "If Emberline bans Bind, we pick…");
    await onTitle(p);
    await says(p.locator(".vfill"), "Use Bind for the other open rows (4)");
    await p.locator(".vfill").click();
    await onTitle(p);
    assert.equal(await p.locator(".vfill").count(), 0);
    await says(p.locator(".vtitle__end"), "5 of 6 first bans answered");

    await card(p, "Haven").click();
    await says(title(p), "If Emberline bans Bind, we pick Haven");
    await focused(p, '[aria-label="Choose Haven"]'); // the pressed card can still be pressed
    await says(p.locator(".vtitle__end"), "6 of 6 first bans answered");
    assert.equal(await p.locator(".vfill").count(), 0);
    assert.deepEqual(await rows(p, 1), ["Lotus | 4 of 8 | Choose", "Ascent | 2 of 8 | Choose", "Icebox | 0 of 8 | Choose",
      "Sunset | 0 of 8 | Choose"]);

    await row(p, 1, "Lotus").click();
    await says(title(p), "If Emberline bans Bind, then picks Lotus, we ban…");
    await focused(p, ".vrow");
    await card(p, "Icebox").click();
    await says(title(p), "If Emberline bans Bind, then picks Ascent, we ban…");
    await says(p.locator(".vfill"), "Use Icebox for the other open rows (2)");
    await p.locator(".vfill").click();
    await row(p, 1, "Lotus").click();
    await says(title(p), "If Emberline bans Bind, then picks Lotus, we ban Icebox");
    assert.equal(await row(p, 1, "Lotus").getAttribute("aria-label"), "Emberline picks Lotus, 4 of 8. We ban Icebox.");

    // Their last ban is the first undecided part; then the sides in the order of the sets.
    assert.equal(await barReason(p), "Still open: their last ban");
    await says(right(p).locator(".vopen > p"), "The other map is set 3");
    await button(p, "Sunset").click();
    for (const [set, chooser, start] of [[1, "They", "Defense"], [2, "We", "Attack"], [3, "We", "Attack"]]) {
      await says(right(p).locator(".vopen > p"), chooser + " choose the side. We start");
      assert.equal(await barReason(p), `Still open: set ${set} side`);
      await right(p).getByRole("button", { name: start, exact: true }).click();
    }
    assert.equal(await right(p).locator(".vopen").count(), 0);
    assert.equal(await barReason(p), null);
    const done = ["Set 1 Haven We start Defense", "Set 2 Lotus We start Attack", "Emberline bans last Sunset",
      "Set 3 Ascent We start Attack"];
    assert.deepEqual(await setLines(p), done);
    assert.equal(await p.locator(".vtitle .cc-legacy").isVisible(), false, "one way on from 1001 px");
    await capture(p, "20-sheet-complete", "white");

    // Set prep writes its calls into the sheet and changes nothing of the veto.
    const before = await book(p);
    await link(p, "Set prep →").click();
    await p.getByText("Our five", { exact: true }).waitFor();
    await p.getByLabel("Attack call").fill("Split B late");
    await p.getByRole("button", { name: /^Set 2 / }).click();
    await p.getByLabel("Defense call").fill("Hold A main");
    await quiet(p);
    const after = await book(p);
    assert.equal(after.A.notes["0:haven"].attack, "Split B late");
    assert.equal(after.A.notes["1:lotus"].defense, "Hold A main");
    assert.equal(after.A.set, 1);
    assert.deepEqual(after.A.orders, before.A.orders);
    await link(p, "← Map veto").click();
    await p.locator(".vsheet").waitFor();
    assert.deepEqual(await setLines(p), done);

    // Another first ban of theirs, and back: sides belong to their set and map and stay.
    await row(p, 0, "Icebox").click();
    await says(title(p), "If Emberline bans Icebox, we pick Bind");
    // Its first set has no side yet, so that part opens by itself.
    assert.ok((await setLines(p))[0].startsWith("Set 1 · Bind They choose the side. We start"));
    await row(p, 0, "Bind").click();
    await says(title(p), "If Emberline bans Bind, we pick Haven");
    assert.deepEqual(await setLines(p), done);

    // Changing our first ban and back.
    const first = await rows(p, 0), second = await rows(p, 1);
    await firstBan(p).click();
    await says(title(p), "We ban Corrode first");
    await card(p, "Sunset").click();
    await says(title(p), "If Emberline bans Bind, we pick Haven");
    await firstBan(p).click();
    await says(title(p), "We ban Sunset first");
    await card(p, "Corrode").click();
    await says(title(p), "If Emberline bans Bind, we pick Haven");
    assert.deepEqual(await rows(p, 0), first);
    assert.deepEqual(await rows(p, 1), second);
    assert.deepEqual(await setLines(p), done);

    // Reload: the same sheet, and no step to take back.
    await quiet(p);
    await p.reload();
    await p.getByText("Official map wins", { exact: false }).waitFor();
    await says(title(p), "If Emberline bans Bind, then picks Lotus, we ban Icebox");
    assert.deepEqual(await rows(p, 1), second);
    assert.deepEqual(await setLines(p), done);
    await says(status(p), "Saved · This browser");
    assert.equal(await button(p, "Undo").isDisabled(), true);

    // Plan B: copy, reset, and Plan A stays.
    assert.equal(await dialog(p, () => button(p, "Copy to Plan B").click()),
      "Replace Plan B with a copy of Plan A, including agents and calls? This cannot be undone.");
    await p.locator('.vtool button[aria-pressed="true"]').filter({ hasText: "Plan B" }).waitFor();
    assert.deepEqual(await setLines(p), done);
    assert.equal(await dialog(p, () => button(p, "Reset plan").click()),
      "Clear Plan B on this browser, including its answers, sides, agents and calls? The other plan stays intact.");
    await says(title(p), "Which map do we ban first?");
    await button(p, "Plan A").click();
    assert.deepEqual(await setLines(p), done);
    await dialog(p, () => button(p, "Reset plan").click(), false);
    assert.deepEqual(await setLines(p), done);

    // A second tab: its press shows here, and our steps of before are gone.
    await row(p, 0, "Icebox").click();
    assert.equal(await button(p, "Undo").isDisabled(), false);
    await quiet(p);
    const q = await c.newPage();
    await open(q, url);
    await row(q, 0, "Bind").click();
    await quiet(q); // while it is in front: a hidden tab can stop answering (seen in some runs, see scrim-extras)
    await p.bringToFront();
    await says(title(p), "If Emberline bans Bind, then picks Lotus, we ban Icebox");
    await says(status(p), "Saved · This browser"); // nothing of ours was lost, so no warning
    assert.equal(await button(p, "Undo").isDisabled(), true);
    await q.close();
  } finally { await c.close(); }
}

/** One press is one step back, up to the empty sheet; the picture of the approved state in both looks. */
async function steps({ context, url, capture }) {
  const c = await context();
  const p = await c.newPage();
  try {
    await open(p, url);
    const presses = [
      () => card(p, "Corrode").click(), () => card(p, "Bind").click(), () => p.locator(".vfill").click(),
      () => card(p, "Haven").click(), () => row(p, 1, "Lotus").click(), () => card(p, "Icebox").click(),
    ];
    const seen = [];
    for (const press of presses) {
      const was = [await title(p).innerText(), await stored(p)];
      await press();
      // A press that changes nothing (the row already on the line) is no step.
      if (await stored(p) !== was[1]) seen.push(was);
    }
    assert.equal(seen.length, 5);
    for (const [words, raw] of seen.reverse()) {
      await button(p, "Undo").click();
      await quiet(p);
      assert.equal(await stored(p), raw, "Undo puts back what was saved before: " + words);
    }
    await says(title(p), "Which map do we ban first?");
    assert.equal(await button(p, "Undo").isDisabled(), true);
    await says(status(p), "Autosave · This browser");

    for (const map of ["Corrode", "Bind"]) await card(p, map).click();
    await p.locator(".vfill").click();
    await card(p, "Haven").click();
    await row(p, 1, "Lotus").click();
    await card(p, "Icebox").click();
    await p.locator(".vfill").click();
    await row(p, 1, "Lotus").click();
    await row(p, 0, "Bind").click();
    await quiet(p);
    for (const look of ["white", "black"]) {
      await capture(p, "21-sheet", look, async () => {
        await readable(p, row(p, 0, "Bind"), "chosen row");
        await readable(p, row(p, 0, "Icebox"), "other row");
        await readable(p, card(p, "Haven"), "current card");
        await readable(p, card(p, "Ascent"), "other card");
        await readable(p, link(p, "Haven stats"), "stats link");
        await readable(p, firstBan(p), "first ban");
        await readable(p, right(p).locator("button.vln").first(), "set line");
        await readable(p, right(p).locator(".vopen button").first(), "open part button");
        await readable(p, button(p, "Plan A"), "chosen plan");
        await p.evaluate(() => document.activeElement.blur());
      });
    }

    // A card that is pointed at or focused shows its map in the agents row.
    const agents = p.locator(".cc").getByText(/^Emberline on /).first();
    await says(agents, "Emberline on Haven");
    await card(p, "Lotus").hover();
    await says(agents, "Emberline on Lotus");
    await p.mouse.move(2, 2);
    await says(agents, "Emberline on Haven");

    // The record opens in the place of the sheet; bar, tool line, title and cards stay.
    const where = async () => p.locator(".prep-steps, .vtool, .vtitle, .vcards").evaluateAll(list =>
      list.map(el => Math.round(el.getBoundingClientRect().top)));
    const places = await where();
    await link(p, "Haven stats").click();
    await p.locator("#vpanel").waitFor();
    assert.deepEqual(await where(), places);
    assert.equal(await p.locator(".vsheet").isVisible(), false);
    assert.equal(await button(p, "Undo").isDisabled(), true);
    assert.equal(await p.getByLabel("Format", { exact: true }).isDisabled(), true);
    await capture(p, "22-sheet-stats", "white");
    await link(p, "Close record").click();
    await p.locator(".vsheet").waitFor();
    await link(p, "Lotus stats").click();
    await p.locator("#vpanel").waitFor();
    await p.goBack();
    await p.locator(".vsheet").waitFor();
  } finally { await c.close(); }
}

/** Storage that refuses: the sheet works in memory, also over other pages. */
async function blocked({ context, url }) {
  const c = await context({ blocked: true });
  const p = await c.newPage();
  try {
    await open(p, url);
    await card(p, "Corrode").click();
    await card(p, "Bind").click();
    await says(status(p), "Not saved · In memory only");
    const first = await rows(p, 0);
    await link(p, "← Scout").click();
    await link(p, "Map veto →").first().click();
    await p.locator(".vsheet").waitFor();
    assert.deepEqual(await rows(p, 0), first);
    await apart(p, "blocked storage");
  } finally { await c.close(); }
}

const oldKey = "coach-plan:v1:" + JSON.stringify(["900001", "79", "97", Date.parse("2031-08-29T21:00:00Z"),
  ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"]]);
/** A draft of the old pages is read into the sheet and never written again. */
async function old({ context, url }) {
  const line = [{ map: "sunset" }, { map: "icebox" }, { map: "bind" }, { side: "Attack" },
    { map: "lotus" }, { side: "Defense" }, { map: "haven" }, { map: "ascent" }, { side: "Attack" }];
  for (const version of [1, 2]) {
    const plan = version === 1 ? { first: "us", moves: line, notes: {}, set: 0 }
      : { first: "us", format: "bo5", moves: line.slice(0, 6), notes: {}, set: 0 };
    const raw = JSON.stringify({ version, fixture: oldKey, book: { active: "A", A: plan, B: plan } });
    const c = await context();
    const p = await c.newPage();
    try {
      await p.goto(url);
      await p.evaluate(([key, value]) => localStorage.setItem(key, value), [oldKey, raw]);
      await open(p, url);
      assert.equal(await p.getByLabel("Format", { exact: true }).inputValue(), version === 1 ? "bo3" : "bo5");
      const lines = await setLines(p);
      assert.deepEqual(lines.filter(l => l.startsWith("Set ")).slice(0, 2),
        ["Set 1 Bind We start Defense", "Set 2 Lotus We start Defense"]);
      assert.equal(await stored(p), null, "reading writes nothing");
      await dialog(p, () => button(p, "Reset plan").click());
      await says(title(p), "Which map do we ban first?");
      assert.equal(await stored(p, "coach-plan:v1:"), raw, "the old draft is not written");
      assert.ok(await stored(p));
      await p.reload();
      await p.locator(".vsheet").waitFor();
      await says(title(p), "Which map do we ban first?");
    } finally { await c.close(); }
  }
}

/** No veto of theirs on record: no counts, maps by name, and the foot line says so. */
async function unseen({ context, url, capture }) {
  for (const [options, foot] of [
    [{ noVetoes: true }, "No vetoes of Emberline on record this stage"],
    [{ pool: "announced" }, "Announced pool · No vetoes yet this stage"],
  ]) {
    const c = await context(options);
    const p = await c.newPage();
    try {
      await open(p, url);
      await p.getByText(foot, { exact: true }).waitFor();
      await card(p, "Corrode").click();
      assert.deepEqual(await rows(p, 0), ["Ascent", "Bind", "Haven", "Icebox", "Lotus", "Sunset"].map(m => m + " | - | Choose"));
      await apart(p, foot);
      if (options.noVetoes) await capture(p, "23-sheet-no-vetoes", "white");
    } finally { await c.close(); }
  }
}

/** Point 21: 13 chars after shortTeam keeps the name everywhere; 14 chars uses "they" in heads and right column, full in title, ellipsis+tooltip in bar. */
async function longNames({ context, url }) {
  for (const [raw, short, isLong] of [
    ["Alpha Bravo X Esports", "Alpha Bravo X", false],
    ["Alpha Bravo XY Esports", "Alpha Bravo XY", true],
  ]) {
    assert.equal(short.length, isLong ? 14 : 13);
    const c = await context({ team: raw });
    const p = await c.newPage();
    try {
      await open(p, url);
      await card(p, "Corrode").click();
      await row(p, 0, "Icebox").click();
      await card(p, "Bind").click();
      await row(p, 0, "Icebox").click();
      await row(p, 1, "Lotus").click();
      await card(p, "Haven").click();
      await row(p, 1, "Lotus").click();
      const barOpp = p.locator(".prep-steps li").first().locator("span > span");
      assert.equal(await barOpp.innerText(), isLong ? short.slice(0, 13) + "…" : short);
      assert.equal(await barOpp.getAttribute("title"), short);
      const heads = await p.locator(".vsheet .vcol header h2:first-child").allInnerTexts();
      assert.deepEqual(heads, isLong ? ["If they ban…", "Then if they pick…"] : [`If ${short} bans…`, `Then if ${short} picks…`]);
      const last = await right(p).locator(".vln").filter({ hasText: "last" }).innerText();
      assert.ok(last.includes(isLong ? "They ban last" : `${short} bans last`), "last line: " + last);
      assert.ok((await title(p).innerText()).includes(short), "full name in title");
      await apart(p, "longName-" + short.length);
    } finally { await c.close(); }
  }
}

/** No CSS text-overflow ellipsis truncation outside the places the plan names (team selects). */
async function noStrayEllipsis(p, name) {
  const cut = await p.evaluate(() => [...document.querySelectorAll(".cc *")].filter(el => {
    if (!el.offsetWidth || el.matches(".vtool label select")) return false;
    return getComputedStyle(el).textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1;
  }).map(el => el.className + ":" + el.textContent.trim()));
  assert.deepEqual(cut, [], name + ": unexpected ellipsis");
}

/** All eight orders with 15 agents, a side open, the fill button, a last-pick/ban line where present, and a long name (points 18 & 21). */
async function otherOrders({ context, url, capture }) {
  const team = "Northern Example Warriors";
  const c = await context({ team, fifteen: true });
  const p = await c.newPage();
  const hoverLotus = () => p.locator(".vcards > li").filter({ hasText: "Lotus" }).hover();
  try {
    await open(p, url);
    await card(p, "Corrode").click();
    await row(p, 0, "Icebox").click();
    await card(p, "Bind").click();
    await row(p, 0, "Icebox").click();
    let mine;

    const format = p.getByLabel("Format", { exact: true });
    // Each order: [id, format, first, upper, theyFirst, big, hasLast, setup]
    const specs = [
      ["bo3-us", "bo3", "us", null, false, true, true, async () => {
        await row(p, 1, "Haven").click();
        await card(p, "Lotus").click();
        await row(p, 1, "Haven").click();
        await right(p).locator("button.vln").filter({ hasText: "Set 1" }).click();
      }],
      ["bo3-them", "bo3", "them", null, true, false, false, async () => {
        await row(p, 0, "Icebox").click();
        await card(p, "Corrode").click();
        await row(p, 0, "Icebox").click();
        await row(p, 1, "Haven").click();
        await card(p, "Bind").click();
        await row(p, 1, "Haven").click();
        await row(p, 2, "Ascent").click();
        await card(p, "Lotus").click();
      }],
      ["bo5-us", "bo5", "us", null, false, true, true, async () => {
        await card(p, "Corrode").click();
        await row(p, 0, "Icebox").click();
        await card(p, "Bind").click();
        await row(p, 0, "Icebox").click();
        await row(p, 1, "Haven").click();
        await card(p, "Lotus").click();
        await row(p, 1, "Haven").click();
        await right(p).locator("button.vln").filter({ hasText: "Set 1" }).click();
      }],
      ["bo5-them", "bo5", "them", null, true, false, false, async () => {
        await row(p, 0, "Icebox").click();
        await card(p, "Corrode").click();
        await row(p, 0, "Icebox").click();
        await row(p, 1, "Haven").click();
        await card(p, "Bind").click();
        await row(p, 1, "Haven").click();
        await row(p, 2, "Ascent").click();
        await card(p, "Lotus").click();
      }],
      ["upper-us-us", "upper-bo5", "us", "us", false, true, true, async () => {
        await card(p, "Sunset").click();
        await card(p, "Corrode").click();
        await card(p, "Bind").click();
        await row(p, 0, "Haven").click();
        await card(p, "Lotus").click();
        await row(p, 0, "Haven").click();
        await right(p).locator("button.vln").filter({ hasText: "Set 1" }).click();
      }],
      ["upper-us-them", "upper-bo5", "them", "us", false, true, false, async () => {
        await card(p, "Sunset").click();
        await card(p, "Corrode").click();
        await row(p, 0, "Haven").click();
        await card(p, "Bind").click();
        await row(p, 0, "Haven").click();
        await row(p, 1, "Ascent").click();
        await card(p, "Lotus").click();
      }],
      ["upper-them-us", "upper-bo5", "us", "them", true, false, true, async () => {
        await row(p, 0, "Sunset").click();
        await row(p, 1, "Ascent").click();
        await card(p, "Bind").click();
        await row(p, 1, "Ascent").click();
        await row(p, 2, "Haven").click();
        await card(p, "Lotus").click();
        await row(p, 2, "Haven").click();
        await right(p).locator("button.vln").filter({ hasText: "Set 1" }).click();
      }],
      ["upper-them-them", "upper-bo5", "them", "them", true, false, false, async () => {
        await row(p, 0, "Sunset").click();
        await row(p, 1, "Ascent").click();
        await row(p, 2, "Corrode").click();
        await card(p, "Bind").click();
        await row(p, 2, "Corrode").click();
        await row(p, 3, "Icebox").click();
        await card(p, "Lotus").click();
      }],
    ];

    for (const [id, kind, first, upper, theyFirst, big, hasLast, setup] of specs) {
      await format.selectOption(kind);
      if (upper) await p.getByLabel("Upper bracket").selectOption(upper);
      await p.getByLabel("Team A").selectOption(first);
      await setup();
      if (id === "bo3-us") {
        mine = (await book(p)).A.orders["bo3:us"];
        assert.ok(Object.keys(mine.answers).length >= 3);
      }
      await quiet(p);
      await hoverLotus();
      await p.waitForFunction(() => document.querySelectorAll(".cc-vagents__list > li").length === 15);
      // Verify row height (38px when they act first, else 42px), wide vs narrow layout, fill button, open side, last line, long name.
      const info = await p.evaluate(() => ({
        rowH: Math.round(document.querySelector(".vrows > li").getBoundingClientRect().height),
        big: document.querySelector(".vsheet").hasAttribute("data-big"),
        hasFill: !!document.querySelector(".vfill"),
        hasOpen: !!document.querySelector(".vif .vopen"),
        hasLast: document.querySelector(".vif").innerText.includes("last"),
        title: document.querySelector(".vtitle .title").innerText,
        heads: [...document.querySelectorAll(".vsheet .vcol header h2:first-child")].map(e => e.textContent),
      }));
      assert.equal(info.rowH, theyFirst ? 38 : 42, id + " row height");
      assert.equal(info.big, big, id + " big flag");
      assert.equal(info.hasFill, true, id + " fill button");
      assert.equal(info.hasOpen, true, id + " open side");
      assert.equal(info.hasLast, hasLast, id + " last line");
      assert.ok(info.title.includes(team), id + " full name in title");
      assert.ok(info.heads.every(h => !h.includes(team) && h.includes("they")), id + " heads use they");
      for (const look of ["white", "black"]) {
        await capture(p, "probe-order-" + id, look, hoverLotus);
      }
      await p.mouse.move(2, 2);
    }

    // Bo3:us kept what it had across all other orders and a reload.
    await format.selectOption("bo3");
    await p.getByLabel("Team A").selectOption("us");
    const back = (await book(p)).A.orders["bo3:us"];
    assert.deepEqual(back, mine);
    await p.reload();
    await p.getByText("Official map wins", { exact: false }).waitFor();
    assert.deepEqual((await book(p)).A.orders["bo3:us"], mine);
  } finally { await c.close(); }

  // Also Bo5 us-first with a short name (Emberline) where "Emberline picks last Ascent or Sunset" wraps to 2 lines + 15 agents.
  const c2 = await context({ fifteen: true });
  const p2 = await c2.newPage();
  try {
    await open(p2, url);
    await p2.getByLabel("Format", { exact: true }).selectOption("bo5");
    await card(p2, "Corrode").click();
    await row(p2, 0, "Icebox").click();
    await card(p2, "Bind").click();
    await row(p2, 0, "Icebox").click();
    await row(p2, 1, "Haven").click();
    await card(p2, "Lotus").click();
    await row(p2, 1, "Haven").click();
    await right(p2).locator("button.vln").filter({ hasText: "Set 1" }).click();
    const hover = () => p2.locator(".vcards > li").filter({ hasText: "Lotus" }).hover();
    for (const look of ["white", "black"]) {
      await capture(p2, "probe-order-bo5-us-emberline-15", look, hover);
    }
  } finally { await c2.close(); }
}

/** The fullest tool line: a long name in both team selects and the longest status (point 19). */
async function fullToolLine({ context, url }) {
  const c = await context({ team: "Northern Example Warriors" });
  const p = await c.newPage();
  try {
    await open(p, url);
    await p.getByLabel("Format", { exact: true }).selectOption("upper-bo5");
    for (const label of ["Team A", "Upper bracket"]) await p.getByLabel(label).selectOption("them");
    await stored(p);
    // The entry changes under the page (no event in the tab that writes it), so the next press is not saved.
    await p.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith("coach-sheets:v1:"));
      const entry = JSON.parse(localStorage.getItem(key));
      entry.book.B.first = "them"; // the other plan: the selects of the open one stay as they are
      localStorage.setItem(key, JSON.stringify(entry));
    });
    await p.locator(".vsheet button.vrow").nth(1).click(); // not the row already on the line
    await says(status(p), "Another tab changed the draft · Edit not saved");
    for (const [width, height] of [[1366, 768], [1440, 900]]) {
      await p.setViewportSize({ width, height });
      const line = await p.locator(".vtool").evaluate(tool => {
        const box = tool.getBoundingClientRect();
        const items = [...tool.children].map(el => ({ el, r: el.getBoundingClientRect() }));
        const out = items.filter(({ r }) => !r.width || r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 ||
          r.bottom > box.bottom + 1).map(({ el }) => el.textContent.trim());
        for (const [i, a] of items.entries()) for (const b of items.slice(i + 1)) {
          if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1) out.push(a.el.textContent.trim() + " × " + b.el.textContent.trim());
        }
        const status = tool.querySelector("[role=status]");
        return { height: box.height, out, selects: tool.querySelectorAll("select").length,
          status: [getComputedStyle(status).fontSize, status.getBoundingClientRect().width <= 13 * parseFloat(getComputedStyle(status).fontSize),
            status.scrollHeight <= status.clientHeight + 2, status.scrollWidth <= status.clientWidth + 2],
          page: document.documentElement.scrollWidth };
      });
      assert.deepEqual(line, { height: 37, out: [], selects: 3, status: ["12.5px", true, true, true], page: width });
    }
  } finally { await c.close(); }
}

/** Point 3 round-trip with only Bind -> Haven answered (sibling rows still open), each step through a reload. */
async function firstBanRoundTrip({ context, url }) {
  const c = await context();
  const p = await c.newPage();
  const reload = async () => {
    await quiet(p);
    await p.reload();
    await p.getByText("Official map wins", { exact: false }).waitFor();
  };
  try {
    await open(p, url);
    await card(p, "Corrode").click();
    await says(title(p), "If Emberline bans Icebox, we pick…");
    await reload();
    await says(title(p), "If Emberline bans Icebox, we pick…");

    await row(p, 0, "Bind").click();
    await card(p, "Haven").click();
    // Point 11: answering Bind moves the next open row (Icebox) to the front.
    await says(title(p), "If Emberline bans Icebox, we pick…");
    await row(p, 0, "Bind").click();
    await reload();
    await says(title(p), "If Emberline bans Bind, then picks Lotus, we ban…");
    assert.ok((await setLines(p))[0].startsWith("Set 1 · Haven"));

    await firstBan(p).click();
    await card(p, "Bind").click();
    await says(title(p), "If Emberline bans Icebox, we pick…");
    await reload();
    await says(title(p), "If Emberline bans Icebox, we pick…");
    assert.equal((await book(p)).A.orders["bo3:us"].rows["1:"][0], "bind");

    await firstBan(p).click();
    await card(p, "Haven").click();
    await says(title(p), "If Emberline bans Bind, we pick…");
    assert.equal(await row(p, 0, "Bind").getAttribute("aria-current"), "true");
    assert.equal(await row(p, 0, "Bind").locator(".vrow__answer").getAttribute("data-state"), "taken");
    await reload();
    await says(title(p), "If Emberline bans Bind, we pick…");
    assert.equal(await row(p, 0, "Bind").locator(".vrow__answer").getAttribute("data-state"), "taken");

    await firstBan(p).click();
    await card(p, "Corrode").click();
    await says(title(p), "If Emberline bans Bind, we pick Haven");
    assert.equal(await row(p, 0, "Bind").getAttribute("aria-current"), "true");
    assert.equal(await row(p, 0, "Bind").locator(".vrow__answer").getAttribute("data-state"), "given");
    assert.ok((await setLines(p))[0].startsWith("Set 1 · Haven"));
    await reload();
    await says(title(p), "If Emberline bans Bind, then picks Lotus, we ban…");
    assert.equal(await row(p, 0, "Bind").getAttribute("aria-current"), "true");
    assert.ok((await setLines(p))[0].startsWith("Set 1 · Haven"));
    assert.equal((await book(p)).A.orders["bo3:us"].rows["1:"][0], "bind");
  } finally { await c.close(); }
}

async function blindHeaders({ context, url }) {
  for (const team of ["Thunderwolves", "DragonMasters"]) {
    const c = await context({ team });
    const p = await c.newPage();
    try {
      await open(p, url);
      await p.getByLabel("Format", { exact: true }).selectOption("upper-bo5");
      for (const label of ["Team A", "Upper bracket"]) await p.getByLabel(label).selectOption("them");
      await row(p, 0, "Sunset").click();
      await row(p, 1, "Ascent").click();
      await p.evaluate(() => document.fonts.ready);
      for (const [width, height] of [[1366, 768], [1440, 900]]) {
        await p.setViewportSize({ width, height });
        const heads = p.locator(".vcol--blind h2");
        assert.deepEqual(await heads.allTextContents(), [`If ${team} bans…`, `Then if ${team} bans…`]);
        assert.ok(await heads.evaluateAll(list => list.every(h => h.offsetHeight <= h.parentElement.clientHeight && h.scrollWidth <= h.clientWidth)));
        await apart(p, team + " " + width);
      }
    } finally { await c.close(); }
  }
}

// A manual choice that disappeared cannot override the next undecided part.
async function lostPart({ context, url }) {
  const c = await context();
  const p = await c.newPage();
  try {
    await open(p, url);
    await card(p, "Corrode").click();
    await card(p, "Bind").click();
    await p.locator(".vfill").click();
    await row(p, 0, "Icebox").click();
    await row(p, 1, "Haven").click();
    await card(p, "Lotus").click();
    await row(p, 1, "Haven").click();
    await button(p, "Sunset").click();
    for (let i = 0; i < 3; i++) await button(p, "Attack").click();
    assert.equal(await right(p).locator(".vopen").count(), 0);
    await right(p).getByRole("button", { name: /^Set 2 / }).click();
    await row(p, 0, "Bind").click();
    assert.equal(await right(p).locator(".vopen").count(), 0);
    await card(p, "Icebox").click();
    const expanded = right(p).locator("button[aria-expanded=true]");
    await says(expanded, "Set 1 · Icebox");
    await row(p, 1, "Lotus").click();
    await card(p, "Haven").click();
    await row(p, 1, "Lotus").click();
    await says(expanded, "Emberline bans last");
  } finally { await c.close(); }
}

async function stableStats({ context, url }) {
  const c = await context({ team: "Northern Example Warriors", fifteen: true });
  const p = await c.newPage();
  const positions = () => p.locator(".prep-steps, .vtool, .vtitle, .vcards").evaluateAll(list =>
    list.map(el => el.getBoundingClientRect().top));
  try {
    await open(p, url);
    await p.getByLabel("Format", { exact: true }).selectOption("bo5");
    await card(p, "Corrode").click();
    await row(p, 0, "Icebox").click();
    await card(p, "Bind").click();
    await row(p, 0, "Icebox").click();
    for (const map of ["Sunset", "Lotus"]) {
      await row(p, 1, "Haven").click();
      await card(p, map).click();
      await row(p, 1, "Haven").click();
      await right(p).getByRole("button", { name: /^Set 1 / }).click();
      await p.mouse.move(2, 2);
      await quiet(p);
      await p.evaluate(() => document.fonts.ready);
      const stats = link(p, "Lotus stats");
      const where = await positions();
      const box = await stats.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await stats.evaluate(el => {
        el.dataset.events = "";
        for (const e of ["pointerover", "pointerout"]) el.addEventListener(e, () => { el.dataset.events += e; }, { once: true });
      });
      await p.mouse.move(x, y);
      await p.locator('.cc-vagents[data-wrap="true"]').waitFor();
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await stats.getAttribute("data-events"), "pointerover");
      assert.deepEqual(await positions(), where);
      assert.deepEqual(await stats.boundingBox(), box);
      await p.mouse.click(x, y);
      await p.locator("#vpanel").waitFor();
      assert.equal(new URL(p.url()).searchParams.get("open"), "lotus");
      assert.deepEqual(await positions(), where);
      await link(p, "Close record").click();
      await p.locator(".vsheet").waitFor();
      assert.deepEqual(await positions(), where);
    }
  } finally { await c.close(); }
}

export async function checkSheet({ capture, ...options }) {
  // The runner restores 1366 after capture. Check each viewport while it is still active.
  options.capture = (p, name, look, hold) => capture(p, name, look, async () => {
    if (hold) await hold();
    const view = name + " " + look + " " + p.viewportSize().width;
    await apart(p, view);
    await noStrayEllipsis(p, view);
    if (await p.locator(".vsheet").isVisible()) assert.deepEqual(await p.locator(".vsheet").evaluate(contrast, "rest"), [], view);
  });
  await blindHeaders(options);
  await lostPart(options);
  await stableStats(options);
  await fullToolLine(options);
  await longNames(options);
  await firstBanRoundTrip(options);
  await whole(options);
  await steps(options);
  await blocked(options);
  await old(options);
  await unseen(options);
  await otherOrders(options);
}
