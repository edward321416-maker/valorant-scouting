import { test } from "node:test";
import assert from "node:assert/strict";
import { DAMAGED, DISCORD_LIMIT, MAX_JSON_BYTES, fromB64url, toB64url } from "../src/prep/link.ts";
import { countMaps, listScrims } from "../src/path/scrims/counts.ts";
import { EXAMPLE_SCRIMS } from "../src/path/scrims/example.ts";
import {
  decodeScrimLink,
  encodeScrimLink,
  MAX_SCRIM_LINK_CHARS,
  sameBookContent,
  SCRIM_LINK_PREFIX,
  SCRIM_NOT_COPIED,
  verifiedScrimLink,
} from "../src/path/scrims/link.ts";
import { canCopyScrimLink, hrefOfReceiverScrims, readReceiverScrimPlace, receiverOwnsHash } from "../src/path/scrims/route.ts";
import { allMapsHeadline } from "../src/path/scrims/words.ts";
import { SCRIM_MAPS, type Five, type Scrim, type ScrimAgent, type ScrimBook, type ScrimMap } from "../src/path/scrims/model.ts";

// 69-character URL prefix before the hash (matches the spec's length budget).
const URL_69 = "https://edward321416-maker.github.io/valorant-scouting/path.html?x=12";
assert.equal(URL_69.length, 69);

async function packRaw(obj: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  return SCRIM_LINK_PREFIX + toB64url(out);
}

