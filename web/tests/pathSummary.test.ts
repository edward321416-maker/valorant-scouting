import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LoadError } from "../src/prep/loadState.ts";
import { readRecordSummary, summaryOn, SUMMARY_FILE } from "../src/path/summary.ts";
import { sideRoundsShare } from "../src/path/sideRounds.ts";
import { adaptSummary } from "../src/path/summaryRecord.ts";
import { summaryFetcher } from "../src/path/summaryFetch.ts";
import { createSummaryStore, summaryNotice } from "../src/path/summaryStore.ts";
import { syntheticSummary } from "./summary-fixture.ts";
import { syntheticRecord } from "./record-fixture.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { madeUp } from "./browser/made-up.mjs";

// Legacy summaries contain only rates and games. The optional composition field is tested below. No id, cutoff, date, team or
// name. PROVISIONAL fixture name and fields. All data here is invented.
const ctx = { maps: [{ map: "ascent" }, { map: "bind" }, { map: "haven" }, { map: "lotus" }] };
const good = (over: Record<string, unknown> = {}) => syntheticSummary(ctx, over);
const read = (raw: unknown) => readRecordSummary(raw, "slot-1", ctx);

test("a summary is read; no entry is 'not known', an explicit zero is 'no games' with no rate, never the same", () => {
  const s = read(good());
  assert.deepEqual(summaryOn(s.us, "ascent"), { games: 4, rate: 50, known: true });
  const zero = read(good({ them: { maps: { bind: { games: 3, rate: 0 } } } }));
  assert.deepEqual(summaryOn(zero.them, "bind"), { games: 3, rate: 0, known: true });
  assert.deepEqual(summaryOn(s.us, "haven"), { games: 0, rate: null, known: true }); // explicit zero: counted, none played
  assert.deepEqual(summaryOn(s.them, "bind"), { games: 0, rate: null, known: false }); // no entry at all: unknown, not "did not play"
  assert.deepEqual(summaryOn(s.them, "nowhere"), { games: 0, rate: null, known: false });
  assert.equal(read(good({ us: { maps: {} }, them: { maps: {} } })).us.maps.ascent, undefined);
  assert.equal(summaryOn(read(good({ us: { maps: {} }, them: { maps: {} } })).us, "ascent").known, false, "missing rows are unknown, whole file");
});

test("map names are compared in lower case: an upper-case name is that map, shown once; two spellings of one map are refused", () => {
  const s = read(good({ us: { maps: { ASCENT: { games: 4, rate: 50 } } } }));
  assert.deepEqual(summaryOn(s.us, "ascent"), { games: 4, rate: 50, known: true });
  assert.deepEqual(summaryOn(s.us, "Ascent"), { games: 4, rate: 50, known: true });
  assert.deepEqual(Object.keys(s.us.maps), ["ascent"]);
  assert.throws(() => read(good({ us: { maps: { ascent: { games: 2, rate: 50 }, Ascent: { games: 2, rate: 50 } } } })), LoadError);
});

