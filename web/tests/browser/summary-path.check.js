// Browser check of the LOCALLY BUILT summary-only path (web/vite.summary.config.ts, tests/browser/summary-preview) against SYNTHETIC
// summary test data (made-up-summary.mjs: slots, no ids) served by summary-server.mjs. Headless: the preview is plain markup, not a
// screen design. Nothing is waived; every expectation that fails is a problem. Run through the bounded local runner (needs 127.0.0.1:5290):
//   SUMMARY_OUT="<new absolute temporary directory>" npx vite build -c vite.summary.config.ts
//   node tests/browser/made-up-summary.mjs <made-up folder> ; node tests/browser/summary-server.mjs <build> <made-up folder>/summary-test 5290
// What it proves for per-map, per-side counts and rates without IDs, cutoffs, dates or detail:
//  - every address the page asks for, every response body, the page text and the built assets carry no identifier, cutoff, date,
//    team, name or detail (scanned with ONE scanner, itself proven on deliberate leaks below: negative controls)
//  - the only requests are the page, its scripts, slots.json and one summary file per slot; never the detailed record, never a
//    prep or matches file, no other origin, no fallback after a failure
//  - good, unknown (no entry) and zero (explicit) rows are told apart; failures, injections (also nested), swaps and late answers
async (page) => {
  const HOST = "http://127.0.0.1:5290";
  const problems = [];
  const bad = (tag, what) => problems.push(`${tag}: ${what}`);
  const notes = [];
  try {
  const browser = page.context().browser();
  // What may never be in an address, a body or on the page of this path: ids (5+ digits), dates, cutoff/series/team words, names, detail.
  const LEAK = /\d{5,}|\d{4}-\d{2}-\d{2}|target_series|series|cutoff|as_of|team|player|five|lineup|left_out|"agent"|opponent|Synthetic Rivals|omen|jett|match_prep|matches\.json/i;
  const DETAIL_WORDS = /player|five|lineup|Synthetic Rivals|omen|jett|left_out|"agent"|opponent/i;
  const slots = await (await page.request.get(`${HOST}/data/slots.json`)).json();
  const A = slots[0].slot, B = slots[1].slot;
  const mapsA = slots[0].maps;
  const ALLOWED = (p) => p === "/index.html" || p === "/" || /^\/assets\/[\w.-]+\.js$/.test(p) || p === "/data/slots.json" || p === "/favicon.ico" || /^\/data\/slot-\d+\/match_record_summary\.json$/.test(p);

  const fresh = async (pageName = "index.html") => {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    const p = await ctx.newPage();
    p.setDefaultNavigationTimeout(15000);
    p.setDefaultTimeout(8000);
    const seen = [], bodies = [], errors = [];
    p.on("request", (r) => seen.push(new URL(r.url())));
    p.on("response", async (r) => { try { if (/\/data\//.test(r.url())) bodies.push({ url: r.url(), text: await r.text() }); } catch {} });
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    return { ctx, p, seen, bodies, errors, open: (q) => p.goto(`${HOST}/${pageName}${q}`) };
  };
  const reset = () => page.request.post(`${HOST}/__reset`).catch(() => page.request.get(`${HOST}/__reset`));
  const serverLog = async () => (await (await page.request.get(`${HOST}/__log`)).json());
  const reqsTo = (seen, re) => seen.filter((u) => re.test(u.pathname)).length;
  const text = (p) => p.evaluate(() => document.body.innerText);
  const dom = (p) => p.evaluate(() => document.documentElement.outerHTML);
  /** The one scanner: what it flags for an address, a body, the page. */
  const leaks = (s) => (LEAK.test(s) ? [String(s.match(LEAK)[0])] : []);
  const clean = (tag, c, { skipBodies = false } = {}) => {
    for (const u of c.seen) {
      if (u.origin !== HOST) bad(tag, `request to another origin: ${u.href}`);
      else if (!ALLOWED(u.pathname)) bad(tag, `unexpected request: ${u.pathname}`);
      if (/match_record\.json/.test(u.pathname)) bad(tag, `the detailed record was requested: ${u.pathname}`);
      if (u.search || u.hash) if (u.pathname.startsWith("/data/") || u.pathname.startsWith("/assets/")) bad(tag, `a query string or fragment on a data request: ${u.href}`);
      if (leaks(decodeURIComponent(u.pathname + u.search)).length) bad(tag, `an address carries an identifier, date or detail word: ${u.pathname}${u.search}`);
    }
    if (!skipBodies) for (const b of c.bodies) if (leaks(b.text).length) bad(tag, `a response carries ${leaks(b.text)}: ${b.url.replace(HOST, "")}`);
    if (c.errors.length) bad(tag, `page errors: ${c.errors.slice(0, 2).join(" | ")}`);
  };

  // ---- 0. the scanner itself (negative controls): it must flag each of these, or the checks below prove nothing
  for (const [what, s] of [["a series id in an address", "/data/900001/match_record_summary.json"], ["a cutoff in a body", '{"as_of":{"cutoff_utc":"2031-08-17T21:00:00Z"}}'], ["a team id", '{"us":{"team_id":"79"}}'], ["a date", "2031-08-17"], ["a player name", "players"], ["a query string with an id", "/data/slot-1/match_record_summary.json?match=900001"]])
    if (!leaks(s).length) bad("scanner control", `not flagged: ${what}`);
  for (const s of ["/data/slot-1/match_record_summary.json", '{"schema_version":1,"kind":"match_record_summary","us":{"maps":{"ascent":{"games":4,"rate":50}}},"them":{"maps":{}}}'])
    if (leaks(s).length) bad("scanner control", `a good address or body is flagged: ${s}`);

  // ---- 1. a good summary, direct link, and what the page does and does not say
  await reset();
  let c = await fresh();
  await c.open(`?slot=${A}`);
  await c.p.waitForSelector('[data-part="summary"]');
  const t1 = await text(c.p);
  const rows = await c.p.$$eval("[data-map]", (els) => els.map((e) => [e.dataset.map, e.querySelector('[data-side="us"]').textContent, e.querySelector('[data-side="them"]').textContent]));
  // first map both sides; second only us (them: no entry = not known); third explicit zero both; the rest no entry = not known
  const exp = [["50% map wins, 4 games", "60% map wins, 5 games"], ["67% map wins, 3 games", "not known"], ["no games", "no games"]];
  mapsA.forEach((m, i) => {
    const want = exp[i] ?? ["not known", "not known"];
    const got = rows.find((r) => r[0] === m);
    if (!got || got[1] !== want[0] || got[2] !== want[1]) bad("good", `${m}: ${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
  });
  if (rows.length !== mapsA.length) bad("good", `${rows.length} rows for ${mapsA.length} maps`);
  if (/\b0%/.test(t1) || /NaN|undefined|null/.test(t1)) bad("good", `a made-up or broken rate on the page: ${t1.slice(0, 120)}`);
  if (leaks(t1).length || leaks(await dom(c.p)).length) bad("good", `the page text or markup carries ${leaks(t1).concat(leaks(await dom(c.p)))}`);
  if (reqsTo(c.seen, /match_record\.json$/) !== 0) bad("good", "the detailed record was asked for");
  clean("good", c);
  const log1 = await serverLog();
  if (log1.some((l) => /match_record\.json|match_prep|matches\.json/.test(l))) bad("good", `the server saw a request for the detail, a prep or a matches file: ${log1}`);
  if (log1.some((l) => leaks(l.replace(/^GET /, "")).length)) bad("good", `the server log has an address with an identifier: ${log1.filter((l) => leaks(l).length)}`);
  notes.push(`good: ${log1.length} requests (${[...new Set(log1)].join(", ")})`);

  // ---- 2. navigation between slots and back: a good summary is not asked for again
  await c.p.click(`a[href="?slot=${B}"]`);
  await c.p.waitForSelector(`[data-slot="${B}"] [data-part="summary"]`);
  await c.p.goBack();
  await c.p.waitForSelector(`[data-slot="${A}"] [data-part="summary"]`);
  await c.p.goForward();
  await c.p.waitForSelector(`[data-slot="${B}"] [data-part="summary"]`);
  if (reqsTo(c.seen, new RegExp(`/${A}/match_record_summary\\.json$`)) !== 1) bad("navigation", `the summary of A was asked for ${reqsTo(c.seen, new RegExp(`/${A}/match_record_summary`))} times`);
  if (reqsTo(c.seen, new RegExp(`/${B}/match_record_summary\\.json$`)) !== 1) bad("navigation", "the summary of B was not asked for exactly once");
  clean("navigation", c);
  await c.ctx.close();

  // ---- 2b. a slot that is not in the list asks for nothing; a slot key with path tricks asks for nothing
  for (const q of ["?slot=nowhere", "?slot=..%2F..%2Fx", "?slot=slot-1%2F..%2Fslot-2", "?slot=slot-1%3Fmatch%3D1"]) {
    await reset();
    const f = await fresh();
    await f.open(q);
    await f.p.waitForTimeout(400);
    if (f.seen.some((u) => /match_record_summary/.test(u.pathname))) bad(`slot ${q}`, "a summary was asked for a slot the list does not have");
    clean(`slot ${q}`, f);
    await f.ctx.close();
  }

  // ---- 3. failures, injections, each way, then Try again; the page never falls back to anything
  const good = JSON.stringify(await (await page.request.get(`${HOST}/data/${A}/match_record_summary.json`)).json());
  const detailBody = JSON.stringify({ schema_version: 1, kind: "match_record", us: { games: [{ five: [{ name: "x" }] }] }, them: { games: [] } });
  const edit = (fn) => JSON.stringify(fn(JSON.parse(good)));
  const firstUs = (j) => j.us.maps[Object.keys(j.us.maps)[0]];
  const modes = {
    "http 404": (r) => r.fulfill({ status: 404, body: "not found" }),
    "http 500": (r) => r.fulfill({ status: 500, body: "boom" }),
    "network error": (r) => r.abort("failed"),
    "html with status 200": (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html>hi</html>" }),
    "empty body": (r) => r.fulfill({ status: 200, body: "" }),
    "invalid json": (r) => r.fulfill({ status: 200, body: "{not json" }),
    "an extra top-level field": (r) => r.fulfill({ status: 200, body: edit((j) => ({ ...j, games: [] })) }),
    "an identifier at the top (series)": (r) => r.fulfill({ status: 200, body: edit((j) => ({ ...j, target_series_id: "900001" })) }),
    "a cutoff": (r) => r.fulfill({ status: 200, body: edit((j) => ({ ...j, as_of: { cutoff_utc: "2031-08-17T21:00:00Z" } })) }),
    "a team id in a side": (r) => r.fulfill({ status: 200, body: edit((j) => { j.us.team_id = "79"; return j; }) }),
    "a name in a side": (r) => r.fulfill({ status: 200, body: edit((j) => { j.them.name = "Red Foxes"; return j; }) }),
    "the OLD shape with ids and cutoff": (r) => r.fulfill({ status: 200, body: edit((j) => ({ ...j, target_series_id: "900001", as_of: { cutoff_utc: "2031-08-17T21:00:00Z" }, us: { team_id: "79", maps: j.us.maps }, them: { team_id: "97", maps: j.them.maps } })) }),
    "a nested object in a cell": (r) => r.fulfill({ status: 200, body: edit((j) => { firstUs(j).rate = { pct: 50 }; return j; }) }),
    "a nested extra field in a cell": (r) => r.fulfill({ status: 200, body: edit((j) => { firstUs(j).date = "2031-08-01"; return j; }) }),
    "a nested field two levels down": (r) => r.fulfill({ status: 200, body: edit((j) => { firstUs(j).games = { n: 4, by: { date: "x" } }; return j; }) }),
    "a list under a map": (r) => r.fulfill({ status: 200, body: edit((j) => { j.us.maps[Object.keys(j.us.maps)[0]] = [{ games: 1, rate: 50 }]; return j; }) }),
    "a map the context does not have": (r) => r.fulfill({ status: 200, body: edit((j) => { j.us.maps.nowhere = { games: 1, rate: 50 }; return j; }) }),
    "two spellings of one map": (r) => r.fulfill({ status: 200, body: edit((j) => { const k = Object.keys(j.us.maps)[0]; j.us.maps[k.toUpperCase()] = j.us.maps[k]; return j; }) }),
    "a rate without its count": (r) => r.fulfill({ status: 200, body: edit((j) => { delete firstUs(j).games; return j; }) }),
    "a negative count": (r) => r.fulfill({ status: 200, body: edit((j) => { firstUs(j).games = -2; return j; }) }),
    "a rate for zero games": (r) => r.fulfill({ status: 200, body: edit((j) => { j.them.maps[Object.keys(j.them.maps)[0]] = { games: 0, rate: 33 }; return j; }) }),
    "the DETAILED body served as the summary": (r) => r.fulfill({ status: 200, body: detailBody }),
  };
  for (const [name, handler] of Object.entries(modes)) {
    await reset();
    const f = await fresh();
    let n = 0;
    await f.p.route(`**/${A}/match_record_summary.json`, (r) => { n++; return n === 1 ? handler(r) : r.continue(); });
    await f.open(`?slot=${A}`);
    await f.p.waitForSelector('[data-part="notice"]');
    const tn = await text(f.p);
    if (!new RegExp(`${A}/match_record_summary\\.json`).test(tn)) bad(name, `the notice does not name the file: ${tn.slice(0, 100)}`);
    if (await f.p.$('[data-part="summary"]')) bad(name, "a table is shown for a failed load");
    if (/\d+% map wins/.test(tn)) bad(name, "a rate on a failed page");
    if (DETAIL_WORDS.test(tn) || leaks(tn.replace(/match_record_summary/g, "")).length) bad(name, `detail or identifier words on the failed page: ${tn.slice(0, 100)}`);
    const before = n;
    await f.p.dblclick('[data-part="notice"] button');
    await f.p.waitForSelector('[data-part="summary"]');
    if (n !== before + 1) bad(name, `Try again made ${n - before} requests, not 1`);
    const rowsAfter = await f.p.$$eval("[data-map]", (els) => els.map((e) => e.dataset.map));
    if (rowsAfter.join() !== mapsA.join()) bad(name, `after the retry the rows are ${rowsAfter}`);
    // the injected bodies are the test's own, so the response scan is skipped for the one answer it replaced; addresses, assets and
    // the never-asked-for rule still hold, also while failing
    clean(name, f, { skipBodies: true });
    if (f.seen.some((u) => /match_record\.json|match_prep|matches\.json/.test(u.pathname))) bad(name, "a fallback to the detail, a prep or a matches file");
    await f.p.unroute(`**/${A}/match_record_summary.json`);
    await f.ctx.close();
  }
  const log3 = await serverLog();
  if (log3.some((l) => /match_record\.json|match_prep|matches\.json/.test(l))) bad("failures", "the server saw the detailed record, a prep or a matches file asked for");

  // ---- 3b. the same map in another case is read as that map (normalised), and shows once
  {
    await reset();
    const f = await fresh();
    await f.p.route(`**/${A}/match_record_summary.json`, (r) => r.fulfill({ status: 200, body: edit((j) => { const k = Object.keys(j.us.maps)[0]; j.us[`maps`] = { [k.toUpperCase()]: j.us.maps[k] }; return j; }) }));
    await f.open(`?slot=${A}`);
    await f.p.waitForSelector('[data-part="summary"]');
    const us0 = await f.p.$eval(`[data-map="${mapsA[0]}"] [data-side="us"]`, (e) => e.textContent);
    if (us0 !== "50% map wins, 4 games") bad("case", `an upper-case map name was not read as ${mapsA[0]}: ${us0}`);
    await f.ctx.close();
  }

  // ---- 4. a late answer for A never shows under B (switch while a retry is pending), and A to B to A
  await reset();
  {
    const f = await fresh();
    let release;
    const gate = new Promise((r) => (release = r));
    let n = 0;
    await f.p.route(`**/${A}/match_record_summary.json`, async (r) => { n++; if (n === 1) return r.fulfill({ status: 500, body: "x" }); await gate; return r.continue(); });
    await f.open(`?slot=${A}`);
    await f.p.waitForSelector('[data-part="notice"]');
    await f.p.click('[data-part="notice"] button');
    await f.p.click(`a[href="?slot=${B}"]`);
    await f.p.waitForSelector(`[data-slot="${B}"] [data-part="summary"]`);
    const bText = await f.p.$eval(`[data-slot="${B}"]`, (e) => e.innerText);
    release();
    await f.p.waitForTimeout(500);
    const after = await f.p.$eval(`[data-slot="${B}"]`, (e) => e.innerText);
    if (after !== bText) bad("late answer", "B's table changed when A's late answer arrived");
    if (await f.p.$(`[data-slot="${A}"]`)) bad("late answer", "the screen shows A while B was chosen");
    await f.p.goBack();
    await f.p.waitForSelector(`[data-slot="${A}"] [data-part="summary"]`);
    clean("late answer", f);
    notes.push("late answer: A's answer arrived after B was chosen, B unchanged, A ready after Back");
    await f.p.unroute(`**/${A}/match_record_summary.json`);
    await f.ctx.close();
  }
  // B's file served at A's address: refused when B has a map A does not (the maps are the only thing that can tell), read as A's when the
  // map lists are the same: the body has no id by design, so that case cannot be told apart. Recorded, not hidden.
  {
    const f = await fresh();
    const bBody = await (await page.request.get(`${HOST}/data/${B}/match_record_summary.json`)).text();
    await f.p.route(`**/${A}/match_record_summary.json`, (r) => r.fulfill({ status: 200, body: bBody }));
    await f.open(`?slot=${A}`);
    await f.p.waitForSelector('[data-part="notice"]');
    if (await f.p.$('[data-part="summary"]')) bad("swapped file", "another context's file with other maps was shown");
    notes.push("BOUNDARY: another context's file at this context's address is refused only when its maps differ; with the same map list it would be read as this context's (the body has no id by design). Only a public addressing scheme decided by the owner can bind a file to its context.");
    await f.ctx.close();
  }

  // ---- 5. assets: what the built summary path contains (and a negative control that must be flagged)
  const files = await (async () => {
    const ctx = await browser.newContext(); const p = await ctx.newPage();
    const out = {};
    for (const name of ["index.html", "control.html"]) {
      const html = await (await p.request.get(`${HOST}/${name}`)).text();
      const srcs = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.js)"/g)].map((m) => m[1].slice(1));
      out[name] = { srcs, code: await Promise.all(srcs.map(async (s) => ({ s, t: await (await p.request.get(`${HOST}${s}`)).text() }))) };
    }
    await ctx.close();
    return out;
  })();
  const APP = (f) => f.code.filter((x) => /(preview|control)-/.test(x.s));
  const FORBIDDEN = [/match_record\.json/, /left_out/, /lineup/, /"five"|\.five\b/, /players?\b.*agent|agent.*players?\b/i, /match_prep/, /matches\.json/, /target_series_id|cutoff_utc|as_of|team_id/];
  for (const x of files["index.html"].code) {
    for (const re of FORBIDDEN) if ((/(preview)-/.test(x.s) || /match_record\.json/.test(String(re))) && re.test(x.t)) bad("assets", `${x.s} contains ${re}`);
  }
  if (!files["index.html"].code.some((x) => /match_record_summary\.json/.test(x.t))) bad("assets", "the summary file name is not in the built path (the scan would prove nothing)");
  const controlHits = APP(files["control.html"]).filter((x) => /match_record\.json/.test(x.t) && /five/.test(x.t));
  if (!controlHits.length) bad("negative control", "the control bundle was NOT flagged by the asset scan");
  // the asset scan must also flag an identifier-bearing reader: the control bundle holds the DETAILED reader that names team ids and cutoffs
  if (!APP(files["control.html"]).some((x) => /target_series_id|cutoff_utc|team_id|as_of/.test(x.t))) notes.push("note: the control bundle does not contain id/cutoff words (the id scan is proven by the scanner controls above)");
  notes.push(`assets: preview ${files["index.html"].srcs.join(", ")}; control flagged by the scan: ${controlHits.length > 0}`);

  // ---- 6. negative control in the browser: the control page asks for the detail and shows a name; the checks must see it
  await reset();
  {
    const f = await fresh("control.html");
    await f.p.route("**/match_record.json", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ them: { games: [{ five: [{ name: "Synthetic player omen" }] }] } }) }));
    await f.open(`?slot=${A}`);
    await f.p.waitForSelector('[data-part="leak"]');
    const lt = await text(f.p);
    const askedDetail = f.seen.some((u) => /match_record\.json$/.test(u.pathname));
    const bodyFlag = f.bodies.some((b) => DETAIL_WORDS.test(b.text));
    if (!askedDetail) bad("negative control", "the network check did not see the control's request for the detailed record");
    if (!bodyFlag) bad("negative control", "the response scan did not flag the control's detailed response");
    if (!DETAIL_WORDS.test(lt)) bad("negative control", "the page scan did not flag the control's player name");
    // the control's detailed request is answered by the test (page.route), so it never reaches the server: the browser-side network log is the proof
    notes.push(`negative control: network ${askedDetail}, response scan ${bodyFlag}, page scan ${DETAIL_WORDS.test(lt)}`);
    await f.ctx.close();
  }

  } catch (e) {
    problems.push(`CRASH ${String(e.message).split("\n")[0]} at ${String(e.stack).split("\n").find((l) => /<anonymous>:\d+/.test(l))}`);
  }
  return JSON.stringify({ problems, notes }, null, 1);
}
