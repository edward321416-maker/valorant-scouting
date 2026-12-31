import { useEffect, useState } from "react";
import type { PrepAssets } from "../prep/assets";
import { browserScrimStore, watchScrims, type LoadedScrims } from "./scrims/store";
import { EXAMPLE_SCRIMS } from "./scrims/example";
import { validateFive, isScrimMap, type Tier } from "./scrims/model";
import { playersFor, wantedLineup, sameFive } from "./scrims/counts";
import { practiceOn, practiceOptions } from "./coachPractice";
import { emptyFive, type Slots } from "./coachPlan";
import { mapName } from "./names";
import { hrefOf } from "./route";
import { Go } from "./parts";
import { FacesRow } from "./CoachAgents";

const labels = { planning: "Planning", testing: "Testing in scrims", ready: "Match ready" };
function load() {
  const result = browserScrimStore().load();
  return result.ok ? result.value : null;
}

interface Props {
  map: string;
  tier: Tier;
  assets: PrepAssets | null;
  switchTier: (tier: Tier) => void;
  useOurs: () => void;
  edit?: {
    slots: Slots;
    example: boolean;
    open: (index: number) => void;
    apply: (slots: Slots, source: "ours" | "example") => void;
  };
}

export function PracticeCard({ map, tier, assets, switchTier, useOurs, edit }: Props) {
  // No results, status or names from the coach's book until a deliberate read.
  const [available, setAvailable] = useState(load);
  const [snapshot, setSnapshot] = useState<LoadedScrims | null>(null);
  const [sample, setSample] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const invalidate = () => { setSnapshot(null); setAvailable(load()); };
    const stop = watchScrims(invalidate);
    window.addEventListener("pagehide", invalidate);
    return () => { stop(); window.removeEventListener("pagehide", invalidate); };
  }, []);
  if (!isScrimMap(map)) return <section>Scrims unavailable on this map.</section>;
  const name = mapName(map);
  const example = edit?.example ?? sample;
  const source = example ? EXAMPLE_SCRIMS : snapshot;
  const wanted = source && wantedLineup(source, map, tier);
  const slots = edit?.slots ?? wanted?.five ?? emptyFive();
  const filled = slots.some(Boolean);
  const result = source && practiceOn(source, map, slots);
  const checked = validateFive(slots);
  const exact = checked.ok && wanted && sameFive(wanted.five, checked.value);
  const missing = available ? available.unreadable.broken + available.unreadable.newer : 0;
  const option = available && practiceOptions(available, map, tier);
  const canSample = option?.example && !missing;
  const canLoad = edit ? option && !option.example : available && wantedLineup(available, map, tier);
  const editLink = <Go className="link" href={hrefOf({ scrims: { view: "five", map } })}
    onClick={() => browserScrimStore().show("ours")}>Edit wanted five</Go>;
  function read(fill: boolean) {
    const own = load();
    setAvailable(own);
    if (!own) { setError("Storage unavailable"); return; }
    const next = practiceOptions(own, map, tier);
    if (fill && (!next || !!canSample !== next.example)) {
      setError("Scrims changed. Choose again.");
      return;
    }
    setError("");
    if (fill && next) {
      edit?.apply(next.five, next.example ? "example" : "ours");
      setSample(next.example);
    }
    setSnapshot(own);
  }
  function leaveExample() {
    if (!browserScrimStore().show("ours").saved) { setError("Could not switch to our scrims."); return; }
    setSample(false);
    setSnapshot(null);
    setAvailable(load());
    setError("");
    useOurs();
  }
  const manual = edit && <button className={canSample || canLoad ? "cc-quiet" : "cc-action"}
    data-slot="our-1" onClick={() => edit.open(0)}>{canSample || canLoad ? "Choose agents myself" : "Choose agents"}</button>;
  return <section>
    <div className="cc-row">
      <h2>{edit ? "Our five" : "Our wanted five"}</h2>
      {(["Main", "Sub"] as const).map(t => <button key={t} aria-pressed={tier === t}
        onClick={() => switchTier(t)}>{t}</button>)}
      {filled && edit && <button onClick={() => { setSnapshot(null); edit.apply(emptyFive(), "ours"); }}>Clear five</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!filled ? <div className="cc-blank">
      <h3>{!available ? "Storage unavailable" : canLoad ? "Our " + tier + " five on " + name :
        !edit && available.scrims.some(row => row.map === map) ? "No " + tier + " five on " + name :
        available.scrims.length ? "None of our scrims are on " + name + " yet" : "No scrims on " + name + " yet"}</h3>
      {canSample && <p>Try a sample five with its scrim record.</p>}
      {(canSample || canLoad) && <button className="cc-action" onClick={() => read(true)}>
        {canSample ? "Load example five" : "Load our five"}
      </button>}
      {manual}
      {!edit ? editLink : !canSample && !canLoad && <Go className="link" href={hrefOf({ scrims: { view: "add", map } })}>
        Add a scrim on {name}
      </Go>}
    </div> : <>
      <p className="cc-status">
        {example && <strong>Example five &amp; scrims</strong>}
        {exact && wanted.status ? labels[wanted.status] : !example && "Our scrims · Exact five only"}
      </p>
      <FacesRow team="our" slots={slots} assets={assets} players={playersFor(slots, wanted) ?? undefined} open={edit?.open} />
      <div className="cc-row footnote">
        {!result ? <span>{slots.includes(null) ? "Choose five agents" : "Scrims not read"}</span> :
          <span>Exact five on {name} · {result.games ?
            <><b>{result.winRate}%</b> · {result.won}W–{result.lost}L{result.drawn ? "–" + result.drawn + "D" : ""} · {result.games} {result.games === 1 ? "scrim" : "scrims"}</>
            : "No scrims"}</span>}
        {example ? <button onClick={leaveExample}>Use my scrims</button> :
          edit && <button disabled={slots.includes(null)} onClick={() => read(false)}>{snapshot ? "Refresh scrims" : "Read our scrims"}</button>}
        {!edit && editLink}
      </div>
    </>}
    {!!missing && !example && <p>{missing} unreadable entries excluded</p>}
  </section>;
}
