// Written by JetBrains Junie.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { MapGroup } from "../src/prep/groups.ts";
import { listWords, mapName } from "../src/path/names.ts";
import { mapsTitle, nextMap, pathMaps, shelfOf } from "../src/path/shelf.ts";
import type { PlanGroups } from "../src/path/shelf.ts";

test("map names and word lists are formatted for sentences", () => {
  assert.equal(mapName("ascent"), "Ascent");
  assert.equal(mapName("icebox"), "Icebox");
  assert.equal(listWords([], "and"), "");
  assert.equal(listWords(["Bind"], "or"), "Bind");
  assert.equal(listWords(["Bind", "Haven"], "or"), "Bind or Haven");
  assert.equal(listWords(["Bind", "Haven"], "and"), "Bind and Haven");
  assert.equal(listWords(["Bind", "Haven", "Lotus"], "and"), "Bind, Haven and Lotus");
  assert.equal(listWords(["Bind", "Haven", "Lotus"], "or"), "Bind, Haven or Lotus");
});

test("the title names one pick and one practice map", () => {
  assert.equal(mapsTitle([{ group: "pick", maps: ["ascent"] }, { group: "practice", maps: ["pearl"] }]), "Pick Ascent. Practice Pearl.");
});

test("the title names two picks and two practice maps in plan order", () => {
  const plan: PlanGroups = [{ group: "pick", maps: ["icebox", "sunset"] }, { group: "practice", maps: ["pearl", "split"] }];
  assert.equal(mapsTitle(plan), "Pick Icebox or Sunset. Practice Pearl and Split.");
});

test("the title names three practice maps without a final comma", () => {
  assert.equal(mapsTitle([{ group: "practice", maps: ["bind", "haven", "lotus"] }]), "No clear pick. Practice Bind, Haven and Lotus.");
});

test("the title names bans only without practice maps", () => {
  assert.equal(mapsTitle([{ group: "pick", maps: ["ascent"] }, { group: "ban", maps: ["haven"] }]), "Pick Ascent. Ban Haven.");
  assert.equal(mapsTitle([{ group: "ban", maps: ["haven", "lotus"] }]), "No clear pick. Ban Haven and Lotus.");
  assert.equal(mapsTitle([{ group: "practice", maps: ["pearl"] }, { group: "ban", maps: ["haven"] }]), "No clear pick. Practice Pearl.");
});

test("the title never names usual bans or holds", () => {
  const plan: PlanGroups = [{ group: "pick", maps: ["ascent"] }, { group: "our_usual_bans", maps: ["icebox"] }, { group: "hold", maps: ["bind"] }];
  assert.equal(mapsTitle(plan), "Pick Ascent.");
  assert.equal(mapsTitle([{ group: "our_usual_bans", maps: ["icebox"] }, { group: "hold", maps: ["bind"] }]), "No clear pick.");
});

test("the title describes unknown or empty plans", () => {
  assert.equal(mapsTitle([{ group: "no_recommendation", maps: ["ascent", "bind"] }]), "We don't know this stage's maps yet.");
  assert.equal(mapsTitle([]), "We don't know this stage's maps yet.");
});

test("a single pick stands alone and usual bans follow the plan bans", () => {
  const plan: PlanGroups = [
    { group: "pick", maps: ["ascent"] }, { group: "practice", maps: ["pearl", "split"] },
    { group: "ban", maps: ["lotus"] }, { group: "our_usual_bans", maps: ["icebox"] }, { group: "hold", maps: ["bind"] },
  ];
  assert.deepEqual(shelfOf(plan), {
    all: null,
    groups: [{ key: "pick", maps: ["ascent"] }, { key: "practice", maps: ["pearl", "split"] },
      { key: "ban", maps: ["lotus", "icebox"] }, { key: "hold", maps: ["bind"] }],
    one: { key: "pick", maps: ["ascent"] },
    top: [{ key: "practice", maps: ["pearl", "split"] }],
    bottom: [{ key: "ban", maps: ["lotus", "icebox"] }, { key: "hold", maps: ["bind"] }],
    usualBans: ["icebox"],
  });
});

test("two picks and practice occupy the top row", () => {
  const plan: PlanGroups = [
    { group: "pick", maps: ["icebox", "sunset"] }, { group: "practice", maps: ["pearl"] }, { group: "ban", maps: ["haven"] },
  ];
  assert.deepEqual(shelfOf(plan), {
    all: null, groups: [{ key: "pick", maps: ["icebox", "sunset"] }, { key: "practice", maps: ["pearl"] }, { key: "ban", maps: ["haven"] }],
    one: null, top: [{ key: "pick", maps: ["icebox", "sunset"] }, { key: "practice", maps: ["pearl"] }],
    bottom: [{ key: "ban", maps: ["haven"] }], usualBans: [],
  });
});

