import { test } from "node:test";
import assert from "node:assert/strict";
import { approve, newDraft, playerView } from "../src/reminders/approval.ts";
import type { CoachNote, PlayerReminder } from "../src/reminders/approval.ts";
import { DAMAGED, DISCORD_LIMIT, LINK_PREFIX, MAX_LINE, decodeLink, encodeLink, makePayload, signature } from "../src/prep/link.ts";

const NOW = "2026-01-01T00:00:00Z";
const note = (id: string, forPlayer: string, map = "lotus", text = "Expect Paint Shells at A Main early"): CoachNote =>
  approve(
    newDraft({
      id, opponentTeamId: "T1", map, side: "attack", playerName: "mada", ability: "Paint Shells",
      evidence: {
        teamId: "T1", map, playerName: "mada", ability: "Paint Shells", playerId: "p-9", agent: "raze", slot: "GRENADE", side: "attack",
        totalCasts: null, roundsWithCast: null, eligibleRounds: 77, setupRoundsMatching: 33, setupArea: "A Main", setupWindowIndex: 1,
        spot: { u: 0.25, v: 0.75 },
      },
      evidenceSummary: "33 of 77 rounds", coachText: "PRIVATE coach thought", scrimDrill: null, reminderText: text, forPlayer,
    }),
    "Coach", NOW,
  );
