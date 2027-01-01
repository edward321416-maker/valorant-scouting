import assert from "node:assert/strict";
import { coachScene } from "./coach-scene.mjs";
import { fixtureKey } from "../../src/path/coachDraft.ts";
import { startBook } from "../../src/path/coachPlan.ts";

const link = (p, name) => p.getByRole("link", { name, exact: true });
const bar = p => p.getByRole("navigation", { name: "Match prep" });

async function checkStep(p, step, back, next) {
  const nav = bar(p);
  await nav.locator('[aria-current="step"]').waitFor();
  const current = nav.locator("li").nth(step);
  assert.equal(await current.getAttribute("aria-current"), "step");
  assert.equal(await nav.locator("li").count(), 5);
  assert.equal(await p.locator(".crumb:visible, .steps__back:visible, .cc-top:visible").count(), 0);
  if (back) await link(p, "← " + back).waitFor();
  if (next) await link(p, next + " →").waitFor();
  assert.equal(await nav.locator("a.prep-button").count(), Number(!!back) + Number(!!next));
  assert.equal(await nav.locator('[data-state="done"] i').allTextContents().then(items => items.join("")), "✓".repeat(step));
  const geometry = await nav.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return [rect.y - document.querySelector(".bar").getBoundingClientRect().bottom, rect.height,
      ...[...el.querySelectorAll("i")].map(i => i.offsetWidth)];
  });
  assert.deepEqual(geometry, [0, 58, ...Array.from({ length: 5 }, (_, i) => i === step ? 30 : 26)]);
}

// Compare actual text boxes, including the disabled reason, and the focus outline against the page.
async function inspect(p) {
  const errors = await p.evaluate(() => {
    const boxes = [], failures = [];
    const root = document.querySelector(".prep-steps, .screen--scrims");
    for (const el of root.querySelectorAll(".prep-steps *, .scrim-back, .title")) {
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          for (const [b, other] of boxes) {
            // The lines of one wrapped text share a little of their line boxes; only another text counts.
            if (other !== node && Math.min(rect.right, b.right) - Math.max(rect.left, b.left) > 1 &&
              Math.min(rect.bottom, b.bottom) - Math.max(rect.top, b.top) > 1) failures.push(node.textContent);
          }
          boxes.push([rect, node]);
        }
      }
    }
    const light = color => color.match(/[\d.]+/g).slice(0, 3).reduce((n, v, i) => {
      const x = Number(v) / 255;
      return n + [0.2126, 0.7152, 0.0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    }, .05);
    const contrast = (a, b) => Math.max(light(a), light(b)) / Math.min(light(a), light(b));
    const page = getComputedStyle(document.documentElement).backgroundColor;
    for (const el of root.querySelectorAll("a:is(:hover,:focus-visible), .prep-next, .scrim-back")) {
      const s = getComputedStyle(el);
      const bg = s.backgroundColor.endsWith(", 0)") ? page : s.backgroundColor;
      if (contrast(s.color, bg) < 4.5 || (el.matches(":focus-visible") &&
        (!parseFloat(s.outlineWidth) || contrast(s.outlineColor, page) < 3))) failures.push(el.textContent);
    }
    return failures;
  });
  assert.deepEqual(errors, []);
}