test("two picks with all five groups fill the top and bottom rows", () => {
  const plan: PlanGroups = [
    { group: "pick", maps: ["atlas", "boreal"] },
    { group: "practice", maps: ["canyon"] },
    { group: "ban", maps: ["delta"] },
    { group: "our_usual_bans", maps: ["ember"] },
    { group: "hold", maps: ["forest"] },
  ];
  const shelf = shelfOf(plan);
  assert.equal(shelf.one, null);
  assert.deepEqual(shelf.top, [{ key: "pick", maps: ["atlas", "boreal"] }, { key: "practice", maps: ["canyon"] }]);
  assert.deepEqual(shelf.bottom, [{ key: "ban", maps: ["delta", "ember"] }, { key: "hold", maps: ["forest"] }]);
});

test("without a pick, practice is on top and usual bans form a ban group", () => {
  const plan: PlanGroups = [
    { group: "practice", maps: ["split"] }, { group: "our_usual_bans", maps: ["icebox", "lotus"] }, { group: "hold", maps: ["bind"] },
  ];
  assert.deepEqual(shelfOf(plan), {
    all: null, groups: [{ key: "practice", maps: ["split"] }, { key: "ban", maps: ["icebox", "lotus"] }, { key: "hold", maps: ["bind"] }],
    one: null, top: [{ key: "practice", maps: ["split"] }], bottom: [{ key: "ban", maps: ["icebox", "lotus"] }, { key: "hold", maps: ["bind"] }],
    usualBans: ["icebox", "lotus"],
  });
});

test("without a pick or practice, the first remaining group is on top", () => {
  assert.deepEqual(shelfOf([{ group: "ban", maps: ["lotus"] }, { group: "hold", maps: ["bind"] }]), {
    all: null, groups: [{ key: "ban", maps: ["lotus"] }, { key: "hold", maps: ["bind"] }], one: null,
    top: [{ key: "ban", maps: ["lotus"] }], bottom: [{ key: "hold", maps: ["bind"] }], usualBans: [],
  });
});

test("a single pick leaves the first other group on top when there is no practice", () => {
  const plan: PlanGroups = [{ group: "pick", maps: ["ascent"] }, { group: "ban", maps: ["lotus"] }, { group: "hold", maps: ["bind"] }];
  const shelf = shelfOf(plan);
  assert.deepEqual(shelf.one, { key: "pick", maps: ["ascent"] });
  assert.deepEqual(shelf.top, [{ key: "ban", maps: ["lotus"] }]);
  assert.deepEqual(shelf.bottom, [{ key: "hold", maps: ["bind"] }]);
});

test("one group and empty plans leave unused shelf positions empty", () => {
  assert.deepEqual(shelfOf([{ group: "pick", maps: ["ascent"] }]), {
    all: null, groups: [{ key: "pick", maps: ["ascent"] }], one: { key: "pick", maps: ["ascent"] }, top: [], bottom: [], usualBans: [],
  });
  assert.deepEqual(shelfOf([{ group: "hold", maps: ["bind"] }]), {
    all: null, groups: [{ key: "hold", maps: ["bind"] }], one: null, top: [{ key: "hold", maps: ["bind"] }], bottom: [], usualBans: [],
  });
  assert.deepEqual(shelfOf([]), { all: null, groups: [], one: null, top: [], bottom: [], usualBans: [] });
});

test("unknown maps occupy only all, in plan order", () => {
  assert.deepEqual(shelfOf([{ group: "no_recommendation", maps: ["bind", "ascent"] }]), {
    all: ["bind", "ascent"], groups: [], one: null, top: [], bottom: [], usualBans: [],
  });
});

test("empty plan groups do not create shelf groups or affect the title", () => {
  const plan: PlanGroups = [{ group: "pick", maps: [] }, { group: "practice", maps: [] }, { group: "ban", maps: ["haven"] }];
  assert.equal(mapsTitle(plan), "No clear pick. Ban Haven.");
  assert.deepEqual(shelfOf(plan), {
    all: null, groups: [{ key: "ban", maps: ["haven"] }], one: null, top: [{ key: "ban", maps: ["haven"] }], bottom: [], usualBans: [],
  });
});

test("the next-map path prefers picks then practice regardless of watched players", () => {
  const plan: PlanGroups = [
    { group: "pick", maps: ["sunset", "ascent"] }, { group: "practice", maps: ["split", "pearl"] }, { group: "ban", maps: ["lotus"] },
  ];
  assert.deepEqual(pathMaps(plan, (map) => map === "lotus" ? 2 : 0), ["sunset", "ascent", "split", "pearl"]);
  assert.deepEqual(pathMaps([{ group: "practice", maps: ["split", "pearl"] }, { group: "ban", maps: ["lotus"] }], () => 0), ["split", "pearl"]);
});

test("without picks or practice, the path prefers watched maps in shelf order", () => {
  const plan: PlanGroups = [
    { group: "ban", maps: ["lotus", "haven"] }, { group: "our_usual_bans", maps: ["icebox"] }, { group: "hold", maps: ["bind"] },
  ];
  assert.deepEqual(pathMaps(plan, (map) => map === "haven" || map === "bind" ? 1 : 0), ["haven", "bind"]);
  assert.deepEqual(pathMaps([{ group: "no_recommendation", maps: ["bind", "ascent", "lotus"] }], (map) => map === "ascent" ? 2 : 0), ["ascent"]);
});

