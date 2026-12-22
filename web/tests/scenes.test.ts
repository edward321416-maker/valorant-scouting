// Scenes: the time formula, YouTube links, recordings in storage, a scene in a note, its approval and a player's link.
// Invented ids and seconds only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { edit, isLive, playerView, sceneProblem, type CoachNote, type NoteScene } from "../src/reminders/approval.ts";
import { DAMAGED, LINK_PREFIX, decodeLink, encodeLink, makePayload, signature } from "../src/prep/link.ts";
import { approveHabit, draftFor, foldScenes, habitId, reconcile, type HabitLike } from "../src/prep/noteSync.ts";
import {
  clipOf, correctionAt, linkFirstRound, loadRecordings, moveMapStart, sceneAt, seekBefore, parseYouTube, readMatchScenes, readRecording, recordingsKey, saveRecordings, scenesOf,
  shortTeam, TOO_FAR, videoSecond, watchTime, type Recording,
} from "../src/prep/scenes.ts";
import { loadSaved, readNote, saveSaved, storeKey, type StorageLike } from "../src/prep/store.ts";

const NOW = "2026-01-01T00:00:00Z";
const rec = (over: Partial<Recording> = {}): Recording => ({ video_id: "abcdefghijk", title: "A vs B", channel: "Ch", first_round_s: 1000, fixes: [], ...over });

class Mem implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

// ---------- time ----------

test("video second = first round second + t, plus the corrections from their round on", () => {
  const r = rec({ fixes: [{ game: 1, from_round: 12, add_s: -3.7 }, { game: 2, from_round: 1, add_s: 30 }] });
  assert.equal(videoSecond(r, { game: 1, round: 11, t: 500 }), 1500);
  assert.equal(videoSecond(r, { game: 1, round: 12, t: 600 }), 1596.3);
  assert.equal(videoSecond(r, { game: 2, round: 1, t: 4000 }), 5026.3); // both corrections: map 1's carries over
  assert.equal(correctionAt(r.fixes, 3, 1), 26.3);
  assert.equal(correctionAt([], 1, 1), 0);
});

test("a clip runs from 5 s before the cast to 8 s after; before the round from 3 s before the barrier to 10 s after; never below 0", () => {
  const s = { series: "s", game: 1, round: 4, t: 300 };
  assert.deepEqual(clipOf(rec(), s, false), { start: 1295, end: 1308 });
  assert.deepEqual(clipOf(rec(), s, true), { start: 1297, end: 1310 });
  assert.deepEqual(clipOf(rec({ first_round_s: 0 }), { ...s, t: 1 }, false).start, 0);
  assert.equal(watchTime(1), "13 s");
  assert.equal(watchTime(15), "3 min");
  assert.equal(shortTeam("Leviatán Esports"), "Leviatán");
  assert.equal(shortTeam("MIBR (1)"), "MIBR");
});

test("scenes of a habit: a match without a recording has no clip", () => {
  const data = { series: {}, habits: { h: [{ series: "s1", game: 1, round: 4, t: 10 }, { series: "s2", game: 1, round: 2, t: 20 }] } };
  const list = scenesOf(data, "h", { s1: rec() }, false);
  assert.deepEqual(list[0].clip, { video: "abcdefghijk", start: 1005, end: 1018 });
  assert.equal(list[1].clip, null);
  assert.deepEqual(scenesOf(null, "h", {}, false), []);
});

// ---------- links to videos ----------

