// Q7 option B in the live pages: dark words on the red label, keylines on even and weak squares, the few-games dot and its key,
// the current step, the current face, and the new veto view. Measures the real elements (computed styles, pseudo-elements, the
// composited map under a label) and nothing is waived: every pair under its need is a problem. Synthetic data only.
// Run with the dev server on 5199 (PREP_DATA_DIR = made-up data, made-up.mjs + made-up-record.mjs) in the Playwright tool:
//   mode "check": measure; mode "shots": write before/after images (before = the rules of option B switched off by CSS).
async (page) => {
  const BASE = "http://127.0.0.1:5199/path.html";
  const MODE = "check";
  const problems = [];
  const rows = [];
  const bad = (tag, what, why) => problems.push(`${tag}: ${what}: ${why}`);
  page.setDefaultNavigationTimeout(30000);
  const browser = page.context().browser();
  const A = "900001";

  // What the rules were before option B (used only for the "before" images).
  const BEFORE = `
    .mark__place { color: var(--on-picture) !important; box-shadow: 0 0 0 0.13em var(--card) !important; }
    .mark--not .mark__place { color: var(--on-btn) !important; box-shadow: 0 0 0 0.13em var(--card) !important; }
    .near__name--own { color: var(--on-picture) !important; box-shadow: 0 0 0 0.13em var(--on-picture) !important; }
    .rounds__all > .rounds__yes { color: var(--on-picture) !important; box-shadow: none !important; }
    .square--even { box-shadow: none !important; }
    .square--weak { box-shadow: inset 0 0 0 0.07em var(--weak-edge) !important; }
    .square--few::before { background: var(--base) !important; }
    .group--first > h2::before, .way__now::before { display: none !important; }
    .faces a[aria-current] { box-shadow: none !important; }
    .square--empty { border-color: var(--weak-edge) !important; }
    .vword--few { border-color: var(--weak-edge) !important; }`;

  const measure = () => {
    const parse = (s) => { const m = s && s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = (c) => { const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2); };
    const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
    const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
    const under = (el) => { const chain = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) chain.push(c); if (c && c.a === 1) break; } let base = { r: 255, g: 255, b: 255, a: 1 }; if (!chain.length || chain[chain.length - 1].a < 1) base = parse(getComputedStyle(document.documentElement).backgroundColor) ?? base; for (let i = chain.length - 1; i >= 0; i--) base = over(chain[i], base); return base; };
    const shadows = (cs) => [...cs.boxShadow.matchAll(/(rgba?\([^)]+\))\s+(?:(\d*\.?\d+px)\s+){3,4}(inset)?|(inset)\s+(rgba?\([^)]+\))/g)].length;
    const colorsOf = (s) => [...(s || "").matchAll(/rgba?\([^)]+\)/g)].map((m) => parse(m[0]));
    const out = []; const details = [];
    const pr = (name, fg, bg, need, kind) => { if (fg && bg) out.push({ name, fg: hex(fg), bg: hex(bg), ratio: ratio(fg, bg), need, kind, ok: ratio(fg, bg) >= need }); };
    // red labels: the words on the fill, the keyline on the fill
    for (const el of document.querySelectorAll(".mark__place, .near__name--own, .rounds__all > .rounds__yes")) {
      const r = el.getBoundingClientRect(); if (r.width < 2 || getComputedStyle(el).visibility === "hidden") continue;
      const cs = getComputedStyle(el); const fill = parse(cs.backgroundColor);
      if (el.matches(".mark--not .mark__place")) continue;
      const tag = el.matches(".near__name--own") ? "near__name--own" : el.matches(".mark__place") ? "mark__place" : "rounds__yes";
      // what the words really are: the computed colour with every opacity of the label and of what holds it laid over the fill
      let op = 1; for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
      const fg0 = parse(cs.color); const under_ = over(fill, under(el.parentElement));
      const fgSeen = fg0 && { ...over({ ...fg0, a: fg0.a * op }, under_), a: 1 };
      pr(`${tag}: words on the label fill`, fgSeen, under_, 4.5, "words");
      details.push({ tag, size: cs.fontSize, weight: cs.fontWeight, opacity: +op.toFixed(3), color: hex(fg0), fill: hex(under_), ratio: fgSeen ? ratio(fgSeen, under_) : null, hasText: !!el.textContent.trim() });
      const ks = colorsOf(cs.boxShadow); if (!ks.length) out.push({ name: `${tag}: no keyline`, fg: "-", bg: "-", ratio: 0, need: 3, kind: "keyline", ok: false }); else { pr(`${tag}: keyline on the label fill`, ks[0], over(fill, under(el.parentElement)), 3, "keyline"); if (ks.length > 1) pr(`${tag}: keyline against the halo outside it`, ks[0], ks[ks.length - 1], 3, "keyline"); }
    }
    // squares of the table: even, weak and the dot of few games, in the cells and in the key
    for (const [sel, name] of [[".square--even", "even square"], [".square--weak", "weak square"]]) {
      const el = document.querySelector(sel); if (!el) continue;
      const pg = under(el.parentElement); const ks = colorsOf(getComputedStyle(el).boxShadow);
      if (!ks.length) out.push({ name: `${name}: no keyline`, fg: "-", bg: "-", ratio: 0, need: 3, kind: "keyline", ok: false }); else pr(`${name}: keyline vs page`, ks[0], pg, 3, "keyline");
    }
    for (const [i, el] of [...document.querySelectorAll(".square--few")].entries()) {
      if (i > 1 && !el.closest("p, ul, .key")) continue;
      const pg = under(el.parentElement); const dot = parse(getComputedStyle(el, "::before").backgroundColor);
      pr(`few-games dot ${el.closest("tbody, table") ? "in a cell" : "in the key"}: vs what it stands on`, dot, pg, 3, "dot");
      if (i >= 3) break;
    }
    // the current step and the current face
    const step = document.querySelector(".group--first > h2");
    if (step) { const ks = colorsOf(getComputedStyle(step, "::before").boxShadow); const pg = under(step); if (!ks.length) out.push({ name: "current step: no keyline", fg: "-", bg: "-", ratio: 0, need: 3, kind: "keyline", ok: false }); else pr("current step keyline vs page", ks[0], pg, 3, "keyline"); }
    const now = document.querySelector(".way__now");
    if (now) { const ks = colorsOf(getComputedStyle(now, "::before").boxShadow); const pg = under(now); if (!ks.length) out.push({ name: "way: no keyline", fg: "-", bg: "-", ratio: 0, need: 3, kind: "keyline", ok: false }); else pr("way, present step keyline vs page", ks[0], pg, 3, "keyline"); }
    const face = document.querySelector(".faces a[aria-current]");
    if (face) { const ks = colorsOf(getComputedStyle(face).boxShadow); const pg = under(face.parentElement); if (!ks.length) out.push({ name: "current face: no keyline", fg: "-", bg: "-", ratio: 0, need: 3, kind: "keyline", ok: false }); else pr("current face keyline vs page", ks[0], pg, 3, "keyline"); }
    // the veto view
    const empty = document.querySelector(".square--empty"); if (empty) pr("veto: empty square edge vs what it stands on", parse(getComputedStyle(empty).borderTopColor), under(empty.parentElement), 3, "shape");
    const few = document.querySelector(".vword--few"); if (few) pr("veto: few-games word edge vs card", parse(getComputedStyle(few).borderTopColor), under(few.parentElement), 3, "shape");
    // unaffected colours (the spec's own hues), read from the page
    const rs = getComputedStyle(document.documentElement);
    const tokens = {}; for (const t of ["us", "them", "even", "behind", "here", "btn", "base", "weak-edge", "page", "card", "ink", "soft", "on-picture", "on-btn"]) tokens[t] = hex(parse(rs.getPropertyValue(`--${t}`).trim().startsWith("#") ? (() => { const h = rs.getPropertyValue(`--${t}`).trim(); const n = parseInt(h.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; })() : "rgb(0,0,0)"));
    const mark = document.querySelector(".mark__foot, .dot"); const vus = document.querySelector(".vword--us"); const vth = document.querySelector(".vword--them"); const btn = document.querySelector(".btn");
    const unaffected = { tokens, markFoot: mark ? hex(parse(getComputedStyle(mark).backgroundColor)) : null, vwordUsMark: vus ? hex(parse(getComputedStyle(vus).borderLeftColor)) : null, vwordThemMark: vth ? hex(parse(getComputedStyle(vth).borderLeftColor)) : null, btnFill: btn ? hex(parse(getComputedStyle(btn).backgroundColor)) : null };
    return { out, unaffected, details };
  };

  // the real picture under a label: hide the label, look at the pixels around it (where its halo lies), compare with the halo and the fill
  const compositedAround = async (p, sel, tag) => {
    const info = await p.evaluate((s) => { const el = document.querySelector(s); if (!el) return null; el.scrollIntoView({ block: "center", inline: "center" }); const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const px = parseFloat(cs.fontSize); const m = /rgba?\([^)]+\)/g; const sh = [...cs.boxShadow.matchAll(m)].map((x) => x[0]); return { x: r.x, y: r.y, w: r.width, h: r.height, fill: cs.backgroundColor, halo: sh[sh.length - 1], spread: 0.13 * px, vw: innerWidth, vh: innerHeight }; }, sel);
    if (!info) return null;
    await p.evaluate((s) => { document.querySelector(s).style.visibility = "hidden"; }, sel);
    const pad = Math.ceil(info.spread) + 4;
    const clip = { x: Math.max(0, Math.floor(info.x - pad)), y: Math.max(0, Math.floor(info.y - pad)), width: Math.min(info.vw, Math.ceil(info.w + 2 * pad)), height: Math.min(info.vh, Math.ceil(info.h + 2 * pad)) };
    const buf = await p.screenshot({ clip });
    await p.evaluate((s) => { document.querySelector(s).style.visibility = ""; }, sel);
    const res = await p.evaluate(async ({ b64, info, clip, pad }) => {
      const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data;
      const lum = (r, gg, b) => { const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * ch(r) + 0.7152 * ch(gg) + 0.0722 * ch(b); };
      const col = (s) => { const m = s.match(/rgba?\(([^)]+)\)/)[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return m; };
      const [fr, fg, fb] = col(info.fill); const [hr, hg, hb] = col(info.halo);
      const lf = lum(fr, fg, fb), lh = lum(hr, hg, hb);
      const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      // pixels of the ring just outside the halo (where the picture is seen), in image coordinates
      const ox = info.x - clip.x, oy = info.y - clip.y; const sp = info.spread;
      const fillRatios = [], haloRatios = [];
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const dx = Math.max(ox - x, 0, x - (ox + info.w)), dy = Math.max(oy - y, 0, y - (oy + info.h)); const dist = Math.hypot(dx, dy);
        if (dist < sp + 1 || dist > sp + 3.5) continue;
        const i = (y * c.width + x) * 4; const l = lum(d[i], d[i + 1], d[i + 2]);
        fillRatios.push(ratio(lf, l)); haloRatios.push(ratio(lh, l));
      }
      const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(2); };
      return { n: haloRatios.length, halo: { min: pct(haloRatios, 0), p5: pct(haloRatios, 0.05), median: pct(haloRatios, 0.5) }, fill: { min: pct(fillRatios, 0), p5: pct(fillRatios, 0.05), median: pct(fillRatios, 0.5) } };
    }, { b64: buf.toString("base64"), info, clip, pad });
    return res;
  };

  const results = [];
  const labels = [];
  const combos = [["white", 1440, 900, "desktop"], ["black", 1440, 900, "desktop"], ["white", 390, 844, "phone"], ["black", 390, 844, "phone"]];
  for (const [look, w, h, kind] of combos) {
    const ctx = await browser.newContext({ colorScheme: look === "black" ? "dark" : "light", viewport: { width: w, height: h } });
    await ctx.addInitScript((l) => { try { localStorage.setItem("opponent-scout:look", l); } catch {} }, look);
    const p = await ctx.newPage(); p.setDefaultNavigationTimeout(30000);
    const tag = `${look} ${kind}`;
    const go = async (q) => { await p.goto(BASE + q); await p.waitForSelector("h1"); await p.waitForTimeout(500); };
    await go(`?match=${A}&map=ascent`);
    const habit = await p.evaluate(() => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")).find((x) => /habit=\d+$/.test(x)));
    const league = await (async () => { await go("?teams="); return p.evaluate(() => [...document.querySelectorAll(".leagues nav a")].map((a) => a.getAttribute("href"))); })();
    const views = [
      ["habit", habit.replace(/^.*path\.html/, "")],
      ["habit-map", habit.replace(/^.*path\.html/, "") + "&show=map"],
      ["habit-why", habit.replace(/^.*path\.html/, "") + "&show=why"],
      ["after", `?match=${A}&view=after`],
      ["after-maps", `?match=${A}&view=after-maps`],
      ["table", "?teams="],
      ["opponents", "?"],
      ["veto", `?match=${A}`],
      ["veto-open", `?match=${A}&open=ascent`],
      ["veto-why", `?match=${A}&show=why`],
    ];
    const seen = new Set();
    for (const [vname, q] of views) {
      await go(q);
      if (MODE === "shots") continue;
      const m = await p.evaluate(measure);
      for (const d of m.details) labels.push({ view: vname, ...d });
      for (const r of m.out) {
        rows.push({ tag, view: vname, ...r }); seen.add(r.name.replace(/ (in a cell|in the key).*/, ""));
        if (!r.ok) bad(tag, `${vname}: ${r.name}`, `${r.fg} on ${r.bg} = ${r.ratio}:1 < ${r.need} (${r.kind})`);
      }
      results.push({ tag, vname, unaffected: m.unaffected });
      for (const sel of [".mark__place:not(.mark--not .mark__place)", ".near__name--own", ".rounds__all > .rounds__yes"]) {
        if (!(await p.$(sel))) continue;
        const c = await compositedAround(p, sel, tag);
        if (c) rows.push({ tag, view: vname, name: `composited picture under ${sel}`, ...c });
        // the red square of the rounds stands on the card, not on a picture: its edge (fill or halo against the card around it) is a
        // meaningful edge and needs 3 (the median of the antialiased ring is not what is judged, the 5th percentile is)
        if (c && sel.includes("rounds__yes")) {
          const best = Math.max(c.halo.p5, c.fill.p5);
          if (best < 3) bad(tag, `${vname}: rounds label edge against the card`, `best of halo/fill p5 = ${best} < 3`);
          rows.push({ tag, view: vname, name: "rounds__yes: edge against the card (best of fill, halo; p5)", fg: "-", bg: "-", ratio: best, need: 3, kind: "edge", ok: best >= 3 });
        }
      }
    }
    await ctx.close();
  }
  // the edge of a label on bright parts of a map: a patch of each colour is laid UNDER the real label (same element, same CSS),
  // photographed at 3x, and the pixels across its left edge are read: background, halo, dark keyline, red fill.
  const bright = [];
  const PATCHES = [["dark board", "#0b0e12"], ["floor", "#31373d"], ["wall", "#9ba4ac"], ["light map area", "#d9dde0"], ["white", "#ffffff"]];
  for (const look of ["white", "black"]) {
    const ctx = await browser.newContext({ colorScheme: look === "black" ? "dark" : "light", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 3 });
    await ctx.addInitScript((l) => { try { localStorage.setItem("opponent-scout:look", l); } catch {} }, look);
    const p = await ctx.newPage(); p.setDefaultNavigationTimeout(30000);
    await p.goto(BASE + `?match=${A}&map=ascent`); await p.waitForSelector("h1");
    const habit = (await p.evaluate(() => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")).find((x) => /habit=\d+$/.test(x)))).replace(/^.*path\.html/, "");
    for (const [vname, q, sel] of [["habit", habit, ".near__name--own"], ["after", `?match=${A}&view=after`, ".mark__place:not(.mark--not .mark__place)"]]) {
      for (const [pname, hexc] of PATCHES) {
        await p.goto(BASE + q); await p.waitForSelector("h1"); await p.waitForTimeout(400);
        const ok = await p.evaluate(({ sel, hexc }) => {
          const el = document.querySelector(sel); if (!el) return null; el.scrollIntoView({ block: "center", inline: "center" });
          const m = el.parentElement; const mr = m.getBoundingClientRect(); const lr = el.getBoundingClientRect();
          const patch = document.createElement("div"); patch.id = "q7patch";
          patch.style.cssText = `position:absolute;left:${lr.left - mr.left - 24}px;top:${lr.top - mr.top - 16}px;width:${lr.width + 48}px;height:${lr.height + 32}px;background:${hexc};pointer-events:none`;
          m.insertBefore(patch, el); // just under the label, above any picture before it
          const r2 = el.getBoundingClientRect(); const cs = getComputedStyle(el);
          const rg = document.createRange(); rg.selectNodeContents(el); const tr = rg.getBoundingClientRect(); return { x: r2.x, y: r2.y, w: r2.width, h: r2.height, px: parseFloat(cs.fontSize), vw: innerWidth, tx: tr.x, ty: tr.y, tw: tr.width, th: tr.height };
        }, { sel, hexc });
        if (!ok) continue;
        const clip = { x: Math.max(0, ok.x - 30), y: Math.max(0, ok.y - 10), width: ok.w + 60, height: ok.h + 20 };
        const buf = await p.screenshot({ clip });
        const res = await p.evaluate(async ({ b64, ok, clip }) => {
          const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
          const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
          const sc = img.width / clip.width; const yy = Math.round((ok.y + ok.h / 2 - clip.y) * sc);
          let fill0; const at = (xcss) => { const d = g.getImageData(Math.round((xcss - clip.x) * sc), yy, 1, 1).data; return [d[0], d[1], d[2]]; };
          const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
          const L = (c) => 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
          const R = (a, b) => { const x = L(a), y = L(b); return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2); };
          const em = ok.px;
          // the words themselves: the pixels inside the label, the darkest 1% (a stem fully covered = the real colour) against the fill,
          // and the median of all of them (antialiasing and fill mixed: not what a person judges)
          const ix0 = Math.round((ok.tx - clip.x) * sc), ix1 = Math.round((ok.tx + ok.tw - clip.x) * sc), iy0 = Math.round((ok.ty + 0.2 * ok.th - clip.y) * sc), iy1 = Math.round((ok.ty + 0.8 * ok.th - clip.y) * sc);
          const fillL = L(fill0 = at(ok.x + ok.w - 0.3 * ok.px)); const ls = [];
          for (let yy2 = iy0; yy2 < iy1; yy2++) for (let xx = ix0; xx < ix1; xx++) { const d = g.getImageData(xx, yy2, 1, 1).data; ls.push(L([d[0], d[1], d[2]])); }
          const rr = (l) => (Math.max(l, fillL) + 0.05) / (Math.min(l, fillL) + 0.05); const sorted = [...ls].sort((a, b) => a - b);
          const ink = { core: +rr(sorted[Math.floor(sorted.length * 0.01)]).toFixed(2), median: +rr(sorted[Math.floor(sorted.length / 2)]).toFixed(2), n: ls.length };
          const xr = ok.x + ok.w; // the right edge: the left end of the label is partly under the portrait
          const bg = at(xr + 0.13 * em + 4), halo = at(xr + 0.065 * em), ring = at(xr - 0.045 * em), fill = at(xr - 0.3 * em);
          return { ink, bg, bgHex: "#" + bg.map((v) => v.toString(16).padStart(2, "0")).join(""), halo, ring, fill, ringVsHalo: R(ring, halo), ringVsBg: R(ring, bg), haloVsBg: R(halo, bg), ringVsFill: R(ring, fill) };
        }, { b64: buf.toString("base64"), ok, clip });
        // the method's own check: the sample just outside the halo must be the patch colour, otherwise the patch is not under the label
        const want = [1, 3, 5].map((i) => parseInt(hexc.slice(i, i + 2), 16)); if (res.bg.some((v, i) => Math.abs(v - want[i]) > 6)) bad(`${look} ${vname}`, `on ${pname}: method: background sample ${res.bgHex} is not the patch ${hexc}`);
        bright.push({ look, view: vname, patch: pname, ink: res.ink, ringVsHalo: res.ringVsHalo, ringVsBg: res.ringVsBg, haloVsBg: res.haloVsBg, ringVsFill: res.ringVsFill });
        // the edge is visible when the dark keyline stands out from what is just outside it (the halo) and from the fill inside
        if (res.ringVsHalo < 3) bad(`${look} ${vname}`, `on ${pname}: the keyline against the halo is ${res.ringVsHalo}:1 < 3`);
        if (res.ink.core < 4.45) bad(`${look} ${vname}`, `on ${pname}: the darkest pixels of the words against the fill are ${res.ink.core}:1 < 4.5 (median of all pixels ${res.ink.median}, not what is judged)`);
        if (res.ringVsFill < 1.5) bad(`${look} ${vname}`, `on ${pname}: the keyline against the red fill is ${res.ringVsFill}:1`);
      }
    }
    await ctx.close();
  }
  // negative control: the same measurement must flag labels that are made worse (pale words, half-transparent words, no keyline),
  // and must stay silent on the untouched page
  const negatives = [];
  {
    const ctx = await browser.newContext({ colorScheme: "light", viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem("opponent-scout:look", "white"); } catch {} });
    const p = await ctx.newPage(); p.setDefaultNavigationTimeout(30000);
    const habitQ = await (async () => { await p.goto(BASE + `?match=${A}&map=ascent`); await p.waitForSelector("h1"); return (await p.evaluate(() => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")).find((x) => /habit=\d+$/.test(x)))).replace(/^.*path\.html/, ""); })();
    const L2 = [".mark__place, .near__name--own"];
    for (const [what, css, expectFlag] of [["untouched page", "", false], ["pale words (#c9615c)", `${L2} { color: #c9615c !important; }`, true], ["words at 55% opacity", `${L2} { opacity: .55 !important; }`, true], ["no keyline", `${L2} { box-shadow: none !important; }`, true]]) {
      let flagged = 0;
      for (const q of [`?match=${A}&view=after`, habitQ]) {
        await p.goto(BASE + q); await p.waitForSelector("h1"); await p.waitForTimeout(300);
        if (css) await p.addStyleTag({ content: css });
        const m = await p.evaluate(measure);
        flagged += m.out.filter((r) => r.ok === false && /near__name--own|mark__place/.test(r.name)).length;
      }
      negatives.push(`${what}: ${flagged} measurements flagged (expected ${expectFlag ? ">0" : "0"})`);
      if (expectFlag && !flagged) bad("negative control", what, "the measurement did not flag it");
      if (!expectFlag && flagged) bad("negative control", what, `flagged ${flagged} on the untouched page`);
    }
    await ctx.close();
  }
  // the pairs that must have been looked at somewhere
  const need = ["current step keyline vs page", "way, present step keyline vs page", "current face keyline vs page", "even square: keyline vs page", "weak square: keyline vs page", "few-games dot", "veto: empty square edge", "veto: few-games word edge", "mark__place: words on the label fill", "near__name--own: words on the label fill", "rounds__yes: words on the label fill"];
  const names = rows.filter((r) => r.ok !== undefined).map((r) => r.name);
  for (const n of need) if (MODE === "check" && !names.some((x) => x.startsWith(n))) bad("all", "pair never measured", n);
  const seenRounds = names.some((x) => x.startsWith("rounds__yes"));
  const fails = rows.filter((r) => r.ok === false).length;
  return JSON.stringify({ problems, measured: rows.filter((r) => r.ok !== undefined).length, composited: rows.filter((r) => r.halo).map((r) => `${r.tag} ${r.view} ${r.name.replace("composited picture under ", "")}: halo p5 ${r.halo.p5} median ${r.halo.median} min ${r.halo.min}; fill p5 ${r.fill.p5} median ${r.fill.median}`), seenRounds, negatives, labels: [...new Map(labels.map((l) => [JSON.stringify([l.tag, l.size, l.weight, l.opacity, l.color, l.fill, l.ratio]), `${l.tag}: ${l.hasText ? "words" : "glyph only"}, ${l.size} weight ${l.weight}, opacity ${l.opacity}, colour ${l.color} on fill ${l.fill} = ${l.ratio}:1`])).values()], brightEdge: bright.map((b) => `${b.look} ${b.view} on ${b.patch}: words darkest-1% ${b.ink.core}:1 (median of all pixels ${b.ink.median}:1); keyline/halo ${b.ringVsHalo}, keyline/background ${b.ringVsBg}, halo/background ${b.haloVsBg}, keyline/fill ${b.ringVsFill}`), unaffected: results.filter((r) => r.vname === "veto-open").map((r) => `${r.tag} ${JSON.stringify(r.unaffected)}`), fails }, null, 1);
}