const cellOf = (c: unknown) => good({ us: { maps: { ascent: c } } });
const rejected: [string, unknown][] = [
  ["extra top-level field", good({ games: [] })],
  ["extra top-level, a detail name", good({ left_out: {} })],
  ["a series id at the top", good({ target_series_id: "900001" })],
  ["a cutoff (as_of)", good({ as_of: { cutoff_utc: "2026-01-10T00:00:00Z" } })],
  ["a cutoff as a plain field", good({ cutoff_utc: "2026-01-10T00:00:00Z" })],
  ["a date at the top", good({ generated: "2026-01-09" })],
  ["a team id in a side", good({ us: { team_id: "t1", maps: {} } })],
  ["a team name in a side", good({ them: { name: "Foxes", maps: {} } })],
  ["the whole OLD shape (ids and cutoff)", good({ target_series_id: "900001", as_of: { cutoff_utc: "2026-01-10T00:00:00Z" }, us: { team_id: "t1", maps: {} }, them: { team_id: "t2", maps: {} } })],
  ["extra field in a side", good({ us: { maps: {}, lineup: null } })],
  ["players in a side", good({ us: { maps: {}, players: [{ id: "x", name: "N" }] } })],
  ["a side without maps", good({ us: {} })],
  ["a side as a list", good({ us: [] })],
  ["extra field in a map cell", cellOf({ games: 2, rate: 50, won: 1 })],
  ["a date in a map cell", cellOf({ games: 2, rate: 50, date: "2026-01-05" })],
  ["an id in a map cell", cellOf({ games: 2, rate: 50, series_id: "800001" })],
  ["a nested object in a cell", cellOf({ games: 2, rate: { pct: 50 } })],
  ["a nested object two levels down", cellOf({ games: { n: 2, by: { date: "2026-01-05" } }, rate: 50 })],
  ["a nested array in a cell", cellOf({ games: [1, 2], rate: 50 })],
  ["a nested list of games under a map", cellOf([{ score: [13, 9] }])],
  ["rate without its count", cellOf({ rate: 50 })],
  ["count without its rate (games > 0)", cellOf({ games: 3 })],
  ["count with a null rate (games > 0)", cellOf({ games: 3, rate: null })],
  ["a rate for zero games", cellOf({ games: 0, rate: 50 })],
  ["zero games without the null rate", cellOf({ games: 0 })],
  ["impossible win fraction", cellOf({ games: 3, rate: 60 })],
  ["negative games", cellOf({ games: -1, rate: 50 })],
  ["negative rate", cellOf({ games: 2, rate: -5 })],
  ["rate over 100", cellOf({ games: 2, rate: 101 })],
  ["fractional rate", cellOf({ games: 2, rate: 55.5 })],
  ["fractional games", cellOf({ games: 2.5, rate: 55 })],
  ["games absurdly large", cellOf({ games: 100000, rate: 55 })],
  ["rate as text", cellOf({ games: 2, rate: "55" })],
  ["games as text", cellOf({ games: "2", rate: 55 })],
  ["NaN rate", cellOf({ games: 2, rate: Number.NaN })],
  ["null cell", cellOf(null)],
  ["a map the context does not have", good({ us: { maps: { nowhere: { games: 1, rate: 50 } } } })],
  ["maps is a list", good({ us: { maps: [] } })],
  ["wrong kind", good({ kind: "match_record" })],
  ["schema_version 2", good({ schema_version: 2 })],
  ["the detailed record's own shape", { schema_version: 1, kind: "match_record", target_series_id: "900001", as_of: { cutoff_utc: "x" }, us: { team_id: "1", left_out: {}, lineup: null, games: [] }, them: { team_id: "2", left_out: {}, lineup: null, games: [] } }],
  ["not an object", "x"],
  ["null", null],
  ["a list", []],
];
for (const [name, raw] of rejected) {
  test(`rejected: ${name}`, () => {
    assert.throws(() => read(raw), (e: unknown) => e instanceof LoadError && e.message.includes(`slot-1/${SUMMARY_FILE}`));
  });
}

test("a field missing at the top level is rejected too", () => {
  for (const key of ["schema_version", "kind", "us", "them"]) {
    const o: Record<string, unknown> = { ...good() };
    delete o[key];
    assert.throws(() => read(o), (e: unknown) => e instanceof LoadError);
  }
});

test("the made-up matches' own map lists give readable summaries, and the file holds no id, cutoff, date or name", () => {
  const all: { entry: { series: string }; files: Record<string, any> }[] = madeUp();
  assert.ok(all.length > 3);
  for (const { files } of all) {
    const c = { maps: files["match_prep.json"].maps as { map: string }[] };
    const raw = syntheticSummary(c);
    read2(raw, c);
    const text = JSON.stringify(raw);
    assert.ok(!/\d{5,}|\d{4}-\d{2}-\d{2}|series|cutoff|team|as_of/i.test(text), text.slice(0, 120));
  }
});
const read2 = (raw: unknown, c: { maps: { map: string }[] }) => readRecordSummary(raw, "slot-1", c);

// ---- what the path asks for

async function fails(p: Promise<unknown>, re: RegExp): Promise<void> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof LoadError && re.test(e.message), String(e));
    return;
  }
  assert.ok(false, "did not fail");
}
const url = (n: string) => `https://x.test/data/${n}`;
function fakeFetch(answers: (() => Response | Promise<Response>)[]) {
  const asked: string[] = [];
  let i = 0;
  const f = (u: string) => {
    asked.push(u);
    const a = answers[Math.min(i++, answers.length - 1)]!;
    return Promise.resolve(a());
  };
  return { f, asked };
}
const json = (v: unknown, status = 200) => () => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });

test("the fetcher asks for the summary file only, and says what went wrong in the words of the other loads", async () => {
  const net = fakeFetch([json(good())]);
  const raw = await summaryFetcher(net.f, url)("slot-1");
  assert.equal(read(raw).kind, "match_record_summary");
  assert.deepEqual(net.asked, [`https://x.test/data/slot-1/${SUMMARY_FILE}`]);
  await fails(summaryFetcher(() => Promise.reject(new Error("x")), url)("slot-1"), /match_record_summary/);
  await fails(summaryFetcher(() => Promise.resolve(new Response("nope", { status: 404 })), url)("slot-1"), /match_record_summary/);
  await fails(summaryFetcher(() => Promise.resolve(new Response("<html>", { status: 200 })), url)("slot-1"), /match_record_summary/);
});