test("YouTube links: watch, youtu.be and live, with or without a time", () => {
  assert.deepEqual(parseYouTube("https://www.youtube.com/watch?v=My7ltx6KsWY"), { id: "My7ltx6KsWY", t: null });
  assert.deepEqual(parseYouTube(" https://youtube.com/watch?v=My7ltx6KsWY&t=9754s "), { id: "My7ltx6KsWY", t: 9754 });
  assert.deepEqual(parseYouTube("https://m.youtube.com/watch?t=2h42m34s&v=My7ltx6KsWY"), { id: "My7ltx6KsWY", t: 9754 });
  assert.deepEqual(parseYouTube("https://youtu.be/My7ltx6KsWY?t=120"), { id: "My7ltx6KsWY", t: 120 });
  assert.deepEqual(parseYouTube("https://www.youtube.com/live/My7ltx6KsWY?si=x"), { id: "My7ltx6KsWY", t: null });
  for (const bad of [
    "", "My7ltx6KsWY", "https://vimeo.com/123", "https://www.youtube.com/watch?v=short", "https://www.youtube.com/watch?v=My7ltx6KsWY1",
    "https://youtube.com.evil.example/watch?v=My7ltx6KsWY", "javascript:alert(1)", "https://www.youtube.com/playlist?list=My7ltx6KsWY", "ftp://youtu.be/My7ltx6KsWY",
  ]) assert.equal(parseYouTube(bad), null, bad);
});

// ---------- untrusted input ----------

test("recordings saved in this browser come back; anything malformed is left out", () => {
  const s = new Mem();
  const key = recordingsKey("M1");
  assert.equal(key, "c9prep.recordings.v1:M1");
  assert.ok(saveRecordings(s, key, { "100": rec({ fixes: [{ game: 2, from_round: 1, add_s: 4.2 }] }) }));
  assert.deepEqual(loadRecordings(s, key), { "100": rec({ fixes: [{ game: 2, from_round: 1, add_s: 4.2 }] }) });
  s.setItem(key, JSON.stringify({ version: 1, recordings: { "1": rec(), "2": { ...rec(), video_id: "https://x" }, "3": { ...rec(), extra: 1 }, "4": rec({ first_round_s: -1 }), "a b": rec() } }));
  assert.deepEqual(Object.keys(loadRecordings(s, key)), ["1"]);
  for (const raw of ["{", "null", JSON.stringify({ version: 2, recordings: { "1": rec() } }), JSON.stringify([rec()])]) {
    s.setItem(key, raw);
    assert.deepEqual(loadRecordings(s, key), {});
  }
  assert.deepEqual(loadRecordings(null, key), {});
  assert.equal(readRecording({ ...rec(), fixes: [{ game: 0, from_round: 1, add_s: 1 }] }), null);
  assert.equal(readRecording({ ...rec(), title: "x".repeat(201) }), null);
});

test("match_scenes.json is read as untrusted: bad rows are dropped", () => {
  assert.equal(readMatchScenes({ kind: "other", schema_version: 1, series: {}, habits: {} }, "T"), null);
  const r = readMatchScenes({
    kind: "match_scenes", schema_version: 1, target_series_id: "T", series: { s: { maps: [{ game: 1, map: "lotus", rounds: 24, t: 0 }, { game: "2" }] } },
    habits: { h: [{ series: "s", game: 1, round: 4, t: 9 }, { series: "s", game: 1, round: 99, t: 9 }, { series: "s", game: 1, round: 2, t: -1 }] },
  }, "T");
  assert.deepEqual(r, { series: { s: { maps: [{ game: 1, map: "lotus", rounds: 24, t: 0 }] } }, habits: { h: [{ series: "s", game: 1, round: 4, t: 9 }] } });
});

test("a scene file of another match is ignored", () => {
  const f = { kind: "match_scenes", schema_version: 1, target_series_id: "T", series: {}, habits: {} };
  assert.deepEqual(readMatchScenes(f, "T"), { series: {}, habits: {} });
  assert.equal(readMatchScenes(f, "OTHER"), null);
  assert.equal(readMatchScenes({ ...f, target_series_id: undefined }, "T"), null);
  assert.equal(readMatchScenes(f, undefined), null);
});

// ---------- linking a recording: the two presses of the add view ----------

const MAPS = [{ game: 1, t: 0 }, { game: 2, t: 3000 }, { game: 3, t: 6000 }];
const r1 = (r: Recording, k: number) => videoSecond(r, { game: MAPS[k].game, round: 1, t: MAPS[k].t });

test("round 1 starts here: the pressed second, to a tenth; a new video starts with no corrections", () => {
  const r = linkFirstRound("abcdefghijk", "A vs B", "Ch", 1234.56, MAPS[0], null);
  assert.deepEqual(r, { video_id: "abcdefghijk", title: "A vs B", channel: "Ch", first_round_s: 1234.6, fixes: [] });
  assert.equal(r1(r as Recording, 0), 1234.6);
  assert.equal((linkFirstRound("abcdefghijk", "x".repeat(300), "", 10, MAPS[0], null) as Recording).title.length, 200);
  assert.ok(readRecording(r));
});

