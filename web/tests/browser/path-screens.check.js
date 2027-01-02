// Check of the new screens: the opponents, a match's maps, the five on a map, a player's habit with its video, and the
// numbers behind them (run in a browser, not by `npm test`: it needs the page with match data). Every screen of every
// match at seven window sizes. On each it looks for:
//  - text that is cut, leaves its box or the window, or lies on other text
//  - sideways scrolling; wider than 1000 px also any scrolling, since a screen there is as high as the window
//  - pictures that did not load or are tiny, and console errors, "undefined" or "NaN"
//  - too much to read at first: 60 words and 6 numbers at most, 7 when the time of a habit has two ("20 to 40 seconds
//    in"); dates and names are not counted as numbers; the video and the "Why we say this" screens may say more
//  - the focus on the screen's title, a page title of its own, and links that lead to a screen of the page
//  - on a habit: a face, label, piece or letter that hides another, words on the left that move between the map, the
//    video and the reasons, a video that starts at the wrong second, "Watch it happen" without a video or missing
//  - a map drawn from one of the retired 3D models (plan 2026-12-28: every map is the flat minimap, hasModel is false,
//    no .spot--model, no picture from models/*.webp), or a flat map whose marks are the wrong size
//  - in the look chosen with globalThis.PATH_LOOK ("white" or "black"; none: the device's): text that is below 4.5:1
//    against what it stands on (3:1 for large text) on every screen, so a colour that fails shows up as a problem
// Then, once each: from the opponents to the last map with the keyboard alone, Back and Forward, wrong addresses (they
// open the closest screen above and correct the address), the video's buttons and Escape with a stand-in for YouTube, a
// blocked YouTube, matches without match_path.json, reminder_candidates.json or match_scenes.json, a failed file and "Try
// again", and pictures that never come; writing, changing and taking off a line, the example, a copied link, storage that
// is full, two tabs, and the lines of prep.html; the two looks (first visit follows the device, the switch, the choice
// kept after a reload, a second tab, storage that is blocked, the player's link page, print always white). Nothing is
// loaded from YouTube.
// Prints the problems; an empty list is a pass. "skipped" names what the matches at hand could not show.
//
// It is a Playwright function `async (page) => ...` like teams-screens.check.js. Make matches with
// `node tests/browser/made-up.mjs <folder outside the repo>` (or use real ones), start the page with PREP_DATA_DIR set to
// that folder (a dev server: a build has no match data), set PATH_BASE below to its address, and run this file with
// Playwright's page. No data is in this file.
async (page) => {
  const BASE = globalThis.PATH_BASE ?? "http://127.0.0.1:5173";
  // Which look the screens are checked in: "white", "black", or none (the device's, which is white here).
  const LOOK = globalThis.PATH_LOOK ?? null;
  const DESKTOP_ONLY = !!globalThis.PATH_DESKTOP_ONLY;
  const SIZES = [[1440, 900], [1210, 760], [390, 844], [1920, 1080], [1366, 650], [1024, 768], [820, 1180]].filter(([w]) => !DESKTOP_ONLY || w >= 1024);
  const PAGES = globalThis.PATH_PAGES ?? 10;
  const MOST = { words: 60, numbers: 6 };
  const started = Date.now();
  const problems = [];
  const bad = (where, what) => problems.push(`${where}: ${what}`);
  const skipped = []; // what these matches cannot show; the made-up ones show everything

  // YouTube stays out of it: an empty player and a script that never answers, unless a check below brings its own.
  const YOUTUBE = /https:\/\/(www\.)?youtube\.com\//;
  const quiet = (r) => (r.request().url().includes("iframe_api") ? r.fulfill({ contentType: "text/javascript", body: "" }) : r.fulfill({ contentType: "text/html", body: "<!doctype html><title>video</title>" }));
  await page.context().route(YOUTUBE, quiet);
  // A chosen look is stored the way the switch does it, before any page of this check loads.
  if (LOOK) await page.context().addInitScript((l) => { try { localStorage.setItem("opponent-scout:look", l); } catch { /* blocked */ } }, LOOK);

  // ---- every screen there is, from the files
  await page.goto(`${BASE}/path.html`);
  const get = (name) =>
    page.evaluate(async (n) => {
      const res = await fetch(`prep-data/${n}`);
      return res.ok ? res.json() : null;
    }, name);
  const recordings = await page.evaluate(async () => (await import(new URL("src/prep/recordings.ts", window.location.href).href)).BUILT_IN_RECORDINGS);
  const keyOf = (h) => [h.player.id, h.map, h.side, h.ability.key, h.area, h.window.index].join("|");
  /** The habits with a screen of their own: in the order of match_path.json, one per player, nobody who is gone. */
  const shownOn = (path, candidates, map) => {
    const data = path?.maps[map];
    const done = new Set((data?.gone ?? []).map((p) => p.id));
    return (data?.habits ?? []).map((k) => candidates.find((c) => keyOf(c) === k)).filter((h) => h?.spot && !done.has(h.player.id) && done.add(h.player.id));
  };
  /** Where its videos have to start: newest game first, five seconds before the cast, three before the round. */
  const clipsOf = (h, scenes) => {
    const games = [...h.evidence].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).map((e) => `${e.series_id}-${e.game_number}`);
    return (scenes?.habits[keyOf(h)] ?? [])
      .filter((x) => recordings[x.series] && games.includes(`${x.series}-${x.game}`))
      .sort((a, b) => games.indexOf(`${a.series}-${a.game}`) - games.indexOf(`${b.series}-${b.game}`) || a.round - b.round)
      .map((x) => {
        const rec = recordings[x.series];
        const added = rec.fixes.filter((f) => f.game < x.game || (f.game === x.game && f.from_round <= x.round)).reduce((n, f) => n + f.add_s, 0);
        return { id: `${x.series}-${x.game}-${x.round}`, video: rec.video_id, start: Math.max(0, rec.first_round_s + x.t + added - (h.window.index === 4 ? 3 : 5)) };
      });
  };
  const list = await get("matches.json");
  const isMadeUp = list.some((m) => m.league === "Test League");
  const closeMaps = await page.evaluate(async () => {
    const { readCloseFiles } = await import(new URL("src/path/closeFiles.ts", window.location.href).href);
    const json = async (name) => {
      const res = await fetch(`models/${name}`);
      return res.ok ? res.json().catch(() => null) : null;
    };
    const areas = await json("areas.json");
    const maps = await Promise.all(Object.keys(areas?.maps ?? {}).map(async (map) => {
      const close = readCloseFiles(map, areas, await json(`close/${map}.json`));
      return close ? [map, { own: close.own }] : null;
    }));
    return Object.fromEntries(maps.filter(Boolean));
  });
  const habitMap = (h) => ({
    map: h.map, close: closeMaps[h.map] ?? null, area: h.area,
    rounds: h.rounds_seen, points: h.spot.points?.length ?? null,
  });
  const indexData = isMadeUp
    ? await page.evaluate(
        async (opps) => (await import(new URL("tests/browser/made-up-teams.mjs", window.location.href).href)).madeUpIndex(opps),
        list.map((m) => m.them),
      )
    : await page.evaluate(async () => {
        const res = await fetch("data/index.json");
        return res.ok ? res.json() : null;
      });
  const madeUpIndexJson = isMadeUp ? JSON.stringify(indexData) : null;
  const routeIndex = async (ctx) => {
    if (madeUpIndexJson) {
      await ctx.route(/\/data\/index\.json$/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: madeUpIndexJson }));
    }
  };
  const watchOwnPaths = (ctx) => {
    ctx.on("request", (req) => {
      if (/\/paths\/(79|3429)\.json(?:$|\?)/.test(req.url())) bad("own teams", `requested ${req.url()}`);
    });
  };
  const ownWindow = async () => {
    const ctx = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.route(YOUTUBE, quiet);
    if (LOOK) await ctx.addInitScript((l) => { try { localStorage.setItem("opponent-scout:look", l); } catch { /* blocked */ } }, LOOK);
    await routeIndex(ctx);
    watchOwnPaths(ctx);
    return ctx;
  };
  await routeIndex(page.context());
  watchOwnPaths(page.context());

  const screens = [{ at: "?", kind: "opponents" }];
  const mapsOf = new Map();
  const exampleMatch = { series: null, firstHabit: null };
  const fourHabitMap = { series: null, map: null, habits: [] };
  const afterInfo = []; // per-match summary for the once checks (no after.ts)
  const isInt = (v) => typeof v === "number" && Number.isInteger(v) && v >= 0;
  for (const m of list) {
    const prep = await get(`${m.series}/match_prep.json`);
    const path = await get(`${m.series}/match_path.json`);
    const candidates = (await get(`${m.series}/reminder_candidates.json`))?.candidates ?? [];
    const scenes = await get(`${m.series}/match_scenes.json`);
    const rawExample = await get(`${m.series}/example_lines.json`);
    const rawOutcome = await get(`${m.series}/match_outcome.json`);
    const rawRemOut = await get(`${m.series}/reminder_outcome.json`);
    const q = `?match=${m.series}`;
    mapsOf.set(m.series, prep.maps.map((x) => x.map));
    screens.push({ at: q, kind: "veto" }, { at: `${q}&show=why`, kind: "numbers" });
    for (const { map } of prep.maps.slice(0, 2)) screens.push({ at: `${q}&open=${map}`, kind: "veto" });
    let matchHasHabit = false;
    const shownAll = [];
    for (const { map } of prep.maps) {
      screens.push({ at: `${q}&map=${map}`, kind: "five" });
      if (path?.maps[map]?.games) screens.push({ at: `${q}&map=${map}&show=why`, kind: "numbers" });
      const shown = shownOn(path, candidates, map);
      shownAll.push(...shown);
      if (shown.length >= 4 && !fourHabitMap.series) {
        fourHabitMap.series = m.series;
        fourHabitMap.map = map;
        fourHabitMap.habits = shown.slice(0, 4).map((h) => `${q}&map=${map}&habit=${h.player.id}`);
      }
      for (const h of shown) {
        matchHasHabit = true;
        const at = `${q}&map=${map}&habit=${h.player.id}`;
        if (!exampleMatch.firstHabit && rawExample) exampleMatch.firstHabit = at;
        const clips = clipsOf(h, scenes);
        screens.push(
          { at, kind: "habit", of: at, clips, two: [1, 2].includes(h.window.index), picture: habitMap(h) },
          { at: `${at}&show=map`, kind: "whole", of: at, clips, two: [1, 2].includes(h.window.index), picture: habitMap(h) },
          { at: `${at}&show=why`, kind: "numbers", of: at, clips },
          { at: `${at}&show=tell`, kind: "tell", of: at, clips, picture: habitMap(h) },
        );
        if (clips.length) screens.push({ at: `${at}&show=clip`, kind: "clip", of: at, clips });
      }
    }
    if (matchHasHabit) {
      const examplePlayers = rawExample
        ? await page.evaluate(
            async ({ raw, series, cands, sc }) => {
              const { readExampleLines: rd, exampleSeed: seed } = await import(new URL("src/path/lines.ts", window.location.href).href);
              const { clipsOf: cl } = await import(new URL("src/path/habits.ts", window.location.href).href);
              const { BUILT_IN_RECORDINGS: recs } = await import(new URL("src/prep/recordings.ts", window.location.href).href);
              const { C9_PLAYERS } = await import(new URL("src/prep/names.ts", window.location.href).href);
              const seeded = seed(rd(raw, series), cands, (h) => cl(h, sc, recs));
              return C9_PLAYERS.filter((p) => seeded.some((s) => s.player === p));
            },
            { raw: rawExample, series: m.series, cands: candidates, sc: scenes },
          )
        : [];
      if (examplePlayers.length && !exampleMatch.series) exampleMatch.series = m.series;
      screens.push({ at: `${q}&view=sheet`, kind: "sheet", example: examplePlayers.length > 0 });
      for (const p of examplePlayers) screens.push({ at: `${q}&view=sheet&player=${p}`, kind: "player" });
    }
    // After-the-match screens, computed directly from the JSON files without importing after.ts.
    const played =
      rawOutcome && rawOutcome.target_series_id === m.series && Array.isArray(rawOutcome.maps)
        ? rawOutcome.maps.flatMap((x) => {
            if (!x || typeof x.map !== "string" || !x.map || !isInt(x.team1_score) || !isInt(x.team2_score)) return [];
            if (x.team1_id !== m.us.id && x.team2_id !== m.us.id) return [];
            const firstTeam = x.team1_id === m.us.id;
            return [{ map: x.map.toLowerCase(), us: firstTeam ? x.team1_score : x.team2_score, them: firstTeam ? x.team2_score : x.team1_score }];
          })
        : [];
    let hasAfterHabits = false;
    let hasAfterMaps = false;
    if (played.length) {
      const remRows = new Map();
      if (rawRemOut && rawRemOut.target === m.series && Array.isArray(rawRemOut.rows)) {
        for (const row of rawRemOut.rows) {
          if (!row || row.list !== "candidates" || !row.player || !row.ability || !row.window) continue;
          const res = row.result;
          let parsed = null;
          if ((res === "appeared" || res === "did not appear") && isInt(row.new_rounds) && isInt(row.new_eligible)) {
            parsed = { is: row.in_25pct === true ? "back" : "not", rounds: row.new_rounds, of: row.new_eligible };
          } else if (res === "map not played") {
            parsed = { is: "map" };
          } else if (typeof res === "string" && res.startsWith("no chance")) {
            parsed = { is: /\d/.test(res) ? "short" : "agent" };
          }
          if (parsed) remRows.set(keyOf(row), parsed);
        }
      }
      const judged = shownAll.flatMap((h) => {
        const result = remRows.get(keyOf(h));
        return result ? [{ habit: h, result }] : [];
      });
      if (judged.length) {
        hasAfterHabits = true;
        const had = judged.filter((x) => x.result.is === "back" || x.result.is === "not");
        const onPics = had.length ? had : judged;
        const picMaps = [...new Set(onPics.map((x) => x.habit.map))].slice(0, 3);
        const byMap = Object.fromEntries(
          picMaps.map((mp) => {
            const ms = onPics.filter((x) => x.habit.map === mp);
            return [
              mp,
              {
                checks: ms.filter((x) => x.result.is === "back").map((x) => x.habit.player.name).sort(),
                crosses: ms.filter((x) => x.result.is === "not").map((x) => x.habit.player.name).sort(),
              },
            ];
          }),
        );
        const byRow = Object.fromEntries(
          judged.map(({ habit: h, result: r }) => [
            `${q}&map=${h.map}&habit=${h.player.id}`,
            {
              before: `${h.rounds_seen} of ${h.eligible_rounds} rounds`,
              after: r.is === "back" || r.is === "not" ? `${r.rounds} of ${r.of} rounds` : { map: "not played", agent: `not on ${h.agent === "kay/o" ? "KAY/O" : h.agent[0].toUpperCase() + h.agent.slice(1)}`, short: "too few rounds" }[r.is],
              sign: r.is === "back" ? "back" : r.is === "not" ? "not" : null,
            },
          ]),
        );
        screens.push(
          { at: `${q}&view=after`, kind: "after", afterPics: byMap },
          { at: `${q}&view=after&show=why`, kind: "numbers", afterRows: { count: judged.length, rows: byRow } },
        );
      }
      // Advice maps from prep.orders (ban, pick, practice), without after.ts.
      if (prep.pool?.status === "known") {
        const allNames = prep.maps.map((x) => x.map);
        const used = new Set();
        const take = (arr) => (arr ?? []).map((x) => x.map).filter((mp) => allNames.includes(mp) && !used.has(mp) && used.add(mp));
        const pick = take(prep.orders?.pick_order);
        const practice = take(prep.orders?.practice_order);
        const ban = take(prep.orders?.ban_order);
        if (pick.length || practice.length || ban.length) {
          hasAfterMaps = true;
          const playedOn = (arr) => played.filter((x) => arr.includes(x.map));
          const listKey = [ban, pick, practice].find((arr) => playedOn(arr).length > 0);
          let expectedScore = null;
          if (listKey) {
            const top = [...playedOn(listKey)].sort((a, b) => Math.abs(b.us - b.them) - Math.abs(a.us - a.them))[0];
            expectedScore = `${top.us}–${top.them}`;
          }
          screens.push(
            { at: `${q}&view=after-maps`, kind: "after-maps", afterScore: expectedScore },
            { at: `${q}&view=after-maps&show=why`, kind: "numbers" },
          );
        }
      }
    }
    const sampleMap = prep.maps.find((x) => path?.maps[x.map]?.games > 0 && shownOn(path, candidates, x.map).length > 0)?.map ?? null;
    const sampleHabit = sampleMap ? shownOn(path, candidates, sampleMap)[0].player.id : null;
    afterInfo.push({ series: m.series, hasOutcome: played.length > 0, hasHabits: hasAfterHabits, hasMaps: hasAfterMaps, hasSheet: matchHasHabit, sampleMap, sampleHabit });
  }
  // ---- step 8: the table of all teams and selected teams, computed directly from data/index.json without table.ts
  const LABEL_MAP = {
    "Game Changers NA": "GC North America",
    "Game Changers Brazil": "GC Brazil",
    "Game Changers LATAM": "GC LATAM",
    "Game Changers EMEA": "GC EMEA",
    "Game Changers Asia-Pacific": "GC Asia-Pacific",
    "Game Changers Championship": "GC Championship",
  };
  const foldText = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const slugOf = (label) => foldText(label).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const shortName = (n) => n.replace(/\s*\(\d+\)$/, "").replace(/\s+esports$/i, "");
  const capMap = (m) => m[0].toUpperCase() + m.slice(1);
  const gamesText = (n) => `${n} ${n === 1 ? "game" : "games"}`;
  const yearsText = (from, to) => {
    const a = Number(from.slice(0, 4));
    const b = Number(to.slice(0, 4));
    return a === b ? String(a) : b === a + 1 ? `${a} and ${b}` : `${a} to ${b}`;
  };
  const OUR_IDS = new Set(["79", "3429"]);
  const matchOfId = (id) => list.find((m) => m.them.id === id)?.series ?? null;
  const rawTeams = (indexData?.teams ?? []).filter((t) => t && t.team_id && t.name?.trim() && t.category && t.last_played && t.n_games > 0).map((t) => ({ ...t, name: t.name.trim() }));
  const leagues = [];
  const allTeamById = new Map();
  for (const l of indexData?.leagues ?? []) {
    if (!l?.category || !Array.isArray(l.maps) || !l.maps.length) continue;
    const label = LABEL_MAP[l.category] ?? l.category;
    const slug = slugOf(label);
    const maps = l.maps.map((m) => m.toLowerCase());
    const here = rawTeams.filter((r) => r.category === l.category);
    const named = here.map((r) => {
      const from = r.first_played ?? r.last_played;
      const base = shortName(r.name) || r.name;
      const same = here.filter((x) => foldText(shortName(x.name) || x.name) === foldText(base));
      const y = yearsText(from, r.last_played);
      const name = same.length === 1 ? base : same.some((x) => x.team_id !== r.team_id && yearsText(x.first_played ?? x.last_played, x.last_played) === y) ? r.name : `${base} ${y}`;
      const played = (r.maps ?? []).flatMap((x) => {
        if (!x?.map || !(x.n_games > 0) || !x.rounds || !(x.rounds.played > 0)) return [];
        const pct = Math.round((100 * x.rounds.won) / x.rounds.played);
        const grade = x.n_games < 3 ? "few" : pct >= 55 ? "strong" : pct <= 45 ? "weak" : "even";
        return [{ map: x.map.toLowerCase(), games: x.n_games, of: x.rounds.played, won: x.rounds.won, pct, grade }];
      });
      return {
        id: r.team_id,
        name,
        league: slug,
        ours: OUR_IDS.has(r.team_id),
        games: r.n_games,
        wins: Math.min(r.n_wins ?? 0, r.n_games),
        maps: new Map(played.map((x) => [x.map, x])),
        now: (r.current_maps ?? []).map((m) => m.toLowerCase()),
      };
    });
    if (!named.length) continue;
    named.sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games || a.name.localeCompare(b.name, "en"));
    for (const t of named) allTeamById.set(t.id, t);
    const others = named.filter((t) => !t.ours);
    leagues.push({
      slug,
      label,
      maps,
      us: named.find((t) => t.ours) ?? null,
      teams: others.filter((t) => t.games >= 10),
      few: others.filter((t) => t.games < 10),
    });
  }
  const homeLeague = leagues.find((l) => l.label === "VCT Americas") ?? leagues[0];
  const byRate = (a, b) => b.won / b.of - a.won / a.of || b.games - a.games || a.map.localeCompare(b.map);
  const endsFor = (t, maps) => {
    const judged = maps.flatMap((m) => (t.maps.has(m) ? [t.maps.get(m)] : [])).filter((m) => m.grade !== "few").sort(byRate);
    return judged.length > 1 ? { best: judged[0], weakest: judged.at(-1) } : null;
  };
  const groupsFor = (t) => {
    const played = t.now.flatMap((m) => (t.maps.has(m) ? [t.maps.get(m)] : []));
    return ["strong", "even", "weak", "few"]
      .map((grade) => ({
        grade,
        maps: played.filter((m) => m.grade === grade).sort(grade === "few" ? (a, b) => b.games - a.games || a.map.localeCompare(b.map) : byRate),
      }))
      .filter((g) => g.maps.length > 0);
  };

  for (const l of leagues) {
    const mainRows = [...(l.us ? [l.us] : []), ...l.teams];
    const rowSpec = (t) => {
      const ends = endsFor(t, l.maps);
      return {
        name: t.name,
        grades: l.maps.map((m) => t.maps.get(m)?.grade ?? "few"),
        numbers: l.maps.map((m) => {
          const on = t.maps.get(m);
          return on ? `${on.pct}% ${gamesText(on.games)}` : "–";
        }),
        ends: ends ? [capMap(ends.best.map), capMap(ends.weakest.map)] : ["–", "–"],
      };
    };
    const check = { main: mainRows.map(rowSpec), few: l.few.map(rowSpec) };
    screens.push(
      { at: `?teams=${l.slug}`, kind: "table", tableCheck: check },
      { at: `?teams=${l.slug}&show=why`, kind: "numbers", tableNumbersCheck: check },
    );
  }

  // Pick teams to check (up to 12: teams with a paths/<id>.json file + 2 without one; never our own two).
  const nonMatchTeams = [...allTeamById.values()].filter((t) => !t.ours && !matchOfId(t.id));
  const teamPathById = new Map();
  let chosenTeams = [];
  if (isMadeUp) {
    const madeUpWithFile = ["6101", "6102", "6103", "6104", "6105", "6106"].map((id) => allTeamById.get(id)).filter(Boolean);
    for (const t of madeUpWithFile) {
      const f = await get(`paths/${t.id}.json`);
      if (f && f.kind === "team_path" && f.team_id === t.id) teamPathById.set(t.id, f);
    }
    const noFile = [allTeamById.get("6111"), nonMatchTeams.find((t) => Number(t.id) >= 6200 && groupsFor(t).flatMap((g) => g.maps).length === 7)].filter(Boolean);
    chosenTeams = [...madeUpWithFile, ...noFile];
  } else {
    const withFile = [];
    const withoutFile = [];
    for (const t of nonMatchTeams) {
      const f = await get(`paths/${t.id}.json`);
      if (f && f.kind === "team_path" && f.team_id === t.id) {
        teamPathById.set(t.id, f);
        withFile.push(t);
      } else {
        withoutFile.push(t);
      }
    }
    const mapCount = (t) => groupsFor(t).flatMap((g) => g.maps).length;
    const picks = new Set();
    const add = (t) => {
      if (t && picks.size < 10) picks.add(t);
    };
    const by = (fn) => [...withFile].sort((a, b) => fn(b) - fn(a))[0];
    add(by(mapCount));
    add(by((t) => -mapCount(t)));
    add(by((t) => t.name.length));
    add(by((t) => t.games));
    add(by((t) => -t.games));
    add(by((t) => teamPathById.get(t.id)?.habits?.length ?? 0));
    for (const l of leagues) add(withFile.find((t) => t.league === l.slug));
    for (const t of withFile) add(t);
    chosenTeams = [...picks, ...withoutFile.slice(0, 2)].slice(0, 12);
  }

  let sampleTeamHabit = null; // { teamId, map, playerId }
  let sampleTeamWithFile = null;
  let sampleTeamUnplayedMap = null;
  for (const t of chosenTeams) {
    const f = teamPathById.get(t.id) ?? null;
    const grps = groupsFor(t);
    const playedMaps = grps.flatMap((g) => g.maps.map((m) => m.map));
    const watched = Object.fromEntries(playedMaps.map((m) => [m, new Set((f?.maps?.[m]?.habits ?? []).map((k) => k.split("|")[0])).size]));
    screens.push(
      { at: `?team=${t.id}`, kind: "team-maps", teamCheck: { groups: grps.map((g) => ({ grade: g.grade, maps: g.maps.map((m) => m.map) })), watched, hasFile: !!f } },
      { at: `?team=${t.id}&show=why`, kind: "numbers" },
    );
    if (f) {
      if (!sampleTeamWithFile) sampleTeamWithFile = t;
      if (!sampleTeamUnplayedMap) {
        const unplayed = ["abyss", "ascent", "bind", "breeze", "corrode", "fracture", "haven", "icebox", "lotus", "pearl", "split", "sunset"].find((m) => !playedMaps.includes(m));
        if (unplayed) sampleTeamUnplayedMap = { teamId: t.id, map: unplayed };
      }
      const cands = f.habits ?? [];
      for (const m of playedMaps) {
        screens.push({ at: `?team=${t.id}&map=${m}`, kind: "five" });
        if (f.maps?.[m]?.games) screens.push({ at: `?team=${t.id}&map=${m}&show=why`, kind: "numbers" });
        const shown = shownOn(f, cands, m);
        for (const h of shown) {
          const at = `?team=${t.id}&map=${m}&habit=${h.player.id}`;
          if (!sampleTeamHabit) sampleTeamHabit = { teamId: t.id, map: m, playerId: h.player.id };
          const clips = clipsOf(h, f.scenes);
          screens.push(
            { at, kind: "habit", of: at, clips, two: [1, 2].includes(h.window.index), picture: habitMap(h) },
            { at: `${at}&show=map`, kind: "whole", of: at, clips, two: [1, 2].includes(h.window.index), picture: habitMap(h) },
            { at: `${at}&show=why`, kind: "numbers", of: at, clips },
          );
          if (clips.length) screens.push({ at: `${at}&show=clip`, kind: "clip", of: at, clips });
        }
      }
    }
  }

  if (isMadeUp && new Set(screens.filter((s) => s.kind === "habit" && s.picture.close).map((s) => s.picture.map)).size !== 13) {
    bad("made-up habits", "the close-up checks need a habit on each of the thirteen maps");
  }

  const known = new Set([
    "?teams=",
    ...leagues.flatMap((l) => [`?teams=${l.slug}`, `?teams=${l.slug}&show=why`]),
    ...[...allTeamById.values()]
      .filter((t) => !t.ours)
      .flatMap((t) => {
        const ms = matchOfId(t.id);
        const lMaps = leagues.find((l) => l.slug === t.league)?.maps ?? [];
        const allM = [...new Set([...lMaps, ...t.now])];
        return ms ? [`?match=${ms}`, ...allM.map((m) => `?match=${ms}&map=${m}`)] : [`?team=${t.id}`, ...allM.map((m) => `?team=${t.id}&map=${m}`)];
      }),
    ...[...mapsOf.keys()].map((series) => `?match=${series}&coach=veto`),
    ...[...mapsOf.values()].flatMap((ms) => ms.map((m) => `?scrims=map&map=${m}`)),
    // Every card of the map veto leads to its own panel (spec 5.3).
    ...[...mapsOf].flatMap(([series, ms]) => ms.map((m) => `?match=${series}&open=${m}`)),
    ...screens.flatMap((s) => [
      s.at,
      ...(s.kind === "clip" ? s.clips.map((c) => `${s.at}&clip=${c.id}`) : []),
      ...(s.kind === "tell" ? s.clips.map((c) => `${s.at}&clip=${c.id}`) : []),
    ]),
  ]);

  // ---- what every screen has to pass; runs inside the page
  const look = (screen) => {
    const W = document.documentElement.clientWidth;
    const H = window.innerHeight;
    const wide = W > 1000;
    const app = document.querySelector(".app");
    const main = document.querySelector("main");
    const grows = !!app.querySelector(".screen--sheet, .screen--player, .tell, .screen--table, .rates--team");
    const one = wide && !grows;
    const out = [];
    const short = (s) => s.trim().slice(0, 40);
    const boxOf = (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const hidden = (el) => el.closest(".sr, [popover], textarea");
    const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
      * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const covers = (a, b, limit = 0.06) => overlap(a, b) > limit * Math.min(a.width * a.height, b.width * b.height);
    // Count the painted part of discs. Their squared-off DOM bounds overstate coverage between a face and a dot.
    const coverClose = (a, b) => {
      const ar = rect(a);
      const br = rect(b);
      const aDisc = a.matches(".near__face, .dot");
      const bDisc = b.matches(".near__face, .dot");
      if (!aDisc && !bDisc) return covers(ar, br);
      if (!overlap(ar, br)) return false;
      const inDisc = (x, y, r) => ((2 * (x - r.left)) / r.width - 1) ** 2 + ((2 * (y - r.top)) / r.height - 1) ** 2 <= 1;
      const left = Math.max(ar.left, br.left);
      const top = Math.max(ar.top, br.top);
      const width = Math.min(ar.right, br.right) - left;
      const height = Math.min(ar.bottom, br.bottom) - top;
      const samples = 20;
      let painted = 0;
      for (let i = 0; i < samples; i++) {
        for (let j = 0; j < samples; j++) {
          const x = left + width * (i + 0.5) / samples;
          const y = top + height * (j + 0.5) / samples;
          if ((!aDisc || inDisc(x, y, ar)) && (!bDisc || inDisc(x, y, br))) painted++;
        }
      }
      const area = (r, disc) => r.width * r.height * (disc ? Math.PI / 4 : 1);
      return painted * width * height / samples ** 2 > 0.06 * Math.min(area(ar, aDisc), area(br, bDisc));
    };
    const inside = (a, b) => a.left >= b.left - 1 && a.top >= b.top - 1 && a.right <= b.right + 1 && a.bottom <= b.bottom + 1;
    const rect = (e) => e.getBoundingClientRect();
    const checkHabitPicture = () => {
      if (!screen?.picture) return;
      const { close, area, points, rounds } = screen.picture;
      const near = main.querySelector(".near__map");
      const spot = main.querySelector(".spot__map");
      const back = main.querySelector(".spot__back");
      if (!close) {
        if (!spot || near || back) out.push("the original habit map is missing");
        return;
      }
      if (screen.kind === "whole") {
        if (!spot || !back || !spot.parentElement.matches(".spot--dark")) {
          out.push("the whole map or its Close up button is missing");
          return;
        }
        const names = [...spot.querySelectorAll(".spot__name")];
        const marks = [...spot.querySelectorAll(".mark__face, .mark__foot, .mark__place, .spot__piece")].map(rect);
        const button = rect(back);
        if (!names.length || spot.querySelector(".spot__site")) out.push("the whole map needs room names and no site letters");
        if (marks.some((m) => covers(m, button, 0))) out.push("the Close up button covers a mark");
        names.forEach((name, i) => {
          if ([...marks, button, ...names.slice(i + 1).map(rect)].some((r) => covers(rect(name), r, 0))) {
            out.push(`whole map name overlaps: "${name.textContent}"`);
          }
        });
        return;
      }
      if (!near) {
        out.push("the close-up is missing");
        return;
      }
      const window = rect(near);
      const names = [...near.querySelectorAll(".near__name")];
      const own = names.filter((e) => e.matches(".near__name--own"));
      const dots = [...near.querySelectorAll(":scope > .dot")];
      const card = near.parentElement;
      if (own.length !== 1 || own[0].textContent !== area) out.push(`the close-up does not name ${area} once`);
      if (dots.length !== (points ?? 0) || (points !== null && dots.length !== rounds)) out.push(`${dots.length} dots for ${points} points and ${rounds} rounds`);
      for (const name of names) {
        if (!inside(rect(name), window) || parseFloat(getComputedStyle(name).fontSize) < 11) out.push(`close-up name too small or outside the window: "${name.textContent}"`);
      }
      const pictures = [...near.querySelectorAll(":scope > img")];
      if (pictures.length !== 1 || pictures.some((image) => !inside(window, rect(image)))) out.push("the picture does not fill the close-up window");
      const plan = card.querySelector(".near__plan");
      const line = card.querySelector(".near__line");
      const face = near.querySelector(".near__face");
      if (!plan || !face || Boolean(line) !== Boolean(dots.length)) out.push("the close-up plan, face or dot legend is wrong");
      if (plan && (screen.kind === "tell" ? plan.matches("a") || plan.textContent.trim() : !plan.matches('a[href$="&show=map"]'))) out.push("the close-up plan link is wrong");
      if (near.getAttribute("role") !== "img" || !near.getAttribute("aria-label")?.endsWith(` at ${area}${dots.length ? ", one dot per round" : ""}`)) out.push("the close-up image label is wrong");
      const parts = [...names, face, plan, line, ...dots].filter(Boolean);
      parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
        if (a.matches(".dot") && b.matches(".dot")) return;
        if (coverClose(a, b)) out.push(`close-up overlap: ${a.className} and ${b.className}`);
      }));
    };
    /** On the map of a habit: what one mark covers of another. */
    const hiddenMarks = () => {
      const map = app.querySelector(".screen--habit .spot__map");
      if (!map) return [];
      const all = (s) => [...map.querySelectorAll(s)].map((e) => e.getBoundingClientRect());
      const [[face], [foot], [place]] = [all(".mark__face"), all(".mark__foot"), all(".mark__place")];
      if (!face || !foot || !place) return ["the player's face, foot or place is missing on the map"];
      const [pieces, letters] = [all(".spot__piece"), all(".spot__site")];
      /** The part of `b` that `a` covers. */
      const part = (a, b) => (Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))) / (b.width * b.height);
      const bad = [];
      pieces.forEach((p, i) => {
        if (Math.max(part(face, p), part(place, p)) > 0.2) bad.push(`the face or the place hides piece ${i + 1}`);
        if (part(p, foot) > 0.35) bad.push(`piece ${i + 1} hides the player's foot`);
        pieces.slice(i + 1).forEach((o) => part(p, o) > 0.65 && bad.push("two pieces on the same place"));
      });
      letters.forEach((l, i) => [face, place, foot, ...pieces, ...letters.slice(i + 1)].some((o) => part(o, l) > 0.06) && bad.push("a site letter is covered"));
      if (part(place, foot) > 0.1) bad.push("the place hides the player's foot");
      const m = map.getBoundingClientRect();
      if (place.left < m.left - 1 || place.right > m.right + 1) bad.push("the name of the place leaves the map");
      return bad;
    };
    /** On the maps after the match (.whole .spot__map): no mark part covers >6% of another's (only a foot may stand on a foot) or of a site letter, no name leaves the window, faces >= 24 px, names >= 11 px. */
    const hiddenAfterMarks = () => {
      const maps = [...app.querySelectorAll(".whole .spot__map")];
      if (!maps.length) return [];
      const part = (a, b) =>
        b.width > 0 && b.height > 0
          ? (Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))) / (b.width * b.height)
          : 0;
      const bad = [];
      for (const map of maps) {
        const letters = [...map.querySelectorAll(".spot__site")].map((e) => e.getBoundingClientRect());
        const players = [...map.querySelectorAll(".mark")].map((m) => {
          const faceEl = m.querySelector(".mark__face");
          const signEl = m.querySelector(".mark__sign");
          const nameEl = m.querySelector(".mark__place");
          const footEl = m.querySelector(".mark__foot");
          const face = faceEl?.getBoundingClientRect();
          const sign = signEl?.getBoundingClientRect();
          const name = nameEl?.getBoundingClientRect();
          const foot = footEl?.getBoundingClientRect();
          if (!face || !name || !foot) {
            bad.push("a player's face, name or foot is missing on the after-match map");
            return [];
          }
          if (face.width < 24) bad.push(`after-match face narrower than 24 px (${face.width.toFixed(1)} px)`);
          const fs = parseFloat(getComputedStyle(nameEl).fontSize);
          if (fs < 11) bad.push(`after-match name font-size smaller than 11 px (${fs.toFixed(1)} px)`);
          if (name.left < -1 || name.right > W + 1) bad.push(`after-match name leaves the window: "${short(nameEl.textContent)}"`);
          return [face, ...(sign ? [sign] : []), name, foot];
        });
        for (let i = 0; i < players.length; i++) {
          for (const a of players[i]) {
            for (const l of letters) {
              if (part(a, l) > 0.06) bad.push("an after-match mark covers a site letter");
            }
            for (let j = i + 1; j < players.length; j++) {
              for (const b of players[j]) {
                // Two players who stood side by side have their feet side by side: the last part of each.
                if (a === players[i].at(-1) && b === players[j].at(-1)) continue;
                if (part(a, b) > 0.06 || part(b, a) > 0.06) bad.push("two after-match players cover each other");
              }
            }
          }
        }
      }
      return bad;
    };
    /** The 3D models are retired: nothing is drawn from one, whatever the files in models/ are. */
    const retiredModels = () => {
      const bad = [];
      if (app.querySelector(".spot--model, .cut--model, .spot--model .spot__map")) bad.push("a map is drawn from a retired 3D model");
      for (const img of app.querySelectorAll("img")) if (/\/models\/[^/]+\.webp(\?|$)/.test(img.currentSrc || img.src)) bad.push(`a picture of a retired 3D model: ${img.src}`);
      return bad;
    };
    /** Text against what it stands on, in the look on screen: 4.5:1, large text (24px, or 18.66px bold) 3:1. */
    const contrastOut = () => {
      const parse = (v) => { const m = v.match(/rgba?\(([^)]+)\)/); if (!m) return null; const q = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: q[0], g: q[1], b: q[2], a: q.length > 3 ? q[3] : 1 }; };
      const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
      const lum = (c) => { const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b); };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      // The colour behind an element: the first opaque background up the tree; a picture behind it (Riot's art, the minimap) cannot be measured.
      const behind = (el) => {
        const chain = [];
        for (let e = el; e; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.backgroundImage !== "none" && !cs.backgroundImage.includes("gradient")) return null;
          const c = parse(cs.backgroundColor);
          if (c && c.a > 0) { chain.push(c); if (c.a >= 0.99) break; }
        }
        let base = parse(getComputedStyle(document.documentElement).backgroundColor);
        if (!base || base.a < 0.99) base = { r: 255, g: 255, b: 255, a: 1 };
        for (const c of chain.reverse()) base = over(c, base);
        return base;
      };
      const bad = [];
      for (const el of app.querySelectorAll("*")) {
        const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
        if (!own || el.closest(".sr")) continue;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) continue;
        const base = behind(el);
        const fg = parse(cs.color);
        if (!base || !fg) continue;
        const px = parseFloat(cs.fontSize);
        const large = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700);
        const got = ratio(over(fg, base), base);
        if (got < (large ? 3 : 4.5) - 0.005) bad.push(`text ${got.toFixed(2)}:1 under ${large ? 3 : 4.5}: "${own.slice(0, 24)}"`);
      }
      return [...new Set(bad)].slice(0, 6);
    };
    // Temporarily unstick sticky table chrome while measuring text positions and overlap.
    const sticky = [...app.querySelectorAll(".under, .board thead, .board thead th")];
    const savedPos = sticky.map((el) => el.style.position);
    sticky.forEach((el) => {
      el.style.position = "static";
    });
    // Text that leaves its block or the window.
    const walk = document.createTreeWalker(app, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.textContent.trim() || hidden(t.parentElement) || !t.parentElement.checkVisibility()) continue;
      let block = t.parentElement;
      while (getComputedStyle(block).display === "inline") block = block.parentElement;
      const r = boxOf(t);
      const b = block.getBoundingClientRect();
      const inScrollNav = !wide && !!t.parentElement.closest(".leagues nav");
      if (r.right > b.right + 2 || r.left < b.left - 2 || (!inScrollNav && r.right > W + 1) || (one && r.bottom > H + 1)) out.push(`text leaves its place: "${short(t.textContent)}"`);
      if (getComputedStyle(block).textOverflow === "ellipsis" && block.scrollWidth > block.clientWidth + 1) out.push(`cut: "${short(t.textContent)}"`);
    }
    // Two pieces of text on top of each other.
    const hasVisibleText = (e) => {
      if (!e.checkVisibility()) return false;
      const c = e.cloneNode(true);
      c.querySelectorAll(".sr").forEach((x) => x.remove());
      return !!c.textContent.trim();
    };
    const texts = [...app.querySelectorAll("h1, h2, p, b, time, th, td, button, a.btn, a.why, .map__line, .cc-name, .cc-rate, .cc-stats, .vword, .vkey, .vfor, .retry, .vgame__name, .vgame__score, .vpanel__now, .vpanel__other, .vhint, .way li, .five__who, .steps__back, .crumb, .games__also li, .spot__site, .rounds li > span:first-child")].filter((e) => !hidden(e) && hasVisibleText(e));
    const boxes = texts.map(boxOf);
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        if (texts[i].contains(texts[j]) || texts[j].contains(texts[i])) continue;
        const [a, b] = [boxes[i], boxes[j]];
        const high = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        // Line boxes of large type are higher than its letters: only a real overlap counts.
        if (a.left < b.right - 2 && b.left < a.right - 2 && high > 0.3 * Math.min(a.height, b.height)) out.push(`on top of each other: "${short(texts[i].textContent)}" and "${short(texts[j].textContent)}"`);
      }
    }
    sticky.forEach((el, i) => {
      el.style.position = savedPos[i];
    });
    // Round pictures and rows of squares on text, or out of the window.
    for (const e of app.querySelectorAll(".faces a, .mark__face, .ten, .rounds__all")) {
      const r = e.getBoundingClientRect();
      if (r.right > W + 1 || r.left < -1 || (one && r.bottom > H + 1)) out.push(`${e.className || "a face"} leaves the window`);
      texts.forEach((t, i) => {
        const b = boxes[i];
        if (!e.contains(t) && !t.contains(e) && r.left < b.right - 1 && b.left < r.right - 1 && r.top < b.bottom - 2 && b.top < r.bottom - 2) out.push(`${e.className || "a face"} on "${short(t.textContent)}"`);
      });
    }
    checkHabitPicture();
    out.push(...hiddenMarks(), ...hiddenAfterMarks(), ...retiredModels(), ...contrastOut());
    if (document.documentElement.scrollWidth > W + 1) out.push("scrolls sideways");
    if (one && document.documentElement.scrollHeight > H + 1) out.push("does not fit the window");
    const end = main.getBoundingClientRect().bottom;
    if (one && [...main.children].some((e) => e.getBoundingClientRect().bottom > end + 1)) out.push("runs out of the screen at the bottom");
    for (const img of main.querySelectorAll("img")) {
      if (!img.checkVisibility()) continue;
      const r = img.getBoundingClientRect();
      if (!img.naturalWidth) out.push(`picture did not load: ${img.src}`);
      else if (r.width < 24 || r.height < 24) out.push(`tiny picture: ${img.src}`);
    }
    const said = main.innerText;
    for (const w of ["undefined", "NaN", "null"]) if (new RegExp(`\\b${w}\\b`).test(said)) out.push(`says "${w}"`);
    const seen = main.cloneNode(true);
    // Desktop and narrow navigation coexist in the DOM. Count only the one on screen.
    const originals = main.querySelectorAll("*");
    seen.querySelectorAll("*").forEach((e, i) => {
      if (getComputedStyle(originals[i]).display === "none") e.remove();
    });
    // The letters of the sites belong to the picture of the map; the print match line is hidden on screen;
    // the desktop process bar is shared navigation chrome, and a habit's card and form field text are excluded from the screen word budgets.
    seen.querySelectorAll(".sr, .prep-steps, .spot__site, .near__name, .spot__name, .paper__match, .told, textarea").forEach((e) => e.remove());
    const pieces = (root) => [...root.querySelectorAll("*")].flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent)).join(" ");
    const words = pieces(seen).split(/\s+/).filter((x) => /[A-Za-z0-9]/.test(x)).length;
    // Digits of a name are no numbers to read: neither inside a word ("s0m") nor in a team's name ("100 Thieves").
    const names = [...main.querySelectorAll(".crumb li")].map((e) => e.textContent.trim());
    seen.querySelectorAll("time, [data-name]").forEach((e) => e.remove());
    const numbers = (names.reduce((t, n) => t.replaceAll(n, " "), pieces(seen)).match(/\b\d+\b/g) ?? []).length;
    let tableWords = 0;
    let tableNumbers = 0;
    if (main.classList.contains("screen--table") && !main.querySelector(".numbers")) {
      const tSeen = main.cloneNode(true);
      const teamNames = [...main.querySelectorAll(".board tbody th")].map((e) => e.textContent.trim());
      tSeen.querySelectorAll(".sr, .board tbody th, .board__name, .board__end, .leagues nav").forEach((e) => e.remove());
      const tText = teamNames.reduce((txt, n) => (n ? txt.replaceAll(n, " ") : txt), pieces(tSeen));
      tableWords = tText.split(/\s+/).filter((x) => /[A-Za-z0-9]/.test(x)).length;
      tableNumbers = (tText.match(/\b\d+\b/g) ?? []).length;
    }
    const focus = document.activeElement?.hasAttribute("data-step-heading") ?? false;
    const links = [...app.querySelectorAll("a")].map((a) => ({ to: a.getAttribute("href"), name: (a.getAttribute("aria-label") ?? a.textContent).trim() }));
    // Where the words of a habit stand, where its map stands, and which video it shows.
    const left = [...main.querySelectorAll(".say__when, h1, .ten, .say__fact, .say__more, .four, .say__do, .why")].map((e) => `${e.className} ${Math.round(rect(e).left)}:${Math.round(rect(e).top)}`).join(", ");
    const spotMap = main.querySelector(".screen--habit :is(.near, .spot__map)");
    const mapBox = spotMap ? (() => { const r = spotMap.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })() : null;
    const frame = main.querySelector("iframe");
    const video = frame ? { id: new URL(frame.src).pathname.split("/").at(-1), start: Number(new URL(frame.src).searchParams.get("start")) } : null;
    return { out: [...new Set(out)], words, numbers, tableWords, tableNumbers, focus, links, left, mapBox, video, more: [...main.querySelectorAll(".clip__row button")].some((e) => /^Next one/.test(e.textContent)), h1: main.querySelectorAll("h1").length, title: document.title };
  };

  // The pictures, and with them the marks on the map, come from valorant-api.com: a page's first screen waits for them.
  const settled = (p) =>
    p.evaluate(async () => {
      await document.fonts.ready;
      for (const i of document.images) i.loading = "eager"; // the ones far below the fold too
      const waiting = () => !!document.querySelector(".screen--habit .near:empty, .screen--habit .spot__map:not(:has(.mark)), .whole .spot__map:not(:has(.mark)), .cut__map:not(:has(.mark))") || [...document.images].some((i) => !i.complete);
      for (let i = 0; i < 300 && waiting(); i++) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
  const where = (p) => p.evaluate(() => window.location.search || "?");
  /** Every map is the flat minimap (the 3D models are retired) and drawn at the size of the flat map; Riot's picture where one is chosen. */
  const onModel = (p) =>
    p.evaluate(async () => {
      const { FLAT, hasModel, modelOf } = await import(new URL("src/path/models.ts", window.location.href).href);
      const { LARGER } = await import(new URL("src/path/marks.ts", window.location.href).href);
      const retired = [...document.querySelectorAll(".spot--model, .cut--model")].length || [...document.images].some((i) => /\/models\/[^/]+\.webp/.test(i.src)) ? ["a map is drawn from a retired 3D model"] : [];
      // Where a map is chosen stands Riot's own picture of it: the small copy beside the match data, else the one of valorant-api.com.
      const choices = [...document.querySelectorAll("a.map, a.vcard, div.map, th.board__map:has(.board__pic)")];
      if (choices.length) {
        const splash = new Map((await (await fetch("https://valorant-api.com/v1/maps")).json()).data.map((m) => [m.displayName.toLowerCase(), m.splash]));
        return choices
          .filter((el) => {
            const mp = el.querySelector(".map__name, .cc-name, .board__name").textContent.trim().toLowerCase();
            const pic = el.querySelector(".map__pic img, .cc-art img, .board__pic img");
            return !pic?.naturalWidth || (pic.src !== splash.get(mp) && !new URL(pic.src).pathname.endsWith(`/prep-data/art/${mp}.webp`));
          })
          .map((el) => `not Riot's picture of the map: ${el.textContent}`);
      }
      const modelsLeft = ["ascent", "bind", "haven", "lotus", "pearl", "split", "sunset", "icebox", "breeze", "fracture", "abyss", "corrode"].filter((m) => hasModel(m) || modelOf(m));
      if (modelsLeft.length) return [`hasModel or modelOf still answers for ${modelsLeft.join(", ")}`];
      // After-the-match habits: up to three maps in .whole, each drawn with LARGER * ground.k.
      const wholes = [...document.querySelectorAll(".whole")];
      if (wholes.length) {
        const bad = [];
        for (const li of wholes) {
          const mapEl = li.querySelector(".spot__map");
          const pic = mapEl?.querySelector("img.spot__pic");
          const name = li.querySelector("h2")?.childNodes[0]?.textContent?.trim().toLowerCase() ?? "";
          if (pic && !pic.getAttribute("src")) bad.push(`no picture of the map: ${name}`);
          if (mapEl) {
            const wantK = Math.round(FLAT.k * LARGER * 1000) / 1000;
            const gotK = parseFloat(getComputedStyle(mapEl).getPropertyValue("--k"));
            if (!Number.isFinite(gotK) || Math.abs(gotK - wantK) > 0.002) bad.push(`wrong --k on ${name}: ${gotK} instead of ${wantK}`);
          }
        }
        return [...retired, ...bad];
      }
      // After-the-match maps screen: one bare map, flat (.alone on its dark board).
      if (document.querySelector(".screen--after .split")) return retired;
      return retired;
    });
  // Another screen of the same page, as Back or Forward would open it: one page load for many screens. Every screen has
  // a page title of its own, so a new one says that the screen has changed. False: the page was there already.
  const show = async (p, at) => {
    const before = await p.title();
    const move = (await where(p)) !== at;
    if (move) {
      await p.evaluate((to) => {
        window.history.pushState({}, "", to);
        window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
      }, at);
      await p.waitForFunction((t) => document.title !== t && !!document.querySelector("main h1"), before, { timeout: 10000 }).catch(() => bad(at, "the screen or its page title did not change"));
    }
    await settled(p);
    return move;
  };
  // A match may come without one of these files, and the small copies of the maps' pictures are optional too. The page goes on without them, but the browser still notes the 404.
  const MAY_BE_MISSING = /\/((match_path|match_scenes|reminder_candidates|example_lines|match_outcome|reminder_outcome|paths\/\d+|models\/areas|models\/close\/[a-z]+)\.json|art\/[a-z]+\.webp)$/;
  const listen = (p, at) => {
    p.on("console", (m) => {
      const from = m.location()?.url ?? "";
      if (m.type() === "error" && !(MAY_BE_MISSING.test(from) && m.text().includes("404"))) bad(at(), `console: ${m.text()} ${from}`);
    });
    p.on("pageerror", (e) => bad(at(), `page error: ${e.message}`));
  };

  // ---- every screen at every size
  const queue = [...screens];
  const titles = new Map();
  const places = new Map(); // of a habit's words, per address and size
  const mapBoxes = new Map(); // of a habit's map box against the tell form
  await Promise.all(
    Array.from({ length: PAGES }, async () => {
      const own = await ownWindow();
      const p = await own.newPage();
      let at = "start";
      listen(p, () => at);
      await p.goto(`${BASE}/path.html`);
      await p.waitForSelector("main h1");
      for (let s = queue.shift(); s; s = queue.shift()) {
        at = s.at;
        const moved = await show(p, s.at);
        for (const [width, height] of SIZES) {
          await p.setViewportSize({ width, height });
          await settled(p);
          const r = await p.evaluate(look, s);
          const view = `${s.at} ${width}x${height}`;
          for (const x of r.out) bad(view, x);
          if (s.kind === "table") {
            if (r.tableWords > 40 || r.tableNumbers > 0) bad(view, `table has ${r.tableWords} words, ${r.tableNumbers} numbers`);
          } else if (s.kind === "veto") {
            // Spec 4.2: the veto screen may say 110 words and 30 numbers at first sight.
            if (r.words > 110 || r.numbers > 30) bad(view, `${r.words} words, ${r.numbers} numbers`);
          } else if (s.kind === "team-maps") {
            if (r.words > 66 || r.numbers > 10) bad(view, `${r.words} words, ${r.numbers} numbers`);
          } else if (["habit", "whole", "after"].includes(s.kind) && (r.words > (s.kind === "after" ? 64 : 70) || r.numbers > MOST.numbers + (s.two ? 1 : 0))) bad(view, `${r.words} words, ${r.numbers} numbers`);
          else if (s.kind === "tell" && r.words > 80) bad(view, `${r.words} words on form`);
          else if (s.kind === "sheet" && s.example && r.words > 110) bad(view, `${r.words} words on example sheet`);
          else if (!["numbers", "clip", "habit", "whole", "after", "tell", "sheet", "player"].includes(s.kind) && (r.words > MOST.words || r.numbers > MOST.numbers + (s.two ? 1 : 0))) bad(view, `${r.words} words, ${r.numbers} numbers`);
          if (s.tableCheck && width === 390) {
            const gotEnds = await p.evaluate(() => {
              const read = (rows) =>
                rows.map((tr) => {
                  const name = tr.querySelector("th")?.textContent?.trim() ?? "";
                  const ends = [...tr.querySelectorAll("td.board__end")].map((td) => {
                    const clone = td.cloneNode(true);
                    clone.querySelectorAll(".sr").forEach((e) => e.remove());
                    return clone.textContent.trim();
                  });
                  return { name, ends };
                });
              const tbodies = [...document.querySelectorAll("table.board tbody")];
              const mainBody = tbodies.find((tb) => !tb.querySelector(".board__group"));
              const fewBody = tbodies.find((tb) => tb.querySelector(".board__group"));
              return {
                main: mainBody ? read([...mainBody.querySelectorAll("tr")]) : [],
                few: fewBody ? read([...fewBody.querySelectorAll("tr:not(.board__group)")]) : [],
              };
            });
            const wantEnds = {
              main: s.tableCheck.main.map(({ name, ends }) => ({ name, ends })),
              few: s.tableCheck.few.map(({ name, ends }) => ({ name, ends })),
            };
            if (JSON.stringify(gotEnds) !== JSON.stringify(wantEnds)) bad(view, "390px strongest/weakest differs from index.json");
          }
          if (s.of && s.kind !== "tell") {
            const spot = `${s.of} ${width}x${height}`;
            if (places.has(spot) && places.get(spot) !== r.left) bad(view, `the words on the left moved: ${r.left} instead of ${places.get(spot)}`);
            places.set(spot, r.left);
          }
          if ((s.kind === "habit" || s.kind === "tell") && (s.picture.close || width === 1440 || width === 1366) && r.mapBox) {
            const mk = `${s.of} ${width}x${height}`;
            const prev = mapBoxes.get(mk);
            if (prev) {
              const diff = Math.max(
                Math.abs(prev.left - r.mapBox.left),
                ...(width > 1000 ? [Math.abs(prev.top - r.mapBox.top)] : []),
                Math.abs(prev.width - r.mapBox.width),
                Math.abs(prev.height - r.mapBox.height),
              );
              if (diff > 1) bad(view, `form map moved by ${diff.toFixed(1)} px from habit map`);
            } else {
              mapBoxes.set(mk, r.mapBox);
            }
          }
          if (width !== SIZES[0][0]) continue;
          for (const x of await onModel(p)) bad(s.at, x);
          if (s.tableCheck) {
            const got = await p.evaluate(() => {
              const read = (rows) =>
                rows.map((tr) => ({
                  name: tr.querySelector("th")?.textContent?.trim() ?? "",
                  grades: [...tr.querySelectorAll("td.board__map .square")].map((el) => [...el.classList].find((c) => c.startsWith("square--"))?.slice(8) ?? ""),
                }));
              const tbodies = [...document.querySelectorAll("table.board tbody")];
              const mainBody = tbodies.find((tb) => !tb.querySelector(".board__group"));
              const fewBody = tbodies.find((tb) => tb.querySelector(".board__group"));
              return {
                main: mainBody ? read([...mainBody.querySelectorAll("tr")]) : [],
                few: fewBody ? read([...fewBody.querySelectorAll("tr:not(.board__group)")]) : [],
              };
            });
            const want = {
              main: s.tableCheck.main.map(({ name, grades }) => ({ name, grades })),
              few: s.tableCheck.few.map(({ name, grades }) => ({ name, grades })),
            };
            if (JSON.stringify(got) !== JSON.stringify(want)) bad(s.at, "table rows, Few games split, or square grades differ from index.json");
          }
          if (s.tableNumbersCheck) {
            const got = await p.evaluate(() => {
              const read = (rows) =>
                rows.map((tr) => ({
                  name: tr.querySelector("th")?.textContent?.trim() ?? "",
                  numbers: [...tr.querySelectorAll("td.board__map")].map((td) => td.textContent.replace(/\s+/g, " ").trim()),
                }));
              const tbodies = [...document.querySelectorAll("table.board tbody")];
              const mainBody = tbodies.find((tb) => !tb.querySelector(".board__group"));
              const fewBody = tbodies.find((tb) => tb.querySelector(".board__group"));
              return {
                main: mainBody ? read([...mainBody.querySelectorAll("tr")]) : [],
                few: fewBody ? read([...fewBody.querySelectorAll("tr:not(.board__group)")]) : [],
              };
            });
            const want = {
              main: s.tableNumbersCheck.main.map(({ name, numbers }) => ({ name, numbers })),
              few: s.tableNumbersCheck.few.map(({ name, numbers }) => ({ name, numbers })),
            };
            if (JSON.stringify(got) !== JSON.stringify(want)) bad(s.at, "table numbers differ from index.json");
          }
          if (s.teamCheck) {
            const got = await p.evaluate(() => {
              const byGrade = new Map();
              const watched = {};
              for (const sec of document.querySelectorAll(".ranks .group")) {
                const grade = [...sec.classList].find((c) => /^group--(strong|even|weak|few)$/.test(c))?.slice(7) ?? "";
                const maps = [...sec.querySelectorAll(".maps > li")].map((li) => {
                  const mp = li.querySelector(".map__name")?.textContent?.trim().toLowerCase() ?? "";
                  const line = li.querySelector(".map__line")?.textContent?.trim() ?? "";
                  const m = line.match(/^(\d+) players? to watch$/);
                  watched[mp] = m ? Number(m[1]) : 0;
                  return mp;
                });
                byGrade.set(grade, [...(byGrade.get(grade) ?? []), ...maps]);
              }
              return { groups: [...byGrade].map(([grade, maps]) => ({ grade, maps })), watched };
            });
            if (JSON.stringify(got.groups) !== JSON.stringify(s.teamCheck.groups)) bad(s.at, `team map groups differ: ${JSON.stringify(got.groups)} instead of ${JSON.stringify(s.teamCheck.groups)}`);
            if (JSON.stringify(got.watched) !== JSON.stringify(s.teamCheck.watched)) bad(s.at, `team watched counts differ: ${JSON.stringify(got.watched)} instead of ${JSON.stringify(s.teamCheck.watched)}`);
          }
          if (s.afterPics) {
            const got = await p.evaluate(() =>
              Object.fromEntries(
                [...document.querySelectorAll(".whole")]
                  .map((li) => {
                    const mp = li.querySelector("h2").childNodes[0].textContent.trim().toLowerCase();
                    const checks = [...li.querySelectorAll(".mark:has(.sign:not(.sign--no)) .mark__place")].map((e) => e.textContent.trim()).sort();
                    const crosses = [...li.querySelectorAll(".mark:has(.sign--no) .mark__place")].map((e) => e.textContent.trim()).sort();
                    return [mp, { checks, crosses }];
                  })
                  .sort(([a], [b]) => a.localeCompare(b)),
              ),
            );
            const want = Object.fromEntries(Object.entries(s.afterPics).sort(([a], [b]) => a.localeCompare(b)));
            if (JSON.stringify(got) !== JSON.stringify(want)) bad(s.at, `after-match marks differ: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
          }
          if (s.afterRows) {
            const got = await p.evaluate(() => {
              const items = [...document.querySelectorAll(".again ol li")];
              const rows = Object.fromEntries(
                items.map((li) => {
                  const href = li.querySelector("a")?.getAttribute("href") ?? "";
                  const bs = [...li.querySelectorAll("b")].map((b) => {
                    const clone = b.cloneNode(true);
                    clone.querySelectorAll(".sr").forEach((e) => e.remove());
                    return clone.textContent.trim();
                  });
                  const signEl = li.querySelector(".sign");
                  const sign = !signEl ? null : signEl.classList.contains("sign--no") ? "not" : "back";
                  return [href, { before: bs[0] ?? "", after: bs[1] ?? "", sign }];
                }),
              );
              return { count: items.length, rows };
            });
            if (got.count !== s.afterRows.count) bad(s.at, `${got.count} habit rows instead of ${s.afterRows.count}`);
            for (const [href, want] of Object.entries(s.afterRows.rows)) {
              const row = got.rows[href];
              if (!row) bad(s.at, `missing row for ${href}`);
              else if (row.before !== want.before || row.after !== want.after || row.sign !== want.sign) {
                bad(s.at, `row ${href} says ${JSON.stringify(row)} instead of ${JSON.stringify(want)}`);
              }
            }
          }
          if ("afterScore" in s) {
            const gotScore = await p.evaluate(() => document.querySelector(".score")?.textContent.trim() ?? null);
            if (gotScore !== s.afterScore) bad(s.at, `after-maps score "${gotScore}" instead of "${s.afterScore}"`);
          }
          if (s.of && s.kind !== "tell") {
            const [first] = s.clips;
            if (r.links.some((l) => l.to === `${s.of}&show=clip`) !== (!!first && s.kind !== "clip")) bad(s.at, first ? 'no "Watch it happen"' : '"Watch it happen" without a video');
            if (!!r.video !== (s.kind === "clip")) bad(s.at, r.video ? "a video that nobody asked for" : "no video");
            else if (r.video && (r.video.id !== first.video || r.video.start !== Math.floor(first.start))) bad(s.at, `the video ${r.video.id} starts at ${r.video.start} instead of ${first.video} at ${Math.floor(first.start)}`);
            if (s.kind === "clip" && r.more !== s.clips.length > 1) bad(s.at, `${s.clips.length} videos, "Next one" ${r.more ? "" : "not "}there`);
            const rounds = r.links.filter((l) => l.to.includes("&clip=")).map((l) => l.to.split("&clip=")[1]);
            for (const id of rounds) if (!s.clips.some((c) => c.id === id)) bad(s.at, `a round leads to a video that does not exist: ${id}`);
          }
          if (moved && !r.focus) bad(s.at, "the focus is not on the title");
          if (r.h1 !== 1) bad(s.at, `${r.h1} titles`);
          if (!/Opponent Scout$/.test(r.title) || titles.has(r.title)) bad(s.at, `page title "${r.title}" ${titles.has(r.title) ? `is also that of ${titles.get(r.title)}` : ""}`);
          titles.set(r.title, s.at);
          for (const l of r.links) {
            if (!l.name) bad(s.at, `a link without words: ${l.to}`);
            if (l.to && /[?&]team=(79|3429)(?:&|$)/.test(l.to)) bad(s.at, `link to our own team: ${l.to}`);
            // Nothing plays here: after ten seconds the video offers this way out, on a slow line before we are done.
            if (s.kind === "clip" && l.name === "Open it on YouTube" && l.to.startsWith(`https://www.youtube.com/watch?v=${s.clips[0].video}&`)) continue;
            if (!known.has(l.to) && l.name !== "All 160 teams" && l.to !== "?scrims=") bad(s.at, `"${l.name}" leads to ${l.to}`);
          }
        }
      }
      await own.close();
    }),
  );

  // ---- once each, at most 6 pages at once so the browser stays responsive
  const singles = [];
  const once = (name, run) => {
    if (DESKTOP_ONLY && /^390px/.test(name)) return;
    singles.push(() => alone(name, run));
  };
  const closeHabit = screens.find((s) => s.kind === "habit" && s.picture.close);
  const habitMapSelector = ".screen--habit :is(.near__map, .spot__map)";
  if (closeHabit) {
    const onSameMap = (a, b) => a !== b && b.kind === "habit" && a.at.split("&habit=")[0] === b.at.split("&habit=")[0];
    const firstWithNext = screens.find((s) => s.kind === "habit" && s.picture.close && screens.some((b) => onSameMap(s, b)));
    if (firstWithNext) once("same map, next player", async (p) => {
      const next = screens.find((s) => onSameMap(firstWithNext, s));
      await p.goto(`${BASE}/path.html${firstWithNext.at}`);
      await p.waitForSelector(".near__map > img");
      await settled(p);
      await p.evaluate(() => { window.habitPicture = document.querySelector(".near__map > img:last-of-type"); });
      await p.locator(`.faces a[href="${next.at}"]`).click();
      await p.waitForFunction((to) => window.location.search === to, next.at);
      await settled(p);
      const same = await p.evaluate(() => {
        const photo = document.querySelector(".near__map > img:last-of-type");
        return photo === window.habitPicture && photo.complete && photo.naturalWidth > 0;
      });
      if (!same) bad("same map, next player", "the map picture was replaced");
    });
    once("whole map navigation", async (p) => {
      const { at } = closeHabit;
      const whole = `${at}&show=map`;
      await p.goto(`${BASE}/path.html${at}`);
      await p.waitForSelector("a.near__plan");
      await p.locator("[data-step-heading]").focus();
      for (let i = 0; i < 30; i++) {
        await p.keyboard.press("Tab");
        if (await p.locator("a.near__plan:focus").count()) break;
      }
      const focus = await p.locator("a.near__plan").evaluate((el) => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none");
      if (!focus) bad("whole map navigation", "the plan did not show keyboard focus");
      await p.keyboard.press("Enter");
      await p.waitForSelector(".spot__back");
      expect("whole map opened", await where(p), whole);
      if (!(await p.title()).includes(": whole map ·")) bad("whole map navigation", "the page title does not say whole map");
      await p.getByRole("link", { name: "Close up" }).click();
      await p.waitForSelector("a.near__plan");
      expect("Close up button", await where(p), at);
      await p.locator("a.near__plan").click();
      await p.waitForSelector(".spot__back");
      await p.keyboard.press("Escape");
      await p.waitForSelector("a.near__plan");
      expect("Escape from whole map", await where(p), at);
      await p.locator("a.near__plan").click();
      await p.waitForSelector(".spot__back");
      await p.goBack();
      await p.waitForSelector("a.near__plan");
      expect("Back from whole map", await where(p), at);
    });
    for (const file of ["areas.json", `close/${closeHabit.picture.map}.json`]) {
      once(`no models/${file}`, async (p) => {
        const rule = `**/models/${file}`;
        const missing = (r) => r.fulfill({ status: 404, body: "not found" });
        await p.route(rule, missing);
        await p.goto(`${BASE}/path.html${closeHabit.at}`);
        await p.waitForSelector(".spot__map .mark__face");
        const s = { ...closeHabit, picture: { ...closeHabit.picture, close: null } };
        await settled(p);
        for (const x of (await p.evaluate(look, s)).out) bad(`no models/${file}`, x);
        await p.unroute(rule, missing);
        await show(p, `${closeHabit.at}&show=map`);
        await p.waitForSelector(".spot__back");
      });
    }
  }
  const alone = async (name, run) => {
    const own = await ownWindow();
    const p = await own.newPage();
    p.setDefaultTimeout(8000);
    p.setDefaultNavigationTimeout(30000); // the full pictures of the maps are large
    await p.setViewportSize({ width: 1440, height: 900 });
    try {
      await run(p);
    } catch (e) {
      bad(name, String(e.message ?? e).split("\n")[0]);
    }
    await own.close();
  };
  const say = (p) => p.evaluate(() => document.querySelector("main h1")?.textContent ?? "");
  const expect = (name, got, want) => got === want || bad(name, `"${got}" instead of "${want}"`);
  /** Tab until the element is reached, then Enter: nothing may be out of the keyboard's reach. */
  const press = async (p, selector) => {
    for (let i = 0; i < 60; i++) {
      await p.keyboard.press("Tab");
      if (await p.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) {
        const before = await where(p);
        await p.keyboard.press("Enter");
        await p.waitForFunction((b) => (window.location.search || "?") !== b && document.activeElement?.hasAttribute("data-step-heading"), before, { timeout: 5000 });
        return;
      }
    }
    throw new Error(`the keyboard does not reach ${selector}`);
  };
  const first = list[0].series;
  const some = mapsOf.get(first)[0];

  once("keyboard", async (p) => {
    await p.goto(`${BASE}/path.html`);
    await p.waitForSelector("main h1");
    await press(p, "a.next");
    expect("keyboard, the next opponent", await where(p), `?match=${first}`);
    await p.waitForSelector(".vfor, .retry[role=alert]");
    if (await p.$(".cc-advice")) {
      await press(p, ".cc-advice a.why");
      expect("keyboard, why these maps", await where(p), `?match=${first}&show=why`);
      await press(p, ".prep-steps > div:first-child a.prep-button, a.steps__back");
    } else if (await p.$("a.why")) bad("keyboard", "rationale without evidence");
    // A map's panel opens and the card keeps the focus (spec 5.3); "Next: agents on <map>" leads to the five on that map.
    for (let i = 0; i < 60 && !(await p.evaluate(() => document.activeElement?.matches("a.vcard"))); i++) await p.keyboard.press("Tab");
    if (!(await p.evaluate(() => document.activeElement?.matches("a.vcard")))) throw new Error("the keyboard does not reach a.vcard");
    const closed = await where(p);
    await p.keyboard.press("Enter");
    await p.waitForFunction((b) => (window.location.search || "?") !== b, closed, { timeout: 5000 });
    expect("keyboard, a card opens its panel", (await where(p)).startsWith(`?match=${first}&open=`), true);
    if (!(await p.evaluate(() => document.activeElement?.matches("a.vcard")))) bad("keyboard", "the focus left the pressed card");
    await press(p, ".cc-record a.cc-outline");
    const been = [];
    for (;;) {
      const at = await where(p);
      if (been.includes(at)) throw new Error(`"Next map" comes back to ${at}`);
      been.push(at);
      if (!(await p.$(".steps a.btn"))) break;
      await press(p, ".steps a.btn");
    }
    const last = await say(p);
    let openedWhy = false;
    if (await p.$("a.why")) {
      await press(p, "a.why");
      expect("keyboard, why these five", await where(p), `${been.at(-1)}&show=why`);
      expect("the title stays on why these five", await say(p), last);
      openedWhy = true;
    }
    if (openedWhy) await p.goBack();
    await p.goBack();
    if (been.length > 1) expect("Back twice", await where(p), been.at(-2));
    await p.goForward();
    expect("Forward", await where(p), been.at(-1));
    await p.waitForFunction((t) => document.querySelector("main h1")?.textContent === t, last, { timeout: 5000 });
  });

  // The habit with the most videos; every made-up and every real list has one with several.
  const film = screens.filter((s) => s.kind === "clip").sort((a, b) => b.clips.length - a.clips.length)[0];
  if (!film || film.clips.length < 2) bad("videos", "no habit with two videos to try");
  // Stands in for YouTube's script: it plays at once and notes what it was asked to show.
  const PLAYER = `
    window.asked = { shown: [], now: 0, state: 1 };
    window.YT = { Player: function (frame, { events }) {
      const a = window.asked;
      a.now = Number(new URL(frame.src).searchParams.get("start"));
      this.loadVideoById = (v) => { a.shown.push(v); a.now = v.startSeconds; a.state = 1; };
      this.getCurrentTime = () => a.now;
      this.getPlayerState = () => a.state;
      this.pauseVideo = () => { a.state = 2; };
      this.playVideo = this.seekTo = this.destroy = () => {};
      setTimeout(() => events.onReady({ target: this }));
    } };
    window.onYouTubeIframeAPIReady();`;

  once("the video", async (p) => {
    await p.route(/youtube\.com\/iframe_api/, (r) => r.fulfill({ contentType: "text/javascript", body: PLAYER }));
    await p.goto(`${BASE}/path.html${film.of}`);
    await p.waitForSelector("main h1");
    await press(p, ".say__do a");
    expect("the video, its address", await where(p), film.at);
    await p.waitForFunction(() => !!window.asked);
    const steps = await p.evaluate(() => window.history.length);
    const button = (name) => p.locator(".clip__row button", { hasText: name });
    // Round the list once, back to the first one; of a very long list only the start.
    const walk = [...film.clips.slice(1), film.clips[0]].slice(0, 40);
    for (const c of walk) {
      await button("Next one").click();
      await p.waitForFunction((id) => window.location.search.endsWith(`&clip=${id}`), c.id).catch(() => bad("the video", `"Next one" shows ${film.at}&clip=${c.id} as ${p.url()}`));
      const shown = await p.evaluate(() => window.asked.shown.at(-1));
      if (shown?.videoId !== c.video || Math.abs(shown.startSeconds - c.start) > 0.11) bad("the video", `${c.id} starts at ${shown?.startSeconds} instead of ${c.start}`);
      const number = c.id.split("-").at(-1);
      if (!new RegExp(`round ${number}\\b`).test(await p.innerText(".clip__row p"))) bad("the video", `the line under it does not say round ${number}`);
    }
    expect("Next one makes no steps for Back", await p.evaluate(() => window.history.length), steps);
    // It stops at its end, and "Play again" starts the same one from its beginning.
    await p.evaluate(() => (window.asked.now += 13.2));
    await p.waitForFunction(() => window.asked.state === 2).catch(() => bad("the video", "it does not stop after 13 seconds"));
    await button("Play again").click();
    await p.waitForFunction(() => window.asked.state === 1).catch(() => bad("the video", '"Play again" does nothing'));
    const again = await p.evaluate(() => window.asked.shown.at(-1));
    const last = walk.at(-1);
    if (again?.videoId !== last.video || Math.abs(again.startSeconds - last.start) > 0.11) bad("the video", `"Play again" starts at ${again?.startSeconds}`);
    await p.keyboard.press("Escape");
    await p.waitForFunction((to) => window.location.search === to, film.of);
    await p.waitForSelector(habitMapSelector);
    if (!(await p.evaluate(() => document.activeElement?.hasAttribute("data-step-heading")))) bad("Escape", "the focus is not on the title");
    await p.goBack();
    await p.waitForSelector("iframe");
  });

  once("a round from the reasons", async (p) => {
    await p.goto(`${BASE}/path.html${film.of}&show=why`);
    await p.waitForSelector(".rounds a");
    const to = await p.getAttribute(".rounds a:last-of-type", "href");
    await p.click(`.rounds a[href="${to}"]`);
    await p.waitForSelector("iframe");
    expect("a round from the reasons", await where(p), to);
    const c = film.clips.find((x) => to.endsWith(`&clip=${x.id}`));
    expect("a round from the reasons, its start", await p.evaluate(() => new URL(document.querySelector("iframe").src).searchParams.get("start")), String(Math.floor(c.start)));
  });

  once("YouTube blocked", async (p) => {
    await p.route(/youtube\.com\/iframe_api/, (r) => r.abort());
    await p.goto(`${BASE}/path.html${film.at}`);
    await p.waitForSelector(".clip [role=alert] a");
    const { video, start } = film.clips[0];
    expect("YouTube blocked, the way out", await p.getAttribute(".clip [role=alert] a", "href"), `https://www.youtube.com/watch?v=${video}&t=${Math.floor(start)}s`);
    await settled(p);
    const r = await p.evaluate(look);
    for (const x of r.out) bad("YouTube blocked", x);
  });

  once("no match_scenes.json", async (p) => {
    await p.route("**/match_scenes.json", (r) => r.fulfill({ status: 404, body: "not found" }));
    await p.goto(`${BASE}/path.html${film.at}`);
    await p.waitForSelector(habitMapSelector);
    expect("no match_scenes.json", await where(p), film.of);
    if (await p.$('.say__do a[href*="show=clip"], iframe')) bad("no match_scenes.json", "still something to watch");
    await p.click("a.why");
    await p.waitForSelector(".rounds");
    if (await p.$(".rounds a")) bad("no match_scenes.json", "a round still leads to a video");
  });

  once("no reminder_candidates.json", async (p) => {
    await p.route("**/reminder_candidates.json", (r) => r.fulfill({ status: 404, body: "not found" }));
    await p.goto(`${BASE}/path.html${film.of}`);
    await p.waitForSelector(".cc-map-agents");
    expect("no reminder_candidates.json", await where(p), film.of.split("&habit=")[0]);
    if (await p.$(".faces, .five a")) bad("no reminder_candidates.json", "a player still leads to a habit");
  });

  once("wrong addresses", async (p) => {
    for (const [from, to] of [
      [`${film.of.split("&habit=")[0]}&habit=1`, film.of.split("&habit=")[0]],
      [`${film.of.split("&habit=")[0]}&habit=1&show=why`, film.of.split("&habit=")[0]],
      [`${film.of}&show=other`, film.of],
      [`${film.of}&clip=${film.clips[0].id}`, film.of],
      [`${film.at}&clip=1-1-1`, film.at],
      [`?match=${film.of.split(/[=&]/)[1]}&habit=1`, `?match=${film.of.split(/[=&]/)[1]}`],
      ["?match=1", "?"],
      ["?match=nrg", "?"],
      ["?map=lotus", "?"],
      ["?show=why", "?"],
      [`?match=${first}&map=nowhere`, `?match=${first}`],
      [`?match=${first}&map=${some.toUpperCase()}`, `?match=${first}&map=${some}`],
      [`?match=${first}&map=${some}&show=other`, `?match=${first}&map=${some}`],
    ]) {
      await p.goto(`${BASE}/path.html${from}`);
      await p.waitForSelector("main h1");
      await p.waitForFunction((t) => (window.location.search || "?") === t, to, { timeout: 3000 }).catch(() => {});
      expect(`address ${from}`, await where(p), to);
    }
  });

  once("no match_path.json", async (p) => {
    await p.route("**/match_path.json", (r) => r.fulfill({ status: 404, body: "not found" }));
    await p.goto(`${BASE}/path.html?match=${first}`);
    await p.waitForSelector("main h1");
    if (/to watch/.test(await p.innerText("main"))) bad("no match_path.json", "the maps still name players to watch");
    await p.goto(`${BASE}/path.html?match=${first}&map=${some}&show=why`);
    await p.waitForSelector("main h1");
    if (!/^We have no line-ups for /.test(await say(p))) bad("no match_path.json", `the five say "${await say(p)}"`);
    expect("no match_path.json", await where(p), `?match=${first}&map=${some}`);
    if (await p.$("a.why")) bad("no match_path.json", "a reason without line-ups");
    if (!(await p.$(".steps a.btn"))) bad("no match_path.json", "no next map");
  });

  once("a failed file", async (p) => {
    await p.route("**/match_prep.json", (r) => r.fulfill({ status: 500, body: "" }));
    await p.goto(`${BASE}/path.html?match=${first}`);
    await p.waitForSelector("[role=alert] h1");
    expect("a failed file", await say(p), "Could not load the match data.");
    await p.unroute("**/match_prep.json");
    await p.click("[role=alert] button");
    await p.waitForSelector(".screen--veto h1");
  });

  once("no pictures", async (p) => {
    let crash = "";
    p.on("pageerror", (e) => (crash = e.message));
    await p.route("**/*valorant-api.com/**", (r) => r.abort());
    for (const at of ["?", `?match=${first}`, `?match=${first}&map=${some}`, film.of]) {
      await p.goto(`${BASE}/path.html${at}`);
      await p.waitForSelector("main h1");
      await p.waitForTimeout(300);
      const r = await p.evaluate(look);
      for (const x of r.out) if (!/^picture did not load/.test(x)) bad(`${at} without pictures`, x);
    }
    if (crash) bad("no pictures", crash);
  });

  // ---- step 5 interactive checks, each in an isolated browser context so localStorage never leaks across checks
  const onceFresh = (name, run) =>
    singles.push(async () => {
      const ctx = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
      await ctx.route(YOUTUBE, quiet);
      await routeIndex(ctx);
      watchOwnPaths(ctx);
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      p.setDefaultNavigationTimeout(30000); // the full pictures of the maps are large
      try {
        await run(p, ctx);
      } catch (e) {
        bad(name, String(e.message ?? e).split("\n")[0]);
      } finally {
        await ctx.close();
      }
    });

  const exSeries = exampleMatch.series ?? first;
  const exHabit = exampleMatch.firstHabit ?? film.of;
  const exMap = new URLSearchParams(exHabit).get("map");

  // ---- the two looks: first visit follows the device, the switch, the choice kept after a reload, a second tab (both ways
  // and after storage removal), blocked storage, hover contrast on round links, the player's link page, print always white.
  let looksChecksRan = 0;
  const looksCheck = (name, scheme, run) =>
    singles.push(async () => {
      looksChecksRan++;
      const ctx = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await ctx.route(YOUTUBE, quiet);
      await routeIndex(ctx);
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      p.setDefaultNavigationTimeout(30000);
      try {
        await run(p, ctx);
      } catch (e) {
        bad(name, String(e.message ?? e).split("\n")[0]);
      } finally {
        await ctx.close();
      }
    });
  const lookNow = (p) =>
    p.evaluate(() => ({
      look: document.documentElement.dataset.look,
      scheme: document.documentElement.style.colorScheme,
      theme: document.querySelector('meta[name="theme-color"]')?.content,
      page: getComputedStyle(document.documentElement).backgroundColor,
      pressed: document.querySelector(".look")?.getAttribute("aria-pressed"),
      name: document.querySelector(".look")?.getAttribute("aria-label"),
      stored: (() => { try { return localStorage.getItem("opponent-scout:look"); } catch { return "blocked"; } })(),
    }));
  const hoverRoundContrast = async (p, where) => {
    if (!film.of) return;
    await p.goto(`${BASE}/path.html${film.of}&show=why`);
    await p.waitForSelector("main h1");
    const link = p.locator(".rounds__all > a.rounds__yes").first();
    if ((await link.count()) === 0) return;
    await link.hover();
    const got = await link.evaluate((el) => {
      const parse = (v) => { const m = v.match(/rgba?\(([^)]+)\)/); if (!m) return null; const q = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: q[0], g: q[1], b: q[2] }; };
      const lum = (c) => { const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b); };
      const cs = getComputedStyle(el);
      const play = el.querySelector(".play");
      const fg = parse(play ? getComputedStyle(play).borderLeftColor : cs.color);
      const bg = parse(cs.backgroundColor);
      if (!fg || !bg) return null;
      const x = lum(fg), y = lum(bg);
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    });
    if (got === null || got < 4.5) bad(where, `hovered round link contrast is ${got === null ? "unreadable" : got.toFixed(2)} (< 4.5)`);
  };
  for (const scheme of ["dark", "light"]) {
    const device = scheme === "dark" ? "black" : "white";
    const other = device === "black" ? "white" : "black";
    looksCheck(`look follows a ${scheme} device, switch, reload, second tab`, scheme, async (p, ctx) => {
      const where = `looks (${scheme} device)`;
      await p.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { window.lookAtStart = document.documentElement.dataset.look; }));
      await p.goto(`${BASE}/path.html?match=${exSeries}`);
      await p.waitForSelector("main h1");
      let now = await lookNow(p);
      if (now.look !== device) bad(where, `first visit shows ${now.look} instead of the device's ${device}`);
      if ((await p.evaluate(() => window.lookAtStart)) !== device) bad(where, "the look was not set before the page was drawn");
      if (now.stored !== null) bad(where, `the look was stored (${now.stored}) before anything was pressed`);
      if (now.name !== "Black mode" || now.pressed !== String(device === "black")) bad(where, `the switch says ${now.name} / pressed ${now.pressed}`);
      if (now.scheme !== (device === "black" ? "dark" : "light")) bad(where, `color-scheme is ${now.scheme}`);
      if (now.theme !== (device === "black" ? "#0e1116" : "#ffffff") || now.theme !== (await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--page").trim()))) bad(where, `theme-color ${now.theme} is not the page colour`);
      await p.click(".look");
      now = await lookNow(p);
      if (now.look !== other || now.stored !== other || now.pressed !== String(other === "black")) bad(where, `after one press: ${JSON.stringify(now)}`);
      await p.reload();
      await p.waitForSelector("main h1");
      now = await lookNow(p);
      if (now.look !== other) bad(where, `the choice ${other} is gone after a reload (${now.look})`);
      await p.goto(`${BASE}/path.html?match=${exSeries}&view=sheet`);
      await p.waitForSelector("main h1");
      if ((await lookNow(p)).look !== other) bad(where, "the choice is not kept on another screen of the same visit");
      const two = await ctx.newPage();
      await two.goto(`${BASE}/path.html?match=${exSeries}`);
      await two.waitForSelector("main h1");
      if ((await lookNow(two)).look !== other) bad(where, "a second tab does not open in the chosen look");
      // First tab toggles locally, then second tab follows; then second tab toggles back and first tab must still follow.
      await p.bringToFront();
      await p.click(".look");
      await two.bringToFront();
      await two.waitForFunction((l) => document.documentElement.dataset.look === l, device, { timeout: 3000 }).catch(() => bad(where, "a second tab does not follow the switch"));
      await two.click(".look");
      await p.bringToFront();
      await p.waitForFunction((l) => document.documentElement.dataset.look === l, other, { timeout: 3000 }).catch(() => bad(where, "first tab stayed stale after its own toggle when second tab switched"));
      // Removing the stored key in another tab returns the first tab to the device look.
      await two.bringToFront();
      await two.evaluate(() => localStorage.removeItem("opponent-scout:look"));
      await p.bringToFront();
      await p.waitForFunction((l) => document.documentElement.dataset.look === l, device, { timeout: 3000 }).catch(() => bad(where, "first tab did not return to device look after storage removal"));
      // Hover contrast on round clip link in the device look.
      await hoverRoundContrast(p, where);
      // Printing is always white, whichever look is on screen.
      await p.goto(`${BASE}/path.html?match=${exSeries}`);
      await p.waitForSelector("main h1");
      await p.click(".look");
      await p.emulateMedia({ media: "print" });
      const printed = await p.evaluate(() => ({ page: getComputedStyle(document.documentElement).backgroundColor, ink: getComputedStyle(document.querySelector("main")).color, look: document.documentElement.dataset.look }));
      await p.emulateMedia({ media: "screen" });
      if (printed.page !== "rgb(255, 255, 255)" || printed.ink !== "rgb(17, 23, 28)") bad(where, `print is not white: ${JSON.stringify(printed)}`);
      // A player's link page has no switch and follows the device, whatever was chosen.
      await p.goto(`${BASE}/path.html#p=zzz`);
      await p.waitForSelector("main");
      await p.waitForTimeout(400);
      const link = await lookNow(p);
      if (link.look !== device || (await p.locator(".look").count()) !== 0) bad(where, `the link page shows ${link.look} with ${await p.locator(".look").count()} switches`);
    });
  }
  looksCheck("look with storage that is blocked", "light", async (p) => {
    await p.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } }); });
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(`${BASE}/path.html?match=${exSeries}`);
    await p.waitForSelector("main h1");
    await p.click(".look");
    if ((await lookNow(p)).look !== "black") bad("blocked storage", "the switch does nothing");
    await p.click("a.bar__all");
    await p.waitForSelector("main h1");
    await p.waitForTimeout(300);
    if ((await lookNow(p)).look !== "black") bad("blocked storage", "the choice does not hold for the visit");
    if (errs.length) bad("blocked storage", `page errors: ${errs[0]}`);
  });

  onceFresh("keyboard tell, back, example gone after reload", async (p) => {
    await p.goto(`${BASE}/path.html?match=${exSeries}&map=${exMap}`);
    await p.waitForSelector(".screen--five .faces a");
    const firstHabitHref = await p.getAttribute(".screen--five .faces a", "href");
    await press(p, `.screen--five .faces a[href="${firstHabitHref}"]`);
    expect("keyboard tell, opened habit", await where(p), firstHabitHref);
    const tellSel = (await p.$(".told a")) ? ".told a" : ".say__do a.btn--us";
    await press(p, tellSel);
    expect("keyboard tell, opened form", await where(p), `${firstHabitHref}&show=tell`);
    // Choose a player and write a line with the keyboard alone, then Enter to submit.
    await p.keyboard.press("Tab");
    for (let i = 0; i < 30; i++) {
      if (await p.evaluate(() => document.activeElement?.matches('.chips input[type="radio"]') ?? false)) break;
      await p.keyboard.press("Tab");
    }
    await p.keyboard.press("Space");
    await p.keyboard.press("Tab");
    for (let i = 0; i < 10; i++) {
      if (await p.evaluate(() => document.activeElement?.id === "tell-line")) break;
      await p.keyboard.press("Tab");
    }
    await p.keyboard.type("Hold close and trade together.");
    await p.keyboard.press("Enter");
    await p.waitForSelector(".told");
    expect("keyboard tell, returned to habit", await where(p), firstHabitHref);
    const cardText = await p.innerText(".told");
    if (!cardText.includes("OXY") || !cardText.includes("Hold close and trade together.")) bad("keyboard tell", `card says "${cardText}"`);
    await p.goBack();
    await p.waitForSelector(".cc-map-agents");
    expect("keyboard tell, Back goes before habit", await where(p), `?match=${exSeries}&map=${exMap}`);
    // Example is gone from the sheet and stays gone after a reload.
    await p.goto(`${BASE}/path.html?match=${exSeries}&view=sheet`);
    await p.waitForSelector(".paper");
    const sheetText = await p.innerText("main");
    if (sheetText.includes("Example lines.") || !sheetText.includes("Hold close and trade together.")) bad("example gone", "sheet did not replace example with own line");
    await p.reload();
    await p.waitForSelector(".paper");
    const afterReload = await p.innerText("main");
    if (afterReload.includes("Example lines.") || !afterReload.includes("Hold close and trade together.")) bad("example gone after reload", "example returned or own line lost");
  });

  if (exampleMatch.series) {
    onceFresh("see the example on empty sheet", async (p) => {
      await p.goto(`${BASE}/path.html?match=${exampleMatch.series}&view=sheet`);
      await p.waitForSelector(".steps__mid button");
      await p.click(".steps__mid button");
      await p.waitForSelector(".blank button.why");
      if (!(await p.innerText(".blank")).includes("See the example")) bad("see the example", "button missing on empty sheet");
      await p.click(".blank button.why");
      await p.waitForSelector(".row a.card");
      if (!(await p.innerText(".steps__mid")).includes("Example lines.")) bad("see the example", "example did not return");
    });
  }

  onceFresh("three problems and four lines on one map", async (p) => {
    const target = fourHabitMap.habits.length >= 4 ? fourHabitMap.habits : [exHabit];
    await p.goto(`${BASE}/path.html${target[0]}&show=tell`);
    await p.waitForSelector("form.tell");
    // Problem 1: no player chosen -> focus goes to first player radio.
    await p.click('button[type="submit"]');
    await p.waitForSelector(".tell__wrong");
    expect("problem 1 text", await p.innerText(".tell__wrong"), "Choose a player first.");
    if (!(await p.evaluate(() => document.activeElement?.matches('.chips input[value="OXY"]') ?? false))) bad("problem 1", "focus did not move to first player");
    // Problem 2: player chosen, blank line -> focus goes to #tell-line.
    await p.click('.chips label:has(input[value="OXY"])');
    await p.click('button[type="submit"]');
    await p.waitForSelector(".tell__wrong");
    expect("problem 2 text", await p.innerText(".tell__wrong"), "Write what they should do.");
    if (!(await p.evaluate(() => document.activeElement?.id === "tell-line"))) bad("problem 2", "focus did not move to line field");
    // Write three lines for OXY on the same map, then try a fourth -> Problem 3.
    if (target.length >= 4) {
      for (let i = 0; i < 3; i++) {
        await p.goto(`${BASE}/path.html${target[i]}&show=tell`);
        await p.waitForSelector("form.tell");
        await p.click('.chips label:has(input[value="OXY"])');
        await p.fill("#tell-line", `Line ${i + 1} on this map.`);
        await p.click('button[type="submit"]');
        await p.waitForSelector(".told");
      }
      await p.goto(`${BASE}/path.html${target[3]}&show=tell`);
      await p.waitForSelector("form.tell");
      await p.click('.chips label:has(input[value="OXY"])');
      await p.fill("#tell-line", "Fourth line on the same map.");
      await p.click('button[type="submit"]');
      await p.waitForSelector(".tell__wrong");
      if (!(await p.innerText(".tell__wrong")).includes("OXY already has three lines on")) bad("problem 3", `unexpected error: ${await p.innerText(".tell__wrong")}`);
    } else {
      skipped.push("a fourth line for a player on one map: no map here has four habits");
    }
  });

  onceFresh("change line and clip from video, take off, escape", async (p) => {
    await p.goto(`${BASE}/path.html${film.of}&show=tell`);
    await p.waitForSelector("form.tell");
    // Escape without changes leaves the form.
    await p.keyboard.press("Escape");
    await p.waitForSelector(".ten");
    expect("Escape without change", await where(p), film.of);
    // Open again, type something, Escape must stay on the form.
    await p.goto(`${BASE}/path.html${film.of}&show=tell`);
    await p.waitForSelector("form.tell");
    await p.fill("#tell-line", "Draft text");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(150);
    expect("Escape with change stays on form", await where(p), `${film.of}&show=tell`);
    // Save initial line (clip 0).
    await p.click('.chips label:has(input[value="OXY"])');
    await p.fill("#tell-line", "First version of line.");
    await p.click('button[type="submit"]');
    await p.waitForSelector(".told");
    // Go to video, click Next one (clip 1), then click Change in .told -> carries clip 1.
    await p.click('.say__do a[href*="show=clip"]');
    await p.waitForSelector(".clip__row button");
    await p.locator(".clip__row button", { hasText: "Next one" }).click();
    const secondClip = film.clips[1];
    await p.waitForFunction((id) => window.location.search.endsWith(`&clip=${id}`), secondClip.id);
    await p.click(".told a");
    await p.waitForSelector("form.tell");
    expect("change from video carries clip", await where(p), `${film.of}&show=tell&clip=${secondClip.id}`);
    await p.fill("#tell-line", "Updated line with second clip.");
    await p.click('button[type="submit"]');
    await p.waitForSelector(".told");
    if (!(await p.innerText(".told__line")).includes("Updated line with second clip.")) bad("change line", "updated line not shown");
    // Verify the saved clip on OXY's preview page starts at secondClip.start.
    const filmSeries = new URLSearchParams(film.of).get("match");
    await p.goto(`${BASE}/path.html?match=${filmSeries}&view=sheet&player=OXY`);
    await p.waitForSelector(".do button.btn");
    await p.click(".do button.btn");
    await p.waitForSelector(".do iframe");
    expect("changed clip start", await p.evaluate(() => new URL(document.querySelector(".do iframe").src).searchParams.get("start")), String(Math.floor(secondClip.start)));
    // Take it off the sheet, then reopen form and find the words again.
    await p.goto(`${BASE}/path.html${film.of}&show=tell`);
    await p.waitForSelector("form.tell");
    await p.locator("form.tell > button.why", { hasText: "Take it off the sheet" }).click();
    await p.waitForSelector(".say__do a.btn--us");
    if (await p.$(".told")) bad("take off", "card still visible after take off");
    await p.click(".say__do a.btn--us");
    await p.waitForSelector("#tell-line");
    expect("words kept after take off", await p.inputValue("#tell-line"), "Updated line with second clip.");
  });

  onceFresh("copy link, new context, changed since copied, blocked clipboard", async (p, ctx) => {
    await ctx.addInitScript(() => {
      window.__copied = [];
      window.__blockClipboard = false;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            if (window.__blockClipboard) throw new Error("blocked");
            window.__copied.push(text);
          },
        },
      });
    });
    await p.goto(`${BASE}/path.html${exHabit}&show=tell`);
    await p.waitForSelector("form.tell");
    await p.click('.chips label:has(input[value="OXY"])');
    await p.fill("#tell-line", "Bait the flash, then swing.");
    await p.click('button[type="submit"]');
    await p.waitForSelector(".told");
    await p.goto(`${BASE}/path.html?match=${exSeries}&view=sheet`);
    await p.waitForSelector(".row__link button");
    await p.click(".row__link button");
    await p.waitForFunction(() => (document.querySelector(".row__link small")?.textContent ?? "") === "Copied");
    const copiedUrl = await p.evaluate(() => window.__copied.at(-1));
    if (!copiedUrl || !copiedUrl.includes("#p=1.")) throw new Error(`bad copied url: ${copiedUrl}`);
    // Open the copied link in a brand new context: right lines, no /prep-data/ requests, no saved lines.
    const linkCtx = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
    await linkCtx.route(YOUTUBE, quiet);
    const prepReqs = [];
    linkCtx.on("request", (req) => {
      if (req.url().includes("/prep-data/")) prepReqs.push(req.url());
    });
    try {
      const lp = await linkCtx.newPage();
      await lp.goto(copiedUrl);
      await lp.waitForSelector(".do__line");
      expect("link page heading", await lp.innerText("main h1"), "OXY, one thing to do");
      expect("link page line", await lp.innerText(".do__line"), "Bait the flash, then swing.");
      if (prepReqs.length) bad("link page", `requested /prep-data/: ${prepReqs.join(", ")}`);
      const lsCount = await lp.evaluate(() => localStorage.length);
      if (lsCount !== 0) bad("link page", `localStorage has ${lsCount} entries`);
    } finally {
      await linkCtx.close();
    }
    // Change the line -> sheet shows "Changed since you copied it".
    await p.goto(`${BASE}/path.html${exHabit}&show=tell`);
    await p.waitForSelector("#tell-line");
    await p.fill("#tell-line", "Wait for the flash, then peek.");
    await p.click('button[type="submit"]');
    await p.waitForSelector(".told");
    await p.goto(`${BASE}/path.html?match=${exSeries}&view=sheet`);
    await p.waitForSelector(".row__link small");
    expect("changed since copied", await p.innerText(".row__link small"), "Changed since you copied it");
    // Blocked clipboard shows readonly input; copying from it marks as Copied.
    await p.evaluate(() => {
      window.__blockClipboard = true;
    });
    await p.click(".row__link button");
    await p.waitForSelector(".row__more input[readonly]");
    const fallbackUrl = await p.inputValue(".row__more input[readonly]");
    if (!fallbackUrl.includes("#p=1.")) bad("blocked clipboard", `fallback input value: ${fallbackUrl}`);
    await p.evaluate(() => document.querySelector(".row__more input").dispatchEvent(new Event("copy", { bubbles: true })));
    await p.waitForFunction(() => (document.querySelector(".row__link small")?.textContent ?? "") === "Copied");
  });

  onceFresh("two tabs", async (p, ctx) => {
    // Both are open before anything is written, so neither has read what the other writes.
    const q = await ctx.newPage();
    q.setDefaultTimeout(8000);
    q.setDefaultNavigationTimeout(30000); // the full pictures of the maps are large
    const [one, two] = screens.filter((s) => s.kind === "habit" && s.at.startsWith(`?match=${exSeries}&`)).map((s) => s.at);
    if (!two) return bad("two tabs", "no match with two habits");
    const write = async (tab, player, line) => {
      await tab.bringToFront();
      await tab.waitForSelector("form.tell");
      await tab.click(`.chips label:has(input[value="${player}"])`);
      await tab.fill("#tell-line", line);
      await tab.click('button[type="submit"]');
      await tab.waitForSelector(".told");
    };
    await Promise.all([p.goto(`${BASE}/path.html${one}&show=tell`), q.goto(`${BASE}/path.html${two}&show=tell`)]);
    for (const tab of [p, q]) {
      await tab.bringToFront();
      await tab.waitForSelector("form.tell");
    }
    await write(p, "OXY", "Written in the first tab.");
    await write(q, "v1c", "Written in the second tab.");
    await p.bringToFront();
    await p.goto(`${BASE}/path.html?match=${exSeries}&view=sheet`);
    await p.waitForSelector(".paper");
    const both = await p.innerText(".paper");
    if (!both.includes("Written in the first tab.") || !both.includes("Written in the second tab.")) bad("two tabs", "the second tab wrote over the line of the first");
    // The sheet that is open follows, without a reload.
    await q.bringToFront();
    await q.goto(`${BASE}/path.html${two}&show=tell`);
    await write(q, "v1c", "Changed in the second tab.");
    await p.bringToFront();
    await p.waitForFunction(() => document.querySelector(".paper").innerText.includes("Changed in the second tab."), { timeout: 3000 }).catch(() => bad("two tabs", "an open sheet does not follow the other tab"));
  });

  onceFresh("full storage notice", async (p, ctx) => {
    await ctx.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    });
    await p.goto(`${BASE}/path.html${exHabit}&show=tell`);
    await p.waitForSelector("form.tell");
    await p.click('.chips label:has(input[value="OXY"])');
    await p.fill("#tell-line", "Hold the corner.");
    await p.click('button[type="submit"]');
    await p.waitForSelector(".told");
    await p.click('.crumb a[href*="match="]');
    await p.waitForSelector('.cc-links a[href*="view=sheet"]');
    await p.click('.cc-links a[href*="view=sheet"]');
    await p.waitForSelector(".notices");
    const notice = await p.innerText(".notices");
    if (!notice.includes("This browser does not save your lines")) bad("full storage", `notice says "${notice}"`);
  });

  onceFresh("prep.html and path.html share saved lines both ways", async (p) => {
    // Made-up matches do not include the post-match outcome files that prep.html also loads.
    await p.route(/\/(match_outcome|reminder_outcome)\.json$/, async (r) => {
      const res = await r.fetch();
      if (res.ok()) return r.fulfill({ response: res });
      const body = r.request().url().endsWith("match_outcome.json") ? '{"vetoes":[],"maps":[]}' : '{"rows":[]}';
      return r.fulfill({ status: 200, contentType: "application/json", body });
    });
    // 1. Write a line on path.html -> verify it shows on prep.html.
    await p.goto(`${BASE}/path.html${exHabit}&show=tell`);
    await p.waitForSelector("form.tell");
    await p.click('.chips label:has(input[value="v1c"])');
    await p.fill("#tell-line", "Written on path screen.");
    await p.click('button[type="submit"]');
    await p.waitForSelector(".told");
    await p.goto(`${BASE}/prep.html?match=${exSeries}&view=sheet`);
    await p.waitForSelector(".prep");
    await p.waitForFunction(() => document.body.innerText.includes("Written on path screen."), { timeout: 6000 });
    // 2. Write a line on prep.html (for a habit on another map of the same match) -> verify it shows on path.html.
    const otherHabit = screens.find((s) => s.kind === "habit" && s.at.startsWith(`?match=${exSeries}&`) && !s.at.includes(`&map=${exMap}&`));
    const otherMap = otherHabit ? new URLSearchParams(otherHabit.at).get("map") : exMap;
    await p.goto(`${BASE}/prep.html?match=${exSeries}&map=${otherMap}`);
    await p.waitForSelector(".panel button.hr, .ap textarea");
    if (await p.$(".panel button.hr")) {
      await p.locator(".panel button.hr").first().click();
      await p.waitForSelector(".ap textarea");
    }
    await p.locator(".ap textarea").first().fill("Written on prep screen.");
    await p.locator(".ap select").selectOption("mitch");
    await p.locator('.ap button[type="submit"]').click();
    await p.waitForSelector(".st--live");
    await p.goto(`${BASE}/path.html?match=${exSeries}&view=sheet`);
    await p.waitForSelector(".paper");
    const pathSheet = await p.innerText(".paper");
    if (!pathSheet.includes("Written on path screen.") || !pathSheet.includes("Written on prep screen.")) {
      bad("prep sync", "path.html sheet did not show both lines");
    }
  });

  onceFresh("player card video starts at right second and second stops first", async (p) => {
    await p.route(/youtube\.com\/iframe_api/, (r) => r.fulfill({ contentType: "text/javascript", body: PLAYER }));
    // Find two habits with clips in the same match and write lines for OXY on both.
    const withClips = screens.filter((s) => s.kind === "clip");
    const byMatch = new Map();
    for (const s of withClips) {
      const m = new URLSearchParams(s.of).get("match");
      byMatch.set(m, [...(byMatch.get(m) ?? []), s]);
    }
    const pair = [...byMatch.values()].find((arr) => arr.length >= 2);
    if (!pair) {
      bad("card video", "no match with two habits that have clips");
      return;
    }
    const [h1, h2] = pair;
    const matchId = new URLSearchParams(h1.of).get("match");
    for (const [h, line] of [[h1, "First card line."], [h2, "Second card line."]]) {
      await p.goto(`${BASE}/path.html${h.of}&show=tell`);
      await p.waitForSelector("form.tell");
      await p.click('.chips label:has(input[value="OXY"])');
      await p.fill("#tell-line", line);
      await p.click('button[type="submit"]');
      await p.waitForSelector(".told");
    }
    await p.goto(`${BASE}/path.html?match=${matchId}&view=sheet&player=OXY`);
    await p.waitForSelector(".do button.btn");
    const btns = p.locator(".do button.btn");
    if ((await btns.count()) < 2) throw new Error("expected two Watch it happen buttons");
    const wantStarts = await p.evaluate(
      ([l1, l2, s1, s2]) => {
        const texts = [...document.querySelectorAll(".do__line")].map((e) => e.textContent);
        return texts[0] === l1 ? [s1, s2] : [s2, s1];
      },
      ["First card line.", "Second card line.", Math.floor(h1.clips[0].start), Math.floor(h2.clips[0].start)],
    );
    await btns.nth(0).click();
    await p.waitForSelector(".do iframe");
    expect("first card video start", await p.evaluate(() => new URL(document.querySelector(".do iframe").src).searchParams.get("start")), String(wantStarts[0]));
    expect("first card button label", await btns.nth(0).innerText(), "Play again");
    await btns.nth(1).click();
    await p.waitForFunction(() => document.querySelectorAll(".do iframe").length === 1 && !document.querySelectorAll(".do")[0].querySelector("iframe"));
    expect("second card video start", await p.evaluate(() => new URL(document.querySelector(".do iframe").src).searchParams.get("start")), String(wantStarts[1]));
    expect("first card back to Watch it happen", (await btns.nth(0).innerText()).trim(), "Watch it happen");
  });

  // ---- step 6 after-the-match checks
  const afterBoth = afterInfo.find((x) => x.hasHabits && x.hasMaps && x.hasSheet);
  const afterMapsOnly = afterInfo.find((x) => !x.hasHabits && x.hasMaps);
  const afterNone = afterInfo.find((x) => !x.hasOutcome);

  if (afterBoth) {
    const s = afterBoth.series;
    once("after-match keyboard and back three times", async (p) => {
      await p.goto(`${BASE}/path.html?match=${s}`);
      await p.waitForSelector('.cc-links a[href*="view=after"]');
      await press(p, '.cc-links a[href*="view=after"]');
      expect("keyboard, Did it come true?", await where(p), `?match=${s}&view=after`);
      await press(p, ".steps a.btn");
      expect("keyboard, And the maps?", await where(p), `?match=${s}&view=after-maps`);
      await press(p, ".steps a.btn");
      expect("keyboard, Next opponent", await where(p), "?");
      await p.goBack();
      await p.goBack();
      await p.goBack();
      await p.waitForFunction((to) => (window.location.search || "?") === to, `?match=${s}`, { timeout: 5000 });
      expect("Back three times returns to maps", await where(p), `?match=${s}`);
    });

    once("after-match numbers row opens habit and Back returns", async (p) => {
      const whyAt = `?match=${s}&view=after&show=why`;
      await p.goto(`${BASE}/path.html${whyAt}`);
      await p.waitForSelector(".again ol li a");
      const to = await p.getAttribute(".again ol li a", "href");
      await p.click(`.again ol li a[href="${to}"]`);
      await p.waitForSelector(habitMapSelector);
      expect("numbers row opened habit", await where(p), to);
      await p.goBack();
      await p.waitForSelector(".again");
      expect("Back returns to numbers", await where(p), whyAt);
    });

    once("after-match addresses", async (p) => {
      const checks = [[`?match=${s}&view=after&map=${afterBoth.sampleMap ?? some}&show=clip`, `?match=${s}&view=after`]];
      if (afterMapsOnly) checks.push([`?match=${afterMapsOnly.series}&view=after`, `?match=${afterMapsOnly.series}&view=after-maps`]);
      else skipped.push("view=after without habit results: no such match here");
      if (afterNone) checks.push([`?match=${afterNone.series}&view=after-maps&show=why`, `?match=${afterNone.series}`]);
      else skipped.push("view=after-maps&show=why without outcome files: no such match here");
      for (const [from, to] of checks) {
        await p.goto(`${BASE}/path.html${from}`);
        await p.waitForSelector("main h1");
        await p.waitForFunction((t) => (window.location.search || "?") === t, to, { timeout: 3000 }).catch(() => {});
        expect(`after address ${from}`, await where(p), to);
      }
    });

    onceFresh("without match_outcome.json", async (p) => {
      await p.route("**/match_outcome.json", (r) => r.fulfill({ status: 404, body: "not found" }));
      await p.goto(`${BASE}/path.html?match=${s}`);
      await p.waitForSelector("main h1");
      if (await p.$('.cc-links a[href*="view=after"]')) bad("no match_outcome.json", "door still shown on maps");
      await p.goto(`${BASE}/path.html?match=${s}&view=sheet`);
      await p.waitForSelector(".paper");
      if (await p.$('.steps a.btn[href*="view=after"]')) bad("no match_outcome.json", "next step still shown on sheet");
      await p.goto(`${BASE}/path.html?match=${s}&view=after`);
      await p.waitForSelector(".screen--veto h1");
      expect("no match_outcome.json, view=after settles to maps", await where(p), `?match=${s}`);
    });

    onceFresh("without reminder_outcome.json", async (p) => {
      await p.route("**/reminder_outcome.json", (r) => r.fulfill({ status: 404, body: "not found" }));
      await p.goto(`${BASE}/path.html?match=${s}`);
      await p.waitForSelector('.cc-links a[href*="view=after"]');
      expect("no reminder_outcome.json, door leads to after-maps", await p.getAttribute('.cc-links a[href*="view=after"]', "href"), `?match=${s}&view=after-maps`);
      await p.goto(`${BASE}/path.html?match=${s}&view=after`);
      await p.waitForSelector(".screen--after .split");
      expect("no reminder_outcome.json, view=after settles to after-maps", await where(p), `?match=${s}&view=after-maps`);
      expect("no reminder_outcome.json, back goes to Maps", await p.getAttribute(".prep-steps > div:first-child a", "href"), `?match=${s}`);
    });
  } else {
    skipped.push("after-match interactive checks: no match here has both habit results and map advice");
  }

  const prepMatches = afterInfo.filter((x) => x.hasHabits && x.hasMaps && x.hasSheet && x.sampleMap && x.sampleHabit).slice(0, 3);
  if (prepMatches.length) {
    onceFresh("how the match went never reaches the preparation", async (p, ctx) => {
      const ctxWithout = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
      await ctxWithout.route(YOUTUBE, quiet);
      await routeIndex(ctxWithout);
      watchOwnPaths(ctxWithout);
      await ctxWithout.route(/\/(match_outcome|reminder_outcome)\.json$/, (r) => r.fulfill({ status: 404, body: "not found" }));
      const q = await ctxWithout.newPage();
      q.setDefaultTimeout(8000);
      q.setDefaultNavigationTimeout(30000); // the full pictures of the maps are large
      const snap = async (tab, at, stripDoor, stripNext) => {
        await tab.goto(`${BASE}/path.html${at}`, { waitUntil: "networkidle" });
        await tab.waitForSelector("main h1");
        await settled(tab);
        return tab.evaluate(
          ([d, n]) => {
            const clone = document.querySelector("main").cloneNode(true);
            if (d) clone.querySelectorAll('.cc-links a[href*="view=after"]').forEach((e) => e.remove());
            if (n) clone.querySelectorAll('.steps a.btn[href*="view=after"]').forEach((e) => e.remove());
            return clone.innerHTML;
          },
          [stripDoor, stripNext],
        );
      };
      try {
        for (const m of prepMatches) {
          const urls = [
            [`?match=${m.series}`, true, false],
            [`?match=${m.series}&show=why`, false, false],
            [`?match=${m.series}&map=${m.sampleMap}`, false, false],
            [`?match=${m.series}&map=${m.sampleMap}&show=why`, false, false],
            [`?match=${m.series}&map=${m.sampleMap}&habit=${m.sampleHabit}`, false, false],
            [`?match=${m.series}&map=${m.sampleMap}&habit=${m.sampleHabit}&show=why`, false, false],
            [`?match=${m.series}&view=sheet`, false, true],
          ];
          for (const [at, stripDoor, stripNext] of urls) {
            const [withOut, withoutOut] = await Promise.all([snap(p, at, stripDoor, stripNext), snap(q, at, false, false)]);
            if (withOut !== withoutOut) bad("outcome leaks into prep", `${at} differs with vs without outcome files`);
          }
        }
      } finally {
        await ctxWithout.close();
      }
    });
  } else {
    skipped.push("outcome isolation check: no matches with outcome files and habits");
  }

  // ---- step 8: table, search, team walk, addresses, no match data, 500s, and narrow-screen checks
  if (sampleTeamWithFile) {
    const teamLeague = leagues.find((l) => l.slug === sampleTeamWithFile.league);
    once("table and team keyboard walk + scroll restore", async (p) => {
      await p.goto(`${BASE}/path.html`);
      await p.waitForSelector("main h1");
      await press(p, "a.bar__all");
      expect("keyboard, All 160 teams", await where(p), `?teams=${homeLeague.slug}`);
      if (teamLeague && teamLeague.slug !== homeLeague.slug) {
        await press(p, `.leagues nav a[href="?teams=${teamLeague.slug}"]`);
        expect("keyboard, chosen league", await where(p), `?teams=${teamLeague.slug}`);
      }
      // Tab to the team link, then scroll the table before pressing Enter so Back can be verified to restore scroll position.
      for (let i = 0; i < 60; i++) {
        await p.keyboard.press("Tab");
        if (await p.evaluate((id) => document.activeElement?.matches(`table.board tbody th a[href="?team=${id}"]`) ?? false, sampleTeamWithFile.id)) break;
      }
      const scrolled = await p.evaluate(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        if (max <= 60) return 0;
        const y = Math.min(260, max);
        window.scrollTo(0, y);
        return window.scrollY;
      });
      await p.waitForTimeout(50);
      const beforeTeam = await where(p);
      await p.keyboard.press("Enter");
      await p.waitForFunction((b) => (window.location.search || "?") !== b && document.activeElement?.hasAttribute("data-step-heading"), beforeTeam, { timeout: 5000 });
      expect("keyboard, opened team", await where(p), `?team=${sampleTeamWithFile.id}`);
      if (scrolled > 0) {
        await p.goBack();
        await p.waitForSelector("table.board");
        await p.waitForFunction((y) => Math.abs(window.scrollY - y) < 20, scrolled, { timeout: 3000 }).catch(async () => {
          bad("table scroll restore", `scrollY is ${await p.evaluate(() => window.scrollY)} instead of ~${scrolled}`);
        });
        await p.goForward();
        await p.waitForSelector(".ranks");
      }
      await press(p, "a.map");
      const visited = [];
      for (;;) {
        const cur = await where(p);
        if (visited.includes(cur)) throw new Error(`team walk looped back to ${cur}`);
        visited.push(cur);
        const nextText = await p.evaluate(() => document.querySelector(".steps a.btn")?.textContent?.trim() ?? "");
        if (!nextText) throw new Error(`team walk ended without "All teams" at ${cur}`);
        await press(p, ".steps a.btn");
        if (nextText.startsWith("All teams")) break;
      }
      expect("team walk ends at league table", await where(p), `?teams=${sampleTeamWithFile.league}`);
    });
  } else {
    skipped.push("table and team keyboard walk: no team with a paths/ file");
  }

  once("Find a team: keyboard, mouse, limits, empty, own team", async (p) => {
    await p.goto(`${BASE}/path.html?teams=${homeLeague.slug}`);
    await p.waitForSelector(".find input");
    const input = p.locator(".find input");
    // More than 8 hits
    await input.fill("s");
    await p.waitForSelector(".find__hits ul li a");
    expect("Find a team, capped at 8 hits", await p.locator(".find__hits ul li a").count(), 8);
    if (!(await p.innerText(".find__hits p")).includes("more. Type more letters.")) bad("Find a team", "missing 'more. Type more letters.'");
    // ArrowDown from input -> 1st link -> 2nd link, ArrowUp -> 1st link -> input
    await p.keyboard.press("ArrowDown");
    if (!(await p.evaluate(() => document.activeElement === document.querySelectorAll(".find__hits a")[0]))) bad("Find a team", "ArrowDown did not focus first hit");
    await p.keyboard.press("ArrowDown");
    if (!(await p.evaluate(() => document.activeElement === document.querySelectorAll(".find__hits a")[1]))) bad("Find a team", "second ArrowDown did not focus second hit");
    await p.keyboard.press("ArrowUp");
    if (!(await p.evaluate(() => document.activeElement === document.querySelectorAll(".find__hits a")[0]))) bad("Find a team", "ArrowUp did not return to first hit");
    await p.keyboard.press("ArrowUp");
    if (!(await p.evaluate(() => document.activeElement === document.querySelector(".find input")))) bad("Find a team", "ArrowUp from first hit did not return to input");
    // Blur closes list, re-focusing input reopens it
    await p.evaluate(() => document.querySelector("a.bar__home")?.focus());
    await p.waitForFunction(() => !document.querySelector(".find__hits"));
    await input.focus();
    await p.waitForSelector(".find__hits ul li a");
    // Escape empties field and keeps focus in input
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.querySelector(".find__hits"));
    expect("Find a team, Escape clears", await input.inputValue(), "");
    if (!(await p.evaluate(() => document.activeElement === document.querySelector(".find input")))) bad("Find a team", "Escape lost focus on input");
    // Unknown name
    await input.fill("zzzznoone");
    await p.waitForSelector(".find__hits p");
    expect("Find a team, no hits", await p.innerText(".find__hits p"), "No team with this name.");
    // Mouse click on a hit (verifies mousedown preventDefault keeps list open until click fires, even in Safari)
    await input.fill("s");
    await p.waitForSelector(".find__hits ul li a");
    const mousedownPrevented = await p.evaluate(() => {
      const a = document.querySelector(".find__hits ul li a");
      const ev = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      a.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    if (!mousedownPrevented) bad("Find a team", "mousedown on .find__hits was not prevented (list would close before click in Safari)");
    const hitHref = await p.getAttribute(".find__hits ul li a", "href");
    await p.locator(".find__hits ul li a").first().click();
    await p.waitForFunction((h) => (window.location.search || "?") === h, hitHref, { timeout: 5000 });
    expect("Find a team, mouse click opened hit", await where(p), hitHref);
    // Return to table and test Enter on one of our own two (Cloud9 GC -> GC North America)
    await p.goto(`${BASE}/path.html?teams=${homeLeague.slug}`);
    await p.waitForSelector(".find input");
    await input.fill("Cloud9 GC");
    await p.waitForSelector(".find__hits ul li a");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.location.search === "?teams=gc-north-america", { timeout: 5000 });
    expect("Find a team, Cloud9 GC opens its league", await where(p), "?teams=gc-north-america");
    expect("Find a team, field empty after Enter", await input.inputValue(), "");
  });

  once("step 8 addresses", async (p) => {
    const firstOpp = list[0];
    const oppMap = mapsOf.get(firstOpp.series)[0];
    const checks = [
      ["?team=79", "?teams=vct-americas"],
      ["?team=3429", "?teams=gc-north-america"],
      [`?team=${firstOpp.them.id}`, `?match=${firstOpp.series}`],
      [`?team=${firstOpp.them.id}&map=${oppMap}`, `?match=${firstOpp.series}&map=${oppMap}`],
      ["?team=999999999", `?teams=${homeLeague.slug}`],
      ["?teams=no-such-league", `?teams=${homeLeague.slug}`],
    ];
    if (sampleTeamUnplayedMap) {
      checks.push([`?team=${sampleTeamUnplayedMap.teamId}&map=${sampleTeamUnplayedMap.map}`, `?team=${sampleTeamUnplayedMap.teamId}`]);
    }
    if (sampleTeamHabit) {
      checks.push([
        `?team=${sampleTeamHabit.teamId}&map=${sampleTeamHabit.map}&habit=${sampleTeamHabit.playerId}&show=tell`,
        `?team=${sampleTeamHabit.teamId}&map=${sampleTeamHabit.map}&habit=${sampleTeamHabit.playerId}`,
      ]);
      checks.push([`?team=${sampleTeamHabit.teamId}&view=sheet`, `?team=${sampleTeamHabit.teamId}`]);
    }
    for (const [from, to] of checks) {
      await p.goto(`${BASE}/path.html${from}`);
      await p.waitForSelector("main h1");
      await p.waitForFunction((t) => (window.location.search || "?") === t, to, { timeout: 3000 }).catch(() => {});
      expect(`step 8 address ${from}`, await where(p), to);
    }
  });

  for (const [label, handler] of [
    ["without match data (404)", (r) => r.fulfill({ status: 404, body: "not found" })],
    ["without match data (200 HTML)", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html><body>not data</body></html>" })],
  ]) {
    onceFresh(label, async (p, ctx) => {
      await ctx.route(/\/prep-data\//, handler);
      await p.goto(`${BASE}/path.html`);
      await p.waitForSelector(".screen--table table.board");
      if (await p.$(".crumb")) bad(label, "crumb shown without match data");
      if ((await p.innerText("main")).includes("Opponents")) bad(label, '"Opponents" shown without match data');
      const teamLink = p.locator("table.board tbody th a").first();
      await teamLink.click();
      await p.waitForSelector(".ranks");
      if (await p.$(".ranks a.map")) bad(label, "team maps are still links without match data");
      if (!(await p.$(".ranks div.map"))) bad(label, "team maps missing div.map without match data");
    });
  }

  onceFresh("500 on matches.json and data/index.json", async (p, ctx) => {
    await ctx.route(/\/prep-data\/matches\.json$/, (r) => r.fulfill({ status: 500, body: "" }));
    await p.goto(`${BASE}/path.html`);
    await p.waitForSelector("[role=alert] h1");
    expect("500 matches.json message", await say(p), "Could not load the match data.");
    await ctx.unroute(/\/prep-data\/matches\.json$/);
    await p.click("[role=alert] button");
    await p.waitForSelector(".screen--opponents h1");

    await ctx.unroute(/\/data\/index\.json$/);
    await ctx.route(/\/data\/index\.json$/, (r) => r.fulfill({ status: 500, body: "" }));
    await p.goto(`${BASE}/path.html?teams=`);
    await p.waitForSelector("[role=alert] h1");
    expect("500 data/index.json message", await say(p), "Could not load the match data.");
    await ctx.unroute(/\/data\/index\.json$/);
    await routeIndex(ctx);
    await p.click("[role=alert] button");
    await p.waitForSelector(".screen--table table.board");
  });

  once("390px last league in view and Strongest opens team", async (p) => {
    await p.setViewportSize({ width: 390, height: 844 });
    const lastLeague = leagues.at(-1);
    await p.goto(`${BASE}/path.html?teams=${lastLeague.slug}`);
    await p.waitForSelector('.leagues nav a[aria-current="page"]');
    await p.waitForTimeout(100);
    const inView = await p.evaluate(() => {
      const nav = document.querySelector(".leagues nav").getBoundingClientRect();
      const active = document.querySelector('.leagues nav a[aria-current="page"]').getBoundingClientRect();
      return active.left >= nav.left - 2 && active.right <= nav.right + 2;
    });
    if (!inView) bad("390px last league", `${lastLeague.label} is not scrolled into view`);
    await p.goto(`${BASE}/path.html?teams=${homeLeague.slug}`);
    await p.waitForSelector("table.board tbody th a");
    const firstRowHref = await p.getAttribute("table.board tbody tr:not(.board__us) th a", "href");
    const strongBox = await p.locator("table.board tbody tr:not(.board__us) td.board__end").first().boundingBox();
    await p.mouse.click(strongBox.x + strongBox.width / 2, strongBox.y + strongBox.height / 2);
    await p.waitForFunction((h) => (window.location.search || "?") === h, firstRowHref, { timeout: 5000 });
    expect("390px Strongest click opens team", await where(p), firstRowHref);
  });

  const singleQueue = [...singles];
  await Promise.all(
    Array.from({ length: globalThis.PATH_SINGLES ?? 6 }, async () => {
      for (let run = singleQueue.shift(); run; run = singleQueue.shift()) await run();
    }),
  );
  if (looksChecksRan < 3) bad("looks checks", `expected 3 look checks to run, ran ${looksChecksRan}`);
  return { problems, skipped, looksChecksRan, screens: screens.length, views: screens.length * SIZES.length, seconds: Math.round((Date.now() - started) / 1000) };
};