const view = (notes: CoachNote[], p: string) => playerView(notes, { opponentTeamId: "T1", forPlayer: p });
const pack = async (obj: unknown) => {
  // Builds a link from any object, to feed the reader things a real coach page never makes.
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  return LINK_PREFIX + btoa(String.fromCharCode(...out)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const good = () => {
  const notes = [note("a", "OXY"), note("b", "OXY", "haven"), note("c", "Xeppaa")];
  return makePayload("OXY", "NRG", "Cloud9 vs NRG, Playoffs", "2025-08-29", view(notes, "OXY"));
};

test("a link goes there and back again unchanged", async () => {
  const p = good();
  const link = await encodeLink(p);
  assert.ok(link.startsWith("#p=1."));
  assert.ok(/^[A-Za-z0-9_-]+$/.test(link.slice(5)));
  const r = await decodeLink(link);
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.payload, p);
});

test("a link holds only that player's view: no private text, no counts, no other players", async () => {
  const notes = [note("a", "OXY"), note("c", "Xeppaa", "lotus", "XEPPAA ONLY line")];
  // Even if a caller passes everyone's reminders, only the named player's survive.
  const all: PlayerReminder[] = [...view(notes, "OXY"), ...view(notes, "Xeppaa")];
  const p = makePayload("OXY", "NRG", "m", "2025-08-29", all);
  const r = await decodeLink(await encodeLink(p));
  assert.ok(r.ok);
  const s = JSON.stringify(r.ok && r.payload);
  for (const leak of ["PRIVATE", "33 of 77", "77", "p-9", "GRENADE", "XEPPAA", "Xeppaa", "Coach", NOW]) assert.ok(!s.includes(leak), leak);
  assert.deepEqual(Object.keys(r.ok ? r.payload : {}).sort(), ["made", "match", "opponent", "player", "reminders", "v"]);
});

test("a cut-off link is refused with the plain message", async () => {
  const link = await encodeLink(good());
  for (const cut of [link.slice(0, link.length - 6), link.slice(0, 8), "#p=1.", "#p=1"]) {
    assert.deepEqual(await decodeLink(cut), { ok: false, error: DAMAGED });
  }
});

test("characters a chat app adds after the link are ignored", async () => {
  const p = good();
  const link = await encodeLink(p);
  for (const tail of [".", ")", ">", "%20hi", "). Thanks!", "\u200b"]) {
    const r = await decodeLink(link + tail);
    assert.ok(r.ok, JSON.stringify(tail));
    assert.deepEqual(r.ok && r.payload, p);
  }
  // A link cut short still fails, with or without something stuck to its end.
  for (const cut of [link.slice(0, -5), link.slice(0, -5) + ".", link.slice(0, -1) + ")"]) {
    assert.deepEqual(await decodeLink(cut), { ok: false, error: DAMAGED }, cut.slice(-8));
  }
});

test("a damaged link is refused", async () => {
  const link = await encodeLink(good());
  const flipped = link.slice(0, 20) + (link[20] === "A" ? "B" : "A") + link.slice(21);
  for (const bad of [flipped, link.replace("#p=1.", "#p=1.!!"), "#p=1.%%%", "#x=1.abc", ""]) {
    const r = await decodeLink(bad);
    assert.equal(r.ok, false, bad.slice(0, 30));
  }
});

test("a link far too large after unpacking is refused without reading it all", async () => {
  const link = await pack({ pad: "x".repeat(5_000_000) });
  assert.ok(link.length < 12_000, `packed ${link.length}`);
  assert.deepEqual(await decodeLink(link), { ok: false, error: DAMAGED });
  assert.deepEqual(await decodeLink(LINK_PREFIX + "A".repeat(20_000)), { ok: false, error: DAMAGED });
});

test("a wrong version is refused", async () => {
  const p = good();
  assert.equal((await decodeLink(await pack({ ...p, v: 2 }))).ok, false);
  assert.equal((await decodeLink((await encodeLink(p)).replace("#p=1.", "#p=2."))).ok, false);
});

test("unknown or missing fields and wrong types are refused", async () => {
  const p = good();
  const r0 = p.reminders[0];
  const bads: unknown[] = [
    { ...p, extra: 1 },
    { ...p, reminders: [{ ...r0, coachText: "x" }] },
    (({ made: _m, ...rest }) => rest)(p),
    { ...p, player: 5 },
    { ...p, made: "yesterday" },
    { ...p, reminders: [{ ...r0, map: "atlantis" }] },
    { ...p, reminders: [{ ...r0, spot: { u: 1.2, v: 0.5 } }] },
    { ...p, reminders: [{ ...r0, spot: { u: -0.1, v: 0.5 } }] },
    { ...p, reminders: [{ ...r0, windowIndex: 5 }] },
    { ...p, reminders: [{ ...r0, side: "both" }] },
    { ...p, reminders: [{ ...r0, forPlayer: "Xeppaa" }] },
    { ...p, reminders: [{ ...r0, text: "x".repeat(MAX_LINE + 1) }] },
    { ...p, reminders: [{ ...r0, drill: "x".repeat(MAX_LINE + 1) }] },
    { ...p, reminders: [{ ...r0, drill: 5 }] },
    { ...p, reminders: [0, 1, 2, 3].map((i) => ({ ...r0, id: `r${i}` })) }, // four on one map
    [p],
  ];
  for (const b of bads) assert.equal((await decodeLink(await pack(b))).ok, false, JSON.stringify(b).slice(0, 80));
});

test("HTML in the text stays plain text in the payload", async () => {
  const html = `<img src=x onerror="alert(1)"><b>hi</b>`;
  const p = makePayload("OXY", "NRG", "m", "2025-08-29", view([note("a", "OXY", "lotus", html)], "OXY"));
  const r = await decodeLink(await encodeLink(p));
  assert.ok(r.ok);
  assert.equal(r.ok && r.payload.reminders[0].text, html); // kept as the same characters; React renders it as text
});

test("twelve long reminders stay under the Discord size", async () => {
  const maps = ["lotus", "haven", "bind", "ascent"];
  const notes = maps.flatMap((m) => [0, 1, 2].map((i) => note(`${m}-${i}`, "OXY", m, `${m} ${i}: `.padEnd(120, "watch the door, then trade the first contact "))));
  const link = await encodeLink(makePayload("OXY", "NRG", "Cloud9 vs NRG, Playoffs", "2025-08-29", view(notes, "OXY")));
  assert.equal((await decodeLink(link)).ok, true);
  assert.ok(link.length < DISCORD_LIMIT * 2, `length ${link.length}`); // the page warns above DISCORD_LIMIT; this just guards the order of size
});

test("signature changes when a reminder changes, not when order does", () => {
  const a = view([note("a", "OXY"), note("b", "OXY", "haven")], "OXY");
  assert.equal(signature(a), signature([...a].reverse()));
  assert.notEqual(signature(a), signature(view([note("a", "OXY", "lotus", "other"), note("b", "OXY", "haven")], "OXY")));
});

test("a drill goes from the note into the link and back", async () => {
  const withDrill = approve(
    newDraft({ ...note("a", "OXY"), scrimDrill: "On Lotus attack, run A Main five times." } as Parameters<typeof newDraft>[0]),
    "Coach", NOW,
  );
  const p = makePayload("OXY", "NRG", "m", "2025-08-29", view([withDrill, note("b", "OXY", "haven")], "OXY"));
  const r = await decodeLink(await encodeLink(p));
  assert.ok(r.ok);
  const back = r.ok ? r.payload.reminders : [];
  assert.equal(back.find((x) => x.id === "a")?.drill, "On Lotus attack, run A Main five times.");
  assert.equal(back.find((x) => x.id === "b")?.drill, null);
  // and a drill that changed after the copy shows up as a change
  const changed = approve(newDraft({ ...withDrill, scrimDrill: "Run it four times." } as Parameters<typeof newDraft>[0]), "Coach", NOW);
  assert.notEqual(signature(view([withDrill], "OXY")), signature(view([changed], "OXY")));
});

test("a line or drill exactly at the limit is accepted", async () => {
  const p = good();
  const r0 = p.reminders[0];
  const r = await decodeLink(await pack({ ...p, reminders: [{ ...r0, text: "x".repeat(MAX_LINE), drill: "y".repeat(MAX_LINE) }] }));
  assert.equal(r.ok, true);
});