test("setting round 1 again keeps every map whose start was set by hand where it was set", () => {
  // Round 1 really starts at 1000, map 2 at 4000. Map 1 marked 10 s late, map 2 moved back to fix it, then map 1 marked again.
  const late = linkFirstRound("abcdefghijk", "", "", 1010, MAPS[0], null) as Recording;
  const fixed = moveMapStart(late, MAPS[1], 4000) as Recording;
  assert.deepEqual(fixed.fixes, [{ game: 2, from_round: 1, add_s: -10 }]);
  const again = linkFirstRound("abcdefghijk", "", "", 1000, MAPS[0], fixed) as Recording;
  assert.equal(r1(again, 0), 1000);
  assert.equal(r1(again, 1), 4000);
  assert.deepEqual(again.fixes, []);
  // Only the first later map's own correction absorbs the change; corrections in the middle of a map stay as they are.
  const base = rec({ fixes: [{ game: 1, from_round: 12, add_s: -3.7 }, { game: 2, from_round: 1, add_s: 5 }, { game: 3, from_round: 1, add_s: 2 }] });
  const moved = linkFirstRound("abcdefghijk", "A vs B", "Ch", 1002, MAPS[0], base) as Recording;
  assert.deepEqual(moved.fixes, [{ game: 1, from_round: 12, add_s: -3.7 }, { game: 2, from_round: 1, add_s: 3 }, { game: 3, from_round: 1, add_s: 2 }]);
  assert.equal(r1(moved, 1), r1(base, 1));
  assert.equal(r1(moved, 2), r1(base, 2));
  assert.equal(videoSecond(moved, { game: 1, round: 5, t: 500 }), videoSecond(base, { game: 1, round: 5, t: 500 }) + 2);
  // Without a later map set by hand, every map follows round 1.
  const plain = linkFirstRound("abcdefghijk", "", "", 1002, MAPS[0], rec()) as Recording;
  assert.equal(r1(plain, 2), r1(rec(), 2) + 2);
  // A change the later map's correction cannot take is refused, like a move.
  assert.equal(linkFirstRound("abcdefghijk", "", "", 1000 + 3600, MAPS[0], rec({ fixes: [{ game: 2, from_round: 1, add_s: -100 }] })), TOO_FAR);
});

test("the second asked for is never below 0", () => {
  assert.equal(seekBefore(3, 4), 0);
  assert.equal(seekBefore(1000, 4), 996);
});

test("a scene whose clip would start outside the video is dropped, so its approval goes", () => {
  const data = { series: {}, habits: { "h|0": [{ series: "100", game: 1, round: 4, t: 9 }] } };
  const at = { series: "100", game: 1, round: 4 };
  assert.deepEqual(sceneAt(data, { "100": rec() }, "h|0", at), { video: "abcdefghijk", start: 1004 });
  assert.equal(sceneAt(data, { "100": rec({ first_round_s: 86_400 }) }, "h|0", at), null);
  assert.equal(sceneAt(data, {}, "h|0", at), null);
  assert.equal(sceneAt(data, { "100": rec() }, "h|0", { ...at, round: 5 }), null);
});

test("moving a map's start puts its round 1 exactly at the pressed second; later maps shift by the same amount", () => {
  const before = rec();
  const r = moveMapStart(before, MAPS[1], 4012.34);
  assert.ok(typeof r !== "string");
  assert.equal(r1(r, 1), 4012.3);
  assert.equal(r1(r, 0), r1(before, 0));
  assert.equal(Math.round((r1(r, 2) - r1(before, 2)) * 10) / 10, Math.round((r1(r, 1) - r1(before, 1)) * 10) / 10);
  assert.deepEqual(r.fixes, [{ game: 2, from_round: 1, add_s: 12.3 }]);
  assert.ok(readRecording(r));
});

