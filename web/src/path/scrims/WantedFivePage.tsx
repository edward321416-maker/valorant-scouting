// Picker screen for "The five we want on <Map>" (?scrims=five&map=<map>).
import { useRef, useState } from "react";
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { agentName, mapName } from "../names";
import { Crumb, Title } from "../parts";
import { hrefOf } from "../route";
import { wantedLineup } from "./counts";
import {
  createFivePicker, nextVersionConflict, pickFiveAgent, selectFiveSlot, toFive,
  type FivePickerState, type VersionConflict,
} from "./form";
import { PLAYER_LIMIT, type Lineup, type Players, type ScrimBook, type ScrimMap, type Tier, type WantedChoice } from "./model";
import type { SaveResult } from "./store";
import { AgentFace } from "./ScrimParts";
import { RoleCounts } from "./RoleCounts";
import { LINEUP_STATUS, fiveSourceLine, reasonTextFor, wantedFiveHeading } from "./words";
import { FivePicker } from "./FivePicker";

const statuses = ["planning", "testing", "ready"] as const;

export function WantedFivePage({
  map,
  current,
  readStoredFive,
  onSave,
  onSavedBack,
  onCancel,
  assets,
  entryId,
}: {
  map: ScrimMap;
  current: ScrimBook;
  readStoredFive: (map: ScrimMap) => WantedChoice | null;
  onSave: (tier: Tier, lineup: Lineup | null, seen: string | null) => SaveResult<null>;
  onSavedBack: () => void;
  onCancel: () => void;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const [tier, setTier] = useState<Tier>("Main");
  const initial = wantedLineup(current, map, tier);
  const [seen, setSeen] = useState(() => current.choices?.[map]?.changedAt ?? null);
  const [picker, setPicker] = useState<FivePickerState>(() => createFivePicker(initial?.five));
  const [status, setStatus] = useState(initial?.status ?? "planning");
  const [players, setPlayers] = useState<Players>(initial?.players ?? {});
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<VersionConflict<WantedChoice | null> | null>(null);
  const firstSlotRef = useRef<HTMLButtonElement>(null);
  const leavingRef = useRef(false);

  const switchTier = (next: Tier) => {
    if (next === tier || (dirty && !window.confirm("Discard unsaved changes to the " + tier + " five?"))) return;
    const lineup = wantedLineup(current, map, next);
    setTier(next);
    setSeen(current.choices?.[map]?.changedAt ?? null);
    setPicker(createFivePicker(lineup?.five));
    setStatus(lineup?.status ?? "planning");
    setPlayers(lineup?.players ?? {});
    setDirty(false);
    setConflict(null);
    setError(null);
  };

  const saveWith = (revision: string | null) => {
    if (leavingRef.current) return;
    const allEmpty = picker.slots.every((s) => s === null);
    const five = allEmpty ? null : toFive(picker.slots);
    if (!allEmpty && !five) {
      setError("Choose five agents, or none.");
      setConflict(null);
      firstSlotRef.current?.focus();
      return;
    }
    const assigned = Object.fromEntries(Object.entries(players).filter(([, name]) => name.trim()));
    const lineup = five && { five, status, ...(Object.keys(assigned).length && { players: assigned }) };
    const res = onSave(tier, lineup, revision);
    if (!res.saved) {
      if (res.reason === "changed-elsewhere") {
        const fresh = readStoredFive(map);
        setConflict((prev) => nextVersionConflict(prev, fresh, (a, b) => a?.changedAt === b?.changedAt));
        setError(null);
      } else {
        setConflict(null);
        setError(res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "wanted"));
      }
      return;
    }
    setConflict(null);
    leavingRef.current = true;
    onSavedBack();
  };

  const handleSave = () => saveWith(seen);

  const handleSaveMine = () => {
    if (!conflict) return;
    const revision = conflict.stored?.changedAt ?? null;
    setSeen(revision);
    saveWith(revision);
  };

  const handleClear = () => {
    setError(null);
    setConflict(null);
    setDirty(true);
    setPicker(createFivePicker(null));
    setPlayers({});
    setStatus("planning");
  };

  const stored = tier === "Main" ? conflict?.stored : conflict?.stored?.sub;
  const heading = wantedFiveHeading(map);
  const title = mapName(map);
  const hasEmptySlot = picker.slots.some((s) => s === null);

  return (
    <Frame title={`${heading} · Our scrims · Opponent Scout`} kind="scrims" entry={entryId}>
      <Crumb items={[
        ["Our scrims", hrefOf({ scrims: { view: "maps" } })],
        [title, hrefOf({ scrims: { view: "map", map } })],
        ["The five we want", null],
      ]} />
      <div className="scrim-head">
        <div className="scrim-head__main">
          <Title>{heading}</Title>
          <p className="lead">{fiveSourceLine(null, "manual", hasEmptySlot)}</p>
        </div>
        <div className="scrim-seg" role="group" aria-label="Which five">
          {(["Main", "Sub"] as const).map((t) => <button key={t} type="button" aria-pressed={tier === t} onClick={() => switchTier(t)}>{t} five</button>)}
        </div>
      </div>

      {error ? <div className="scrim-banner scrim-banner--error" role="alert">{error}</div> : null}
      {conflict ? (
        <div className="scrim-conflict" role="alert">
          <p>
            <strong>
              {conflict.again
                ? `The five we want on ${title} was changed once more in another tab.`
                : `The five we want on ${title} was changed in another tab.`}
            </strong>
          </p>
          <p className="quiet">
            What is saved now: {stored?.five ? stored.five.map(agentName).join(", ") : "none chosen"}.
          </p>
          <div className="scrim-conflict__actions">
            <button type="button" className="btn btn--light" onClick={handleSaveMine}>Save mine</button>
            <button type="button" className="why" onClick={onCancel}>Keep that one</button>
          </div>
        </div>
      ) : null}

      <div className="scrim-wanted-layout">
        <div className="scrim-wanted-editor">
          <FivePicker
            state={picker}
            onSelectSlot={(slot) => setPicker((p) => selectFiveSlot(p, slot))}
            onPickAgent={(agent) => {
              const next = pickFiveAgent(picker, agent);
              if (next.slots !== picker.slots) {
                const replaced = picker.slots[picker.active];
                if (replaced) {
                  const remaining = { ...players };
                  delete remaining[replaced];
                  setPlayers(remaining);
                  setStatus("planning");
                }
                setDirty(true);
              }
              setError(null);
              setPicker(next);
            }}
            assets={assets}
            firstSlotRef={firstSlotRef}
          />

          <RoleCounts slots={picker.slots} />
          <div className="scrim-actions">
            <button type="button" className="btn" onClick={handleSave}>Save</button>
            <button type="button" className="btn btn--light" onClick={handleClear}>Clear</button>
            <button type="button" className="why" onClick={onCancel}>Cancel</button>
          </div>
        </div>
        <aside className="scrim-card scrim-wanted-more" aria-label={tier + " five details"}>
          <fieldset className="scrim-fieldset">
            <legend>Status</legend>
            <div className="scrim-seg">{statuses.map((s) =>
              <button key={s} type="button" aria-pressed={status === s} onClick={() => { setDirty(true); setStatus(s); }}>{LINEUP_STATUS[s]}</button>)}</div>
          </fieldset>
          <fieldset className="scrim-fieldset">
            <legend>Who plays it</legend>
            <ul className="scrim-players">{picker.slots.map((agent, i) => <li key={i}>
              {agent ? <AgentFace agent={agent} assets={assets} size="map" /> : <span className="scrim-players__empty" aria-hidden="true">+</span>}
              <label htmlFor={"scrim-player-" + i}>{agent ? agentName(agent) : "Slot " + (i + 1)}</label>
              <input id={"scrim-player-" + i} type="text" maxLength={PLAYER_LIMIT} placeholder="Player" disabled={!agent}
                value={agent ? players[agent] ?? "" : ""} onChange={(e) => { if (agent) { setDirty(true); setPlayers({ ...players, [agent]: e.target.value }); } }} />
            </li>)}</ul>
            <p className="quiet scrim-hint">Leave names blank if undecided.</p>
          </fieldset>
        </aside>
      </div>
    </Frame>
  );
}