test("a key with a path, a query or a fragment is refused before any request: no address can be made from it", async () => {
  for (const key of ["", "..", "../x", "a/b", "a?x=1", "a#b", "a b", "a%2Fb", "x".repeat(65), "slot-1/../slot-2"]) {
    const net = fakeFetch([json(good())]);
    await fails(summaryFetcher(net.f, url)(key), /match_record_summary/);
    assert.deepEqual(net.asked, [], JSON.stringify(key));
  }
});

test("every address the path makes is the key and the summary file name, with no query and no id of a match", async () => {
  const net = fakeFetch([json(good())]);
  const store = createSummaryStore(summaryFetcher(net.f, url));
  store.request("slot-1", ctx);
  await tick();
  assert.deepEqual(net.asked, [`https://x.test/data/slot-1/${SUMMARY_FILE}`]);
  assert.ok(!net.asked.some((u) => /\?|#|\d{5,}/.test(u)));
});

const tick = () => new Promise((r) => setTimeout(r, 0));
test("store: failure then retry asks again once; a good answer is kept; failures are not kept; no other file is ever asked for", async () => {
  const net = fakeFetch([json({}, 500), json(good({ extra: 1 })), json(good())]);
  const store = createSummaryStore(summaryFetcher(net.f, url));
  store.request("slot-1", ctx);
  await tick();
  assert.equal(store.get("slot-1").phase, "failed");
  store.retry("slot-1", ctx);
  store.retry("slot-1", ctx); // while awaited or failed again: the second press must not make a second request
  await tick();
  assert.equal(store.get("slot-1").phase, "failed"); // an answer with an extra field is a failed load
  assert.ok(/match_record_summary/.test((store.get("slot-1") as { error: string }).error));
  const asked = net.asked.length;
  store.retry("slot-1", ctx);
  await tick();
  assert.equal(store.get("slot-1").phase, "ready");
  store.request("slot-1", ctx);
  store.retry("slot-1", ctx);
  await tick();
  assert.equal(net.asked.length, asked + 1, "a ready summary is not asked for again");
  assert.ok(net.asked.every((u) => u.endsWith(`/slot-1/${SUMMARY_FILE}`)), net.asked.join(" "));
  assert.equal(summaryNotice(store.get("slot-1")), null);
});

test("store: a failed answer never falls back to another file: the failure stays a failure, and only this file is asked for again", async () => {
  const net = fakeFetch([json({}, 404), json({}, 404)]);
  const store = createSummaryStore(summaryFetcher(net.f, url));
  store.request("slot-1", ctx);
  await tick();
  store.retry("slot-1", ctx);
  await tick();
  assert.equal(store.get("slot-1").phase, "failed");
  assert.ok(net.asked.every((u) => u === `https://x.test/data/slot-1/${SUMMARY_FILE}`), net.asked.join(" "));
});

test("store: a late answer for another key never lands under this one, in either order, and A to B to A keeps each", async () => {
  const gates: { url: string; ok: (r: Response) => void }[] = [];
  const f = (u: string) => new Promise<Response>((ok) => gates.push({ url: u, ok }));
  const store = createSummaryStore(summaryFetcher(f, url));
  const a = ctx;
  const b = { maps: [{ map: "ascent" }] };
  store.request("slot-1", a);
  store.request("slot-2", b);
  // B answers first, then A's late answer arrives: each lands under its own key only
  gates[1]!.ok(new Response(JSON.stringify(syntheticSummary(b)), { status: 200 }));
  await tick();
  assert.equal(store.get("slot-2").phase, "ready");
  assert.equal(store.get("slot-1").phase, "loading");
  gates[0]!.ok(new Response(JSON.stringify(good()), { status: 200 }));
  await tick();
  assert.equal(store.get("slot-1").phase, "ready");
  const one = store.get("slot-1");
  const two = store.get("slot-2");
  assert.ok(one.phase === "ready" && two.phase === "ready" && one.summary !== two.summary);
  // A -> B -> A again: nothing is asked for again, each keeps its own
  store.request("slot-1", a);
  store.request("slot-2", b);
  store.request("slot-1", a);
  assert.equal(gates.length, 2);
  assert.equal(store.get("slot-1"), one);
});

test("store: a retry of A pending while B is chosen, answered late and wrong, never touches B; a stale failure never replaces a newer good answer", async () => {
  const gates: { ok: (r: Response) => void }[] = [];
  const f = () => new Promise<Response>((ok) => gates.push({ ok }));
  const store = createSummaryStore(summaryFetcher(f, url));
  store.request("slot-1", ctx);
  gates[0]!.ok(new Response("boom", { status: 500 }));
  await tick();
  store.retry("slot-1", ctx); // attempt 2 pending
  store.request("slot-2", ctx);
  gates[2]!.ok(new Response(JSON.stringify(good()), { status: 200 }));
  await tick();
  assert.equal(store.get("slot-2").phase, "ready");
  gates[1]!.ok(new Response("late failure", { status: 500 }));
  await tick();
  assert.equal(store.get("slot-2").phase, "ready", "B untouched");
  assert.equal(store.get("slot-1").phase, "failed");
});

test("store: the same key asked for again with a ready answer does not change the answer a screen already shows", async () => {
  const net = fakeFetch([json(good()), json(good({ us: { maps: {} } }))]);
  const store = createSummaryStore(summaryFetcher(net.f, url));
  store.request("slot-1", ctx);
  await tick();
  const first = store.get("slot-1");
  store.request("slot-1", ctx);
  await tick();
  assert.equal(store.get("slot-1"), first);
  assert.equal(net.asked.length, 1);
});

// ---- no detail, anywhere in this path

const PATH_DIR = new URL("../src/path/", import.meta.url);
const SOURCES = ["summary.ts", "summaryFetch.ts", "summaryStore.ts", "useSummary.ts", "sideRounds.ts", "roundRules.ts"];
/** The detail the path must not touch: its file, its readers and fetchers, the load of the whole match, and its field names. */
const DETAIL = [/match_record\.json/, /from "\.\/record(Fetch|Store)?\.ts"/, /from "\.\/load\.ts"/, /\bfive\b/, /\blineup\b/, /\bleft_out\b/, /\bplayers?\b/, /\bagent\b/, /\bopponent\b/, /\bgames:\s*\[/];
const hits = (src: string) => DETAIL.filter((re) => re.test(src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""))).map(String);

test("the summary sources never name the detailed record, its readers, or any per-game or player field", () => {
  for (const f of SOURCES) assert.deepEqual(hits(readFileSync(new URL(f, PATH_DIR), "utf8")), [], f);
});

test("negative control: the same scan flags the detailed record's own sources", () => {
  for (const f of ["recordFetch.ts", "record.ts", "recordStore.ts"]) assert.ok(hits(readFileSync(new URL(f, PATH_DIR), "utf8")).length > 0, `${f} was not flagged: the scan proves nothing`);
});

const KEYS = new Set(["schema_version", "kind", "us", "them", "maps", "games", "rate", ...ctx.maps.map((m) => m.map)]);
const strangeKeys = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => strangeKeys(x, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (!KEYS.has(k)) out.push(k); strangeKeys(x, out); }
  return out;
};
test("the synthetic summary holds only allowlisted keys and no id, cutoff, date or name; negative control: the synthetic detailed record is flagged", () => {
  const text = JSON.stringify(good());
  assert.deepEqual(strangeKeys(JSON.parse(text)), []);
  assert.ok(!/player|Synthetic Rivals|omen|jett|\d{5,}|\d{4}-\d{2}-\d{2}|series|cutoff|team|as_of/i.test(text));
  const detail = syntheticRecord({ as_of: { target_series_id: "900001", cutoff_utc: "2026-01-10T00:00:00Z" }, teams: { us: { team_id: "t1" }, them: { team_id: "t2" } }, maps: ctx.maps }, {});
  const dt = JSON.stringify(detail);
  assert.ok(strangeKeys(JSON.parse(dt)).length > 0, "the control record has per-game keys");
  assert.ok(/player|Synthetic Rivals|series|cutoff|team/i.test(dt), "the control record carries names and ids the scan looks for");
});

test("only opponent map cells with games can carry a catalog composition or a possible tie", () => {
  const names = ["sage", "omen", "jett", "viper", "sova"];
  const sample = (composition: unknown, games = 2) => good({ them: { maps: { bind: { games, rate: games ? 0 : null, composition } } } });
  assert.deepEqual(summaryOn(read(sample(names)).them, "bind").composition, [...names].sort());
  assert.equal(summaryOn(read(sample("tie")).them, "bind").composition, "tie");
  for (const bad of [null, ["jett", ...names.slice(1)], ["unknown", ...names.slice(1)], names.slice(1), [names], { tie: names }])
    assert.throws(() => read(sample(bad)), LoadError);
  assert.throws(() => read(sample(names, 0)), LoadError);
  assert.throws(() => read(sample("tie", 1)), LoadError);
  assert.throws(() => read(good({ us: { maps: { bind: { games: 2, rate: 0, composition: names } } } })), LoadError);
});

// ---- attack and defense rounds (optional per cell, both sides of the match). Invented numbers.

const R = { attack: { played: 26, won: 14 }, defense: { played: 22, won: 13 } };
const withRounds = (rounds: unknown, games = 2, rate: number | null = 50) => good({ us: { maps: { ascent: { games, rate, rounds } } } });

test("rounds are read next to games and rate on either side; a summary without rounds still opens", () => {
  const s = read(good({ us: { maps: { ascent: { games: 2, rate: 50, rounds: R } } }, them: { maps: { ascent: { games: 2, rate: 50, rounds: R, composition: "tie" } } } }));
  assert.deepEqual(summaryOn(s.us, "ascent"), { games: 2, rate: 50, rounds: R, known: true });
  assert.deepEqual(summaryOn(s.them, "ascent").rounds, R);
  assert.equal(summaryOn(read(good()).us, "ascent").rounds, undefined);
  assert.deepEqual(sideRoundsShare(summaryOn(s.us, "ascent").rounds, 2), {
    games: 2,
    attack: { pct: 54, won: 14, played: 26 },
    defense: { pct: 59, won: 13, played: 22 },
  });
  assert.equal(sideRoundsShare(undefined, 2), null, "no rounds: not known");
  assert.equal(sideRoundsShare(R, 0), null, "no games: no rounds, never 0%");
  assert.deepEqual(sideRoundsShare({ attack: { played: 1, won: 0 }, defense: { played: 0, won: 0 } }, 1)?.defense, { pct: null, won: 0, played: 0 });
});

const badRounds: [string, unknown, number?][] = [
  ["won greater than played", { attack: { played: 10, won: 11 }, defense: R.defense }],
  ["negative played", { attack: { played: -1, won: 0 }, defense: R.defense }],
  ["negative won", { attack: R.attack, defense: { played: 22, won: -2 } }],
  ["fractional played", { attack: { played: 26.5, won: 14 }, defense: R.defense }],
  ["fractional won", { attack: R.attack, defense: { played: 22, won: 12.5 } }],
  ["text count", { attack: { played: "26", won: 14 }, defense: R.defense }],
  ["NaN count", { attack: { played: Number.NaN, won: 14 }, defense: R.defense }],
  ["one side missing", { attack: R.attack }],
  ["an extra side", { ...R, overtime: { played: 2, won: 1 } }],
  ["an extra field in a side", { attack: { ...R.attack, pct: 54 }, defense: R.defense }],
  ["a side as a list", { attack: [26, 14], defense: R.defense }],
  ["rounds as a list", [R.attack, R.defense]],
  ["null rounds", null],
  ["fewer rounds than games", { attack: { played: 1, won: 1 }, defense: { played: 0, won: 0 } }],
  ["absurdly many rounds", { attack: { played: 400, won: 13 }, defense: R.defense }],
  ["rounds on a map with no games", R, 0],
];
for (const [name, rounds, games] of badRounds) {
  test(`rejected rounds: ${name}`, () => {
    assert.throws(() => read(withRounds(rounds, games ?? 2, games === 0 ? null : 50)), LoadError);
  });
}

test("rounds on a map with no games are refused on the opponent's side too, and composition is still only theirs", () => {
  assert.throws(() => read(good({ them: { maps: { haven: { games: 0, rate: null, rounds: R } } } })), LoadError);
  assert.throws(() => read(good({ us: { maps: { ascent: { games: 2, rate: 50, rounds: R, composition: "tie" } } } })), LoadError);
});

test("side percents round halves up: 5 of 8 is 63%, 3 of 8 is 38%", () => {
  const s = sideRoundsShare({ attack: { played: 8, won: 5 }, defense: { played: 8, won: 3 } }, 1);
  assert.equal(s?.attack.pct, 63);
  assert.equal(s?.defense.pct, 38);
  assert.equal(sideRoundsShare({ attack: { played: 3, won: 2 }, defense: { played: 3, won: 1 } }, 1)?.attack.pct, 67);
});

test("the reader compares rounds with games and rate: 13 rounds won per map won and 13 lost per map lost", () => {
  const one = (rate: number, rounds: unknown) => read(good({ us: { maps: { ascent: { games: 1, rate, rounds } } } }));
  // A one-game 100% map with zero rounds won across 13 rounds (tampered) is refused; the real shape of a 13-0 is read.
  assert.throws(() => one(100, { attack: { played: 12, won: 0 }, defense: { played: 1, won: 0 } }), LoadError);
  assert.ok(one(100, { attack: { played: 12, won: 12 }, defense: { played: 1, won: 1 } }));
  assert.throws(() => one(0, { attack: { played: 12, won: 12 }, defense: { played: 1, won: 1 } }), LoadError);
  assert.ok(one(100, { attack: { played: 49, won: 25 }, defense: { played: 49, won: 25 } }), "50-48: the longest finished game under the limit");
  assert.throws(() => one(100, { attack: { played: 50, won: 26 }, defense: { played: 50, won: 25 } }), LoadError); // 100 rounds
  // 2 of 3 maps (67%): at least 26 won and 13 lost.
  const three = (rounds: unknown) => read(good({ us: { maps: { ascent: { games: 3, rate: 67, rounds } } } }));
  assert.ok(three({ attack: { played: 30, won: 16 }, defense: { played: 26, won: 13 } }));
  assert.throws(() => three({ attack: { played: 30, won: 15 }, defense: { played: 26, won: 10 } }), LoadError); // 25 won
  assert.throws(() => three({ attack: { played: 30, won: 24 }, defense: { played: 26, won: 20 } }), LoadError); // 12 lost
});

test("the public adapter gives each team its own side rounds, and null where they are not known", () => {
  // Two clearly different teams: us 67%/63%, them 38%/33%, as invented figures.
  const us = { attack: { played: 12, won: 8 }, defense: { played: 8, won: 5 } };
  const them = { attack: { played: 8, won: 3 }, defense: { played: 12, won: 4 } };
  const record = adaptSummary(read(good({
    us: { maps: { ascent: { games: 1, rate: 100, rounds: us }, bind: { games: 2, rate: 50 }, haven: { games: 0, rate: null } } },
    them: { maps: { ascent: { games: 1, rate: 0, rounds: them }, bind: { games: 2, rate: 50 }, haven: { games: 0, rate: null } } },
  })));
  assert.deepEqual(record.us.sideRounds("ascent"), { games: 1, attack: { pct: 67, won: 8, played: 12 }, defense: { pct: 63, won: 5, played: 8 } });
  assert.deepEqual(record.them.sideRounds("ascent"), { games: 1, attack: { pct: 38, won: 3, played: 8 }, defense: { pct: 33, won: 4, played: 12 } });
  assert.deepEqual(record.us.sideRounds("Ascent"), record.us.sideRounds("ascent"), "map names in any case");
  for (const side of [record.us, record.them]) {
    assert.equal(side.sideRounds("bind"), null, "games without rounds");
    assert.equal(side.sideRounds("haven"), null, "no games");
    assert.equal(side.sideRounds("lotus"), null, "not in the file");
    assert.equal(side.sideRounds("nowhere"), null, "not a map of the match");
  }
});

test("the reader refuses rounds no finished games can have: a loss as a won map, an unfinished score, impossible sides", () => {
  const cell = (games: number, rate: number, rounds: unknown) => good({ us: { maps: { ascent: { games, rate, rounds } } } });
  const refused: [string, unknown][] = [
    ["a 13-15 loss as a 100% map", cell(1, 100, { attack: { played: 14, won: 6 }, defense: { played: 14, won: 7 } })],
    ["two won maps, 26-30 in rounds", cell(2, 100, { attack: { played: 28, won: 13 }, defense: { played: 28, won: 13 } })],
    ["14-7 in one game", cell(1, 100, { attack: { played: 12, won: 8 }, defense: { played: 9, won: 6 } })],
    ["13-7 all on attack", cell(1, 100, { attack: { played: 20, won: 13 }, defense: { played: 0, won: 0 } })],
    ["two games, one defense round", cell(2, 100, { attack: { played: 35, won: 25 }, defense: { played: 1, won: 1 } })],
  ];
  const refuses = (raw: unknown) => {
    try {
      read(raw);
      return false;
    } catch (e) {
      return e instanceof LoadError;
    }
  };
  for (const [name, raw] of refused) assert.ok(refuses(raw), name);
  assert.ok(read(cell(2, 100, { attack: { played: 24, won: 16 }, defense: { played: 16, won: 10 } })), "control");
});

/** Side rounds of one finished game for this team: every final score (overtime up to seven pairs), either starting side. */
function finishedGames() {
  const scores: [number, number][] = [];
  for (let l = 0; l <= 11; l++) scores.push([13, l], [l, 13]);
  for (let k = 12; k <= 18; k++) scores.push([k + 2, k], [k, k + 2]);
  const out: { won: boolean; rounds: { attack: { played: number; won: number }; defense: { played: number; won: number } } }[] = [];
  for (const [own, opp] of scores) {
    const total = own + opp;
    const [start, other] = total <= 24 ? [12, total - 12] : [total / 2, total / 2];
    for (const startsOnAttack of [true, false]) {
      const a = startsOnAttack ? start : other;
      const d = startsOnAttack ? other : start;
      const aw = Math.min(a, own);
      out.push({ won: own > opp, rounds: { attack: { played: a, won: aw }, defense: { played: d, won: own - aw } } });
    }
  }
  return out;
}

test("every cell of one or two finished games is read (all scores, both starting sides, overtime)", () => {
  const games = finishedGames();
  const cellOf = (list: ReturnType<typeof finishedGames>) => {
    const n = list.length;
    const wins = list.filter((g) => g.won).length;
    const add = (k: "attack" | "defense", f: "played" | "won") => list.reduce((s, g) => s + g.rounds[k][f], 0);
    const rounds = { attack: { played: add("attack", "played"), won: add("attack", "won") }, defense: { played: add("defense", "played"), won: add("defense", "won") } };
    return good({ us: { maps: { ascent: { games: n, rate: Math.floor((200 * wins + n) / (2 * n)), rounds } } } });
  };
  let read1 = 0;
  for (const g of games) { read(cellOf([g])); read1++; }
  let read2 = 0;
  for (const g of games) for (const h of games) { read(cellOf([g, h])); read2++; }
  assert.equal(read1, games.length);
  assert.equal(read2, games.length ** 2);
});

test("the reader refuses two 13-0 games with 14 attack and 12 defense rounds", () => {
  const two = (a: number) => good({ us: { maps: { ascent: { games: 2, rate: 100, rounds: { attack: { played: a, won: a }, defense: { played: 26 - a, won: 26 - a } } } } } });
  assert.throws(() => read(two(14)), LoadError);
  for (const a of [2, 13, 24]) assert.ok(read(two(a)));
});

// ---- opponent agents per map (optional, opponent only). Invented numbers.

const u = (played: number, won: number) => ({ played, won });
// Three games, two won (67%): five agents in every game won as often as the map did.
const A5 = { jett: u(3, 2), omen: u(3, 2), sage: u(3, 2), sova: u(3, 2), viper: u(3, 2) };
// Seven agents, 15 uses and 10 wins between them.
const A7 = { fade: u(1, 1), jett: u(2, 1), omen: u(3, 2), raze: u(1, 1), sage: u(3, 2), sova: u(3, 2), viper: u(2, 1) };
const A7b = { fade: u(1, 1), jett: u(1, 1), omen: u(3, 2), raze: u(1, 0), sage: u(3, 2), sova: u(3, 2), viper: u(3, 2) };
const withAgents = (agents: unknown, games = 3, extra: Record<string, unknown> = {}, rate = 67) =>
  good({ them: { maps: { bind: { games, rate, composition: ["jett", "omen", "sage", "sova", "viper"], ...extra, agents } } } });

test("agents are read next to games, rate and composition; a summary without agents still opens", () => {
  assert.deepEqual(summaryOn(read(withAgents(A5)).them, "bind").agents, A5);
  assert.equal(summaryOn(read(good()).them, "ascent").agents, undefined);
  assert.deepEqual(summaryOn(read(withAgents(A7, 3, { composition: "tie" })).them, "bind").agents, A7);
  assert.deepEqual(summaryOn(read(withAgents(A7b, 3, { composition: "tie" })).them, "bind").agents, A7b);
  // A map with no win and a map with only wins: every agent has won nothing / everything it played.
  const none = { fade: u(1, 0), jett: u(1, 0), omen: u(3, 0), raze: u(1, 0), sage: u(3, 0), sova: u(3, 0), viper: u(3, 0) };
  assert.deepEqual(summaryOn(read(withAgents(none, 3, { composition: "tie" }, 0)).them, "bind").agents, none);
  const all = { fade: u(1, 1), jett: u(1, 1), omen: u(3, 3), raze: u(1, 1), sage: u(3, 3), sova: u(3, 3), viper: u(3, 3) };
  assert.deepEqual(summaryOn(read(withAgents(all, 3, { composition: "tie" }, 100)).them, "bind").agents, all);
});

const throwsLoad = (f: () => unknown) => { try { f(); return false; } catch (e) { return e instanceof LoadError; } };
const tie = { composition: "tie" };
// Four games, one won (25%): W = 1. Six agents, 20 uses and 5 wins.
const W1 = { a: "breach", b: "fade", c: "jett", d: "omen", e: "sage", f: "sova" };
const four = (d: [number, number], e: [number, number], f: [number, number]) =>
  ({ [W1.a]: u(4, 1), [W1.b]: u(4, 1), [W1.c]: u(4, 1), [W1.d]: u(...d), [W1.e]: u(...e), [W1.f]: u(...f) });
const badAgents: [string, unknown, number?, Record<string, unknown>?, number?][] = [
  ["the old form: a plain count per agent", { jett: 3, omen: 3, sage: 3, sova: 3, viper: 3 }],
  ["a fraction in played", { ...A5, jett: u(2.5, 2) }],
  ["a fraction in won", { ...A5, jett: u(3, 1.5) }],
  ["fractions in played, the total still right", { ...A7, fade: u(1.5, 1), jett: u(1.5, 1) }, 3, tie],
  ["fractions in won, the total still right", { ...A7, fade: u(1, 0.5), jett: u(2, 1.5) }, 3, tie],
  ["an unknown agent, everything else right", { ...A7, fade: undefined, nobody: u(1, 1) }, 3, tie],
  ["zero games played", { ...A5, jett: u(0, 0), raze: u(3, 2) }],
  ["more played than games", { ...A5, jett: u(4, 2), raze: u(2, 2) }],
  ["played as a string", { ...A5, jett: { played: "3", won: 2 } }],
  ["won as a string", { ...A5, jett: { played: 3, won: "2" } }],
  ["more won than played", { ...A7, fade: u(1, 2), raze: u(1, 0) }, 3, tie],
  ["a negative won, everything else adds up", { ...Object.fromEntries([["breach", u(4, 1)], ["fade", u(4, 1)], ["jett", u(4, 1)], ["omen", u(4, 1)], ["raze", u(1, -1)], ["sage", u(2, 1)], ["sova", u(1, 1)]]) }, 4, tie, 25],
  ["a negative won", { ...A7, fade: u(1, -1), raze: u(1, 2) }, 3, tie],
  ["a third key", { ...A5, jett: { played: 3, won: 2, lost: 1 } }],
  ["a missing key", { ...A5, jett: { played: 3 } }],
  ["an array instead of the pair", { ...A5, jett: [3, 2] }],
  ["null instead of the pair", { ...A5, jett: null }],
  ["more wins than the map has (won > W), the rest still adds up", four([3, 2], [3, 0], [2, 0]), 4, tie, 25],
  ["more losses than the map has (played - won > games - W), the rest still adds up", { breach: u(4, 3), fade: u(4, 3), jett: u(4, 3), omen: u(3, 1), sage: u(3, 3), sova: u(2, 2) }, 4, tie, 75],
  ["played adds up to the wrong total", { ...A7, omen: u(2, 2) }, 3, tie],
  ["won adds up to the wrong total", { ...A7, fade: u(1, 0) }, 3, tie],
  ["an unknown agent", { jett: u(3, 2), omen: u(3, 2), sage: u(3, 2), sova: u(3, 2), nobody: u(3, 2) }],
  ["fewer than five agents", { jett: u(3, 2), omen: u(3, 2), sage: u(3, 2), sova: u(3, 2) }, 3, tie],
  ["a tie with only five agents", A5, 3, tie],
  ["a composition agent missing", { jett: u(3, 2), omen: u(3, 2), sage: u(3, 2), sova: u(3, 2), raze: u(3, 2) }],
  ["an array", Object.entries(A5)],
  ["null", null],
  ["games zero", A5, 0],
  ["a rate no number of wins gives", A7, 3, tie, 50],
];
test("a map of 101 games with 51 wins of the same five is read (the rate alone does not say 51)", () => {
  const five = Object.fromEntries(["jett", "omen", "sage", "sova", "viper"].map((a) => [a, { played: 101, won: 51 }]));
  assert.deepEqual(summaryOn(read(withAgents(five, 101, {}, 50)).them, "bind").agents, five);
  const sixtyTwo = Object.fromEntries(["jett", "omen", "sage", "sova", "viper"].map((a) => [a, { played: 101, won: 52 }]));
  assert.ok(throwsLoad(() => read(withAgents(sixtyTwo, 101, {}, 50))));
});

test("agents that are impossible make the file unreadable", () => {
  for (const [name, value, games = 3, extra = {}, rate = 67] of badAgents) {
    const raw = games === 0 ? good({ them: { maps: { bind: { games: 0, rate: null, agents: value } } } }) : withAgents(value, games, extra, rate);
    assert.ok(throwsLoad(() => read(raw)), name);
  }
  assert.ok(throwsLoad(() => read(good({ us: { maps: { bind: { games: 3, rate: 67, agents: A5 } } } }))), "on our side");
});