test("pressing twice on one map replaces its correction instead of adding a second one", () => {
  const a = moveMapStart(rec(), MAPS[1], 4010) as Recording;
  const b = moveMapStart(a, MAPS[1], 3995.5) as Recording;
  assert.deepEqual(b.fixes, [{ game: 2, from_round: 1, add_s: -4.5 }]);
  assert.equal(r1(b, 1), 3995.5);
});

test("moving back to the original spot leaves no correction", () => {
  const a = moveMapStart(rec(), MAPS[1], 4010) as Recording;
  const b = moveMapStart(a, MAPS[1], 4000) as Recording;
  assert.deepEqual(b.fixes, []);
});

test("a correction in the middle of an earlier map stays, and the move still lands exactly", () => {
  const before = rec({ fixes: [{ game: 1, from_round: 12, add_s: -3.7 }] });
  const r = moveMapStart(before, MAPS[1], 4001) as Recording;
  assert.deepEqual(r.fixes, [{ game: 1, from_round: 12, add_s: -3.7 }, { game: 2, from_round: 1, add_s: 4.7 }]);
  assert.equal(r1(r, 1), 4001);
  // and a later map's own correction stays too
  const c = moveMapStart({ ...r, fixes: [...r.fixes, { game: 3, from_round: 1, add_s: 2 }] }, MAPS[1], 4002) as Recording;
  assert.deepEqual(c.fixes, [{ game: 1, from_round: 12, add_s: -3.7 }, { game: 2, from_round: 1, add_s: 5.7 }, { game: 3, from_round: 1, add_s: 2 }]);
});

test("a move of more than an hour is refused with one sentence, so nothing is saved that would not load again", () => {
  assert.equal(moveMapStart(rec(), MAPS[1], 4000 + 3600.1), TOO_FAR);
  assert.equal(moveMapStart(rec(), MAPS[1], 0), TOO_FAR);
  const ok = moveMapStart(rec(), MAPS[1], 4000 + 3600) as Recording;
  assert.ok(readRecording(ok));
  assert.equal(TOO_FAR.split(". ").length, 1);
});

// ---------- a scene in a note ----------

const SCENE: NoteScene = { series: "100", game: 1, round: 4, opponent: "MIBR", date: "2025-08-08T23:49:00Z", video: "abcdefghijk", start: 1295 };
const habit = (over: Partial<HabitLike> = {}): HabitLike => ({
  player: { id: "p-9", name: "mada" }, agent: "raze", map: "lotus", side: "attack",
  ability: { key: "paint-shells", slot: "GRENADE", name: "Paint Shells" }, area: "A Main", window: { index: 0 },
  rounds_seen: 9, eligible_rounds: 20, games: 4, spot: { u: 0.25, v: 0.75 }, ...over,
});
const withScene = (scene: NoteScene | null = SCENE) => approveHabit({}, habit(), "T1", { text: "Watch A Main", player: "OXY", drill: null, scene }, "Coach", NOW);

test("no scene is the default; a note with one is checked strictly", () => {
  const n = draftFor(habit(), "T1", { text: "x", forPlayer: "OXY", drill: null });
  assert.equal("scene" in n, false);
  assert.equal(sceneProblem(SCENE), null);
  for (const bad of [
    { ...SCENE, video: "https://www.youtube.com/watch?v=abcdefghijk" }, { ...SCENE, video: "abc" }, { ...SCENE, start: -1 }, { ...SCENE, start: 86_401 },
    { ...SCENE, round: 0 }, { ...SCENE, round: 61 }, { ...SCENE, game: 1.5 }, { ...SCENE, opponent: " " }, { ...SCENE, date: "Aug 8" }, { ...SCENE, extra: 1 },
  ]) {
    assert.notEqual(sceneProblem(bad), null, JSON.stringify(bad));
    assert.throws(() => draftFor(habit(), "T1", { text: "x", forPlayer: "OXY", drill: null, scene: bad as NoteScene }));
  }
});