export async function checkBar({ context, url, capture }) {
  const c = await context({ outcome: true });
  const p = await c.newPage();
  async function shot(name) {
    for (const look of ["white", "black"]) {
      await capture(p, "bar-" + name, look);
      const target = p.locator(".prep-button").filter({ visible: true }).last();
      if (await target.count()) {
        await p.keyboard.press("Tab");
        await target.focus();
        await inspect(p);
        await target.hover();
      }
      await inspect(p);
    }
  }
  try {
    await p.goto(url.split("?")[0]);
    await checkStep(p, 0);
    await shot("opponents");
    await p.getByRole("link", { name: /Get ready/ }).click();
    await checkStep(p, 1, "Opponents", "Map veto");
    assert.equal(await bar(p).getByRole("link", { name: "Set prep" }).count(), 0);
    await shot("scout");
    await link(p, "Bind stats").click();
    await checkStep(p, 1, "Opponents", "Map veto");
    await shot("record");
    await link(p, "Why we say this").click();
    await checkStep(p, 1, "Scout", "Map veto");
    await shot("why");
    await link(p, "← Scout").click();
    await link(p, "Bind close stats").waitFor();
    await link(p, "Next: agents on Bind →").click();
    await checkStep(p, 1, "Scout", "Map veto");
    await shot("agents");
    const agents = p.url();
    await link(p, "Open Bind scrims →").click();
    await link(p, "← Bind agents").waitFor();
    await p.reload();
    await link(p, "← Bind agents").waitFor();
    assert.deepEqual(await link(p, "← Bind agents").evaluate(el => {
      const r = el.getBoundingClientRect();
      return [r.x - document.querySelector(".bar__home").getBoundingClientRect().x, r.height, r.y + r.height / 2 - document.querySelector(".bar").getBoundingClientRect().bottom];
    }), [0, 37, 29]);
    await p.getByText(/Attack 52% · 66 R · Defense 47% · 70 R/).waitFor();
    await shot("scrims");
    await link(p, "← Bind agents").click();
    assert.equal(p.url(), agents);
    await link(p, "← Scout").click();
    await link(p, "Bind close stats").click();
    await link(p, "Did it come true?").click();
    await checkStep(p, 1, "Scout", "Map veto");
    await shot("after");
    await link(p, "Why we say this").click();
    await checkStep(p, 1, "Did it come true?", "Map veto");
    await shot("after-why");
    await link(p, "← Did it come true?").click();
    await p.waitForURL(url + "&view=after-maps");
    await link(p, "Map veto →").click();
    await p.getByLabel("Format", { exact: true }).waitFor();
    await link(p, "Our scrims").click();
    await link(p, "← Map veto").waitFor();
    await p.getByRole("link", { name: "Bind", exact: true }).click();
    await link(p, "← Our scrims").waitFor();
    await link(p, "Add a scrim").click();
    await link(p, "← Our scrims").click();
    await link(p, "← Map veto").waitFor();
    await p.reload();
    await link(p, "← Map veto").click();
    await p.waitForURL(url + "&coach=veto");
    const { entry } = coachScene();
    const key = fixtureKey({ series: entry.series, cutoff: Date.parse(entry.cutoff_utc), us: entry.us.id, them: entry.them.id, pool: entry.maps });
    const book = startBook();
    book.active = "B";
    book.B.moves = ["ascent", "sunset", "bind", "Defense", "lotus", "Defense", "haven", "icebox", "Attack"]
      .map(v => /^(Attack|Defense)$/.test(v) ? { side: v } : { map: v });
    await p.evaluate(([fixture, book]) => localStorage.setItem(fixture, JSON.stringify({ version: 1, fixture, book })), [key, book]);
    await p.goto(agents);
    await link(p, "Map veto →").click();
    await p.getByRole("button", { name: "Plan B", pressed: true }).waitFor();
    await link(p, "Bind stats").click();
    const vetoRecord = p.url();
    await link(p, "Our scrims").click();
    await link(p, "← Map veto").click();
    assert.equal(p.url(), vetoRecord);
    await link(p, "Next: agents on Bind →").click();
    await link(p, "← Scout").click();
    assert.equal(p.url(), url + "&open=bind");
    await link(p, "Set prep").click();
    await checkStep(p, 3, "Map veto", "Brief");
    // An old draft counts as saved in this browser; the sheet's own entry is written with the first edit.
    await p.locator(".cc-toolbar").getByRole("status").filter({ hasText: "This browser" }).waitFor();
    await shot("prep");
    await link(p, "Brief →").click();
    await checkStep(p, 4, "Set prep");
    await shot("brief");
    await link(p, "← Set prep").click();
    await link(p, "Our scrims").click();
    await link(p, "← Set prep").waitFor();
    // Return to this scrim entry from a different page. Its original "from" is now stale.
    await link(p, "Opponent Scout").click();
    await checkStep(p, 0);
    await p.goBack();
    await link(p, "← Opponents").waitFor();
    await p.reload();
    await link(p, "← Opponents").click();
    await checkStep(p, 0);
    await p.goto(url + "&coach=prep");
    await link(p, "Our scrims").click();
    await link(p, "← Set prep").click();
    await p.waitForURL(url + "&coach=prep");
    await p.setViewportSize({ width: 1000, height: 768 });
    await link(p, "Open brief →").waitFor();
    await p.locator(".crumb").waitFor();
  } finally { await c.close(); }

  const direct = await context();
  try {
    const q = await direct.newPage();
    await q.goto(url.split("?")[0] + "?scrims=map&map=bind");
    await link(q, "← Our scrims").click();
    await link(q, "← Opponents").waitFor();
    await link(q, "All scrims by date").click();
    await link(q, "← Our scrims").waitFor();
  } finally { await direct.close(); }

  const withHabits = await context({ habits: true });
  try {
    const q = await withHabits.newPage();
    // Scout with the record of a map open: the bar is the only step display, and the agents link the only way on.
    await q.goto(url + "&open=bind");
    await link(q, "Next: agents on Bind →").waitFor();
    await checkStep(q, 1, "Opponents", "Map veto");
    assert.equal(await q.locator("main [aria-current=step]").filter({ visible: true }).count(), 1);
    assert.equal(await q.getByRole("navigation", { name: "Steps" }).count(), 0);
    await capture(q, "bar-record-habits", "white");
    await capture(q, "bar-record-habits", "black");
    // Map veto has the bar too, so its step line is not shown.
    await q.goto(url + "&coach=veto&open=bind");
    await checkStep(q, 2, "Scout");
    assert.equal(await q.getByRole("navigation", { name: "Steps" }).count(), 0);

    // Our scrims from the sheet for the players: the widest back button stays clear of the title.
    const s = await withHabits.newPage();
    await s.goto(url + "&view=sheet");
    await link(s, "Our scrims").click();
    await link(s, "← Sheet for the players").waitFor();
    // No capture() here: this page keeps lazy pictures that never load, and capture() waits to decode every one.
    for (const [width, height] of [[1001, 768], [1366, 768], [1440, 900], [1920, 1080]]) {
      await s.setViewportSize({ width, height });
      const gap = await s.evaluate(async () => {
        await document.fonts.ready;
        const range = document.createRange();
        range.selectNodeContents(document.querySelector(".screen--scrims .title"));
        return range.getClientRects()[0].left - document.querySelector(".scrim-back").getBoundingClientRect().right;
      });
      assert.ok(gap >= 8, `back button to title at ${width}: ${gap}px`);
      await inspect(s);
    }
  } finally { await withHabits.close(); }

  for (const pool of ["unknown", "nine", "announced", "partial"]) {
    const team = "Northern Example Warriors";
    const env = await context({ team, pool });
    const q = await env.newPage();
    try {
      await q.goto(url);
      const closed = pool === "unknown" || pool === "nine";
      await checkStep(q, 1, "Opponents", closed ? null : "Map veto");
      await bar(q).getByTitle(team).waitFor();
      if (closed) {
        const reason = pool === "unknown" ? "Map pool unknown" : "Needs a seven-map pool";
        await bar(q).getByText(reason, { exact: true }).waitFor();
        assert.equal(await bar(q).locator("[aria-disabled=true]").count(), 1);
        await capture(q, "bar-" + pool, "white");
        await capture(q, "bar-" + pool, "black");
        await q.setViewportSize({ width: 1001, height: 768 });
        await inspect(q);
        await q.setViewportSize({ width: 1366, height: 768 });
        // The other pages under Scout give the same reason.
        for (const page of ["&map=bind", "&show=why"]) {
          await q.goto(url + page);
          await bar(q).getByText(reason, { exact: true }).waitFor();
          await inspect(q);
        }
      } else {
        const foot = pool === "announced" ? "Announced pool · No vetoes yet this stage" : "Announced pool";
        await q.getByText(/Public summary/).waitFor();
        await q.locator(".cc-heading").getByText(foot, { exact: true }).waitFor();
        if (pool === "announced") assert.doesNotMatch(await q.locator("main").innerText(), /For us:/);
        else await q.locator(".cc-deck").getByText("1/1", { exact: true }).waitFor();
        await capture(q, "bar-" + pool, "white");
        await capture(q, "bar-" + pool, "black");
        await q.getByRole("button", { name: "Data and notices" }).click();
        await q.locator("#about").getByText(/VCT EMEA Stage 2 primer, valorantesports.com, 26 June 2025/).waitFor();
        await q.keyboard.press("Escape");
        await link(q, "Map veto →").click();
        await q.locator(".vline").getByText(foot, { exact: true }).waitFor();
        await q.getByRole("button", { name: "Choose Bind" }).click();
        await q.getByRole("button", { name: "Undo", disabled: false }).waitFor();
      }
    } finally { await env.close(); }
  }
}
