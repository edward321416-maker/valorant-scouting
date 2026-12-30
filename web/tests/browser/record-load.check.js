// Check of the separate load of match_record.json in a real browser, over the dev server with a made-up folder that holds
// SYNTHETIC records (node web/tests/browser/made-up.mjs <dir>; node web/tests/browser/made-up-record.mjs <dir>;
// PREP_DATA_DIR=<dir> npm run dev). It changes no screen: it imports the page's own modules (the transport, the reader and the
// state of src/path/) and drives them with the browser's real fetch, while page.route blocks, fails, cuts, swaps or holds the
// answer of **/prep-data/<id>/match_record.json. Cases:
//  - one failed load each: 404, 500, aborted, HTML with status 200, empty body, invalid JSON, a record of another match, of
//    another cutoff, another kind, schema_version 2, four players in a five, a score that is not whole, games not a list, sides
//    swapped; each says the file and the cause in the words of the other loads
//  - a failure is not kept: a press asks again (one press, one request; a press while waiting asks for nothing), and a good
//    answer then shows; a ready record is not asked for again
//  - loadMatch of the same match still resolves with the record blocked, and asks for no record
//  - a switch of match while an answer is held: the late answer fills its own match only, and never the other
//  - no uncaught error or console error on the page
// Prints the problems; an empty list is a pass. It is a Playwright function `async (page) => ...` (see steps-nav.check.js).
// Set globalThis.PATH_BASE to the page's address. No data is in this file.
async (page) => {
  const BASE = globalThis.PATH_BASE ?? "http://127.0.0.1:5199";
  const problems = [];
  const bad = (what, detail) => problems.push(`${what}: ${detail}`);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${BASE}/path.html`, { waitUntil: "networkidle" });
  const list = await page.evaluate(async () => (await (await fetch("/prep-data/matches.json")).json()).map((x) => x.series));
  if (list.length < 2) return { problems: ["need two made-up matches"], cases: 0 };
  const [A, B] = list;

  // A fresh store per case, over the page's own transport and the real fetch.
  const setup = `
    const { createRecordStore } = await import("/src/path/recordStore.ts");
    const { recordFetcher } = await import("/src/path/recordFetch.ts");
    const { fileUrl, getJson } = await import("/src/prep/files.ts");
    const mk = () => createRecordStore(recordFetcher((u) => fetch(u), fileUrl));
    const prepOf = (s) => getJson(s + "/match_prep.json");
    const settle = () => new Promise((r) => setTimeout(r, 150));
  `;
  const run = (body, args) => page.evaluate(`(async (args) => { ${setup} ${body} })(${JSON.stringify(args ?? null)})`);
  const rawOf = async (series) => (await page.request.get(`${BASE}/prep-data/${series}/match_record.json`)).json();
  const goodA = await rawOf(A);
  const goodB = await rawOf(B);
  const urlOf = (s) => `**/prep-data/${s}/match_record.json`;
  const json = (o) => ({ status: 200, contentType: "application/json", body: JSON.stringify(o) });
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const edit = (f) => { const o = clone(goodA); f(o); return json(o); };

  // 1. Each broken answer is one failed load, with the cause in words.
  const broken = {
    "404": [(r) => r.fulfill({ status: 404, body: "not found" }), `404: ${A}/match_record.json`],
    "500": [(r) => r.fulfill({ status: 500, body: "boom" }), `500: ${A}/match_record.json`],
    "aborted": [(r) => r.abort(), `No answer: ${A}/match_record.json`],
    "html 200": [(r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>x</title>" }), `Not readable: ${A}/match_record.json`],
    "empty body": [(r) => r.fulfill({ status: 200, body: "" }), `Not readable: ${A}/match_record.json`],
    "invalid json": [(r) => r.fulfill({ status: 200, body: '{"kind":' }), `Not readable: ${A}/match_record.json`],
    "another match's record": [(r) => r.fulfill(json(goodB)), `Not readable: ${A}/match_record.json`],
    "another cutoff": [(r) => r.fulfill(edit((o) => { o.as_of.cutoff_utc = "2031-01-01T00:00:00.000Z"; })), `Not readable: ${A}/match_record.json`],
    "another kind": [(r) => r.fulfill(edit((o) => { o.kind = "match_path"; })), `Not readable: ${A}/match_record.json`],
    "schema_version 2": [(r) => r.fulfill(edit((o) => { o.schema_version = 2; })), `Not readable: ${A}/match_record.json`],
    "four in a five": [(r) => r.fulfill(edit((o) => { o.us.games[0].five.pop(); })), `Not readable: ${A}/match_record.json`],
    "score not whole": [(r) => r.fulfill(edit((o) => { o.them.games[0].score = [13.5, 9]; })), `Not readable: ${A}/match_record.json`],
    "games not a list": [(r) => r.fulfill(edit((o) => { o.us.games = {}; })), `Not readable: ${A}/match_record.json`],
    "sides swapped": [(r) => r.fulfill(edit((o) => { [o.us, o.them] = [o.them, o.us]; })), `Not readable: ${A}/match_record.json`],
  };
  let cases = 0;
  for (const [name, [handler, message]] of Object.entries(broken)) {
    cases++;
    const asked = [];
    await page.route(urlOf(A), (r) => { asked.push(r.request().url()); return handler(r); });
    const got = await run(`const s = mk(); const p = await prepOf(args); s.request(args, p); await settle(); return s.get(args);`, A);
    await page.unroute(urlOf(A));
    if (got.phase !== "failed" || got.error !== message) bad(`broken: ${name}`, JSON.stringify(got));
    if (asked.length !== 1) bad(`broken: ${name}`, `asked ${asked.length} times`);
    if (JSON.stringify(got).includes("games")) bad(`broken: ${name}`, "the failed state carries record words");
  }

  // 2. Retry recovery: fail N times, then serve the good file. One press, one request; a press while waiting asks for nothing.
  for (const fails of [1, 2]) {
    cases++;
    let n = 0;
    let hold = null;
    await page.route(urlOf(A), async (r) => {
      n++;
      if (n <= fails) return r.fulfill({ status: 503, body: "later" });
      if (n === fails + 1) await new Promise((ok) => (hold = ok)); // the good answer is slow: presses meanwhile
      return r.fulfill(json(goodA));
    });
    const r = await page.evaluate(`(async () => { ${setup}
      const s = mk(); const p = await prepOf(${JSON.stringify(A)}); const log = [];
      s.request(${JSON.stringify(A)}, p); await settle(); log.push(s.get(${JSON.stringify(A)}));
      for (let i = 1; i < ${fails}; i++) { s.retry(${JSON.stringify(A)}, p); await settle(); log.push(s.get(${JSON.stringify(A)})); }
      s.retry(${JSON.stringify(A)}, p); log.push(s.get(${JSON.stringify(A)}));
      s.retry(${JSON.stringify(A)}, p); s.retry(${JSON.stringify(A)}, p); // pressed while waiting
      return log;
    })()`);
    await page.waitForTimeout(200);
    if (n !== fails + 1) bad(`retry ${fails}`, `${n} requests before the good answer (expected ${fails + 1}: one per press)`);
    if (!r.slice(0, fails).every((x) => x.phase === "failed" && x.error === `503: ${A}/match_record.json`)) bad(`retry ${fails}`, JSON.stringify(r));
    if (r[fails].phase !== "loading") bad(`retry ${fails}`, `not loading while waiting: ${JSON.stringify(r[fails])}`);
    hold?.();
    await page.waitForTimeout(300);
    await page.unroute(urlOf(A));
    if (n !== fails + 1) bad(`retry ${fails}`, `presses while waiting asked again (${n})`);
  }

  // A ready record is kept and not asked for again; a failure is asked for on every visit.
  cases++;
  {
    let n = 0;
    await page.route(urlOf(A), (r) => { n++; return r.fulfill(json(goodA)); });
    const got = await run(`const s = mk(); const p = await prepOf(args); s.request(args, p); await settle(); s.request(args, p); s.retry(args, p); await settle(); return s.get(args).phase;`, A);
    await page.unroute(urlOf(A));
    if (got !== "ready" || n !== 1) bad("ready record kept", `${got}, ${n} requests`);
  }
  cases++;
  {
    let n = 0;
    await page.route(urlOf(A), (r) => { n++; return r.fulfill({ status: 404, body: "x" }); });
    await run(`const s = mk(); const p = await prepOf(args); s.request(args, p); await settle(); s.request(args, p); await settle(); s.request(args, p); await settle();`, A);
    await page.unroute(urlOf(A));
    if (n !== 3) bad("failure not cached", `${n} requests for 3 visits`);
  }

  // 3. The rest of the match still loads with the record blocked, and asks for no record.
  cases++;
  {
    const asked = [];
    page.on("request", (q) => /match_record\.json/.test(q.url()) && asked.push(q.url()));
    await page.route(urlOf(A), (r) => r.abort());
    const ok = await page.evaluate(`(async () => { const { loadMatch } = await import("/src/path/load.ts"); const m = await loadMatch(${JSON.stringify(A)}); return !!m.prep && Array.isArray(m.habits); })()`);
    await page.unroute(urlOf(A));
    if (!ok) bad("loadMatch with the record blocked", "did not resolve");
    if (asked.length) bad("loadMatch", `asked for the record: ${asked.join(", ")}`);
  }

  // 4. Switch of match while an answer is held.
  cases++;
  {
    let release = null;
    await page.route(urlOf(A), async (r) => { await new Promise((ok) => (release = ok)); return r.fulfill(json(goodA)); });
    const r = await page.evaluate(`(async () => { ${setup}
      const s = mk(); const [A, B] = ${JSON.stringify([A, B])}; const pa = await prepOf(A); const pb = await prepOf(B);
      s.request(A, pa); s.request(B, pb); await settle();
      return { a: s.get(A).phase, b: s.get(B).phase, bId: s.get(B).record?.target_series_id };
    })()`);
    if (r.a !== "loading" || r.b !== "ready" || r.bId !== B) bad("switch: while A is held", JSON.stringify(r));
    release?.();
    await page.waitForTimeout(250);
    await page.unroute(urlOf(A));
  }
  cases++;
  {
    // The answer for A is B's file (served under A's address): refused, and B is untouched.
    await page.route(urlOf(A), (r) => r.fulfill(json(goodB)));
    const r = await run(`const s = mk(); const [A, B] = args; const pa = await prepOf(A); const pb = await prepOf(B);
      s.request(B, pb); s.request(A, pa); await settle(); return { a: s.get(A), b: s.get(B).record?.target_series_id };`, [A, B]);
    await page.unroute(urlOf(A));
    if (r.a.phase !== "failed" || r.b !== B) bad("switch: B's file for A", JSON.stringify(r));
  }

  // 5. The singleton wired in load.ts reads a real record from the real server.
  cases++;
  {
    const r = await page.evaluate(`(async () => { const { recordStore } = await import("/src/path/load.ts"); const { getJson } = await import("/src/prep/files.ts");
      const p = await getJson(${JSON.stringify(A)} + "/match_prep.json"); recordStore.request(${JSON.stringify(A)}, p);
      await new Promise((r) => setTimeout(r, 400)); const s = recordStore.get(${JSON.stringify(A)}); return { phase: s.phase, id: s.record?.target_series_id }; })()`);
    if (r.phase !== "ready" || r.id !== A) bad("the page's own store", JSON.stringify(r));
  }

  if (errors.length) bad("page errors", errors.slice(0, 3).join(" | "));
  return { problems, cases };
}