test("the approval covers the scene: changing it, adding one or removing it takes the approval back", () => {
  const n = withScene();
  assert.ok(isLive(n));
  assert.equal(isLive({ ...n, scene: { ...SCENE, start: 1296 } }), false); // changed behind approval's back: stale
  assert.equal(isLive({ ...n, scene: null }), false);
  for (const next of [{ ...SCENE, round: 7 }, null]) {
    const e = edit(n, { scene: next });
    assert.equal(e.status, "draft");
    assert.equal(isLive(e), false);
  }
  assert.equal(edit(n, { scene: { ...SCENE } }), n); // the same scene is no change
  const none = withScene(null);
  assert.equal(edit(none, { scene: SCENE }).status, "draft");
});

test("a note saved before scenes existed stays valid and keeps its approval", () => {
  // Built the way the page built notes then: no "scene" key, and the fingerprint of that time.
  const base = draftFor(habit(), "T1", { text: "Watch A Main", forPlayer: "OXY", drill: null });
  const by = "Coach";
  const old: CoachNote = {
    ...base, status: "approved", approvedBy: by, approvedAt: NOW,
    approvedFingerprint: JSON.stringify([
      base.id, base.opponentTeamId, base.map, base.side, base.playerName, base.ability,
      [base.evidence!.teamId, base.evidence!.map, base.evidence!.playerName, base.evidence!.ability, base.evidence!.playerId, base.evidence!.agent, base.evidence!.slot, base.evidence!.side, null, null, 20, 9, "A Main", 0, [0.25, 0.75]],
      base.evidenceSummary, base.coachText, base.scrimDrill, base.reminderText, base.forPlayer, by, NOW,
    ]),
  };
  assert.ok(isLive(old));
  assert.ok(isLive({ ...old, scene: null }));
  const s = new Mem();
  const key = storeKey("M", "T1");
  s.setItem(key, JSON.stringify({ version: 1, notes: [old], copied: {} }));
  const l = loadSaved(s, key, "T1");
  assert.equal(l.unreadable, 0);
  assert.ok(isLive(l.notes[old.id]));
  const r = reconcile(l.notes, [habit()], "T1", [], () => null);
  assert.ok(isLive(r.book[old.id]));
  assert.deepEqual(r.moved, []);
});

test("a note with a scene is saved and read back, and its scene is copied, not shared", () => {
  const n = withScene();
  const s = new Mem();
  const key = storeKey("M", "T1");
  assert.ok(saveSaved(s, key, { notes: { [n.id]: n }, copied: {}, moved: [n.id] }));
  const l = loadSaved(s, key, "T1");
  assert.ok(isLive(l.notes[n.id]));
  assert.deepEqual(l.notes[n.id].scene, SCENE);
  assert.deepEqual(l.moved, [n.id]);
  const raw = JSON.parse(s.getItem(key)!);
  raw.notes[0].scene.video = "javascript:x";
  assert.equal(readNote(raw.notes[0], "T1"), null);
});

test("a changed recording moves the scene and takes the approval back; an unmoved one keeps it", () => {
  const n = withScene();
  const id = habitId(habit());
  const same = foldScenes({ [id]: n }, (_i, s) => ({ ...s }));
  assert.ok(isLive(same.book[id]));
  assert.deepEqual(same.moved, []);
  const moved = foldScenes({ [id]: n }, (_i, s) => ({ ...s, start: s.start + 30 }));
  assert.deepEqual(moved.moved, [id]);
  assert.equal(moved.book[id].status, "draft");
  assert.equal(moved.book[id].scene!.start, 1325);
  assert.equal(moved.book[id].reminderText, "Watch A Main");
  const gone = foldScenes({ [id]: n }, () => null);
  assert.equal(gone.book[id].scene, undefined);
  assert.deepEqual(gone.moved, [id]);
  // On load: same result, and the notice survives a reload until approved again.
  const r = reconcile({ [id]: n }, [habit()], "T1", [], (_i, s) => ({ ...s, video: "zzzzzzzzzzz" }));
  assert.deepEqual(r.moved, [id]);
  assert.equal(isLive(r.book[id]), false);
  const again = reconcile(r.book, [habit()], "T1", [], (_i, s) => ({ ...s }), r.moved);
  assert.deepEqual(again.moved, [id]);
});

