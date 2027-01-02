// Synthetic only. Exercise copying and opening a private snapshot in an isolated browser.
async (page) => {
  const base = (globalThis.PATH_BASE || "http://127.0.0.1:5173") + "/path.html";
  const check = (ok, why) => { if (!ok) throw new Error(why); };
  const capture = async (name) => { if (globalThis.PATH_CAPTURE) await globalThis.PATH_CAPTURE(page, name); };
  await page.goto(base + "?scrims=");
  const requests = [];
  page.on("request", req => requests.push(req.url()));
  await page.evaluate(() => {
    if (Object.keys(localStorage).some(key => key.startsWith("c9path.our-scrims:"))) throw Error("Use an isolated profile");
    navigator.clipboard.writeText = async value => { window.testCopy = value; };
  });
  for (const count of [1, 60]) {
    await page.evaluate(n => {
      const prefix = "c9path.our-scrims:";
      const write = (key, value) => localStorage.setItem(prefix + key, JSON.stringify({ version: 2, value }));
      const five = ["raze","fade","brimstone","viper","cypher"];
      const players = { raze:"Ace", fade:"Birch", brimstone:"Comet", viper:"Dune", cypher:"Echo" };
      const changedAt = "2026-12-28T00:00:00.000Z";
      write("wanted:bind", { five, players, changedAt, status:"testing",
        sub:{five:["raze","neon","fade","brimstone","viper"],status:"ready",players:{neon:"Echo"}} });
      for (let i=0; i<n; i++) {
        const id = "fictional-" + i;
        const memo = i ? Array.from({length:5}, () => crypto.randomUUID()).join(" ") :
          "Lost both eco rounds after the plant. Hold B long deeper.";
        const video = "https://www.youtube.com/watch?v=" + i;
        write("scrim:" + id, {id, date:"2026-12-28", changedAt, opponent:"Practice Team " + (3+i),
          map:"bind", ours:13, theirs:9, attack:{won:7,lost:5}, defense:{won:6,lost:4}, five, memo, video});
      }
    }, count);
    await page.goto(base + "?scrims=");
    await page.evaluate(() => { navigator.clipboard.writeText = async value => { window.testCopy = value; }; });
    await page.getByText("Anyone with this link can see results, memos, videos and player names.", {exact:true}).waitFor();
    await page.getByRole("button", {name:"Copy view-only link"}).click();
    await page.waitForFunction(() => window.testCopy);
    const url = await page.evaluate(() => window.testCopy);
    const hash = new URL(url).hash;
    check(url.startsWith(base + "#s=2.") && url.length <= 1900, "Link budget");
    const banner = await page.locator(".scrim-banner").innerText();
    const omitted = Number(banner.match(/(\d+) scrim/)?.[1] || 0);
    check(count > 1 ? omitted > 0 : omitted === 0, "Wrong omission notice");
    if (omitted) check(banner.includes("Memos and videos of " + omitted + " scrims are left out so it fits in one message."), "Coach notice");
    await capture(count > 1 ? "copy-shortened" : "copy-complete");
    const saved = await page.evaluate(() => JSON.stringify(localStorage));
    await page.goto(base + "?scrims=map&map=bind" + hash);
    await page.waitForSelector(".scrim-wanted-grid");
    check(!await page.locator(".scrim-back, .prep-steps").count(), "Reader gained coach navigation");
    check((await page.locator(".lead").innerText()).includes(`Attack 58% · ${12 * count} R · Defense 60% · ${10 * count} R`), "Reader half totals");
    check(await page.locator(".scrim-list__score").count() === count, "Results dropped");
    check(await page.locator(".scrim-memo").count() === count - omitted, "Wrong number of notes");
    check((await page.locator(".scrim-video").first().innerText()).includes("www.youtube.com"), "No host");
    check(await page.locator(".scrim-wanted-grid bdi").count() === 6, "Missing names");
    if (omitted) check((await page.locator(".scrim-notice").innerText()).includes(omitted + " scrims are not in this link."), "Reader notice");
    check(await page.evaluate(() => JSON.stringify(localStorage)) === saved, "Reader modified storage");
    if (!omitted) await capture("reader-map");
  }
  check(!requests.some(value => /youtube|fictional-|#s=|Practice%20Team/.test(value)), "Snapshot leaked in requests");
  return "passed";
};