test("without watched maps, the path includes the whole shelf", () => {
  const plan: PlanGroups = [{ group: "ban", maps: ["lotus"] }, { group: "our_usual_bans", maps: ["icebox"] }, { group: "hold", maps: ["bind"] }];
  assert.deepEqual(pathMaps(plan, () => 0), ["lotus", "icebox", "bind"]);
  assert.deepEqual(pathMaps([{ group: "no_recommendation", maps: ["bind", "ascent"] }], () => 0), ["bind", "ascent"]);
  assert.deepEqual(pathMaps([], () => 0), []);
});

test("functions leave inputs untouched and do not return input arrays", () => {
  const maps = Object.freeze(["ascent"]);
  const usual = Object.freeze(["icebox"]);
  const plan: PlanGroups = Object.freeze([Object.freeze({ group: "pick", maps }), Object.freeze({ group: "our_usual_bans", maps: usual })]);
  const words = Object.freeze(["Bind", "Haven"]);
  assert.equal(listWords(words, "and"), "Bind and Haven");
  assert.equal(mapsTitle(plan), "Pick Ascent.");
  const shelf = shelfOf(plan);
  const path = pathMaps(plan, () => 0);
  for (const array of [shelf.usualBans, ...shelf.groups.map((group) => group.maps), path]) {
    assert.notEqual(array, maps);
    assert.notEqual(array, usual);
  }
  const unknown = Object.freeze(["bind", "lotus"]);
  const unknownPlan: PlanGroups = Object.freeze([Object.freeze({ group: "no_recommendation", maps: unknown })]);
  const unknownShelf = shelfOf(unknownPlan);
  const unknownPath = pathMaps(unknownPlan, () => 0);
  assert.notEqual(unknownShelf.all, unknown);
  assert.notEqual(unknownPath, unknown);
  shelf.groups[0].maps.push("madeup");
  shelf.usualBans.push("madeup");
  path.push("madeup");
  unknownShelf.all?.push("madeup");
  unknownPath.push("madeup");
  assert.deepEqual(maps, ["ascent"]);
  assert.deepEqual(usual, ["icebox"]);
  assert.deepEqual(unknown, ["bind", "lotus"]);
  assert.deepEqual(words, ["Bind", "Haven"]);
});

test("seeded plans place every map once and never repeat or invent a path map", () => {
  let seed = 193;
  const random = () => (seed = (seed * 16807) % 2147483647);
  const names = ["atlas", "boreal", "canyon", "delta", "ember", "forest", "grove", "harbor", "island"];
  const keys: MapGroup[] = ["pick", "practice", "ban", "our_usual_bans", "hold"];
  for (let i = 0; i < 1000; i++) {
    const groups: { group: MapGroup; maps: string[] }[] = keys.map((group) => ({ group, maps: [] }));
    const count = random() % (names.length + 1);
    const unknown = random() % 5 === 0;
    if (unknown) groups.splice(0, groups.length, { group: "no_recommendation", maps: names.slice(0, count) });
    else for (const name of names.slice(0, count)) groups[random() % groups.length].maps.push(name);
    const plan = groups.filter((group) => group.maps.length > 0);
    const inputMaps = plan.flatMap((group) => group.maps);
    const shelf = shelfOf(plan);
    const shelfMaps = shelf.all ?? shelf.groups.flatMap((group) => group.maps);
    assert.deepEqual([...shelfMaps].sort(), [...inputMaps].sort(), `shelf maps in plan ${i}`);
    const placed = [...(shelf.one ? [shelf.one] : []), ...shelf.top, ...shelf.bottom];
    assert.equal(placed.length, shelf.groups.length, `group count in plan ${i}`);
    const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
    assert.deepEqual(placed.sort(byKey), [...shelf.groups].sort(byKey), `group placement in plan ${i}`);
    const path = pathMaps(plan, (map) => names.indexOf(map) % 3 === 0 ? 1 : 0);
    assert.equal(new Set(path).size, path.length, `unique path in plan ${i}`);
    assert.ok(path.every((map) => inputMaps.includes(map)), `path belongs to plan ${i}`);
  }
});

test("nextMap returns the following path map, the first when off the path, and null after the last", () => {
  const plan: PlanGroups = [
    { group: "pick", maps: ["ascent"] },
    { group: "practice", maps: ["pearl", "split"] },
    { group: "ban", maps: ["lotus"] },
  ];
  assert.equal(nextMap(plan, () => 0, "ascent"), "pearl");
  assert.equal(nextMap(plan, () => 0, "lotus"), "ascent");
  assert.equal(nextMap(plan, () => 0, "split"), null);
  assert.equal(nextMap([], () => 0, "lotus"), null);
});