test("a recording that puts the scene outside the video drops the scene and its approval, and other notes still fold", () => {
  const id = habitId(habit());
  const other = habitId(habit({ area: "B Main" }));
  const data = { series: {}, habits: { [id]: [{ series: "100", game: 1, round: 4, t: 9 }], [other]: [{ series: "200", game: 1, round: 4, t: 9 }] } };
  const recs = { "100": rec({ first_round_s: 86_400 }), "200": rec() };
  const resolve = (i: string, s: NoteScene) => {
    const at = sceneAt(data, recs, i, s);
    return at ? { ...s, ...at } : null;
  };
  const n2 = approveHabit({}, habit({ area: "B Main" }), "T1", { text: "Watch B Main", player: "OXY", drill: null, scene: { ...SCENE, series: "200" } }, "Coach", NOW);
  const f = foldScenes({ [id]: withScene(), [other]: n2 }, resolve);
  assert.equal(f.book[id].scene, undefined);
  assert.equal(isLive(f.book[id]), false);
  assert.equal(f.book[other].scene!.start, 1004);
  assert.deepEqual(f.moved.sort(), [id, other].sort());
});

// ---------- a scene in a player's link ----------

test("a player's link carries only the video id, the start, the round and the opponent", async () => {
  const n = withScene();
  const [r] = playerView([n], { opponentTeamId: "T1", forPlayer: "OXY" });
  assert.deepEqual(r.scene, { video: "abcdefghijk", start: 1295, round: 4, opponent: "MIBR" });
  const p = makePayload("OXY", "NRG", "m", "2025-08-29", [r]);
  const back = await decodeLink(await encodeLink(p));
  assert.ok(back.ok);
  assert.deepEqual(back.ok && back.payload, p);
  const s = JSON.stringify(back.ok && back.payload);
  for (const leak of ["series", "100", "2025-08-08", "date"]) assert.ok(!s.includes(leak), leak);
});

test("a reminder without a scene has no scene key, so links and signatures of before stay the same", () => {
  const n = withScene(null);
  const [r] = playerView([n], { opponentTeamId: "T1", forPlayer: "OXY" });
  assert.equal("scene" in r, false);
  assert.ok(!signature([r]).includes("scene"));
});

const pack = async (obj: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  return LINK_PREFIX + btoa(String.fromCharCode(...out)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

test("a link with a bad scene is refused; old links without one still open", async () => {
  const [r] = playerView([withScene()], { opponentTeamId: "T1", forPlayer: "OXY" });
  const base = makePayload("OXY", "NRG", "m", "2025-08-29", [r]);
  const { scene, ...old } = base.reminders[0];
  assert.ok(scene);
  assert.ok((await decodeLink(await pack({ ...base, reminders: [old] }))).ok);
  for (const bad of [
    { ...scene, video: "https://www.youtube.com/watch?v=abcdefghijk" }, { ...scene, video: "abcdefghij" }, { ...scene, video: "abcdefghij!" },
    { ...scene, start: -0.1 }, { ...scene, start: 86_400.5 }, { ...scene, start: "10" }, { ...scene, round: 0 }, { ...scene, round: 61 }, { ...scene, round: 2.5 },
    { ...scene, opponent: "" }, { ...scene, opponent: "x".repeat(61) }, { ...scene, url: "https://evil.example" }, null, "abcdefghijk",
  ]) {
    assert.deepEqual(await decodeLink(await pack({ ...base, reminders: [{ ...old, scene: bad }] })), { ok: false, error: DAMAGED }, JSON.stringify(bad));
  }
});

test("a scene makes a one-line link only a little longer", async () => {
  const a = await encodeLink(makePayload("OXY", "NRG", "Cloud9 vs NRG · VCT Americas - Stage 2 2025", "2025-08-29", playerView([withScene(null)], { opponentTeamId: "T1", forPlayer: "OXY" })));
  const b = await encodeLink(makePayload("OXY", "NRG", "Cloud9 vs NRG · VCT Americas - Stage 2 2025", "2025-08-29", playerView([withScene()], { opponentTeamId: "T1", forPlayer: "OXY" })));
  assert.ok(b.length - a.length > 0 && b.length - a.length < 90, `${a.length} -> ${b.length}`);
});