function stripMeta(scrims: readonly Scrim[]) {
  return listScrims(scrims).map(({ id: _id, changedAt: _c, ...rest }) => rest);
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Realistic season generator (4-6 maps an evening, 24 teams, mostly wanted five) for length budgets. */
function makeSeason(count: number, seed = 11): ScrimBook {
  const rnd = mulberry32(seed);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)];
  const teams: string[] = [];
  for (const a of ["Night", "Grey", "White", "Teal", "Gold", "Green"]) {
    for (const b of ["Cats", "Owls", "Storks", "Otters"]) teams.push(`${a} ${b}`);
  }
  const maps: ScrimMap[] = ["ascent", "bind", "haven", "icebox", "lotus", "pearl", "split"];
  const agents: ScrimAgent[] = [
    "astra", "breach", "brimstone", "cypher", "fade", "gekko", "jett", "kay/o", "killjoy",
    "neon", "omen", "raze", "sage", "skye", "sova", "viper",
  ];
  const pool = new Map<ScrimMap, Five[]>();
  for (const m of maps) {
    const base = EXAMPLE_SCRIMS.wanted[m] ?? (agents.slice(0, 5) as unknown as Five);
    const alts: Five[] = [base];
    for (let k = 0; k < 3; k++) {
      const f = [...base] as ScrimAgent[];
      const slot = Math.floor(rnd() * 5);
      const others = agents.filter((a) => !f.includes(a));
      f[slot] = pick(others);
      alts.push(f as unknown as Five);
    }
    pool.set(m, alts);
  }

  let dayMs = Date.UTC(2026, 11, 28);
  const scrims: Scrim[] = [];
  let seq = 0;
  while (scrims.length < count) {
    const opp = pick(teams);
    const nMaps = 4 + Math.floor(rnd() * 3);
    const shuffled = [...maps].sort(() => rnd() - 0.5).slice(0, nMaps);
    const d = new Date(dayMs);
    const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    for (const m of shuffled) {
      if (scrims.length >= count) break;
      const lose = rnd() < 0.45;
      const low = pick([3, 4, 5, 6, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
      const hi = low < 12 ? 13 : 14;
      const ours = lose ? low : hi;
      const theirs = lose ? hi : low;
      const aw = Math.min(ours, 2 + Math.floor(rnd() * 8));
      const al = Math.min(theirs, Math.max(0, 12 - aw));
      const hasSides = rnd() < 0.85;
      const alts = pool.get(m)!;
      const r = rnd();
      const five = r < 0.6 ? alts[0] : r < 0.8 ? alts[1] : r < 0.9 ? alts[2] : alts[3];
      seq++;
      scrims.push({
        id: `sim-${seq}`,
        changedAt: `${date}T00:${String(Math.floor(seq / 60) % 60).padStart(2, "0")}:${String(seq % 60).padStart(2, "0")}.000Z`,
        date,
        opponent: opp,
        map: m,
        ours,
        theirs,
        attack: hasSides ? { won: aw, lost: al } : null,
        defense: hasSides ? { won: ours - aw, lost: theirs - al } : null,
        five,
      });
    }
    dayMs -= pick([1, 2, 2, 3]) * 86_400_000;
  }
  return { scrims, wanted: EXAMPLE_SCRIMS.wanted };
}

test("example scrims round-trip unchanged in order and counts", async () => {
  const hash = await encodeScrimLink(EXAMPLE_SCRIMS, "2026-12-29");
  assert.ok(hash.startsWith("#s=2."));
  assert.ok(/^[A-Za-z0-9_-]+$/.test(hash.slice(SCRIM_LINK_PREFIX.length)));
  const res = await decodeScrimLink(hash);
  assert.ok(res.ok);
  assert.equal(res.payload.made, "2026-12-29");
  assert.deepEqual(stripMeta(res.payload.book.scrims), stripMeta(EXAMPLE_SCRIMS.scrims));
  assert.deepEqual(countMaps(res.payload.book), countMaps(EXAMPLE_SCRIMS));
});

test("300 varied scrims (draws, OT, missing sides, 40-char names, Korean, emoji, quotes) round-trip in exact order", async () => {
  const specialOpponents = [
    "A".repeat(40),
    "클라우드나인 연습팀 서울",
    "🔥 Team \"Quotes\" & 'Single' 🏆",
    "한글 40자 테스트 이름입니다 하나둘셋넷다섯여섯일곱여덟아홉열둘셋넷다섯",
    "Night Cats",
    "Grey Owls",
  ];
  const maps = [...SCRIM_MAPS];
  const baseFives: Five[] = [
    ["omen", "cypher", "sova", "breach", "neon"],
    ["viper", "killjoy", "fade", "raze", "jett"],
    ["astra", "sage", "skye", "kay/o", "chamber"],
    ["brimstone", "deadlock", "gekko", "yoru", "clove"],
  ];

  const scrims: Scrim[] = [];
  for (let i = 0; i < 300; i++) {
    const dayOffset = Math.floor(i / 6);
    const dt = new Date(Date.UTC(2026, 11, 28) - dayOffset * 86_400_000);
    const date = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
    const mode = i % 6;
    let ours = 13;
    let theirs = 9;
    let attack: { won: number; lost: number } | null = { won: 7, lost: 5 };
    let defense: { won: number; lost: number } | null = { won: 6, lost: 4 };

    if (mode === 1) {
      // Draw
      ours = 12;
      theirs = 12;
      attack = { won: 6, lost: 6 };
      defense = { won: 6, lost: 6 };
    } else if (mode === 2) {
      // Overtime (regulation halves do not sum to OT score)
      ours = 15;
      theirs = 13;
      attack = { won: 6, lost: 6 };
      defense = { won: 6, lost: 6 };
    } else if (mode === 3) {
      // Missing attack only
      attack = null;
      defense = { won: 6, lost: 4 };
    } else if (mode === 4) {
      // Missing defense only
      attack = { won: 7, lost: 5 };
      defense = null;
    } else if (mode === 5) {
      // Missing both sides
      attack = null;
      defense = null;
    }

    scrims.push({
      id: `id-${String(300 - i).padStart(3, "0")}`,
      changedAt: `2026-12-28T12:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000Z`,
      date,
      opponent: specialOpponents[i % specialOpponents.length],
      map: maps[i % maps.length],
      ours,
      theirs,
      attack,
      defense,
      five: baseFives[i % baseFives.length],
    });
  }

  const book: ScrimBook = { scrims, wanted: EXAMPLE_SCRIMS.wanted };
  const verified = await verifiedScrimLink(book, "2026-12-29");
  assert.ok(verified.ok);
  const res = await decodeScrimLink(verified.hash);
  assert.ok(res.ok);
  assert.deepEqual(stripMeta(res.payload.book.scrims), stripMeta(book.scrims));
  assert.deepEqual(countMaps(res.payload.book), countMaps(book));
});

test("300 scrims on one single day preserve their exact order under listScrims", async () => {
  const scrims: Scrim[] = [];
  for (let i = 0; i < 300; i++) {
    scrims.push({
      id: `same-${i}`,
      changedAt: `2026-12-28T${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00.000Z`,
      date: "2026-12-28",
      opponent: `Team ${i}`,
      map: "haven",
      ours: 13,
      theirs: i % 12,
      attack: null,
      defense: null,
      five: ["omen", "cypher", "sova", "breach", "neon"],
    });
  }
  const book: ScrimBook = { scrims, wanted: {} };
  const hash = await encodeScrimLink(book, "2026-12-29");
  const res = await decodeScrimLink(hash);
  assert.ok(res.ok);
  assert.deepEqual(stripMeta(res.payload.book.scrims), stripMeta(book.scrims));
});

test("69-character prefix: original 46 <= 1,000, expanded example and 150 scrims <= 1,900", async () => {
  // Keep the original size benchmark on the original maps, lineups and score-only rows.
  const { haven, lotus, split, bind, ascent, pearl } = EXAMPLE_SCRIMS.wanted;
  const wanted = { haven, lotus, split, bind, ascent, pearl, icebox: null };
  const scrims = EXAMPLE_SCRIMS.scrims
    .filter(s => s.map === "icebox" ? s.five.includes("sage") : Object.hasOwn(wanted, s.map))
    .map(({ memo, ...row }) => row);
  assert.equal(scrims.length, 46);
  const exHash = await encodeScrimLink({ scrims, wanted }, "2026-12-29");
  const exLen = URL_69.length + exHash.length;
  assert.ok(exLen <= 1000, `example length ${exLen} > 1000`);

  const current = await verifiedScrimLink(EXAMPLE_SCRIMS, "2026-12-29", DISCORD_LIMIT - URL_69.length);
  assert.ok(current.ok);
  assert.ok(URL_69.length + current.hash.length <= DISCORD_LIMIT);
  const receiver = await decodeScrimLink(current.hash);
  assert.ok(receiver.ok);
  assert.deepEqual(countMaps(receiver.payload.book), countMaps(EXAMPLE_SCRIMS));

  const s150Hash = await encodeScrimLink(makeSeason(150), "2026-12-29");
  const s150Len = URL_69.length + s150Hash.length;
  assert.ok(s150Len <= DISCORD_LIMIT, `150 scrims length ${s150Len} > ${DISCORD_LIMIT}`);
});

test("every single character of the example link flipped or cut never yields altered data or throws", async () => {
  const hash = await encodeScrimLink(EXAMPLE_SCRIMS, "2026-12-29");
  const expected = stripMeta(EXAMPLE_SCRIMS.scrims);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

  // Flip every character once
  for (let i = 0; i < hash.length; i++) {
    const ch = hash[i];
    const next = ch === "A" ? "B" : alphabet[(alphabet.indexOf(ch) + 1) % alphabet.length];
    const mutated = hash.slice(0, i) + next + hash.slice(i + 1);
    const res = await decodeScrimLink(mutated);
    if (res.ok) {
      assert.deepEqual(stripMeta(res.payload.book.scrims), expected, `altered data at flip index ${i}`);
      assert.deepEqual(countMaps(res.payload.book), countMaps(EXAMPLE_SCRIMS), `altered counts at flip index ${i}`);
    } else {
      assert.equal(res.error, DAMAGED);
    }
  }

  // Cut at every position
  for (let i = 0; i < hash.length; i++) {
    const cut = hash.slice(0, i);
    const res = await decodeScrimLink(cut);
    if (res.ok) {
      assert.deepEqual(stripMeta(res.payload.book.scrims), expected, `altered data at cut index ${i}`);
    } else {
      assert.equal(res.error, DAMAGED);
    }
  }
});

test("trailing chat-app punctuation is ignored", async () => {
  const hash = await encodeScrimLink(EXAMPLE_SCRIMS, "2026-12-29");
  for (const tail of [".", ")", ">", "%20hi", "). Thanks!", "\u200b"]) {
    const res = await decodeScrimLink(hash + tail);
    assert.ok(res.ok, JSON.stringify(tail));
    assert.deepEqual(stripMeta(res.payload.book.scrims), stripMeta(EXAMPLE_SCRIMS.scrims));
  }
});

test("empty scrims with only wanted fives round-trip cleanly", async () => {
  const book: ScrimBook = {
    scrims: [],
    wanted: { haven: ["omen", "cypher", "sova", "breach", "neon"] },
  };
  const v = await verifiedScrimLink(book, "2026-12-29");
  assert.ok(v.ok);
  const res = await decodeScrimLink(v.hash);
  assert.ok(res.ok);
  assert.equal(res.payload.book.scrims.length, 0);
  assert.deepEqual(res.payload.book.wanted.haven, book.wanted.haven);
});

test("future scrim date opens regardless of receiver clock (uses checkInput, not validateScrimInput)", async () => {
  const book: ScrimBook = {
    scrims: [{
      id: "future-1",
      changedAt: "2026-12-29T00:00:00.000Z",
      date: "2099-12-31",
      opponent: "Future Team",
      map: "haven",
      ours: 13,
      theirs: 7,
      attack: null,
      defense: null,
      five: ["omen", "cypher", "sova", "breach", "neon"],
    }],
    wanted: {},
  };
  const v = await verifiedScrimLink(book, "2026-12-29");
  assert.ok(v.ok);
  const res = await decodeScrimLink(v.hash);
  assert.ok(res.ok);
  assert.equal(res.payload.book.scrims[0].date, "2099-12-31");
});

const validRaw = {
  made: "2026-12-29",
  maps: ["haven"],
  agents: ["omen", "cypher", "sova", "breach", "neon"],
  teams: ["Night Cats"],
  fives: [[0, 1, 2, 3, 4]],
  want: [1],
  from: "2026-12-27",
  day: [0],
  map: [0],
  team: [0],
  five: [0],
  us: [13],
  them: [8],
  aw: [7],
  al: [5],
  d: [0],
};

test("malformed, out-of-range, unknown agent, bomb, and #p= links return DAMAGED", async () => {
  assert.equal((await decodeScrimLink(await packRaw(validRaw))).ok, true);

  const bads: unknown[] = [
    { ...validRaw, extra: 1 }, // extra key
    (({ made: _m, ...rest }) => rest)(validRaw), // missing key
    { ...validRaw, made: "2026-02-31" }, // invalid made
    { ...validRaw, map: [1] }, // wrong map index
    { ...validRaw, team: [1] }, // wrong team index
    { ...validRaw, five: [1] }, // wrong five index
    { ...validRaw, want: [2] }, // wrong want index
    { ...validRaw, want: [1, 0] }, // want length != maps length
    { ...validRaw, us: [13, 13] }, // unequal columns
    { ...validRaw, agents: ["omen", "cypher", "sova", "breach", "not-an-agent"] }, // unknown agent
    { ...validRaw, fives: [[0, 0, 2, 3, 4]] }, // duplicate agent in five
    { ...validRaw, maps: ["atlantis"] }, // unknown map
    { ...validRaw, d: [0], us: [14], them: [12] }, // d=0 in overtime (>24 rounds)
    { ...validRaw, d: [0], aw: [-1], al: [-1] }, // d=0 without attack
    { ...validRaw, aw: [-1], al: [5] }, // mismatched attack sentinel
    { ...validRaw, day: [-1] }, // negative day delta
    { ...validRaw, from: null, day: [0] }, // null from with non-empty rows
    { ...validRaw, from: "2026-12-27", day: [], map: [], team: [], five: [], us: [], them: [], aw: [], al: [], d: [] }, // non-null from with empty rows
  ];
  for (const b of bads) {
    assert.deepEqual(await decodeScrimLink(await packRaw(b)), { ok: false, error: DAMAGED }, JSON.stringify(b).slice(0, 80));
  }

  // 5 MB after unpacking (fits under MAX_SCRIM_LINK_CHARS, hits MAX_JSON_BYTES) and 25 MB after unpacking: both DAMAGED
  const bomb5 = await packRaw({ pad: "x".repeat(5_000_000) });
  assert.ok(bomb5.length < MAX_SCRIM_LINK_CHARS, `5 MB bomb packed length ${bomb5.length}`);
  assert.deepEqual(await decodeScrimLink(bomb5), { ok: false, error: DAMAGED });

  const bomb25 = await packRaw({ pad: "x".repeat(25_000_000) });
  assert.deepEqual(await decodeScrimLink(bomb25), { ok: false, error: DAMAGED });

  // Over packed character limit
  assert.deepEqual(await decodeScrimLink(SCRIM_LINK_PREFIX + "A".repeat(MAX_SCRIM_LINK_CHARS + 1)), { ok: false, error: DAMAGED });

  // Player link (#p=) refused by scrim decoder
  assert.deepEqual(await decodeScrimLink("#p=1.eJxLTEpOSU0CAAoAAm8"), { ok: false, error: DAMAGED });

  // Wrong version
  assert.deepEqual(await decodeScrimLink("#s=2.eJxLTEpOSU0CAAoAAm8"), { ok: false, error: DAMAGED });
});

test("a valid scrim cannot hide an invalid wanted five", async () => {
  const agents = [...validRaw.agents, "not-an-agent"];
  const [scrimFive] = validRaw.fives;
  for (const [label, wantedFive] of [
    ["unknown agent", [0, 1, 2, 3, 5]],
    ["duplicate agent", [0, 1, 2, 3, 0]],
  ] as const) {
    const hash = await packRaw({ ...validRaw, agents, fives: [scrimFive, wantedFive], want: [2] });
    assert.deepEqual(await decodeScrimLink(hash), { ok: false, error: DAMAGED }, label);
  }
});

test("sameBookContent checks each field, displayed order, and wanted fives", () => {
  const first: Scrim = {
    id: "first",
    changedAt: "2026-12-28T12:00:00.000Z",
    date: "2026-12-28",
    opponent: "Night Cats",
    map: "haven",
    ours: 15,
    theirs: 13,
    attack: { won: 7, lost: 5 },
    defense: { won: 5, lost: 7 },
    five: ["omen", "cypher", "sova", "breach", "neon"],
  };
  const second = { ...first, id: "second", opponent: "Grey Owls" };
  const otherFive: Five = ["omen", "cypher", "sova", "breach", "jett"];
  const book: ScrimBook = { scrims: [first, second], wanted: { haven: first.five } };
  assert.equal(sameBookContent(book, structuredClone(book)), true);
  const changes: Record<string, Partial<Scrim>> = {
    date: { date: "2026-12-29" },
    opponent: { opponent: "Teal Otters" },
    map: { map: "bind" },
    ours: { ours: 16 },
    theirs: { theirs: 14 },
    attack: { attack: { won: 6, lost: 6 } },
    defense: { defense: { won: 6, lost: 6 } },
    five: { five: otherFive },
  };
  for (const [label, change] of Object.entries(changes)) {
    assert.equal(sameBookContent(book, { ...book, scrims: [{ ...first, ...change }, second] }), false, label);
  }
  assert.equal(sameBookContent(book, { ...book, scrims: [first, { ...second, id: "earlier" }] }), false, "displayed order");
  assert.equal(sameBookContent(book, { ...book, wanted: { haven: otherFive } }), false, "wanted five");
});

test("verifiedScrimLink refuses links that fail validation or exceed MAX_JSON_BYTES", async () => {
  const badMade = await verifiedScrimLink(EXAMPLE_SCRIMS, "2026-02-31");
  assert.deepEqual(badMade, { ok: false, error: SCRIM_NOT_COPIED });

  // Create a book whose unpacked JSON exceeds MAX_JSON_BYTES (48,000)
  const hugeScrims: Scrim[] = [];
  for (let i = 0; i < 1400; i++) {
    hugeScrims.push({
      id: `h-${i}`,
      changedAt: "2026-12-28T00:00:00.000Z",
      date: "2026-12-28",
      opponent: `Unique Opponent Name Number ${String(i).padStart(4, "0")}`,
      map: "haven",
      ours: 13,
      theirs: 8,
      attack: null,
      defense: null,
      five: ["omen", "cypher", "sova", "breach", "neon"],
    });
  }
  const tooBig = await verifiedScrimLink({ scrims: hugeScrims, wanted: {} }, "2026-12-29");
  assert.deepEqual(tooBig, { ok: false, error: SCRIM_NOT_COPIED });
  assert.ok(MAX_JSON_BYTES === 48_000);
});

test("receiver route settles forms and unknown queries to all maps and preserves #s=... on all links", () => {
  assert.deepEqual(readReceiverScrimPlace(""), { view: "maps" });
  assert.deepEqual(readReceiverScrimPlace("?scrims="), { view: "maps" });
  assert.deepEqual(readReceiverScrimPlace("?scrims=map&map=haven"), { view: "map", map: "haven" });
  assert.deepEqual(readReceiverScrimPlace("?scrims=all"), { view: "all" });
  for (const q of [
    "?scrims=add",
    "?scrims=add&map=haven",
    "?scrims=edit&id=abc",
    "?scrims=five&map=haven",
    "?scrims=map&map=atlantis",
    "?scrims=nonsense",
    "?match=2843069",
  ]) {
    assert.deepEqual(readReceiverScrimPlace(q), { view: "maps" }, q);
  }

  const hash = "#s=1.abc123";
  assert.equal(hrefOfReceiverScrims({ view: "maps" }, hash), `?scrims=${hash}`);
  assert.equal(hrefOfReceiverScrims({ view: "map", map: "haven" }, hash), `?scrims=map&map=haven${hash}`);
  assert.equal(hrefOfReceiverScrims({ view: "all" }, hash), `?scrims=all${hash}`);
});

test("Copy view-only link button appears only for own scrims or own wanted fives", () => {
  assert.equal(canCopyScrimLink({ example: false, viewOnly: false, hasContent: true }), true);
  assert.equal(canCopyScrimLink({ example: true, viewOnly: false, hasContent: true }), false);
  assert.equal(canCopyScrimLink({ example: false, viewOnly: false, hasContent: false }), false);
  assert.equal(canCopyScrimLink({ example: false, viewOnly: true, hasContent: true }), false);
});

test("receiverOwnsHash is false as soon as the address bar carries another link", () => {
  assert.equal(receiverOwnsHash("#s=1.aaa", "#s=1.aaa"), true);
  assert.equal(receiverOwnsHash("#s=1.aaa", "#s=1.bbb"), false);
  assert.equal(receiverOwnsHash("#s=1.aaa", "#p=1.abc"), false);
  assert.equal(receiverOwnsHash("#s=1.aaa", ""), false);
});

test("receiver all-maps headline says No scrims yet when a link holds no scrims, while coach keeps its prompt", () => {
  const onlyWanted = countMaps({ scrims: [], wanted: { haven: ["omen", "cypher", "sova", "breach", "neon"] } });
  const empty = countMaps({ scrims: [], wanted: {} });
  assert.equal(allMapsHeadline(onlyWanted, true), "No scrims yet.");
  assert.equal(allMapsHeadline(empty, true), "No scrims yet.");
  assert.equal(allMapsHeadline(onlyWanted, false), "Write down your first scrim.");
  assert.equal(allMapsHeadline(empty, false), "Write down your first scrim.");
  assert.equal(allMapsHeadline(countMaps(EXAMPLE_SCRIMS), true), "We win most on Haven and Lotus.");
});

test("a synthetic link from 085e074 still opens as a plain Main and one result", async () => {
  const legacy = "#s=1.H4sIAAAAAAAACk2PsW7DMAxEf6W4-QLYchMHWrv3BwQPTMzEBirZkFUHaZB_L5h66ETiHXmHeyBKr_BwlTvsardrKhBR5gU-4DSmHsQgqyZ0hFw1lT8lq5wHEKc8xqVMSUGc7_OgGcTFPImkUwIxRbWR5cfgMq0CYh1nzeZZVOLL8nO8DuXtQ8pi-DKuajjUPLLhga5j2NOxZcX3riNukgp8qFnZeZ7ivxauBdHLHT6YGmW2yy1tg5aw0W9LqhvTBzX9aGVv8KG15Qs-7Duif30-fwFJtWjoNAEAAA";
  const res = await decodeScrimLink(legacy);
  assert.ok(res.ok);
  assert.equal(res.payload.book.scrims.length, 1);
  assert.equal(res.payload.book.wanted.bind?.length, 5);
  assert.equal(res.payload.book.choices, undefined);
});

// Build a valid envelope around deliberately invalid fields without using the writer's sanitization.
async function rawV2(link: string, change: (data: { notes: [number, string, string | null][] }) => void) {
  const bytes = fromB64url(link.slice(6))!;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  const value = JSON.parse(await new Response(stream).text());
  change(value);
  const body = (await packRaw(value)).slice(SCRIM_LINK_PREFIX.length);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const check = [...body].reduce((n, ch) => n + alphabet.indexOf(ch), 0) % 64;
  return "#s=2." + alphabet[check] + body;
}

test("validly packed but unsafe V2 details fail closed", async () => {
  const b = makeSeason(1);
  const made = "2026-12-28";
  const main = b.wanted.bind!;
  const normal = await encodeScrimLink({ ...b, scrims: [{ ...b.scrims[0], memo: "hello" }] }, made);
  const changed = normal.slice(0, 8) + (normal[8] === "a" ? "b" : "a") + normal.slice(9);
  assert.equal((await decodeScrimLink(changed)).ok, false);
  for (const video of ["//example.test", "javascript:void(0)", "https://a:b@example.test", "https://x/" + "v".repeat(2048)]) {
    const hash = await encodeScrimLink({ ...b, scrims: [{ ...b.scrims[0], video }] }, made);
    assert.equal((await decodeScrimLink(hash)).ok, false);
  }
  for (const memo of ["m".repeat(1001), "a\u0000b"]) {
    const hash = await rawV2(normal, data => { data.notes[0][1] = memo; });
    assert.equal((await decodeScrimLink(hash)).ok, false);
  }
  for (const details of [
    { status: "unknown" }, { players: { [main[0]]: "x".repeat(41) } },
    { players: { [main[0]]: "a\nb" } }, { players: { invalid: "outside" } },
    { sub: { five: main, players: { invalid: "outside" } } },
  ]) {
    const book = { ...b, choices: { bind: { five: main, changedAt: made + "T00:00:00.000Z", ...details } } };
    const hash = await encodeScrimLink(book as ScrimBook, made);
    assert.equal((await decodeScrimLink(hash)).ok, false);
  }
});

test("a limited link tries each annotated row in descending order, keeping both tiers and every result", async () => {
  const base = makeSeason(60);
  const scrims = base.scrims.map((row, i) => i % 3 ? {
    ...row, memo: "Review " + row.id + row.opponent, video: "https://youtu.be/" + i,
  } : row);
  const book = { ...base, scrims, choices: EXAMPLE_SCRIMS.choices };
  const made = "2026-12-28";
  const full = await encodeScrimLink(book, made);
  const budget = full.length - 120;
  const link = await verifiedScrimLink(book, made, budget);
  assert.ok(link.ok && link.hash.length <= budget && link.omitted > 0 && link.omitted < 40);
  const res = await decodeScrimLink(link.hash);
  assert.ok(res.ok);
  assert.equal(res.payload.omitted, link.omitted);
  const kept = new Set<number>();
  const annotated = listScrims(scrims);
  for (const [i, row] of annotated.entries()) {
    if (!row.memo) continue;
    const candidate = await rawV2(full, data => {
      data.notes = data.notes.filter(([index]) => kept.has(index) || index === i);
      Object.assign(data, { omitted: 40 - data.notes.length });
    });
    if (candidate.length <= budget) kept.add(i);
  }
  const expected = annotated.map((row, i) => kept.has(i) ? row : { ...row, memo: undefined, video: undefined });
  assert.equal(link.omitted, 40 - kept.size);
  assert.ok(sameBookContent({ ...book, scrims: expected }, res.payload.book));
});

test("skip an oversized newest, second or only note, never its result or smaller notes", async () => {
  const made = "2026-12-28";
  const rnd = mulberry32(23);
  const long = Array.from({ length: 1000 }, () => String.fromCharCode(33 + Math.floor(90 * rnd()))).join("");
  for (const [count, index] of [[10, 0], [10, 1], [1, 0]]) {
    const base = makeSeason(count);
    const scrims = listScrims(base.scrims).map((row, i) => ({ ...row, memo: i === index ? long : "brief",
      video: "https://example.test/" + i }));
    const budget = (await encodeScrimLink(base, made)).length + 240;
    const link = await verifiedScrimLink({ ...base, scrims }, made, budget);
    assert.ok(link.ok && link.hash.length <= budget);
    assert.equal(link.omitted, 1);
    const back = await decodeScrimLink(link.hash);
    assert.ok(back.ok && back.payload.omitted === 1);
    const expected = scrims.map((row, i) => i === index ? { ...row, memo: undefined, video: undefined } : row);
    assert.ok(sameBookContent({ ...base, scrims: expected }, back.payload.book));
    const short = await verifiedScrimLink({ ...base, scrims }, made, 1);
    assert.ok(short.ok && short.hash.length > 1 && short.omitted === count);
    const all = await decodeScrimLink(short.hash);
    assert.ok(all.ok && sameBookContent(base, all.payload.book));
  }
});

test("overlong input stops before unpacking even when the leading hash is valid", async () => {
  const hash = await encodeScrimLink(makeSeason(1), "2026-12-28");
  assert.ok((await decodeScrimLink(hash + ".")).ok);
  assert.deepEqual(await decodeScrimLink(hash.padEnd(MAX_SCRIM_LINK_CHARS + 65, ".")), { ok: false, error: DAMAGED });
});
